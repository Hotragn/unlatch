// Shapes of the resolver calls in team CONTRACT.md. Both the Forge bridge and the
// local preview implement UnlatchApi, so every screen is written once.

import type { Audience, AuditResult, IssueVerdict } from '@engine/types';

export type ApiError = { code: string; message: string };
export type Result<T> = ({ ok: true } & T) | { ok: false; error: ApiError };

export type FieldValue = string | number | { id: string } | { id: string }[] | string[] | null;

export interface FieldOption { id: string; value: string }
export interface UserHit { accountId: string; displayName: string; avatarUrl?: string }

export interface PracticeInfo {
  exists: boolean;
  projectKey?: string;
  projectName?: string;
  issueCount?: number;
  url?: string;
  step?: string;
  /** False while a build is half done; nextStep says where to resume. */
  ready?: boolean;
  nextStep?: PracticeStep;
  /** Optional, shown when the resolver sends it. */
  createdAt?: string;
}

/** The practice project is built in three short resolver calls (Forge's ~25 s limit). */
export type PracticeStep = 'setup' | 'project' | 'items';

/** A rule the engine could not evaluate, with the move it sits on (optional richer shape). */
export interface UnknownRule {
  ruleKey: string;
  kind?: 'condition' | 'validator';
  transitionName?: string;
  from?: string[];
  to?: string;
}

export interface UnlatchApi {
  getIssueVerdict(p: { issueKey: string; seeAsAccountId?: string }): Promise<Result<{ verdict: IssueVerdict; isAdmin: boolean }>>;
  getFieldOptions(p: { issueKey: string; fieldId: string }): Promise<Result<{ options: FieldOption[] }>>;
  fillField(p: { issueKey: string; fieldId: string; value: FieldValue }): Promise<Result<object>>;
  doTransition(p: { issueKey: string; transitionId: string; fields?: Record<string, FieldValue> }): Promise<Result<object>>;
  askAudience(p: { issueKey: string; transitionId: string; moveName?: string; why?: 'nobody' | 'check'; audience: Audience }): Promise<Result<{ via: 'notify' | 'comment' }>>;
  getAudit(p: { projectKey: string }): Promise<Result<{ audit: AuditResult; unknownRuleKeys: string[]; unknownRules?: UnknownRule[] }>>;
  searchUsers(p: { query: string; projectKey: string }): Promise<Result<{ users: UserHit[] }>>;
  getSettings(): Promise<Result<{ settings: { showNames: boolean }; isAdmin: boolean }>>;
  saveSettings(p: { showNames: boolean }): Promise<Result<object>>;
  practiceStatus(): Promise<Result<PracticeInfo>>;
  createPractice(onStep?: (step: PracticeStep) => void): Promise<Result<PracticeInfo>>;
  removePractice(): Promise<Result<PracticeInfo>>;
}

/** Host actions that differ between Forge and the preview. */
export interface Host {
  /** Open a Jira path (e.g. /browse/PUR-14) in a new tab. */
  openPath(path: string): Promise<void>;
  /** Open a work item in a new tab. */
  openIssue(issueKey: string): Promise<void>;
  /** Open one of this app's own pages. */
  openModule(moduleKey: string, projectKey?: string): Promise<void>;
  rovoEnabled(): Promise<boolean>;
  openRovo(prompt: string): Promise<void>;
  /** Subscribe to "this work item changed" so the panel can refresh. Returns an unsubscribe. */
  onIssueChanged(cb: () => void): Promise<() => void>;
}

export type ModuleKind = 'panel' | 'project' | 'admin';

export interface AppContext {
  module: ModuleKind;
  issueKey?: string;
  projectKey?: string;
  /** Shown in page breadcrumbs. */
  projectName?: string;
}

/** Manifest module keys. Must match unlatch/manifest.yml. */
export const MODULE_KEYS = {
  panel: 'unlatch-panel',
  project: 'unlatch-project-page',
  admin: 'unlatch-admin-page',
} as const;

export const AGENT = { key: 'unlatch-agent', name: 'Unlatch' } as const;
