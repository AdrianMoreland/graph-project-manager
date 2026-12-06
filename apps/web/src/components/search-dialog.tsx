import { useNavigate } from '@tanstack/react-router';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useExploreIndex } from '../explore-index.js';
import { buildSearchItems, searchItems, type SearchItem, type SearchKind } from '../lib/search.js';
import { useRoadmap } from '../roadmap-context.js';

const KIND_LABEL: Record<SearchKind, string> = {
  package: 'Package',
  file: 'File',
  finding: 'Finding',
  task: 'Task',
  other: 'Entity',
};

/** ⌘K / Ctrl+K search over packages, files, findings and tasks. Keyboard first: arrows, Enter, Escape. */
export function SearchDialog({ onClose }: { onClose: () => void }) {
  const { data } = useRoadmap();
  const state = useExploreIndex();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  const items = useMemo(
    () => buildSearchItems(data, state.kind === 'ready' ? state.index : undefined),
    [data, state],
  );
  const results = useMemo(() => searchItems(items, query), [items, query]);

  useEffect(() => {
    input.current?.focus();
  }, []);

  const open = (item: SearchItem) => {
    onClose();
    if (item.kind === 'task') void navigate({ to: '/tasks/$taskId', params: { taskId: item.id } });
    else void navigate({ to: '/explore', search: { id: item.id } });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      const item = results[active];
      if (item) {
        e.preventDefault();
        open(item);
      }
    }
  };

  const optionId = (i: number) => `${listId}-${i}`;
  return (
    <div className="search-backdrop" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        className="search"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls={listId}
          aria-activedescendant={results[active] ? optionId(active) : undefined}
          aria-label="Search packages, files, findings and tasks"
          placeholder="Search packages, files, findings, tasks…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
        />
        {state.kind === 'ready' && state.index.state === 'not-run' && (
          <p className="note">
            No scan yet: only roadmap tasks are searchable. Run <code>gpm scan</code> to add
            packages, files and findings.
          </p>
        )}
        {state.kind === 'error' && (
          <p className="note">Code search is unavailable ({state.message}); tasks still work.</p>
        )}
        <ul id={listId} role="listbox" aria-label="Results" className="plain search-results">
          {results.map((item, i) => (
            <li
              key={`${item.kind}:${item.id}`}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onClick={() => open(item)}
            >
              <span className="tag">{KIND_LABEL[item.kind]}</span> {item.label}
              <span className="muted"> {item.detail}</span>
            </li>
          ))}
        </ul>
        {query.trim() !== '' && results.length === 0 && <p className="note">No matches.</p>}
      </div>
    </div>
  );
}
