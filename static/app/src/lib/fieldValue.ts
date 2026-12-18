// Shapes what someone typed or picked into the value Jira expects for fillField.
// Returns an error sentence instead of a value when the input can't be sent.

import type { FieldValue } from '../api/types';

export type FieldInputKind = 'select' | 'multiselect' | 'number' | 'date' | 'datetime' | 'text' | 'unsupported';

/** Picks the input for a Jira schema type (fieldType from the engine, items for arrays). */
export function inputKind(fieldType?: string, items?: string): FieldInputKind {
  switch (fieldType) {
    case 'option':
    case 'priority':
    case 'resolution':
    case 'version':
    case 'component':
      return 'select';
    case 'array':
      if (items === 'string') return 'text';
      return items === 'user' || items === 'group' ? 'unsupported' : 'multiselect';
    case 'number':
      return 'number';
    case 'date':
      return 'date';
    case 'datetime':
      return 'datetime';
    case 'user':
    case 'group':
    case 'project':
    case 'issuetype':
      return 'unsupported';
    default:
      return 'text';
  }
}

export type RawInput =
  | { kind: 'text'; text: string }
  | { kind: 'number'; text: string }
  | { kind: 'date'; date: string }
  | { kind: 'datetime'; iso: string }
  | { kind: 'select'; option: { id: string; value: string } | null }
  | { kind: 'multiselect'; options: { id: string; value: string }[] };

export type Shaped = { ok: true; value: FieldValue; shown: string } | { ok: false; error: string };

export function shapeValue(fieldName: string, raw: RawInput, fieldType?: string, items?: string): Shaped {
  switch (raw.kind) {
    case 'text': {
      const t = raw.text.trim();
      if (!t) return { ok: false, error: `Enter ${fieldName}.` };
      if (fieldType === 'array' && items === 'string') {
        const parts = t.split(/[\s,]+/).filter(Boolean);
        return { ok: true, value: parts, shown: parts.join(', ') };
      }
      return { ok: true, value: t, shown: t };
    }
    case 'number': {
      const t = raw.text.trim().replace(/,/g, '');
      if (!t) return { ok: false, error: `Enter ${fieldName}.` };
      const n = Number(t);
      if (!Number.isFinite(n)) return { ok: false, error: `${fieldName} needs a number, like 1840.` };
      return { ok: true, value: n, shown: String(n) };
    }
    case 'date': {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.date)) return { ok: false, error: `Pick a date for ${fieldName}.` };
      return { ok: true, value: raw.date, shown: raw.date };
    }
    case 'datetime': {
      const d = new Date(raw.iso);
      if (!raw.iso || Number.isNaN(d.getTime())) return { ok: false, error: `Pick a date and time for ${fieldName}.` };
      return { ok: true, value: raw.iso, shown: raw.iso };
    }
    case 'select': {
      if (!raw.option) return { ok: false, error: `Pick a value for ${fieldName}.` };
      return { ok: true, value: { id: raw.option.id }, shown: raw.option.value };
    }
    case 'multiselect': {
      if (!raw.options.length) return { ok: false, error: `Pick at least one value for ${fieldName}.` };
      return { ok: true, value: raw.options.map((o) => ({ id: o.id })), shown: raw.options.map((o) => o.value).join(', ') };
    }
  }
}

/** "Cost centre saved as FIN-204." / "Cost centre and PO number saved." */
export function savedSentence(saved: { fieldName: string; shown: string }[]): string {
  if (saved.length === 0) return '';
  if (saved.length === 1) return `${saved[0].fieldName} saved as ${saved[0].shown}.`;
  const names = saved.map((s) => s.fieldName);
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} saved.`;
}
