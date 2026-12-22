import { describe, expect, it } from 'vitest';
import { evaluateIssue, combine, mergeOracle, MoveEvaluator } from '../src/engine/evaluate';
import { auditProject } from '../src/engine/audit';
import { toAgentAnswer } from '../src/engine/agent';
import { EvalContext } from '../src/engine/context';
import { RuleRegistry } from '../src/engine/rules';
import type { RuleConfig } from '../src/engine/types';
import {
  F, GROUP, PEOPLE, ROLE, S, issue, purchaseDirectory as dir, purchaseWorkflow as wf, viewer,
} from '../src/fixtures/purchase';

const now = () => new Date('2026-12-18T12:00:00Z');
const priya = viewer(PEOPLE.priya, [ROLE.members]);
const dana = viewer(PEOPLE.dana, [ROLE.approvers, ROLE.members]);
const sam = viewer(PEOPLE.sam, [ROLE.buyers, ROLE.members]);

function move(v: ReturnType<typeof evaluateIssue>, name: string) {
  const m = v.moves.find((x) => x.name === name);
  if (!m) throw new Error(`no move ${name}; have ${v.moves.map((x) => x.name).join(', ')}`);
  return m;
}

function rule(r: RuleConfig, statusId: string = S.awaiting, who = priya, extra = {}) {
  const ctx = new EvalContext(issue(statusId, extra), who, dir, { showNames: false });
  return RuleRegistry.default().evaluate(r, r.ruleKey.includes('validator') || r.ruleKey === 'system:validate-field-value' ? 'validator' : 'condition', ctx);
}

describe('group logic', () => {
  it('ALL: false beats unknown beats true', () => {
    expect(combine('ALL', [true, null, false])).toBe(false);
    expect(combine('ALL', [true, null])).toBe(null);
    expect(combine('ALL', [true, true])).toBe(true);
  });
  it('ANY: true beats unknown beats false', () => {
    expect(combine('ANY', [false, null, true])).toBe(true);
    expect(combine('ANY', [false, null])).toBe(null);
    expect(combine('ANY', [false, false])).toBe(false);
  });
});

describe('outgoing moves', () => {
  it('lists directed moves from the current status and global moves, never INITIAL or self-loops', () => {
    const names = MoveEvaluator.outgoing(wf, S.awaiting).map((t) => t.name);
    expect(names).toEqual(['Approve', 'Reject', 'Withdraw']);
    expect(MoveEvaluator.outgoing(wf, S.rejected).map((t) => t.name)).toEqual([]);
  });
});

describe('the requester on an item awaiting approval', () => {
  const v = evaluateIssue({ workflow: wf, issue: issue(S.awaiting), viewer: priya, directory: dir, now });

  it('hides Approve and names the role, not its members', () => {
    const m = move(v, 'Approve');
    expect(m.state).toBe('hidden');
    expect(m.reasons[0].sentence).toBe('Only the Finance approvers role can make this move.');
    expect(m.whoCanAct?.[0]).toMatchObject({ kind: 'role', name: 'Finance approvers', memberCount: 2 });
    expect(m.whoCanAct?.[0].members).toBeUndefined();
    expect(m.reasons[0].fix?.type).toBe('ask');
  });

  it('lets the reporter withdraw through the ANY group, and drops the failing sibling', () => {
    const m = move(v, 'Withdraw');
    expect(m.state).toBe('available');
    expect(m.reasons).toHaveLength(1);
    expect(m.reasons[0].sentence).toBe('You can make this move because you reported it.');
  });

  it('summarises and stamps', () => {
    expect(v.summary).toEqual({ available: 1, blocked: 2, unknown: 0 });
    expect(v.oracle).toBe('not-applicable');
    expect(v.computedAt).toBe('2026-12-18T12:00:00.000Z');
  });
});

describe('members are shown only when the admin opts in', () => {
  it('includes role members with showNames', () => {
    const v = evaluateIssue({ workflow: wf, issue: issue(S.awaiting), viewer: priya, directory: dir, settings: { showNames: true }, now });
    expect(move(v, 'Approve').whoCanAct?.[0].members?.map((m) => m.displayName)).toEqual(['Dana Okafor', 'Marcus Lee']);
  });
});

describe('separation of duties', () => {
  const history = [{ fromStatusId: S.review, toStatusId: S.awaiting, authorAccountId: PEOPLE.dana.accountId, at: '2026-12-10T10:00:00Z' }];
  it('blocks the approver who sent it for approval', () => {
    const v = evaluateIssue({ workflow: wf, issue: issue(S.awaiting, { statusHistory: history }), viewer: dana, directory: dir, now });
    const m = move(v, 'Approve');
    expect(m.state).toBe('hidden');
    expect(m.reasons[0].sentence).toBe('You moved this item from In review to Awaiting approval, so someone else has to make this move.');
  });
  it('lets a different approver through', () => {
    const marcus = viewer(PEOPLE.marcus, [ROLE.approvers]);
    const v = evaluateIssue({ workflow: wf, issue: issue(S.awaiting, { statusHistory: history }), viewer: marcus, directory: dir, now });
    expect(move(v, 'Approve').state).toBe('available');
  });
});

describe('validators make a move checked-on-submit, with a fix', () => {
  it('needs Cost centre and a PO number in the right format', () => {
    const v = evaluateIssue({ workflow: wf, issue: issue(S.approved, { fields: { [F.poNumber]: 'PO-123' } }), viewer: sam, directory: dir, now });
    const m = move(v, 'Send to supplier');
    expect(m.state).toBe('checked-on-submit');
    const failing = m.reasons.filter((r) => r.passed === false);
    expect(failing.map((r) => r.sentence)).toEqual([
      'Cost centre has to be filled in for this move.',
      'PO number must look like PO-12345.',
    ]);
    expect(failing[0].fix).toEqual({ type: 'fill-field', fieldId: F.costCentre, fieldName: 'Cost centre', fieldType: 'option' });
    expect(failing[0].detail).toBe('Your admin\'s message: "Finance needs a cost centre before anything goes out."');
  });
  it('becomes available once the fields are right', () => {
    const v = evaluateIssue({ workflow: wf, issue: issue(S.approved, { fields: { [F.costCentre]: { id: '1', value: 'CC-40 Facilities' }, [F.poNumber]: 'PO-12345' } }), viewer: sam, directory: dir, now });
    expect(move(v, 'Send to supplier').state).toBe('available');
  });
  it('assignee criterion lets the assignee through even without the Buyers role', () => {
    const v = evaluateIssue({ workflow: wf, issue: issue(S.approved, { assigneeAccountId: PEOPLE.priya.accountId }), viewer: priya, directory: dir, now });
    expect(move(v, 'Send to supplier').reasons.find((r) => r.passed === true)?.sentence).toBe('You can make this move because you are the assignee.');
  });
});

describe('children, automation and app rules', () => {
  const children = [
    { key: 'PUR-14', statusId: S.sent, statusName: 'Sent to supplier' },
    { key: 'PUR-15', statusId: S.requested, statusName: 'Requested' },
    { key: 'PUR-16', statusId: S.closed, statusName: 'Closed' },
  ];
  const v = evaluateIssue({ workflow: wf, issue: issue(S.sent, { children }), viewer: sam, directory: dir, now });

  it('names the sub-tasks that block Close and offers to open them', () => {
    const m = move(v, 'Close');
    expect(m.state).toBe('hidden');
    expect(m.reasons[0].sentence).toBe("2 sub-tasks aren't in Closed yet.");
    expect(m.reasons[0].detail).toBe('PUR-14 (Sent to supplier), PUR-15 (Requested)');
    expect(m.reasons[0].fix).toEqual({ type: 'open-items', issueKeys: ['PUR-14', 'PUR-15'] });
  });
  it('says automation makes the move', () => {
    expect(move(v, 'Mark delivered').reasons[0].sentence).toBe('Nobody makes this move by hand. Automation or an integration makes it.');
  });
  it("says it can't check another app's rule", () => {
    const a = evaluateIssue({ workflow: wf, issue: issue(S.approved), viewer: sam, directory: dir, now });
    const m = move(a, 'Archive to ledger');
    expect(m.state).toBe('unknown');
    expect(m.reasons[0].sentence).toBe("This move also depends on another app. Unlatch can't check that rule.");
  });
});

describe('no permission to transition', () => {
  it('hides every move with one plain reason', () => {
    const v = evaluateIssue({ workflow: wf, issue: issue(S.requested), viewer: viewer(PEOPLE.priya, [], { permissions: { TRANSITION_ISSUES: false } }), directory: dir, now });
    expect(v.moves.every((m) => m.state === 'hidden' && m.reasons[0].kind === 'permission')).toBe(true);
  });
});

describe('oracle merge', () => {
  const base = evaluateIssue({ workflow: wf, issue: issue(S.approved), viewer: sam, directory: dir, now });
  it('marks agreement as verified', () => {
    const v = evaluateIssue({ workflow: wf, issue: issue(S.approved), viewer: sam, directory: dir, now, oracle: [{ id: '41', isAvailable: true }, { id: '61', isAvailable: false }, { id: '91', isAvailable: false }] });
    expect(v.oracle).toBe('used');
    expect(move(v, 'Send to supplier').confidence).toBe('verified');
    const archive = move(v, 'Archive to ledger');
    expect(archive.state).toBe('hidden');
    expect(archive.confidence).toBe('verified');
    expect(archive.note).toMatch(/likely reason/);
  });
  it('says so when Jira disagrees, and takes Jira\'s state', () => {
    const merged = mergeOracle(base.moves, [{ id: '91', isAvailable: true }]);
    const w = merged.find((m) => m.transitionId === '91')!;
    expect(w.state).toBe('available');
    expect(w.confidence).toBe('disagrees');
  });
  it('ignores the oracle for See as, and reports an unavailable oracle', () => {
    const seeAs = evaluateIssue({ workflow: wf, issue: issue(S.approved), viewer: { ...sam, seeAs: true }, directory: dir, now, oracle: [{ id: '41', isAvailable: false }] });
    expect(seeAs.oracle).toBe('not-applicable');
    expect(move(seeAs, 'Send to supplier').confidence).toBe('computed');
    const none = evaluateIssue({ workflow: wf, issue: issue(S.approved), viewer: sam, directory: dir, now, oracle: null });
    expect(none.oracle).toBe('unavailable');
  });
  it('lists required screen fields', () => {
    const merged = mergeOracle(base.moves, [{ id: '41', isAvailable: true, fields: { [F.poNumber]: { required: true, name: 'PO number' }, summary: { required: true, name: 'Summary', hasDefaultValue: true } } }]);
    expect(merged.find((m) => m.transitionId === '41')!.screenAsks).toEqual(['PO number']);
  });
});

describe('every other system rule', () => {
  it('restrict-issue-transition: group, permission, user fields, deny field', () => {
    expect(rule({ ruleKey: 'system:restrict-issue-transition', parameters: { groupIds: GROUP.finance } }).sentence).toBe('Only the finance-team group can make this move.');
    expect(rule({ ruleKey: 'system:restrict-issue-transition', parameters: { groupIds: GROUP.finance } }, S.awaiting, { ...priya, groupIds: [GROUP.finance] }).passed).toBe(true);
    expect(rule({ ruleKey: 'system:restrict-issue-transition', parameters: { permissionKeys: 'ADMINISTER_PROJECTS' } }).sentence).toBe('Only people with the Administer projects permission can make this move.');
    const owner = { [F.budgetOwner]: { accountId: PEOPLE.priya.accountId, displayName: 'Priya Raman' } };
    expect(rule({ ruleKey: 'system:restrict-issue-transition', parameters: { allowUserCustomFields: F.budgetOwner } }, S.awaiting, priya, { fields: owner }).passed).toBe(true);
    const denied = rule({ ruleKey: 'system:restrict-issue-transition', parameters: { roleIds: ROLE.members, denyUserCustomFields: F.budgetOwner } }, S.awaiting, priya, { fields: owner });
    expect(denied.passed).toBe(false);
    expect(denied.sentence).toMatch(/Budget owner/);
  });

  it('previous-status condition and validator', () => {
    const hist = [{ fromStatusId: S.review, toStatusId: S.awaiting, at: '2026-12-01T00:00:00Z' }];
    expect(rule({ ruleKey: 'system:previous-status-condition', parameters: { previousStatusIds: S.review } }, S.awaiting, priya, { statusHistory: hist }).passed).toBe(true);
    expect(rule({ ruleKey: 'system:previous-status-condition', parameters: { previousStatusIds: S.review, not: 'true' } }, S.awaiting, priya, { statusHistory: hist }).passed).toBe(false);
    const v = rule({ ruleKey: 'system:previous-status-validator', parameters: { previousStatusIds: S.approved, mostRecentStatusOnly: 'true' } }, S.awaiting, priya, { statusHistory: hist });
    expect(v.passed).toBe(false);
    expect(v.kind).toBe('validator');
    expect(v.sentence).toBe('This move is only allowed after the item has just come from Approved.');
  });

  it('check-field-value: number, option id, string', () => {
    const num = { ruleKey: 'system:check-field-value', parameters: { fieldId: F.amount, fieldValue: '["5000"]', comparator: '<', comparisonType: 'NUMBER' } };
    expect(rule(num).passed).toBe(true);
    expect(rule(num, S.awaiting, priya, { fields: { [F.amount]: 9000 } }).passed).toBe(false);
    expect(rule(num, S.awaiting, priya, { fields: { [F.amount]: 9000 } }).sentence).toBe('This move needs Amount to be less than "5000".');
    const opt = { ruleKey: 'system:check-field-value', parameters: { fieldId: F.costCentre, fieldValue: '["10400"]', comparator: '=', comparisonType: 'OPTIONID' } };
    expect(rule(opt, S.awaiting, priya, { fields: { [F.costCentre]: { id: '10400', value: 'Facilities' } } }).passed).toBe(true);
    expect(rule(opt).detail).toBe('Cost centre is empty.');
  });

  it('validate-field-value: a required Comment is left to Jira, never reported as filled in', () => {
    const r = { ruleKey: 'system:validate-field-value', parameters: { ruleType: 'fieldRequired', fieldsRequired: 'comment' } };
    const noComments = rule(r, S.review, priya, { fields: { comment: { comments: [], maxResults: 0, total: 0, startAt: 0 } } });
    expect(noComments.passed).toBeNull();
    expect(noComments.sentence).toBe('This move needs a comment written with it. Jira checks that when you make the move.');
    expect(noComments.fix).toBeUndefined();
    // Other required fields on the same rule are still checked first.
    const both = rule({ ruleKey: 'system:validate-field-value', parameters: { ruleType: 'fieldRequired', fieldsRequired: `comment,${F.amount}` } }, S.review, priya, { fields: { [F.amount]: null } });
    expect(both.passed).toBe(false);
    expect(both.fix).toMatchObject({ type: 'fill-field', fieldId: F.amount });
  });

  it('validate-field-value: changed, single value, date comparisons', () => {
    expect(rule({ ruleKey: 'system:validate-field-value', parameters: { ruleType: 'fieldChanged', fieldKey: F.amount, groupsExemptFromValidation: GROUP.finance } }).sentence).toBe("You'll need to change Amount as part of this move.");
    expect(rule({ ruleKey: 'system:validate-field-value', parameters: { ruleType: 'fieldChanged', fieldKey: F.amount, groupsExemptFromValidation: GROUP.finance } }, S.awaiting, { ...priya, groupIds: [GROUP.finance] }).passed).toBe(true);
    expect(rule({ ruleKey: 'system:validate-field-value', parameters: { ruleType: 'fieldHasSingleValue', fieldKey: 'labels' } }, S.awaiting, priya, { fields: { labels: ['a', 'b'] } }).sentence).toBe('Labels can only have one value for this move. It has 2.');
    const cmp = { ruleKey: 'system:validate-field-value', parameters: { ruleType: 'dateFieldComparison', date1FieldKey: F.needBy, date2FieldKey: 'duedate', conditionSelected: '>=', includeTime: 'false' } };
    expect(rule(cmp, S.awaiting, priya, { fields: { [F.needBy]: '2027-01-10', duedate: '2027-01-05' } }).passed).toBe(true);
    expect(rule(cmp, S.awaiting, priya, { fields: { duedate: '2027-01-05' } }).sentence).toMatch(/Needed by is empty/);
    const win = { ruleKey: 'system:validate-field-value', parameters: { ruleType: 'windowDateComparison', date1FieldKey: F.needBy, date2FieldKey: 'duedate', numberOfDays: '3' } };
    expect(rule(win, S.awaiting, priya, { fields: { [F.needBy]: '2027-01-10', duedate: '2027-01-05' } }).passed).toBe(false);
    expect(rule(win, S.awaiting, priya, { fields: { [F.needBy]: '2027-01-07', duedate: '2027-01-05' } }).passed).toBe(true);
  });

  it('permission and parent validators, approvals, forms', () => {
    expect(rule({ ruleKey: 'system:check-permission-validator', parameters: { permissionKey: 'ADMINISTER_PROJECTS' } }).passed).toBe(false);
    // A permission Jira didn't answer for (an app's key) is "can't check", not "you don't have it".
    expect(rule({ ruleKey: 'system:check-permission-validator', parameters: { permissionKey: 'APP_KEY' } }).passed).toBe(null);
    expect(rule({ ruleKey: 'system:restrict-issue-transition', parameters: { permissionKeys: 'APP_KEY' } }).passed).toBe(null);
    const parent = { key: 'PUR-10', statusId: S.review, statusName: 'In review' };
    expect(rule({ ruleKey: 'system:parent-or-child-blocking-validator', parameters: { blocker: 'PARENT', statusIds: S.approved } }, S.awaiting, priya, { parent }).sentence).toBe("The parent PUR-10 has to be in Approved first. It's in In review.");
    expect(rule({ ruleKey: 'system:jsd-approvals-block-until-approved', parameters: {} }).passed).toBe(null);
    expect(rule({ ruleKey: 'system:proforma-forms-submitted', parameters: {} }).passed).toBe(null);
  });

  it('broken parameters fall back to can\'t-check instead of throwing', () => {
    expect(rule({ ruleKey: 'system:validate-field-value', parameters: { ruleType: 'fieldMatchesRegularExpression', fieldKey: F.poNumber, regexp: '([' } }).passed).toBe(null);
    expect(rule({ ruleKey: 'system:validate-field-value', parameters: { ruleType: 'somethingNew' } }).passed).toBe(null);
  });
});

describe('audit', () => {
  it('finds a role with nobody in it, a solo separation of duties, an automation-only exit and a missing screen field', () => {
    const emptyDir = { ...dir, roles: { ...dir.roles, [ROLE.approvers]: { id: ROLE.approvers, name: 'Finance approvers', members: [] } } };
    const r = auditProject({ projectKey: 'PUR', workflows: [wf], directory: emptyDir, issuesInStatus: { [S.awaiting]: ['PUR-12', 'PUR-13'] }, now });
    const approve = r.doors.filter((d) => d.name === 'Approve');
    expect(approve).toHaveLength(1);
    expect(approve[0].problem).toBe('empty-audience');
    expect(approve[0].sentence).toBe('Only the Finance approvers role can make "Approve", and nobody holds it in this project.');
    expect(approve[0].stuckIssueKeys).toEqual(['PUR-12', 'PUR-13']);
    expect(r.doors.find((d) => d.name === 'Send to supplier')?.problem).toBe('field-not-on-screen');
    expect(r.unknownRules).toBe(1);

    const soloDir = { ...dir, roles: { ...dir.roles, [ROLE.approvers]: { id: ROLE.approvers, name: 'Finance approvers', members: [PEOPLE.dana] } } };
    expect(auditProject({ projectKey: 'PUR', workflows: [wf], directory: soloDir, now }).doors.find((d) => d.name === 'Approve')?.problem).toBe('separation-solo');
  });
  it('flags a required field missing from the screen only when an open item behind the move has it empty', () => {
    const t = wf.transitions.find((x) => x.name === 'Send to supplier')!;
    const fieldId = String(t.validators!.find((v) => v.parameters?.ruleType === 'fieldRequired')!.parameters!.fieldsRequired).split(',')[0];
    const from = t.fromStatusIds[0];
    const base = { projectKey: 'PUR', workflows: [wf], directory: dir, issuesInStatus: { [from]: ['PUR-1', 'PUR-2'] }, now };
    const filled = auditProject({ ...base, issueFields: { 'PUR-1': { [fieldId]: 'x' }, 'PUR-2': { [fieldId]: 'y' } } });
    expect(filled.doors.find((d) => d.name === 'Send to supplier')).toBeUndefined();
    const oneEmpty = auditProject({ ...base, issueFields: { 'PUR-1': { [fieldId]: 'x' }, 'PUR-2': {} } });
    expect(oneEmpty.doors.find((d) => d.name === 'Send to supplier')?.stuckIssueKeys).toEqual(['PUR-2']);
  });
  it('does not flag Mark delivered while people can still Close', () => {
    const r = auditProject({ projectKey: 'PUR', workflows: [wf], directory: dir, now });
    expect(r.doors.find((d) => d.problem === 'automation-only')).toBeUndefined();
    expect(r.transitionsChecked).toBe(9);
  });
});

describe('agent answer', () => {
  it('is small, quotes the engine and filters by target status', () => {
    const v = evaluateIssue({ workflow: wf, issue: issue(S.awaiting), viewer: priya, directory: dir, now });
    const a = toAgentAnswer(v, 'approved');
    expect(a.moves).toHaveLength(1);
    expect(a.moves[0]).toMatchObject({ name: 'Approve', state: 'hidden', ask: ['Finance approvers'] });
    expect(JSON.stringify(toAgentAnswer(v)).length).toBeLessThan(20_000);
  });
});

describe('changes from the novelty re-check', () => {
  it('says nobody can make the move when the only role is empty, and offers a project admin', () => {
    const emptyDir = { ...dir, roles: { ...dir.roles, [ROLE.approvers]: { id: ROLE.approvers, name: 'Finance approvers', members: [] } } };
    const v = evaluateIssue({ workflow: wf, issue: issue(S.awaiting), viewer: priya, directory: emptyDir, now });
    const r = move(v, 'Approve').reasons[0];
    expect(r.sentence).toBe('Nobody in this project can make this move right now.');
    expect(r.detail).toBe('Only the Finance approvers role can make it, and it has no members.');
    expect(r.fix).toEqual({ type: 'ask', audiences: [{ kind: 'project-admins', id: 'project-admins', name: 'a project admin' }] });
    expect(toAgentAnswer(v, 'Approved').moves[0].ask).toEqual(['a project admin (nobody in this project holds the role)']);
  });

  it('does not say nobody when member data is unknown', () => {
    const unknownDir = { ...dir, roles: { ...dir.roles, [ROLE.approvers]: { id: ROLE.approvers, name: 'Finance approvers' } } };
    const v = evaluateIssue({ workflow: wf, issue: issue(S.awaiting), viewer: priya, directory: unknownDir, now });
    expect(move(v, 'Approve').reasons[0].sentence).toBe('Only the Finance approvers role can make this move.');
  });

  it('gives agents transition and field ids', () => {
    const v = evaluateIssue({ workflow: wf, issue: issue(S.approved), viewer: sam, directory: dir, now });
    const m = toAgentAnswer(v, 'Sent to supplier').moves[0];
    expect(m.transitionId).toBe('41');
    expect(m.needs).toEqual([{ fieldId: F.costCentre, name: 'Cost centre' }, { fieldId: F.poNumber, name: 'PO number' }]);
  });

  it('lets the sub-task rule pass when there are no sub-tasks, as Jira does (JRACLOUD-100341, Not a bug)', () => {
    const v = evaluateIssue({ workflow: wf, issue: issue(S.sent, { children: [] }), viewer: sam, directory: dir, now });
    expect(move(v, 'Close').state).toBe('available');
  });
});
