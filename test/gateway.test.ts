import { describe, expect, it } from 'vitest';
import { JiraGateway, p, type Requester } from '../src/jira/gateway';
import { mapOracle, mapWorkflows, mapIssue, referencedAudiences, jiraError } from '../src/jira/mappers';
import { practiceWorkflows, PracticeProject, type PracticeRecord } from '../src/jira/practice';

// Payloads in the shapes documented in the Jira Cloud REST v3 OpenAPI spec.
const workflowsResponse = {
  statuses: [
    { id: '10003', name: 'Awaiting approval', statusCategory: 'IN_PROGRESS', statusReference: 'ref-await', scope: { type: 'GLOBAL' } },
    { id: '10004', name: 'Approved', statusCategory: 'IN_PROGRESS', statusReference: 'ref-appr', scope: { type: 'GLOBAL' } },
    { id: '10007', name: 'Rejected', statusCategory: 'DONE', statusReference: 'ref-rej', scope: { type: 'GLOBAL' } },
  ],
  workflows: [{
    id: 'wf-1', name: 'Purchase request', scope: { type: 'GLOBAL' },
    statuses: [{ statusReference: 'ref-await' }, { statusReference: 'ref-appr' }, { statusReference: 'ref-rej' }],
    transitions: [
      { id: '1', name: 'Create', type: 'INITIAL', toStatusReference: 'ref-await', links: [] },
      {
        id: '31', name: 'Approve', type: 'DIRECTED', toStatusReference: 'ref-appr',
        links: [{ fromStatusReference: 'ref-await', fromPort: 0, toPort: 1 }],
        conditions: { operation: 'ALL', conditions: [{ id: 'c1', ruleKey: 'system:restrict-issue-transition', parameters: { roleIds: '10100' } }], conditionGroups: [] },
        validators: [],
        transitionScreen: { ruleKey: 'system:transition-screen', parameters: { screenId: '10020' } },
      },
      {
        id: '91', name: 'Withdraw', type: 'GLOBAL', toStatusReference: 'ref-rej', links: [],
        conditions: { operation: 'ANY', conditions: [{ ruleKey: 'system:restrict-issue-transition', parameters: { accountIds: 'allow-reporter' } }], conditionGroups: [] },
      },
    ],
  }],
};

const issueResponse = {
  id: '10212', key: 'PUR-12',
  fields: {
    summary: 'Standing desks', project: { id: '10000', key: 'PUR' }, issuetype: { id: '10010' },
    status: { id: '10003', name: 'Awaiting approval', statusCategory: { key: 'indeterminate' } },
    reporter: { accountId: 'u-priya', displayName: 'Priya Raman' },
    assignee: null, subtasks: [],
  },
  changelog: { histories: [{ author: { accountId: 'u-priya' }, created: '2026-12-10T10:00:00.000+0000', items: [{ field: 'status', fieldId: 'status', from: '10002', to: '10003' }] }] },
};

class FakeJira implements Requester {
  calls: { who: string; path: string; method: string; body?: unknown }[] = [];
  constructor(private readonly routes: Record<string, (body?: any) => { status: number; body: any }>) {}
  private handle(who: string, path: string, init?: { method?: string; body?: unknown }) {
    const method = init?.method ?? 'GET';
    this.calls.push({ who, path, method, body: init?.body });
    const key = `${method} ${path.split('?')[0]}`;
    const h = this.routes[key] ?? this.routes[`${who} ${key}`];
    return Promise.resolve(h ? h(init?.body) : { status: 404, body: { errorMessages: [`no route ${key}`] } });
  }
  asUser(path: string, init?: { method?: string; body?: unknown }) { return this.handle('user', path, init); }
  asApp(path: string, init?: { method?: string; body?: unknown }) { return this.handle('app', path, init); }
}

describe('mappers', () => {
  it('maps the bulk workflows response, resolving status references to ids', () => {
    const [wf] = mapWorkflows(workflowsResponse);
    expect(wf.statuses.map((s) => [s.id, s.category])).toEqual([['10003', 'indeterminate'], ['10004', 'indeterminate'], ['10007', 'done']]);
    const approve = wf.transitions.find((t) => t.id === '31')!;
    expect(approve.fromStatusIds).toEqual(['10003']);
    expect(approve.toStatusId).toBe('10004');
    expect(approve.conditions?.conditions?.[0].parameters).toEqual({ roleIds: '10100' });
    expect(wf.transitions.find((t) => t.id === '91')!.type).toBe('GLOBAL');
  });

  it('maps an issue with changelog status history', () => {
    const i = mapIssue(issueResponse, [{ key: 'PUR-14', fields: { status: { id: '10001', name: 'Requested' } } }]);
    expect(i.statusHistory).toEqual([{ fromStatusId: '10002', toStatusId: '10003', authorAccountId: 'u-priya', at: '2026-12-10T10:00:00.000+0000' }]);
    expect(i.children).toEqual([{ key: 'PUR-14', statusId: '10001', statusName: 'Requested' }]);
    expect(i.reporterAccountId).toBe('u-priya');
  });

  it('maps the transitions oracle, treating a missing isAvailable as available', () => {
    const o = mapOracle({ transitions: [{ id: '31', isAvailable: false, to: { id: '10004' } }, { id: '91', to: { id: '10007' }, fields: { duedate: { required: true, name: 'Due date' } } }] });
    expect(o[0]).toMatchObject({ id: '31', isAvailable: false, toStatusId: '10004' });
    expect(o[1]).toMatchObject({ id: '91', isAvailable: true });
    expect(o[1].fields?.duedate).toEqual({ required: true, name: 'Due date', hasDefaultValue: false });
  });

  it('collects referenced roles, groups and permissions', () => {
    const r = referencedAudiences(mapWorkflows(workflowsResponse)[0].transitions);
    expect([...r.roleIds]).toEqual(['10100']);
    expect(r.permissionKeys.has('TRANSITION_ISSUES')).toBe(true);
  });

  it('turns Jira error bodies into one sentence', () => {
    expect(jiraError({ errorMessages: ['You do not have permission.'] }, 403)).toBe('You do not have permission.');
    expect(jiraError({ errors: { duedate: 'Due date is required.' } }, 400)).toBe('Due date is required.');
    expect(jiraError(undefined, 404)).toMatch(/couldn't find/);
  });

  it('encodes path values', () => {
    expect(p`/rest/api/3/issue/${'PUR-12/../x'}`).toBe('/rest/api/3/issue/PUR-12%2F..%2Fx');
  });
});

describe('gateway.verdict end to end against a fake Jira', () => {
  const routes = {
    'GET /rest/api/3/issue/PUR-12': () => ({ status: 200, body: issueResponse }),
    'POST /rest/api/3/search/jql': () => ({ status: 200, body: { issues: [] } }),
    'POST /rest/api/3/workflows': () => ({ status: 200, body: workflowsResponse }),
    'GET /rest/api/3/field': () => ({ status: 200, body: [{ id: 'duedate', name: 'Due date', schema: { type: 'date' } }] }),
    'GET /rest/api/3/project/PUR/role/10100': () => ({ status: 200, body: { id: 10100, name: 'Finance approvers', actors: [{ displayName: 'Dana Okafor', type: 'atlassian-user-role-actor', actorUser: { accountId: 'u-dana' } }, { displayName: 'finance', type: 'atlassian-group-role-actor', actorGroup: { name: 'finance', groupId: 'g-fin' } }] } }),
    'GET /rest/api/3/group/member': () => ({ status: 200, body: { isLast: true, values: [{ accountId: 'u-marcus', displayName: 'Marcus Lee' }] } }),
    'GET /rest/api/3/user/groups': () => ({ status: 200, body: [{ name: 'staff', groupId: 'g-staff' }] }),
    'GET /rest/api/3/mypermissions': () => ({ status: 200, body: { permissions: { TRANSITION_ISSUES: { havePermission: true }, ADMINISTER_PROJECTS: { havePermission: false }, BROWSE_PROJECTS: { havePermission: true } } } }),
    'GET /rest/api/3/user': () => ({ status: 200, body: { displayName: 'Priya Raman' } }),
    'GET /rest/api/3/issue/PUR-12/transitions': () => ({ status: 200, body: { transitions: [{ id: '31', isAvailable: false, to: { id: '10004' } }, { id: '91', isAvailable: true, to: { id: '10007' } }] } }),
    'POST /rest/api/3/permissions/check': () => ({ status: 200, body: { projectPermissions: [{ permission: 'TRANSITION_ISSUES', issues: [10212] }] } }),
  };

  it('returns a verified verdict for the caller, naming the role and counting members through groups', async () => {
    const jira = new FakeJira(routes);
    const v = await new JiraGateway(jira).verdict({ issueKey: 'PUR-12', accountId: 'u-priya', settings: { showNames: false } });
    expect(v.oracle).toBe('used');
    const approve = v.moves.find((m) => m.name === 'Approve')!;
    expect(approve).toMatchObject({ state: 'hidden', confidence: 'verified' });
    expect(approve.whoCanAct?.[0]).toMatchObject({ name: 'Finance approvers', memberCount: 2 });
    expect(approve.whoCanAct?.[0].members).toBeUndefined();
    expect(v.moves.find((m) => m.name === 'Withdraw')).toMatchObject({ state: 'available', confidence: 'verified' });
    // Reads the workflow as the app (needs admin scope), the oracle and permissions as the user.
    expect(jira.calls.find((c) => c.path === '/rest/api/3/workflows')?.who).toBe('app');
    expect(jira.calls.find((c) => c.path.startsWith('/rest/api/3/issue/PUR-12/transitions'))?.who).toBe('user');
    expect(jira.calls.find((c) => c.path.startsWith('/rest/api/3/mypermissions'))?.who).toBe('user');
  });

  it('See as: skips the oracle, checks the other person\'s permissions, and marks it computed', async () => {
    const jira = new FakeJira(routes);
    const v = await new JiraGateway(jira).verdict({ issueKey: 'PUR-12', accountId: 'u-admin', seeAsAccountId: 'u-marcus', settings: { showNames: false } });
    expect(v.viewer.seeAs).toBe(true);
    expect(v.oracle).toBe('not-applicable');
    expect(jira.calls.some((c) => c.path.includes('/transitions'))).toBe(false);
    // Marcus is in the role through the finance group.
    expect(v.moves.find((m) => m.name === 'Approve')).toMatchObject({ state: 'available', confidence: 'computed' });
  });

  it('reports an unavailable oracle honestly', async () => {
    const jira = new FakeJira({ ...routes, 'GET /rest/api/3/issue/PUR-12/transitions': () => ({ status: 500, body: {} }) });
    const v = await new JiraGateway(jira).verdict({ issueKey: 'PUR-12', accountId: 'u-priya', settings: { showNames: false } });
    expect(v.oracle).toBe('unavailable');
    expect(v.moves.every((m) => m.confidence === 'computed')).toBe(true);
  });

  it('asks a role through notify without sending members to the browser, and falls back to a comment', async () => {
    const jira = new FakeJira({ ...routes, 'POST /rest/api/3/issue/PUR-12/notify': () => ({ status: 204, body: undefined }) });
    const via = await new JiraGateway(jira).ask('PUR-12', 'Approve', { kind: 'role', id: '10100', name: 'Finance approvers' }, 'Priya Raman');
    expect(via).toBe('notify');
    const n = jira.calls.find((c) => c.path.endsWith('/notify'))!;
    expect(n.body).toMatchObject({ to: { users: [{ accountId: 'u-dana' }], groupIds: ['g-fin'] } });

    const jira2 = new FakeJira({ ...routes, 'POST /rest/api/3/issue/PUR-12/notify': () => ({ status: 400, body: { errorMessages: ['Notifications are off'] } }), 'POST /rest/api/3/issue/PUR-12/comment': () => ({ status: 201, body: {} }) });
    expect(await new JiraGateway(jira2).ask('PUR-12', 'Approve', { kind: 'role', id: '10100', name: 'Finance approvers' }, 'Priya Raman')).toBe('comment');
  });
});

describe('practice project', () => {
  it('builds workflows whose rules reference real ids and parse back through the mapper', () => {
    const ref: Record<string, string> = {};
    const names = ['Requested', 'In review', 'Awaiting approval', 'Approved', 'Ordered', 'Closed', 'Rejected'];
    names.forEach((n, i) => { ref[n] = String(20001 + i); ref[`main:${n}:id`] = String(20001 + i); });
    ref['sub:To Do'] = '1'; ref['sub:To Do:id'] = '1'; ref['sub:Done'] = '2'; ref['sub:Done:id'] = '2';
    const [main] = practiceWorkflows(ref, '10500');
    const statuses = names.map((n, i) => ({ id: String(20001 + i), name: n, statusCategory: i === 0 ? 'TODO' : i >= 5 ? 'DONE' : 'IN_PROGRESS', statusReference: String(20001 + i) }));
    const [wf] = mapWorkflows({ statuses, workflows: [main] });
    const approve = wf.transitions.find((t) => t.name === 'Approve')!;
    expect(approve.conditions?.conditions?.map((c) => c.parameters)).toEqual([{ roleIds: '10500' }, { fromStatusId: '20002', toStatusId: '20003' }]);
    expect(wf.transitions.find((t) => t.name === 'Send for approval')!.conditions?.conditions?.[0].parameters).toEqual({ blocker: 'CHILD', statusIds: '2' });
    expect(wf.transitions.find((t) => t.name === 'Withdraw')!.type).toBe('GLOBAL');
  });

  it('runs in three short steps and removes exactly what it made', async () => {
    let stored: PracticeRecord | undefined;
    const store = { get: async () => stored, set: async (r?: PracticeRecord) => { stored = r ? JSON.parse(JSON.stringify(r)) : undefined; } };
    let projectExists = false;
    const jira = new FakeJira({
      'POST /rest/api/3/role': () => ({ status: 200, body: { id: 10500 } }),
      'GET /rest/api/3/statuses/search': () => ({ status: 200, body: { values: [] } }),
      'POST /rest/api/3/statuses': (b: any) => ({ status: 200, body: b.statuses.map((s: any, i: number) => ({ id: String(30000 + i), name: s.name })) }),
      'POST /rest/api/3/workflows/create': () => ({ status: 200, body: { workflows: [{ id: 'w1' }, { id: 'w2' }] } }),
      'GET /rest/api/3/issuetype': () => ({ status: 200, body: [{ id: '10000', subtask: false }, { id: '10003', subtask: true }] }),
      'POST /rest/api/3/workflowscheme': () => ({ status: 201, body: { id: 77 } }),
      'GET /rest/api/3/project/UNLP': () => (projectExists ? { status: 200, body: { id: '10900', issueTypes: [{ id: '10000', subtask: false, hierarchyLevel: 0 }] } } : { status: 404, body: {} }),
      'POST /rest/api/3/project': () => { projectExists = true; return { status: 201, body: { id: 10900, key: 'UNLP' } }; },
      'GET /rest/api/3/project/10900': () => ({ status: projectExists ? 200 : 404, body: {} }),
      'GET /rest/api/3/users/search': () => ({ status: 200, body: [{ accountId: 'me', accountType: 'atlassian', active: true }, { accountId: 'other', accountType: 'atlassian', active: true }] }),
      'POST /rest/api/3/project/UNLP/role/10500': () => ({ status: 200, body: {} }),
      'POST /rest/api/3/issue': () => ({ status: 201, body: { key: `UNLP-${Math.floor(Math.random() * 1000)}` } }),
      'GET /rest/api/3/issue/UNLP-1/transitions': () => ({ status: 200, body: { transitions: [] } }),
      'DELETE /rest/api/3/project/10900': () => { projectExists = false; return { status: 204, body: undefined }; },
      'DELETE /rest/api/3/workflowscheme/77': () => ({ status: 204, body: undefined }),
      'DELETE /rest/api/3/workflow/w1': () => ({ status: 204, body: undefined }),
      'DELETE /rest/api/3/workflow/w2': () => ({ status: 204, body: undefined }),
      'DELETE /rest/api/3/statuses': () => ({ status: 204, body: undefined }),
      'DELETE /rest/api/3/role/10500': () => ({ status: 204, body: undefined }),
    });
    const pp = new PracticeProject(jira, store);
    await pp.step('setup', 'me');
    expect(stored).toMatchObject({ roleId: '10500', workflowIds: ['w1', 'w2'], workflowSchemeId: '77', subTypeId: '10003' });
    expect(stored!.createdStatusIds).toHaveLength(9);
    await pp.step('project', 'me');
    expect(stored).toMatchObject({ projectId: '10900', projectKey: 'UNLP' });
    expect(jira.calls.find((c) => c.path === '/rest/api/3/project/UNLP/role/10500')?.body).toEqual({ user: ['other'] });
    await pp.step('items', 'me');
    expect(stored!.ready).toBe(true);
    expect(stored!.issueKeys.length).toBeGreaterThanOrEqual(4);

    await pp.remove();
    expect(stored).toBeUndefined();
    const deletes = jira.calls.filter((c) => c.method === 'DELETE').map((c) => c.path.split('?')[0]);
    expect(deletes).toEqual(['/rest/api/3/project/10900', '/rest/api/3/workflowscheme/77', '/rest/api/3/workflow/w1', '/rest/api/3/workflow/w2', '/rest/api/3/statuses', '/rest/api/3/role/10500']);
  });
});
