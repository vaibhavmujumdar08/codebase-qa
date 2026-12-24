import { Fragment, type ReactNode } from 'react'
import { citeKey, splitCitations, type Citation } from '../citations'

type Props = {
  text: string
  unchecked: Set<string>
  active: string | null
  onCite: (cite: Citation) => void
}

/** Render the agent's answer: paragraphs, lists, code blocks, **bold**,
 *  `code` and clickable citations. Plain text only, never raw HTML. */
export function Answer({ text, unchecked, active, onCite }: Props) {
  const inline = (line: string): ReactNode[] =>
    splitCitations(line).flatMap((piece, i) => {
      if (piece.kind === 'cite') {
        const key = citeKey(piece.cite)
        const bad = unchecked.has(key)
        return [
          <button
            key={i}
            type="button"
            className={`cite${bad ? ' cite--bad' : ''}${active === key ? ' cite--active' : ''}`}
            title={`${piece.cite.path}, lines ${piece.cite.start}–${piece.cite.end}${bad ? ' (not checked)' : ''}`}
            onClick={() => onCite(piece.cite)}
          >
            {piece.cite.label}
            {bad && <span className="sr"> (not checked)</span>}
          </button>,
        ]
      }
      return piece.text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, j) => {
        if (part.startsWith('**') && part.endsWith('**')) return <strong key={`${i}-${j}`}>{part.slice(2, -2)}</strong>
        if (part.startsWith('`') && part.endsWith('`') && part.length > 1) return <code key={`${i}-${j}`}>{part.slice(1, -1)}</code>
        return <Fragment key={`${i}-${j}`}>{part}</Fragment>
      })
    })

  const blocks: ReactNode[] = []
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.trim().startsWith('```')) {
      const code: string[] = []
      for (i++; i < lines.length && !lines[i].trim().startsWith('```'); i++) code.push(lines[i])
      blocks.push(<pre key={i} className="answer-code">{code.join('\n')}</pre>)
    } else if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line)
      const items: string[] = []
      for (; i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i]); i++)
        items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, ''))
      i--
      const List = ordered ? 'ol' : 'ul'
      blocks.push(<List key={i}>{items.map((item, j) => <li key={j}>{inline(item)}</li>)}</List>)
    } else if (/^#{1,6}\s/.test(line)) {
      blocks.push(<p key={i} className="answer-heading">{inline(line.replace(/^#+\s/, ''))}</p>)
    } else if (line.trim()) {
      blocks.push(<p key={i}>{inline(line)}</p>)
    }
  }
  return <div className="answer-text">{blocks}</div>
}
