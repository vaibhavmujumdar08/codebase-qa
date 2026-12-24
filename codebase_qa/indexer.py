"""Index a public GitHub repo, within limits that protect the free quotas.

Embedding is the costly step: Pinecone's free plan includes a monthly
allowance of embedding tokens, and a large repo could use it all at once.
So a repo is checked at every stage, and a running monthly total stops new
indexing before the allowance runs out.
"""

import json
import os
import shutil
from collections.abc import Callable
from dataclasses import asdict
from datetime import date
from pathlib import Path

from .chunker import Chunk, chunk_repo
from .repo import DATA_DIR, clone, github_info, normalize_url, repo_id

MAX_REPO_MB = int(os.getenv("MAX_REPO_MB", "150"))  # GitHub's figure, history included
MAX_CHUNKS = int(os.getenv("MAX_CHUNKS", "3000"))  # about 660,000 tokens to embed
MAX_REPOS = int(os.getenv("MAX_REPOS", "20"))
MONTHLY_TOKENS = int(os.getenv("EMBED_TOKENS_PER_MONTH", "4000000"))  # free plan: 5M

Progress = Callable[[dict], None]


def estimate_tokens(chunks: list[Chunk]) -> int:
    """Roughly 4 characters a token, for the text that gets embedded."""
    return sum(len(c.text) for c in chunks) // 4


def _usage_file() -> Path:
    return DATA_DIR / "usage.json"


def tokens_used_this_month() -> int:
    try:
        usage = json.loads(_usage_file().read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return 0
    return usage.get(date.today().strftime("%Y-%m"), 0)


def _record_tokens(tokens: int) -> None:
    month = date.today().strftime("%Y-%m")
    try:
        usage = json.loads(_usage_file().read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        usage = {}
    usage[month] = usage.get(month, 0) + tokens
    _usage_file().write_text(json.dumps(usage))


def indexed() -> list[str]:
    return sorted(p.parent.name for p in DATA_DIR.glob("*/chunks.json"))


def index_repo(text: str, progress: Progress = lambda event: None) -> str:
    """Download, split and embed a repo. Returns its id. Raises ValueError
    with a message for people if anything is outside the limits."""
    url = normalize_url(text)
    rid = repo_id(url)
    if rid in indexed():
        return rid
    if len(indexed()) >= MAX_REPOS:
        raise ValueError(f"This demo keeps at most {MAX_REPOS} repositories.")

    progress({"stage": "checking", "detail": "Checking the repository on GitHub"})
    info = github_info(url)
    if info and info["size_kb"] > MAX_REPO_MB * 1024:
        raise ValueError(
            f"{info['full_name']} is {info['size_kb'] // 1024} MB; the limit is {MAX_REPO_MB} MB."
        )

    folder = DATA_DIR / rid
    try:
        progress({"stage": "cloning", "detail": "Downloading the code"})
        try:
            root = clone(url)
        except Exception:
            raise ValueError("The repository could not be downloaded.") from None

        progress({"stage": "splitting", "detail": "Splitting the code into functions and classes"})
        chunks = chunk_repo(root)
        if not chunks:
            raise ValueError("No Python, JavaScript, TypeScript or Markdown files were found.")
        if len(chunks) > MAX_CHUNKS:
            raise ValueError(
                f"It has {len(chunks):,} pieces of code; the limit is {MAX_CHUNKS:,}. "
                "Try a smaller repository."
            )
        tokens = estimate_tokens(chunks)

        if os.getenv("PINECONE_API_KEY"):
            if tokens_used_this_month() + tokens > MONTHLY_TOKENS:
                raise ValueError("This month's indexing allowance is used up. Try one of the indexed repositories.")
            from .vectors import VectorSearch

            def uploaded(done: int, total: int) -> None:
                progress({"stage": "embedding", "detail": f"Indexing for search: {done:,} of {total:,}", "done": done, "total": total})

            VectorSearch(rid, chunks).upload(uploaded)
            _record_tokens(tokens)

        # Written last: a repo counts as indexed only once everything worked.
        (folder / "chunks.json").write_text(json.dumps([asdict(c) for c in chunks]))
    except BaseException:
        shutil.rmtree(folder, ignore_errors=True)
        raise
    return rid
