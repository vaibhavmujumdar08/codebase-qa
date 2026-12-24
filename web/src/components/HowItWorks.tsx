const STEPS = [
  {
    title: 'Split',
    text: 'The repository is downloaded and split along its structure, so each piece is one whole function or class rather than a fixed number of lines.',
  },
  {
    title: 'Search',
    text: 'Each piece is embedded in Pinecone, so code can be found by what it does, even when your question uses different words from the code.',
  },
  {
    title: 'Answer',
    text: 'A Gemini agent searches, opens files when it needs more context, and writes an answer that cites the exact files and lines.',
  },
  {
    title: 'Check',
    text: 'Every citation is compared with the code the agent actually read. Any it never saw are marked as not checked.',
  },
]

export function HowItWorks() {
  return (
    <main className="how">
      <section className="how-intro">
        <h1>How it works</h1>
        <p className="lede">
          An AI agent that reads a codebase the way a new developer would: search, open the file, then explain, showing where every claim comes from.
        </p>
      </section>

      <ol className="how-steps">
        {STEPS.map((step, i) => (
          <li key={step.title} className="how-step">
            <span className="how-num">{i + 1}</span>
            <h2>{step.title}</h2>
            <p>{step.text}</p>
          </li>
        ))}
      </ol>

      <section className="facts" aria-labelledby="facts-title">
        <h2 id="facts-title" className="label">How well it works</h2>
  <div className="fact-grid">
            <article className="fact">
              <div className="fact-top">
                <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M13 13 L17 17" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
                <span>Search by meaning</span>
              </div>
              <p className="fact-number cyan">88%</p>
              <p className="fact-text">of 40 test questions found the right code in the top 6 results. Keyword search alone found 30%.</p>
            </article>
            <article className="fact">
              <div className="fact-top">
                <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5 L8 14.5 L16 5.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                <span>Cited answers</span>
              </div>
              <p className="fact-number amber">10 / 10</p>
              <p className="fact-text">graded answers were correct and cited the right function. Every citation is checked against the code the agent read.</p>
            </article>
            <article className="fact">
              <div className="fact-top">
                <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 6 L3 10 L7 14 M13 6 L17 10 L13 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
                <span>Open source</span>
              </div>
              <ul className="stack" aria-label="Built with">
                {['Python', 'LangChain', 'Pinecone', 'Gemini', 'FastAPI', 'React', 'Three.js'].map((t) => <li key={t}>{t}</li>)}
              </ul>
              <p className="fact-text">Read the code, the test questions and every graded answer <a href="https://github.com/vaibhavmujumdar08/codebase-qa">on GitHub</a>.</p>
            </article>
          </div>
        <p className="muted small facts-note">
          Measured on psf/requests and pallets/click with 40 search questions and 10 graded answers.{' '}
          <a href="https://github.com/vaibhavmujumdar08/codebase-qa#results">Full results and limits</a>
        </p>
      </section>
    </main>
  )
}
