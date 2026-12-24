import { useEffect, useState } from 'react'
import { fetchFile, type FileSlice } from '../api'
import type { Citation } from '../citations'

type Props = { repo: string; repoName: string; cite: Citation; onClose: () => void }

export function CodePanel({ repo, repoName, cite, onClose }: Props) {
  const [slice, setSlice] = useState<FileSlice | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    fetchFile(repo, cite.path, Math.max(1, cite.start - 4), cite.end + 4)
      .then((s) => live && setSlice(s))
      .catch(() => live && setError('This file could not be loaded.'))
    return () => {
      live = false
    }
  }, [repo, cite.path, cite.start, cite.end])

  const github = `https://github.com/${repoName}/blob/HEAD/${cite.path}#L${cite.start}-L${cite.end}`
  return (
    <section className="code-panel" aria-label={`Code from ${cite.path}`}>
      <div className="code-head">
        <span className="mono">
          {cite.path} <span className="amber">{cite.start}–{cite.end}</span>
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
          const hot = n >= cite.start && n <= cite.end
          return (
            <div key={n} className={`code-line${hot ? ' code-line--hot' : ''}`}>
              <span className="code-num">{n}</span>
              <span className="code-src">{line || ' '}</span>
            </div>
          )
        })}
      </div>
    </section>
  )
}
