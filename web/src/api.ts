export type Repo = { id: string; name: string; files: number; chunks: number }
export type MapFile = { path: string; folder: string; lines: number; x: number; y: number; z: number; size: number }
export type MapFolder = { name: string; x: number; y: number; z: number; radius: number; files: number }
export type RepoMap = { folders: MapFolder[]; files: MapFile[] }
export type FileSlice = { path: string; start: number; end: number; total: number; lines: string[] }
export type Hit = { path: string; start: number; end: number; name: string }

export type AgentEvent =
  | { type: 'queued' }
  | { type: 'search'; query: string; hits: Hit[] }
  | { type: 'read'; path: string; start: number; end: number }
  | { type: 'token'; text: string }
  | { type: 'done'; answer: string; unsupported: string[]; found: boolean; seconds: number }
  | { type: 'error'; kind: string; message: string }

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`)
  return response.json() as Promise<T>
}

export const fetchRepos = () => getJson<Repo[]>('/api/repos')
export const fetchMap = (repo: string) => getJson<RepoMap>(`/api/repos/${repo}/map`)
export const fetchFile = (repo: string, path: string, start: number, end: number) =>
  getJson<FileSlice>(
    `/api/repos/${repo}/file?` + new URLSearchParams({ path, start: String(start), end: String(end) }),
  )

export type IndexEvent =
  | { type: 'progress'; stage: string; detail: string; done?: number; total?: number }
  | { type: 'done'; repo: Repo }
  | { type: 'error'; message: string }

/** Read a server-sent event stream, calling onEvent for each event. */
async function readEvents<T>(response: Response, onEvent: (event: T) => void): Promise<void> {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += value
    const blocks = buffer.split('\n\n')
    buffer = blocks.pop() ?? ''
    for (const block of blocks) {
      const line = block.split('\n').find((l) => l.startsWith('data: '))
      if (line) onEvent(JSON.parse(line.slice(6)) as T)
    }
  }
}

async function errorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const detail = (await response.json()).detail
    if (typeof detail === 'string') return detail
    if (Array.isArray(detail) && typeof detail[0]?.msg === 'string') return fallback
  } catch {
    /* keep the fallback */
  }
  return fallback
}

/** Index a public GitHub repo, reporting progress as it goes. */
export async function addRepo(url: string, onEvent: (event: IndexEvent) => void): Promise<void> {
  const response = await fetch('/api/repos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  })
  if (!response.ok || !response.body) {
    onEvent({ type: 'error', message: await errorMessage(response, 'Paste a link like https://github.com/owner/name') })
    return
  }
  await readEvents(response, onEvent)
}

/** Ask a question and call onEvent for each step the server streams back. */
export async function ask(
  repo: string,
  question: string,
  onEvent: (event: AgentEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const response = await fetch('/api/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ repo, question }),
    signal,
  })
  if (!response.ok || !response.body) {
    const message = await errorMessage(response, 'The server could not take the question.')
    onEvent({ type: 'error', kind: response.status === 429 ? 'limit' : 'server', message })
    return
  }
  await readEvents(response, onEvent)
}
