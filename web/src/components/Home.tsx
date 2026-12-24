import { lazy, Suspense, type FormEvent } from 'react'
import type { Repo, RepoMap } from '../api'
import { fileView, type Citation } from '../citations'
import { CodePanel } from './CodePanel'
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
  focus: string | null
  file: Citation | null
  onFile: (file: Citation | null) => void
  onFocus: (path: string | null) => void
}

export function Home({ repos, repo, map, question, show3d, reducedMotion, loadError, onRepo, onQuestion, onAsk, onAdded, focus, file, onFile, onFocus }: Props) {
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (question.trim().length >= 3) onAsk(question.trim())
  }
  return (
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
                  <span className="mono" title={r.name}>{r.name}</span>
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
            {focus ? (
              <button type="button" className="link-btn" onClick={() => { onFocus(null); onFile(null) }}>Show whole repo</button>
            ) : (
              <span>Click a star to read the file · drag to turn</span>
            )}
          </div>
          {map ? (
            <Suspense fallback={<div className="map map--loading">Drawing the map…</div>}>
              <StarMap
                map={map}
                focus={focus}
                reducedMotion={reducedMotion}
                onPick={(path) => { onFocus(path); onFile(fileView(path)) }}
                label={`${repo?.name ?? 'The repository'} drawn as stars: one per file, grouped by folder. Click a star to read the file.`}
              />
            </Suspense>
          ) : (
            <div className="map map--loading">Drawing the map…</div>
          )}
          <div className="map-caption muted small">
            <span>Each star is a file</span>
            <span>Bigger star = more code</span>
            <span>Grouped by folder</span>
          </div>
          {repo && file && (
            <CodePanel key={file.path} repo={repo.id} repoName={repo.name} cite={file} onClose={() => { onFile(null); onFocus(null) }} />
          )}
        </section>
      )}
    </main>
  )
}
