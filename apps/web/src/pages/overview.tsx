import type { RoadmapResponse } from '@gpm/model';
import { Link } from '@tanstack/react-router';
import { AnalysisPanel } from '../components/analysis-panel.js';
import { indexRoadmap } from '../lib/index-roadmap.js';
import { Inline } from '../lib/inline.js';
import { MILESTONE_STATUS_LABEL, taskStateLabel } from '../lib/labels.js';
import { useRoadmap } from '../roadmap-context.js';

function TaskLink({ id, title }: { id: string; title?: string | undefined }) {
  return (
    <Link to="/tasks/$taskId" params={{ taskId: id }}>
      <strong>{id}</strong>
      {title ? (
        <>
          {' '}
          <Inline text={title} />
        </>
      ) : null}
    </Link>
  );
}

/** Pure view of a roadmap response; the page below supplies it from context. */
export function OverviewView({ data }: { data: RoadmapResponse }) {
  const { overview, roadmap, lint } = data;
  const index = indexRoadmap(data);
  const current = overview.currentMilestoneId
    ? index.milestones.get(overview.currentMilestoneId)
    : undefined;
  const currentProgress = overview.milestones.find((m) => m.id === overview.currentMilestoneId);
  const errors = lint.filter((i) => i.severity === 'error').length;
  const warnings = lint.length - errors;

  return (
    <>
      <h1>Roadmap</h1>
      <p className="note">
        Progress shown here is <em>declared</em> (checkboxes in <code>{data.file}</code>). Verified
        progress arrives with <code>gpm verify</code>.
      </p>

      {lint.length > 0 && (
        <section aria-labelledby="issues" className="callout">
          <h2 id="issues">
            {errors} error{errors === 1 ? '' : 's'}, {warnings} warning{warnings === 1 ? '' : 's'}{' '}
            in {data.file}
          </h2>
          <ul>
            {lint.map((i, n) => (
              <li key={n}>
                line {i.line}: {i.severity} <code>{i.code}</code> {i.message}
              </li>
            ))}
          </ul>
        </section>
      )}

      {roadmap.milestones.length === 0 ? (
        <p className="callout" role="note">
          No milestones were found in <code>{data.file}</code>. Expected a{' '}
          <code>## Milestones</code> section with <code>### M&lt;n&gt;: Title</code> headings; see
          the problems above, if any.
        </p>
      ) : (
        <>
          <section aria-labelledby="current">
            <h2 id="current">Current milestone</h2>
            {current && currentProgress ? (
              <>
                <p>
                  <strong>{current.id}</strong> <Inline text={current.title} />
                  {current.stage ? <span className="tag">{current.stage}</span> : null}
                </p>
                <p>
                  <progress
                    value={currentProgress.done}
                    max={currentProgress.total}
                    aria-label={`${current.id} progress`}
                  />{' '}
                  {currentProgress.done} of {currentProgress.total} tasks done (declared)
                </p>
                {current.delivers ? (
                  <p>
                    <Inline text={current.delivers} />
                  </p>
                ) : null}
              </>
            ) : (
              <p>Every task is done (declared).</p>
            )}
          </section>

          <section aria-labelledby="next">
            <h2 id="next">Next actionable tasks</h2>
            {overview.next.length === 0 ? (
              <p>Nothing is ready: every open task is blocked or waiting on a dependency.</p>
            ) : (
              <ol>
                {overview.next.map((id) => {
                  const task = index.tasks.get(id);
                  return (
                    <li key={id}>
                      <TaskLink id={id} title={task?.title} />
                      {task?.priority ? <span className="tag">{task.priority}</span> : null}
                      {task?.size ? <span className="tag">size {task.size}</span> : null}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          <section aria-labelledby="blocked">
            <h2 id="blocked">Blocked</h2>
            {overview.blockers.length === 0 ? (
              <p>No blockers.</p>
            ) : (
              <ul>
                {overview.blockers.map((b) => (
                  <li key={b.taskId}>
                    <TaskLink id={b.taskId} title={index.tasks.get(b.taskId)?.title} />:{' '}
                    <Inline text={b.reason} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="decisions">
            <h2 id="decisions">Open decisions</h2>
            {overview.openDecisions.length === 0 ? (
              <p>None.</p>
            ) : (
              <ul>
                {overview.openDecisions.map((id) => {
                  const d = index.decisions.get(id);
                  return (
                    <li key={id}>
                      <strong>{id}</strong> {d ? <Inline text={d.title} /> : null}
                      {d && d.blocks.length > 0 ? (
                        <span className="muted"> (blocks {d.blocks.join(', ')})</span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section aria-labelledby="milestones">
            <h2 id="milestones">Milestones</h2>
            <ul className="plain">
              {roadmap.milestones.map((m) => {
                const p = overview.milestones.find((x) => x.id === m.id);
                return (
                  <li key={m.id}>
                    <details open={m.id === overview.currentMilestoneId}>
                      <summary>
                        <strong>{m.id}</strong> <Inline text={m.title} />
                        <span className="tag">{p ? MILESTONE_STATUS_LABEL[p.status] : ''}</span>
                        {p ? (
                          <span className="muted">
                            {' '}
                            {p.done}/{p.total}
                          </span>
                        ) : null}
                        {m.detail === 'outline' ? <span className="tag">outline</span> : null}
                      </summary>
                      <ul>
                        {m.tasks.map((t) => (
                          <li key={t.id}>
                            <TaskLink id={t.id} title={t.title} />
                            <span className="tag">{taskStateLabel(t)}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </>
  );
}

export function OverviewPage() {
  return (
    <>
      <OverviewView data={useRoadmap().data} />
      <AnalysisPanel />
    </>
  );
}
