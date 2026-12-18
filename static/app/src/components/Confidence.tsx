import type { LabelKind } from '../lib/labels';
import { Icon } from './Glyphs';

/** "Verified by Jira" (Jira mark), "Computed from your rules" (clock), "Jira disagrees" (warning). */
export function ConfidenceTag({ kind, text }: { kind: LabelKind; text: string }) {
  const icon = kind === 'computed' ? 'calc' : kind === 'disagrees' ? 'warn' : 'jira';
  return (
    <span className={`conf${kind === 'disagrees' ? ' conf-warn' : ''}`}>
      <Icon name={icon} />
      {text}
    </span>
  );
}
