import { describe, expect, it } from 'vitest';
import { gpmConfig, validateBoundaries } from './config.js';

const base = { groups: { web: ['apps/web'], model: ['packages/model'] } };

describe('gpmConfig', () => {
  it('accepts an empty config and fills the defaults', () => {
    expect(gpmConfig.parse({})).toEqual({ exclude: [] });
  });

  it('accepts all three rule kinds', () => {
    const parsed = gpmConfig.parse({
      boundaries: {
        ...base,
        rules: [
          { kind: 'forbid', from: 'web', to: ['model'], reason: 'why' },
          { kind: 'allow-only', from: 'model', to: [] },
          {
            kind: 'public-api',
            entries: { '@gpm/model': ['packages/model/src/index.ts'] },
            severity: 'warning',
          },
        ],
      },
    });
    expect(parsed.boundaries?.rules).toHaveLength(3);
  });

  it('keeps keys it does not know yet', () => {
    expect((gpmConfig.parse({ future: 1 }) as Record<string, unknown>)['future']).toBe(1);
  });

  it.each([
    [
      'unknown rule kind',
      { boundaries: { ...base, rules: [{ kind: 'allow-all', from: 'web', to: [] }] } },
    ],
    [
      'forbid without targets',
      { boundaries: { ...base, rules: [{ kind: 'forbid', from: 'web', to: [] }] } },
    ],
    ['group without paths', { boundaries: { groups: { web: [] } } }],
    [
      'bad severity',
      {
        boundaries: {
          ...base,
          rules: [{ kind: 'forbid', from: 'web', to: ['model'], severity: 'info' }],
        },
      },
    ],
    ['exclude not a list', { exclude: 'packages/b' }],
  ])('rejects %s', (_label, config) => {
    expect(gpmConfig.safeParse(config).success).toBe(false);
  });
});

describe('validateBoundaries', () => {
  it('passes a consistent config', () => {
    const b = gpmConfig.parse({
      boundaries: { ...base, rules: [{ kind: 'forbid', from: 'web', to: ['model'] }] },
    }).boundaries;
    expect(b && validateBoundaries(b)).toEqual([]);
  });

  it('names every group a rule mentions that does not exist, with the rule position', () => {
    const b = gpmConfig.parse({
      boundaries: {
        ...base,
        rules: [
          { kind: 'forbid', from: 'web', to: ['model', 'ghost'] },
          { kind: 'allow-only', from: 'nope', to: [] },
          { kind: 'public-api' },
        ],
      },
    }).boundaries;
    const problems = b ? validateBoundaries(b) : [];
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('boundaries.rules[0] (forbid) names the group "ghost"');
    expect(problems[1]).toContain('boundaries.rules[1] (allow-only) names the group "nope"');
  });
});

describe('contracts mapping', () => {
  it('accepts a model map and defaults it to empty', () => {
    expect(gpmConfig.parse({ contracts: { models: { aSchema: 'A' } } }).contracts?.models).toEqual({
      aSchema: 'A',
    });
    expect(gpmConfig.parse({ contracts: {} }).contracts?.models).toEqual({});
    expect(gpmConfig.safeParse({ contracts: { models: { aSchema: '' } } }).success).toBe(false);
  });
});
