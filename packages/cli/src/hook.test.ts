import { describe, expect, it } from 'vitest';
import { hookBlock, withBlock, withoutBlock } from './hook.js';

const block = hookBlock('/usr/bin/node', '/opt/gpm/index.js');

describe('withBlock', () => {
  it('puts the block before a final exit, so it runs in a hook that ends with exit 0', () => {
    const existing = '#!/bin/sh\nnode other-tool.mjs\nexit 0\n';
    expect(withBlock(existing, block)).toBe(`#!/bin/sh\nnode other-tool.mjs\n${block}exit 0\n`);
  });

  it('keeps a hook without a final exit as it was and appends the block', () => {
    const existing = '#!/bin/sh\nnode other-tool.mjs\n';
    expect(withBlock(existing, block)).toBe(`#!/bin/sh\nnode other-tool.mjs\n${block}`);
  });

  it('leaves an exit inside an if alone and only moves before the last top-level exit', () => {
    const existing = '#!/bin/sh\nif [ -z "$X" ]; then\n  exit 0\nfi\nrun\nexit $?\n';
    expect(withBlock(existing, block)).toBe(
      `#!/bin/sh\nif [ -z "$X" ]; then\n  exit 0\nfi\nrun\n${block}exit $?\n`,
    );
  });

  it('reinstalling replaces the block in place, and uninstalling restores the original hook', () => {
    const existing = '#!/bin/sh\nnode other-tool.mjs\nexit 0\n';
    const once = withBlock(existing, block);
    expect(withBlock(once, block)).toBe(once);
    expect(withoutBlock(once)).toBe(existing);
  });
});
