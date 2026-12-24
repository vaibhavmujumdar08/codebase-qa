import { useCallback, useEffect, useRef, useState } from 'react'
import { ask, fetchMap, fetchRepos, type AgentEvent, type Repo, type RepoMap } from './api'
import { splitCitations, type Citation } from './citations'
import { AskView, type Run } from './components/AskView'
import { Header } from './components/Header'
import { PATHS, type Page } from './pages'
import { HowItWorks } from './components/HowItWorks'
import { Home } from './components/Home'
import { canUseWebGL, useNarrow, useReducedMotion } from './hooks'

const freshRun = (question: string): Run => ({
  question, steps: [], hits: new Set(), opened: new Set(), draft: '', answer: null, found: true,
  unchecked: new Set(), error: null, queued: false, running: true, seconds: 0,
})

function apply(run: Run, event: AgentEvent): Run {
  switch (event.type) {
    case 'queued':
      return { ...run, queued: true }
    case 'search':
      return { ...run, steps: [...run.steps, event], hits: new Set([...run.hits, ...event.hits.map((h) => h.path)]), draft: '' }
    case 'read':
      return { ...run, steps: [...run.steps, event], opened: new Set([...run.opened, event.path]), draft: '' }
    case 'token':
      return { ...run, draft: run.draft + event.text }
    case 'done':
      return {
        ...run, running: false, answer: event.answer, found: event.found, seconds: Math.round(event.seconds),
        unchecked: new Set(event.unsupported.map((c) => c.replace('–', '-'))),
      }
    case 'error':
      return { ...run, running: false, error: { kind: event.kind, message: event.message } }
  }
}

const pageFromPath = (): Page => (location.pathname.startsWith(PATHS.how) ? 'how' : 'home')

export default function App() {
  const [page, setPage] = useState<Page>(pageFromPath)
  const [repos, setRepos] = useState<Repo[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [repo, setRepo] = useState<Repo | null>(null)
  const [maps, setMaps] = useState<Record<string, RepoMap>>({})
  const [question, setQuestion] = useState('')
  const [run, setRun] = useState<Run | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const [cite, setCite] = useState<Citation | null>(null)
  const abort = useRef<AbortController | null>(null)

  const narrow = useNarrow()
  const reducedMotion = useReducedMotion()
  const [webgl] = useState(canUseWebGL)
  const show3d = webgl && !narrow

  useEffect(() => {
    fetchRepos()
      .then((list) => {
        setRepos(list)
        setRepo((current) => current ?? list.find((r) => r.id === 'psf__requests') ?? list[0] ?? null)
      })
      .catch(() => setLoadError('Could not reach the server. Is it running?'))
  }, [])

  useEffect(() => {
    if (!repo || maps[repo.id] || !show3d) return
    fetchMap(repo.id).then((m) => setMaps((all) => ({ ...all, [repo.id]: m }))).catch(() => {})
  }, [repo, maps, show3d])

  // Count seconds while the agent works; the server sends the exact time at the end.
  useEffect(() => {
    if (!run?.running) return
    const timer = setInterval(() => setRun((r) => (r && r.running ? { ...r, seconds: r.seconds + 1 } : r)), 1000)
    return () => clearInterval(timer)
  }, [run?.running])

  const start = useCallback((q: string) => {
    if (!repo) return
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setQuestion(q)
    setFocus(null)
    setCite(null)
    setRun(freshRun(q))
    // Give the question screen its own history entry, so the browser's Back
    // button (and the back gesture on phones) returns home instead of leaving.
    if (history.state?.view !== 'ask') history.pushState({ view: 'ask' }, '')
    window.scrollTo({ top: 0 })
    ask(repo.id, q, (event) => {
      setRun((r) => (r ? apply(r, event) : r))
      if (event.type === 'read') setFocus(event.path)
      if (event.type === 'done' && event.found) {
        const first = splitCitations(event.answer).find((p) => p.kind === 'cite')
        if (first?.kind === 'cite') {
          setCite(first.cite)
          setFocus(first.cite.path)
        }
      }
    }, controller.signal).catch((error: unknown) => {
      if ((error as Error).name === 'AbortError') return
      setRun((r) => (r ? apply(r, { type: 'error', kind: 'server', message: 'The connection to the server was lost.' }) : r))
    })
  }, [repo])

  const stop = () => {
    abort.current?.abort()
    setRun((r) => (r ? { ...r, running: false, error: { kind: 'stopped', message: 'You stopped this question.' } } : r))
  }

  const reset = useCallback(() => {
    abort.current?.abort()
    setRun(null)
    setFocus(null)
    setCite(null)
  }, [])

  // Browser Back and Forward: show the page the address now names.
  useEffect(() => {
    const onPop = () => {
      reset()
      setPage(pageFromPath())
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [reset])

  const go = (target: Page) => {
    const leaving = run !== null || target !== page
    reset()
    if (leaving) history.pushState({ view: target }, '', PATHS[target])
    setPage(target)
    window.scrollTo({ top: 0 })
  }

  // The on-page Back button goes through history too, so the two stay in step.
  const back = () => (history.state?.view === 'ask' ? history.back() : go('home'))

  return (
    <div className="app">
      <Header current={run ? null : page} onNavigate={go} />
      {run && repo ? (
        <AskView
          repo={repo}
          map={maps[repo.id] ?? null}
          run={run}
          show3d={show3d}
          reducedMotion={reducedMotion}
          focus={focus}
          cite={cite}
          onCite={setCite}
          onFocus={setFocus}
          onStop={stop}
          onAsk={start}
          onBack={back}
          onEdit={() => { back(); setTimeout(() => document.getElementById('question')?.focus(), 0) }}
        />
      ) : page === 'how' ? (
        <HowItWorks />
      ) : (
        <Home
          repos={repos}
          repo={repo}
          map={repo ? maps[repo.id] ?? null : null}
          question={question}
          show3d={show3d}
          reducedMotion={reducedMotion}
          loadError={loadError}
          onRepo={(r) => { setRepo(r); setQuestion(''); setFocus(null); setCite(null) }}
          focus={focus}
          file={cite}
          onFile={setCite}
          onFocus={setFocus}
          onQuestion={setQuestion}
          onAsk={start}
          onAdded={(added) => {
            setRepos((list) => [...(list ?? []).filter((r) => r.id !== added.id), added].sort((a, b) => a.name.localeCompare(b.name)))
            setRepo(added)
            setQuestion('')
            setTimeout(() => document.getElementById('question')?.focus(), 0)
          }}
        />
      )}
    </div>
  )
}

