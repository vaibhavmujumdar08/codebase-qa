"""Web API: list repos, lay out their map, read code, and stream answers.

Run with:  uvicorn codebase_qa.server:app --port 8000
"""

import json
import os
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

app = FastAPI(title="Codebase Q&A")

# One question at a time: the free Gemini tier allows 15 requests a minute.
_one_at_a_time = threading.Lock()
_recent: dict[str, deque] = defaultdict(deque)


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
    out = []
    for repo in _repos():
        chunks = _chunks(repo)
        owner, name = repo.split("__", 1)
        out.append({
            "id": repo,
            "name": f"{owner}/{name}",
            "files": len({c.path for c in chunks}),
            "chunks": len(chunks),
        })
    return out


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


def _allow(client: str) -> bool:
    now, window = time.monotonic(), _recent[client]
    while window and now - window[0] > 3600:
        window.popleft()
    if len(window) >= ASKS_PER_HOUR:
        return False
    window.append(now)
    return True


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
