import { useEffect, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { fetchDoc } from '../api.js';

type DocState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; content: string }
  | { kind: 'error'; message: string };

/** A linked document, fetched and rendered when the panel is first opened. */
export function DocPanel({ path }: { path: string }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<DocState>({ kind: 'idle' });

  useEffect(() => {
    if (!open || state.kind !== 'idle') return;
    setState({ kind: 'loading' });
    fetchDoc(path)
      .then((doc) => setState({ kind: 'ready', content: doc.content }))
      .catch((error: unknown) =>
        setState({ kind: 'error', message: error instanceof Error ? error.message : 'Failed' }),
      );
  }, [open, path, state.kind]);

  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <code>{path}</code>
      </summary>
      {state.kind === 'loading' && <p role="status">Loading {path}…</p>}
      {state.kind === 'error' && (
        <p role="alert">
          Cannot load {path}: {state.message}
        </p>
      )}
      {state.kind === 'ready' && (
        <article className="doc">
          <Markdown
            remarkPlugins={[remarkGfm]}
            components={{
              // Relative links inside documents do not resolve in the viewer; keep only web links.
              a: ({ href, children }) =>
                href && /^https?:\/\//.test(href) ? (
                  <a href={href} target="_blank" rel="noreferrer noopener">
                    {children}
                  </a>
                ) : (
                  <span>{children}</span>
                ),
            }}
          >
            {state.content}
          </Markdown>
        </article>
      )}
    </details>
  );
}
