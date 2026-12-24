import { useState, type FormEvent } from 'react'
import { addRepo, type IndexEvent, type Repo } from '../api'

type Status =
  | { kind: 'idle' }
  | { kind: 'working'; detail: string; done?: number; total?: number }
  | { kind: 'error'; message: string }

/** Paste a public GitHub link to index it and ask about it. */
export function AddRepo({ onAdded }: { onAdded: (repo: Repo) => void }) {
  const [url, setUrl] = useState('')
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const working = status.kind === 'working'

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!url.trim() || working) return
    setStatus({ kind: 'working', detail: 'Starting' })
    addRepo(url.trim(), (event: IndexEvent) => {
      if (event.type === 'progress') setStatus({ kind: 'working', detail: event.detail, done: event.done, total: event.total })
      else if (event.type === 'error') setStatus({ kind: 'error', message: event.message })
      else {
        setStatus({ kind: 'idle' })
        setUrl('')
        onAdded(event.repo)
      }
    }).catch(() => setStatus({ kind: 'error', message: 'The connection to the server was lost.' }))
  }

  return (
    <form className="add-repo" onSubmit={submit}>
      <label htmlFor="repo-url" className="muted small">Or add a public GitHub repository</label>
      <div className="ask-row">
        <input
          id="repo-url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://github.com/owner/name"
          maxLength={200}
          autoComplete="off"
          spellCheck={false}
          disabled={working}
        />
        <button type="submit" className="btn btn--ghost" disabled={working || !url.trim()}>
          {working ? 'Adding…' : 'Add'}
        </button>
      </div>
      <div aria-live="polite">
        {status.kind === 'working' && (
          <div className="add-progress">
            <span className="small">{status.detail}</span>
            {status.total ? (
              <progress max={status.total} value={status.done}>{status.done} of {status.total}</progress>
            ) : (
              <span className="bar" aria-hidden="true"><i /></span>
            )}
          </div>
        )}
        {status.kind === 'error' && <p className="error-text small">{status.message}</p>}
        {status.kind === 'idle' && (
          <p className="muted small">Python, JavaScript and TypeScript code, up to 3,000 pieces. Small repos take under a minute.</p>
        )}
      </div>
    </form>
  )
}
