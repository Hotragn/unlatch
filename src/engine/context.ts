import type { Directory, IssueSnapshot, Settings, Viewer, Audience, Member, WorkflowTransition } from './types';

/** Everything one rule evaluation can look at. Built once per (issue, viewer). */
export class EvalContext {
  constructor(
    readonly issue: IssueSnapshot,
    readonly viewer: Viewer,
    readonly directory: Directory,
    readonly settings: Settings,
  ) {}

  statusName(id: string | undefined): string {
    if (!id) return 'an unknown status';
    return this.directory.statuses[id]?.name ?? `status ${id}`;
  }

  fieldName(id: string): string {
    const known = this.directory.fields[id]?.name;
    if (known) return known;
    const builtIn: Record<string, string> = {
      assignee: 'Assignee', reporter: 'Reporter', duedate: 'Due date', description: 'Description',
      summary: 'Summary', priority: 'Priority', labels: 'Labels', components: 'Components',
      fixVersions: 'Fix versions', versions: 'Affects versions', resolution: 'Resolution',
      environment: 'Environment', created: 'Created', updated: 'Updated', timeoriginalestimate: 'Original estimate',
    };
    return builtIn[id] ?? id;
  }

  fieldType(id: string): string | undefined {
    return this.directory.fields[id]?.type;
  }

  fieldValue(id: string): unknown {
    return this.issue.fields[id];
  }

  permissionName(key: string): string {
    const known = this.directory.permissionNames?.[key];
    if (known) return known;
    return key
      .toLowerCase()
      .split('_')
      .map((w, i) => (i === 0 ? w[0].toUpperCase() + w.slice(1) : w))
      .join(' ');
  }

  hasPermission(key: string): boolean {
    return this.viewer.permissions[key] === true;
  }

  /** False when Jira didn't answer for this permission key (an app's key, or one removed). */
  permissionKnown(key: string): boolean {
    return typeof this.viewer.permissions[key] === 'boolean';
  }

  /** Members are only exposed when the admin has opted in. */
  private exposeMembers(members?: Member[]): Member[] | undefined {
    return this.settings.showNames ? members : undefined;
  }

  roleAudience(id: string): Audience {
    const role = this.directory.roles[id];
    return {
      kind: 'role',
      id,
      name: role?.name ?? `role ${id}`,
      members: this.exposeMembers(role?.members),
      memberCount: role?.members?.length,
    };
  }

  groupAudience(id: string): Audience {
    const group = this.directory.groups[id];
    return {
      kind: 'group',
      id,
      name: group?.name ?? 'a group',
      members: this.exposeMembers(group?.members),
      memberCount: group?.members?.length,
    };
  }

  /** Transitions the viewer previously made, from history. */
  viewerMadeTransition(fromStatusId: string | undefined, toStatusId: string | undefined): boolean {
    return this.issue.statusHistory.some(
      (h) =>
        h.authorAccountId === this.viewer.accountId &&
        (!fromStatusId || h.fromStatusId === fromStatusId) &&
        (!toStatusId || h.toStatusId === toStatusId),
    );
  }

  currentTransitionTarget?: WorkflowTransition;
}
