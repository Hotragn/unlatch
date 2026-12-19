// The purchase-request workflow used by the tests, the evaluation and the local UI preview.
// It is the same workflow the practice project creates in Jira. Every rule is a real
// Atlassian system rule with parameters in the shape POST /rest/api/3/workflows returns.

import type { Directory, IssueSnapshot, Viewer, WorkflowModel } from '../engine/types';

export const S = {
  requested: '10001',
  review: '10002',
  awaiting: '10003',
  approved: '10004',
  sent: '10005',
  closed: '10006',
  rejected: '10007',
} as const;

export const F = {
  amount: 'customfield_10050',
  costCentre: 'customfield_10051',
  poNumber: 'customfield_10052',
  needBy: 'customfield_10053',
  budgetOwner: 'customfield_10054',
} as const;

export const ROLE = { approvers: '10100', buyers: '10101', members: '10102' } as const;
export const GROUP = { finance: 'a1b2c3d4-0000-4000-8000-000000000001' } as const;

export const PEOPLE = {
  priya: { accountId: '5f0000000000000000000001', displayName: 'Priya Raman' },
  marcus: { accountId: '5f0000000000000000000002', displayName: 'Marcus Lee' },
  dana: { accountId: '5f0000000000000000000003', displayName: 'Dana Okafor' },
  sam: { accountId: '5f0000000000000000000004', displayName: 'Sam Ortiz' },
};

export const purchaseWorkflow: WorkflowModel = {
  id: 'wf-purchase',
  name: 'Purchase request',
  scope: 'PROJECT',
  statuses: [
    { id: S.requested, name: 'Requested', category: 'new' },
    { id: S.review, name: 'In review', category: 'indeterminate' },
    { id: S.awaiting, name: 'Awaiting approval', category: 'indeterminate' },
    { id: S.approved, name: 'Approved', category: 'indeterminate' },
    { id: S.sent, name: 'Sent to supplier', category: 'indeterminate' },
    { id: S.closed, name: 'Closed', category: 'done' },
    { id: S.rejected, name: 'Rejected', category: 'done' },
  ],
  transitions: [
    { id: '1', name: 'Create', type: 'INITIAL', toStatusId: S.requested, fromStatusIds: [] },
    { id: '11', name: 'Start review', type: 'DIRECTED', toStatusId: S.review, fromStatusIds: [S.requested] },
    {
      id: '21', name: 'Send for approval', type: 'DIRECTED', toStatusId: S.awaiting, fromStatusIds: [S.review],
      validators: [{ ruleKey: 'system:validate-field-value', parameters: { ruleType: 'fieldRequired', fieldsRequired: F.amount, ignoreContext: 'false', errorMessage: '' } }],
      screenFieldIds: [F.amount],
    },
    {
      id: '31', name: 'Approve', type: 'DIRECTED', toStatusId: S.approved, fromStatusIds: [S.awaiting],
      conditions: {
        operation: 'ALL',
        conditions: [
          { ruleKey: 'system:restrict-issue-transition', parameters: { roleIds: ROLE.approvers } },
          { ruleKey: 'system:separation-of-duties', parameters: { fromStatusId: S.review, toStatusId: S.awaiting } },
        ],
      },
    },
    {
      id: '32', name: 'Reject', type: 'DIRECTED', toStatusId: S.rejected, fromStatusIds: [S.awaiting],
      conditions: { operation: 'ALL', conditions: [{ ruleKey: 'system:restrict-issue-transition', parameters: { roleIds: ROLE.approvers } }] },
    },
    {
      id: '41', name: 'Send to supplier', type: 'DIRECTED', toStatusId: S.sent, fromStatusIds: [S.approved],
      conditions: { operation: 'ALL', conditions: [{ ruleKey: 'system:restrict-issue-transition', parameters: { roleIds: ROLE.buyers, accountIds: 'allow-assignee' } }] },
      validators: [
        { ruleKey: 'system:validate-field-value', parameters: { ruleType: 'fieldRequired', fieldsRequired: F.costCentre, ignoreContext: 'false', errorMessage: 'Finance needs a cost centre before anything goes out.' } },
        { ruleKey: 'system:validate-field-value', parameters: { ruleType: 'fieldMatchesRegularExpression', fieldKey: F.poNumber, regexp: '^PO-\\d{5}$', errorMessage: 'PO number must look like PO-12345.' } },
      ],
      screenFieldIds: [F.poNumber],
    },
    {
      id: '51', name: 'Close', type: 'DIRECTED', toStatusId: S.closed, fromStatusIds: [S.sent],
      conditions: { operation: 'ALL', conditions: [{ ruleKey: 'system:parent-or-child-blocking-condition', parameters: { blocker: 'CHILD', statusIds: S.closed } }] },
    },
    {
      id: '52', name: 'Mark delivered', type: 'DIRECTED', toStatusId: S.closed, fromStatusIds: [S.sent],
      conditions: { operation: 'ALL', conditions: [{ ruleKey: 'system:restrict-from-all-users', parameters: { restrictMode: 'users' } }] },
    },
    {
      id: '61', name: 'Archive to ledger', type: 'DIRECTED', toStatusId: S.closed, fromStatusIds: [S.approved],
      conditions: { operation: 'ALL', conditions: [{ ruleKey: 'ari:cloud:ecosystem::extension/ledger-sync/condition', parameters: {} }] },
    },
    {
      id: '91', name: 'Withdraw', type: 'GLOBAL', toStatusId: S.rejected, fromStatusIds: [],
      conditions: {
        operation: 'ANY',
        conditions: [
          { ruleKey: 'system:restrict-issue-transition', parameters: { accountIds: 'allow-reporter' } },
          { ruleKey: 'system:restrict-issue-transition', parameters: { permissionKeys: 'ADMINISTER_PROJECTS' } },
        ],
      },
    },
  ],
};

export const purchaseDirectory: Directory = {
  statuses: Object.fromEntries(purchaseWorkflow.statuses.map((s) => [s.id, s])),
  fields: {
    [F.amount]: { id: F.amount, name: 'Amount', type: 'number' },
    [F.costCentre]: { id: F.costCentre, name: 'Cost centre', type: 'option' },
    [F.poNumber]: { id: F.poNumber, name: 'PO number', type: 'string' },
    [F.needBy]: { id: F.needBy, name: 'Needed by', type: 'date' },
    [F.budgetOwner]: { id: F.budgetOwner, name: 'Budget owner', type: 'user' },
  },
  roles: {
    [ROLE.approvers]: { id: ROLE.approvers, name: 'Finance approvers', members: [PEOPLE.dana, PEOPLE.marcus] },
    [ROLE.buyers]: { id: ROLE.buyers, name: 'Buyers', members: [PEOPLE.sam] },
    [ROLE.members]: { id: ROLE.members, name: 'Member', members: [PEOPLE.priya, PEOPLE.marcus, PEOPLE.dana, PEOPLE.sam] },
  },
  groups: {
    [GROUP.finance]: { id: GROUP.finance, name: 'finance-team', members: [PEOPLE.dana] },
  },
  permissionNames: { ADMINISTER_PROJECTS: 'Administer projects', TRANSITION_ISSUES: 'Transition work items' },
};

export function viewer(person: { accountId: string; displayName: string }, roleIds: string[], extra: Partial<Viewer> = {}): Viewer {
  return {
    accountId: person.accountId,
    displayName: person.displayName,
    roleIds,
    groupIds: [],
    permissions: { TRANSITION_ISSUES: true, BROWSE_PROJECTS: true, ADMINISTER_PROJECTS: false },
    ...extra,
  };
}

export function issue(statusId: string, extra: Partial<IssueSnapshot> = {}): IssueSnapshot {
  return {
    key: 'PUR-12',
    id: '10212',
    projectId: '10000',
    projectKey: 'PUR',
    issueTypeId: '10010',
    statusId,
    reporterAccountId: PEOPLE.priya.accountId,
    reporterName: PEOPLE.priya.displayName,
    assigneeAccountId: PEOPLE.sam.accountId,
    assigneeName: PEOPLE.sam.displayName,
    fields: { summary: 'Standing desks for the Leeds office', [F.amount]: 1840 },
    children: [],
    statusHistory: [],
    ...extra,
  };
}
