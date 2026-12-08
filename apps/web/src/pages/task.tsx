import type {
  CheckEvidence,
  ExploreEntity,
  RoadmapResponse,
  VerificationView,
  VerifySpec,
} from '@gpm/model';
import { Link, useParams } from '@tanstack/react-router';
import { DocPanel } from '../components/doc-panel.js';
import { VerificationBadge } from '../components/verification-badge.js';
import { indexRoadmap, type RoadmapIndex } from '../lib/index-roadmap.js';
import { useExploreIndex } from '../explore-index.js';
import { Inline } from '../lib/inline.js';
import { LinkedInline } from '../lib/linked-inline.js';
import { MILESTONE_STATUS_LABEL, taskStateLabel } from '../lib/labels.js';
import { indexVerification } from '../lib/verification.js';
import { useRoadmap } from '../roadmap-context.js';

function TaskRef({ id, index }: { id: string; index: RoadmapIndex }) {
  const task = index.tasks.get(id);
  if (!task) return null;
  return (
    <>
      <Link to="/tasks/$taskId" params={{ taskId: id }}>
        <strong>{id}</strong> <Inline text={task.title} />
      </Link>
      <span className="tag">{taskStateLabel(task)}</span>
    </>
  );
}

/** One dependency: a task, a whole milestone, an open decision, or something that does not exist. */
function RefRow({ id, index }: { id: string; index: RoadmapIndex }) {
  if (index.tasks.has(id)) return <TaskRef id={id} index={index} />;
  const milestone = index.milestones.get(id);
  if (milestone) {
    const done = milestone.tasks.filter((t) => t.status !== 'dropped').every((t) => t.done);
    return (
      <>
        <strong>{id}</strong> <Inline text={milestone.title} /> (whole milestone)
        <span className="tag">{done ? MILESTONE_STATUS_LABEL.done : 'Not done'}</span>
      </>
    );
  }
  const decision = index.decisions.get(id);
  if (decision) {
    return (
      <>
        <strong>{id}</strong> <Inline text={decision.title} />
        <span className="tag">{decision.done ? 'Decided' : 'Open decision'}</span>
      </>
    );
  }
  return (
    <>
      <strong>{id}</strong>
      <span className="tag">Unknown reference</span>
    </>
  );
}

function checkText(spec: VerifySpec, entities: readonly ExploreEntity[]) {
  switch (spec.kind) {
    case 'cmd':
      return (
        <>
          command exits 0: <code>{spec.command}</code>
        </>
      );
    case 'file':
      return (
        <>
          file exists: <LinkedInline text={`\`${spec.path}\``} entities={entities} />
        </>
      );
    case 'finding-absent':
      return (
        <>
          no finding for rule <code>{spec.ruleId}</code>
        </>
      );
    case 'check':
      return <>the analysis check passes</>;
  }
}

const RESULT_TEXT = { passed: 'passed', failed: 'failed', skipped: 'skipped (cannot run yet)' };

/** The latest recorded run of one check, or why there is none. */
function CheckResultView({ evidence }: { evidence: CheckEvidence }) {
  const { result, fresh } = evidence;
  if (!result) return <p className="muted">Never run.</p>;
  return (
    <div className="check-result">
      <p>
        Last run {RESULT_TEXT[result.status]}
        {result.timedOut ? ' (timed out)' : ''}
        {result.exitCode !== null ? `, exit code ${result.exitCode}` : ''}, {result.durationMs} ms,{' '}
        <time dateTime={result.at}>{result.at.replace('T', ' ').slice(0, 16)} UTC</time>.{' '}
        {fresh ? (
          <span>Ran against the current commit and working tree.</span>
        ) : (
          <strong>Out of date: the commit or working tree has changed since this run.</strong>
        )}
      </p>
      {result.outputTail ? (
        <details>
          <summary>Output</summary>
          <pre>{result.outputTail}</pre>
        </details>
      ) : null}
    </div>
  );
}

function sourceNote(view: VerificationView) {
  if (view.source === 'missing') {
    return (
      <>
        No results yet. Run them with <code>gpm verify</code>.
      </>
    );
  }
  if (view.source === 'invalid') {
    return (
      <>
        The results file cannot be used: {view.reason ?? 'unknown reason'}. Run{' '}
        <code>gpm verify</code> again.
      </>
    );
  }
  return (
    <>
      Results recorded by <code>gpm verify</code>; the viewer never runs them.
    </>
  );
}

/** Pure view of one task; the page below supplies the data and the ID from the route. */
export function TaskView({ data, taskId }: { data: RoadmapResponse; taskId: string }) {
  const index = indexRoadmap(data);
  const task = index.tasks.get(taskId);
  const explore = useExploreIndex();
  const entities: readonly ExploreEntity[] =
    explore.kind === 'ready' && explore.index.state === 'ready' ? explore.index.entities : [];

  if (!task) {
    return (
      <>
        <h1>Task not found</h1>
        <p>
          There is no task <code>{taskId}</code> in <code>{data.file}</code>.
        </p>
        <p>
          <Link to="/">Back to the roadmap</Link>
        </p>
      </>
    );
  }

  const milestone = index.milestones.get(task.milestoneId);
  const verification = indexVerification(data).get(task.id);
  const dependents = index.dependents.get(task.id) ?? [];
  const holding = data.roadmap.decisions.filter(
    (d) => !d.done && (d.blocks.includes(task.id) || d.blocks.includes(task.milestoneId)),
  );

  return (
    <>
      <p>
        <Link to="/">← Roadmap</Link>
      </p>
      <h1>
        {task.id} <LinkedInline text={task.title} entities={entities} />
      </h1>
      <p>
        <span className="tag">{taskStateLabel(task)}</span>
        {verification ? <VerificationBadge state={verification.state} /> : null}
        {task.priority ? <span className="tag">{task.priority}</span> : null}
        {task.size ? <span className="tag">size {task.size}</span> : null}
        {milestone ? (
          <span className="tag">
            {milestone.id} <Inline text={milestone.title} />
          </span>
        ) : null}
      </p>
      <p className="note">
        Source: line {task.line} of {data.file}
      </p>

      {task.status === 'blocked' && (
        <p className="callout" role="note">
          Blocked: {task.blocked ?? 'no reason given'}
        </p>
      )}
      {holding.length > 0 && (
        <p className="callout" role="note">
          Held by open decision {holding.map((d) => d.id).join(', ')}.
        </p>
      )}

      <section aria-labelledby="accept">
        <h2 id="accept">Acceptance criteria</h2>
        <p>
          {task.accept ? <LinkedInline text={task.accept} entities={entities} /> : 'None written.'}
        </p>
      </section>

      <section aria-labelledby="checks">
        <h2 id="checks">Verification checks</h2>
        {task.verify.length === 0 ? (
          <p>None. This task can only be declared done, not verified.</p>
        ) : (
          <>
            <p className="note">{sourceNote(data.verification)}</p>
            <ul>
              {task.verify.map((spec, i) => {
                const evidence = verification?.checks[i];
                return (
                  <li key={i}>
                    {checkText(spec, entities)}
                    {evidence?.result ? (
                      <span className="tag">{evidence.result.status}</span>
                    ) : null}
                    {evidence ? <CheckResultView evidence={evidence} /> : null}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>

      <section aria-labelledby="depends">
        <h2 id="depends">Depends on</h2>
        {task.depends.length === 0 ? (
          <p>Nothing.</p>
        ) : (
          <ul>
            {task.depends.map((id) => (
              <li key={id}>
                <RefRow id={id} index={index} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="dependents">
        <h2 id="dependents">Needed by</h2>
        {dependents.length === 0 ? (
          <p>No task depends on this one.</p>
        ) : (
          <ul>
            {dependents.map((id) => (
              <li key={id}>
                <TaskRef id={id} index={index} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="docs">
        <h2 id="docs">Linked documents</h2>
        {task.docs.length === 0 ? (
          <p>None.</p>
        ) : (
          task.docs.map((path) => <DocPanel key={path} path={path} />)
        )}
      </section>
    </>
  );
}

export function TaskPage() {
  const { taskId } = useParams({ from: '/tasks/$taskId' });
  return <TaskView data={useRoadmap().data} taskId={taskId} />;
}
