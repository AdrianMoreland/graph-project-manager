import { describe, expect, it } from 'vitest';
import { daysBetween, suppressionsFile } from './suppressions.js';

const entry = (overrides: Record<string, unknown> = {}) => ({
  fingerprint: 'fp1',
  ruleId: 'cycle',
  reason: 'migration in progress',
  by: 'Adrian',
  since: '2026-12-06',
  expires: '2027-03-06',
  ...overrides,
});
const parse = (suppressions: unknown[]) =>
  suppressionsFile.safeParse({ schemaVersion: 1, suppressions });

describe('suppressionsFile', () => {
  it('accepts an entry with a reason and an expiry within a year', () => {
    expect(parse([entry()]).success).toBe(true);
    expect(parse([entry({ expires: '2027-12-06' })]).success).toBe(true);
  });

  it('requires an expiry', () => {
    const noExpiry: Record<string, unknown> = entry();
    delete noExpiry.expires;
    expect(parse([noExpiry]).success).toBe(false);
  });

  it('refuses an expiry more than 365 days after since, or not after it', () => {
    expect(parse([entry({ expires: '2027-12-07' })]).success).toBe(false);
    expect(parse([entry({ expires: '2026-12-06' })]).success).toBe(false);
  });

  it('refuses dates that are not real days and blank reasons', () => {
    expect(parse([entry({ expires: '2027-02-30' })]).success).toBe(false);
    expect(parse([entry({ reason: '  ' })]).success).toBe(false);
  });

  it('refuses the same fingerprint twice', () => {
    expect(parse([entry(), entry()]).success).toBe(false);
  });
});

describe('daysBetween', () => {
  it('counts calendar days', () => {
    expect(daysBetween('2026-12-06', '2027-12-06')).toBe(365);
    expect(daysBetween('2026-12-06', '2026-12-06')).toBe(0);
  });
});
