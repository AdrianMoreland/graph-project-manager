import { clipText } from './html.js';

export interface ExcerptLine {
  n: number;
  text: string;
  /** The line the evidence points at. */
  hit: boolean;
}

export interface Excerpt {
  file: string;
  line: number;
  lines: ExcerptLine[];
  /**
   * `ok`: read from the file as scanned. `changed`: the file differs from the scan, so the lines
   * shown may not match the evidence. `missing`: the file is gone.
   */
  status: 'ok' | 'changed' | 'missing';
}

export const excerptKey = (file: string, line: number) => `${file}:${line}`;

/** A few lines around an evidence line. Pure: the caller reads the file and decides `changed`. */
export function makeExcerpt(
  file: string,
  content: string | undefined,
  line: number,
  changed: boolean,
  context = 2,
): Excerpt {
  if (content === undefined) return { file, line, lines: [], status: 'missing' };
  const all = content.split(/\r?\n/);
  const from = Math.max(1, line - context);
  const to = Math.min(all.length, line + context);
  const lines: ExcerptLine[] = [];
  for (let n = from; n <= to; n++) {
    lines.push({
      n,
      text: clipText((all[n - 1] ?? '').replace(/\t/g, '  '), 160),
      hit: n === line,
    });
  }
  return { file, line, lines, status: changed ? 'changed' : 'ok' };
}
