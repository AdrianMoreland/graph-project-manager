import type { TaskState } from '@gpm/model';
import { VERIFICATION_LABEL } from '../lib/labels.js';

/** The verification state of one task: symbol, word and a border style per state. */
export function VerificationBadge({ state }: { state: TaskState }) {
  const { text, symbol } = VERIFICATION_LABEL[state];
  return (
    <span className={`tag verification verification-${state}`}>
      <span aria-hidden="true">{symbol}</span> {text}
    </span>
  );
}
