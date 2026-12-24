export type Citation = { path: string; start: number; end: number; label: string }
export type Piece = { kind: 'text'; text: string } | { kind: 'cite'; cite: Citation }

const REF = /([\w@./+()[\]-]*[\w)\]]\.\w+):(\d+)(?:-(\d+))?/
const GROUP = /\[([^[\]\n]*?\.\w+:\d+[^[\]\n]*)\]/g

/** Split answer text into plain text and [path:start-end] citations.
 *  Handles groups like [a.py:1-3, 40-45, b.py:9], where a bare range reuses
 *  the previous file. */
export function splitCitations(text: string): Piece[] {
  const pieces: Piece[] = []
  let last = 0
  for (const match of text.matchAll(GROUP)) {
    const cites: Citation[] = []
    let path = ''
    for (const part of match[1].split(',').map((p) => p.trim())) {
      const ref = part.match(REF)
      const bare = part.match(/^(\d+)(?:-(\d+))?$/)
      if (ref) {
        path = ref[1]
        cites.push(make(path, ref[2], ref[3]))
      } else if (bare && path) {
        cites.push(make(path, bare[1], bare[2]))
      }
    }
    if (!cites.length) continue
    if (match.index > last) pieces.push({ kind: 'text', text: text.slice(last, match.index) })
    for (const cite of cites) pieces.push({ kind: 'cite', cite })
    last = match.index + match[0].length
  }
  if (last < text.length) pieces.push({ kind: 'text', text: text.slice(last) })
  return pieces
}

function make(path: string, start: string, end?: string): Citation {
  const s = Number(start)
  const e = Number(end ?? start)
  const base = path.split('/').pop() ?? path
  return { path, start: s, end: e, label: `${base}:${s}${e !== s ? `–${e}` : ''}` }
}

/** Open a whole file, not a cited range: end 0 means "from the top". */
export function fileView(path: string): Citation {
  return { path, start: 1, end: 0, label: path.split('/').pop() ?? path }
}

export const citeKey = (c: { path: string; start: number; end: number }) =>
  `${c.path}:${c.start}${c.end !== c.start ? `-${c.end}` : ''}`
