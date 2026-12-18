// Honest labels. "Verified by Jira" appears only when Jira itself confirmed the verdict
// for the person looking (verdict.oracle === 'used' and the move's confidence === 'verified').

import type { IssueVerdict, MoveVerdict } from '@engine/types';

export type LabelKind = 'verified' | 'verified-except' | 'computed' | 'disagrees';

export interface ConfidenceLabel {
  kind: LabelKind;
  text: string;
}

export function stripLabel(v: IssueVerdict): ConfidenceLabel {
  if (v.oracle !== 'used' || v.viewer.seeAs) return { kind: 'computed', text: 'Computed from your rules' };
  if (v.moves.length === 0) return { kind: 'verified', text: 'Verified by Jira' };
  const allVerified = v.moves.every((m) => m.confidence === 'verified');
  if (allVerified) return { kind: 'verified', text: 'Verified by Jira' };
  const anyVerified = v.moves.some((m) => m.confidence === 'verified');
  return anyVerified
    ? { kind: 'verified-except', text: 'Verified by Jira, except where marked' }
    : { kind: 'computed', text: 'Computed from your rules' };
}

export function moveLabel(v: IssueVerdict, m: MoveVerdict): ConfidenceLabel {
  if (m.confidence === 'disagrees' && v.oracle === 'used') return { kind: 'disagrees', text: 'Jira disagrees' };
  if (m.confidence === 'verified' && v.oracle === 'used' && !v.viewer.seeAs) return { kind: 'verified', text: 'Verified by Jira' };
  return { kind: 'computed', text: 'Computed from your rules' };
}

/** The short line after the label in an expanded row ("Jira shows you this move"). */
export function jiraSays(v: IssueVerdict, m: MoveVerdict): string | null {
  if (v.oracle !== 'used' || v.viewer.seeAs || m.confidence !== 'verified') return null;
  return m.state === 'hidden' ? `Jira also hides ${m.name} from you` : 'Jira shows you this move';
}
