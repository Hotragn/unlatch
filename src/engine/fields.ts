// Small helpers for reading Jira field values in the shapes the REST API returns.

export function isEmptyValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    // Atlassian Document Format: empty when it has no text content.
    if (obj.type === 'doc') return adfText(obj).trim() === '';
    return Object.keys(obj).length === 0;
  }
  return false;
}

export function adfText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const n = node as { text?: string; content?: unknown[] };
  let out = typeof n.text === 'string' ? n.text : '';
  if (Array.isArray(n.content)) out += n.content.map(adfText).join(n.content.length > 1 ? ' ' : '');
  return out;
}

/** Text form of a field value, used for regex checks and string comparisons. */
export function valueText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(valueText).join(', ');
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (obj.type === 'doc') return adfText(obj);
    for (const k of ['value', 'name', 'displayName', 'key', 'id']) {
      if (typeof obj[k] === 'string') return obj[k] as string;
    }
  }
  return JSON.stringify(value);
}

/** Option ids carried by a value (single select, multi select, cascading). */
export function optionIds(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.flatMap(optionIds);
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const ids: string[] = [];
    if (obj.id !== undefined) ids.push(String(obj.id));
    if (obj.child) ids.push(...optionIds(obj.child));
    return ids;
  }
  return [String(value)];
}

/** Account ids carried by a user or multi-user field value. */
export function accountIdsIn(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.flatMap(accountIdsIn);
  if (typeof value === 'object') {
    const id = (value as Record<string, unknown>).accountId;
    return typeof id === 'string' ? [id] : [];
  }
  return [];
}

/** Group ids and names carried by a group picker value. */
export function groupRefsIn(value: unknown): { ids: string[]; names: string[] } {
  const out = { ids: [] as string[], names: [] as string[] };
  const visit = (v: unknown) => {
    if (v === null || v === undefined) return;
    if (Array.isArray(v)) return v.forEach(visit);
    if (typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (typeof o.groupId === 'string') out.ids.push(o.groupId);
      if (typeof o.name === 'string') out.names.push(o.name);
    } else if (typeof v === 'string') out.names.push(v);
  };
  visit(value);
  return out;
}

export function countValues(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (Array.isArray(value)) return value.length;
  return isEmptyValue(value) ? 0 : 1;
}

export function toDate(value: unknown, includeTime: boolean): number | null {
  if (value === null || value === undefined || value === '') return null;
  const text = typeof value === 'string' ? value : valueText(value);
  const t = Date.parse(text);
  if (Number.isNaN(t)) return null;
  if (includeTime) return t;
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function compare(a: number | string, b: number | string, op: string): boolean {
  switch (op) {
    case '>': return a > b;
    case '>=': return a >= b;
    case '<': return a < b;
    case '<=': return a <= b;
    case '!=': return a !== b;
    case '=':
    default: return a === b;
  }
}

export const OP_WORDS: Record<string, string> = {
  '>': 'after',
  '>=': 'on or after',
  '<': 'before',
  '<=': 'on or before',
  '=': 'the same as',
  '!=': 'different from',
};

export const NUM_WORDS: Record<string, string> = {
  '>': 'more than',
  '>=': 'at least',
  '<': 'less than',
  '<=': 'at most',
  '=': 'equal to',
  '!=': 'different from',
};

export function splitList(value: string | undefined): string[] {
  if (!value) return [];
  return value.split(',').map((s) => s.trim()).filter(Boolean);
}
