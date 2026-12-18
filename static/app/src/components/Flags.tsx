// Page-level success and error messages (@atlaskit/flag), auto-dismissed.

import { AutoDismissFlag, FlagGroup } from '@atlaskit/flag';
import { useCallback, useState } from 'react';
import { Icon } from './Glyphs';

export interface FlagItem { id: number; text: string; kind: 'success' | 'error' }

export function useFlagList() {
  const [flags, setFlags] = useState<FlagItem[]>([]);
  const add = useCallback((text: string, kind: 'success' | 'error' = 'success') => {
    setFlags((f) => [{ id: Date.now() + Math.random(), text, kind }, ...f]);
  }, []);
  const dismiss = useCallback((id: string | number) => setFlags((f) => f.filter((x) => x.id !== id)), []);
  return { flags, add, dismiss };
}

export function Flags({ flags, dismiss }: { flags: FlagItem[]; dismiss: (id: string | number) => void }) {
  return (
    <FlagGroup onDismissed={dismiss}>
      {flags.map((f) => (
        <AutoDismissFlag
          key={f.id}
          id={f.id}
          title={f.text}
          icon={<span className={f.kind === 'success' ? 'c-available' : 'c-hidden'}><Icon name={f.kind === 'success' ? 'check' : 'error'} /></span>}
        />
      ))}
    </FlagGroup>
  );
}
