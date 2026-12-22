// One evaluator per Atlassian system workflow rule.
// Semantics follow the rule reference in the Jira Cloud REST v3 docs
// (GET /rest/api/3/workflows/capabilities). Anything we don't recognise is reported
// as "can't check", never guessed.

import type { Audience, Reason, RuleConfig } from './types';
import type { EvalContext } from './context';
import {
  accountIdsIn, compare, countValues, groupRefsIn, isEmptyValue, NUM_WORDS, OP_WORDS, optionIds,
  splitList, toDate, valueText,
} from './fields';

export interface RuleResult extends Reason {
  /** Audiences that would satisfy this rule (for "who can make this move"). */
  audiences?: Audience[];
  /** For a failing restrict rule: who it lets through, as words ("the reporter"). Internal. */
  who?: string;
}

export abstract class RuleEvaluator {
  abstract readonly ruleKey: string;
  abstract readonly kind: 'condition' | 'validator';
  abstract evaluate(rule: RuleConfig, ctx: EvalContext): RuleResult;

  protected p(rule: RuleConfig, name: string): string | undefined {
    const v = rule.parameters?.[name];
    return v === undefined || v === null ? undefined : String(v);
  }

  protected result(passed: boolean | null, sentence: string, extra: Partial<RuleResult> = {}): RuleResult {
    return { ruleKey: this.ruleKey, kind: this.kind, passed, sentence, ...extra };
  }
}

export function list(items: string[]): string {
  if (items.length <= 1) return items.join('');
  if (items.length === 2) return `${items[0]} or ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}

// ---------------- Conditions ----------------

/** system:restrict-issue-transition: true if ANY criterion matches. */
export class RestrictIssueTransition extends RuleEvaluator {
  readonly ruleKey = 'system:restrict-issue-transition';
  readonly kind = 'condition' as const;

  evaluate(rule: RuleConfig, ctx: EvalContext): RuleResult {
    const accountIds = splitList(this.p(rule, 'accountIds'));
    const roleIds = splitList(this.p(rule, 'roleIds'));
    const groupIds = splitList(this.p(rule, 'groupIds'));
    const permissionKeys = splitList(this.p(rule, 'permissionKeys'));
    const groupFields = splitList(this.p(rule, 'groupCustomFields'));
    const allowUserFields = splitList(this.p(rule, 'allowUserCustomFields'));
    const denyUserFields = splitList(this.p(rule, 'denyUserCustomFields'));
    const { viewer, issue } = ctx;

    // Deny fields win: a person named in a deny field can't make the move.
    const deniedBy = denyUserFields.find((f) => accountIdsIn(ctx.fieldValue(f)).includes(viewer.accountId));
    if (deniedBy) {
      return this.result(false, `People named in ${ctx.fieldName(deniedBy)} can't make this move, and you're named there.`);
    }

    const audiences: Audience[] = [];
    const matched: string[] = [];
    const describe: string[] = [];
    let unknownPermission: string | undefined;

    for (const id of accountIds) {
      if (id === 'allow-assignee') {
        audiences.push({ kind: 'assignee', id, name: issue.assigneeName ? `the assignee (${issue.assigneeName})` : 'the assignee' });
        describe.push('the assignee');
        if (issue.assigneeAccountId && issue.assigneeAccountId === viewer.accountId) matched.push('you are the assignee');
      } else if (id === 'allow-reporter') {
        audiences.push({ kind: 'reporter', id, name: issue.reporterName ? `the reporter (${issue.reporterName})` : 'the reporter' });
        describe.push('the reporter');
        if (issue.reporterAccountId && issue.reporterAccountId === viewer.accountId) matched.push('you reported it');
      } else {
        audiences.push({ kind: 'user', id, name: ctx.settings.showNames ? 'a named person' : 'specific people', memberCount: 1 });
        if (id === viewer.accountId) matched.push('you are named in the rule');
      }
    }
    if (accountIds.some((a) => !a.startsWith('allow-'))) describe.push('specific people');

    for (const id of roleIds) {
      const aud = ctx.roleAudience(id);
      audiences.push(aud);
      describe.push(`the ${aud.name} role`);
      if (viewer.roleIds.includes(id)) matched.push(`you're in the ${aud.name} role`);
    }
    for (const id of groupIds) {
      const aud = ctx.groupAudience(id);
      audiences.push(aud);
      describe.push(`the ${aud.name} group`);
      if (viewer.groupIds.includes(id)) matched.push(`you're in the ${aud.name} group`);
    }
    for (const key of permissionKeys) {
      const name = ctx.permissionName(key);
      audiences.push({ kind: 'permission', id: key, name: `people with the ${name} permission` });
      describe.push(`people with the ${name} permission`);
      if (ctx.hasPermission(key)) matched.push(`you have the ${name} permission`);
      else if (!ctx.permissionKnown(key)) unknownPermission = unknownPermission ?? name;
    }
    for (const f of groupFields) {
      const refs = groupRefsIn(ctx.fieldValue(f));
      const inGroup = refs.ids.some((g) => viewer.groupIds.includes(g)) ||
        refs.names.some((n) => Object.values(ctx.directory.groups).some((g) => g.name === n && viewer.groupIds.includes(g.id)));
      audiences.push({ kind: 'field', id: f, name: `the groups in ${ctx.fieldName(f)}` });
      describe.push(`members of the groups in ${ctx.fieldName(f)}`);
      if (inGroup) matched.push(`you're in a group named in ${ctx.fieldName(f)}`);
    }
    for (const f of allowUserFields) {
      audiences.push({ kind: 'field', id: f, name: `the people in ${ctx.fieldName(f)}` });
      describe.push(`the people in ${ctx.fieldName(f)}`);
      if (accountIdsIn(ctx.fieldValue(f)).includes(viewer.accountId)) matched.push(`you're named in ${ctx.fieldName(f)}`);
    }

    if (describe.length === 0) {
      return this.result(true, 'This rule has no restrictions set, so it lets everyone through.');
    }
    if (matched.length > 0) {
      return this.result(true, `You can make this move because ${matched[0]}.`, { audiences });
    }
    const who = list(describe);
    if (unknownPermission) {
      return this.result(null, `Only ${who} can make this move, and Jira didn't tell Unlatch whether you have the ${unknownPermission} permission.`, { audiences });
    }
    // When every way through is a role or group we know is empty, asking it goes nowhere.
    const nobody = audiences.length > 0 && audiences.every((a) => (a.kind === 'role' || a.kind === 'group') && a.memberCount === 0);
    if (nobody) {
      const admins: Audience[] = [{ kind: 'project-admins', id: 'project-admins', name: 'a project admin' }];
      return this.result(false, 'Nobody in this project can make this move right now.', {
        detail: `Only ${who} can make it, and ${audiences.length > 1 ? 'they have' : 'it has'} no members.`,
        audiences,
        who,
        fix: { type: 'ask', audiences: admins },
      });
    }
    return this.result(false, `Only ${who} can make this move.`, {
      detail: "You're not one of them right now.",
      audiences,
      who,
      fix: { type: 'ask', audiences },
    });
  }
}

/** system:separation-of-duties: the person who made an earlier move can't make this one. */
export class SeparationOfDuties extends RuleEvaluator {
  readonly ruleKey = 'system:separation-of-duties';
  readonly kind = 'condition' as const;

  evaluate(rule: RuleConfig, ctx: EvalContext): RuleResult {
    const from = this.p(rule, 'fromStatusId');
    const to = this.p(rule, 'toStatusId');
    if (ctx.viewerMadeTransition(from, to)) {
      const step = from && to
        ? `from ${ctx.statusName(from)} to ${ctx.statusName(to)}`
        : to ? `to ${ctx.statusName(to)}` : `out of ${ctx.statusName(from)}`;
      return this.result(false, `You moved this item ${step}, so someone else has to make this move.`, {
        detail: 'This keeps one person from both doing and checking the same step.',
        fix: { type: 'ask', audiences: [] },
      });
    }
    return this.result(true, "You didn't make the earlier step this rule watches, so it doesn't stop you.");
  }
}

/** system:parent-or-child-blocking-condition: every child must be in one of the listed statuses. */
export class ChildBlockingCondition extends RuleEvaluator {
  readonly ruleKey = 'system:parent-or-child-blocking-condition';
  readonly kind = 'condition' as const;

  evaluate(rule: RuleConfig, ctx: EvalContext): RuleResult {
    const allowed = splitList(this.p(rule, 'statusIds'));
    const blocking = ctx.issue.children.filter((c) => !allowed.includes(c.statusId));
    const target = list(allowed.map((s) => ctx.statusName(s)));
    if (blocking.length === 0) {
      return this.result(true, ctx.issue.children.length
        ? `All ${ctx.issue.children.length} sub-tasks are in ${target}.`
        : 'There are no sub-tasks to wait for.');
    }
    const n = blocking.length;
    return this.result(false, `${n} sub-task${n === 1 ? '' : 's'} ${n === 1 ? "isn't" : "aren't"} in ${target} yet.`, {
      detail: blocking.slice(0, 6).map((b) => `${b.key} (${b.statusName})`).join(', '),
      fix: { type: 'open-items', issueKeys: blocking.map((b) => b.key) },
    });
  }
}

/** Shared logic for previous-status condition and validator. */
function visitedStatuses(ctx: EvalContext, mostRecentOnly: boolean, includeCurrent: boolean, ignoreLoops: boolean): string[] {
  let history = ctx.issue.statusHistory;
  if (ignoreLoops) history = history.filter((h) => h.fromStatusId !== h.toStatusId);
  const visited: string[] = [];
  if (mostRecentOnly) {
    const last = history[history.length - 1];
    if (last) visited.push(last.fromStatusId);
  } else {
    for (const h of history) visited.push(h.fromStatusId);
  }
  if (includeCurrent) visited.push(ctx.issue.statusId);
  return visited;
}

export class PreviousStatusCondition extends RuleEvaluator {
  readonly ruleKey: string = 'system:previous-status-condition';
  readonly kind: 'condition' | 'validator' = 'condition';

  evaluate(rule: RuleConfig, ctx: EvalContext): RuleResult {
    const target = splitList(this.p(rule, 'previousStatusIds'));
    const not = this.p(rule, 'not') === 'true';
    const mostRecent = this.p(rule, 'mostRecentStatusOnly') === 'true';
    const includeCurrent = this.p(rule, 'includeCurrentStatus') === 'true';
    const ignoreLoops = this.p(rule, 'ignoreLoopTransitions') === 'true';
    const visited = visitedStatuses(ctx, mostRecent, includeCurrent, ignoreLoops);
    const been = target.some((t) => visited.includes(t));
    const names = list(target.map((t) => ctx.statusName(t)));
    const passed = not ? !been : been;
    const when = mostRecent ? 'just come from' : 'been through';
    if (passed) {
      return this.result(true, not ? `The item hasn't ${when} ${names}, as this move requires.` : `The item has ${when} ${names}, as this move requires.`);
    }
    return this.result(false, not
      ? `This move is only allowed if the item hasn't ${when} ${names}, and it has.`
      : `This move is only allowed after the item has ${when} ${names}.`, {
      detail: not ? undefined : `It hasn't ${when} ${names} yet.`,
    });
  }
}

/** system:check-field-value: the item's field must match the configured value(s). */
export class CheckFieldValue extends RuleEvaluator {
  readonly ruleKey = 'system:check-field-value';
  readonly kind = 'condition' as const;

  evaluate(rule: RuleConfig, ctx: EvalContext): RuleResult {
    const fieldId = this.p(rule, 'fieldId') ?? '';
    const comparator = this.p(rule, 'comparator') ?? '=';
    const type = (this.p(rule, 'comparisonType') ?? 'STRING').toUpperCase();
    let expected: string[] = [];
    try {
      const parsed = JSON.parse(this.p(rule, 'fieldValue') ?? '[]');
      expected = (Array.isArray(parsed) ? parsed : [parsed]).map(String);
    } catch {
      expected = splitList(this.p(rule, 'fieldValue'));
    }
    const name = ctx.fieldName(fieldId);
    const value = ctx.fieldValue(fieldId);
    let passed: boolean | null;

    // An empty field equals nothing, so only "not equal" passes. (Assumption: confirmed
    // against Jira in the live evaluation, see eval/live.ts.)
    if (isEmptyValue(value)) {
      passed = comparator === '!=';
    } else if (type === 'OPTIONID') {
      const ids = optionIds(value);
      const hit = ids.some((id) => expected.includes(id));
      passed = comparator === '!=' ? !hit : hit;
    } else if (type === 'NUMBER') {
      const n = Number(valueText(value));
      passed = isEmptyValue(value) || Number.isNaN(n) ? false : expected.some((e) => compare(n, Number(e), comparator));
    } else if (type === 'DATE' || type === 'DATE_WITHOUT_TIME') {
      const d = toDate(value, type === 'DATE');
      passed = d === null ? false : expected.some((e) => { const x = toDate(e, type === 'DATE'); return x !== null && compare(d, x, comparator); });
    } else {
      const text = valueText(value);
      if (comparator === '=') passed = expected.includes(text);
      else if (comparator === '!=') passed = !expected.includes(text);
      else passed = expected.some((e) => compare(text, e, comparator));
    }

    const shown = type === 'OPTIONID' ? 'the value the admin chose' : list(expected.map((e) => `"${e}"`));
    const words = type === 'DATE' || type === 'DATE_WITHOUT_TIME' ? OP_WORDS : NUM_WORDS;
    const verb = comparator === '=' ? 'be' : comparator === '!=' ? 'not be' : `be ${words[comparator] ?? comparator}`;
    if (passed) return this.result(true, `${name} is set the way this move needs.`);
    return this.result(false, `This move needs ${name} to ${verb} ${shown}.`, {
      detail: isEmptyValue(value) ? `${name} is empty.` : `Right now it's "${valueText(value)}".`,
      fix: { type: 'fill-field', fieldId, fieldName: name, fieldType: ctx.fieldType(fieldId) },
    });
  }
}

/** system:restrict-from-all-users: nobody can make this move by hand. */
export class RestrictFromAllUsers extends RuleEvaluator {
  readonly ruleKey = 'system:restrict-from-all-users';
  readonly kind = 'condition' as const;

  evaluate(rule: RuleConfig): RuleResult {
    const mode = this.p(rule, 'restrictMode');
    return this.result(false, mode === 'usersAndAPI'
      ? "This move is switched off for everyone, people and integrations alike."
      : 'Nobody makes this move by hand. Automation or an integration makes it.', {
      fix: { type: 'wait', text: 'This move happens on its own when its automation runs.' },
    });
  }
}

/** JSM approval conditions: we can't read approval state, so we say what it waits for. */
export class ApprovalCondition extends RuleEvaluator {
  readonly kind = 'condition' as const;
  constructor(readonly ruleKey: string, private readonly waitsFor: string) { super(); }

  evaluate(): RuleResult {
    return this.result(null, `This move waits until the request is ${this.waitsFor}.`, {
      detail: 'Unlatch shows this rule but leaves the approval check to Jira.',
      fix: { type: 'wait', text: `Waiting until the request is ${this.waitsFor}.` },
    });
  }
}

// ---------------- Validators ----------------

/** system:validate-field-value: one rule key, several rule types. */
export class ValidateFieldValue extends RuleEvaluator {
  readonly ruleKey = 'system:validate-field-value';
  readonly kind = 'validator' as const;

  evaluate(rule: RuleConfig, ctx: EvalContext): RuleResult {
    const type = this.p(rule, 'ruleType');
    const message = this.p(rule, 'errorMessage');
    switch (type) {
      case 'fieldRequired': return this.required(rule, ctx, message);
      case 'fieldChanged': return this.changed(rule, ctx, message);
      case 'fieldHasSingleValue': return this.single(rule, ctx);
      case 'fieldMatchesRegularExpression': return this.regex(rule, ctx, message);
      case 'dateFieldComparison': return this.dateCompare(rule, ctx);
      case 'windowDateComparison': return this.dateWindow(rule, ctx);
      default:
        return this.result(null, 'A field check on this move uses a rule type Unlatch doesn\'t know yet.');
    }
  }

  private required(rule: RuleConfig, ctx: EvalContext, message?: string): RuleResult {
    const all = splitList(this.p(rule, 'fieldsRequired'));
    // A required Comment means a comment typed with the move (as in ROVO-419). The item's
    // comment list can't answer that, so Unlatch leaves it to Jira instead of guessing.
    const wantsComment = all.some((f) => f.toLowerCase() === 'comment');
    const fields = all.filter((f) => f.toLowerCase() !== 'comment');
    const missing = fields.filter((f) => isEmptyValue(ctx.fieldValue(f)));
    if (missing.length === 0 && wantsComment) {
      return this.result(null, 'This move needs a comment written with it. Jira checks that when you make the move.', {
        detail: message ? `Your admin's message: "${message}"` : undefined,
      });
    }
    if (missing.length === 0) {
      return this.result(true, `${list(fields.map((f) => ctx.fieldName(f)))} ${fields.length > 1 ? 'are' : 'is'} filled in.`);
    }
    const f = missing[0];
    const names = list(missing.map((m) => ctx.fieldName(m)));
    return this.result(false, `${names} ${missing.length > 1 ? 'have' : 'has'} to be filled in for this move.`, {
      detail: message ? `Your admin's message: "${message}"` : undefined,
      fix: { type: 'fill-field', fieldId: f, fieldName: ctx.fieldName(f), fieldType: ctx.fieldType(f) },
    });
  }

  private changed(rule: RuleConfig, ctx: EvalContext, message?: string): RuleResult {
    const fieldId = this.p(rule, 'fieldKey') ?? '';
    const exempt = splitList(this.p(rule, 'groupsExemptFromValidation'));
    if (exempt.some((g) => ctx.viewer.groupIds.includes(g))) {
      return this.result(true, `You're exempt from changing ${ctx.fieldName(fieldId)} on this move.`);
    }
    return this.result(false, `You'll need to change ${ctx.fieldName(fieldId)} as part of this move.`, {
      detail: message ? `Your admin's message: "${message}"` : 'Jira checks this when you submit the move.',
      fix: { type: 'change-field', fieldId, fieldName: ctx.fieldName(fieldId) },
    });
  }

  private single(rule: RuleConfig, ctx: EvalContext): RuleResult {
    const fieldId = this.p(rule, 'fieldKey') ?? '';
    const n = countValues(ctx.fieldValue(fieldId));
    if (n <= 1) return this.result(true, `${ctx.fieldName(fieldId)} has at most one value.`);
    return this.result(false, `${ctx.fieldName(fieldId)} can only have one value for this move. It has ${n}.`, {
      fix: { type: 'fill-field', fieldId, fieldName: ctx.fieldName(fieldId), fieldType: ctx.fieldType(fieldId) },
    });
  }

  private regex(rule: RuleConfig, ctx: EvalContext, message?: string): RuleResult {
    const fieldId = this.p(rule, 'fieldKey') ?? '';
    const pattern = this.p(rule, 'regexp') ?? '';
    let re: RegExp;
    try {
      re = new RegExp(pattern);
    } catch {
      return this.result(null, `${ctx.fieldName(fieldId)} has a format check Unlatch can't read.`);
    }
    if (re.test(valueText(ctx.fieldValue(fieldId)))) {
      return this.result(true, `${ctx.fieldName(fieldId)} matches the format this move needs.`);
    }
    return this.result(false, message ?? `${ctx.fieldName(fieldId)} has to match the format your admin set for this move.`, {
      detail: message ? undefined : `Pattern: ${pattern}`,
      fix: { type: 'fill-field', fieldId, fieldName: ctx.fieldName(fieldId), fieldType: ctx.fieldType(fieldId) },
    });
  }

  private dateCompare(rule: RuleConfig, ctx: EvalContext): RuleResult {
    const a = this.p(rule, 'date1FieldKey') ?? '';
    const b = this.p(rule, 'date2FieldKey') ?? '';
    const op = this.p(rule, 'conditionSelected') ?? '=';
    const withTime = this.p(rule, 'includeTime') === 'true';
    const da = toDate(ctx.fieldValue(a), withTime);
    const db = toDate(ctx.fieldValue(b), withTime);
    const words = `${ctx.fieldName(a)} has to be ${OP_WORDS[op] ?? op} ${ctx.fieldName(b)}`;
    if (da === null || db === null) {
      const empty = da === null ? a : b;
      return this.result(false, `${words}, and ${ctx.fieldName(empty)} is empty.`, {
        fix: { type: 'fill-field', fieldId: empty, fieldName: ctx.fieldName(empty), fieldType: ctx.fieldType(empty) },
      });
    }
    if (compare(da, db, op)) return this.result(true, `${words}, and it is.`);
    return this.result(false, `${words} for this move.`, {
      fix: { type: 'fill-field', fieldId: a, fieldName: ctx.fieldName(a), fieldType: ctx.fieldType(a) },
    });
  }

  private dateWindow(rule: RuleConfig, ctx: EvalContext): RuleResult {
    const a = this.p(rule, 'date1FieldKey') ?? '';
    const b = this.p(rule, 'date2FieldKey') ?? '';
    const days = Number(this.p(rule, 'numberOfDays') ?? '0');
    const da = toDate(ctx.fieldValue(a), false);
    const db = toDate(ctx.fieldValue(b), false);
    const words = `${ctx.fieldName(a)} has to be no more than ${days} day${days === 1 ? '' : 's'} after ${ctx.fieldName(b)}`;
    if (da === null || db === null) {
      const empty = da === null ? a : b;
      return this.result(false, `${words}, and ${ctx.fieldName(empty)} is empty.`, {
        fix: { type: 'fill-field', fieldId: empty, fieldName: ctx.fieldName(empty), fieldType: ctx.fieldType(empty) },
      });
    }
    const diff = (da - db) / 86_400_000;
    if (diff >= 0 && diff <= days) return this.result(true, `${words}, and it is.`);
    return this.result(false, `${words} for this move.`, {
      fix: { type: 'fill-field', fieldId: a, fieldName: ctx.fieldName(a), fieldType: ctx.fieldType(a) },
    });
  }
}

/** system:check-permission-validator */
export class PermissionValidator extends RuleEvaluator {
  readonly ruleKey = 'system:check-permission-validator';
  readonly kind = 'validator' as const;

  evaluate(rule: RuleConfig, ctx: EvalContext): RuleResult {
    const key = this.p(rule, 'permissionKey') ?? '';
    const name = ctx.permissionName(key);
    if (ctx.hasPermission(key)) return this.result(true, `You have the ${name} permission this move checks for.`);
    if (!ctx.permissionKnown(key)) return this.result(null, `This move checks the ${name} permission, and Jira didn't tell Unlatch whether you have it.`);
    const audiences: Audience[] = [{ kind: 'permission', id: key, name: `people with the ${name} permission` }];
    return this.result(false, `Jira will reject this move when you submit: it needs the ${name} permission, and you don't have it.`, {
      audiences,
      fix: { type: 'ask', audiences },
    });
  }
}

/** system:parent-or-child-blocking-validator: the parent must be in one of the listed statuses. */
export class ParentBlockingValidator extends RuleEvaluator {
  readonly ruleKey = 'system:parent-or-child-blocking-validator';
  readonly kind = 'validator' as const;

  evaluate(rule: RuleConfig, ctx: EvalContext): RuleResult {
    const allowed = splitList(this.p(rule, 'statusIds'));
    const parent = ctx.issue.parent;
    const names = list(allowed.map((s) => ctx.statusName(s)));
    if (!parent) return this.result(true, 'This item has no parent, so the parent check doesn\'t apply.');
    if (allowed.includes(parent.statusId)) return this.result(true, `The parent ${parent.key} is in ${parent.statusName}.`);
    return this.result(false, `The parent ${parent.key} has to be in ${names} first. It's in ${parent.statusName}.`, {
      fix: { type: 'open-items', issueKeys: [parent.key] },
    });
  }
}

export class PreviousStatusValidator extends PreviousStatusCondition {
  readonly ruleKey = 'system:previous-status-validator';
  readonly kind = 'validator' as const;
}

export class FormsValidator extends RuleEvaluator {
  readonly kind = 'validator' as const;
  constructor(readonly ruleKey: string, private readonly need: string) { super(); }
  evaluate(): RuleResult {
    return this.result(null, `This move needs ${this.need}. Jira checks forms when you submit.`);
  }
}

// ---------------- Registry ----------------

export class RuleRegistry {
  private readonly byKey = new Map<string, RuleEvaluator>();

  constructor(evaluators: RuleEvaluator[]) {
    for (const e of evaluators) this.byKey.set(e.ruleKey, e);
  }

  static default(): RuleRegistry {
    return new RuleRegistry([
      new RestrictIssueTransition(),
      new SeparationOfDuties(),
      new ChildBlockingCondition(),
      new PreviousStatusCondition(),
      new CheckFieldValue(),
      new RestrictFromAllUsers(),
      new ApprovalCondition('system:jsd-approvals-block-until-approved', 'approved'),
      new ApprovalCondition('system:jsd-approvals-block-until-rejected', 'declined'),
      new ApprovalCondition('system:block-in-progress-approval', 'no longer waiting on an approval'),
      new ValidateFieldValue(),
      new PermissionValidator(),
      new ParentBlockingValidator(),
      new PreviousStatusValidator(),
      new FormsValidator('system:proforma-forms-attached', 'at least one form attached'),
      new FormsValidator('system:proforma-forms-submitted', 'every attached form submitted'),
    ]);
  }

  has(ruleKey: string): boolean {
    return this.byKey.has(ruleKey);
  }

  evaluate(rule: RuleConfig, kind: 'condition' | 'validator', ctx: EvalContext): RuleResult {
    const evaluator = this.byKey.get(rule.ruleKey);
    if (!evaluator) return unknownRule(rule, kind);
    try {
      return evaluator.evaluate(rule, ctx);
    } catch (err) {
      return { ruleKey: rule.ruleKey, kind, passed: null, sentence: "Unlatch couldn't read this rule's settings.", detail: String((err as Error).message ?? err) };
    }
  }

  get knownKeys(): string[] {
    return [...this.byKey.keys()];
  }
}

export function unknownRule(rule: RuleConfig, kind: 'condition' | 'validator'): RuleResult {
  const fromApp = /^(forge|connect|ari:)/i.test(rule.ruleKey) || rule.ruleKey.includes('/');
  const expression = /expression/i.test(rule.ruleKey);
  const source = expression ? 'a Jira expression' : fromApp ? 'another app' : 'a rule type Unlatch doesn\'t know';
  return {
    ruleKey: rule.ruleKey,
    kind,
    passed: null,
    sentence: `This move also depends on ${source}. Unlatch can't check that rule.`,
    detail: kind === 'validator' ? 'Jira checks it when you submit.' : 'Jira decides whether it lets you through.',
  };
}
