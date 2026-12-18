// The door glyphs and small icons from design/screens.html, drawn inline so CSS
// (state colour, --door-knock, the swing animation) reaches every path.

import type { DoorKind } from '../lib/rows';

interface DoorProps {
  kind: DoorKind;
  size?: 'sm' | 'lg' | 'xl';
  swinging?: boolean;
  className?: string;
}

export function Door({ kind, size = 'lg', swinging, className }: DoorProps) {
  const cls = ['door', `door-${size}`, swinging ? 'is-swinging' : '', className ?? ''].filter(Boolean).join(' ');
  return (
    <svg className={cls} viewBox="0 0 28 32" aria-hidden="true" focusable="false">
      {kind === 'available' && (
        <>
          <path d="M7 30V4h14v26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <path className="leaf" d="M7 3.6 14.4 7v19.6L7 30.4z" fill="currentColor" />
        </>
      )}
      {kind === 'hidden' && (
        <>
          <rect x="7" y="4" width="14" height="26" rx="1" fill="currentColor" />
          <path className="knock" d="M7 14.3h14M7 19.7h14" strokeWidth="1.3" />
          <path d="M2.6 17h22.8" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" />
        </>
      )}
      {kind === 'submit' && (
        <>
          <rect x="8" y="5" width="12" height="24" rx="1" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M11 11h6M11 15h6M11 19h3.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </>
      )}
      {kind === 'unknown' && (
        <>
          <rect x="8" y="5" width="12" height="24" rx="1" fill="none" stroke="currentColor" strokeWidth="1.8" strokeDasharray="3.2 2.4" />
          <path d="M11.6 13.2a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.5v.7" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="14" cy="21.4" r="1.15" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

type IconName = 'check' | 'cross' | 'chev' | 'jira' | 'calc' | 'warn' | 'info' | 'error' | 'unknown';

export function Icon({ name, className }: { name: IconName; className?: string }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <svg className={`ic ${className ?? ''}`} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {name === 'check' && <path d="m3.5 8.4 2.9 2.9 6.1-6.6" {...p} strokeWidth={1.8} />}
      {name === 'cross' && <path d="m4.5 4.5 7 7m0-7-7 7" {...p} strokeWidth={1.8} />}
      {name === 'chev' && <path className="chev" d="m4.5 6.5 3.5 3.5 3.5-3.5" {...p} />}
      {name === 'jira' && (
        <>
          <path d="M8 1.8 14.2 8 8 14.2 1.8 8z" {...p} strokeWidth={1.5} />
          <path d="m5.6 8 1.7 1.7L10.6 6.4" {...p} strokeWidth={1.5} />
        </>
      )}
      {name === 'calc' && (
        <>
          <circle cx="8" cy="8" r="6" {...p} strokeWidth={1.5} />
          <path d="M8 4.8V8l2.2 1.4" {...p} strokeWidth={1.5} />
        </>
      )}
      {name === 'warn' && (
        <>
          <path d="M8 2 14.5 13.5h-13z" {...p} strokeWidth={1.5} />
          <path d="M8 6.5v3.2" {...p} strokeWidth={1.5} />
          <circle cx="8" cy="11.6" r=".9" fill="currentColor" />
        </>
      )}
      {name === 'info' && (
        <>
          <circle cx="8" cy="8" r="6.2" {...p} strokeWidth={1.5} />
          <path d="M8 7.2v4" {...p} strokeWidth={1.5} />
          <circle cx="8" cy="4.9" r=".9" fill="currentColor" />
        </>
      )}
      {name === 'error' && (
        <>
          <circle cx="8" cy="8" r="6.2" fill="currentColor" />
          <path className="knock" d="M8 4.6v4.2" strokeWidth="1.6" strokeLinecap="round" />
          <circle className="knock-fill" cx="8" cy="11.1" r="1" />
        </>
      )}
      {name === 'unknown' && (
        <>
          <circle cx="8" cy="8" r="6.2" {...p} strokeWidth={1.5} strokeDasharray="2.4 1.8" />
          <path d="M6.4 6.6a1.7 1.7 0 1 1 2.3 1.6c-.5.2-.7.5-.7 1v.3" {...p} strokeWidth={1.4} />
          <circle cx="8" cy="11.3" r=".8" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

/** The Unlatch mark. Light surfaces use the pine tile; dark surfaces the cream tile. */
export function Logo({ size = 24, dark }: { size?: number; dark?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect width="24" height="24" rx="5.5" fill={dark ? '#EFE6D2' : '#1E4D43'} />
      <path d="M14.6 11.2v3.9a2.7 2.7 0 0 0 5.4 0v-3.9" fill="none" stroke={dark ? '#1E4D43' : '#F6F0E2'} strokeWidth="2.3" strokeLinecap="round" />
      <path d="M6.2 15.4 16.6 7.2" fill="none" stroke={dark ? '#94600F' : '#E2AE48'} strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="6.2" cy="15.4" r="2.5" fill={dark ? '#1E4D43' : '#F6F0E2'} />
    </svg>
  );
}
