#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { exitQuietlyOnBrokenPipe } from './io.js';
import { main } from './main.js';

exitQuietlyOnBrokenPipe(process.stdout, (code) => process.exit(code));

process.exitCode = await main(process.argv.slice(2), {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
  cwd: () => process.cwd(),
  ...(process.argv[1] ? { cliPath: process.argv[1] } : {}),
  readFile: (path) => readFileSync(path, 'utf8'),
  fileExists: (path) => existsSync(path),
  waitForExit: () =>
    new Promise<void>((done) => {
      process.once('SIGINT', done);
      process.once('SIGTERM', done);
    }),
});
