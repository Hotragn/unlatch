// jira:projectPage: the audit ("moves your team gets stuck on"), rules Unlatch
// can't check, See as, and the practice project. Admins only.

import Button from '@atlaskit/button/new';
import DynamicTable from '@atlaskit/dynamic-table';
import EmptyState from '@atlaskit/empty-state';
import Spinner from '@atlaskit/spinner';
import Textfield from '@atlaskit/textfield';
import UserPicker from '@atlaskit/user-picker';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { IntlProvider } from 'react-intl';
import type { AuditResult, Door as DoorT, IssueVerdict } from '@engine/types';
import type { ApiError, Host, UnknownRule, UnlatchApi } from '../api/types';
import { DoorStrip } from '../components/DoorStrip';
import { MoveRow } from '../components/MoveRow';
import { PracticeCard } from '../components/PracticeCard';
import { Flags, useFlagList } from '../components/Flags';
import { Door, Icon, Logo } from '../components/Glyphs';
import { ConfidenceTag } from '../components/Confidence';
import { captionText, firstName, sortMoves, type DoorKind } from '../lib/rows';
import { plainCause, plainSentence } from '../lib/errors';
import { ago } from '../lib/time';
import { useColorMode } from '../lib/useColorMode';

interface Props { api: UnlatchApi; host: Host; projectKey: string; projectName?: string }

export function doorGlyph(problem: DoorT['problem']): DoorKind {
  return problem === 'field-not-on-screen' ? 'submit' : 'hidden';
}

export function describeUnknown(r: UnknownRule): string {
  const key = r.ruleKey;
  const what = r.kind === 'validator' ? 'A validator' : r.kind === 'condition' ? 'A condition' : 'A rule';
  if (/expression/i.test(key)) return `${what} written as a Jira expression.`;
  if (key.startsWith('ari:cloud:ecosystem') || key.includes('/extension/') || key.startsWith('connect:') || key.startsWith('forge:')) {
    return `${what} added by another app.`;
  }
  return `${what} Unlatch doesn’t know yet (${key}).`;
}

export function ProjectPage({ api, host, projectKey, projectName }: Props) {
  const mode = useColorMode();
  const { flags, add, dismiss } = useFlagList();
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [siteAdmin, setSiteAdmin] = useState(false);
  const [audit, setAudit] = useState<{ audit: AuditResult; unknown: UnknownRule[] } | null>(null);
  const [auditErr, setAuditErr] = useState<ApiError | null>(null);
  const [auditBusy, setAuditBusy] = useState(true);

  useEffect(() => {
    api.getProjectAccess({ projectKey }).then((r) => {
      setAdmin(r.ok ? r.isProjectAdmin : false);
      setSiteAdmin(r.ok && r.isJiraAdmin);
    });
  }, [api, projectKey]);

  const runAudit = useCallback(async () => {
    setAuditBusy(true);
    setAuditErr(null);
    const r = await api.getAudit({ projectKey });
    setAuditBusy(false);
    if (!r.ok) { setAuditErr(r.error); return; }
    const unknown = r.unknownRules ?? r.unknownRuleKeys.map((k) => ({ ruleKey: k }));
    setAudit({ audit: r.audit, unknown });
  }, [api, projectKey]);

  useEffect(() => { if (admin) runAudit(); }, [admin, runAudit]);

  if (admin === null) {
    return <div className="page"><p className="running" role="status"><Spinner size="small" label="" /> Loading…</p></div>;
  }
  if (!admin) {
    return (
      <div className="page">
        <EmptyState
          header="This page is for project admins"
          description="Open any work item to see your own moves in the Unlatch panel, with the reason for every block."
        />
      </div>
    );
  }

  return (
    <IntlProvider locale="en" defaultLocale="en">
    <div className="page">
      <header className="page-head">
        <Logo size={32} dark={mode === 'dark'} />
        <div>
          <h1>Unlatch</h1>
          <p className="page-sub">Moves on the workflows in {projectName ?? 'this project'}, checked for everyone on the team.</p>
        </div>
      </header>
      <div className="page-grid">
        <main className="stack">
          <AuditCard audit={audit} error={auditErr} busy={auditBusy} onRun={runAudit} host={host} />
          {audit && <CantCheckCard rules={audit.unknown} />}
        </main>
        <aside className="stack">
          <SeeAsCard api={api} host={host} projectKey={projectKey} />
          {siteAdmin && <PracticeCard api={api} host={host} variant="aside" onFlag={add} />}
        </aside>
      </div>
      <Flags flags={flags} dismiss={dismiss} />
    </div>
    </IntlProvider>
  );
}

function AuditCard({ audit, error, busy, onRun, host }: {
  audit: { audit: AuditResult; unknown: UnknownRule[] } | null; error: ApiError | null; busy: boolean; onRun: () => void; host: Host;
}) {
  const a = audit?.audit;
  const stuck = useMemo(() => (a ? new Set(a.doors.flatMap((d) => d.stuckIssueKeys)).size : 0), [a]);

  const rows = (a?.doors ?? []).map((d, i) => ({
    key: `${d.workflowName}-${d.transitionId}-${d.problem}-${i}`,
    cells: [
      {
        key: 'move',
        content: (
          <div className="audit-move">
            <Door kind={doorGlyph(d.problem)} size="sm" className={`s-${doorGlyph(d.problem)}`} />
            <div>
              <span className="move-name">{d.name}</span>
              <span className="audit-path">{d.from.join(' or ')} → {d.to}</span>
            </div>
          </div>
        ),
      },
      { key: 'why', content: <span className="audit-why">{d.sentence}</span> },
      {
        key: 'stuck',
        content: (
          <div className="num-cell">
            {d.stuckIssueKeys.length ? (
              <button type="button" className="key" onClick={() => host.openPath(`/issues/?jql=${encodeURIComponent(`key in (${d.stuckIssueKeys.join(',')})`)}`)}>
                {d.stuckIssueKeys.length} {d.stuckIssueKeys.length === 1 ? 'item' : 'items'}
              </button>
            ) : <span className="dot">None</span>}
          </div>
        ),
      },
    ],
  }));

  return (
    <section className="card" aria-busy={busy}>
      <div className="card-head">
        <div>
          <h2>Moves your team gets stuck on</h2>
          <p className="card-sub">
            <ConfidenceTag kind="computed" text="Computed from your rules" />
            {a && (
              <span className="nowrap-group">
                <span className="dot" aria-hidden="true">·</span>
                {a.workflows} {a.workflows === 1 ? 'workflow' : 'workflows'}, {a.transitionsChecked} moves checked, {ago(a.computedAt)}
              </span>
            )}
          </p>
        </div>
        <Button onClick={onRun} isLoading={busy}>Run again</Button>
      </div>

      {busy && !a && <p className="running" role="status"><Spinner size="small" label="" /> Reading this project’s workflows, roles and screens…</p>}
      {error && (
        <p className="inline-msg is-error msg-in" role="alert">
          <Icon name="error" />
          <span>Unlatch couldn’t read this project’s workflows: {plainCause(error).cause}.</span>
        </p>
      )}

      {a && (
        <>
          <div className="metrics">
            <div className="metric"><span className="metric-n">{a.doors.length}</span><span className="metric-l">{a.doors.length === 1 ? 'stuck move' : 'stuck moves'}</span></div>
            <div className="metric"><span className="metric-n">{stuck}{a.itemsCapped ? '+' : ''}</span><span className="metric-l">{stuck === 1 && !a.itemsCapped ? 'open item waiting behind them' : 'open items waiting behind them'}</span></div>
            <div className="metric"><span className="metric-n">{a.unknownRules}</span><span className="metric-l">{a.unknownRules === 1 ? 'rule Unlatch can’t check' : 'rules Unlatch can’t check'}</span></div>
          </div>
          {a.doors.length === 0 ? (
            <div className="card-empty">
              <Door kind="available" size="sm" />
              <p>Every move on this project can be made by someone on the team.</p>
            </div>
          ) : (
            <div className="audit-table">
            <DynamicTable
              head={{ cells: [
                { key: 'move', content: 'Move' },
                { key: 'why', content: 'What’s wrong' },
                { key: 'stuck', content: <span className="num-cell">Stuck</span> },
              ] }}
              rows={rows}
              rowsPerPage={10}
              defaultPage={1}
            />
            </div>
          )}
          <p className="table-note">Unlatch reads these from your workflow, roles and screens. Rules added by other apps or written as Jira expressions are counted as “can’t check”, never guessed.</p>
        </>
      )}
    </section>
  );
}

function CantCheckCard({ rules }: { rules: UnknownRule[] }) {
  if (!rules.length) return null;
  return (
    <section className="card">
      <h2>Rules Unlatch can’t check</h2>
      <p className="card-sub">These moves may be blocked in ways Unlatch can’t see. Jira still enforces them.</p>
      <ul className="cant">
        {rules.map((r, i) => (
          <li key={`${r.ruleKey}-${i}`}>
            <Door kind="unknown" size="sm" className="s-unknown" />
            <div>
              <span className="move-name">{r.transitionName ?? 'A move on this project'}</span>
              {r.to && <span className="audit-path">{(r.from?.length ? r.from.join(' or ') : 'Any status')} → {r.to}</span>}
            </div>
            <span>{describeUnknown(r)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface PickedUser { id: string; name: string; avatarUrl?: string; type: 'user' }

function SeeAsCard({ api, host, projectKey }: { api: UnlatchApi; host: Host; projectKey: string }) {
  const [person, setPerson] = useState<PickedUser | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{ verdict: IssueVerdict; name: string } | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());

  const load = async (q?: string) => {
    const r = await api.searchUsers({ query: q ?? '', projectKey });
    if (!r.ok) return [];
    return r.users.map((u) => ({ id: u.accountId, name: u.displayName, avatarUrl: u.avatarUrl, type: 'user' as const }));
  };

  const show = async () => {
    const issueKey = key.trim().toUpperCase();
    if (!person) { setErr('Pick a person first.'); return; }
    if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(issueKey)) { setErr('Enter a work item key, like UNLP-1.'); return; }
    setErr(null);
    setBusy(true);
    const r = await api.getIssueVerdict({ issueKey, seeAsAccountId: person.id });
    setBusy(false);
    if (!r.ok) { setErr(plainSentence(r.error)); setResult(null); return; }
    setResult({ verdict: r.verdict, name: person.name });
    setOpen(new Set());
  };

  const moves = result ? sortMoves(result.verdict.moves) : [];

  return (
    <section className="card">
      <h2>See as</h2>
      <p className="card-sub">Check what someone else can do on one item. Only project admins see this.</p>
      <div className="seeas-form">
        <div className="field">
          <label className="field-label" htmlFor="seeas-person">Person</label>
          <UserPicker
            fieldId={null}
            inputId="seeas-person"
            appearance="compact"
            width="100%"
            placeholder="Search people"
            loadOptions={load as never}
            value={person as never}
            onChange={(v) => setPerson((v as unknown as PickedUser) ?? null)}
          />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="seeas-key">Work item</label>
          <Textfield
            id="seeas-key"
            isCompact
            placeholder={`${projectKey}-1`}
            value={key}
            onChange={(e) => setKey((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => { if (e.key === 'Enter') show(); }}
          />
        </div>
        <div className="actions"><Button appearance="primary" onClick={show} isLoading={busy}>Show moves</Button></div>
        {err && <p className="field-error" role="alert"><Icon name="error" />{err}</p>}
      </div>
      {result && (
        <div className="seeas-result" aria-live="polite">
          <p className="seeas-title">As {result.name} on {result.verdict.issueKey}</p>
          {moves.length === 0 ? (
            <p className="helper flush">No moves out of {result.verdict.status.name}.</p>
          ) : (
            <>
              <DoorStrip verdict={result.verdict} moves={result.verdict.moves} caption={captionText(result.verdict, firstName(result.name))} />
              <p className="seeas-sub">{firstName(result.name)}’s moves, and why</p>
              <ul className="moves" aria-label={`Moves for ${result.name}`}>
                {moves.map((m) => (
                  <MoveRow
                    key={m.transitionId}
                    verdict={result.verdict}
                    move={m}
                    open={open.has(m.transitionId)}
                    onToggle={() => setOpen((s) => { const n = new Set(s); if (n.has(m.transitionId)) n.delete(m.transitionId); else n.add(m.transitionId); return n; })}
                    api={api}
                    host={host}
                    readOnly
                    subject={firstName(result.name)}
                  />
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
