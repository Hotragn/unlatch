// Gathers everything the engine needs for one item and one viewer.
// Talks to Jira through a small Requester so tests can replace the network.

import type {
  Directory, GroupInfo, IssueSnapshot, IssueVerdict, Member, OracleTransition, RoleInfo, Settings, Viewer, WorkflowModel,
} from '../engine/types';
import { splitList } from '../engine/fields';
import { evaluateIssue } from '../engine/evaluate';
import { auditProject } from '../engine/audit';
import type { AuditResult } from '../engine/types';
import { RuleRegistry } from '../engine/rules';
import { isRichText, jiraError, mapFields, textToAdf, mapIssue, mapOracle, mapRoleActors, mapWorkflows, referencedAudiences, screenIdOf } from './mappers';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface JiraResponse { status: number; body: any }
export interface Requester {
  asUser(path: string, init?: { method?: string; body?: unknown }): Promise<JiraResponse>;
  asApp(path: string, init?: { method?: string; body?: unknown }): Promise<JiraResponse>;
}

export class JiraError extends Error {
  constructor(readonly status: number, message: string, readonly code = `JIRA_${status}`) { super(message); }
}

/** Builds a path with every interpolated value URL-encoded. */
export function p(strings: TemplateStringsArray, ...values: (string | number)[]): string {
  return strings.reduce((out, s, i) => out + s + (i < values.length ? encodeURIComponent(String(values[i])) : ''), '');
}

const ok = (r: JiraResponse) => r.status >= 200 && r.status < 300;
function must(r: JiraResponse): any {
  if (!ok(r)) throw new JiraError(r.status, jiraError(r.body, r.status));
  return r.body;
}

export interface VerdictRequest {
  issueKey: string;
  /** The calling user. */
  accountId: string;
  seeAsAccountId?: string;
  settings: Settings;
  /** For the live evaluation: compute from rules only, without merging Jira's answer. */
  skipOracle?: boolean;
}

export class JiraGateway {
  private fieldsCache?: Promise<Directory['fields']>;

  constructor(private readonly jira: Requester) {}

  async issue(key: string, asUser: boolean): Promise<IssueSnapshot> {
    const path = p`/rest/api/3/issue/${key}` + '?fields=*all&expand=changelog';
    const raw = must(asUser ? await this.jira.asUser(path) : await this.jira.asApp(path));
    let extra: any[] = [];
    // Team-managed child items are not sub-tasks; find them with JQL.
    const search = await this.jira.asApp('/rest/api/3/search/jql', {
      method: 'POST',
      body: { jql: `parent = ${raw.key}`, fields: ['status'], maxResults: 100 },
    });
    if (ok(search)) extra = search.body?.issues ?? [];
    return mapIssue(raw, extra);
  }

  async workflowFor(projectId: string, issueTypeId: string): Promise<WorkflowModel> {
    const res = must(await this.jira.asApp('/rest/api/3/workflows', {
      method: 'POST',
      body: { projectAndIssueTypes: [{ projectId, issueTypeId }] },
    }));
    const [wf] = mapWorkflows(res);
    if (!wf) throw new JiraError(404, 'Jira didn\'t return a workflow for this item.', 'NO_WORKFLOW');
    return wf;
  }

  fields(): Promise<Directory['fields']> {
    this.fieldsCache ??= this.jira.asApp('/rest/api/3/field').then((r) => mapFields(must(r)));
    return this.fieldsCache;
  }

  async groupMembers(groupId: string): Promise<Member[] | undefined> {
    const members: Member[] = [];
    for (let startAt = 0; startAt < 500; startAt += 50) {
      const r = await this.jira.asApp(p`/rest/api/3/group/member?groupId=${groupId}` + `&startAt=${startAt}&maxResults=50`);
      if (!ok(r)) return undefined;
      for (const u of r.body?.values ?? []) members.push({ accountId: u.accountId, displayName: u.displayName });
      if (r.body?.isLast !== false) break;
    }
    return members;
  }

  /** Roles with members (direct users plus members of role groups), and group names. */
  async audiences(projectKey: string, roleIds: Set<string>, groupIds: Set<string>): Promise<{ roles: Record<string, RoleInfo>; groups: Record<string, GroupInfo>; roleGroupIds: Record<string, string[]> }> {
    const roles: Record<string, RoleInfo> = {};
    const groups: Record<string, GroupInfo> = {};
    const roleGroupIds: Record<string, string[]> = {};
    const groupMemberCache = new Map<string, Promise<Member[] | undefined>>();
    const membersOf = (id: string) => {
      if (!groupMemberCache.has(id)) groupMemberCache.set(id, this.groupMembers(id));
      return groupMemberCache.get(id)!;
    };

    await Promise.all([...roleIds].map(async (id) => {
      const r = await this.jira.asApp(p`/rest/api/3/project/${projectKey}/role/${id}`);
      if (!ok(r)) { roles[id] = { id, name: `role ${id}` }; return; }
      const actors = mapRoleActors(r.body);
      roleGroupIds[id] = actors.groupIds;
      const byId = new Map(actors.users.map((u) => [u.accountId, u]));
      let complete = true;
      for (const g of actors.groupIds) {
        const m = await membersOf(g);
        if (!m) { complete = false; continue; }
        m.forEach((u) => byId.set(u.accountId, u));
      }
      roles[id] = { id, name: r.body?.name ?? `role ${id}`, members: complete ? [...byId.values()] : undefined };
    }));

    await Promise.all([...groupIds].map(async (id) => {
      const [info, members] = await Promise.all([
        this.jira.asApp(p`/rest/api/3/group/bulk?groupId=${id}`),
        membersOf(id),
      ]);
      groups[id] = { id, name: ok(info) ? info.body?.values?.[0]?.name ?? 'a group' : 'a group', members };
    }));

    return { roles, groups, roleGroupIds };
  }

  async userGroups(accountId: string): Promise<string[]> {
    const r = await this.jira.asApp(p`/rest/api/3/user/groups?accountId=${accountId}`);
    if (!ok(r)) return [];
    return (r.body ?? []).map((g: any) => g.groupId).filter(Boolean);
  }

  async myPermissions(issueKey: string, keys: Set<string>): Promise<Record<string, boolean>> {
    let res = await this.jira.asUser(p`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=${[...keys].join(',')}`);
    // Jira answers 400 for a key it doesn't know (an app's permission, or a removed one).
    // Ask again for the built-in keys only; rules on the others become "can't check".
    if (res.status === 400) {
      const known = [...keys].filter((k) => k in PERMISSION_NAMES);
      res = await this.jira.asUser(p`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=${known.join(',')}`);
    }
    const r = must(res);
    const out: Record<string, boolean> = {};
    for (const [k, v] of Object.entries<any>(r?.permissions ?? {})) out[k] = !!v.havePermission;
    return out;
  }

  /** Someone else's permissions on one item (admins' See as). */
  async permissionsFor(accountId: string, issueId: string, keys: Set<string>): Promise<Record<string, boolean>> {
    const r = must(await this.jira.asApp('/rest/api/3/permissions/check', {
      method: 'POST',
      body: { accountId, projectPermissions: [{ issues: [Number(issueId)], permissions: [...keys] }] },
    }));
    const out: Record<string, boolean> = Object.fromEntries([...keys].map((k) => [k, false]));
    for (const pp of r?.projectPermissions ?? []) {
      if ((pp.issues ?? []).map(String).includes(String(issueId))) out[pp.permission] = true;
    }
    return out;
  }

  async displayName(accountId: string): Promise<string> {
    const r = await this.jira.asApp(p`/rest/api/3/user?accountId=${accountId}`);
    return ok(r) ? r.body?.displayName ?? 'Someone' : 'Someone';
  }

  async oracle(issueKey: string): Promise<OracleTransition[] | null> {
    const r = await this.jira.asUser(p`/rest/api/3/issue/${issueKey}/transitions` + '?includeUnavailableTransitions=true&expand=transitions.fields');
    return ok(r) ? mapOracle(r.body) : null;
  }

  async isProjectAdmin(projectKey: string): Promise<boolean> {
    const r = await this.jira.asUser(p`/rest/api/3/mypermissions?projectKey=${projectKey}&permissions=ADMINISTER_PROJECTS,ADMINISTER`);
    if (!ok(r)) return false;
    return !!(r.body?.permissions?.ADMINISTER_PROJECTS?.havePermission || r.body?.permissions?.ADMINISTER?.havePermission);
  }

  async isJiraAdmin(): Promise<boolean> {
    const r = await this.jira.asUser('/rest/api/3/mypermissions?permissions=ADMINISTER');
    return ok(r) && !!r.body?.permissions?.ADMINISTER?.havePermission;
  }

  async verdict(req: VerdictRequest): Promise<IssueVerdict> {
    const seeAs = req.seeAsAccountId && req.seeAsAccountId !== req.accountId ? req.seeAsAccountId : undefined;
    const issue = await this.issue(req.issueKey, true);
    const [workflow, fields] = await Promise.all([this.workflowFor(issue.projectId, issue.issueTypeId), this.fields()]);
    const outgoing = workflow.transitions.filter((t) => t.type === 'GLOBAL' || t.fromStatusIds.includes(issue.statusId));
    const refs = referencedAudiences(outgoing);
    const who = seeAs ?? req.accountId;

    const [aud, viewerGroups, permissions, oracle, displayName] = await Promise.all([
      this.audiences(issue.projectKey, refs.roleIds, refs.groupIds),
      this.userGroups(who),
      seeAs ? this.permissionsFor(seeAs, issue.id, refs.permissionKeys) : this.myPermissions(issue.key, refs.permissionKeys),
      seeAs || req.skipOracle ? Promise.resolve(undefined) : this.oracle(issue.key),
      this.displayName(who),
    ]);

    const roleIds = Object.values(aud.roles)
      .filter((r) => r.members?.some((m) => m.accountId === who) || (aud.roleGroupIds[r.id] ?? []).some((g) => viewerGroups.includes(g)))
      .map((r) => r.id);

    const viewer: Viewer = { accountId: who, displayName, roleIds, groupIds: viewerGroups, permissions, seeAs: !!seeAs };
    const directory: Directory = {
      statuses: Object.fromEntries(workflow.statuses.map((s) => [s.id, s])),
      fields,
      roles: aud.roles,
      groups: aud.groups,
      permissionNames: PERMISSION_NAMES,
    };
    if (!directory.statuses[issue.statusId] && issue.fields.status) {
      const st = issue.fields.status as any;
      directory.statuses[issue.statusId] = { id: issue.statusId, name: st.name, category: st.statusCategory?.key === 'done' ? 'done' : st.statusCategory?.key === 'new' ? 'new' : 'indeterminate' };
    }
    return evaluateIssue({ workflow, issue, viewer, directory, settings: req.settings, oracle });
  }

  async audit(projectKey: string): Promise<{ audit: AuditResult; unknownRuleKeys: string[]; unknownRules: { ruleKey: string; kind: 'condition' | 'validator'; transitionName: string; from: string[]; to: string; workflowName: string }[] }> {
    const project = must(await this.jira.asApp(p`/rest/api/3/project/${projectKey}`));
    const pairs = (project.issueTypes ?? []).map((t: any) => ({ projectId: project.id, issueTypeId: t.id }));
    const res = must(await this.jira.asApp('/rest/api/3/workflows', { method: 'POST', body: { projectAndIssueTypes: pairs } }));
    const byId = new Map<string, WorkflowModel>();
    for (const wf of mapWorkflows(res)) byId.set(wf.id ?? wf.name, wf);
    const workflows = [...byId.values()];
    const all = workflows.flatMap((w) => w.transitions);
    const refs = referencedAudiences(all);
    const [aud, fields] = await Promise.all([this.audiences(projectKey, refs.roleIds, refs.groupIds), this.fields()]);

    // Screen fields, only for transitions with a required-field validator.
    const screenCache = new Map<string, Promise<string[] | undefined>>();
    for (const t of all) {
      const needs = (t.validators ?? []).some((v) => v.ruleKey === 'system:validate-field-value' && v.parameters?.ruleType === 'fieldRequired');
      if (!needs) continue;
      const sid = screenIdOf(t);
      if (!sid) { t.screenFieldIds = []; continue; }
      if (!screenCache.has(sid)) screenCache.set(sid, this.screenFields(sid));
      const ids = await screenCache.get(sid)!;
      if (ids) t.screenFieldIds = ids;
    }

    // Open items in each status, to show what a dead door is holding up, with the values of
    // fields that a move requires but its screen doesn't show (to flag only real problems).
    const required = [...new Set(all.flatMap((t) => (t.validators ?? [])
      .filter((v) => v.ruleKey === 'system:validate-field-value' && v.parameters?.ruleType === 'fieldRequired')
      .flatMap((v) => splitList(v.parameters?.fieldsRequired))))];
    const issuesInStatus: Record<string, string[]> = {};
    const issueFields: Record<string, Record<string, unknown>> = {};
    let fieldsRead = true;
    let itemsCapped = false;
    let nextPageToken: string | undefined;
    for (let page = 0; page < 5; page++) {
      const r = await this.jira.asApp('/rest/api/3/search/jql', {
        method: 'POST',
        body: { jql: `project = "${projectKey}" AND statusCategory != Done ORDER BY updated DESC`, fields: ['status', ...required], maxResults: 100, ...(nextPageToken ? { nextPageToken } : {}) },
      });
      if (!ok(r)) { fieldsRead = false; break; }
      for (const i of r.body?.issues ?? []) {
        (issuesInStatus[String(i.fields?.status?.id)] ??= []).push(i.key);
        issueFields[i.key] = i.fields ?? {};
      }
      nextPageToken = r.body?.nextPageToken;
      if (r.body?.isLast !== false || !nextPageToken) break;
      if (page === 4) itemsCapped = true;
    }

    const statuses = Object.fromEntries(workflows.flatMap((w) => w.statuses).map((s) => [s.id, s]));
    const audit = auditProject({
      projectKey, workflows, directory: { statuses, fields, roles: aud.roles, groups: aud.groups, permissionNames: PERMISSION_NAMES },
      issuesInStatus, issueFields: fieldsRead ? issueFields : undefined, itemsCapped,
    });
    const registry = RuleRegistry.default();
    const unknown = new Set<string>();
    const unknownRules: { ruleKey: string; kind: 'condition' | 'validator'; transitionName: string; from: string[]; to: string; workflowName: string }[] = [];
    for (const wf of workflows) {
      const name = (id: string) => statuses[id]?.name ?? id;
      for (const t of wf.transitions) {
        const from = t.type === 'GLOBAL' ? ['Any status'] : t.fromStatusIds.map(name);
        const note = (ruleKey: string, kind: 'condition' | 'validator') => {
          unknown.add(ruleKey);
          unknownRules.push({ ruleKey, kind, transitionName: t.name, from, to: name(t.toStatusId), workflowName: wf.name });
        };
        const walk = (g?: { conditions?: { ruleKey: string }[]; conditionGroups?: unknown[] }) => {
          if (!g) return;
          for (const c of g.conditions ?? []) if (!registry.has(c.ruleKey)) note(c.ruleKey, 'condition');
          for (const sub of (g.conditionGroups ?? []) as any[]) walk(sub);
        };
        walk(t.conditions);
        for (const v of t.validators ?? []) if (!registry.has(v.ruleKey)) note(v.ruleKey, 'validator');
      }
    }
    return { audit, unknownRuleKeys: [...unknown], unknownRules };
  }

  async screenFields(screenId: string): Promise<string[] | undefined> {
    const tabs = await this.jira.asApp(p`/rest/api/3/screens/${screenId}/tabs`);
    if (!ok(tabs)) return undefined;
    const ids: string[] = [];
    for (const tab of tabs.body ?? []) {
      const f = await this.jira.asApp(p`/rest/api/3/screens/${screenId}/tabs/${tab.id}/fields`);
      if (!ok(f)) return undefined;
      for (const x of f.body ?? []) ids.push(x.id);
    }
    return ids;
  }

  // ---------- actions (always as the user) ----------

  async fieldOptions(issueKey: string, fieldId: string): Promise<{ id: string; value: string }[]> {
    const r = must(await this.jira.asUser(p`/rest/api/3/issue/${issueKey}/editmeta`));
    const f = r?.fields?.[fieldId];
    return (f?.allowedValues ?? []).map((v: any) => ({ id: String(v.id), value: v.value ?? v.name ?? String(v.id) }));
  }

  async fillField(issueKey: string, fieldId: string, value: unknown): Promise<void> {
    // REST v3 wants rich-text fields (Description, multi-line text) as a document, not a string.
    let v = value;
    if (typeof value === 'string' && (fieldId === 'description' || fieldId === 'environment' || fieldId.startsWith('customfield_'))) {
      const field = fieldId.startsWith('customfield_') ? (await this.fields())[fieldId] : undefined;
      if (isRichText(fieldId, field)) v = textToAdf(value);
    }
    must(await this.jira.asUser(p`/rest/api/3/issue/${issueKey}`, { method: 'PUT', body: { fields: { [fieldId]: v } } }));
  }

  async transition(issueKey: string, transitionId: string, fields?: Record<string, unknown>): Promise<void> {
    const body: Record<string, unknown> = { transition: { id: transitionId } };
    if (fields && Object.keys(fields).length) body.fields = fields;
    must(await this.jira.asUser(p`/rest/api/3/issue/${issueKey}/transitions`, { method: 'POST', body }));
  }

  /**
   * Ask the people who can make a move. Members are resolved here, on the server, and are
   * never sent to the browser. Falls back to a comment naming the role.
   */
  /**
   * Asks the people who can make a move. Members are resolved here and never sent to the
   * browser. The caller is left out (Jira's notify rejects mailing yourself). If notify
   * fails (outgoing mail off, for example), the fallback comment @mentions the people, so
   * they still hear about it.
   */
  async ask(
    issueKey: string,
    moveName: string,
    audience: { kind: string; id: string; name: string },
    from: { accountId: string; name: string },
    why: 'nobody' | 'check' = 'nobody',
  ): Promise<AskResult> {
    const projectKey = issueKey.split('-')[0];
    let userIds: string[] = [];
    const groupIds: string[] = [];
    let reporter = false;
    let assignee = false;
    let sentTo: AskResult['sentTo'];
    const roleMembers = async (roleId: string) => {
      const r = await this.jira.asApp(p`/rest/api/3/project/${projectKey}/role/${roleId}`);
      if (!ok(r)) return;
      const a = mapRoleActors(r.body);
      userIds.push(...a.userIds);
      groupIds.push(...a.groupIds);
    };
    if (audience.kind === 'role') await roleMembers(audience.id);
    else if (audience.kind === 'group') groupIds.push(audience.id);
    else if (audience.kind === 'user') userIds.push(audience.id);
    else if (audience.kind === 'reporter') reporter = true;
    else if (audience.kind === 'assignee') assignee = true;
    else if (audience.kind === 'project-admins') {
      // The project's admin role (Jira marks it admin: true), else the project lead.
      const roles = await this.jira.asApp('/rest/api/3/role');
      const admin = ok(roles) ? (roles.body ?? []).find((r: any) => r.admin === true) ?? (roles.body ?? []).find((r: any) => r.name === 'Administrators') : undefined;
      if (admin) await roleMembers(String(admin.id));
      userIds = userIds.filter((u) => u !== from.accountId);
      sentTo = 'admins';
      if (!userIds.length && !groupIds.length) {
        const proj = await this.jira.asApp(p`/rest/api/3/project/${projectKey}`);
        const lead = ok(proj) ? proj.body?.lead?.accountId : undefined;
        if (lead) userIds.push(lead);
        sentTo = 'lead';
      }
    }
    userIds = [...new Set(userIds)].filter((u) => u !== from.accountId);
    if (!userIds.length && !groupIds.length && !reporter && !assignee) {
      // Everyone who could be asked is the caller (or the role is empty).
      if (audience.kind === 'role' || audience.kind === 'user' || audience.kind === 'project-admins') return { via: 'only-you', mentioned: 0, sentTo };
    }

    const text = audience.kind === 'project-admins'
      ? why === 'nobody'
        ? `${from.name} can't find anyone who can "${moveName}" ${issueKey}. Unlatch checked the workflow rule: the roles or groups allowed to make this move have no members in this project. The Unlatch project page lists every move like this.`
        : `${from.name} is stuck on "${moveName}" for ${issueKey}, and Unlatch can't settle it from the rules alone (another app's rule, or Jira and the rules disagree). Could you take a look?`
      : `${from.name} needs someone in ${audience.name} to "${moveName}" ${issueKey}. You can make that move; they can't.`;
    const n = await this.jira.asUser(p`/rest/api/3/issue/${issueKey}/notify`, {
      method: 'POST',
      body: { subject: `${issueKey}: "${moveName}" is waiting for you`, textBody: text, to: { users: userIds.map((accountId) => ({ accountId })), groupIds, reporter, assignee } },
    });
    if (ok(n)) return { via: 'notify', mentioned: 0, sentTo };

    const mentions = userIds.slice(0, 10);
    const lead = audience.kind === 'project-admins'
      ? why === 'nobody'
        ? `Nobody in this project can "${moveName}" right now: the roles or groups allowed to make it have no members. Could a project admin look at it?`
        : `Stuck on "${moveName}": Unlatch can't settle it from the rules alone. Could a project admin take a look?`
      : `Waiting on ${audience.name} to "${moveName}".`;
    const content: any[] = [{ type: 'text', text: `${lead} ` }];
    mentions.forEach((id) => {
      content.push({ type: 'mention', attrs: { id } });
      content.push({ type: 'text', text: ' ' });
    });
    content.push({ type: 'text', text: '(Sent from Unlatch.)' });
    must(await this.jira.asUser(p`/rest/api/3/issue/${issueKey}/comment`, {
      method: 'POST',
      body: { body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content }] } },
    }));
    return { via: 'comment', mentioned: mentions.length, sentTo };
  }

  async searchUsers(query: string): Promise<{ accountId: string; displayName: string; avatarUrl?: string }[]> {
    const r = must(await this.jira.asUser(p`/rest/api/3/user/search?query=${query}` + '&maxResults=10'));
    return (r ?? []).filter((u: any) => u.accountType === 'atlassian').map((u: any) => ({ accountId: u.accountId, displayName: u.displayName, avatarUrl: u.avatarUrls?.['24x24'] }));
  }
}

export interface AskResult {
  /** notify: Jira sent its notification. comment: notify failed, so a comment was posted.
   *  only-you: nobody but the caller can be asked. */
  via: 'notify' | 'comment' | 'only-you';
  /** People @mentioned in the fallback comment. */
  mentioned: number;
  /** For "ask a project admin": who it went to. */
  sentTo?: 'admins' | 'lead';
}

export const PERMISSION_NAMES: Record<string, string> = {
  TRANSITION_ISSUES: 'Transition work items',
  ADMINISTER_PROJECTS: 'Administer projects',
  BROWSE_PROJECTS: 'Browse projects',
  EDIT_ISSUES: 'Edit work items',
  ASSIGN_ISSUES: 'Assign work items',
  ASSIGNABLE_USER: 'Assignable user',
  RESOLVE_ISSUES: 'Resolve work items',
  CLOSE_ISSUES: 'Close work items',
  SCHEDULE_ISSUES: 'Schedule work items',
  MODIFY_REPORTER: 'Modify reporter',
  DELETE_ISSUES: 'Delete work items',
  CREATE_ISSUES: 'Create work items',
  LINK_ISSUES: 'Link work items',
  MANAGE_WATCHERS: 'Manage watchers',
  WORK_ON_ISSUES: 'Work on work items',
  SERVICEDESK_AGENT: 'Service project agent',
};
