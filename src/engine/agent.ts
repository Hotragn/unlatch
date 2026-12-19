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

// ---------- make-move (Rovo UPDATE action) ----------

export type MovePlan =
  | { kind: 'go'; move: MoveVerdict; fields: Record<string, string | number> }
  | { kind: 'blocked'; move: MoveVerdict; answer: AgentAnswer; missing: { fieldId: string; name: string }[]; problems: string[] }
  | { kind: 'no-such-move'; moves: string[] };

/**
 * Pre-flight for "make this move": decides from the verdict whether to ask Jira at all.
 * A move the rules hide is never attempted; the person gets the reasons instead. A move that
 * only needs fields goes ahead when the agent supplies every one of them, in a shape Unlatch
 * can send (dates as YYYY-MM-DD, numbers, plain text). "Can't check" moves go to Jira, which
 * has the final say.
 */
export function planMove(v: IssueVerdict, move: string, provided: Record<string, unknown>, fieldTypes: Record<string, string | undefined> = {}): MovePlan {
  const want = move.trim().toLowerCase();
  const partial = v.moves.filter((x) => x.name.toLowerCase().includes(want) || x.toStatus.name.toLowerCase().includes(want));
  const m = v.moves.find((x) => x.name.toLowerCase() === want)
    ?? v.moves.find((x) => x.toStatus.name.toLowerCase() === want)
    // "review" for "Start review": only when exactly one move matches, never a guess between two.
    ?? (want.length >= 4 && partial.length === 1 ? partial[0] : undefined);
  if (!m) return { kind: 'no-such-move', moves: v.moves.map((x) => `${x.name} (to ${x.toStatus.name})`) };
  if (m.state === 'available' || m.state === 'unknown') return { kind: 'go', move: m, fields: {} };

  const answer = toAgentAnswer(v, m.name);
  const failing = m.reasons.filter((r) => r.passed === false);
  const onlyFields = m.state === 'checked-on-submit' && failing.every((r) => r.fix?.type === 'fill-field' || r.fix?.type === 'change-field');
  const needs = answer.moves[0]?.needs ?? [];
  if (!onlyFields) return { kind: 'blocked', move: m, answer, missing: [], problems: [] };

  const fields: Record<string, string | number> = {};
  const missing: { fieldId: string; name: string }[] = [];
  const problems: string[] = [];
  for (const n of needs) {
    const raw = provided[n.fieldId];
    if (raw === undefined || raw === null || String(raw).trim() === '') { missing.push(n); continue; }
    const type = fieldTypes[n.fieldId];
    if (type === 'date') {
      const d = String(raw).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { problems.push(`${n.name} needs a date like 2027-01-15.`); continue; }
      fields[n.fieldId] = d;
    } else if (type === 'number') {
      const num = Number(String(raw).replace(/,/g, ''));
      if (!Number.isFinite(num)) { problems.push(`${n.name} needs a number.`); continue; }
      fields[n.fieldId] = num;
    } else if (type === undefined || type === 'string') {
      fields[n.fieldId] = String(raw).trim();
    } else {
      problems.push(`${n.name} has to be set in the Unlatch panel on the item; the agent can't pick values for it.`);
    }
  }
  if (missing.length || problems.length) return { kind: 'blocked', move: m, answer, missing, problems };
  return { kind: 'go', move: m, fields };
}
