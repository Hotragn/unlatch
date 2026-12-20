// jira:issueContext: the door strip, the move rows and the footer.

import SectionMessage from '@atlaskit/section-message';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { IssueVerdict, MoveVerdict } from '@engine/types';
import type { ApiError, Host, UnlatchApi } from '../api/types';
import { MODULE_KEYS } from '../api/types';
import { DoorStrip } from '../components/DoorStrip';
import { MoveRow, type RowHandle, type RunResult } from '../components/MoveRow';
import type { ShapedField } from '../components/FillForm';
import { PanelEmpty, PanelError, PanelSkeleton } from '../components/PanelStates';
import { Icon } from '../components/Glyphs';
import { captionText, sortMoves } from '../lib/rows';
import { savedSentence } from '../lib/fieldValue';
import { ago } from '../lib/time';
import { useReducedMotion } from '../lib/useReducedMotion';

interface Props {
  api: UnlatchApi;
  host: Host;
  issueKey: string;
}

type Phase = { kind: 'loading' } | { kind: 'error'; error: ApiError } | { kind: 'ready' };

const DOOR_MS = 250;

export function IssuePanel({ api, host, issueKey }: Props) {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [verdict, setVerdict] = useState<IssueVerdict | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [current, setCurrent] = useState<string | null>(null);
  const [running, setRunning] = useState<{ id: string; text: string } | null>(null);
  const [swinging, setSwinging] = useState<string | null>(null);
  const [success, setSuccess] = useState<{ status: string; saved: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [rovo, setRovo] = useState(false);
  const [, tick] = useState(0);
  const rows = useRef<Record<string, RowHandle | null>>({});
  const successRef = useRef<HTMLParagraphElement>(null);
  const busyRef = useRef(false);
  const reduced = useReducedMotion();

  const load = useCallback(async (mode: 'first' | 'refresh') => {
    if (mode === 'refresh') setRefreshing(true);
    const res = await api.getIssueVerdict({ issueKey });
    setRefreshing(false);
    if (!res.ok) {
      setPhase({ kind: 'error', error: res.error });
      return null;
    }
    setVerdict(res.verdict);
    setIsAdmin(res.isAdmin);
    setPhase({ kind: 'ready' });
    return res.verdict;
  }, [api, issueKey]);

  useEffect(() => {
    setPhase({ kind: 'loading' });
    load('first');
    host.rovoEnabled().then(setRovo);
  }, [load, host]);

  // Refresh when someone changes the item in Jira (not while our own move is running).
  useEffect(() => {
    let off: () => void = () => undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    host.onIssueChanged(() => {
      if (busyRef.current) return;
      clearTimeout(timer);
      timer = setTimeout(() => load('refresh'), 400);
    }).then((u) => { off = u; });
    return () => { off(); clearTimeout(timer); };
  }, [host, load]);

  // Keep "Checked 12 seconds ago" honest.
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 15000);
    return () => clearInterval(t);
  }, []);

  const moves = useMemo(() => (verdict ? sortMoves(verdict.moves) : []), [verdict]);

  const toggle = (id: string) => {
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
    setCurrent((c) => (c === id && open.has(id) ? null : id));
  };

  const select = (id: string, byKeyboard: boolean) => {
    setCurrent(id);
    setOpen((s) => new Set(s).add(id));
    requestAnimationFrame(() => {
      rows.current[id]?.scrollIntoView();
      if (byKeyboard) rows.current[id]?.focusFirst();
    });
  };

  const runMove = async (move: MoveVerdict, fields: ShapedField[]): Promise<RunResult> => {
    busyRef.current = true;
    setSuccess(null);
    const fieldWords = fields.map((f) => f.fieldName).join(' and ');
    setRunning({
      id: move.transitionId,
      text: fields.length ? `Saving ${fieldWords}, then moving to ${move.toStatus.name}…` : `Moving to ${move.toStatus.name}…`,
    });
    try {
      for (const f of fields) {
        const r = await api.fillField({ issueKey, fieldId: f.fieldId, value: f.value });
        if (!r.ok) return { ok: false, stage: 'fill', fieldName: f.fieldName, message: r.error.message };
      }
      const t = await api.doTransition({ issueKey, transitionId: move.transitionId });
      if (!t.ok) {
        // A saved field may have changed other verdicts; refresh quietly, keep the row's input.
        if (fields.length) load('refresh');
        return { ok: false, stage: 'move', message: t.error.message };
      }
      // The door swings open, then the strip re-renders with the new status.
      setRunning(null);
      setSwinging(move.transitionId);
      const [next] = await Promise.all([load('refresh'), new Promise((r) => setTimeout(r, reduced ? 0 : DOOR_MS))]);
      setSwinging(null);
      setOpen(new Set());
      setCurrent(null);
      setSuccess({ status: next?.status.name ?? move.toStatus.name, saved: savedSentence(fields) });
      requestAnimationFrame(() => successRef.current?.focus());
      return { ok: true };
    } finally {
      setRunning(null);
      busyRef.current = false;
    }
  };

  const openPractice = async () => {
    const p = await api.practiceStatus();
    if (p.ok && p.exists && p.url) await host.openPath(p.url);
    else await host.openModule(MODULE_KEYS.admin);
  };

  if (phase.kind === 'loading') return <div className="panel"><PanelSkeleton /></div>;
  if (phase.kind === 'error') {
    return (
      <div className="panel">
        <PanelError error={phase.error} where={`issue ${issueKey}`} onRetry={() => { setPhase({ kind: 'loading' }); load('first'); }} />
      </div>
    );
  }
  if (!verdict) return null;

  if (verdict.moves.length === 0) {
    return (
      <div className="panel">
        <PanelEmpty statusName={verdict.status.name} onPractice={isAdmin ? openPractice : undefined} />
        <Footer computedAt={verdict.computedAt} refreshing={refreshing} onRefresh={() => load('refresh')} />
      </div>
    );
  }

  return (
    <div className="panel">
      {success && (
        <p className="success-line msg-in" role="status" tabIndex={-1} ref={successRef}>
          <Icon name="check" />
          <span><b>Moved to {success.status}.</b>{success.saved ? ` ${success.saved}` : ''}</span>
        </p>
      )}
      {verdict.oracle === 'unavailable' && (
        <div className="msg-stack" role="status">
          <SectionMessage appearance="information">
            <p>Jira didn’t answer our check, so these verdicts are <b>computed from your rules</b>, not verified.</p>
          </SectionMessage>
        </div>
      )}
      <DoorStrip
        verdict={verdict}
        // The strip pictures the workflow, so it keeps the workflow's order for everyone; the rows below sort.
        moves={verdict.moves}
        caption={captionText(verdict)}
        current={current}
        swinging={swinging}
        onSelect={running ? undefined : select}
      />
      <ul className="moves" aria-label="Moves">
        {moves.map((m) => (
          <MoveRow
            key={m.transitionId}
            ref={(h) => { rows.current[m.transitionId] = h; }}
            verdict={verdict}
            move={m}
            open={open.has(m.transitionId)}
            onToggle={() => toggle(m.transitionId)}
            api={api}
            host={host}
            rovo={rovo}
            inert={!!running && running.id !== m.transitionId}
            runningText={running?.id === m.transitionId ? running.text : null}
            onRun={runMove}
          />
        ))}
      </ul>
      {!running && verdict.moves.every((m) => m.state === 'available') && (
        <p className="open-note">
          {verdict.moves.length === 1
            ? verdict.moves[0].reasons.length > 0
              ? 'Every rule on this move lets you through.'
              : 'No rule on this workflow limits who can make this move. Anyone who can move items in this project can make it.'
            : verdict.moves.some((m) => m.reasons.length > 0)
              ? 'Every rule on these moves lets you through.'
              : 'No rule on this workflow limits who can make these moves. Anyone who can move items in this project can make them.'}
          {isAdmin && !/^UNLP[0-9RX]?-/.test(verdict.issueKey) && (
            <>
              {' '}To see a blocked move explained,{' '}
              <button type="button" className="link-btn" onClick={openPractice}>open the practice project</button>.
            </>
          )}
        </p>
      )}
      {running && <p className="inert-note">Other moves wait until this one finishes.</p>}
      {!running && <Footer computedAt={verdict.computedAt} refreshing={refreshing} onRefresh={() => { setSuccess(null); load('refresh'); }} />}
    </div>
  );
}

function Footer({ computedAt, refreshing, onRefresh }: { computedAt: string; refreshing: boolean; onRefresh: () => void }) {
  return (
    <div className="panel-foot">
      <span role="status">{refreshing ? 'Checking again…' : `Checked ${ago(computedAt)}`}</span>
      <span className="dot" aria-hidden="true">·</span>
      <button type="button" className="link-btn" aria-disabled={refreshing ? 'true' : undefined} onClick={() => !refreshing && onRefresh()}>
        Refresh
      </button>
    </div>
  );
}
