// Turns a workflow plus one item plus one viewer into an IssueVerdict.
// Pure: no network, no clock unless you pass one.

import type {
  Audience, ConditionGroup, Directory, IssueSnapshot, IssueVerdict, MoveState, MoveVerdict,
  OracleTransition, Reason, Settings, StatusInfo, Viewer, WorkflowModel, WorkflowTransition,
} from './types';
import { EvalContext } from './context';
import { list, RuleRegistry, type RuleResult } from './rules';

export interface EvaluateInput {
  workflow: WorkflowModel;
  issue: IssueSnapshot;
  viewer: Viewer;
  directory: Directory;
  settings?: Settings;
  /**
   * Jira's own answer for the calling user (GET /issue/{key}/transitions with
   * includeUnavailableTransitions=true). null = we asked and couldn't get it.
   * undefined = not applicable (See as, or evaluation without Jira).
   */
  oracle?: OracleTransition[] | null;
  now?: () => Date;
}

interface GroupOutcome {
  passed: boolean | null;
  results: RuleResult[];
}

export class MoveEvaluator {
  constructor(private readonly registry: RuleRegistry = RuleRegistry.default()) {}

  /** Transitions a person could take from the item's current status. */
  static outgoing(workflow: WorkflowModel, statusId: string): WorkflowTransition[] {
    return workflow.transitions.filter((t) => {
      if (t.type === 'INITIAL') return false;
      if (t.type === 'GLOBAL') return t.toStatusId !== statusId;
      return t.fromStatusIds.includes(statusId);
    });
  }

  /** ALL: false beats unknown beats true. ANY: true beats unknown beats false. */
  evaluateGroup(group: ConditionGroup | undefined, ctx: EvalContext): GroupOutcome {
    if (!group) return { passed: true, results: [] };
    const results: RuleResult[] = [];
    const outcomes: (boolean | null)[] = [];
    for (const rule of group.conditions ?? []) {
      const r = this.registry.evaluate(rule, 'condition', ctx);
      results.push(r);
      outcomes.push(r.passed);
    }
    for (const sub of group.conditionGroups ?? []) {
      const o = this.evaluateGroup(sub, ctx);
      results.push(...o.results);
      outcomes.push(o.passed);
    }
    if (outcomes.length === 0) return { passed: true, results };
    const passed = combine(group.operation, outcomes);
    if (group.operation === 'ANY' && passed === false) return { passed, results: mergeAnyRestricts(results) };
    return { passed, results };
  }

  evaluateMove(t: WorkflowTransition, ctx: EvalContext): MoveVerdict {
    const toStatus = statusOf(ctx.directory, t.toStatusId);
    const base = { transitionId: t.id, name: t.name, toStatus, confidence: 'computed' as const };

    if (ctx.viewer.permissions.TRANSITION_ISSUES === false) {
      const audiences: Audience[] = [{ kind: 'permission', id: 'TRANSITION_ISSUES', name: `people with the ${ctx.permissionName('TRANSITION_ISSUES')} permission` }];
      return {
        ...base,
        state: 'hidden',
        reasons: [{
          ruleKey: 'permission:TRANSITION_ISSUES',
          kind: 'permission',
          passed: false,
          sentence: "You don't have permission to move items in this project, so Jira hides every move from you.",
          fix: { type: 'ask', audiences },
        }],
        whoCanAct: audiences,
      };
    }

    ctx.currentTransitionTarget = t;
    const cond = this.evaluateGroup(t.conditions, ctx);
    const validators = (t.validators ?? []).map((v) => this.registry.evaluate(v, 'validator', ctx));

    let state: MoveState;
    if (cond.passed === false) state = 'hidden';
    else if (cond.passed === null) state = 'unknown';
    else if (validators.some((v) => v.passed === false)) state = 'checked-on-submit';
    else state = 'available';

    // Which condition results explain the outcome. In an ANY group that passed, failing
    // siblings are noise; in an ALL group, every failure matters.
    const relevant = state === 'hidden' || state === 'unknown'
      ? cond.results
      : cond.results.filter((r) => r.passed !== false);
    const all = [...relevant, ...validators];
    const reasons = sortReasons(all.map(stripAudiences));

    const whoCanAct = dedupeAudiences(
      cond.results.filter((r) => r.ruleKey === 'system:restrict-issue-transition').flatMap((r) => r.audiences ?? []),
    );

    const verdict: MoveVerdict = { ...base, state, reasons };
    if (whoCanAct.length && state !== 'available') verdict.whoCanAct = whoCanAct;
    if (state === 'unknown') {
      verdict.note = 'Part of this move depends on a rule Unlatch can\'t read. Jira has the final say.';
    }
    return verdict;
  }

  evaluate(input: EvaluateInput): IssueVerdict {
    const settings = input.settings ?? { showNames: false };
    const ctx = new EvalContext(input.issue, input.viewer, input.directory, settings);
    const status = statusOf(input.directory, input.issue.statusId);
    let moves = MoveEvaluator.outgoing(input.workflow, input.issue.statusId).map((t) => this.evaluateMove(t, ctx));

    let oracle: IssueVerdict['oracle'] = 'not-applicable';
    if (input.oracle === null) oracle = 'unavailable';
    else if (input.oracle && !input.viewer.seeAs) {
      oracle = 'used';
      moves = mergeOracle(moves, input.oracle);
    }

    const summary = {
      available: moves.filter((m) => m.state === 'available').length,
      blocked: moves.filter((m) => m.state === 'hidden' || m.state === 'checked-on-submit').length,
      unknown: moves.filter((m) => m.state === 'unknown').length,
    };

    return {
      issueKey: input.issue.key,
      status,
      workflowName: input.workflow.name,
      viewer: { accountId: input.viewer.accountId, displayName: input.viewer.displayName, seeAs: !!input.viewer.seeAs },
      moves,
      summary,
      oracle,
      computedAt: (input.now ?? (() => new Date()))().toISOString(),
    };
  }
}

export function evaluateIssue(input: EvaluateInput): IssueVerdict {
  return new MoveEvaluator().evaluate(input);
}

// ---------- helpers ----------

export function combine(op: 'ALL' | 'ANY', outcomes: (boolean | null)[]): boolean | null {
  if (op === 'ALL') {
    if (outcomes.includes(false)) return false;
    if (outcomes.includes(null)) return null;
    return true;
  }
  if (outcomes.includes(true)) return true;
  if (outcomes.includes(null)) return null;
  return false;
}

function statusOf(directory: Directory, id: string): StatusInfo {
  return directory.statuses[id] ?? { id, name: `Status ${id}`, category: 'indeterminate' };
}

function stripAudiences(r: RuleResult): Reason {
  const { audiences: _a, who: _w, ...reason } = r;
  return reason;
}

/**
 * In a failed ANY group, each "who can move" rule would be explained on its own ("Only the
 * reporter can make this move."), which reads as if that were the only way. Any one of them
 * is enough, so they become one sentence: "Only the reporter or people with the Administer
 * projects permission can make this move."
 */
function mergeAnyRestricts(results: RuleResult[]): RuleResult[] {
  const restricts = results.filter((r) => r.ruleKey === 'system:restrict-issue-transition' && r.passed === false && r.who);
  if (restricts.length < 2) return results;
  const audiences = dedupeAudiences(restricts.flatMap((r) => r.audiences ?? []));
  const who = list(restricts.map((r) => r.who!));
  const empty = (a: Audience) => (a.kind === 'role' || a.kind === 'group') && a.memberCount === 0;
  const merged: RuleResult = audiences.every(empty)
    ? {
      ruleKey: 'system:restrict-issue-transition', kind: 'condition', passed: false,
      sentence: 'Nobody in this project can make this move right now.',
      detail: `Only ${who} can make it, and they have no members.`,
      audiences, who,
      fix: { type: 'ask', audiences: [{ kind: 'project-admins', id: 'project-admins', name: 'a project admin' }] },
    }
    : {
      ruleKey: 'system:restrict-issue-transition', kind: 'condition', passed: false,
      sentence: `Only ${who} can make this move.`,
      detail: "Any one of these is enough. You're not one of them right now.",
      audiences, who,
      fix: { type: 'ask', audiences: audiences.filter((a) => !empty(a)) },
    };
  const first = results.indexOf(restricts[0]);
  const rest = results.filter((r) => !restricts.includes(r));
  rest.splice(Math.min(first, rest.length), 0, merged);
  return rest;
}

/** Failing first, then can't-check, then passing. */
function sortReasons(reasons: Reason[]): Reason[] {
  const rank = (r: Reason) => (r.passed === false ? 0 : r.passed === null ? 1 : 2);
  return reasons
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i)
    .map((x) => x.r);
}

function dedupeAudiences(list: Audience[]): Audience[] {
  const seen = new Set<string>();
  return list.filter((a) => {
    const k = `${a.kind}:${a.id}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Jira's transitions endpoint is the truth for the calling user. We keep our reasons,
 * set the state to what Jira says, and say so plainly when we disagree.
 */
export function mergeOracle(moves: MoveVerdict[], oracle: OracleTransition[]): MoveVerdict[] {
  const byId = new Map(oracle.map((o) => [o.id, o]));
  return moves.map((m) => {
    const o = byId.get(m.transitionId);
    if (!o) return m;
    const out: MoveVerdict = { ...m };
    const asks = Object.entries(o.fields ?? {})
      .filter(([, f]) => f.required && !f.hasDefaultValue)
      .map(([, f]) => f.name);
    if (asks.length) out.screenAsks = asks;

    const engineVisible = m.state === 'available' || m.state === 'checked-on-submit';
    if (m.state === 'unknown') {
      out.state = o.isAvailable ? 'available' : 'hidden';
      out.confidence = 'verified';
      out.note = o.isAvailable
        ? 'Jira confirms you can make this move. One rule on it is one Unlatch can\'t read.'
        : 'Jira confirms this move is hidden from you. The rule Unlatch can\'t read is the likely reason.';
    } else if (o.isAvailable === engineVisible) {
      out.confidence = 'verified';
    } else if (o.isAvailable) {
      out.state = 'available';
      out.confidence = 'disagrees';
      out.note = 'Jira shows you this move, but the rules as Unlatch read them say it shouldn\'t. Trust Jira here.';
    } else {
      out.state = 'hidden';
      out.confidence = 'disagrees';
      out.note = 'Jira hides this move from you, but Unlatch found no rule that should. Something it can\'t see is in play.';
    }
    return out;
  });
}
