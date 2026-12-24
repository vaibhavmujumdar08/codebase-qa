import type { AgentEvent } from '../api'

export type Step = Extract<AgentEvent, { type: 'search' } | { type: 'read' }>

type Props = { steps: Step[]; running: boolean; writing: boolean; seconds: number; onStop: () => void }

export function Steps({ steps, running, writing, seconds, onStop }: Props) {
  const searches = steps.filter((s) => s.type === 'search').length
  const reads = steps.length - searches
  return (
    <aside className="panel steps" aria-label="What the agent is doing">
      <div className="panel-head">
        <h2>{running ? 'What the agent is doing' : 'How it got there'}</h2>
        <span className="muted">{seconds} s</span>
      </div>
      {!running && (
        <p className="muted small">
          {searches} {searches === 1 ? 'search' : 'searches'} · {reads} {reads === 1 ? 'file' : 'files'} opened
        </p>
      )}
      <ol className="step-list" aria-live="polite">
        {steps.map((step, i) => (
          <li key={i}>
            <span className="dot dot--done" aria-hidden="true">✓</span>
            <div>
              <div>{step.type === 'search' ? 'Searched the code' : 'Opened a file'}</div>
              <div className="mono muted small">
                {step.type === 'search'
                  ? `“${step.query}” · ${step.hits.length} matches`
                  : `${step.path.split('/').pop()}, lines ${step.start}–${step.end}`}
              </div>
            </div>
          </li>
        ))}
        {running && (
          <li>
            <span className="dot dot--now" aria-hidden="true" />
            <div>{writing ? 'Writing the answer' : steps.length ? 'Thinking' : 'Starting'}</div>
          </li>
        )}
      </ol>
      {running && (
        <button type="button" className="btn btn--ghost wide" onClick={onStop}>
          Stop
        </button>
      )}
    </aside>
  )
}
