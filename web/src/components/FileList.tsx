type Props = { hits: Set<string>; opened: Set<string>; onPick: (path: string) => void }

/** The phone and no-3D view of the map: just the files the agent touched. */
export function FileList({ hits, opened, onPick }: Props) {
  const files = [...new Set([...opened, ...hits])]
  return (
    <section className="panel" aria-label="Files the agent looked at">
      <h2 className="small-head">Files the agent looked at</h2>
      {files.length === 0 && <p className="muted small">None yet.</p>}
      <ul className="file-list">
        {files.map((path) => (
          <li key={path}>
            <button type="button" onClick={() => onPick(path)}>
              <span className={`mono ${opened.has(path) ? 'amber' : 'cyan'}`}>{path.split('/').pop()}</span>
              <span className="muted small">{opened.has(path) ? 'opened' : 'match'}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
