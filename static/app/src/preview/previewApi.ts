// Local preview: the same UnlatchApi, answered by the REAL engine on the purchase-request
// sample data, with changes kept in memory. Loaded only outside Jira (or with ?preview),
// so none of this ships to the Forge path. Jira's own answer (the "oracle") is simulated
// here from Jira's documented behaviour: conditions decide whether a move is listed,
// validators run only on submit, and a rule from another app is decided by that app.

import { evaluateIssue, MoveEvaluator } from '@engine/evaluate';
import { auditProject } from '@engine/audit';
import type { Audience, IssueSnapshot, OracleTransition, Viewer } from '@engine/types';
import { F, GROUP, PEOPLE, ROLE, S, purchaseDirectory, purchaseWorkflow, viewer as makeViewer } from '@fixtures/purchase';
import type { FieldValue, Host, PracticeInfo, Result, UnlatchApi } from '../api/types';

export type PreviewViewer = 'priya' | 'dana' | 'sam';
export type PreviewScenario = 'live' | 'loading' | 'no-oracle' | 'disagrees' | 'error';

export const VIEWERS: Record<PreviewViewer, { label: string; build: () => Viewer }> = {
  priya: { label: 'Priya Raman, requester', build: () => makeViewer(PEOPLE.priya, [ROLE.members]) },
  dana: { label: 'Dana Okafor, Finance approver', build: () => makeViewer(PEOPLE.dana, [ROLE.approvers, ROLE.members], { groupIds: [GROUP.finance] }) },
  sam: { label: 'Sam Ortiz, buyer', build: () => makeViewer(PEOPLE.sam, [ROLE.buyers, ROLE.members]) },
};

const SUMMARY: Record<string, string> = {};

function item(key: string, id: string, statusId: string, summary: string, extra: Partial<IssueSnapshot> = {}): IssueSnapshot {
  SUMMARY[key] = summary;
  return {
    key, id, projectId: '10000', projectKey: 'PUR', issueTypeId: '10010', statusId,
    reporterAccountId: PEOPLE.priya.accountId, reporterName: PEOPLE.priya.displayName,
    assigneeAccountId: PEOPLE.sam.accountId, assigneeName: PEOPLE.sam.displayName,
    fields: { summary, [F.amount]: 1840 },
    children: [], statusHistory: [],
    ...extra,
  };
}

const status = (id: string) => purchaseDirectory.statuses[id];

function seed(): Record<string, IssueSnapshot> {
  const items = [
    item('PUR-12', '10212', S.awaiting, 'Standing desks for the Leeds office', {
      statusHistory: [
        { fromStatusId: S.requested, toStatusId: S.review, authorAccountId: PEOPLE.marcus.accountId, at: '2026-12-15T10:02:00Z' },
        { fromStatusId: S.review, toStatusId: S.awaiting, authorAccountId: PEOPLE.marcus.accountId, at: '2026-12-16T09:40:00Z' },
      ],
    }),
    item('PUR-9', '10209', S.approved, 'Laptops for three new starters', {
      fields: { summary: 'Laptops for three new starters', [F.amount]: 4200, [F.poNumber]: 'PO 7731' },
      statusHistory: [
        { fromStatusId: S.review, toStatusId: S.awaiting, authorAccountId: PEOPLE.marcus.accountId, at: '2026-12-10T09:00:00Z' },
        { fromStatusId: S.awaiting, toStatusId: S.approved, authorAccountId: PEOPLE.dana.accountId, at: '2026-12-11T14:20:00Z' },
      ],
    }),
    item('PUR-7', '10207', S.sent, 'Catering for the January offsite', {
      fields: { summary: 'Catering for the January offsite', [F.amount]: 960, [F.costCentre]: { id: '3', value: 'OPS-310 Events' }, [F.poNumber]: 'PO-10442' },
      children: [
        { key: 'PUR-14', statusId: S.review, statusName: 'In review' },
        { key: 'PUR-15', statusId: S.requested, statusName: 'Requested' },
      ],
    }),
    item('PUR-16', '10216', S.review, 'Printer lease renewal', { fields: { summary: 'Printer lease renewal' } }),
    item('PUR-3', '10203', S.closed, 'Monitor arms for the design team'),
  ];
  return Object.fromEntries(items.map((i) => [i.key, i]));
}

export const PREVIEW_ITEMS = ['PUR-12', 'PUR-9', 'PUR-7', 'PUR-16', 'PUR-3'] as const;

const COST_CENTRES = [
  { id: '1', value: 'FIN-204 Facilities' },
  { id: '2', value: 'FIN-118 IT equipment' },
  { id: '3', value: 'OPS-310 Events' },
];

export class PreviewStore {
  issues = seed();
  viewer: PreviewViewer = 'priya';
  scenario: PreviewScenario = 'live';
  showNames = false;
  practice: PracticeInfo = { exists: false };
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
    return SUMMARY[key] ?? '';
  }

  currentViewer(seeAsAccountId?: string): Viewer {
    if (seeAsAccountId) {
      const entry = (Object.keys(VIEWERS) as PreviewViewer[]).map((k) => VIEWERS[k].build()).find((v) => v.accountId === seeAsAccountId);
      if (entry) return { ...entry, seeAs: true };
      const person = Object.values(PEOPLE).find((p) => p.accountId === seeAsAccountId);
      if (person) return { ...makeViewer(person, [ROLE.members]), seeAs: true };
    }
    return VIEWERS[this.viewer].build();
  }

  /** Jira's answer for the calling user, simulated from the documented rules. */
  oracle(issue: IssueSnapshot, v: Viewer): OracleTransition[] {
    const verdict = evaluateIssue({ workflow: purchaseWorkflow, issue, viewer: v, directory: purchaseDirectory });
    return MoveEvaluator.outgoing(purchaseWorkflow, issue.statusId).map((t) => {
      const m = verdict.moves.find((x) => x.transitionId === t.id);
      // A condition from another app (the ledger-sync rule) is decided by that app: here, it says no.
      const appRule = (t.conditions?.conditions ?? []).some((c) => !c.ruleKey.startsWith('system:'));
      let isAvailable = m ? m.state === 'available' || m.state === 'checked-on-submit' : false;
      if (appRule) isAvailable = false;
      if (this.scenario === 'disagrees' && t.name === 'Withdraw') isAvailable = false;
      return { id: t.id, name: t.name, isAvailable, toStatusId: t.toStatusId };
    });
  }

  validatorError(issue: IssueSnapshot, transitionId: string): string | null {
    const t = purchaseWorkflow.transitions.find((x) => x.id === transitionId);
    if (!t) return null;
    const v = this.currentViewer();
    const verdict = evaluateIssue({ workflow: purchaseWorkflow, issue, viewer: v, directory: purchaseDirectory });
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
      workflow: purchaseWorkflow, issue, viewer: v, directory: purchaseDirectory,
      settings: { showNames: store.showNames }, oracle,
    });
    return { ok: true, verdict, isAdmin: true };
  },

  async getFieldOptions({ fieldId }) {
    await wait(200);
    if (fieldId === F.costCentre) return { ok: true, options: COST_CENTRES };
    return { ok: true, options: [] };
  },

  async fillField({ issueKey, fieldId, value }) {
    await wait(store.delayMs);
    const issue = store.issues[issueKey];
    if (!issue) return fail('404', 'Item not found.');
    issue.fields = { ...issue.fields, [fieldId]: expand(fieldId, value) };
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
    const t = purchaseWorkflow.transitions.find((x) => x.id === transitionId)!;
    issue.statusHistory = [...issue.statusHistory, { fromStatusId: issue.statusId, toStatusId: t.toStatusId, authorAccountId: v.accountId, at: new Date().toISOString() }];
    issue.statusId = t.toStatusId;
    store.emit();
    return { ok: true };
  },

  async askAudience({ audience }: { audience: Audience }) {
    await wait(store.delayMs);
    return { ok: true, via: audience.kind === 'group' ? 'comment' : 'notify' };
  },

  async getAudit({ projectKey }) {
    await wait(store.delayMs + 300);
    const issuesInStatus: Record<string, string[]> = {};
    for (const i of Object.values(store.issues)) (issuesInStatus[i.statusId] ??= []).push(i.key);
    const audit = auditProject({ projectKey, workflows: [purchaseWorkflow], directory: purchaseDirectory, issuesInStatus });
    const unknownRules = purchaseWorkflow.transitions.flatMap((t) =>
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

  async getSettings() {
    await wait(200);
    return { ok: true, settings: { showNames: store.showNames }, isAdmin: true };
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
    store.practice = { exists: true, ready: true, projectKey: 'PUR', projectName: 'Purchase requests (practice)', issueCount: 7, url: '/browse/PUR', createdAt: new Date().toISOString() };
    return { ok: true, ...store.practice };
  },

  async removePractice() {
    await wait(1600);
    store.practice = { exists: false };
    return { ok: true, exists: false };
  },
};

function expand(fieldId: string, value: FieldValue): unknown {
  if (fieldId === F.costCentre && value && typeof value === 'object' && !Array.isArray(value)) {
    return COST_CENTRES.find((c) => c.id === value.id) ?? value;
  }
  return value;
}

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
