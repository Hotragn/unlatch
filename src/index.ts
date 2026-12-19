// Forge entry points: UI resolvers and the Rovo action.

import api, { assumeTrustedRoute } from '@forge/api';
import Resolver from '@forge/resolver';
import { kvs } from '@forge/kvs';
import { JiraError, JiraGateway, type JiraResponse, type Requester } from './jira/gateway';
import { PracticeProject, type PracticeRecord, type PracticeStore } from './jira/practice';
import { toAgentAnswer } from './engine/agent';
import type { Settings } from './engine/types';

/* eslint-disable @typescript-eslint/no-explicit-any */

async function call(kind: 'user' | 'app', path: string, init?: { method?: string; body?: unknown }): Promise<JiraResponse> {
  const client = kind === 'user' ? api.asUser() : api.asApp();
  const res = await client.requestJira(assumeTrustedRoute(path), {
    method: init?.method ?? 'GET',
    headers: { Accept: 'application/json', ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  let body: any = undefined;
  if (text) {
    try { body = JSON.parse(text); } catch { body = { errorMessages: [text.slice(0, 300)] }; }
  }
  return { status: res.status, body };
}

export const forgeRequester: Requester = {
  asUser: (path, init) => call('user', path, init),
  asApp: (path, init) => call('app', path, init),
};

const SETTINGS_KEY = 'settings';
const PRACTICE_KEY = 'practice';

async function getSettings(): Promise<Settings> {
  const s = (await kvs.get(SETTINGS_KEY)) as Settings | undefined;
  return { showNames: s?.showNames === true };
}

const practiceStore: PracticeStore = {
  get: async () => ((await kvs.get(PRACTICE_KEY)) as PracticeRecord | undefined) ?? undefined,
  set: async (r) => { if (r) await kvs.set(PRACTICE_KEY, r); else await kvs.delete(PRACTICE_KEY); },
};

function fail(err: unknown) {
  if (err instanceof JiraError) return { ok: false, error: { code: err.code, message: err.message } };
  console.error('unlatch error', err);
  return { ok: false, error: { code: 'UNEXPECTED', message: 'Something went wrong inside Unlatch. Try again, and if it keeps happening, copy the details for your admin.' } };
}

function safe<T>(fn: (req: { payload: any; context: any }) => Promise<T>) {
  return async (req: { payload: any; context: any }) => {
    try { return await fn(req); } catch (err) { return fail(err); }
  };
}

const ISSUE_KEY = /^[A-Z][A-Z0-9_]{0,19}-\d{1,9}$/;
function issueKey(v: unknown): string {
  const k = String(v ?? '').trim().toUpperCase();
  if (!ISSUE_KEY.test(k)) throw new JiraError(400, 'That doesn\'t look like a work item key, like PUR-12.', 'BAD_KEY');
  return k;
}

const PROJECT_KEY = /^[A-Z][A-Z0-9_]{0,19}$/;
function projectKeyOf(v: unknown): string {
  const k = String(v ?? '').trim().toUpperCase();
  if (!PROJECT_KEY.test(k)) throw new JiraError(400, 'That doesn\'t look like a project key, like PUR.', 'BAD_KEY');
  return k;
}

const resolver = new Resolver();
const gw = () => new JiraGateway(forgeRequester);

resolver.define('getIssueVerdict', safe(async ({ payload, context }) => {
  const key = issueKey(payload?.issueKey);
  const g = gw();
  let seeAs: string | undefined = payload?.seeAsAccountId || undefined;
  const isAdmin = await g.isProjectAdmin(key.split('-')[0]);
  if (seeAs && !isAdmin) throw new JiraError(403, 'Only project admins can see moves as someone else.', 'NOT_ADMIN');
  if (seeAs === context.accountId) seeAs = undefined;
  const verdict = await g.verdict({ issueKey: key, accountId: context.accountId, seeAsAccountId: seeAs, settings: await getSettings() });
  return { ok: true, verdict, isAdmin };
}));

resolver.define('getFieldOptions', safe(async ({ payload }) => {
  const options = await gw().fieldOptions(issueKey(payload?.issueKey), String(payload?.fieldId ?? ''));
  return { ok: true, options };
}));

resolver.define('fillField', safe(async ({ payload }) => {
  await gw().fillField(issueKey(payload?.issueKey), String(payload?.fieldId ?? ''), payload?.value ?? null);
  return { ok: true };
}));

resolver.define('doTransition', safe(async ({ payload }) => {
  await gw().transition(issueKey(payload?.issueKey), String(payload?.transitionId ?? ''), payload?.fields);
  return { ok: true };
}));

resolver.define('askAudience', safe(async ({ payload, context }) => {
  const key = issueKey(payload?.issueKey);
  const g = gw();
  const a = { ...(payload?.audience ?? {}) };
  // Older UI builds sent "ask your admin" as the project-admin permission.
  if (a.kind === 'permission' && a.id === 'ADMINISTER_PROJECTS') Object.assign(a, { kind: 'project-admins', id: 'project-admins', name: 'a project admin' });
  const allowed = ['role', 'group', 'user', 'assignee', 'reporter', 'project-admins'];
  if (!allowed.includes(a.kind)) throw new JiraError(400, 'Unlatch can only ask a role, a group or a named person.', 'BAD_AUDIENCE');
  const name = await g.displayName(context.accountId);
  const why = payload?.why === 'check' ? 'check' : 'nobody';
  const res = await g.ask(key, String(payload?.moveName ?? 'this move'), { kind: a.kind, id: String(a.id ?? ''), name: String(a.name ?? 'the right people') }, { accountId: context.accountId, name }, why);
  return { ok: true, ...res };
}));

resolver.define('getAudit', safe(async ({ payload }) => {
  const projectKey = projectKeyOf(payload?.projectKey);
  const g = gw();
  if (!(await g.isProjectAdmin(projectKey))) throw new JiraError(403, 'The audit is for project admins.', 'NOT_ADMIN');
  const { audit, unknownRuleKeys, unknownRules } = await g.audit(projectKey);
  return { ok: true, audit, unknownRuleKeys, unknownRules };
}));

resolver.define('searchUsers', safe(async ({ payload }) => {
  const g = gw();
  const projectKey = projectKeyOf(payload?.projectKey);
  if (!(await g.isProjectAdmin(projectKey))) throw new JiraError(403, 'Only project admins can see moves as someone else.', 'NOT_ADMIN');
  return { ok: true, users: await g.searchUsers(String(payload?.query ?? '')) };
}));

resolver.define('getProjectAccess', safe(async ({ payload }) => {
  const projectKey = projectKeyOf(payload?.projectKey);
  const g = gw();
  const [isProjectAdmin, isJiraAdmin] = await Promise.all([g.isProjectAdmin(projectKey), g.isJiraAdmin()]);
  return { ok: true, isProjectAdmin: isProjectAdmin || isJiraAdmin, isJiraAdmin };
}));

resolver.define('getSettings', safe(async () => {
  return { ok: true, settings: await getSettings(), isAdmin: await gw().isJiraAdmin() };
}));

resolver.define('saveSettings', safe(async ({ payload }) => {
  if (!(await gw().isJiraAdmin())) throw new JiraError(403, 'Only Jira admins can change Unlatch settings.', 'NOT_ADMIN');
  await kvs.set(SETTINGS_KEY, { showNames: payload?.showNames === true });
  return { ok: true };
}));

function practiceView(rec?: PracticeRecord) {
  if (!rec) return { exists: false };
  return {
    exists: !!rec.projectId,
    // Built in part, with no project yet: the card offers "finish" and "remove what was made".
    partial: !rec.projectId,
    ready: !!rec.ready,
    projectKey: rec.projectKey || undefined,
    projectName: rec.projectName,
    issueCount: rec.issueKeys.length,
    createdAt: rec.createdAt,
    url: rec.projectKey ? `/browse/${rec.projectKey}` : undefined,
    nextStep: !rec.workflowSchemeId ? 'setup' : !rec.projectId ? 'project' : !rec.ready ? 'items' : undefined,
  };
}

resolver.define('practiceStatus', safe(async () => {
  const pp = new PracticeProject(forgeRequester, practiceStore);
  const s = await pp.status();
  return { ok: true, ...practiceView(s.record) };
}));

resolver.define('createPractice', safe(async ({ payload, context }) => {
  if (!(await gw().isJiraAdmin())) throw new JiraError(403, 'Only Jira admins can create the practice project, because it adds a workflow and a role.', 'NOT_ADMIN');
  const step = payload?.step ?? 'setup';
  if (!PracticeProject.STEPS.includes(step)) throw new JiraError(400, 'Unknown step.', 'BAD_STEP');
  const rec = await new PracticeProject(forgeRequester, practiceStore).step(step, context.accountId);
  return { ok: true, ...practiceView(rec) };
}));

resolver.define('removePractice', safe(async () => {
  if (!(await gw().isJiraAdmin())) throw new JiraError(403, 'Only Jira admins can remove the practice project.', 'NOT_ADMIN');
  await new PracticeProject(forgeRequester, practiceStore).remove();
  return { ok: true, exists: false };
}));

export const handler = resolver.getDefinitions();

/**
 * Rovo action `explain-blockers`. Runs as the person talking to the agent, so the answer is
 * about their own access, verified by Jira where possible.
 */
export async function explainBlockers(payload: any, context?: any) {
  try {
    const key = issueKey(payload?.issueKey ?? payload?.inputs?.issueKey);
    let accountId: string | undefined = context?.principal?.accountId ?? payload?.context?.accountId ?? context?.accountId;
    if (!accountId) {
      const me = await forgeRequester.asUser('/rest/api/3/myself');
      accountId = me.body?.accountId;
    }
    if (!accountId) throw new JiraError(401, 'Unlatch couldn\'t tell who is asking.', 'NO_USER');
    const verdict = await gw().verdict({ issueKey: key, accountId, settings: await getSettings() });
    return toAgentAnswer(verdict, payload?.targetStatus ?? payload?.inputs?.targetStatus);
  } catch (err) {
    return fail(err);
  }
}
