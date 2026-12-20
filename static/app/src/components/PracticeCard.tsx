// The practice project card, on the project page and the admin page.

import Button from '@atlaskit/button/new';
import Lozenge from '@atlaskit/lozenge';
import Spinner from '@atlaskit/spinner';
import Modal, { ModalBody, ModalFooter, ModalHeader, ModalTitle, ModalTransition } from '@atlaskit/modal-dialog';
import { useEffect, useState } from 'react';
import { MODULE_KEYS, type Host, type PracticeInfo, type PracticeStep, type UnlatchApi } from '../api/types';
import { shortDate } from '../lib/time';
import { Icon } from './Glyphs';

type Phase = 'loading' | 'idle' | 'creating' | 'removing';

interface Props {
  api: UnlatchApi;
  host: Host;
  /** "aside" = compact copy on the project page; "admin" = the settings page. */
  variant: 'aside' | 'admin';
  onFlag: (text: string, kind?: 'success' | 'error') => void;
}

export function PracticeCard({ api, host, variant, onFlag }: Props) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [info, setInfo] = useState<PracticeInfo>({ exists: false });
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [step, setStep] = useState<PracticeStep | null>(null);
  const [rovo, setRovo] = useState(false);

  useEffect(() => { host.rovoEnabled().then(setRovo); }, [host]);

  useEffect(() => {
    let live = true;
    api.practiceStatus().then((r) => {
      if (!live) return;
      if (r.ok) setInfo(r);
      else setError(r.error.message);
      setPhase('idle');
    });
    return () => { live = false; };
  }, [api]);

  const create = async () => {
    setError(null);
    setPhase('creating');
    const r = await api.createPractice(setStep);
    setStep(null);
    setPhase('idle');
    if (!r.ok) {
      setError(`Jira didn’t finish creating it: ${r.error.message} Try again to pick up where it stopped, or remove what was made.`);
      const s2 = await api.practiceStatus();
      if (s2.ok) setInfo(s2);
      return;
    }
    setInfo(r);
    onFlag(`${r.projectName ?? 'The practice project'} is ready.`);
  };

  const remove = async () => {
    setConfirm(false);
    setError(null);
    setPhase('removing');
    const r = await api.removePractice();
    setPhase('idle');
    if (!r.ok) { setError(`Jira didn’t finish removing it: ${r.error.message}`); return; }
    setInfo({ exists: false });
    onFlag('The practice project and everything it made are removed.');
  };

  const name = info.projectName ?? 'Purchase requests (practice)';
  const count = info.issueCount || 7;
  const half = info.exists && info.ready === false;
  const STEP_TEXT: Record<PracticeStep, string> = {
    setup: 'Adding the workflow and the approvers role…',
    project: 'Creating the project…',
    items: 'Adding sample requests…',
  };

  return (
    <section className="card practice" aria-busy={phase !== 'idle'}>
      <div className="card-head tight">
        <h2>Practice project</h2>
        {info.exists && <Lozenge appearance="moved">Practice data</Lozenge>}
      </div>

      {phase === 'loading' && <p className="running" role="status"><Spinner size="small" label="" /> Checking for a practice project…</p>}

      {phase !== 'loading' && !info.exists && (
        <>
          <p>
            {variant === 'admin'
              ? `Create a labelled project with a real approval workflow and ${count} sample items, so you can see Unlatch work without touching real projects. One click removes all of it.`
              : `A labelled project with a real approval workflow: approval by a Finance approvers role, a required due date, a sub-task rule and separation of duties. ${count} sample items. One click removes all of it.`}
            {' '}It adds up to two other people on this site to the Finance approvers (practice) role, so the approval has someone to ask; they may get Jira notifications when you try “Ask”.
          </p>
          {info.partial && phase === 'idle' && (
            <p className="card-sub">An earlier try stopped part way. Its workflow and roles are still there: finish it, or remove what was made.</p>
          )}
          {phase === 'creating' ? (
            <p className="running" role="status"><Spinner size="small" label="" /> {step ? STEP_TEXT[step] : `Creating ${name}…`} It runs in three steps.</p>
          ) : phase === 'removing' ? (
            <p className="running" role="status"><Spinner size="small" label="" /> Removing what was made…</p>
          ) : info.partial ? (
            <div className="actions">
              <Button appearance="primary" onClick={create}>Finish setting it up</Button>
              <Button appearance="subtle" onClick={() => setConfirm(true)}>Remove what was made</Button>
            </div>
          ) : (
            <div className="actions"><Button appearance="primary" onClick={create}>Create practice project</Button></div>
          )}
        </>
      )}

      {phase !== 'loading' && info.exists && (
        <>
          <p>
            <b>{name}</b> has a real approval workflow: approval by a Finance approvers role, a required due date, a sub-task rule and separation of duties. {count} sample items.
          </p>
          <p className="card-sub">
            {info.createdAt ? `Created ${shortDate(info.createdAt)}. ` : ''}Everything it made is labelled practice.
            {info.withdrawBy === 'project-admins' ? ' Jira didn’t accept the reporter rule on this site, so only project admins can Withdraw.' : ''}
          </p>
          {!half && info.guide?.desks && (
            <div className="try-it">
              <h3>Try it</h3>
              <ol>
                <li>
                  <button type="button" className="key" onClick={() => host.openIssue(info.guide!.desks!)}>{info.guide.desks}</button> Standing desks.
                  {' '}You can’t approve it. The Unlatch panel on the item shows the two rules, and a move nobody in the project can make.
                </li>
                {info.guide.toner && (
                  <li>
                    <button type="button" className="key" onClick={() => host.openIssue(info.guide!.toner!)}>{info.guide.toner}</button> Printer toner.
                    {' '}Send for approval needs a due date. Fill it in the panel and the move happens in one step.
                  </li>
                )}
                {info.guide.laptops && (
                  <li>
                    <button type="button" className="key" onClick={() => host.openIssue(info.guide!.laptops!)}>{info.guide.laptops}</button> Laptop refresh.
                    {' '}Open quotes block Send for approval. The panel lists them.
                  </li>
                )}
                {rovo && (
                  <li>
                    Ask the Unlatch agent: “Why can’t I approve {info.guide.desks}?”
                    {' '}<button type="button" className="link-btn" onClick={() => host.openRovo(`Why can't I approve ${info.guide!.desks}?`)}>Ask it now</button>
                  </li>
                )}
                {variant === 'admin' && info.projectKey && (
                  <li>
                    The project page lists moves nobody on the team can make.
                    {' '}<button type="button" className="link-btn" onClick={() => host.openModule(MODULE_KEYS.project, info.projectKey)}>Open it</button>
                  </li>
                )}
              </ol>
              <p className="card-sub">Withdraw moves an item to Rejected, and nothing leaves Rejected, so try it last.</p>
            </div>
          )}
          {phase === 'creating' && <p className="running" role="status"><Spinner size="small" label="" /> {step ? STEP_TEXT[step] : 'Finishing…'}</p>}
          {phase === 'removing' ? (
            <p className="running" role="status"><Spinner size="small" label="" /> Removing {name}…</p>
          ) : (
            <div className="actions">
              {half && <Button appearance="primary" onClick={create}>Finish setting it up</Button>}
              <Button onClick={() => info.url && host.openPath(info.url)} isDisabled={!info.url}>Open practice project</Button>
              <Button appearance="subtle" onClick={() => setConfirm(true)}>Remove it</Button>
            </div>
          )}
        </>
      )}

      {error && <p className="inline-msg is-error msg-in" role="alert"><Icon name="error" /><span>{error}</span></p>}

      <ModalTransition>
        {confirm && (
          <Modal onClose={() => setConfirm(false)} width="small">
            <ModalHeader><ModalTitle appearance="danger">Remove the practice project?</ModalTitle></ModalHeader>
            <ModalBody>
              <p>{info.partial
                ? 'This deletes the practice workflows and scheme, the Finance approvers (practice) and Legal reviewers (practice) roles, and any statuses it created. Nothing else changes.'
                : `This deletes ${name}, its ${count} items, its workflows and scheme, the Finance approvers (practice) and Legal reviewers (practice) roles, and any statuses it created. Nothing else changes.`}</p>
            </ModalBody>
            <ModalFooter>
              <Button appearance="subtle" onClick={() => setConfirm(false)}>Cancel</Button>
              <Button appearance="danger" onClick={remove}>Remove</Button>
            </ModalFooter>
          </Modal>
        )}
      </ModalTransition>
    </section>
  );
}
