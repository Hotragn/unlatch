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
  /** A second role, left empty on purpose, so the "nobody can make this move" case is visible. */
  legalRoleId?: string;
  workflowSchemeId?: string;
  workflowIds: string[];
  createdStatusIds: string[];
  issueKeys: string[];
  createdAt: string;
  subTypeId?: string;
  /** Workflow and scheme names used, with a number added if the plain name was taken. */
  workflowNames?: { main: string; sub: string };
  /** Seed items already made, by name, so a retried 'items' step resumes instead of repeating. */
  seeded?: Record<string, string>;
  /** False when Jira refused the reporter rule and Withdraw was built for project admins only. */
  reporterRule?: boolean;
  /** True once every step finished. */
  ready?: boolean;
}

export interface PracticeState {
  /** The project exists (or Jira couldn't say otherwise). */
  exists: boolean;
  /** Something was built but there is no project yet: it can be finished or removed. */
  partial?: boolean;
  record?: PracticeRecord;
}

export interface PracticeStore {
  get(): Promise<PracticeRecord | undefined>;
  set(r: PracticeRecord | undefined): Promise<void>;
}

const PROJECT_NAME = 'Purchase requests (practice)';
const ROLE_NAME = 'Finance approvers (practice)';
const LEGAL_ROLE_NAME = 'Legal reviewers (practice)';
const WF_MAIN = 'Purchase request (Unlatch practice)';
const WF_SUB = 'Quote sub-task (Unlatch practice)';
const SCHEME_NAME = 'Purchase requests (Unlatch practice)';

/** The seed items by their part in the guide. Their keys are read back from the record. */
export const PRACTICE_ITEMS = {
  desks: 'Standing desks for the Leeds office',
  laptops: 'Laptop refresh for the design team',
  booth: 'Booth materials for the spring trade show',
  toner: 'Printer toner, second floor',
} as const;
export type PracticeGuide = Partial<Record<keyof typeof PRACTICE_ITEMS, string>>;

/** Real keys for the guide: the project key can be UNLP2 and sub-tasks can be missing, so never assume UNLP-1. */
export function practiceGuide(rec: Pick<PracticeRecord, 'seeded'>): PracticeGuide {
  const out: PracticeGuide = {};
  for (const [part, summary] of Object.entries(PRACTICE_ITEMS) as [keyof typeof PRACTICE_ITEMS, string][]) {
    const key = rec.seeded?.[summary];
    if (key) out[part] = key;
  }
  return out;
}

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
export function practiceWorkflows(ref: Record<string, string>, roleId: string, opts: { reporterRule?: boolean; legalRoleId?: string; names?: { main: string; sub: string } } = {}) {
  const reporterRule = opts.reporterRule !== false;
  const t = (id: string, name: string, type: string, to: string, from: string[], extra: Record<string, unknown> = {}) => ({
    id, name, type, toStatusReference: ref[to], description: '', properties: {}, actions: [], triggers: [], validators: [],
    links: from.map((f) => ({ fromStatusReference: ref[f], fromPort: 0, toPort: 1 })),
    ...extra,
  });
  const cond = (operation: 'ALL' | 'ANY', conditions: { ruleKey: string; parameters: Record<string, string> }[]) => ({ operation, conditions, conditionGroups: [] });
  const layout = (names: string[]) => names.map((n, i) => ({ statusReference: ref[n], properties: {}, layout: { x: 160 * i, y: 0 } }));

  const main = {
    name: opts.names?.main ?? WF_MAIN,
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
      ...(opts.legalRoleId ? [t('33', 'Legal sign-off', 'DIRECTED', 'Approved', ['Awaiting approval'], {
        description: 'Orders that need a contract review. The Legal reviewers (practice) role has no members on purpose.',
        conditions: cond('ALL', [{ ruleKey: 'system:restrict-issue-transition', parameters: { roleIds: opts.legalRoleId } }]),
      })] : []),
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
      // Withdraw only while the request is still open, not from Ordered, Closed or Rejected.
      t('91', 'Withdraw', 'DIRECTED', 'Rejected', ['Requested', 'In review', 'Awaiting approval', 'Approved'], {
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
    name: opts.names?.sub ?? WF_SUB,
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

  /**
   * Never forgets what was built: the record is the only list removal has. A record without
   * a project is "partial" (finish or remove it). Only a 404 for the project counts as "gone";
   * any other error leaves the record as it is.
   */
  async status(): Promise<PracticeState> {
    const rec = await this.store.get();
    if (!rec) return { exists: false };
    if (!rec.projectId) return { exists: false, partial: true, record: rec };
    const r = await this.jira.asApp(p`/rest/api/3/project/${rec.projectId}`);
    if (r.status === 404) {
      // Someone deleted the project in Jira. The roles, workflows and scheme are still ours.
      rec.projectId = '';
      rec.projectKey = '';
      rec.issueKeys = [];
      rec.seeded = {};
      rec.ready = false;
      await this.store.set(rec);
      return { exists: false, partial: true, record: rec };
    }
    return { exists: true, record: rec };
  }

  private async findRole(name: string): Promise<string | undefined> {
    const r = await this.jira.asApp('/rest/api/3/role');
    if (!ok(r)) return undefined;
    const hit = (r.body ?? []).find((x: any) => x.name === name);
    return hit ? String(hit.id) : undefined;
  }

  /** A workflow name not already used on the site: the plain name, else "name 2", "name 3"... */
  private async freeWorkflowName(base: string): Promise<string> {
    const r = await this.jira.asApp(p`/rest/api/3/workflows/search?queryString=${base}` + '&maxResults=50');
    const taken = new Set<string>(ok(r) ? (r.body?.values ?? []).map((w: any) => w.id?.name ?? w.name) : []);
    for (let n = 1; n < 20; n++) {
      const name = n === 1 ? base : `${base} ${n}`;
      if (!taken.has(name)) return name;
    }
    return `${base} ${Date.now() % 100000}`;
  }

  private async findStatus(name: string, cat: Cat): Promise<string | undefined> {
    const r = await this.jira.asApp(p`/rest/api/3/statuses/search?searchString=${name}` + '&maxResults=50');
    if (!ok(r)) return undefined;
    const hit = (r.body?.values ?? []).find((s: any) => s.name?.toLowerCase() === name.toLowerCase() && s.statusCategory === cat && (!s.scope || s.scope.type === 'GLOBAL'));
    return hit?.id;
  }

  private async freeKey(): Promise<string> {
    for (const k of ['UNLP', 'UNLP2', 'UNLP3', 'UNLP4', 'UNLP5', 'UNLPR', 'UNLPX']) {
      const r = await this.jira.asApp(p`/rest/api/3/project/${k}`);
      if (r.status === 404) return k;
      // Anything but "found" or "not found" is a real error, not a taken key.
      if (!ok(r)) throw new JiraError(r.status, `Checking project keys: ${jiraError(r.body, r.status)}`, 'PRACTICE_STEP');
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
        if (!rec.roleId) rec.roleId = await this.findRole(ROLE_NAME);
        if (!rec.roleId) {
          const role = await must('Creating the approvers role', this.jira.asApp('/rest/api/3/role', {
            method: 'POST', body: { name: ROLE_NAME, description: 'Created by Unlatch for the practice project. Removed with it.' },
          }));
          rec.roleId = String(role.id);
          await save();
        }
        if (!rec.legalRoleId) rec.legalRoleId = await this.findRole(LEGAL_ROLE_NAME);
        if (!rec.legalRoleId) {
          const legal = await must('Creating the legal role', this.jira.asApp('/rest/api/3/role', {
            method: 'POST', body: { name: LEGAL_ROLE_NAME, description: 'Created by Unlatch for the practice project, empty on purpose. Removed with it.' },
          }));
          rec.legalRoleId = String(legal.id);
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
          // A workflow left over from an earlier try keeps its name, so pick names not in use.
          const names = { main: await this.freeWorkflowName(WF_MAIN), sub: await this.freeWorkflowName(WF_SUB) };
          rec.workflowNames = names;
          const body = (reporterRule: boolean) => ({ scope: { type: 'GLOBAL' }, statuses: dedupeStatuses(statuses), workflows: practiceWorkflows(ref, rec!.roleId!, { reporterRule, legalRoleId: rec!.legalRoleId, names }) });
          const create = async (reporterRule: boolean) => {
            let r = await this.jira.asApp('/rest/api/3/workflows/create', { method: 'POST', body: body(reporterRule) });
            // 409: another workflow update is running on the site. Wait and try once more.
            if (r.status === 409) {
              await new Promise((res) => setTimeout(res, 2000));
              r = await this.jira.asApp('/rest/api/3/workflows/create', { method: 'POST', body: body(reporterRule) });
            }
            return r;
          };
          let first = await create(true);
          rec.reporterRule = true;
          // Atlassian documents the reporter rule as team-managed only; a 400 may be that.
          if (first.status === 400) { first = await create(false); rec.reporterRule = false; }
          const wf = await must('Creating the workflow', Promise.resolve(first));
          rec.workflowIds = (wf?.workflows ?? []).map((w: any) => String(w.id));
          await save();
        }
        if (!rec.workflowSchemeId) {
          const types = await must('Reading work types', this.jira.asApp('/rest/api/3/issuetype'));
          const subType = (types ?? []).find((t: any) => t.subtask && !t.scope);
          rec.subTypeId = subType?.id;
          const names = rec.workflowNames ?? { main: WF_MAIN, sub: WF_SUB };
          const schemeBody = (name: string) => ({ name, description: 'Created by Unlatch.', defaultWorkflow: names.main, issueTypeMappings: subType ? { [subType.id]: names.sub } : {} });
          // Scheme names must be unique; one left from an earlier try takes the plain name.
          let res = await this.jira.asApp('/rest/api/3/workflowscheme', { method: 'POST', body: schemeBody(SCHEME_NAME) });
          for (let n = 2; res.status === 400 && n <= 4; n++) {
            res = await this.jira.asApp('/rest/api/3/workflowscheme', { method: 'POST', body: schemeBody(`${SCHEME_NAME} ${n}`) });
          }
          const scheme = await must('Creating the workflow scheme', Promise.resolve(res));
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
          await this.seed(rec, save, rec.subTypeId);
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

  /** Puts up to two other people in the approvers role, so it isn't empty and one approver
   *  can stand in for the other under separation of duties. Never the caller. */
  private async addSomeoneToRole(rec: PracticeRecord, caller: string): Promise<void> {
    if (!rec.roleId) return;
    const r = await this.jira.asApp('/rest/api/3/users/search?maxResults=100');
    if (!ok(r)) return;
    const others = (r.body ?? []).filter((u: any) => u.accountType === 'atlassian' && u.active && u.accountId !== caller).slice(0, 2);
    if (!others.length) return;
    await this.jira.asApp(p`/rest/api/3/project/${rec.projectKey}/role/${rec.roleId}`, { method: 'POST', body: { user: others.map((u: any) => u.accountId) } });
  }

  /**
   * Makes the seven practice items. Each item is recorded as soon as it exists, so a retry
   * after a timeout or error makes only the missing ones.
   */
  private async seed(rec: PracticeRecord, save: () => Promise<void>, subTypeId?: string): Promise<void> {
    rec.seeded = rec.seeded ?? {};
    const seeded = rec.seeded;
    const project = await must('Reading the project', this.jira.asApp(p`/rest/api/3/project/${rec.projectKey}`));
    const task = (project.issueTypes ?? []).find((t: any) => !t.subtask && (t.hierarchyLevel ?? 0) === 0);
    if (!task) throw new JiraError(400, 'The practice project has no standard work type.', 'PRACTICE_TYPE');
    const text = (s: string) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: s }] }] });
    const move = async (key: string, name: string) => {
      // Best effort: an item left in an earlier status is still a useful practice item.
      const t = await this.jira.asUser(p`/rest/api/3/issue/${key}/transitions`);
      if (!ok(t)) return;
      const hit = (t.body?.transitions ?? []).find((x: any) => x.name === name);
      if (hit) await this.jira.asUser(p`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: { transition: { id: hit.id } } });
    };
    // The reporter defaults to the caller (these calls run as the user), so it isn't sent:
    // setting it needs the Reporter field on the create screen and Modify Reporter.
    const make = async (summary: string, fields: Record<string, unknown>, moves: string[], required = true): Promise<string | undefined> => {
      if (seeded[summary]) return seeded[summary];
      const r = await this.jira.asUser('/rest/api/3/issue', { method: 'POST', body: { fields: { project: { id: rec.projectId }, summary, ...fields } } });
      if (!ok(r)) {
        if (required) throw new JiraError(r.status, `Creating "${summary}": ${jiraError(r.body, r.status)}`, 'PRACTICE_STEP');
        return undefined;
      }
      const key = String(r.body.key);
      seeded[summary] = key;
      rec.issueKeys.push(key);
      await save();
      for (const m of moves) await move(key, m);
      return key;
    };
    const due = new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10);
    const type = { issuetype: { id: task.id } };

    await make(PRACTICE_ITEMS.desks, { ...type, duedate: due, description: text('Six desks, height-adjustable. Supplier: Ergo Works.') }, ['Start review', 'Send for approval']);
    const laptops = await make(PRACTICE_ITEMS.laptops, type, ['Start review']);
    if (subTypeId && laptops) {
      for (const [summary, done] of [['Quote from supplier A', true], ['Quote from supplier B', false], ['Quote from supplier C', false]] as const) {
        await make(summary, { issuetype: { id: subTypeId }, parent: { key: laptops } }, done ? ['Done'] : [], false);
      }
    }
    await make(PRACTICE_ITEMS.booth, { ...type, duedate: due }, []);
    // No due date on purpose: "Send for approval" then shows the fill-the-field fix.
    await make(PRACTICE_ITEMS.toner, type, ['Start review']);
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
    if (rec.legalRoleId) await run('Deleting the legal role', this.jira.asApp(p`/rest/api/3/role/${rec.legalRoleId}`, { method: 'DELETE' }));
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
