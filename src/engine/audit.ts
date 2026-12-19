// Finds moves no person can make, from the rules alone (no viewer).

import type { AuditResult, ConditionGroup, Directory, Door, RuleConfig, WorkflowModel, WorkflowTransition } from './types';
import { RuleRegistry } from './rules';
import { isEmptyValue, splitList } from './fields';

export interface AuditInput {
  projectKey: string;
  workflows: WorkflowModel[];
  directory: Directory;
  /** Item keys in each status (for "items stuck behind this move"). */
  issuesInStatus?: Record<string, string[]>;
  /** Field values of those open items, by key. When given, a required field missing from a
   *  move's screen is flagged only if an open item behind the move has that field empty. */
  issueFields?: Record<string, Record<string, unknown>>;
  /** True when there were more open items than Unlatch read. */
  itemsCapped?: boolean;
  now?: () => Date;
}

/** Rules that sit in an ALL path from the top of the condition tree. */
function mandatoryRules(group: ConditionGroup | undefined): RuleConfig[] {
  if (!group) return [];
  if (group.operation === 'ANY') {
    const n = (group.conditions?.length ?? 0) + (group.conditionGroups?.length ?? 0);
    if (n !== 1) return [];
  }
  return [...(group.conditions ?? []), ...(group.conditionGroups ?? []).flatMap(mandatoryRules)];
}

function allRules(group: ConditionGroup | undefined): RuleConfig[] {
  if (!group) return [];
  return [...(group.conditions ?? []), ...(group.conditionGroups ?? []).flatMap(allRules)];
}

/**
 * Known people who could pass a restrict-issue-transition rule.
 * Returns null when any criterion has an audience we can't count (permissions, fields,
 * assignee, reporter, roles or groups without member data).
 */
export function knownAudience(rule: RuleConfig, directory: Directory): Set<string> | null {
  const p = rule.parameters ?? {};
  if (splitList(p.permissionKeys).length || splitList(p.groupCustomFields).length || splitList(p.allowUserCustomFields).length) return null;
  const accountIds = splitList(p.accountIds);
  if (accountIds.some((a) => a.startsWith('allow-'))) return null;
  const people = new Set(accountIds);
  for (const id of splitList(p.roleIds)) {
    const m = directory.roles[id]?.members;
    if (!m) return null;
    m.forEach((x) => people.add(x.accountId));
  }
  for (const id of splitList(p.groupIds)) {
    const m = directory.groups[id]?.members;
    if (!m) return null;
    m.forEach((x) => people.add(x.accountId));
  }
  const hasCriteria = accountIds.length || splitList(p.roleIds).length || splitList(p.groupIds).length;
  return hasCriteria ? people : null;
}

function audienceWords(rule: RuleConfig, directory: Directory): string {
  const p = rule.parameters ?? {};
  const names = [
    ...splitList(p.roleIds).map((id) => `the ${directory.roles[id]?.name ?? `role ${id}`} role`),
    ...splitList(p.groupIds).map((id) => `the ${directory.groups[id]?.name ?? 'unnamed'} group`),
  ];
  if (splitList(p.accountIds).length) names.push('the named people');
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function auditProject(input: AuditInput): AuditResult {
  const registry = RuleRegistry.default();
  const doors: Door[] = [];
  let transitionsChecked = 0;
  let unknownRules = 0;
  const statusName = (id: string) => input.directory.statuses[id]?.name ?? `status ${id}`;

  for (const wf of input.workflows) {
    const allStatusIds = wf.statuses.map((s) => s.id);
    for (const t of wf.transitions) {
      if (t.type === 'INITIAL') continue;
      transitionsChecked++;
      const from = t.type === 'GLOBAL' ? allStatusIds.filter((s) => s !== t.toStatusId) : t.fromStatusIds;
      const stuck = [...new Set(from.flatMap((s) => input.issuesInStatus?.[s] ?? []))];
      const door = (problem: Door['problem'], sentence: string): Door => ({
        workflowName: wf.name, transitionId: t.id, name: t.name,
        from: from.map(statusName), to: statusName(t.toStatusId), problem, sentence, stuckIssueKeys: stuck,
      });

      for (const r of [...allRules(t.conditions), ...(t.validators ?? [])]) if (!registry.has(r.ruleKey)) unknownRules++;

      const must = mandatoryRules(t.conditions);
      const restricts = must.filter((r) => r.ruleKey === 'system:restrict-issue-transition');
      let emptyFlagged = false;
      for (const r of restricts) {
        const people = knownAudience(r, input.directory);
        if (people && people.size === 0) {
          doors.push(door('empty-audience', `Only ${audienceWords(r, input.directory)} can make "${t.name}", and nobody holds ${restricts.length > 1 || (r.parameters?.roleIds && r.parameters?.groupIds) ? 'them' : 'it'} in this project.`));
          emptyFlagged = true;
          break;
        }
      }

      const sod = must.find((r) => r.ruleKey === 'system:separation-of-duties');
      if (sod && !emptyFlagged) {
        for (const r of restricts) {
          const people = knownAudience(r, input.directory);
          if (people && people.size === 1) {
            doors.push(door('separation-solo', `"${t.name}" needs someone other than the person who made the earlier step, but only one person can make it at all. When that person made the earlier step, nobody can finish.`));
            break;
          }
        }
      }

      if (must.some((r) => r.ruleKey === 'system:restrict-from-all-users')) {
        const others = wf.transitions.filter((o) => o !== t && o.type !== 'INITIAL' && from.some((f) => o.type === 'GLOBAL' ? o.toStatusId !== f : o.fromStatusIds.includes(f)));
        const peopleCanLeave = others.some((o) => !mandatoryRules(o.conditions).some((r) => r.ruleKey === 'system:restrict-from-all-users'));
        if (!peopleCanLeave) {
          doors.push(door('automation-only', `Items leave ${from.map(statusName).join(' or ')} only through "${t.name}", and only automation can make it. Check that the automation rule is switched on.`));
        }
      }

      for (const v of t.validators ?? []) {
        if (v.ruleKey !== 'system:validate-field-value' || v.parameters?.ruleType !== 'fieldRequired') continue;
        if (!t.screenFieldIds) continue;
        const missing = splitList(v.parameters?.fieldsRequired).filter((f) => !t.screenFieldIds!.includes(f));
        if (!missing.length) continue;
        // Only a problem for items that will hit it: open items behind the move with the field empty.
        const fieldsKnown = !!input.issueFields;
        const hit = fieldsKnown ? stuck.filter((k) => missing.some((f) => isEmptyValue(input.issueFields![k]?.[f]))) : stuck;
        if (fieldsKnown && !hit.length) continue;
        const names = missing.map((f) => input.directory.fields[f]?.name ?? f).join(', ');
        const d = door('field-not-on-screen', `"${t.name}" requires ${names}, but ${t.screenFieldIds.length ? "Jira's screen for this move doesn't show it" : "the move has no screen, so Jira doesn't ask for it"}. In Jira alone, people get an error and have to fill it on the item first. The Unlatch panel asks for it in place.`);
        d.stuckIssueKeys = hit;
        doors.push(d);
      }
    }
  }

  return {
    projectKey: input.projectKey,
    workflows: input.workflows.length,
    transitionsChecked,
    doors,
    unknownRules,
    ...(input.itemsCapped ? { itemsCapped: true } : {}),
    computedAt: (input.now ?? (() => new Date()))().toISOString(),
  };
}

export type { WorkflowTransition };
