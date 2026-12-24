import { useEffect, useState } from 'react'
import { fetchFile, type FileSlice } from '../api'
import type { Citation } from '../citations'

type Props = { repo: string; repoName: string; cite: Citation; onClose: () => void }

export function CodePanel({ repo, repoName, cite, onClose }: Props) {
  const [slice, setSlice] = useState<FileSlice | null>(null)
  const [error, setError] = useState('')
  const whole = cite.end === 0
  useEffect(() => {
    let live = true
    fetchFile(repo, cite.path, whole ? 1 : Math.max(1, cite.start - 4), whole ? 400 : cite.end + 4)
      .then((s) => live && setSlice(s))
      .catch(() => live && setError('This file could not be loaded.'))
    return () => {
      live = false
    }
  }, [repo, cite.path, cite.start, cite.end, whole])

  const github = `https://github.com/${repoName}/blob/HEAD/${cite.path}` + (whole ? '' : `#L${cite.start}-L${cite.end}`)
  return (
    <section className="code-panel" aria-label={`Code from ${cite.path}`}>
      <div className="code-head">
        <span className="mono">
          {cite.path}{' '}
          {whole ? (
            slice && <span className="muted">{slice.total} lines</span>
          ) : (
            <span className="amber">{cite.start}–{cite.end}</span>
          )}
        </span>
        <div className="row">
          <a href={github} target="_blank" rel="noreferrer">Open on GitHub</a>
          <button type="button" className="icon-btn" aria-label="Close code" onClick={onClose}>×</button>
        </div>
      </div>
      <div className="code-body">
        {error && <p className="muted small pad">{error}</p>}
        {!slice && !error && <p className="muted small pad">Loading…</p>}
        {slice && slice.lines.length === 0 && <p className="muted small pad">These lines are past the end of the file.</p>}
        {slice?.lines.map((line, i) => {
          const n = slice.start + i
          const hot = !whole && n >= cite.start && n <= cite.end
          return (
            <div key={n} className={`code-line${hot ? ' code-line--hot' : ''}`}>
              <span className="code-num">{n}</span>
              <span className="code-src">{line || ' '}</span>
            </div>
          )
        })}
        {slice && whole && slice.total > slice.end && (
          <p className="muted small pad">Showing the first {slice.end} of {slice.total} lines. Open it on GitHub to see the rest.</p>
        )}
      </div>
    </section>
  )
}
