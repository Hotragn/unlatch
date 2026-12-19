import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkRequest, takeContractProblems } from './helpers/contract';

// Mocks for the Forge runtime: requestJira routes to a table, KVS is a Map.
const routes: Record<string, (body?: any) => { status: number; body: any }> = {};
const calls: { who: string; method: string; path: string }[] = [];
const store = new Map<string, unknown>();

function client(who: string) {
  return {
    requestJira: async (route: any, init: any) => {
      const path = String(route.value ?? route);
      const method = init?.method ?? 'GET';
      calls.push({ who, method, path });
      checkRequest(method, path, init?.body ? JSON.parse(init.body) : undefined);
      const h = routes[`${who} ${method} ${path.split('?')[0]}`] ?? routes[`${method} ${path.split('?')[0]}`];
      const r = h ? h(init?.body ? JSON.parse(init.body) : undefined) : { status: 404, body: { errorMessages: ['not found'] } };
      return { status: r.status, text: async () => (r.body === undefined ? '' : JSON.stringify(r.body)) };
    },
  };
}

afterEach(() => { expect(takeContractProblems()).toEqual([]); });

vi.mock('@forge/api', () => ({
  default: { asUser: () => client('user'), asApp: () => client('app') },
  assumeTrustedRoute: (p: string) => ({ value: p }),
}));
vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (k: string) => store.get(k),
    set: async (k: string, v: unknown) => { store.set(k, v); },
    delete: async (k: string) => { store.delete(k); },
  },
}));

let mod: typeof import('../src/index');
const load = async () => (mod ??= await import('../src/index'));
const invoke = async (functionKey: string, payload: unknown, accountId = 'u-priya') =>
  (await load()).handler({ call: { functionKey, payload }, context: {} } as any, { principal: { accountId } }) as Promise<any>;
const explainBlockers = async (payload: unknown, context: unknown) => (await load()).explainBlockers(payload, context);

const perms = (admin: boolean) => () => ({ status: 200, body: { permissions: { ADMINISTER_PROJECTS: { havePermission: admin }, ADMINISTER: { havePermission: admin } } } });

beforeEach(() => {
  for (const k of Object.keys(routes)) delete routes[k];
  calls.length = 0;
  store.clear();
});

describe('resolvers through the real Forge handler', () => {
  it('rejects a malformed work item key before calling Jira', async () => {
    const r = await invoke('getIssueVerdict', { issueKey: 'not a key' });
    expect(r).toEqual({ ok: false, error: { code: 'BAD_KEY', message: "That doesn't look like a work item key, like PUR-12." } });
    expect(calls).toHaveLength(0);
  });

  it('rejects a project key that could change the JQL', async () => {
    const r = await invoke('getAudit', { projectKey: 'PUR" OR project = "X' });
    expect(r.error.code).toBe('BAD_KEY');
    expect(calls).toHaveLength(0);
  });

  it('refuses See as and the audit to people who are not project admins', async () => {
    routes['GET /rest/api/3/mypermissions'] = perms(false);
    expect((await invoke('getIssueVerdict', { issueKey: 'PUR-12', seeAsAccountId: 'u-dana' })).error.code).toBe('NOT_ADMIN');
    expect((await invoke('getAudit', { projectKey: 'PUR' })).error.code).toBe('NOT_ADMIN');
    expect((await invoke('searchUsers', { projectKey: 'PUR', query: 'da' })).error.code).toBe('NOT_ADMIN');
  });

  it('only lets Jira admins change settings or build the practice project, and defaults names off', async () => {
    routes['GET /rest/api/3/mypermissions'] = perms(false);
    expect(await invoke('getSettings', {})).toEqual({ ok: true, settings: { showNames: false }, isAdmin: false });
    expect((await invoke('saveSettings', { showNames: true })).error.code).toBe('NOT_ADMIN');
    expect((await invoke('createPractice', { step: 'setup' })).error.code).toBe('NOT_ADMIN');
    expect(store.size).toBe(0);

    routes['GET /rest/api/3/mypermissions'] = perms(true);
    expect(await invoke('saveSettings', { showNames: true })).toEqual({ ok: true });
    expect((await invoke('getSettings', {})).settings).toEqual({ showNames: true });
  });

  it('rejects an unknown practice step and an unknown audience kind', async () => {
    routes['GET /rest/api/3/mypermissions'] = perms(true);
    expect((await invoke('createPractice', { step: 'everything' })).error.code).toBe('BAD_STEP');
    expect((await invoke('askAudience', { issueKey: 'PUR-12', audience: { kind: 'everyone', id: 'x' } })).error.code).toBe('BAD_AUDIENCE');
  });

  it('turns Jira errors on a move into the user-facing message', async () => {
    routes['user POST /rest/api/3/issue/PUR-12/transitions'] = () => ({ status: 400, body: { errors: { duedate: 'Due date is required.' } } });
    expect(await invoke('doTransition', { issueKey: 'PUR-12', transitionId: '21' })).toEqual({ ok: false, error: { code: 'JIRA_400', message: 'Due date is required.' } });
  });

  it('the Rovo action falls back to /myself for the asking person, and reports errors as data', async () => {
    routes['GET /rest/api/3/myself'] = () => ({ status: 200, body: { accountId: 'u-priya' } });
    routes['GET /rest/api/3/issue/PUR-12'] = () => ({ status: 404, body: { errorMessages: ['Issue does not exist or you do not have permission to see it.'] } });
    const r = await explainBlockers({ issueKey: 'pur-12' }, {});
    expect(r).toEqual({ ok: false, error: { code: 'JIRA_404', message: 'Issue does not exist or you do not have permission to see it.' } });
    expect(calls[0]).toMatchObject({ who: 'user', path: '/rest/api/3/myself' });
  });

  it('make-move checks its inputs before calling Jira', async () => {
    const m = await load();
    expect(await m.makeMove({ issueKey: 'UNLP-7' }, {})).toMatchObject({ ok: false, error: { code: 'NO_MOVE' } });
    expect(await m.makeMove({ issueKey: 'UNLP-7', move: 'Send for approval', fields: '{not json' }, {})).toMatchObject({ ok: false, error: { code: 'BAD_FIELDS' } });
    expect(await m.makeMove({ issueKey: 'UNLP 7', move: 'x' }, {})).toMatchObject({ ok: false, error: { code: 'BAD_KEY' } });
    expect(calls).toHaveLength(0);
  });
});
