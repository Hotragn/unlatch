// Shared types for the Unlatch engine.
// Input shapes mirror Jira Cloud REST v3 (POST /rest/api/3/workflows, GET /issue/{key}/transitions).
// Output shapes are the contract every surface consumes (panel, audit, Rovo action, evaluation).

export type StatusCategory = 'new' | 'indeterminate' | 'done';

export interface StatusInfo {
  id: string;
  name: string;
  category: StatusCategory;
}

export interface RuleConfig {
  id?: string;
  ruleKey: string;
  parameters?: Record<string, string | undefined>;
}

export interface ConditionGroup {
  operation: 'ALL' | 'ANY';
  conditions?: RuleConfig[];
  conditionGroups?: ConditionGroup[];
}

export interface WorkflowTransition {
  id: string;
  name: string;
  type: 'INITIAL' | 'GLOBAL' | 'DIRECTED';
  toStatusId: string;
  /** Status ids the transition can start from. Empty for GLOBAL transitions. */
  fromStatusIds: string[];
  conditions?: ConditionGroup;
  validators?: RuleConfig[];
  /** Field ids on the transition screen, when known. Undefined = no screen or not fetched. */
  screenFieldIds?: string[];
}

export interface WorkflowModel {
  id?: string;
  name: string;
  scope: 'GLOBAL' | 'PROJECT';
  statuses: StatusInfo[];
  transitions: WorkflowTransition[];
}

export interface StatusChange {
  fromStatusId: string;
  toStatusId: string;
  authorAccountId?: string;
  at: string;
}

export interface LinkedItem {
  key: string;
  statusId: string;
  statusName: string;
}

export interface FieldInfo {
  id: string;
  name: string;
  /** Jira schema type: string, number, date, datetime, user, array, option, group, ... */
  type?: string;
  items?: string;
  /** Jira's custom type key for custom fields, e.g. ...customfieldtypes:textarea. */
  custom?: string;
}

export interface IssueSnapshot {
  key: string;
  id: string;
  projectId: string;
  projectKey: string;
  issueTypeId: string;
  statusId: string;
  reporterAccountId?: string;
  reporterName?: string;
  assigneeAccountId?: string;
  assigneeName?: string;
  /** Raw field values keyed by field id (system ids like "duedate", custom ids like "customfield_10020"). */
  fields: Record<string, unknown>;
  /** Children whose status can block the item (sub-tasks and team-managed child items). */
  children: LinkedItem[];
  parent?: LinkedItem;
  /** Status changes, oldest first. */
  statusHistory: StatusChange[];
}

export interface Member {
  accountId: string;
  displayName: string;
}

export interface RoleInfo {
  id: string;
  name: string;
  /** People who hold the role in this project, directly or through a group. Undefined when unknown. */
  members?: Member[];
}

export interface GroupInfo {
  id: string;
  name: string;
  members?: Member[];
}

/** Everything the engine needs to name things and resolve audiences. */
export interface Directory {
  statuses: Record<string, StatusInfo>;
  fields: Record<string, FieldInfo>;
  roles: Record<string, RoleInfo>;
  groups: Record<string, GroupInfo>;
  /** Display names for permission keys, e.g. ADMINISTER_PROJECTS -> "Administer projects". */
  permissionNames?: Record<string, string>;
}

export interface Viewer {
  accountId: string;
  displayName: string;
  /** Role ids the viewer holds in the item's project. */
  roleIds: string[];
  /** Group ids the viewer belongs to. */
  groupIds: string[];
  /** Project permissions the viewer holds on this item, by permission key. */
  permissions: Record<string, boolean>;
  /** True when an admin is looking through someone else's eyes. */
  seeAs?: boolean;
}

/** One entry from GET /rest/api/3/issue/{key}/transitions?includeUnavailableTransitions=true */
export interface OracleTransition {
  id: string;
  name?: string;
  isAvailable: boolean;
  toStatusId?: string;
  /** Fields on the transition screen, by field id. */
  fields?: Record<string, { required: boolean; name: string; hasDefaultValue?: boolean }>;
}

export interface Settings {
  /** When false (the default) Unlatch names roles and groups, never their members. */
  showNames: boolean;
}

// ---------- Output ----------

export type MoveState = 'available' | 'hidden' | 'checked-on-submit' | 'unknown';
export type Confidence = 'verified' | 'computed' | 'disagrees';

export interface Audience {
  kind: 'role' | 'group' | 'user' | 'field' | 'permission' | 'assignee' | 'reporter' | 'project-admins';
  id: string;
  name: string;
  members?: Member[];
  /** Number of people we know hold it, when known. */
  memberCount?: number;
}

export type Fix =
  | { type: 'fill-field'; fieldId: string; fieldName: string; fieldType?: string }
  | { type: 'change-field'; fieldId: string; fieldName: string }
  | { type: 'open-items'; issueKeys: string[] }
  | { type: 'ask'; audiences: Audience[] }
  | { type: 'wait'; text: string };

export interface Reason {
  ruleKey: string;
  kind: 'condition' | 'validator' | 'permission';
  /** true = rule satisfied, false = rule blocks the viewer, null = Unlatch can't check it. */
  passed: boolean | null;
  sentence: string;
  detail?: string;
  fix?: Fix;
}

export interface MoveVerdict {
  transitionId: string;
  name: string;
  toStatus: StatusInfo;
  state: MoveState;
  confidence: Confidence;
  reasons: Reason[];
  whoCanAct?: Audience[];
  /** Fields the transition screen will ask for (from Jira), informational. */
  screenAsks?: string[];
  /** Plain note shown when engine and Jira disagree, or when an unknown rule decided it. */
  note?: string;
}

export interface IssueVerdict {
  issueKey: string;
  status: StatusInfo;
  workflowName: string;
  viewer: { accountId: string; displayName: string; seeAs: boolean };
  moves: MoveVerdict[];
  summary: { available: number; blocked: number; unknown: number };
  oracle: 'used' | 'unavailable' | 'not-applicable';
  computedAt: string;
}

// ---------- Audit (project page) ----------

export type DoorProblem = 'empty-audience' | 'field-not-on-screen' | 'separation-solo' | 'automation-only';

/** A move that no person can make, found from the rules alone. */
export interface Door {
  workflowName: string;
  transitionId: string;
  name: string;
  from: string[];
  to: string;
  problem: DoorProblem;
  sentence: string;
  /** Items sitting in a status this move leaves from. */
  stuckIssueKeys: string[];
}

export interface AuditResult {
  projectKey: string;
  workflows: number;
  transitionsChecked: number;
  doors: Door[];
  unknownRules: number;
  /** More open items than Unlatch read (it reads up to 500), so counts are a lower bound. */
  itemsCapped?: boolean;
  computedAt: string;
}
