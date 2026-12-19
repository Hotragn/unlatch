// The practice project as sample data. The workflows are produced by the same
// practiceWorkflows() the app sends to Jira, and the items mirror what the practice
// project seeds, so the local preview and the screenshots show what a judge will see
// after clicking "Create practice project". Only the ids and the people are invented.

import type { Directory, IssueSnapshot, Member, Viewer, WorkflowModel } from '../engine/types';
import { practiceWorkflows } from '../jira/practice';
import { mapWorkflows } from '../jira/mappers';

export const S = {
  requested: '10001',
  review: '10002',
  awaiting: '10003',
  approved: '10004',
  ordered: '10005',
  closed: '10006',
  rejected: '10007',
  subTodo: '10011',
  subDone: '10012',
} as const;

const MAIN: [string, string, 'TODO' | 'IN_PROGRESS' | 'DONE'][] = [
  ['Requested', S.requested, 'TODO'], ['In review', S.review, 'IN_PROGRESS'], ['Awaiting approval', S.awaiting, 'IN_PROGRESS'],
  ['Approved', S.approved, 'IN_PROGRESS'], ['Ordered', S.ordered, 'IN_PROGRESS'], ['Closed', S.closed, 'DONE'], ['Rejected', S.rejected, 'DONE'],
];
const SUB: [string, string, 'TODO' | 'DONE'][] = [['To Do', S.subTodo, 'TODO'], ['Done', S.subDone, 'DONE']];

export const ROLE = { approvers: '10100', legal: '10101', members: '10102' } as const;
export const TYPE = { task: '10010', subtask: '10011' } as const;
export const F = { due: 'duedate', description: 'description' } as const;

const ref: Record<string, string> = {};
for (const [name, id] of MAIN) { ref[name] = id; ref[`main:${name}:id`] = id; }
for (const [name, id] of SUB) { ref[`sub:${name}`] = id; ref[`sub:${name}:id`] = id; }

const statusesJson = [...MAIN, ...SUB].map(([name, id, statusCategory]) => ({ id, name, statusCategory, statusReference: id }));
const [mainJson, subJson] = practiceWorkflows(ref, ROLE.approvers, { legalRoleId: ROLE.legal });
export const [practiceWorkflow, subtaskWorkflow]: WorkflowModel[] = mapWorkflows({ statuses: statusesJson, workflows: [mainJson, subJson] });
// The gateway reads each move's screen for moves with a required-field validator; these
// moves have no screen, so it records an empty field list. Do the same, so the preview's
// audit is the one a judge sees on the live practice project.
for (const t of practiceWorkflow.transitions) {
  if ((t.validators ?? []).some((v) => v.ruleKey === 'system:validate-field-value' && v.parameters?.ruleType === 'fieldRequired')) t.screenFieldIds = [];
}

export const PEOPLE = {
  priya: { accountId: '5f0000000000000000000001', displayName: 'Priya Raman' },
  alex: { accountId: '5f0000000000000000000005', displayName: 'Alex Chen' },
  dana: { accountId: '5f0000000000000000000003', displayName: 'Dana Okafor' },
  marcus: { accountId: '5f0000000000000000000002', displayName: 'Marcus Lee' },
  sam: { accountId: '5f0000000000000000000004', displayName: 'Sam Ortiz' },
} satisfies Record<string, Member>;

export const practiceDirectory: Directory = {
  statuses: Object.fromEntries([...practiceWorkflow.statuses, ...subtaskWorkflow.statuses].map((s) => [s.id, s])),
  fields: {
    [F.due]: { id: F.due, name: 'Due date', type: 'date' },
    [F.description]: { id: F.description, name: 'Description', type: 'string' },
  },
  roles: {
    [ROLE.approvers]: { id: ROLE.approvers, name: 'Finance approvers (practice)', members: [PEOPLE.dana, PEOPLE.marcus] },
    [ROLE.legal]: { id: ROLE.legal, name: 'Legal reviewers (practice)', members: [] },
    [ROLE.members]: { id: ROLE.members, name: 'Member', members: Object.values(PEOPLE) },
  },
  groups: {},
  permissionNames: { ADMINISTER_PROJECTS: 'Administer projects', TRANSITION_ISSUES: 'Transition work items' },
};

export function practiceViewer(person: Member, roleIds: string[], extra: Partial<Viewer> = {}): Viewer {
  return {
    accountId: person.accountId,
    displayName: person.displayName,
    roleIds,
    groupIds: [],
    permissions: { TRANSITION_ISSUES: true, BROWSE_PROJECTS: true, ADMINISTER_PROJECTS: false },
    ...extra,
  };
}

const DUE = '2027-01-15';

function item(key: string, id: string, statusId: string, summary: string, extra: Partial<IssueSnapshot> = {}): IssueSnapshot {
  return {
    key, id, projectId: '10900', projectKey: 'UNLP', issueTypeId: TYPE.task, statusId,
    reporterAccountId: PEOPLE.priya.accountId, reporterName: PEOPLE.priya.displayName,
    fields: { summary },
    children: [], statusHistory: [],
    ...extra,
  };
}

const step = (from: string, to: string, at: string) => ({ fromStatusId: from, toStatusId: to, authorAccountId: PEOPLE.priya.accountId, at });

/** The items the practice project creates, in the states it leaves them in. */
export function practiceItems(): Record<string, IssueSnapshot> {
  const subtask = (key: string, id: string, summary: string, done: boolean): IssueSnapshot => ({
    ...item(key, id, done ? S.subDone : S.subTodo, summary),
    issueTypeId: TYPE.subtask,
    parent: { key: 'UNLP-2', statusId: S.review, statusName: 'In review' },
  });
  const subs = [
    subtask('UNLP-3', '10903', 'Quote from supplier A', true),
    subtask('UNLP-4', '10904', 'Quote from supplier B', false),
    subtask('UNLP-5', '10905', 'Quote from supplier C', false),
  ];
  const items = [
    item('UNLP-1', '10901', S.awaiting, 'Standing desks for the Leeds office', {
      fields: { summary: 'Standing desks for the Leeds office', [F.due]: DUE, [F.description]: 'Six desks, height-adjustable. Supplier: Ergo Works.' },
      statusHistory: [step(S.requested, S.review, '2026-12-18T10:02:00Z'), step(S.review, S.awaiting, '2026-12-18T10:03:00Z')],
    }),
    item('UNLP-2', '10902', S.review, 'Laptop refresh for the design team', {
      children: subs.map((s) => ({ key: s.key, statusId: s.statusId, statusName: s.statusId === S.subDone ? 'Done' : 'To Do' })),
      statusHistory: [step(S.requested, S.review, '2026-12-18T10:04:00Z')],
    }),
    item('UNLP-6', '10906', S.requested, 'Booth materials for the spring trade show', { fields: { summary: 'Booth materials for the spring trade show', [F.due]: DUE } }),
    item('UNLP-7', '10907', S.review, 'Printer toner, second floor', {
      statusHistory: [step(S.requested, S.review, '2026-12-18T10:05:00Z')],
    }),
    ...subs,
  ];
  return Object.fromEntries(items.map((i) => [i.key, i]));
}

export function workflowFor(issue: IssueSnapshot): WorkflowModel {
  return issue.issueTypeId === TYPE.subtask ? subtaskWorkflow : practiceWorkflow;
}
