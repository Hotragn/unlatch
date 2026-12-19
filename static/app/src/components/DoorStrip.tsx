// The door strip: the current status, one door per outgoing move, and a caption.
// One Tab stop: arrow keys, Home and End move between doors (roving tabindex).
// Native focusgroup is not used yet: Chrome 156 rejected the token set we tried.

import Lozenge from '@atlaskit/lozenge';
import { useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { IssueVerdict, MoveVerdict, StatusInfo } from '@engine/types';
import { doorKind, stateWords } from '../lib/rows';
import { stripLabel } from '../lib/labels';
import { Door } from './Glyphs';
import { ConfidenceTag } from './Confidence';


export function StatusLozenge({ status }: { status: StatusInfo }) {
  const appearance = status.category === 'done' ? 'success' : status.category === 'new' ? 'default' : 'inprogress';
  return <Lozenge appearance={appearance}>{status.name}</Lozenge>;
}

interface Props {
  verdict: IssueVerdict;
  moves: MoveVerdict[];
  caption: string;
  current?: string | null;
  swinging?: string | null;
  /** Called with the transition id. `byKeyboard` asks the row to take focus. */
  onSelect?: (transitionId: string, byKeyboard: boolean) => void;
}

export function DoorStrip({ verdict, moves, caption, current, swinging, onSelect }: Props) {
  const [activeRaw, setActive] = useState(0);
  // After a move the strip can have fewer doors; keep one of them reachable with Tab.
  const active = Math.min(activeRaw, Math.max(moves.length - 1, 0));
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const label = stripLabel(verdict);
  const cols = Math.min(Math.max(moves.length, 1), 5);
  const gridClass = useMemo(() => `doors cols-${cols}`, [cols]);
  const interactive = !!onSelect;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!interactive) return;
    const n = moves.length;
    let next = -1;
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    if (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) next = (active + 1) % n;
    else if (e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) next = (active - 1 + n) % n;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    if (next < 0) return;
    e.preventDefault();
    setActive(next);
    refs.current[next]?.focus();
  };

  return (
    <section className="strip" aria-label={`Moves from ${verdict.status.name}`}>
      <div className="strip-from">
        <span>From</span>
        <StatusLozenge status={verdict.status} />
      </div>
      <div
        className={gridClass}
        role={interactive ? 'toolbar' : 'list'}
        aria-label={`Moves from ${verdict.status.name}`}
        onKeyDown={onKeyDown}
      >
        {moves.map((m, i) => {
          const kind = swinging === m.transitionId ? 'available' : doorKind(m);
          const cls = `door-btn s-${kind}${interactive ? '' : ' is-static'}`;
          const name = `${m.name}: ${stateWords(m)}`;
          if (!interactive) {
            return (
              <div key={m.transitionId} className={cls} role="listitem" aria-label={name}>
                <Door kind={kind} />
                <span className="door-label" aria-hidden="true">{m.name}</span>
              </div>
            );
          }
          return (
            <button
              key={m.transitionId}
              ref={(el) => { refs.current[i] = el; }}
              type="button"
              className={cls}
              aria-label={name}
              aria-current={current === m.transitionId ? 'true' : undefined}
              tabIndex={i === active ? 0 : -1}
              onFocus={() => setActive(i)}
              onClick={(e: MouseEvent<HTMLButtonElement>) => onSelect?.(m.transitionId, e.detail === 0)}
            >
              <Door kind={kind} swinging={swinging === m.transitionId} />
              <span className="door-label" aria-hidden="true">{m.name}</span>
            </button>
          );
        })}
      </div>
      <p className="strip-caption">
        <span>{caption}</span>
        <ConfidenceTag kind={label.kind} text={label.text} />
      </p>
    </section>
  );
}
