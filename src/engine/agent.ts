// Compact answer for the Rovo action `explain-blockers`. Kept small and literal so the
// agent quotes it instead of inventing reasons.

import type { IssueVerdict, MoveVerdict } from './types';

export interface AgentMove {
  transitionId: string;
  name: string;
  to: string;
  state: MoveVerdict['state'];
  confidence: MoveVerdict['confidence'];
  why: string[];
  /** Fields to fill before the move passes, with the ids an agent needs to set them. */
  needs: { fieldId: string; name: string }[];
  openItems: string[];
  ask: string[];
  note?: string;
}

export interface AgentAnswer {
  issueKey: string;
  status: string;
  viewer: string;
  oracle: IssueVerdict['oracle'];
  moves: AgentMove[];
  labels: Record<MoveVerdict['confidence'], string>;
}

const MAX_BYTES = 20_000;

/** UTF-8 size, so names with accents or CJK are counted as the bytes they are. */
function byteLength(s: string): number {
  return new TextEncoder().encode(s).length;
}

export function toAgentAnswer(v: IssueVerdict, targetStatus?: string): AgentAnswer {
  const want = targetStatus?.trim().toLowerCase();
  let moves = v.moves;
  if (want) {
    const hit = moves.filter((m) => m.toStatus.name.toLowerCase() === want || m.name.toLowerCase() === want);
    if (hit.length) moves = hit;
  }
  const answer: AgentAnswer = {
    issueKey: v.issueKey,
    status: v.status.name,
    viewer: v.viewer.seeAs ? `${v.viewer.displayName} (seen by an admin)` : v.viewer.displayName,
    oracle: v.oracle,
    moves: moves.map((m) => {
      const failing = m.reasons.filter((r) => r.passed !== true);
      const why = (failing.length ? failing : m.reasons.slice(0, 1)).map((r) => r.sentence);
      const needs: { fieldId: string; name: string }[] = [];
      const openItems: string[] = [];
      for (const r of failing) {
        const fix = r.fix;
        if ((fix?.type === 'fill-field' || fix?.type === 'change-field') && !needs.some((n) => n.fieldId === fix.fieldId)) {
          needs.push({ fieldId: fix.fieldId, name: fix.fieldName });
        }
        if (r.fix?.type === 'open-items') openItems.push(...r.fix.issueKeys);
      }
      const ask = (m.whoCanAct ?? []).every((a) => (a.kind === 'role' || a.kind === 'group') && a.memberCount === 0) && m.whoCanAct?.length
        ? ['a project admin (nobody in this project holds the role)']
        : (m.whoCanAct ?? []).map((a) => a.name);
      const out: AgentMove = {
        transitionId: m.transitionId,
        name: m.name,
        to: m.toStatus.name,
        state: m.state,
        confidence: m.confidence,
        why,
        needs,
        openItems: [...new Set(openItems)],
        ask,
      };
      if (m.note) out.note = m.note;
      return out;
    }),
    labels: {
      verified: 'Verified by Jira',
      computed: 'Computed from your rules',
      disagrees: 'Jira and the rules disagree',
    },
  };
  // Trim reasons if a huge workflow pushes us over the action size limit.
  while (byteLength(JSON.stringify(answer)) > MAX_BYTES && answer.moves.some((m) => m.why.length > 1)) {
    for (const m of answer.moves) if (m.why.length > 1) m.why.pop();
  }
  if (byteLength(JSON.stringify(answer)) > MAX_BYTES) answer.moves = answer.moves.slice(0, 20);
  return answer;
}
