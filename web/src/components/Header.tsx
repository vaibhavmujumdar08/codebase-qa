import type { MouseEvent } from 'react'
import { PATHS, type Page } from '../pages'

export function Logo() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <path d="M5 16 L11 6 L17 14" stroke="var(--amber)" strokeWidth="1.2" fill="none" />
      <circle cx="5" cy="16" r="2.5" fill="var(--cyan)" />
      <circle cx="11" cy="6" r="2" fill="var(--star)" />
      <circle cx="17" cy="14" r="3" fill="var(--amber)" />
    </svg>
  )
}

type Props = { current: Page | null; onNavigate: (page: Page) => void }

export function Header({ current, onNavigate }: Props) {
  // Real links, so they can be opened in a new tab, but handled in the page.
  const link = (page: Page) => ({
    href: PATHS[page],
    'aria-current': current === page ? ('page' as const) : undefined,
    onClick: (e: MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
      e.preventDefault()
      onNavigate(page)
    },
  })
  return (
    <header className="header">
      <a className="brand" {...link('home')} aria-current={undefined}>
        <Logo />
        <span>Codebase Q&amp;A</span>
      </a>
      <nav aria-label="Main">
        <a className="nav-link" {...link('home')}>Ask</a>
        <a className="nav-link" {...link('how')}>How it works</a>
        <a className="nav-link" href="https://github.com/vaibhavmujumdar08/codebase-qa" target="_blank" rel="noreferrer">
          GitHub
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2 H10 V8 M10 2 L3 9" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
          <span className="sr"> (opens in a new tab)</span>
        </a>
      </nav>
    </header>
  )
}
