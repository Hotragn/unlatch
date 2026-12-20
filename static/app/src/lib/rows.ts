// Pure helpers that turn an engine MoveVerdict into what a row shows.
// No React here, so every rule can be unit tested.

import type { Audience, Fix, IssueVerdict, MoveVerdict, Reason } from '@engine/types';

/** The four door shapes in the strip. */
export type DoorKind = 'available' | 'hidden' | 'submit' | 'unknown';

export function doorKind(m: MoveVerdict): DoorKind {
  switch (m.state) {
    case 'available': return 'available';
    case 'checked-on-submit': return 'submit';
    case 'unknown': return 'unknown';
    default: return 'hidden';
  }
}

/** Words read out for a door button: "{move}: {state words}". */
export function stateWords(m: MoveVerdict): string {
  switch (doorKind(m)) {
    case 'available': return 'open to you';
    case 'submit': return 'checked when you submit';
    case 'unknown': return 'Unlatch can’t check this rule';
    default: return m.confidence === 'disagrees' ? 'Jira hides it' : 'blocked';
  }
}

export function failing(m: MoveVerdict): Reason[] {
  return m.reasons.filter((r) => r.passed === false);
}

export function firstFix<T extends Fix['type']>(m: MoveVerdict, type: T): Extract<Fix, { type: T }> | undefined {
  for (const r of failing(m)) if (r.fix?.type === type) return r.fix as Extract<Fix, { type: T }>;
  return undefined;
}

/** Fields the person can fill or change here to clear failing validators. Deduped, in rule order. */
export function fieldFixes(m: MoveVerdict): Extract<Fix, { type: 'fill-field' | 'change-field' }>[] {
  const out: Extract<Fix, { type: 'fill-field' | 'change-field' }>[] = [];
  const seen = new Set<string>();
  for (const r of failing(m)) {
    const f = r.fix;
    if (!f || (f.type !== 'fill-field' && f.type !== 'change-field')) continue;
    if (seen.has(f.fieldId)) continue;
    seen.add(f.fieldId);
    out.push(f);
  }
  return out;
}

function isSubtaskBlock(r: Reason): boolean {
  return r.ruleKey === 'system:parent-or-child-blocking-condition' && r.fix?.type === 'open-items';
}

/** Open sub-tasks behind a sub-task rule, with their status when the engine named it. */
export function blockingItems(m: MoveVerdict): { key: string; status?: string }[] {
  const r = failing(m).find(isSubtaskBlock);
  if (!r || r.fix?.type !== 'open-items') return [];
  const statuses = new Map<string, string>();
  // The engine writes the detail as "PUR-14 (In review), PUR-15 (To do)".
  for (const part of (r.detail ?? '').split(/,\s*/)) {
    const mm = /^([A-Z][A-Z0-9_]*-\d+)\s*\((.+)\)$/.exec(part.trim());
    if (mm) statuses.set(mm[1], mm[2]);
  }
  return r.fix.issueKeys.map((key) => ({ key, status: statuses.get(key) }));
}

/** Audiences a person can send a request to. Field-based audiences can't be notified. */
export function askAudiences(m: MoveVerdict): Audience[] {
  const fix = firstFix(m, 'ask');
  const list = fix?.audiences?.length ? fix.audiences : m.whoCanAct ?? [];
  return list.filter((a) => a.kind === 'role' || a.kind === 'group' || a.kind === 'assignee' || a.kind === 'reporter' || a.kind === 'user' || a.kind === 'project-admins');
}

export function askLabel(a: Audience): string {
  switch (a.kind) {
    case 'assignee': return 'Ask the assignee';
    case 'reporter': return 'Ask the reporter';
    case 'project-admins': return 'Tell a project admin';
    default: return `Ask ${a.name}`;
  }
}

/**
 * Row order, as in the spec: open, fixable by you (fill a field, finish sub-tasks),
 * ask someone, can't check. Stable inside each group (workflow order).
 */
export function rowRank(m: MoveVerdict): number {
  if (m.state === 'available') return 0;
  if (m.state === 'unknown') return 3;
  if (m.confidence === 'disagrees') return 2;
  if (m.state === 'checked-on-submit' && fieldFixes(m).length) return 1;
  if (m.state === 'hidden' && blockingItems(m).length && failing(m).every(isSubtaskBlock)) return 1;
  if (m.state === 'checked-on-submit') return 1;
  return 2;
}

export function sortMoves(moves: MoveVerdict[]): MoveVerdict[] {
  return moves
    .map((m, i) => ({ m, i }))
    .sort((a, b) => rowRank(a.m) - rowRank(b.m) || a.i - b.i)
    .map((x) => x.m);
}

/** A run of text, optionally bold. */
export type Seg = { t: string; b?: boolean };

export interface StateLine {
  lead: string;
  body: Seg[];
}

function plain(t: string): Seg[] {
  return t ? [{ t }] : [];
}

/** Bold the audience names inside a sentence ("Only the Finance approvers role…"). */
export function boldNames(sentence: string, names: string[]): Seg[] {
  const wanted = names.filter((n) => n && sentence.includes(n)).sort((a, b) => b.length - a.length);
  if (!wanted.length) return plain(sentence);
  const out: Seg[] = [];
  let rest = sentence;
  while (rest) {
    let hit: { at: number; name: string } | null = null;
    for (const n of wanted) {
      const at = rest.indexOf(n);
      if (at >= 0 && (!hit || at < hit.at)) hit = { at, name: n };
    }
    if (!hit) { out.push({ t: rest }); break; }
    if (hit.at > 0) out.push({ t: rest.slice(0, hit.at) });
    out.push({ t: hit.name, b: true });
    rest = rest.slice(hit.at + hit.name.length);
  }
  return out;
}

/** True when a failing validator is about an empty required field (engine wording). */
export function isEmptyRequired(r: Reason): boolean {
  return r.passed === false && r.fix?.type === 'fill-field' && /to be filled in|is empty\.?$/.test(r.sentence);
}

function joinBold(names: string[]): Seg[] {
  const segs: Seg[] = [];
  names.forEach((n, i) => {
    if (i > 0) segs.push({ t: i === names.length - 1 ? ' and ' : ', ' });
    segs.push({ t: n, b: true });
  });
  return segs;
}

function unknownBody(m: MoveVerdict): Seg[] {
  const r = m.reasons.find((x) => x.passed === null);
  const key = r?.ruleKey ?? '';
  if (key.startsWith('ari:cloud:ecosystem') || key.includes('/extension/') || key.startsWith('connect:') || key.startsWith('forge:')) {
    return plain('It was added by another app, so we don’t guess.');
  }
  if (/expression/i.test(key)) return plain('It’s a custom Jira expression, so we don’t guess.');
  return plain(r?.sentence ?? 'Jira has the final say.');
}

/**
 * The state line under a move name: a coloured lead plus one plain sentence.
 * Copy follows design/spec.md.
 */
export function stateLine(m: MoveVerdict): StateLine {
  if (m.confidence === 'disagrees') {
    if (m.state === 'available') {
      return { lead: 'Jira shows you this move.', body: plain('The rules as Unlatch read them say it shouldn’t, so trust Jira here.') };
    }
    return { lead: 'Jira hides this move from you.', body: plain('Unlatch read the rules as open to you, so a rule Unlatch can’t see is in the way.') };
  }

  switch (m.state) {
    case 'available':
      return { lead: 'You can make this move.', body: [] };

    case 'checked-on-submit': {
      const fails = failing(m);
      const empty = fails.filter(isEmptyRequired);
      if (empty.length && empty.length === fails.length) {
        const names = [...new Set(empty.map((r) => (r.fix as { fieldName: string }).fieldName))];
        return {
          lead: 'Checked when you submit.',
          body: [{ t: 'Needs ' }, ...joinBold(names), { t: names.length > 1 ? ', which are empty.' : ', which is empty.' }],
        };
      }
      const names = fieldFixes(m).map((f) => f.fieldName);
      if (names.length > 1) {
        return { lead: 'Checked when you submit.', body: [{ t: 'Needs ' }, ...joinBold(names), { t: ' set the way this move expects.' }] };
      }
      return { lead: 'Checked when you submit.', body: boldNames(fails[0]?.sentence ?? '', names) };
    }

    case 'unknown':
      return { lead: 'Unlatch can’t check this rule.', body: unknownBody(m) };

    default: {
      const fails = failing(m);
      const items = blockingItems(m);
      // Validators don't hide a move, so the sub-task rule alone decides the lead here.
      const condFails = fails.filter((r) => r.kind !== 'validator');
      if (items.length && condFails.length && condFails.every(isSubtaskBlock)) {
        const n = items.length;
        const also = [...new Set(fieldFixes(m).map((f) => f.fieldName))];
        return {
          lead: `Blocked by ${n} open sub-task${n === 1 ? '' : 's'}.`,
          body: also.length ? [{ t: 'Then it needs ' }, ...joinBold(also), { t: '.' }] : [],
        };
      }
      const first = fails[0];
      if (!first) {
        // Hidden with no failing rule we can name. Usually Jira confirmed it and a rule we
        // can't read (another app's, or a Jira expression) is the likely reason.
        if (m.reasons.some((r) => r.passed === null)) {
          const other = unknownBody(m)[0]?.t.startsWith('It was added by another app');
          return {
            lead: 'Not available to you.',
            body: plain(other
              ? 'Jira hides it, and a rule another app added is the likely reason.'
              : 'Jira hides it, and a rule Unlatch can’t read is the likely reason.'),
          };
        }
        return { lead: 'Not available to you.', body: plain(m.note ?? '') };
      }
      const names = askAudiences(m).filter((a) => a.kind === 'role' || a.kind === 'group').map((a) => a.name);
      return { lead: 'Not available to you.', body: boldNames(first.sentence, names) };
    }
  }
}

/** Helper line under the sub-task list. */
export function subtaskHelper(n: number, alsoFields: string[] = []): string {
  const which = n === 1 ? 'it' : n === 2 ? 'both' : 'them';
  if (alsoFields.length) return `Finish ${which}, then fill in ${alsoFields.join(' and ')} when you make the move.`;
  return `Finish ${which} and this move opens.`;
}

/** Caption under the strip: "You can make 1 of 5 moves. 1 more opens once its fields are filled in." */
export function captionText(v: IssueVerdict, who?: string): string {
  const total = v.moves.length;
  const open = v.moves.filter((m) => m.state === 'available').length;
  // Moves whose only problem is a field the person can fill in or change right here.
  const fixable = v.moves.filter((m) => m.state === 'checked-on-submit' && fieldFixes(m).length > 0).length;
  const subject = who ?? 'You';
  if (total === 1) {
    if (open) return `${subject} can make this move.`;
    return fixable ? `${subject} can make this move once its fields are filled in.` : `${subject} can’t make this move right now.`;
  }
  if (open === total) return total === 2 ? `${subject} can make both moves.` : `${subject} can make every move.`;
  const base = `${subject} can make ${open} of ${total} moves.`;
  if (!fixable) return base;
  return `${base} ${fixable} more ${fixable === 1 ? 'opens once its fields are' : 'open once their fields are'} filled in.`;
}

/**
 * See as: the panel's sentences are written to "you". When an admin sees someone else's
 * moves, the same sentences are rewritten to name that person ("Dana can make this move
 * because Dana is in the Finance approvers role."). Without a name, text is unchanged.
 */
export function speakAs(text: string, name?: string): string {
  if (!text) return text;
  // Engine sentences use straight apostrophes; the UI's own copy uses curly ones.
  text = text.replace(/(\w)'(\w)/g, '$1’$2');
  if (!name) return text;
  const rules: [RegExp, string][] = [
    [/\b[Yy]ou(?:'|’)re\b/g, `${name} is`],
    [/\b[Yy]ou are\b/g, `${name} is`],
    [/\b[Yy]ou have\b/g, `${name} has`],
    [/\b[Yy]ou don(?:'|’)t\b/g, `${name} doesn’t`],
    [/\b[Yy]ou submit\b/g, `${name} submits`],
    [/\b[Yy]our rules\b/g, 'the rules'],
    [/\b[Yy]our admin\b/g, 'the admin'],
    [/\b[Yy]our\b/g, `${name}’s`],
    [/\b[Yy]ou\b/g, name],
  ];
  // Keep a capital where the sentence started with "You" ("Your admin" becomes "The admin").
  const cap = (m: string, to: string) => (/^[A-Z]/.test(m) ? to.charAt(0).toUpperCase() + to.slice(1) : to);
  return rules.reduce((t, [re, to]) => t.replace(re, (m) => cap(m, to)), text);
}

/** "Save and get quotes": the move name in sentence case after "Save and". */
export function saveAndLabel(moveName: string): string {
  const lower = moveName.length > 1 && moveName[1] === moveName[1].toUpperCase() && /[A-Z]/.test(moveName[1])
    ? moveName // keep acronyms like "QA review"
    : moveName.charAt(0).toLowerCase() + moveName.slice(1);
  return `Save and ${lower}`;
}

/** "Priya Raman" -> "Priya", for See as captions. */
export function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] ?? displayName;
}

/** A rule's line under "Rules on this move". When the rule says what the row's headline already
 *  says, its detail becomes the line, so the same sentence never appears twice. */
export function ruleLine(r: Reason, line: StateLine): { main: string; detail?: string } {
  const headline = [line.lead, ...line.body.map((x) => x.t)].join(' ').replace(/\s+/g, ' ').trim();
  return r.detail && headline.includes(r.sentence.trim()) ? { main: r.detail } : { main: r.sentence, detail: r.detail };
}

/** " to Approved", or nothing when the move is named after its target (Done to Done). */
export function targetSuffix(m: MoveVerdict): string {
  return m.toStatus.name.toLowerCase() === m.name.toLowerCase() ? '' : ` to ${m.toStatus.name}`;
}

