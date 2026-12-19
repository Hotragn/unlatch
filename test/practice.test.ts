// The practice project, as judges will see it after "Create practice project". The workflow
// here is built by the same practiceWorkflows() the app sends to Jira.

import { describe, expect, it } from 'vitest';
import { evaluateIssue } from '../src/engine/evaluate';
import { auditProject } from '../src/engine/audit';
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
    expect(problems).toContain('Legal sign-off:empty-audience');
    expect(problems.some((p) => p.includes('separation-solo'))).toBe(false);
  });
});
