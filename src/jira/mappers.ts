// Pure mappers from Jira Cloud REST v3 JSON to engine inputs. No network here, so every
// shape is unit-tested against payloads in the documented format.

import type {
  ConditionGroup, FieldInfo, IssueSnapshot, LinkedItem, OracleTransition, RuleConfig, StatusChange,
  StatusCategory, StatusInfo, WorkflowModel, WorkflowTransition,
} from '../engine/types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export function category(key: string | undefined): StatusCategory {
  switch ((key ?? '').toUpperCase()) {
    case 'TODO': case 'NEW': return 'new';
    case 'DONE': return 'done';
    default: return 'indeterminate';
  }
}

function rule(r: Json): RuleConfig {
  const parameters: Record<string, string> = {};
  for (const [k, v] of Object.entries(r?.parameters ?? {})) {
    if (v === null || v === undefined) continue;
    parameters[k] = typeof v === 'string' ? v : JSON.stringify(v);
  }
  return { id: r?.id, ruleKey: String(r?.ruleKey ?? 'unknown'), parameters };
}

function group(g: Json): ConditionGroup | undefined {
  if (!g) return undefined;
  const conditions = (g.conditions ?? []).map(rule);
  const conditionGroups = (g.conditionGroups ?? []).map(group).filter(Boolean) as ConditionGroup[];
  if (!conditions.length && !conditionGroups.length) return undefined;
  return { operation: g.operation === 'ANY' ? 'ANY' : 'ALL', conditions, conditionGroups };
}

/** POST /rest/api/3/workflows response -> one WorkflowModel per workflow. */
export function mapWorkflows(res: Json): WorkflowModel[] {
  const refToStatus = new Map<string, StatusInfo>();
  for (const s of res?.statuses ?? []) {
    refToStatus.set(s.statusReference ?? s.id, { id: String(s.id), name: s.name, category: category(s.statusCategory) });
  }
  const idOf = (ref: string | undefined) => (ref ? refToStatus.get(ref)?.id ?? ref : '');

  return (res?.workflows ?? []).map((wf: Json): WorkflowModel => {
    const statuses: StatusInfo[] = (wf.statuses ?? [])
      .map((s: Json) => refToStatus.get(s.statusReference))
      .filter(Boolean);
    const transitions: WorkflowTransition[] = (wf.transitions ?? []).map((t: Json) => {
      const type = t.type === 'INITIAL' || t.type === 'GLOBAL' ? t.type : 'DIRECTED';
      const fromStatusIds = (t.links ?? [])
        .map((l: Json) => l.fromStatusReference)
        .filter(Boolean)
        .map(idOf);
      const screenId = t.transitionScreen?.parameters?.screenId;
      const out: WorkflowTransition = {
        id: String(t.id),
        name: t.name,
        type,
        toStatusId: idOf(t.toStatusReference),
        fromStatusIds,
        conditions: group(t.conditions),
        validators: (t.validators ?? []).map(rule),
      };
      if (screenId) (out as WorkflowTransition & { screenId?: string }).screenId = String(screenId);
      return out;
    });
    return {
      id: wf.id,
      name: wf.name,
      scope: wf.scope?.type === 'GLOBAL' ? 'GLOBAL' : 'PROJECT',
      statuses,
      transitions,
    };
  });
}

export function screenIdOf(t: WorkflowTransition): string | undefined {
  return (t as WorkflowTransition & { screenId?: string }).screenId;
}

function linked(x: Json): LinkedItem | undefined {
  if (!x?.key) return undefined;
  return { key: x.key, statusId: String(x.fields?.status?.id ?? ''), statusName: x.fields?.status?.name ?? '' };
}

/** GET /rest/api/3/issue/{key}?expand=changelog -> IssueSnapshot (children merged in by the caller). */
export function mapIssue(issue: Json, extraChildren: Json[] = []): IssueSnapshot {
  const f = issue.fields ?? {};
  const children = new Map<string, LinkedItem>();
  for (const c of [...(f.subtasks ?? []), ...extraChildren]) {
    const l = linked(c);
    if (l) children.set(l.key, l);
  }
  const history: StatusChange[] = [];
  for (const h of issue.changelog?.histories ?? []) {
    for (const item of h.items ?? []) {
      if (item.fieldId === 'status' || item.field === 'status') {
        history.push({ fromStatusId: String(item.from ?? ''), toStatusId: String(item.to ?? ''), authorAccountId: h.author?.accountId, at: h.created });
      }
    }
  }
  history.sort((a, b) => a.at.localeCompare(b.at));
  return {
    key: issue.key,
    id: String(issue.id),
    projectId: String(f.project?.id ?? ''),
    projectKey: f.project?.key ?? '',
    issueTypeId: String(f.issuetype?.id ?? ''),
    statusId: String(f.status?.id ?? ''),
    reporterAccountId: f.reporter?.accountId,
    reporterName: f.reporter?.displayName,
    assigneeAccountId: f.assignee?.accountId,
    assigneeName: f.assignee?.displayName,
    fields: f,
    children: [...children.values()],
    parent: linked(f.parent),
    statusHistory: history,
  };
}

/** GET /rest/api/3/issue/{key}/transitions?includeUnavailableTransitions=true&expand=transitions.fields */
export function mapOracle(res: Json): OracleTransition[] {
  return (res?.transitions ?? []).map((t: Json) => {
    const fields: OracleTransition['fields'] = {};
    for (const [id, fld] of Object.entries<Json>(t.fields ?? {})) {
      fields[id] = { required: !!fld.required, name: fld.name ?? id, hasDefaultValue: !!fld.hasDefaultValue };
    }
    return {
      id: String(t.id),
      name: t.name,
      // Older responses omit isAvailable for available transitions.
      isAvailable: t.isAvailable !== false,
      toStatusId: t.to?.id ? String(t.to.id) : undefined,
      fields,
    };
  });
}

/** GET /rest/api/3/field -> field directory. */
export function mapFields(res: Json[]): Record<string, FieldInfo> {
  const out: Record<string, FieldInfo> = {};
  for (const f of res ?? []) out[f.id] = { id: f.id, name: f.name, type: f.schema?.type, items: f.schema?.items, ...(f.schema?.custom ? { custom: f.schema.custom } : {}) };
  return out;
}

/** GET /rest/api/3/project/{key}/role/{id} -> direct user ids and group ids. */
export function mapRoleActors(res: Json): { userIds: string[]; groupIds: string[]; groupNames: string[]; users: { accountId: string; displayName: string }[] } {
  const users: { accountId: string; displayName: string }[] = [];
  const groupIds: string[] = [];
  const groupNames: string[] = [];
  for (const a of res?.actors ?? []) {
    if (a.actorUser?.accountId) users.push({ accountId: a.actorUser.accountId, displayName: a.displayName ?? '' });
    if (a.actorGroup) {
      if (a.actorGroup.groupId) groupIds.push(a.actorGroup.groupId);
      if (a.actorGroup.name) groupNames.push(a.actorGroup.name);
    }
  }
  return { userIds: users.map((u) => u.accountId), groupIds, groupNames, users };
}

/** Role ids, group ids and permission keys a set of transitions refers to. */
export function referencedAudiences(transitions: WorkflowTransition[]): { roleIds: Set<string>; groupIds: Set<string>; permissionKeys: Set<string> } {
  const roleIds = new Set<string>();
  const groupIds = new Set<string>();
  const permissionKeys = new Set<string>(['TRANSITION_ISSUES', 'ADMINISTER_PROJECTS', 'BROWSE_PROJECTS']);
  const split = (v?: string) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);
  const visit = (r: RuleConfig) => {
    const p = r.parameters ?? {};
    split(p.roleIds).forEach((x) => roleIds.add(x));
    split(p.groupIds).forEach((x) => groupIds.add(x));
    split(p.groupsExemptFromValidation).forEach((x) => groupIds.add(x));
    split(p.permissionKeys).forEach((x) => permissionKeys.add(x));
    if (p.permissionKey) permissionKeys.add(p.permissionKey);
  };
  const walk = (g?: ConditionGroup) => {
    if (!g) return;
    (g.conditions ?? []).forEach(visit);
    (g.conditionGroups ?? []).forEach(walk);
  };
  for (const t of transitions) {
    walk(t.conditions);
    (t.validators ?? []).forEach(visit);
  }
  return { roleIds, groupIds, permissionKeys };
}

/** Jira's error body -> one plain sentence. */
export function jiraError(body: Json, status: number): string {
  const msgs: string[] = [...(body?.errorMessages ?? []), ...Object.values<string>(body?.errors ?? {})];
  if (msgs.length) return msgs.join(' ');
  if (status === 401 || status === 403) return 'Unlatch doesn\'t have access to this. Ask your Jira admin to check the app\'s permissions.';
  if (status === 404) return 'Jira couldn\'t find that item, or you can\'t see it.';
  return `Jira returned an error (status ${status}).`;
}

/** Fields that REST v3 stores as rich text (Atlassian Document Format), not plain strings. */
export function isRichText(fieldId: string, field?: { custom?: string }): boolean {
  return fieldId === 'description' || fieldId === 'environment' || !!field?.custom?.endsWith(':textarea');
}

/** Plain text as an ADF document: one paragraph per line. */
export function textToAdf(text: string): Json {
  const lines = text.split(/\r?\n/);
  return {
    type: 'doc', version: 1,
    content: lines.map((line) => (line ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph', content: [] })),
  };
}
