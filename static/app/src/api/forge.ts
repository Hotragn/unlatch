// The real bridge: every call goes to a Forge resolver function (the resolvers are in src/index.ts).

import { events, invoke, rovo, router, view } from '@forge/bridge';
import type { AppContext, Host, ModuleKind, PracticeInfo, PracticeStep, Result, UnlatchApi } from './types';
import { AGENT } from './types';

async function call<T>(key: string, payload?: Record<string, unknown>): Promise<Result<T>> {
  try {
    const res = (await invoke(key, payload ?? {})) as Result<T> | undefined;
    if (!res || typeof res !== 'object' || !('ok' in res)) {
      return { ok: false, error: { code: 'BAD_RESPONSE', message: 'Unlatch got an answer it could not read.' } };
    }
    return res;
  } catch (err) {
    return { ok: false, error: { code: 'BRIDGE', message: (err as Error)?.message ?? String(err) } };
  }
}

export const forgeApi: UnlatchApi = {
  getIssueVerdict: (p) => call('getIssueVerdict', p),
  getFieldOptions: (p) => call('getFieldOptions', p),
  fillField: (p) => call('fillField', p),
  doTransition: (p) => call('doTransition', p),
  askAudience: (p) => call('askAudience', p as unknown as Record<string, unknown>),
  getAudit: (p) => call('getAudit', p),
  searchUsers: (p) => call('searchUsers', p),
  getProjectAccess: (p) => call('getProjectAccess', p),
  getSettings: () => call('getSettings'),
  saveSettings: (p) => call('saveSettings', p),
  practiceStatus: () => call('practiceStatus'),
  // Runs the build steps one call at a time, resuming a half-built project where it stopped.
  createPractice: async (onStep) => {
    const status = await call<PracticeInfo>('practiceStatus');
    if (!status.ok) return status;
    let step: PracticeStep | undefined = status.exists && status.ready ? undefined : status.nextStep ?? 'setup';
    let last: Result<PracticeInfo> = status;
    while (step) {
      onStep?.(step);
      last = await call<PracticeInfo>('createPractice', { step });
      if (!last.ok) return last;
      step = last.ready ? undefined : last.nextStep;
    }
    return last;
  },
  removePractice: () => call('removePractice'),
};

export const forgeHost: Host = {
  openPath: (path) => router.open(path),
  openIssue: (issueKey) => router.open({ target: 'issue', issueKey }),
  openModule: (moduleKey, projectKey) => router.open({ target: 'module', moduleKey, ...(projectKey ? { projectKey } : {}) }),
  rovoEnabled: async () => {
    try {
      return await rovo.isEnabled();
    } catch {
      return false;
    }
  },
  openRovo: (prompt) => rovo.open({ type: 'forge', agentName: AGENT.name, agentKey: AGENT.key, prompt }),
  onIssueChanged: async (cb) => {
    try {
      const sub = await events.on('JIRA_ISSUE_CHANGED', () => cb());
      return () => sub.unsubscribe();
    } catch {
      return () => undefined;
    }
  },
};

interface ForgeContextShape {
  moduleKey?: string;
  extension?: {
    type?: string;
    issue?: { key?: string };
    project?: { key?: string; name?: string };
  };
}

export async function readForgeContext(): Promise<AppContext> {
  const ctx = (await view.getContext()) as unknown as ForgeContextShape;
  const type = ctx.extension?.type ?? '';
  const module: ModuleKind = type === 'jira:projectPage' ? 'project' : type === 'jira:adminPage' ? 'admin' : 'panel';
  return {
    module,
    issueKey: ctx.extension?.issue?.key,
    projectKey: ctx.extension?.project?.key,
    projectName: ctx.extension?.project?.name,
  };
}

export async function enableForgeTheme(): Promise<void> {
  try {
    await view.theme.enable();
  } catch {
    // The host theme is optional: tokens.css carries ADS fallbacks for light mode.
  }
}
