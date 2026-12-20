// The practice project, as judges will see it after "Create practice project". The workflow
// here is built by the same practiceWorkflows() the app sends to Jira.

import { describe, expect, it } from 'vitest';
import { evaluateIssue } from '../src/engine/evaluate';
import { auditProject } from '../src/engine/audit';
import { planMove } from '../src/engine/agent';
import { PRACTICE_ITEMS, practiceGuide } from '../src/jira/practice';
import { PEOPLE, ROLE, practiceDirectory, practiceItems, practiceViewer, practiceWorkflow, subtaskWorkflow, workflowFor } from '../src/fixtures/practice';

const priya = practiceViewer(PEOPLE.priya, [ROLE.members]);
const dana = practiceViewer(PEOPLE.dana, [ROLE.approvers, ROLE.members]);
const sam = practiceViewer(PEOPLE.sam, [ROLE.members]);

function verdict(key: string, viewer = priya) {
  const issue = practiceItems()[key];
  return evaluateIssue({ workflow: workflowFor(issue), issue, viewer, directory: practiceDirectory, settings: { showNames: false } });
}
const move = (key: string, name: string, viewer = priya) => verdict(key, viewer).moves.find((m) => m.name === name)!;

describe('practice project', () => {
  it('lets a Finance approver approve the desks, and not the requester', () => {
    expect(move('UNLP-1', 'Approve', dana).state).toBe('available');
    const p = move('UNLP-1', 'Approve', priya);
    expect(p.state).toBe('hidden');
    expect(p.reasons[0].sentence).toBe('Only the Finance approvers (practice) role can make this move.');
  });

  it('explains Withdraw as reporter OR project admin, in one sentence', () => {
    expect(move('UNLP-1', 'Withdraw', priya).state).toBe('available');
    const s = move('UNLP-1', 'Withdraw', sam);
    expect(s.state).toBe('hidden');
    const failing = s.reasons.filter((r) => r.passed === false);
    expect(failing).toHaveLength(1);
    expect(failing[0].sentence).toBe('Only the reporter or people with the Administer projects permission can make this move.');
    expect(failing[0].fix).toMatchObject({ type: 'ask', audiences: [{ kind: 'reporter' }, { kind: 'permission', id: 'ADMINISTER_PROJECTS' }] });
  });

  it('blocks the laptops on two open quotes and asks for the due date on submit', () => {
    const m = move('UNLP-2', 'Send for approval');
    expect(m.state).toBe('hidden');
    expect(m.reasons.find((r) => r.ruleKey === 'system:parent-or-child-blocking-condition')?.detail).toContain('UNLP-4');
    const toner = move('UNLP-7', 'Send for approval');
    expect(toner.state).toBe('checked-on-submit');
    expect(toner.reasons.find((r) => r.passed === false)?.fix).toMatchObject({ type: 'fill-field', fieldId: 'duedate' });
  });

  it('shows Legal sign-off on the desks as a move nobody can make', () => {
    const legal = move('UNLP-1', 'Legal sign-off', dana);
    expect(legal.state).toBe('hidden');
    expect(legal.reasons[0].sentence).toBe('Nobody in this project can make this move right now.');
    expect(legal.reasons[0].fix).toMatchObject({ audiences: [{ kind: 'project-admins' }] });
  });

  it('offers no Withdraw from Closed', () => {
    const issue = { ...practiceItems()['UNLP-6'], statusId: '10006' };
    const v = evaluateIssue({ workflow: practiceWorkflow, issue, viewer: priya, directory: practiceDirectory });
    expect(v.moves).toHaveLength(0);
  });

  it('audits to the empty legal role and the automation-only move, not to false alarms', () => {
    const items = practiceItems();
    const issuesInStatus: Record<string, string[]> = {};
    for (const i of Object.values(items)) (issuesInStatus[i.statusId] ??= []).push(i.key);
    const audit = auditProject({ projectKey: 'UNLP', workflows: [practiceWorkflow, subtaskWorkflow], directory: practiceDirectory, issuesInStatus });
    const problems = audit.doors.map((d) => `${d.name}:${d.problem}`).sort();
    // What the live audit shows on a fresh practice project (the gateway marks screenless moves).
    expect(problems).toContain('Legal sign-off:empty-audience');
    const withFields = auditProject({ projectKey: 'UNLP', workflows: [practiceWorkflow, subtaskWorkflow], directory: practiceDirectory, issuesInStatus, issueFields: Object.fromEntries(Object.values(items).map((i) => [i.key, i.fields])) });
    expect(withFields.doors.map((d) => `${d.name}:${d.problem}`).sort()).toEqual(['Legal sign-off:empty-audience', 'Send for approval:field-not-on-screen']);
    // Only items in In review with no due date: the laptops and the toner.
    expect(withFields.doors.find((d) => d.problem === 'field-not-on-screen')?.stuckIssueKeys.sort()).toEqual(['UNLP-2', 'UNLP-7']);
    expect(withFields.doors.find((d) => d.problem === 'empty-audience')?.stuckIssueKeys).toEqual(['UNLP-1']);
  });

  describe('make-move pre-flight', () => {
    const types = { duedate: 'date', description: 'string' };
    it('never attempts a move the rules hide, and returns the reasons', () => {
      const plan = planMove(verdict('UNLP-1', sam), 'Approve', {}, types);
      expect(plan.kind).toBe('blocked');
      if (plan.kind === 'blocked') expect(plan.answer.moves[0].why[0]).toBe('Only the Finance approvers (practice) role can make this move.');
    });
    it('asks for a missing field, then goes ahead once it is given', () => {
      const first = planMove(verdict('UNLP-7'), 'send for approval', {}, types);
      expect(first).toMatchObject({ kind: 'blocked', missing: [{ fieldId: 'duedate', name: 'Due date' }] });
      expect(planMove(verdict('UNLP-7'), 'Send for approval', { duedate: '15 Jan' }, types)).toMatchObject({ kind: 'blocked', problems: ['Due date needs a date like 2027-01-15.'] });
      expect(planMove(verdict('UNLP-7'), 'Awaiting approval', { duedate: '2027-01-15' }, types)).toMatchObject({ kind: 'go', fields: { duedate: '2027-01-15' } });
    });
    it('does not let a field value get past a hiding rule', () => {
      // Laptops: open sub-tasks hide the move, so a due date alone doesn't make it.
      expect(planMove(verdict('UNLP-2'), 'Send for approval', { duedate: '2027-01-15' }, types).kind).toBe('blocked');
    });
    it('accepts a unique partial name, never an ambiguous one', () => {
      expect(planMove(verdict('UNLP-6'), 'review', {}, types)).toMatchObject({ kind: 'go', move: { name: 'Start review' } });
      // "approv" matches Approve and Legal sign-off (to Approved): refuse to pick.
      expect(planMove(verdict('UNLP-1', dana), 'approv', {}, types).kind).toBe('no-such-move');
    });
    it('lists the real moves when the name is wrong', () => {
      expect(planMove(verdict('UNLP-6'), 'Approve', {}, types)).toEqual({ kind: 'no-such-move', moves: ['Start review (to In review)', 'Withdraw (to Rejected)'] });
    });
  });

  it('gives the guide the keys Jira really used, not assumed ones', () => {
    // Project key UNLP2 and no sub-task type: the toner becomes UNLP2-4, not UNLP-7.
    const seeded = { [PRACTICE_ITEMS.desks]: 'UNLP2-1', [PRACTICE_ITEMS.laptops]: 'UNLP2-2', [PRACTICE_ITEMS.booth]: 'UNLP2-3', [PRACTICE_ITEMS.toner]: 'UNLP2-4' };
    expect(practiceGuide({ seeded })).toEqual({ desks: 'UNLP2-1', laptops: 'UNLP2-2', booth: 'UNLP2-3', toner: 'UNLP2-4' });
    expect(practiceGuide({ seeded: { [PRACTICE_ITEMS.desks]: 'UNLP-1' } })).toEqual({ desks: 'UNLP-1' });
    expect(practiceGuide({})).toEqual({});
  });
});
