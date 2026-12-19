// Fill or change the fields a validator needs, in place, then make the move.
// Typed values live in this component, which stays mounted while the move runs,
// so nothing is lost when Jira rejects it.

import Button from '@atlaskit/button/new';
import Select from '@atlaskit/select';
import Textfield from '@atlaskit/textfield';
import { DatePicker, DateTimePicker } from '@atlaskit/datetime-picker';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { FieldOption, UnlatchApi } from '../api/types';
import { inputKind, shapeValue, type RawInput } from '../lib/fieldValue';
import { saveAndLabel } from '../lib/rows';
import { Icon } from './Glyphs';

/** A field fix from the engine; change-field has no schema type, so fieldType is optional here. */
export type FieldFix = { type: 'fill-field' | 'change-field'; fieldId: string; fieldName: string; fieldType?: string; /** The rule's own sentence, shown under the field. */ hint?: string };
export interface ShapedField { fieldId: string; fieldName: string; value: import('../api/types').FieldValue; shown: string }

interface Props {
  api: UnlatchApi;
  issueKey: string;
  moveName: string;
  fields: FieldFix[];
  busy: boolean;
  onSubmit: (values: ShapedField[]) => void;
  onCancel: () => void;
}

type Raw = Record<string, RawInput>;

function emptyRaw(f: FieldFix): RawInput {
  switch (inputKind(f.fieldType)) {
    case 'select': return { kind: 'select', option: null };
    case 'multiselect': return { kind: 'multiselect', options: [] };
    case 'number': return { kind: 'number', text: '' };
    case 'date': return { kind: 'date', date: '' };
    case 'datetime': return { kind: 'datetime', iso: '' };
    default: return { kind: 'text', text: '' };
  }
}

export function FillForm({ api, issueKey, moveName, fields, busy, onSubmit, onCancel }: Props) {
  const baseId = useId();
  const [raw, setRaw] = useState<Raw>(() => Object.fromEntries(fields.map((f) => [f.fieldId, emptyRaw(f)])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [options, setOptions] = useState<Record<string, FieldOption[] | 'loading' | 'failed'>>({});
  const firstRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    for (const f of fields) {
      const k = inputKind(f.fieldType);
      if (k !== 'select' && k !== 'multiselect') continue;
      setOptions((o) => ({ ...o, [f.fieldId]: 'loading' }));
      api.getFieldOptions({ issueKey, fieldId: f.fieldId }).then((res) => {
        if (!live) return;
        setOptions((o) => ({ ...o, [f.fieldId]: res.ok ? res.options : 'failed' }));
      });
    }
    // Put the cursor in the first field.
    const t = setTimeout(() => firstRef.current?.querySelector<HTMLElement>('input, [role="combobox"], button')?.focus(), 0);
    return () => { live = false; clearTimeout(t); };
  }, [api, issueKey, fields]);

  const supported = fields.filter((f) => inputKind(f.fieldType) !== 'unsupported');

  const submit = () => {
    const out: ShapedField[] = [];
    const errs: Record<string, string> = {};
    for (const f of supported) {
      const r = shapeValue(f.fieldName, raw[f.fieldId], f.fieldType);
      if (r.ok) out.push({ fieldId: f.fieldId, fieldName: f.fieldName, value: r.value, shown: r.shown });
      else errs[f.fieldId] = r.error;
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    onSubmit(out);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && !busy) {
      // Leave open menus (Select, date picker) to close themselves first.
      if ((e.target as HTMLElement).getAttribute('aria-expanded') === 'true') return;
      e.preventDefault();
      onCancel();
    }
    if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && (e.target as HTMLInputElement).type !== 'hidden') {
      const role = (e.target as HTMLElement).getAttribute('role');
      if (role === 'combobox') return;
      e.preventDefault();
      submit();
    }
  };

  const set = (id: string, v: RawInput) => {
    setRaw((r) => ({ ...r, [id]: v }));
    if (errors[id]) setErrors((e) => { const n = { ...e }; delete n[id]; return n; });
  };

  return (
    <div className="field-stack" ref={firstRef} onKeyDown={onKeyDown} hidden={busy}>
      {fields.map((f) => {
        const id = `${baseId}-${f.fieldId}`;
        const errId = `${id}-err`;
        const k = inputKind(f.fieldType);
        const err = errors[f.fieldId];
        const r = raw[f.fieldId];
        return (
          <div className="field" key={f.fieldId}>
            <label className="field-label" htmlFor={id}>
              {f.fieldName} <span className="req" aria-hidden="true">*</span>
            </label>
            {k === 'unsupported' && (
              <p className="helper flush">Unlatch can’t fill this kind of field here yet. Set {f.fieldName} on the item, then press Refresh.</p>
            )}
            {(k === 'select' || k === 'multiselect') && (() => {
              const opts = options[f.fieldId];
              const list = Array.isArray(opts) ? opts.map((o) => ({ label: o.value, value: o.id })) : [];
              return (
                <>
                  <Select
                    inputId={id}
                    isMulti={k === 'multiselect' ? true : undefined}
                    isLoading={opts === 'loading'}
                    options={list}
                    placeholder={opts === 'loading' ? 'Loading values…' : 'Choose a value'}
                    spacing="compact"
                    aria-invalid={!!err}
                    aria-describedby={err ? errId : undefined}
                    menuPortalTarget={document.body}
                    styles={{ menuPortal: (base: object) => ({ ...base, zIndex: 50 }) }}
                    onChange={(v: unknown) => {
                      if (k === 'multiselect') {
                        const arr = (v as { label: string; value: string }[] | null) ?? [];
                        set(f.fieldId, { kind: 'multiselect', options: arr.map((o) => ({ id: o.value, value: o.label })) });
                      } else {
                        const o = v as { label: string; value: string } | null;
                        set(f.fieldId, { kind: 'select', option: o ? { id: o.value, value: o.label } : null });
                      }
                    }}
                  />
                  {opts === 'failed' && <p className="helper">Jira didn’t list the values for {f.fieldName}. Try again, or set it on the item.</p>}
                  {Array.isArray(opts) && opts.length === 0 && <p className="helper">Jira lists no values for {f.fieldName} on this item.</p>}
                </>
              );
            })()}
            {(k === 'text' || k === 'number') && (
              <Textfield
                id={id}
                isCompact
                inputMode={k === 'number' ? 'decimal' : undefined}
                value={(r as { text: string }).text}
                isInvalid={!!err}
                aria-describedby={err ? errId : undefined}
                onChange={(e) => set(f.fieldId, { kind: k, text: (e.target as HTMLInputElement).value })}
              />
            )}
            {k === 'date' && (
              <DatePicker
                id={id}
                spacing="compact"
                value={(r as { date: string }).date}
                isInvalid={!!err}
                placeholder="Pick a date"
                onChange={(d: string) => set(f.fieldId, { kind: 'date', date: d })}
              />
            )}
            {k === 'datetime' && (
              <DateTimePicker
                id={id}
                spacing="compact"
                value={(r as { iso: string }).iso}
                isInvalid={!!err}
                onChange={(v: string) => set(f.fieldId, { kind: 'datetime', iso: v })}
              />
            )}
            {err ? (
              <p className="field-error" id={errId}><Icon name="error" />{err}</p>
            ) : (
              k !== 'unsupported' && <p className="helper">{f.type === 'change-field' && f.hint ? f.hint : 'Jira checks this field when you move the item.'}</p>
            )}
          </div>
        );
      })}
      <div className="actions">
        {supported.length > 0 && (
          <Button appearance="primary" onClick={submit} isDisabled={busy}>
            {saveAndLabel(moveName)}
          </Button>
        )}
        <Button appearance="subtle" onClick={onCancel} isDisabled={busy}>Cancel</Button>
      </div>
    </div>
  );
}
