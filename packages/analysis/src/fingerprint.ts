import { createHash } from 'node:crypto';

/** `hash(ruleId + sorted entity IDs)`: the same fact gets the same fingerprint on every scan. */
export function fingerprint(ruleId: string, parts: readonly string[]): string {
  return createHash('sha256')
    .update(`${ruleId}\0${[...parts].sort().join('\0')}`)
    .digest('hex')
    .slice(0, 16);
}
