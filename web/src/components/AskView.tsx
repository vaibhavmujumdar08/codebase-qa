import { lazy, Suspense, useState, type FormEvent } from 'react'
import type { Repo, RepoMap } from '../api'
import { citeKey, type Citation } from '../citations'
import { Answer } from './Answer'
import { CodePanel } from './CodePanel'
import { FileList } from './FileList'
import { Steps, type Step } from './Steps'

const StarMap = lazy(() => import('./StarMap'))

export type Run = {
  question: string
  steps: Step[]
  hits: Set<string>
  opened: Set<string>
  draft: string
  answer: string | null
  found: boolean
  unchecked: Set<string>
  error: { kind: string; message: string } | null
  queued: boolean
  running: boolean
  seconds: number
}

type Props = {
  repo: Repo
  map: RepoMap | null
  run: Run
  show3d: boolean
  reducedMotion: boolean
  focus: string | null
  cite: Citation | null
  onCite: (cite: Citation | null) => void
  onFocus: (path: string | null) => void
  onStop: () => void
  onAsk: (q: string) => void
  onEdit: () => void
  onBack: () => void
}

export function AskView({ repo, map, run, show3d, reducedMotion, focus, cite, onCite, onFocus, onStop, onAsk, onEdit, onBack }: Props) {
  const [next, setNext] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (next.trim().length >= 3) {
      onAsk(next.trim())
      setNext('')
    }
  }
  const pick = (path: string) => {
    onFocus(path)
    onCite({ path, start: 1, end: 1, label: path })
  }

  return (
    <>
      <div className="qbar">
        <button type="button" className="back" onClick={onBack}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M10 3 L5 8 L10 13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Back
        </button>
        <span className="repo-tag mono">{repo.name}</span>
        <h1 className="qtext">{run.question}</h1>
      </div>
      <main className="ask">
        <Steps steps={run.steps} running={run.running} writing={Boolean(run.draft)} seconds={run.seconds} onStop={onStop} />

        <section className="ask-center">
          {show3d ? (
            <div className="panel map-panel">
              <div className="map-caption small">
                <span className="legend">
                  <span><i className="swatch cyan-bg" /> search match</span>
                  <span><i className="swatch amber-bg" /> opened</span>
                  <span><i className="swatch star-bg" /> other files</span>
                </span>
                {focus && (
                  <button type="button" className="link-btn" onClick={() => onFocus(null)}>
                    Show whole repo
                  </button>
                )}
              </div>
              {map ? (
                <Suspense fallback={<div className="map map--loading">Drawing the map…</div>}>
                  <StarMap
                    map={map}
                    hits={run.hits}
                    opened={run.opened}
                    focus={focus}
                    active
                    reducedMotion={reducedMotion}
                    onPick={pick}
                    label={`Map of ${repo.name}. ${run.hits.size} files matched a search and ${run.opened.size} were opened. The same files are listed in the steps and answer.`}
                  />
                </Suspense>
              ) : (
                <div className="map map--loading">Drawing the map…</div>
              )}
            </div>
          ) : (
            <FileList hits={run.hits} opened={run.opened} onPick={pick} />
          )}
          {cite && <CodePanel key={citeKey(cite)} repo={repo.id} repoName={repo.name} cite={cite} onClose={() => onCite(null)} />}
        </section>

        <section className="panel answer" aria-label="Answer">
          <div className="panel-head">
            <h2>Answer</h2>
            {run.answer && run.found && (
              <span className={`badge ${run.unchecked.size ? 'badge--warn' : ''}`}>
                {run.unchecked.size ? `${run.unchecked.size} citation not checked` : 'Citations checked'}
              </span>
            )}
          </div>

          <div aria-live="polite">
            {run.queued && run.running && !run.steps.length && (
              <p className="muted">Another question is being answered. Yours starts as soon as it finishes.</p>
            )}
            {run.error && (
              <div className="notice">
                <strong>{run.error.kind === 'busy' ? 'The free limit is busy' : run.error.kind === 'limit' ? 'Question limit reached' : 'Something went wrong'}</strong>
                <p className="muted small">{run.error.message}</p>
                <button type="button" className="btn btn--ghost" onClick={() => onAsk(run.question)}>Try again</button>
              </div>
            )}
            {run.answer !== null && !run.found && (
              <div className="notice">
                <strong>No answer found</strong>
                <p className="muted small">The agent stopped after too many searches without finding code that answers this. Try naming a feature or a file.</p>
                <button type="button" className="btn btn--primary" onClick={onEdit}>Edit question</button>
              </div>
            )}
            {run.answer !== null && run.found && (
              <Answer text={run.answer} unchecked={run.unchecked} active={cite ? citeKey(cite) : null} onCite={(c) => { onCite(c); onFocus(c.path) }} />
            )}
            {run.answer === null && run.draft && (
              <div className="draft">
                <Answer text={run.draft} unchecked={new Set()} active={null} onCite={(c) => { onCite(c); onFocus(c.path) }} />
                <span className="caret" aria-hidden="true" />
              </div>
            )}
            {run.running && !run.draft && !run.error && (
              <div className="skeleton" aria-hidden="true"><i /><i /><i /></div>
            )}
          </div>

          {!run.running && (
            <form className="next" onSubmit={submit}>
              <label htmlFor="next" className="muted small">Ask another question about {repo.name}</label>
              <div className="ask-row">
                <input id="next" value={next} onChange={(e) => setNext(e.target.value)} maxLength={300} autoComplete="off" />
                <button type="submit" className="btn btn--primary" disabled={next.trim().length < 3}>Ask</button>
              </div>
              {run.answer && (
                <button type="button" className="btn btn--ghost" onClick={() => navigator.clipboard?.writeText(run.answer ?? '')}>
                  Copy answer
                </button>
              )}
            </form>
          )}
        </section>
      </main>
    </>
  )
}
