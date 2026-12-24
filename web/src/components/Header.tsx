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

export function Header({ onHome }: { onHome: () => void }) {
  return (
    <header className="header">
      <button type="button" className="brand" onClick={onHome}>
        <Logo />
        <span>Codebase Q&amp;A</span>
      </button>
      <nav>
        <a href="https://github.com/vaibhavmujumdar08/codebase-qa">GitHub</a>
      </nav>
    </header>
  )
}
