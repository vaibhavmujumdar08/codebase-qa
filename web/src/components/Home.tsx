import { lazy, Suspense, type FormEvent } from 'react'
import type { Repo, RepoMap } from '../api'
import { EXAMPLES } from '../examples'
import { AddRepo } from './AddRepo'

const StarMap = lazy(() => import('./StarMap'))

type Props = {
  repos: Repo[] | null
  repo: Repo | null
  map: RepoMap | null
  question: string
  show3d: boolean
  reducedMotion: boolean
  loadError: string
  onRepo: (repo: Repo) => void
  onQuestion: (q: string) => void
  onAsk: (q: string) => void
  onAdded: (repo: Repo) => void
}

export function Home({ repos, repo, map, question, show3d, reducedMotion, loadError, onRepo, onQuestion, onAsk, onAdded }: Props) {
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (question.trim().length >= 3) onAsk(question.trim())
  }
  return (
    <>
      <main className="home">
        <section className="home-left">
          <div>
            <h1>Ask a question about a codebase.</h1>
            <p className="lede">Watch the agent search the code, then read an answer that cites the exact files and lines.</p>
          </div>

          <div className="field">
            <div className="label" id="pick">1 · Pick a repository</div>
            {loadError && <p className="error-text">{loadError}</p>}
            {!repos && !loadError && <p className="muted small">Loading repositories…</p>}
            <div className="repo-cards" role="group" aria-labelledby="pick">
              {repos?.map((r) => (
                <button key={r.id} type="button" aria-pressed={repo?.id === r.id} className="repo-card" onClick={() => onRepo(r)}>
                  <span className="repo-top">
                    <span className="mono">{r.name}</span>
                    {repo?.id === r.id && <span className="cyan small">Selected</span>}
                  </span>
                  <span className="muted small">
                    {r.files} files · {r.chunks.toLocaleString()} pieces of code
                  </span>
                </button>
              ))}
            </div>
            <AddRepo onAdded={onAdded} />
          </div>

          <form className="field" onSubmit={submit}>
            <label className="label" htmlFor="question">2 · Ask in plain English</label>
            <div className="ask-row">
              <input
                id="question"
                value={question}
                onChange={(e) => onQuestion(e.target.value)}
                placeholder={repo ? EXAMPLES[repo.id]?.[0] ?? 'Ask about this repository' : 'Pick a repository first'}
                maxLength={300}
                autoComplete="off"
                disabled={!repo}
              />
              <button type="submit" className="btn btn--primary" disabled={!repo || question.trim().length < 3}>
                Ask
              </button>
            </div>
            {repo && EXAMPLES[repo.id] && (
              <div className="examples">
                <span className="muted small">Try:</span>
                {EXAMPLES[repo.id].map((q) => (
                  <button key={q} type="button" className="chip" onClick={() => onAsk(q)}>
                    {q}
                  </button>
                ))}
              </div>
            )}
          </form>
        </section>

        {show3d && (
          <section className="panel home-map">
            <div className="map-caption muted small">
              <span>{repo ? `${repo.name}, as a star map` : 'Star map'}</span>
              <span>Drag to turn · scroll to zoom</span>
            </div>
            {map ? (
              <Suspense fallback={<div className="map map--loading">Drawing the map…</div>}>
                <StarMap map={map} reducedMotion={reducedMotion} label={`${repo?.name ?? 'The repository'} drawn as stars: one per file, grouped by folder.`} />
              </Suspense>
            ) : (
              <div className="map map--loading">Drawing the map…</div>
            )}
            <div className="map-caption muted small">
              <span>Each star is a file</span>
              <span>Bigger star = more code</span>
              <span>Grouped by folder</span>
            </div>
          </section>
        )}
      </main>
      <footer className="facts">
        <div><strong>Search by meaning</strong><span className="muted small">Finds the right code in the top 6 results for 88% of 40 test questions.</span></div>
        <div><strong>Cited answers</strong><span className="muted small">Every claim links to the lines it came from, and citations are checked.</span></div>
        <div><strong>Open source</strong><span className="muted small">Python, LangChain, Pinecone and Gemini.</span></div>
      </footer>
    </>
  )
}
