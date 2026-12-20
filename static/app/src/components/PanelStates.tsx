import SectionMessage, { SectionMessageAction } from '@atlaskit/section-message';
import { useState } from 'react';
import type { ApiError } from '../api/types';
import { copyText, detailsText, plainCause } from '../lib/errors';
import { Door } from './Glyphs';

const WIDTHS = [36, 40, 40, 40, 40];
const ROWS = ['82%', '70%', '76%'];

/** Skeleton shaped like the strip and three rows. */
export function PanelSkeleton({ line = 'Reading this item’s workflow…' }: { line?: string }) {
  return (
    <>
      <section className="strip is-loading" aria-hidden="true">
        <div className="strip-from"><span className="sk sk-w34" /><span className="sk sk-w130" /></div>
        <div className="doors cols-5">
          {WIDTHS.map((w, i) => (
            <div className="door-btn" key={i}><span className="sk sk-door" /><span className={`sk sk-w${w}`} /></div>
          ))}
        </div>
      </section>
      <p className="loading-line" role="status">{line}</p>
      <div className="moves" aria-hidden="true">
        {ROWS.map((w, i) => (
          <div className="sk-row" key={i}>
            <span className="sk sk-glyph" />
            <div><span className="sk sk-p46" /><span className={`sk sk-p${w.replace('%', '')}`} /></div>
          </div>
        ))}
      </div>
    </>
  );
}

export function PanelEmpty({ statusName, onPractice }: { statusName: string; onPractice?: () => void }) {
  return (
    <div className="empty">
      <div className="empty-art"><Door kind="available" size="xl" /></div>
      <h3>No moves out of {statusName}</h3>
      <p>This item is in a status its workflow doesn’t leave, so there’s nothing to unlock.</p>
      {onPractice && (
        <p className="sub">
          Want to see Unlatch on a real approval flow?{' '}
          <button type="button" className="link-btn" onClick={onPractice}>Open the practice project</button>
        </p>
      )}
    </div>
  );
}

export function PanelError({ error, where, onRetry }: { error: ApiError; where: string; onRetry: () => void }) {
  const [copied, setCopied] = useState<'idle' | 'ok' | 'fail'>('idle');
  const { cause } = plainCause(error);
  return (
    <div role="alert">
      <SectionMessage
        appearance="error"
        title="Unlatch couldn’t read this item’s workflow"
        actions={[
          <SectionMessageAction key="retry" onClick={onRetry}>Try again</SectionMessageAction>,
          <SectionMessageAction key="copy" onClick={async () => setCopied((await copyText(detailsText(error, where))) ? 'ok' : 'fail')}>
            Copy details
          </SectionMessageAction>,
        ]}
      >
        <p>{cause.charAt(0).toUpperCase() + cause.slice(1)}. Ask your Jira admin to check Unlatch’s access.</p>
      </SectionMessage>
      <p className="vh" role="status">{copied === 'ok' ? 'Details copied' : copied === 'fail' ? 'Copy failed' : ''}</p>
      {copied !== 'idle' && (
        <p className="helper" aria-hidden="true">{copied === 'ok' ? 'Details copied.' : 'Your browser blocked copying. Select the text above instead.'}</p>
      )}
    </div>
  );
}
