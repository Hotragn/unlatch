// Local preview: the same UnlatchApi, answered by the REAL engine on the practice project
// (the same workflows and items "Create practice project" makes in Jira), with changes
// kept in memory. Loaded only outside Jira (or with ?preview), so none of this ships to
// the Forge path. Jira's own answer (the "oracle") is simulated here from Jira's
// documented behaviour: conditions decide whether a move is listed, and validators run
// only on submit.

import { evaluateIssue, MoveEvaluator } from '@engine/evaluate';
import { auditProject } from '@engine/audit';
import type { Audience, IssueSnapshot, OracleTransition, Viewer } from '@engine/types';
import { PEOPLE, ROLE, practiceDirectory, practiceItems, practiceViewer as makeViewer, practiceWorkflow, subtaskWorkflow, workflowFor } from '@fixtures/practice';
import type { Host, PracticeInfo, Result, UnlatchApi } from '../api/types';

export type PreviewViewer = 'priya' | 'dana' | 'sam' | 'alex';
export type PreviewScenario = 'live' | 'loading' | 'no-oracle' | 'disagrees' | 'error';

export const VIEWERS: Record<PreviewViewer, { label: string; build: () => Viewer }> = {
  priya: { label: 'Priya Raman, requester', build: () => makeViewer(PEOPLE.priya, [ROLE.members]) },
  dana: { label: 'Dana Okafor, Finance approver', build: () => makeViewer(PEOPLE.dana, [ROLE.approvers, ROLE.members]) },
  sam: { label: 'Sam Ortiz, team member', build: () => makeViewer(PEOPLE.sam, [ROLE.members]) },
  alex: {
    label: 'Alex Chen, project admin',
    build: () => {
      const v = makeViewer(PEOPLE.alex, [ROLE.members]);
      return { ...v, permissions: { ...v.permissions, ADMINISTER_PROJECTS: true } };
    },
  },
};

function seed(): Record<string, IssueSnapshot> {
  return practiceItems();
}

export const PREVIEW_ITEMS = ['UNLP-1', 'UNLP-2', 'UNLP-3', 'UNLP-4', 'UNLP-5', 'UNLP-6', 'UNLP-7'] as const;

const status = (id: string) => practiceDirectory.statuses[id];
const directory = practiceDirectory;

export class PreviewStore {
  issues = seed();
  viewer: PreviewViewer = 'priya';
  scenario: PreviewScenario = 'live';
  showNames = false;
  // The preview's items are the practice project's, so it starts as created.
  practice: PracticeInfo = { exists: true, ready: true, projectKey: 'UNLP', projectName: 'Purchase requests (practice)', issueCount: 7, url: '/browse/UNLP', createdAt: '2026-12-18T10:00:00Z', guide: { desks: 'UNLP-1', laptops: 'UNLP-2', booth: 'UNLP-6', toner: 'UNLP-7' } };
  /** Fake latency so loading and moving states are visible, as on a real site. */
  delayMs = 450;
  private listeners = new Set<() => void>();

  reset(): void {
    this.issues = seed();
    this.emit();
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  emit(): void {
    this.listeners.forEach((l) => l());
  }

  summary(key: string): string {
    const v = this.issues[key]?.fields.summary;
    return typeof v === 'string' ? v : '';
  }

  currentViewer(seeAsAccountId?: string): Viewer {
    if (seeAsAccountId) {
      const entry = (Object.keys(VIEWERS) as PreviewViewer[]).map((k) => VIEWERS[k].build()).find((v) => v.accountId === seeAsAccountId);
      if (entry) return { ...entry, seeAs: true };
      const person = Object.values(PEOPLE).find((p) => p.accountId === seeAsAccountId);
      if (person) {
        // Roles come from the sample directory, as Jira would answer for that person.
        const roleIds = Object.values(directory.roles).filter((r) => r.members?.some((m) => m.accountId === person.accountId)).map((r) => r.id);
        return { ...makeViewer(person, roleIds), seeAs: true };
      }
    }
    return VIEWERS[this.viewer].build();
  }

  /** Jira's answer for the calling user, simulated from the documented rules. */
  oracle(issue: IssueSnapshot, v: Viewer): OracleTransition[] {
    const workflow = workflowFor(issue);
    const verdict = evaluateIssue({ workflow, issue, viewer: v, directory });
    return MoveEvaluator.outgoing(workflow, issue.statusId).map((t) => {
      const m = verdict.moves.find((x) => x.transitionId === t.id);
      let isAvailable = m ? m.state === 'available' || m.state === 'checked-on-submit' : false;
      if (this.scenario === 'disagrees' && t.name === 'Withdraw') isAvailable = false;
      return { id: t.id, name: t.name, isAvailable, toStatusId: t.toStatusId };
    });
  }

  validatorError(issue: IssueSnapshot, transitionId: string): string | null {
    const workflow = workflowFor(issue);
    const t = workflow.transitions.find((x) => x.id === transitionId);
    if (!t) return null;
    const v = this.currentViewer();
    const verdict = evaluateIssue({ workflow, issue, viewer: v, directory });
    const m = verdict.moves.find((x) => x.transitionId === transitionId);
    const bad = m?.reasons.find((r) => r.kind === 'validator' && r.passed === false);
    if (!bad) return null;
    // Jira shows the admin's message when there is one, else its own generic one.
    const idx = (t.validators ?? []).findIndex((val) => {
      const p = val.parameters ?? {};
      const fid = bad.fix && 'fieldId' in bad.fix ? bad.fix.fieldId : '';
      return p.fieldsRequired === fid || p.fieldKey === fid;
    });
    const msg = idx >= 0 ? t.validators![idx].parameters?.errorMessage : '';
    return msg || `${bad.fix && 'fieldName' in bad.fix ? bad.fix.fieldName : 'A field'} is required.`;
  }
}

export const store = new PreviewStore();

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fail<T>(code: string, message: string): Result<T> {
  return { ok: false, error: { code, message } };
}

export const previewApi: UnlatchApi = {
  async getIssueVerdict({ issueKey, seeAsAccountId }) {
    await wait(store.delayMs);
    if (store.scenario === 'loading') await new Promise(() => undefined);
    if (store.scenario === 'error' && !seeAsAccountId) return fail('403', 'Jira answered 403 Forbidden for /rest/api/3/workflows');
    const issue = store.issues[issueKey];
    if (!issue) return fail('404', `No sample item called ${issueKey}.`);
    const v = store.currentViewer(seeAsAccountId);
    const oracle = v.seeAs ? undefined : store.scenario === 'no-oracle' ? null : store.oracle(issue, v);
    const verdict = evaluateIssue({
      workflow: workflowFor(issue), issue, viewer: v, directory,
      settings: { showNames: store.showNames }, oracle,
    });
    return { ok: true, verdict, isAdmin: store.currentViewer().permissions.ADMINISTER_PROJECTS === true };
  },

  async getFieldOptions() {
    await wait(200);
    return { ok: true, options: [] };
  },

  async fillField({ issueKey, fieldId, value }) {
    await wait(store.delayMs);
    const issue = store.issues[issueKey];
    if (!issue) return fail('404', 'Item not found.');
    issue.fields = { ...issue.fields, [fieldId]: value };
    store.emit();
    return { ok: true };
  },

  async doTransition({ issueKey, transitionId }) {
    await wait(store.delayMs + 250);
    const issue = store.issues[issueKey];
    if (!issue) return fail('404', 'Item not found.');
    const v = store.currentViewer();
    const listed = store.oracle(issue, v).find((o) => o.id === transitionId);
    if (!listed || !listed.isAvailable) return fail('400', 'You don’t have permission to make this transition, or it isn’t valid from the current status.');
    const err = store.validatorError(issue, transitionId);
    if (err) return fail('400', err);
    const t = workflowFor(issue).transitions.find((x) => x.id === transitionId)!;
    issue.statusHistory = [...issue.statusHistory, { fromStatusId: issue.statusId, toStatusId: t.toStatusId, authorAccountId: v.accountId, at: new Date().toISOString() }];
    issue.statusId = t.toStatusId;
    // A sub-task's move changes what its parent's sub-task rule sees, as in Jira.
    if (issue.parent) {
      const parent = store.issues[issue.parent.key];
      if (parent) {
        parent.children = parent.children.map((c) => (c.key === issue.key ? { ...c, statusId: t.toStatusId, statusName: status(t.toStatusId)?.name ?? c.statusName } : c));
      }
    }
    store.emit();
    return { ok: true };
  },

  async askAudience({ audience }: { audience: Audience }) {
    await wait(store.delayMs);
    // Notify works on the preview site; a project-admin ask goes to the admin role.
    return { ok: true, via: 'notify', mentioned: 0, sentTo: audience.kind === 'project-admins' ? 'admins' : undefined };
  },

  async getAudit({ projectKey }) {
    await wait(store.delayMs + 300);
    // Same inputs as the gateway: open items only (not in a Done status), with their fields.
    const issuesInStatus: Record<string, string[]> = {};
    const issueFields: Record<string, Record<string, unknown>> = {};
    for (const i of Object.values(store.issues)) {
      if (status(i.statusId)?.category === 'done') continue;
      (issuesInStatus[i.statusId] ??= []).push(i.key);
      issueFields[i.key] = i.fields;
    }
    const workflows = [practiceWorkflow, subtaskWorkflow];
    const audit = auditProject({ projectKey, workflows, directory, issuesInStatus, issueFields });
    const unknownRules = workflows.flatMap((w) => w.transitions).flatMap((t) =>
      [...(t.conditions?.conditions ?? []).map((c) => ({ c, kind: 'condition' as const })), ...(t.validators ?? []).map((c) => ({ c, kind: 'validator' as const }))]
        .filter(({ c }) => !c.ruleKey.startsWith('system:'))
        .map(({ c, kind }) => ({
          ruleKey: c.ruleKey, kind, transitionName: t.name,
          from: t.fromStatusIds.map((s) => status(s)?.name ?? s), to: status(t.toStatusId)?.name,
        })));
    return { ok: true, audit, unknownRuleKeys: unknownRules.map((u) => u.ruleKey), unknownRules };
  },

  async searchUsers({ query }) {
    await wait(150);
    const q = query.trim().toLowerCase();
    const users = Object.values(PEOPLE).filter((p) => !q || p.displayName.toLowerCase().includes(q)).map((p) => ({ accountId: p.accountId, displayName: p.displayName }));
    return { ok: true, users };
  },

  async getProjectAccess() {
    await wait(200);
    const admin = store.currentViewer().permissions.ADMINISTER_PROJECTS === true;
    return { ok: true, isProjectAdmin: admin, isJiraAdmin: admin };
  },

  async getSettings() {
    await wait(200);
    return { ok: true, settings: { showNames: store.showNames }, isAdmin: store.currentViewer().permissions.ADMINISTER_PROJECTS === true };
  },

  async saveSettings({ showNames }) {
    await wait(store.delayMs);
    store.showNames = showNames;
    return { ok: true };
  },

  async practiceStatus() {
    await wait(250);
    return { ok: true, ...store.practice };
  },

  async createPractice(onStep) {
    for (const step of ['setup', 'project', 'items'] as const) {
      onStep?.(step);
      await wait(800);
    }
    store.practice = { exists: true, ready: true, projectKey: 'UNLP', projectName: 'Purchase requests (practice)', issueCount: 7, url: '/browse/UNLP', createdAt: new Date().toISOString(), guide: { desks: 'UNLP-1', laptops: 'UNLP-2', booth: 'UNLP-6', toner: 'UNLP-7' } };
    return { ok: true, ...store.practice };
  },

  async removePractice() {
    await wait(1600);
    store.practice = { exists: false };
    return { ok: true, exists: false };
  },
};

/** Host for the preview: nothing opens; a note says what Jira would do. */
export function previewHost(notify: (text: string) => void): Host {
  return {
    async openPath(path) { notify(`In Jira, this opens ${path} in a new tab.`); },
    async openIssue(key) { notify(`In Jira, this opens ${key}${store.summary(key) ? ` (${store.summary(key)})` : ''} in a new tab.`); },
    async openModule(moduleKey) { notify(`In Jira, this opens the app page "${moduleKey}".`); },
    async rovoEnabled() { return true; },
    async openRovo(prompt) { notify(`In Jira, this opens Rovo chat with the Unlatch agent and asks: “${prompt}”`); },
    async onIssueChanged(cb) { return store.subscribe(cb); },
  };
}
