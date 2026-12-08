import type {
  ExploreDetail,
  ExploreEntity,
  ExploreFinding,
  ExploreIndex,
  McpSnapshotInfo,
} from '@gpm/model';
import { Link, useSearch } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { fetchExploreDetail } from '../api.js';
import { EgoPanel } from '../components/ego-panel.js';
import { useExploreIndex } from '../explore-index.js';
import { openEntity, type ExploreSearch } from '../lib/explore-search.js';
import { namesIn, resolveEntity } from '../lib/task-entities.js';
import { useRoadmap } from '../roadmap-context.js';

const STATUS_ORDER = { new: 0, expired: 1, baselined: 2, suppressed: 3 } as const;

/** A link to another entity or finding: it carries the graph controls and adds this page to the trail. */
function EntityLink({ id, label }: { id: string; label?: string }) {
  const search = useSearch({ from: '/explore' });
  return (
    <Link to="/explore" search={openEntity(search, id)}>
      <code>{label ?? id}</code>
    </Link>
  );
}

function plainName(id: string): string {
  return id.replace(/^(file|pkg|find):/, '');
}

/** The path taken: Explore, the entities visited before this one, and this one. */
function Breadcrumbs({ search, current }: { search: ExploreSearch; current: string }) {
  const trail = search.trail ?? [];
  if (trail.length === 0) return null;
  return (
    <nav aria-label="Breadcrumb" className="crumbs">
      <ol className="plain">
        <li>
          <Link to="/explore" search={{}}>
            Explore
          </Link>
        </li>
        {trail.map((id, i) => {
          const back: ExploreSearch = { id };
          if (search.depth) back.depth = search.depth;
          if (search.dir) back.dir = search.dir;
          if (search.blast) back.blast = true;
          if (i > 0) back.trail = trail.slice(0, i);
          return (
            <li key={`${i}:${id}`}>
              <Link to="/explore" search={back}>
                {plainName(id)}
              </Link>
            </li>
          );
        })}
        <li aria-current="page">{plainName(current)}</li>
      </ol>
    </nav>
  );
}

function SnapshotNote({ info }: { info: McpSnapshotInfo }) {
  return (
    <>
      <p className="note">
        Last scan of commit <code>{info.commit.slice(0, 7)}</code>
        {info.dirty ? ' with uncommitted changes' : ''}. Press <kbd>Ctrl</kbd>+<kbd>K</kbd> (
        <kbd>⌘</kbd>+<kbd>K</kbd> on a Mac) to search.
      </p>
      {info.stale && (
        <p role="status" className="callout">
          {info.changedFiles.length === 1 ? 'A file has' : 'Files have'} changed since the scan (
          {info.changedFiles.slice(0, 3).join(', ')}
          {info.changedFiles.length > 3 ? ', …' : ''}). Run <code>gpm scan</code> to refresh.
        </p>
      )}
    </>
  );
}

function FindingRow({ f }: { f: ExploreFinding }) {
  const search = useSearch({ from: '/explore' });
  return (
    <li>
      <span className="tag">{f.status}</span> <span className="tag">{f.severity}</span>{' '}
      <Link to="/explore" search={openEntity(search, f.id)}>
        {f.title}
      </Link>{' '}
      <span className="muted">{f.ruleId}</span>
    </li>
  );
}

function sortFindings(findings: readonly ExploreFinding[]): ExploreFinding[] {
  return [...findings].sort(
    (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.title.localeCompare(b.title),
  );
}

function Summary({ index }: { index: ExploreIndexReady }) {
  const counts = new Map<string, number>();
  for (const e of index.entities) counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
  const packages = index.entities.filter((e) => e.type === 'package');
  return (
    <>
      <SnapshotNote info={index.snapshot} />
      <h2>In the snapshot</h2>
      <ul className="plain">
        {[...counts].map(([type, n]) => (
          <li key={type}>
            {n} {type}
          </li>
        ))}
      </ul>
      <h2>Packages</h2>
      <ul className="plain">
        {packages.map((p) => (
          <li key={p.id}>
            <EntityLink id={p.id} label={p.label} />
          </li>
        ))}
      </ul>
      <h2>Findings ({index.findings.length})</h2>
      {index.findings.length === 0 ? (
        <p>No findings.</p>
      ) : (
        <ul className="plain">
          {sortFindings(index.findings).map((f) => (
            <FindingRow key={f.id} f={f} />
          ))}
        </ul>
      )}
    </>
  );
}

function lines(e: { startLine: number; endLine: number }): string {
  return e.endLine > e.startLine ? `${e.startLine}-${e.endLine}` : `${e.startLine}`;
}

/** A finding: its evidence as file and lines, and the graph around the first entity it names with its imports marked. */
function FindingView({
  f,
  entities,
  search,
}: {
  f: ExploreFinding;
  entities: ExploreIndexReady['entities'];
  search: ExploreSearch;
}) {
  const known = new Set(entities.map((e) => e.id));
  const named = [...f.affected, ...f.evidence.map((e) => `file:${e.file}`)].filter((id) =>
    known.has(id),
  );
  const focus = named[0];
  return (
    <>
      <Breadcrumbs search={search} current={f.id} />
      <h1>{f.title}</h1>
      <p>
        <span className="tag">{f.status}</span> <span className="tag">{f.severity}</span>{' '}
        <span className="tag">{f.confidence}</span> <code>{f.ruleId}</code>
      </p>
      {f.suppression && (
        <p className="note">
          Suppressed until {f.suppression.expires}: {f.suppression.reason}
        </p>
      )}
      <p>{f.explanation}</p>
      <h2>Recommendation</h2>
      <p>{f.recommendation}</p>
      <h2>How to check it</h2>
      <p>{f.validation}</p>
      <h2>Affected</h2>
      <ul className="plain">
        {f.affected.map((id) => (
          <li key={id}>
            <EntityLink id={id} />
          </li>
        ))}
      </ul>
      {focus ? <EgoPanel id={focus} search={search} marked={new Set(named)} /> : null}
      <h2>Evidence</h2>
      <ul className="plain">
        {f.evidence.map((e, i) => (
          <li key={i}>
            <EntityLink id={`file:${e.file}`} label={`${e.file}:${lines(e)}`} />
            {e.text ? (
              <>
                {' '}
                <code className="muted">{e.text}</code>
              </>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

type ExploreIndexReady = Extract<ExploreIndex, { state: 'ready' }>;

type DetailState =
  | { kind: 'loading' }
  | { kind: 'ready'; detail: ExploreDetail }
  | { kind: 'error'; message: string };

function EdgeList({ detail, direction }: { detail: ExploreDetail; direction: 'out' | 'in' }) {
  const edges = detail.edges.filter((e) => e.direction === direction);
  if (edges.length === 0) return <p className="muted">None.</p>;
  return (
    <ul className="plain">
      {edges.map((e) => {
        const other = direction === 'out' ? e.to : e.from;
        const where = e.evidence[0];
        return (
          <li key={`${e.id}:${direction}`}>
            <EntityLink id={other} label={other.startsWith('file:') ? other.slice(5) : other} />{' '}
            <span className="tag">{e.type}</span>
            {e.typeOnly ? <span className="tag">type only</span> : null}
            {where ? (
              // The evidence is in the importing file: this one for "uses", the other for "used by".
              <span className="muted"> line {where.startLine}</span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Roadmap tasks that name this entity in their title, accept text or `verify: file` path. */
function TaskList({ entityId, entities }: { entityId: string; entities: ExploreEntity[] }) {
  const { index } = useRoadmap();
  const tasks = [...index.tasks.values()].filter((t) =>
    namesIn(t).some((name) => resolveEntity(name, entities)?.id === entityId),
  );
  return (
    <>
      <h2>Roadmap tasks ({tasks.length})</h2>
      {tasks.length === 0 ? (
        <p className="muted">None name this.</p>
      ) : (
        <ul className="plain">
          {tasks.map((t) => (
            <li key={t.id}>
              <Link to="/tasks/$taskId" params={{ taskId: t.id }}>
                <strong>{t.id}</strong> {t.title}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function EntityView({
  id,
  search,
  entities,
}: {
  id: string;
  search: ExploreSearch;
  entities: ExploreEntity[];
}) {
  const [state, setState] = useState<DetailState>({ kind: 'loading' });
  useEffect(() => {
    const abort = new AbortController();
    setState({ kind: 'loading' });
    fetchExploreDetail(id, abort.signal)
      .then((detail) => setState({ kind: 'ready', detail }))
      .catch((error: unknown) => {
        if (abort.signal.aborted) return;
        setState({
          kind: 'error',
          message: error instanceof Error ? error.message : 'Unknown error',
        });
      });
    return () => abort.abort();
  }, [id]);

  if (state.kind === 'loading') return <p role="status">Loading {id}…</p>;
  if (state.kind === 'error')
    return (
      <p role="alert" className="callout">
        Cannot show <code>{id}</code>: {state.message}.
      </p>
    );
  const { detail } = state;
  const uses = detail.edges.filter((e) => e.direction === 'out').length;
  const usedBy = detail.edges.length - uses;
  return (
    <>
      <Breadcrumbs search={search} current={id} />
      <h1>{detail.entity.label}</h1>
      <p>
        <span className="tag">{detail.entity.type}</span> <code>{detail.entity.id}</code>
        {detail.entity.package && detail.entity.package !== detail.entity.id ? (
          <>
            {' '}
            in <EntityLink id={detail.entity.package} />
          </>
        ) : null}
      </p>
      <SnapshotNote info={detail.snapshot} />
      <EgoPanel id={detail.entity.id} search={search} />
      <h2>Findings ({detail.findings.length})</h2>
      {detail.findings.length === 0 ? (
        <p className="muted">None.</p>
      ) : (
        <ul className="plain">
          {sortFindings(detail.findings).map((f) => (
            <FindingRow key={f.id} f={f} />
          ))}
        </ul>
      )}
      <TaskList entityId={detail.entity.id} entities={entities} />
      <h2>Uses ({uses})</h2>
      <EdgeList detail={detail} direction="out" />
      <h2>Used by ({usedBy})</h2>
      <EdgeList detail={detail} direction="in" />
    </>
  );
}

/** The code explorer: a summary of the last scan, or one entity or finding (`?id=`). */
export function ExplorePage() {
  const search = useSearch({ from: '/explore' });
  const { id } = search;
  const state = useExploreIndex();

  if (state.kind === 'loading') return <p role="status">Loading the last scan…</p>;
  if (state.kind === 'error')
    return (
      <p role="alert" className="callout">
        Cannot load the last scan: {state.message}.
      </p>
    );
  if (state.index.state === 'not-run')
    return (
      <>
        <h1>Explore</h1>
        <p>
          This repository has not been scanned yet. Run <code>gpm scan</code>, then reload this
          page.
        </p>
      </>
    );
  if (id === undefined)
    return (
      <>
        <h1>Explore</h1>
        <Summary index={state.index} />
      </>
    );
  if (id.startsWith('find:')) {
    const finding = state.index.findings.find((f) => f.id === id);
    return finding ? (
      <FindingView f={finding} entities={state.index.entities} search={search} />
    ) : (
      <p role="alert" className="callout">
        The finding <code>{id}</code> is not in the last scan.
      </p>
    );
  }
  return <EntityView id={id} search={search} entities={state.index.entities} />;
}
