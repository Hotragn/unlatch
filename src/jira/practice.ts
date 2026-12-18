// Builds and removes the practice project: a small purchase-request process with real
// Jira system rules, so anyone can try Unlatch on a site whose workflows have no rules yet.
// Everything created is recorded, and removal deletes exactly those things.

import type { Requester } from './gateway';
import { JiraError, p } from './gateway';
import { jiraError } from './mappers';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface PracticeRecord {
  projectId: string;
  projectKey: string;
  projectName: string;
  roleId?: string;
  workflowSchemeId?: string;
  workflowIds: string[];
  createdStatusIds: string[];
  issueKeys: string[];
  createdAt: string;
  subTypeId?: string;
  /** True once every step finished. */
  ready?: boolean;
}

export interface PracticeStore {
  get(): Promise<PracticeRecord | undefined>;
  set(r: PracticeRecord | undefined): Promise<void>;
}

const PROJECT_NAME = 'Purchase requests (practice)';
const ROLE_NAME = 'Finance approvers (practice)';
const WF_MAIN = 'Purchase request (Unlatch practice)';
const WF_SUB = 'Quote sub-task (Unlatch practice)';

const ok = (r: { status: number }) => r.status >= 200 && r.status < 300;
async function must(step: string, pr: Promise<{ status: number; body: any }>): Promise<any> {
  const r = await pr;
  if (!ok(r)) throw new JiraError(r.status, `${step}: ${jiraError(r.body, r.status)}`, 'PRACTICE_STEP');
  return r.body;
}

function setRef(ref: Record<string, string>, prefix: string, name: string, id: string) {
  ref[prefix === 'main' ? name : `sub:${name}`] = id;
  ref[`${prefix}:${name}:id`] = id;
}

type Cat = 'TODO' | 'IN_PROGRESS' | 'DONE';
const MAIN_STATUSES: [string, Cat][] = [
  ['Requested', 'TODO'], ['In review', 'IN_PROGRESS'], ['Awaiting approval', 'IN_PROGRESS'],
  ['Approved', 'IN_PROGRESS'], ['Ordered', 'IN_PROGRESS'], ['Closed', 'DONE'], ['Rejected', 'DONE'],
];
const SUB_STATUSES: [string, Cat][] = [['To Do', 'TODO'], ['Done', 'DONE']];

/** The workflow definitions, built from status references. Exported for tests. */
export function practiceWorkflows(ref: Record<string, string>, roleId: string, opts: { reporterRule?: boolean } = {}) {
  const reporterRule = opts.reporterRule !== false;
  const t = (id: string, name: string, type: string, to: string, from: string[], extra: Record<string, unknown> = {}) => ({
    id, name, type, toStatusReference: ref[to], description: '', properties: {}, actions: [], triggers: [], validators: [],
    links: from.map((f) => ({ fromStatusReference: ref[f], fromPort: 0, toPort: 1 })),
    ...extra,
  });
  const cond = (operation: 'ALL' | 'ANY', conditions: { ruleKey: string; parameters: Record<string, string> }[]) => ({ operation, conditions, conditionGroups: [] });
  const layout = (names: string[]) => names.map((n, i) => ({ statusReference: ref[n], properties: {}, layout: { x: 160 * i, y: 0 } }));

  const main = {
    name: WF_MAIN,
    description: 'Practice workflow created by Unlatch. Safe to remove from the Unlatch settings page.',
    startPointLayout: { x: -120, y: 0 },
    statuses: layout(MAIN_STATUSES.map((s) => s[0])),
    transitions: [
      t('1', 'Create', 'INITIAL', 'Requested', []),
      t('11', 'Start review', 'DIRECTED', 'In review', ['Requested']),
      t('21', 'Send for approval', 'DIRECTED', 'Awaiting approval', ['In review'], {
        conditions: cond('ALL', [{ ruleKey: 'system:parent-or-child-blocking-condition', parameters: { blocker: 'CHILD', statusIds: ref['sub:Done:id'] } }]),
        validators: [{ ruleKey: 'system:validate-field-value', parameters: { ruleType: 'fieldRequired', fieldsRequired: 'duedate', ignoreContext: 'false', errorMessage: 'Add the date you need this by.' } }],
      }),
      t('31', 'Approve', 'DIRECTED', 'Approved', ['Awaiting approval'], {
        conditions: cond('ALL', [
          { ruleKey: 'system:restrict-issue-transition', parameters: { roleIds: roleId } },
          { ruleKey: 'system:separation-of-duties', parameters: { fromStatusId: ref['main:In review:id'], toStatusId: ref['main:Awaiting approval:id'] } },
        ]),
      }),
      t('32', 'Reject', 'DIRECTED', 'Rejected', ['Awaiting approval'], {
        conditions: cond('ALL', [{ ruleKey: 'system:restrict-issue-transition', parameters: { roleIds: roleId } }]),
      }),
      t('41', 'Place order', 'DIRECTED', 'Ordered', ['Approved'], {
        validators: [{ ruleKey: 'system:validate-field-value', parameters: { ruleType: 'fieldRequired', fieldsRequired: 'description', ignoreContext: 'false', errorMessage: 'Put the supplier and cost centre in the description.' } }],
      }),
      t('51', 'Mark delivered', 'DIRECTED', 'Closed', ['Ordered'], {
        conditions: cond('ALL', [{ ruleKey: 'system:restrict-from-all-users', parameters: { restrictMode: 'users' } }]),
      }),
      t('52', 'Close', 'DIRECTED', 'Closed', ['Ordered']),
      t('91', 'Withdraw', 'GLOBAL', 'Rejected', [], {
        // Atlassian's rule reference says accountIds (allow-reporter) may be limited to
        // team-managed projects, so the caller can build this without the reporter rule.
        conditions: cond('ANY', [
          ...(reporterRule ? [{ ruleKey: 'system:restrict-issue-transition', parameters: { accountIds: 'allow-reporter' } }] : []),
          { ruleKey: 'system:restrict-issue-transition', parameters: { permissionKeys: 'ADMINISTER_PROJECTS' } },
        ]),
      }),
    ],
  };
  const sub = {
    name: WF_SUB,
    description: 'Practice sub-task workflow created by Unlatch.',
    startPointLayout: { x: -120, y: 0 },
    statuses: layout(['sub:To Do', 'sub:Done']),
    transitions: [
      t('1', 'Create', 'INITIAL', 'sub:To Do', []),
      t('11', 'Reopen', 'GLOBAL', 'sub:To Do', []),
      t('21', 'Done', 'GLOBAL', 'sub:Done', []),
    ],
  };
  return [main, sub];
}

export class PracticeProject {
  constructor(private readonly jira: Requester, private readonly store: PracticeStore) {}

  async status(): Promise<{ exists: boolean; record?: PracticeRecord }> {
    const rec = await this.store.get();
    if (!rec) return { exists: false };
    const r = await this.jira.asApp(p`/rest/api/3/project/${rec.projectId}`);
    if (!ok(r)) {
      await this.store.set(undefined);
      return { exists: false };
    }
    return { exists: true, record: rec };
  }

  private async findStatus(name: string, cat: Cat): Promise<string | undefined> {
    const r = await this.jira.asApp(p`/rest/api/3/statuses/search?searchString=${name}` + '&maxResults=50');
    if (!ok(r)) return undefined;
    const hit = (r.body?.values ?? []).find((s: any) => s.name?.toLowerCase() === name.toLowerCase() && s.statusCategory === cat && (!s.scope || s.scope.type === 'GLOBAL'));
    return hit?.id;
  }

  private async freeKey(): Promise<string> {
    for (const k of ['UNLP', 'UNLP2', 'UNLP3', 'UNLPR', 'UNLPX']) {
      const r = await this.jira.asApp(p`/rest/api/3/project/${k}`);
      if (r.status === 404) return k;
    }
    throw new JiraError(409, 'Couldn\'t find a free project key for the practice project.', 'PRACTICE_KEY');
  }

  static readonly STEPS = ['setup', 'project', 'items'] as const;

  /**
   * Runs one creation step. The UI calls 'setup', 'project', then 'items', each well inside
   * Forge's resolver time limit. Progress is saved after every step, so a failed step can be
   * retried and removal always knows what exists.
   */
  async step(step: (typeof PracticeProject.STEPS)[number], callerAccountId: string): Promise<PracticeRecord> {
    let rec = await this.store.get();
    if (step === 'setup') {
      if (rec?.projectId) return rec;
      rec = rec ?? { projectId: '', projectKey: '', projectName: PROJECT_NAME, workflowIds: [], createdStatusIds: [], issueKeys: [], createdAt: new Date().toISOString() };
    }
    if (!rec) throw new JiraError(409, 'Start the practice project from the beginning.', 'PRACTICE_ORDER');
    const save = async () => this.store.set(rec);
    try {
      if (step === 'setup') {
        if (!rec.roleId) {
          const role = await must('Creating the approvers role', this.jira.asApp('/rest/api/3/role', {
            method: 'POST', body: { name: ROLE_NAME, description: 'Created by Unlatch for the practice project. Removed with it.' },
          }));
          rec.roleId = String(role.id);
          await save();
        }
        if (!rec.workflowIds.length) {
          // Rule parameters need real status ids, so reuse same-named statuses or create the
          // missing ones first. With ids known, each status's reference is its id.
          const ref: Record<string, string> = {};
          const want = [...MAIN_STATUSES.map(([n, c]) => ['main', n, c] as const), ...SUB_STATUSES.map(([n, c]) => ['sub', n, c] as const)];
          const missing: { prefix: string; name: string; cat: Cat }[] = [];
          for (const [prefix, name, cat] of want) {
            const id = await this.findStatus(name, cat);
            if (id) setRef(ref, prefix, name, id);
            else missing.push({ prefix, name, cat });
          }
          if (missing.length) {
            const created = await must('Creating statuses', this.jira.asApp('/rest/api/3/statuses', {
              method: 'POST',
              body: { scope: { type: 'GLOBAL' }, statuses: missing.map((m) => ({ name: m.name, statusCategory: m.cat, description: 'Created by Unlatch for the practice project.' })) },
            }));
            for (const c of created ?? []) {
              const m = missing.find((x) => x.name === c.name);
              if (!m) continue;
              rec.createdStatusIds.push(String(c.id));
              setRef(ref, m.prefix, m.name, String(c.id));
            }
            await save();
          }
          const statuses = want.map(([prefix, name, cat]) => ({ id: ref[`${prefix}:${name}:id`], name, statusCategory: cat, statusReference: ref[`${prefix}:${name}:id`], description: '' }));
          if (statuses.some((x) => !x.id)) throw new JiraError(500, 'Jira didn\'t return ids for the new statuses.', 'PRACTICE_STEP');
          const body = (reporterRule: boolean) => ({ scope: { type: 'GLOBAL' }, statuses: dedupeStatuses(statuses), workflows: practiceWorkflows(ref, rec!.roleId!, { reporterRule }) });
          let first = await this.jira.asApp('/rest/api/3/workflows/create', { method: 'POST', body: body(true) });
          if (first.status === 400) first = await this.jira.asApp('/rest/api/3/workflows/create', { method: 'POST', body: body(false) });
          const wf = await must('Creating the workflow', Promise.resolve(first));
          rec.workflowIds = (wf?.workflows ?? []).map((w: any) => String(w.id));
          await save();
        }
        if (!rec.workflowSchemeId) {
          const types = await must('Reading work types', this.jira.asApp('/rest/api/3/issuetype'));
          const subType = (types ?? []).find((t: any) => t.subtask && !t.scope);
          rec.subTypeId = subType?.id;
          const scheme = await must('Creating the workflow scheme', this.jira.asApp('/rest/api/3/workflowscheme', {
            method: 'POST',
            body: { name: 'Purchase requests (Unlatch practice)', description: 'Created by Unlatch.', defaultWorkflow: WF_MAIN, issueTypeMappings: subType ? { [subType.id]: WF_SUB } : {} },
          }));
          rec.workflowSchemeId = String(scheme.id);
          await save();
        }
      } else if (step === 'project') {
        if (!rec.projectId) {
          rec.projectKey = await this.freeKey();
          const project = await must('Creating the project', this.jira.asApp('/rest/api/3/project', {
            method: 'POST',
            body: { key: rec.projectKey, name: PROJECT_NAME, projectTypeKey: 'business', leadAccountId: callerAccountId, workflowScheme: Number(rec.workflowSchemeId), description: 'A practice project from Unlatch. Try moving the items, then remove it from the Unlatch settings page.' },
          }));
          rec.projectId = String(project.id);
          await save();
          await this.addSomeoneToRole(rec, callerAccountId);
        }
      } else if (step === 'items') {
        if (!rec.ready) {
          if (!rec.issueKeys.length) await this.seed(rec, callerAccountId, rec.subTypeId);
          rec.ready = true;
          await save();
        }
      }
      return rec;
    } catch (err) {
      await save();
      throw err;
    }
  }

  /** Puts one other person in the approvers role, so the role isn't empty. Never the caller. */
  private async addSomeoneToRole(rec: PracticeRecord, caller: string): Promise<void> {
    if (!rec.roleId) return;
    const r = await this.jira.asApp('/rest/api/3/users/search?maxResults=100');
    if (!ok(r)) return;
    const other = (r.body ?? []).find((u: any) => u.accountType === 'atlassian' && u.active && u.accountId !== caller);
    if (!other) return;
    await this.jira.asApp(p`/rest/api/3/project/${rec.projectKey}/role/${rec.roleId}`, { method: 'POST', body: { user: [other.accountId] } });
  }

  private async seed(rec: PracticeRecord, caller: string, subTypeId?: string): Promise<void> {
    const project = await must('Reading the project', this.jira.asApp(p`/rest/api/3/project/${rec.projectKey}`));
    const task = (project.issueTypes ?? []).find((t: any) => !t.subtask && (t.hierarchyLevel ?? 0) === 0);
    if (!task) throw new JiraError(400, 'The practice project has no standard work type.', 'PRACTICE_TYPE');
    const text = (s: string) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: s }] }] });
    const make = async (summary: string, extra: Record<string, unknown> = {}) => {
      const r = await must(`Creating "${summary}"`, this.jira.asUser('/rest/api/3/issue', {
        method: 'POST', body: { fields: { project: { id: rec.projectId }, issuetype: { id: task.id }, summary, reporter: { accountId: caller }, ...extra } },
      }));
      rec.issueKeys.push(r.key);
      return r.key as string;
    };
    const move = async (key: string, name: string) => {
      // Best effort: an item left in an earlier status is still a useful practice item.
      const t = await this.jira.asUser(p`/rest/api/3/issue/${key}/transitions`);
      if (!ok(t)) return;
      const hit = (t.body?.transitions ?? []).find((x: any) => x.name === name);
      if (hit) await this.jira.asUser(p`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: { transition: { id: hit.id } } });
    };
    const due = new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10);

    const desks = await make('Standing desks for the Leeds office', { duedate: due, description: text('Six desks, height-adjustable. Supplier: Ergo Works.') });
    await move(desks, 'Start review');
    await move(desks, 'Send for approval');

    const laptops = await make('Laptop refresh for the design team');
    await move(laptops, 'Start review');
    if (subTypeId) {
      for (const [summary, done] of [['Quote from supplier A', true], ['Quote from supplier B', false], ['Quote from supplier C', false]] as const) {
        const r = await this.jira.asUser('/rest/api/3/issue', { method: 'POST', body: { fields: { project: { id: rec.projectId }, issuetype: { id: subTypeId }, parent: { key: laptops }, summary } } });
        if (ok(r)) {
          rec.issueKeys.push(r.body.key);
          if (done) await move(r.body.key, 'Done');
        }
      }
    }
    await make('Booth materials for the spring trade show', { duedate: due });
    const toner = await make('Printer toner, second floor', { duedate: due });
    await move(toner, 'Start review');
  }

  async remove(): Promise<void> {
    const rec = await this.store.get();
    if (!rec) return;
    const errors: string[] = [];
    const run = async (step: string, pr: Promise<{ status: number; body: any }>) => {
      const r = await pr;
      if (!ok(r) && r.status !== 404) errors.push(`${step}: ${jiraError(r.body, r.status)}`);
    };
    if (rec.projectId) await run('Deleting the project', this.jira.asApp(p`/rest/api/3/project/${rec.projectId}` + '?enableUndo=false', { method: 'DELETE' }));
    if (rec.workflowSchemeId) await run('Deleting the workflow scheme', this.jira.asApp(p`/rest/api/3/workflowscheme/${rec.workflowSchemeId}`, { method: 'DELETE' }));
    for (const id of rec.workflowIds) await run('Deleting a workflow', this.jira.asApp(p`/rest/api/3/workflow/${id}`, { method: 'DELETE' }));
    if (rec.createdStatusIds.length) await run('Deleting statuses', this.jira.asApp('/rest/api/3/statuses?' + rec.createdStatusIds.map((id) => `id=${encodeURIComponent(id)}`).join('&'), { method: 'DELETE' }));
    if (rec.roleId) await run('Deleting the role', this.jira.asApp(p`/rest/api/3/role/${rec.roleId}`, { method: 'DELETE' }));
    if (errors.length) {
      throw new JiraError(500, `Some practice pieces are still there. ${errors.join(' ')}`, 'PRACTICE_REMOVE');
    }
    await this.store.set(undefined);
  }
}

function dedupeStatuses(statuses: any[]): any[] {
  const seen = new Map<string, any>();
  for (const s of statuses) {
    const k = s.id ?? s.name;
    if (!seen.has(k)) seen.set(k, s);
  }
  // Workflows reference statuses by statusReference; same-id duplicates must share one reference.
  return [...seen.values()];
}
