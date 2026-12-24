"""Web API: list repos, lay out their map, read code, and stream answers.

Run with:  uvicorn codebase_qa.server:app --port 8000
"""

import json
import os
import queue
import threading
import time
from collections import defaultdict, deque
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

from . import layout  # noqa: E402
from .chunker import Chunk  # noqa: E402
from .repo import DATA_DIR, resolve_inside  # noqa: E402
from .search import KeywordSearch, Searcher  # noqa: E402

WEB_DIST = Path(__file__).resolve().parent.parent / "web" / "dist"
MAX_QUESTION = 300
ASKS_PER_HOUR = int(os.getenv("ASKS_PER_HOUR", "20"))
INDEXES_PER_HOUR = int(os.getenv("INDEXES_PER_HOUR", "3"))

app = FastAPI(title="Codebase Q&A")

# One question at a time: the free Gemini tier allows 15 requests a minute.
_one_at_a_time = threading.Lock()
_one_index_at_a_time = threading.Lock()
_recent: dict[str, deque] = defaultdict(deque)
_recent_indexes: dict[str, deque] = defaultdict(deque)


@lru_cache
def _chunks(repo: str) -> tuple[Chunk, ...]:
    saved = DATA_DIR / repo / "chunks.json"
    return tuple(Chunk(**item) for item in json.loads(saved.read_text()))


def _repos() -> list[str]:
    return sorted(p.parent.name for p in DATA_DIR.glob("*/chunks.json"))


def _check(repo: str) -> list[Chunk]:
    if repo not in _repos():
        raise HTTPException(404, "That repository is not indexed.")
    return list(_chunks(repo))


@lru_cache
def _searcher(repo: str) -> Searcher:
    chunks = list(_chunks(repo))
    if os.getenv("PINECONE_API_KEY"):
        from .vectors import VectorSearch

        return VectorSearch(repo, chunks)
    return KeywordSearch(chunks)


@lru_cache
def _model():
    from .agent import gemini

    return gemini()


@app.get("/api/repos")
def repos() -> list[dict]:
    return [_summary(repo) for repo in _repos()]


@app.get("/api/repos/{repo}/map")
def repo_map(repo: str) -> dict:
    return layout.build(_check(repo))


@app.get("/api/repos/{repo}/file")
def read_file(repo: str, path: str, start: int = 1, end: int = 0) -> dict:
    _check(repo)
    try:
        file = resolve_inside(DATA_DIR / repo / "repo", path)
    except ValueError as error:
        raise HTTPException(404, str(error)) from None
    lines = file.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n").split("\n")
    start = max(1, start)
    end = min(end or len(lines), len(lines), start + 400)
    return {"path": path, "start": start, "end": end, "total": len(lines),
            "lines": lines[start - 1 : end]}


class Question(BaseModel):
    repo: str
    question: str = Field(min_length=3, max_length=MAX_QUESTION)


def _allow(client: str, log: dict[str, deque] | None = None, limit: int | None = None) -> bool:
    log = _recent if log is None else log
    limit = ASKS_PER_HOUR if limit is None else limit
    now, window = time.monotonic(), log[client]
    while window and now - window[0] > 3600:
        window.popleft()
    if len(window) >= limit:
        return False
    window.append(now)
    return True


def _summary(repo: str) -> dict:
    chunks = _chunks(repo)
    owner, name = repo.split("__", 1)
    return {"id": repo, "name": f"{owner}/{name}", "files": len({c.path for c in chunks}), "chunks": len(chunks)}


class NewRepo(BaseModel):
    url: str = Field(min_length=10, max_length=200)


@app.post("/api/repos")
def add_repo(body: NewRepo, request: Request) -> StreamingResponse:
    """Index a public GitHub repo, streaming progress, then its summary."""
    from .indexer import index_repo
    from .repo import normalize_url, repo_id

    try:
        rid = repo_id(normalize_url(body.url))
    except ValueError as error:
        raise HTTPException(422, str(error)) from None
    if rid in _repos():
        return StreamingResponse(iter([_sse({"type": "done", "repo": _summary(rid)})]), media_type="text/event-stream")
    client = request.client.host if request.client else "unknown"
    if not _allow(client, _recent_indexes, INDEXES_PER_HOUR):
        raise HTTPException(429, f"Limit of {INDEXES_PER_HOUR} new repositories an hour reached.")

    def stream():
        if not _one_index_at_a_time.acquire(blocking=False):
            yield _sse({"type": "progress", "stage": "queued", "detail": "Waiting for another repository to finish"})
            _one_index_at_a_time.acquire()
        events: queue.Queue = queue.Queue()
        outcome: dict = {}

        def work():
            try:
                outcome["repo"] = index_repo(body.url, lambda e: events.put({"type": "progress", **e}))
            except ValueError as error:
                outcome["error"] = str(error)
            except Exception:
                outcome["error"] = "Indexing failed. Try again later."
            finally:
                events.put(None)

        try:
            threading.Thread(target=work, daemon=True).start()
            while (event := events.get()) is not None:
                yield _sse(event)
        finally:
            _one_index_at_a_time.release()
        if "error" in outcome:
            yield _sse({"type": "error", "message": outcome["error"]})
        else:
            _chunks.cache_clear()
            yield _sse({"type": "done", "repo": _summary(outcome["repo"])})

    return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event)}\n\n"


@app.post("/api/ask")
def ask(body: Question, request: Request) -> StreamingResponse:
    _check(body.repo)
    if not os.getenv("GOOGLE_API_KEY"):
        raise HTTPException(503, "The server has no Gemini key.")
    client = request.client.host if request.client else "unknown"
    if not _allow(client):
        raise HTTPException(429, f"Limit of {ASKS_PER_HOUR} questions an hour reached.")

    def stream():
        from langchain_core.exceptions import ModelError

        from .agent import run

        if not _one_at_a_time.acquire(blocking=False):
            yield _sse({"type": "queued"})
            _one_at_a_time.acquire()
        try:
            root = DATA_DIR / body.repo / "repo"
            for event in run(body.question, root, _searcher(body.repo), _model()):
                yield _sse(event)
        except ModelError as error:
            busy = "429" in str(error) or "RESOURCE_EXHAUSTED" in str(error)
            yield _sse({
                "type": "error",
                "kind": "busy" if busy else "model",
                "message": "The free Gemini limit is busy. Try again in a minute."
                if busy else "The model could not answer. Try again.",
            })
        finally:
            _one_at_a_time.release()

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


# The built page, if there is one. In development Vite serves it instead.
if WEB_DIST.exists():
    app.mount("/assets", StaticFiles(directory=WEB_DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def page(path: str) -> FileResponse:
        return FileResponse(WEB_DIST / "index.html")
