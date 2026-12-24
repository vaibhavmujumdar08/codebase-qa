# Codebase Q&A

Ask plain-English questions about a public GitHub repository and get answers that
cite the exact files and lines.

## How it works

1. **Split.** Tree-sitter parses Python, JavaScript and TypeScript, so each chunk is
   a whole function or class. Markdown and reStructuredText are split by length.
2. **Search.** Pinecone embeds the chunks and finds code by meaning. Without a
   Pinecone key it falls back to BM25 keyword search.
3. **Answer.** A LangChain agent running on Gemini searches, reads more of a file when
   it needs to, and then answers.
4. **Check.** Every citation is compared with the lines the agent was actually shown.
   Any that don't match are listed as unverified.

## Web page

The repo is drawn as a 3D star map, one star per file, grouped by folder. While the
agent works, the page streams each step: files that match a search glow cyan, opened
files turn amber, and a line runs to each from your question. Clicking a citation flies
the camera to that file and opens the cited lines.

On phones, and in browsers without WebGL, the map becomes a list of the files the agent
looked at. With "reduce motion" on, nothing rotates and the camera jumps instead of
flying.

- **Any public repo:** paste a GitHub link to index it, with progress shown on the page.
  To protect the free Pinecone quota, a repo must be under 150 MB and 3,000 pieces of
  code (about 660,000 tokens), only one is indexed at a time, each visitor may add 3 an
  hour, at most 20 are kept, and indexing stops for the month at 4 million embedding
  tokens. All of these can be changed with environment variables in `codebase_qa/indexer.py`.
- **Server:** FastAPI (`codebase_qa/server.py`) streams agent steps as server-sent
  events. It answers one question at a time, because of the free Gemini rate limit,
  and allows each visitor 20 questions an hour (`ASKS_PER_HOUR`).
- **Page:** React, TypeScript, Vite and React Three Fiber (`web/`).

Run both in development:

    uvicorn codebase_qa.server:app --port 8000      # API
    cd web && npm install && npm run dev             # page on http://localhost:5180

Or build the page once and let the API serve it on port 8000:

    cd web && npm run build

## Setup

    python3 -m venv .venv && source .venv/bin/activate
    pip install -r requirements.txt
    cp .env.example .env    # then add your keys

Code from the repos you index is sent to Pinecone and Gemini, so use public ones only.

## Use

    python -m codebase_qa index https://github.com/psf/requests
    python -m codebase_qa search https://github.com/psf/requests "netrc"
    python -m codebase_qa ask https://github.com/psf/requests "How are redirects limited?"
    python -m codebase_qa eval https://github.com/psf/requests evals/requests.json
    python -m codebase_qa grade https://github.com/psf/requests evals/requests.json --limit 5

`index`, `search` and `eval` work without keys, using keyword search only. Add
`--mode keyword`, `vector` or `hybrid` to compare them.

The default model is `gemini-3.5-flash-lite`. Set `GEMINI_MODEL` in `.env` to change it.

## Results

### Search

40 plain-English questions, 20 each about `psf/requests` (76dfda3) and
`pallets/click` (656c391), worded to avoid the names of the functions that answer
them. The score is how often the right code is in the results.

| Search | Top 1 | Top 3 | Top 6 |
|---|---|---|---|
| Keyword (BM25) | 10% | 23% | 30% |
| Hybrid (rank fusion) | 28% | 43% | 58% |
| **Vector (Pinecone), the default** | **38%** | **78%** | **88%** |

I expected hybrid search to win, but it lost to vector search on both repos.
Lowering the keyword weight narrowed the gap without closing it. Vector search also
found all 40 functions in its top 3 when asked about them by name, which is where
keyword search was meant to help.

### Answers

`grade` asks the agent each question, then checks the final answer two ways:

- **Citation:** does it cite lines inside the function that answers the question?
  This is an exact check.
- **Correctness:** Gemini compares the answer with that function's code and says
  correct, partial or wrong, with a reason.

A judge that only ever says "correct" would be useless, so `grade` also shows it each
answer next to a *different* question's code. A fair judge should reject every one.

On the first 5 questions of each set (10 in all), with `gemini-3.5-flash-lite`:

| Check | Result |
|---|---|
| Judged correct | 10 / 10 |
| Cited the right function | 10 / 10 |
| Cited lines it never saw | 0 / 10 |
| Mismatched answers the judge rejected | 10 / 10 |

I also checked several answers against the code by hand and agreed with the verdicts.
Answers took 12 to 46 seconds each.

Full answers and verdicts are in `evals/results/`.

### Limits

- **Small sample:** 40 search questions and 10 graded answers, all written by one person.
  10 out of 10 says the agent handles questions like these, not that it never fails.
- **Same model as judge:** Gemini grades Gemini's answers. The mismatch check shows the
  judge can reject, but it may still be lenient on subtle mistakes.
- **Citation format:** a grouped citation like `[a.py:10-12, 40-45]` has its second range
  ignored by the citation check, because the range has no file name.
- **Free tier:** Gemini allows 15 requests a minute, so calls are spaced out
  (`GEMINI_RPM`, default 12). One question uses several calls.

## Tests

    python -m pytest                 # 43 tests: search, agent, grading, indexing and the API
    cd web && npx tsc -b && npm run lint
