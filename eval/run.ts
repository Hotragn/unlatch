// Offline evaluation. Generates random workflows, items and viewers from the system rule
// catalogue and measures what we can measure without a Jira site:
//   1. robustness: evaluations that throw (target 0)
//   2. privacy: member names in output when names are off (target 0)
//   3. raw ids in sentences: customfield_ / account ids / status ids shown to people (target 0)
//   4. differential check: hidden vs not-hidden against a small independent reference model
//      for the rules a person most often hits (role/group/assignee/reporter, sub-tasks,
//      separation of duties, field value)
//   5. Rovo action size and evaluation latency
// The live comparison against Jira's own transitions endpoint is eval/live.ts.
// Usage: npm run eval [-- --n 5000 --seed 7]

import { writeFileSync, mkdirSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { evaluateIssue } from '../src/engine/evaluate';
import { toAgentAnswer } from '../src/engine/agent';
import { RuleRegistry } from '../src/engine/rules';
import type {
  ConditionGroup, Directory, IssueSnapshot, Member, RuleConfig, StatusInfo, Viewer, WorkflowModel, WorkflowTransition,
} from '../src/engine/types';

const args = process.argv.slice(2);
const N = Number(args[args.indexOf('--n') + 1]) || 5000;
const SEED = Number(args[args.indexOf('--seed') + 1]) || 7;

let state = SEED >>> 0;
function rnd(): number { // mulberry32
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)];
const chance = (p: number) => rnd() < p;
const some = <T>(xs: T[], p = 0.4) => xs.filter(() => chance(p));

const FIRST = ['Ava', 'Ben', 'Chen', 'Dara', 'Eli', 'Fatima', 'Gus', 'Hana', 'Ivo', 'Jo', 'Kemi', 'Luis'];
const LAST = ['Adams', 'Brook', 'Cruz', 'Diallo', 'Evans', 'Fong', 'Grant', 'Haddad', 'Ito', 'Jensen'];
const people: Member[] = Array.from({ length: 24 }, (_, i) => ({
  accountId: `70121:${(1000 + i).toString(16)}aa-bb${i}`,
  displayName: `${FIRST[i % FIRST.length]} ${LAST[(i * 7) % LAST.length]}`,
}));

function scenario(i: number) {
  const nStatus = 3 + Math.floor(rnd() * 6);
  const statuses: StatusInfo[] = Array.from({ length: nStatus }, (_, k) => ({
    id: String(20000 + k), name: `Stage ${String.fromCharCode(65 + k)}`, category: k === 0 ? 'new' : k === nStatus - 1 ? 'done' : 'indeterminate',
  }));
  const roles = Object.fromEntries(Array.from({ length: 4 }, (_, k) => {
    const id = String(10300 + k);
    return [id, { id, name: ['Approvers', 'Buyers', 'Reviewers', 'Legal'][k], members: some(people, 0.25) }];
  }));
  const groups = Object.fromEntries(Array.from({ length: 3 }, (_, k) => {
    const id = `grp-${k}-0000-4000-8000-${i}`;
    return [id, { id, name: ['finance', 'ops', 'it-admins'][k], members: some(people, 0.2) }];
  }));
  const fields = {
    customfield_10100: { id: 'customfield_10100', name: 'Amount', type: 'number' },
    customfield_10101: { id: 'customfield_10101', name: 'Cost centre', type: 'option' },
    customfield_10102: { id: 'customfield_10102', name: 'Owner', type: 'user' },
    customfield_10103: { id: 'customfield_10103', name: 'Start date', type: 'date' },
    duedate: { id: 'duedate', name: 'Due date', type: 'date' },
  };
  const directory: Directory = {
    statuses: Object.fromEntries(statuses.map((s) => [s.id, s])),
    fields, roles, groups,
    permissionNames: { ADMINISTER_PROJECTS: 'Administer projects', TRANSITION_ISSUES: 'Transition work items' },
  };
  const sid = () => pick(statuses).id;
  const roleIds = Object.keys(roles);
  const groupIds = Object.keys(groups);

  const condition = (): RuleConfig => {
    const r = rnd();
    if (r < 0.35) {
      const params: Record<string, string> = {};
      if (chance(0.6)) params.roleIds = some(roleIds, 0.5).join(',') || roleIds[0];
      if (chance(0.3)) params.groupIds = some(groupIds, 0.5).join(',') || groupIds[0];
      if (chance(0.25)) params.accountIds = pick(['allow-assignee', 'allow-reporter', 'allow-assignee,allow-reporter', pick(people).accountId]);
      if (chance(0.15)) params.permissionKeys = 'ADMINISTER_PROJECTS';
      if (chance(0.1)) params.allowUserCustomFields = 'customfield_10102';
      if (Object.keys(params).length === 0) params.roleIds = pick(roleIds);
      return { ruleKey: 'system:restrict-issue-transition', parameters: params };
    }
    if (r < 0.5) return { ruleKey: 'system:parent-or-child-blocking-condition', parameters: { blocker: 'CHILD', statusIds: statuses[statuses.length - 1].id } };
    if (r < 0.62) return { ruleKey: 'system:separation-of-duties', parameters: { fromStatusId: sid(), toStatusId: sid() } };
    if (r < 0.74) return { ruleKey: 'system:check-field-value', parameters: { fieldId: 'customfield_10100', fieldValue: `["${Math.floor(rnd() * 5000)}"]`, comparator: pick(['<', '>', '>=', '<=', '=', '!=']), comparisonType: 'NUMBER' } };
    if (r < 0.82) return { ruleKey: 'system:previous-status-condition', parameters: { previousStatusIds: sid(), not: String(chance(0.3)), mostRecentStatusOnly: String(chance(0.3)) } };
    if (r < 0.87) return { ruleKey: 'system:restrict-from-all-users', parameters: { restrictMode: 'users' } };
    if (r < 0.92) return { ruleKey: 'system:jsd-approvals-block-until-approved', parameters: { approvalConfigurationJson: '{}' } };
    return { ruleKey: pick(['ari:cloud:ecosystem::extension/x/y', 'connect:some-app__condition', 'system:jira-expression-condition']), parameters: {} };
  };
  const validator = (): RuleConfig => pick<RuleConfig>([
    { ruleKey: 'system:validate-field-value', parameters: { ruleType: 'fieldRequired', fieldsRequired: pick(['customfield_10100', 'customfield_10101', 'duedate']) } },
    { ruleKey: 'system:validate-field-value', parameters: { ruleType: 'fieldMatchesRegularExpression', fieldKey: 'customfield_10101', regexp: pick(['^CC-\\d+$', '([']) } },
    { ruleKey: 'system:validate-field-value', parameters: { ruleType: 'dateFieldComparison', date1FieldKey: 'duedate', date2FieldKey: 'customfield_10103', conditionSelected: pick(['>', '>=', '<']), includeTime: 'false' } },
    { ruleKey: 'system:validate-field-value', parameters: { ruleType: 'windowDateComparison', date1FieldKey: 'duedate', date2FieldKey: 'customfield_10103', numberOfDays: String(Math.floor(rnd() * 10)) } },
    { ruleKey: 'system:validate-field-value', parameters: { ruleType: 'fieldChanged', fieldKey: 'customfield_10100' } },
    { ruleKey: 'system:validate-field-value', parameters: { ruleType: 'fieldHasSingleValue', fieldKey: 'labels' } },
    { ruleKey: 'system:check-permission-validator', parameters: { permissionKey: 'ADMINISTER_PROJECTS' } },
    { ruleKey: 'system:parent-or-child-blocking-validator', parameters: { blocker: 'PARENT', statusIds: sid() } },
    { ruleKey: 'system:previous-status-validator', parameters: { previousStatusIds: sid() } },
    { ruleKey: 'system:proforma-forms-submitted', parameters: {} },
  ]);
  const group = (depth: number): ConditionGroup => ({
    operation: chance(0.7) ? 'ALL' : 'ANY',
    conditions: Array.from({ length: 1 + Math.floor(rnd() * 3) }, condition),
    conditionGroups: depth < 2 && chance(0.2) ? [group(depth + 1)] : [],
  });

  const transitions: WorkflowTransition[] = [];
  let tid = 11;
  for (const from of statuses) {
    for (const to of some(statuses.filter((s) => s !== from), 0.4)) {
      transitions.push({
        id: String(tid++), name: `Move to ${to.name}`, type: 'DIRECTED', toStatusId: to.id, fromStatusIds: [from.id],
        conditions: chance(0.75) ? group(0) : undefined,
        validators: chance(0.5) ? Array.from({ length: 1 + Math.floor(rnd() * 2) }, validator) : [],
      });
    }
  }
  if (chance(0.3)) transitions.push({ id: String(tid++), name: 'Cancel', type: 'GLOBAL', toStatusId: statuses[statuses.length - 1].id, fromStatusIds: [], conditions: chance(0.5) ? group(0) : undefined });
  const workflow: WorkflowModel = { name: `Generated ${i}`, scope: 'PROJECT', statuses, transitions };

  const me = pick(people);
  const others = people.filter((p) => p !== me);
  const viewer: Viewer = {
    accountId: me.accountId, displayName: me.displayName,
    roleIds: roleIds.filter((r) => roles[r].members!.some((m) => m.accountId === me.accountId)),
    groupIds: groupIds.filter((g) => groups[g].members!.some((m) => m.accountId === me.accountId)),
    permissions: { TRANSITION_ISSUES: chance(0.97), ADMINISTER_PROJECTS: chance(0.1) },
  };
  const statusId = sid();
  const history = Array.from({ length: Math.floor(rnd() * 5) }, () => ({ fromStatusId: sid(), toStatusId: sid(), authorAccountId: chance(0.4) ? me.accountId : pick(others).accountId, at: '2026-12-01T00:00:00Z' }));
  const issue: IssueSnapshot = {
    key: `GEN-${i}`, id: String(i), projectId: '1', projectKey: 'GEN', issueTypeId: '1', statusId,
    reporterAccountId: chance(0.3) ? me.accountId : pick(others).accountId,
    assigneeAccountId: chance(0.3) ? me.accountId : pick(others).accountId,
    fields: {
      customfield_10100: chance(0.7) ? Math.floor(rnd() * 6000) : null,
      customfield_10101: chance(0.5) ? { id: '1', value: pick(['CC-12', 'Facilities']) } : null,
      customfield_10102: chance(0.3) ? { accountId: chance(0.5) ? me.accountId : pick(others).accountId } : null,
      customfield_10103: chance(0.6) ? '2027-01-05' : null,
      duedate: chance(0.6) ? pick(['2027-01-01', '2027-01-08', '2027-02-01']) : null,
      labels: some(['a', 'b', 'c']),
    },
    children: Array.from({ length: Math.floor(rnd() * 4) }, (_, k) => { const s = pick(statuses); return { key: `GEN-${i}-${k}`, statusId: s.id, statusName: s.name }; }),
    statusHistory: history,
  };
  return { workflow, issue, viewer, directory };
}

// ---- Independent reference for the common rules (written separately from src/engine/rules.ts) ----
type Ref = boolean | null;
function refRule(r: RuleConfig, s: ReturnType<typeof scenario>): Ref {
  const p = r.parameters ?? {};
  const list = (v?: string) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);
  const { viewer: v, issue: it } = s;
  switch (r.ruleKey) {
    case 'system:restrict-issue-transition': {
      const acc = list(p.accountIds);
      if (acc.includes('allow-assignee') && it.assigneeAccountId === v.accountId) return true;
      if (acc.includes('allow-reporter') && it.reporterAccountId === v.accountId) return true;
      if (acc.includes(v.accountId)) return true;
      if (list(p.roleIds).some((x) => v.roleIds.includes(x))) return true;
      if (list(p.groupIds).some((x) => v.groupIds.includes(x))) return true;
      if (list(p.permissionKeys).some((x) => v.permissions[x])) return true;
      if (list(p.allowUserCustomFields).some((f) => (it.fields[f] as { accountId?: string } | null)?.accountId === v.accountId)) return true;
      return false;
    }
    case 'system:parent-or-child-blocking-condition':
      return it.children.every((c) => list(p.statusIds).includes(c.statusId));
    case 'system:separation-of-duties':
      return !it.statusHistory.some((h) => h.authorAccountId === v.accountId && h.fromStatusId === p.fromStatusId && h.toStatusId === p.toStatusId);
    case 'system:restrict-from-all-users':
      return false;
    case 'system:check-field-value': {
      const val = it.fields[p.fieldId!];
      if (val === null || val === undefined) return p.comparator === '!=' ? true : false;
      const want = Number(JSON.parse(p.fieldValue!)[0]);
      const n = Number(val);
      return ({ '<': n < want, '>': n > want, '<=': n <= want, '>=': n >= want, '=': n === want, '!=': n !== want } as Record<string, boolean>)[p.comparator!];
    }
    default:
      return null; // outside the reference's scope
  }
}
function refGroup(g: ConditionGroup | undefined, s: ReturnType<typeof scenario>): Ref {
  if (!g) return true;
  const outs: Ref[] = [...(g.conditions ?? []).map((c) => refRule(c, s)), ...(g.conditionGroups ?? []).map((c) => refGroup(c, s))];
  if (!outs.length) return true;
  if (g.operation === 'ALL') return outs.includes(false) ? false : outs.includes(null) ? null : true;
  return outs.includes(true) ? true : outs.includes(null) ? null : false;
}

// ---- Run ----
const registry = RuleRegistry.default();
const rawId = /(customfield_\d+|70121:[0-9a-f]+|\b2000\d\b|grp-\d)/;
const totals = { scenarios: N, moves: 0, crashes: 0, privacyLeaks: 0, rawIdSentences: 0, sentences: 0, refCompared: 0, refAgree: 0, maxAgentBytes: 0 };
const byRule = new Map<string, { seen: number; passed: number; failed: number; unknown: number }>();
const byState: Record<string, number> = {};
const times: number[] = [];
const disagreements: unknown[] = [];

for (let i = 0; i < N; i++) {
  const s = scenario(i);
  let v;
  const t0 = performance.now();
  try {
    v = evaluateIssue({ ...s, settings: { showNames: false }, now: () => new Date('2026-12-18T12:00:00Z') });
  } catch (err) {
    totals.crashes++;
    if (totals.crashes < 5) console.error('crash', i, err);
    continue;
  }
  times.push(performance.now() - t0);
  const json = JSON.stringify(v);
  if (s.directory && Object.values(s.directory.roles).some((r) => r.members?.some((m) => m.displayName !== s.viewer.displayName && json.includes(m.displayName)))) totals.privacyLeaks++;
  totals.maxAgentBytes = Math.max(totals.maxAgentBytes, Buffer.byteLength(JSON.stringify(toAgentAnswer(v)), 'utf8'));

  for (const m of v.moves) {
    totals.moves++;
    byState[m.state] = (byState[m.state] ?? 0) + 1;
    for (const r of m.reasons) {
      totals.sentences++;
      if (rawId.test(r.sentence) && !r.sentence.includes("can't check")) totals.rawIdSentences++;
      const key = registry.has(r.ruleKey) ? r.ruleKey : r.ruleKey.startsWith('permission:') ? r.ruleKey : 'other app / unknown';
      const b = byRule.get(key) ?? { seen: 0, passed: 0, failed: 0, unknown: 0 };
      b.seen++;
      if (r.passed === true) b.passed++; else if (r.passed === false) b.failed++; else b.unknown++;
      byRule.set(key, b);
    }
    if (!s.viewer.permissions.TRANSITION_ISSUES) continue;
    const t = s.workflow.transitions.find((x) => x.id === m.transitionId)!;
    const ref = refGroup(t.conditions, s);
    if (ref === null) continue;
    totals.refCompared++;
    const engineHidden = m.state === 'hidden';
    const refHidden = ref === false;
    if (engineHidden === refHidden && m.state !== 'unknown') totals.refAgree++;
    else if (disagreements.length < 10) disagreements.push({ scenario: i, move: m.name, engine: m.state, reference: ref, reasons: m.reasons.map((r) => r.sentence) });
  }
}

times.sort((a, b) => a - b);
const pct = (q: number) => times[Math.min(times.length - 1, Math.floor(q * times.length))];
const report = {
  seed: SEED,
  ...totals,
  refAgreementPct: totals.refCompared ? +(100 * totals.refAgree / totals.refCompared).toFixed(2) : null,
  stateCounts: byState,
  latencyMs: { p50: +pct(0.5).toFixed(3), p95: +pct(0.95).toFixed(3), max: +times[times.length - 1].toFixed(3) },
  ruleTypes: Object.fromEntries([...byRule.entries()].sort()),
  ruleKeysHandled: registry.knownKeys.length,
  disagreements,
  node: process.version,
};

mkdirSync('eval/results', { recursive: true });
writeFileSync('eval/results/offline.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ ...report, ruleTypes: undefined, disagreements: disagreements.length }, null, 2));
console.table(report.ruleTypes);
