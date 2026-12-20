// One move: door, name, state line, the next step, and (expanded) every rule on it.

import Button, { IconButton } from '@atlaskit/button/new';
import Spinner from '@atlaskit/spinner';
import ChevronDownIcon from '@atlaskit/icon/core/chevron-down';
import { forwardRef, lazy, Suspense, useImperativeHandle, useRef, useState } from 'react';
import type { Audience, IssueVerdict, MoveVerdict, Reason } from '@engine/types';
import type { AskResult, Host, UnlatchApi } from '../api/types';
import {
  askAudiences, askLabel, blockingItems, doorKind, fieldFixes, firstFix, stateLine, speakAs, subtaskHelper,
} from '../lib/rows';
import { jiraSays, moveLabel } from '../lib/labels';
import { ConfidenceTag } from './Confidence';
import type { ShapedField } from './FillForm';

// Select and the date pickers load only when someone opens a field.
const FillForm = lazy(() => import('./FillForm').then((m) => ({ default: m.FillForm })));
import { Door, Icon } from './Glyphs';

export type RunResult = { ok: true } | { ok: false; stage: 'fill' | 'move'; fieldName?: string; message: string };

export interface RowHandle {
  focusFirst(): void;
  scrollIntoView(): void;
}

interface Props {
  verdict: IssueVerdict;
  move: MoveVerdict;
  open: boolean;
  onToggle: () => void;
  api: UnlatchApi;
  host: Host;
  /** Another move is running: this row waits. */
  inert?: boolean;
  /** This row's move is running. */
  runningText?: string | null;
  /** See as: show what the person would see, with no actions. */
  readOnly?: boolean;
  /** See as: the person's first name, so sentences name them instead of saying "you". */
  subject?: string;
  rovo?: boolean;
  onRun?: (move: MoveVerdict, fields: ShapedField[]) => Promise<RunResult>;
}

const ADMIN_AUDIENCE: Audience = { kind: 'project-admins', id: 'project-admins', name: 'a project admin' };

export const MoveRow = forwardRef<RowHandle, Props>(function MoveRow(
  { verdict, move, open, onToggle, api, host, inert, runningText, readOnly, subject, rovo, onRun }, ref,
) {
  const rootRef = useRef<HTMLLIElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const fillBtnRef = useRef<HTMLButtonElement>(null);
  const [filling, setFilling] = useState(false);
  const [rejected, setRejected] = useState<string | null>(null);
  // A move into a done status ends the item's journey: ask once before making it.
  const [confirming, setConfirming] = useState(false);
  const [asked, setAsked] = useState<Record<string, 'sending' | AskResult | { error: string }>>({});

  useImperativeHandle(ref, () => ({
    focusFirst: () => {
      // The row's main action first (spec: Enter on a door focuses the row's first control).
      const el = rootRef.current?.querySelector<HTMLElement>('.move-body button:not([disabled]), .move-body input')
        ?? rootRef.current?.querySelector<HTMLElement>('.why-btn button');
      el?.focus();
    },
    scrollIntoView: () => rootRef.current?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }),
  }));

  const kind = doorKind(move);
  const line = stateLine(move);
  const fixes = fieldFixes(move);
  const items = blockingItems(move);
  const audiences = askAudiences(move);
  const wait = firstFix(move, 'wait');
  const label = moveLabel(verdict, move);
  const says = jiraSays(verdict, move);
  const running = !!runningText;
  const bodyId = `move-body-${move.transitionId}`;

  const run = async (fields: ShapedField[]) => {
    if (!onRun) return;
    setRejected(null);
    const res = await onRun(move, fields);
    if (!res.ok) {
      setRejected(res.stage === 'fill'
        ? `Jira didn’t save ${res.fieldName ?? 'the field'}: ${res.message}`
        : `Jira didn’t make the move: ${res.message}`);
    } else {
      setFilling(false);
    }
  };

  const ask = async (a: Audience) => {
    const k = `${a.kind}:${a.id}`;
    setAsked((s) => ({ ...s, [k]: 'sending' }));
    // "nobody" when the engine found no one who can make the move; "check" when we only need a second look.
    const why = a.kind === 'project-admins' ? (a === ADMIN_AUDIENCE ? 'check' : 'nobody') : undefined;
    const res = await api.askAudience({ issueKey: verdict.issueKey, transitionId: move.transitionId, moveName: move.name, why, audience: a });
    setAsked((s) => ({ ...s, [k]: res.ok ? { via: res.via, mentioned: res.mentioned, sentTo: res.sentTo } : { error: res.error.message } }));
  };

  const askButton = (a: Audience, subtle = false) => {
    const k = `${a.kind}:${a.id}`;
    const st = asked[k];
    if (st && typeof st === 'object' && 'via' in st) {
      const who = a.kind === 'project-admins' ? (st.sentTo === 'lead' ? 'the project lead' : 'the project admins')
        : a.kind === 'assignee' ? 'the assignee' : a.kind === 'reporter' ? 'the reporter' : a.name;
      const text = st.via === 'only-you'
        ? a.kind === 'project-admins'
          ? 'You’re the only admin of this project, so there’s nobody else to tell. Add someone to the role that can make this move to open it.'
          : `You’re the only person in ${who}, so there’s nobody else to ask.`
        : st.via === 'comment'
          ? st.mentioned > 0
            ? `Jira didn’t send its email, so Unlatch posted a comment that mentions ${who}.`
            : 'Jira didn’t send its email, so Unlatch posted a comment on the item. Jira tells its watchers.'
          : `Sent to ${who}.`;
      return (
        <p key={k} className={`inline-msg ${st.via === 'only-you' ? 'is-info' : 'is-done'} msg-in`} role="status">
          <Icon name={st.via === 'only-you' ? 'info' : 'check'} />
          <span>{text}</span>
        </p>
      );
    }
    return (
      <Button key={k} appearance={subtle ? 'subtle' : 'default'} isLoading={st === 'sending'} isDisabled={inert || running} onClick={() => ask(a)}>
        {a === ADMIN_AUDIENCE ? 'Ask a project admin' : askLabel(a)}
      </Button>
    );
  };

  const askErrors = Object.entries(asked).filter(([, v]) => typeof v === 'object' && 'error' in v) as [string, { error: string }][];

  const body = () => {
    if (readOnly) return null;
    if (running) {
      return (
        <p className="running" role="status">
          <Spinner size="small" label="" />
          <span>{runningText}</span>
        </p>
      );
    }
    // Available (including when Jira shows a move the rules say it shouldn't).
    if (move.state === 'available') {
      return (
        <>
          {confirming ? (
            <div className="confirm-move" role="group" aria-label={`Confirm ${move.name}`}>
              <p className="helper flush">This moves {verdict.issueKey} to {move.toStatus.name}, a done status, so it counts as finished. Make the move?</p>
              <div className="actions">
                <Button appearance="primary" isDisabled={inert} onClick={() => { setConfirming(false); run([]); }}>{move.name}</Button>
                <Button appearance="subtle" onClick={() => setConfirming(false)}>Cancel</Button>
              </div>
            </div>
          ) : (
            <div className="actions">
              <Button isDisabled={inert} onClick={() => (move.toStatus.category === 'done' ? setConfirming(true) : run([]))}>{move.name}</Button>
              {move.confidence === 'disagrees' && <span className="push"><ConfidenceTag kind="disagrees" text="Jira disagrees" /></span>}
            </div>
          )}
          {move.screenAsks?.length ? <p className="helper">Jira will ask for {move.screenAsks.join(', ')} on this move.</p> : null}
        </>
      );
    }
    if (move.confidence === 'disagrees') {
      return (
        <>
          <div className="actions">
            {askButton(ADMIN_AUDIENCE, true)}
            <span className="push"><ConfidenceTag kind="disagrees" text="Jira disagrees" /></span>
          </div>
          <p className="helper">Unlatch shows Jira’s answer here, because Jira decides. A project admin can check why the rules and Jira differ.</p>
        </>
      );
    }
    if (move.state === 'checked-on-submit') {
      if (!fixes.length) return <p className="helper flush">Jira checks this when you move the item.</p>;
      if (filling) return null; // the form renders below
      const label = fixes.length > 1 ? `${fixes.some((f) => f.type === 'change-field') ? 'Fix' : 'Fill'} ${fixes.length} fields` : `${fixes[0].type === 'change-field' ? 'Change' : 'Fill'} ${fixes[0].fieldName}`;
      return (
        <div className="actions">
          <Button ref={fillBtnRef} isDisabled={inert} aria-expanded={false} aria-controls={bodyId} onClick={() => { setFilling(true); setRejected(null); }}>{label}</Button>
        </div>
      );
    }
    if (move.state === 'unknown') {
      return (
        <>
          <p className="helper flush">Jira has the final say on this move. Try it, and Jira decides.</p>
          <div className="actions">
            <Button isDisabled={inert} onClick={() => run([])}>Try {move.name}</Button>
            {askButton(ADMIN_AUDIENCE, true)}
          </div>
        </>
      );
    }
    // Hidden.
    if (items.length) {
      return (
        <>
          <ul className="items">
            {items.map((it) => (
              <li key={it.key}>
                <button type="button" className="key" onClick={() => host.openIssue(it.key)}>{it.key}</button>
                <span className="key-status">{it.status ?? ''}</span>
              </li>
            ))}
          </ul>
          <p className="helper flush">{subtaskHelper(items.length, [...new Set(fixes.map((f) => f.fieldName))])}</p>
        </>
      );
    }
    if (audiences.length) {
      const named = audiences.find((a) => a.kind === 'role' || a.kind === 'group');
      const members = audiences.flatMap((a) => a.members ?? []);
      return (
        <>
          <div className="actions">{audiences.slice(0, 2).map((a) => askButton(a))}</div>
          <p className="helper">
            {audiences.some((a) => a.kind === 'project-admins')
              ? 'Unlatch tells the project’s admins that nobody can make this move, so they can fix the role or the rule.'
              : 'They get a Jira notification with a link to this item.'}
            {named && !members.length ? ` Unlatch doesn’t show who is in the ${named.kind}.` : ''}
          </p>
          {members.length > 0 && <p className="members">Can make this move: {[...new Set(members.map((m) => m.displayName))].join(', ')}.</p>}
        </>
      );
    }
    if (wait) return <p className="helper flush">{wait.text}</p>;
    if (move.reasons.some((r) => r.passed === null)) {
      return <div className="actions">{askButton(ADMIN_AUDIENCE, true)}</div>;
    }
    return null;
  };

  // The row's headline, so a rule that says the same thing shows its detail instead of repeating it.
  const headline = [line.lead, ...line.body.map((x) => x.t)].join(' ').replace(/\s+/g, ' ').trim();
  const ruleText = (r: Reason) => (r.detail && headline.includes(r.sentence.trim()) ? { main: r.detail, detail: undefined } : { main: r.sentence, detail: r.detail });
  const ruleWord = (r: Reason) => (r.passed === true ? 'Met:' : r.passed === false ? 'Not met:' : 'Can’t check:');
  const kindWord = (r: Reason) => (r.kind === 'condition' ? 'Condition' : r.kind === 'validator' ? 'Validator' : 'Permission');

  const prompt = move.state === 'available'
    ? `What happens when I move ${verdict.issueKey} to ${move.toStatus.name}?`
    : `Why can't I move ${verdict.issueKey} to ${move.toStatus.name}?`;

  return (
    <li
      ref={rootRef}
      className={`move s-${kind}${open ? ' is-open' : ''}${inert ? ' is-inert' : ''}`}
      aria-disabled={inert ? 'true' : undefined}
      data-move={move.transitionId}
    >
      <div className="move-head">
        <Door kind={kind} size="sm" />
        <div className="move-main">
          <div className="move-title">
            <span className="move-name">{move.name}</span>
            {move.toStatus.name.toLowerCase() !== move.name.toLowerCase() && <span className="move-to"> to {move.toStatus.name}</span>}
          </div>
          <p className="move-state">
            <span className="lead">{speakAs(line.lead, subject)}</span>
            {line.body.length > 0 && ' '}
            {line.body.map((s, i) => (s.b ? <b key={i}>{s.t}</b> : <span key={i}>{speakAs(s.t, subject)}</span>))}
          </p>
        </div>
        <span className="why-btn">
          <IconButton
            icon={ChevronDownIcon}
            label={`Why: ${move.name}`}
            appearance="subtle"
            spacing="compact"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={onToggle}
            isTooltipDisabled
          />
        </span>
      </div>
      <div className="move-body" id={bodyId} ref={bodyRef} hidden={inert || (readOnly && !open)}>
        {body()}
        {!readOnly && filling && move.state === 'checked-on-submit' && (
          <Suspense fallback={<p className="running" role="status"><Spinner size="small" label="" /> Opening the field…</p>}>
          <FillForm
            api={api}
            issueKey={verdict.issueKey}
            moveName={move.name}
            fields={fixes.map((f) => ({ ...f, hint: speakAs(move.reasons.find((r) => r.passed === false && r.fix && 'fieldId' in r.fix && r.fix.fieldId === f.fieldId)?.sentence ?? '') || undefined }))}
            busy={running}
            onSubmit={run}
            onCancel={() => { setFilling(false); setRejected(null); setTimeout(() => fillBtnRef.current?.focus(), 0); }}
          />
          </Suspense>
        )}
        {rejected && !running && (
          <p className="inline-msg is-error msg-in" role="alert"><Icon name="error" /><span>{rejected}</span></p>
        )}
        {askErrors.map(([k, v]) => (
          <p key={k} className="inline-msg is-error msg-in" role="alert"><Icon name="error" /><span>Couldn’t send the request: {v.error}</span></p>
        ))}
        {open && (
          <div className="why-more">
            <h4 className="why-h">Rules on this move</h4>
            {move.reasons.length === 0 ? (
              <p className="helper flush">This move has no conditions or validators. Anyone who can move items in this project can make it.</p>
            ) : (
              <ul className="rules">
                {move.reasons.map((r, i) => (
                  <li key={i} className={r.passed === true ? 'pass' : r.passed === false ? 'fail' : 'unknown'}>
                    <Icon name={r.passed === true ? 'check' : r.passed === false ? 'cross' : 'unknown'} />
                    <span>
                      <b>{ruleWord(r)}</b> {speakAs(ruleText(r).main, subject)} <span className="rule-kind">{kindWord(r)}</span>
                      {ruleText(r).detail && <span className="rule-detail">{speakAs(ruleText(r).detail!, subject)}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {move.note && <p className="note">{speakAs(move.note, subject)}</p>}
            {move.screenAsks?.length && move.state !== 'available' ? <p className="note">Jira’s screen for this move asks for {move.screenAsks.join(', ')}.</p> : null}
            {rovo && !readOnly && move.state !== 'available' && (
              <div className="actions">
                <Button onClick={() => host.openRovo(prompt)}>Ask the Unlatch agent</Button>
              </div>
            )}
            <div className="move-foot">
              <ConfidenceTag kind={label.kind} text={label.text} />
              {says && <><span className="dot" aria-hidden="true">·</span><span className="conf">{says}</span></>}
            </div>
          </div>
        )}
      </div>
    </li>
  );
});
