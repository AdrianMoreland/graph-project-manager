import { describe, expect, it } from 'vitest';
import { main } from './main.js';
import { getVersion } from './version.js';

function run(argv: string[]) {
  let out = '';
  let err = '';
  const code = main(argv, {
    out: (t) => (out += t),
    err: (t) => (err += t),
  });
  return { code, out, err };
}

describe('gpm', () => {
  it('prints the package version for --version', () => {
    const { code, out } = run(['--version']);
    expect(code).toBe(0);
    expect(out).toBe(`${getVersion()}\n`);
    expect(out).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('prints usage with no arguments', () => {
    const { code, out } = run([]);
    expect(code).toBe(0);
    expect(out).toContain('Usage: gpm');
  });

  it('rejects unknown commands with exit code 2', () => {
    const { code, err } = run(['nope']);
    expect(code).toBe(2);
    expect(err).toContain('Unknown command: nope');
  });
});
