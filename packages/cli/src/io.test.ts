import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { exitQuietlyOnBrokenPipe } from './io.js';

const brokenPipe = () => Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });

describe('exitQuietlyOnBrokenPipe', () => {
  it('ends the process with exit code 0 when the reader closes the pipe (gpm diff | head)', () => {
    const stream = new EventEmitter();
    const exits: number[] = [];
    exitQuietlyOnBrokenPipe(stream, (code) => exits.push(code));
    stream.emit('error', brokenPipe());
    expect(exits).toEqual([0]);
  });

  it('rethrows any other write error', () => {
    const stream = new EventEmitter();
    exitQuietlyOnBrokenPipe(stream, () => undefined);
    const disk = Object.assign(new Error('no space'), { code: 'ENOSPC' });
    expect(() => stream.emit('error', disk)).toThrow('no space');
  });
});
