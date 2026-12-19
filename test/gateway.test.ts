import { afterEach, describe, expect, it } from 'vitest';
import { JiraGateway, p, type Requester } from '../src/jira/gateway';
import { mapOracle, mapWorkflows, mapIssue, referencedAudiences, jiraError } from '../src/jira/mappers';
import { practiceWorkflows, PracticeProject, type PracticeRecord } from '../src/jira/practice';
import { checkedOperations, checkRequest, contractEnabled, takeContractProblems } from './helpers/contract';

// With the Jira spec downloaded (npm run test:contract), every request below is checked against it.
afterEach(() => { expect(takeContractProblems()).toEqual([]); });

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
    checkRequest(method, path, init?.body);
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

  it('asks again for built-in permissions when Jira rejects an unknown key', async () => {
    const asked: string[] = [];
    const jira = new FakeJira({});
    (jira as any).routes['GET /rest/api/3/mypermissions'] = () => {
      const q = decodeURIComponent(jira.calls.at(-1)!.path.split('permissions=')[1] ?? '');
      asked.push(q);
      return q.includes('APP_KEY') ? { status: 400, body: { errorMessages: ['Unknown permission'] } } : { status: 200, body: { permissions: { TRANSITION_ISSUES: { havePermission: true } } } };
    };
    const out = await new JiraGateway(jira).myPermissions('PUR-12', new Set(['TRANSITION_ISSUES', 'APP_KEY']));
    expect(asked).toEqual(['TRANSITION_ISSUES,APP_KEY', 'TRANSITION_ISSUES']);
    expect(out).toEqual({ TRANSITION_ISSUES: true });
  });

  it('sends Description and multi-line custom fields as a document, other text as text', async () => {
    const jira = new FakeJira({
      'GET /rest/api/3/field': () => ({ status: 200, body: [{ id: 'customfield_1', name: 'Notes', schema: { type: 'string', custom: 'com.atlassian.jira.plugin.system.customfieldtypes:textarea' } }, { id: 'customfield_2', name: 'PO', schema: { type: 'string', custom: 'com.atlassian.jira.plugin.system.customfieldtypes:textfield' } }] }),
      'PUT /rest/api/3/issue/UNLP-1': () => ({ status: 204, body: undefined }),
    });
    const g = new JiraGateway(jira);
    await g.fillField('UNLP-1', 'description', 'Supplier: Ergo Works\nCost centre FIN-204');
    await g.fillField('UNLP-1', 'customfield_1', 'note');
    await g.fillField('UNLP-1', 'customfield_2', 'PO-12345');
    const bodies = jira.calls.filter((c) => c.method === 'PUT').map((c) => (c.body as any).fields);
    expect(bodies[0].description).toMatchObject({ type: 'doc', version: 1, content: [{ type: 'paragraph' }, { type: 'paragraph' }] });
    expect(bodies[1].customfield_1.type).toBe('doc');
    expect(bodies[2].customfield_2).toBe('PO-12345');
  });

  it('reports an unavailable oracle honestly', async () => {
    const jira = new FakeJira({ ...routes, 'GET /rest/api/3/issue/PUR-12/transitions': () => ({ status: 500, body: {} }) });
    const v = await new JiraGateway(jira).verdict({ issueKey: 'PUR-12', accountId: 'u-priya', settings: { showNames: false } });
    expect(v.oracle).toBe('unavailable');
    expect(v.moves.every((m) => m.confidence === 'computed')).toBe(true);
  });

  it('asks a role through notify without sending members to the browser, and falls back to a comment', async () => {
    const jira = new FakeJira({ ...routes, 'POST /rest/api/3/issue/PUR-12/notify': () => ({ status: 204, body: undefined }) });
    const res = await new JiraGateway(jira).ask('PUR-12', 'Approve', { kind: 'role', id: '10100', name: 'Finance approvers' }, { accountId: 'u-priya', name: 'Priya Raman' });
    expect(res.via).toBe('notify');
    const n = jira.calls.find((c) => c.path.endsWith('/notify'))!;
    expect(n.body).toMatchObject({ to: { users: [{ accountId: 'u-dana' }], groupIds: ['g-fin'] } });

    const jira2 = new FakeJira({ ...routes, 'POST /rest/api/3/issue/PUR-12/notify': () => ({ status: 400, body: { errorMessages: ['Notifications are off'] } }), 'POST /rest/api/3/issue/PUR-12/comment': () => ({ status: 201, body: {} }) });
    expect(await new JiraGateway(jira2).ask('PUR-12', 'Approve', { kind: 'role', id: '10100', name: 'Finance approvers' }, { accountId: 'u-priya', name: 'Priya Raman' })).toMatchObject({ via: 'comment', mentioned: 1 });
    const comment = jira2.calls.find((c) => c.path.endsWith('/comment'))!.body as any;
    expect(comment.body.content[0].content.filter((n: any) => n.type === 'mention').map((n: any) => n.attrs.id)).toEqual(['u-dana']);
  });

  it('leaves the caller out, and says so when nobody else can be asked', async () => {
    const jira = new FakeJira({ ...routes, 'POST /rest/api/3/issue/PUR-12/notify': () => ({ status: 204, body: undefined }) });
    await new JiraGateway(jira).ask('PUR-12', 'Approve', { kind: 'role', id: '10100', name: 'Finance approvers' }, { accountId: 'u-dana', name: 'Dana' });
    expect(jira.calls.find((c) => c.path.endsWith('/notify'))!.body).toMatchObject({ to: { users: [], groupIds: ['g-fin'] } });
    const solo = await new JiraGateway(jira).ask('PUR-12', 'Approve', { kind: 'user', id: 'u-dana', name: 'Dana' }, { accountId: 'u-dana', name: 'Dana' });
    expect(solo.via).toBe('only-you');
  });

  it('asks the project admin role, and the lead only when that role is empty', async () => {
    const base = { ...routes, 'POST /rest/api/3/issue/PUR-12/notify': () => ({ status: 204, body: undefined }), 'GET /rest/api/3/project/PUR': () => ({ status: 200, body: { lead: { accountId: 'u-lead' } } }) };
    const withAdmins = new FakeJira({ ...base, 'GET /rest/api/3/role': () => ({ status: 200, body: [{ id: 10002, name: 'Administrators', admin: true }] }), 'GET /rest/api/3/project/PUR/role/10002': () => ({ status: 200, body: { actors: [{ type: 'atlassian-user-role-actor', actorUser: { accountId: 'u-admin' } }] } }) });
    expect(await new JiraGateway(withAdmins).ask('PUR-12', 'Legal sign-off', { kind: 'project-admins', id: 'project-admins', name: 'a project admin' }, { accountId: 'u-priya', name: 'Priya' })).toMatchObject({ via: 'notify', sentTo: 'admins' });
    expect(withAdmins.calls.find((c) => c.path.endsWith('/notify'))!.body).toMatchObject({ to: { users: [{ accountId: 'u-admin' }] } });
    const noAdmins = new FakeJira({ ...base, 'GET /rest/api/3/role': () => ({ status: 200, body: [{ id: 10002, name: 'Administrators', admin: true }] }), 'GET /rest/api/3/project/PUR/role/10002': () => ({ status: 200, body: { actors: [] } }) });
    expect(await new JiraGateway(noAdmins).ask('PUR-12', 'Legal sign-off', { kind: 'project-admins', id: 'project-admins', name: 'a project admin' }, { accountId: 'u-priya', name: 'Priya' })).toMatchObject({ sentTo: 'lead' });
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
    const withdraw = wf.transitions.find((t) => t.name === 'Withdraw')!;
    expect(withdraw.type).toBe('DIRECTED');
    expect(withdraw.fromStatusIds).toEqual(['20001', '20002', '20003', '20004']);
    // No legal role given: no Legal sign-off move.
    expect(wf.transitions.some((t) => t.name === 'Legal sign-off')).toBe(false);
    const [withLegal] = practiceWorkflows(ref, '10500', { legalRoleId: '10501' });
    const legal = mapWorkflows({ statuses, workflows: [withLegal] })[0].transitions.find((t) => t.name === 'Legal sign-off')!;
    expect(legal.conditions?.conditions?.[0].parameters).toEqual({ roleIds: '10501' });
  });

  it('runs in three short steps and removes exactly what it made', async () => {
    let stored: PracticeRecord | undefined;
    const store = { get: async () => stored, set: async (r?: PracticeRecord) => { stored = r ? JSON.parse(JSON.stringify(r)) : undefined; } };
    let projectExists = false;
    let roles = 0;
    const jira = new FakeJira({
      'POST /rest/api/3/role': () => ({ status: 200, body: { id: 10500 + roles++ } }),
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
      'DELETE /rest/api/3/role/10501': () => ({ status: 204, body: undefined }),
    });
    const pp = new PracticeProject(jira, store);
    await pp.step('setup', 'me');
    expect(stored).toMatchObject({ roleId: '10500', legalRoleId: '10501', workflowIds: ['w1', 'w2'], workflowSchemeId: '77', subTypeId: '10003', reporterRule: true });
    const created = jira.calls.find((c) => c.path === '/rest/api/3/workflows/create')!.body as any;
    expect(created.workflows[0].transitions.some((t: any) => t.name === 'Legal sign-off')).toBe(true);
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
    expect(deletes).toEqual(['/rest/api/3/project/10900', '/rest/api/3/workflowscheme/77', '/rest/api/3/workflow/w1', '/rest/api/3/workflow/w2', '/rest/api/3/statuses', '/rest/api/3/role/10500', '/rest/api/3/role/10501']);
  });

  it('keeps a half-built record, reuses leftover roles and names, and resumes seeding', async () => {
    let stored: PracticeRecord | undefined;
    const store = { get: async () => stored, set: async (r?: PracticeRecord) => { stored = r ? JSON.parse(JSON.stringify(r)) : undefined; } };
    let issueN = 0;
    let failBooth = true;
    const jira = new FakeJira({
      // Left over from an earlier try: the approvers role, one workflow name, the scheme name.
      'GET /rest/api/3/role': () => ({ status: 200, body: [{ id: 10400, name: 'Finance approvers (practice)' }] }),
      'POST /rest/api/3/role': () => ({ status: 200, body: { id: 10501 } }),
      'GET /rest/api/3/statuses/search': (b) => ({ status: 200, body: { values: [] } }),
      'POST /rest/api/3/statuses': (b: any) => ({ status: 200, body: b.statuses.map((s: any, i: number) => ({ id: String(30000 + i), name: s.name })) }),
      'GET /rest/api/3/workflows/search': () => ({ status: 200, body: { values: [{ id: 'old', name: 'Purchase request (Unlatch practice)' }] } }),
      'POST /rest/api/3/workflows/create': () => ({ status: 200, body: { workflows: [{ id: 'w1' }, { id: 'w2' }] } }),
      'GET /rest/api/3/issuetype': () => ({ status: 200, body: [{ id: '10000', subtask: false }, { id: '10003', subtask: true }] }),
      'POST /rest/api/3/workflowscheme': (b: any) => (b.name === 'Purchase requests (Unlatch practice)' ? { status: 400, body: { errorMessages: ['name in use'] } } : { status: 201, body: { id: 78 } }),
      'GET /rest/api/3/project/UNLP': () => ({ status: 200, body: { id: '10900', issueTypes: [{ id: '10000', subtask: false, hierarchyLevel: 0 }] } }),
      'GET /rest/api/3/project/10900': () => ({ status: 503, body: {} }),
      'POST /rest/api/3/issue': (b: any) => {
        if (b.fields.summary.startsWith('Booth') && failBooth) return { status: 500, body: { errorMessages: ['timeout'] } };
        expect(b.fields.reporter).toBeUndefined();
        return { status: 201, body: { key: `UNLP-${++issueN}` } };
      },
    });
    const pp = new PracticeProject(jira, store);
    await pp.step('setup', 'me');
    expect(stored!.roleId).toBe('10400');
    expect(jira.calls.filter((c) => c.method === 'POST' && c.path === '/rest/api/3/role')).toHaveLength(1);
    expect(stored!.workflowNames).toEqual({ main: 'Purchase request (Unlatch practice) 2', sub: 'Quote sub-task (Unlatch practice)' });
    const scheme = jira.calls.filter((c) => c.path === '/rest/api/3/workflowscheme').at(-1)!.body as any;
    expect(scheme).toMatchObject({ name: 'Purchase requests (Unlatch practice) 2', defaultWorkflow: 'Purchase request (Unlatch practice) 2' });

    // Set up but no project yet: partial, and the record survives a status check.
    expect(await pp.status()).toMatchObject({ exists: false, partial: true });
    expect(stored).toBeDefined();

    stored!.projectId = '10900';
    stored!.projectKey = 'UNLP';
    // A Jira error that isn't 404 doesn't erase the record.
    expect(await pp.status()).toMatchObject({ exists: true });
    expect(stored).toBeDefined();

    await expect(pp.step('items', 'me')).rejects.toThrow(/Booth/);
    const before = Object.keys(stored!.seeded ?? {});
    expect(before).toHaveLength(5);
    expect(stored!.ready).toBeFalsy();
    failBooth = false;
    await pp.step('items', 'me');
    expect(stored!.ready).toBe(true);
    expect(Object.keys(stored!.seeded!)).toHaveLength(7);
    expect(new Set(stored!.issueKeys).size).toBe(7);
  });

  it('forgets a deleted project but keeps the pieces it still has to remove', async () => {
    let stored: PracticeRecord | undefined = { projectId: '10900', projectKey: 'UNLP', projectName: 'x', roleId: '1', workflowIds: ['w1'], createdStatusIds: [], issueKeys: ['UNLP-1'], createdAt: '', ready: true };
    const store = { get: async () => stored, set: async (r?: PracticeRecord) => { stored = r; } };
    const pp = new PracticeProject(new FakeJira({ 'GET /rest/api/3/project/10900': () => ({ status: 404, body: {} }) }), store);
    expect(await pp.status()).toMatchObject({ exists: false, partial: true });
    expect(stored).toMatchObject({ projectId: '', roleId: '1', workflowIds: ['w1'], ready: false });
  });

  it('stops on a real error while looking for a free project key', async () => {
    let stored: PracticeRecord | undefined = { projectId: '', projectKey: '', projectName: 'x', roleId: '1', legalRoleId: '2', workflowSchemeId: '77', workflowIds: ['w1'], createdStatusIds: [], issueKeys: [], createdAt: '' };
    const store = { get: async () => stored, set: async (r?: PracticeRecord) => { stored = r; } };
    const pp = new PracticeProject(new FakeJira({ 'GET /rest/api/3/project/UNLP': () => ({ status: 429, body: { errorMessages: ['Rate limited'] } }) }), store);
    await expect(pp.step('project', 'me')).rejects.toThrow(/Rate limited/);
    expect(stored?.workflowSchemeId).toBe('77');
  });
});

// Last in this file, so it counts what the tests above sent.
describe.skipIf(!contractEnabled)('requests against the Jira REST v3 spec', () => {
  it('checked every operation the gateway and the practice builder use', () => {
    console.log(`Checked ${checkedOperations.size} Jira operations against the spec:\n  ${[...checkedOperations].sort().join('\n  ')}`);
    expect(checkedOperations.size).toBeGreaterThanOrEqual(30);
  });
});

