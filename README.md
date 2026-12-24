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

`index`, `search` and `eval` work without keys, using keyword search only. Add
`--mode keyword`, `vector` or `hybrid` to compare them.

The default model is `gemini-3.5-flash-lite`. Set `GEMINI_MODEL` in `.env` to change it.

## Results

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

Limits: the set is small, one person wrote it, and it measures search, not whether the
final answer is right. The citation check confirms that the agent saw the lines it
cites, not that it understood them.

## Tests

    python -m pytest
