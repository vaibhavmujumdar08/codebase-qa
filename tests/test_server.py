import json

import pytest
from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage

from codebase_qa import layout, server
from codebase_qa.chunker import chunk_source
from codebase_qa.search import KeywordSearch

from .test_codebase_qa import ScriptedModel


@pytest.fixture
def client(tmp_path, monkeypatch):
    repo = tmp_path / "acme__pay"
    (repo / "repo" / "src" / "pay").mkdir(parents=True)
    source = "def retry():\n    return 3\n"
    (repo / "repo" / "src" / "pay" / "retry.py").write_text(source)
    (repo / "repo" / "README.md").write_text("# Pay\n")
    chunks = chunk_source("src/pay/retry.py", source) + chunk_source("README.md", "# Pay\n")
    (repo / "chunks.json").write_text(json.dumps([c.__dict__ for c in chunks]))

    monkeypatch.setattr(server, "DATA_DIR", tmp_path)
    for cached in (server._chunks, server._searcher, server._model):
        cached.cache_clear()
    monkeypatch.setattr(server, "_searcher", lambda repo: KeywordSearch(chunks))
    monkeypatch.setenv("GOOGLE_API_KEY", "test")
    server._recent.clear()
    yield TestClient(server.app)


def events(response):
    return [json.loads(line[6:]) for line in response.text.split("\n") if line.startswith("data: ")]


def test_repos_and_map(client):
    assert client.get("/api/repos").json() == [
        {"id": "acme__pay", "name": "acme/pay", "files": 2, "chunks": 2}
    ]
    first = client.get("/api/repos/acme__pay/map").json()
    assert first == client.get("/api/repos/acme__pay/map").json()  # same every time
    assert {f["path"]: f["folder"] for f in first["files"]} == {
        "README.md": "(root)",
        "src/pay/retry.py": "src/pay",
    }
    assert client.get("/api/repos/nope__nope/map").status_code == 404


def test_file_reads_stay_inside_the_repo(client):
    ok = client.get("/api/repos/acme__pay/file", params={"path": "src/pay/retry.py", "start": 2, "end": 2})
    assert ok.json()["lines"] == ["    return 3"]
    for bad in ("../acme__pay/chunks.json", "/etc/passwd", "missing.py"):
        assert client.get("/api/repos/acme__pay/file", params={"path": bad}).status_code == 404


def test_ask_streams_steps_then_the_answer(client, monkeypatch):
    call = {"name": "search_code", "args": {"query": "retry"}, "id": "1"}
    replies = [AIMessage("", tool_calls=[call]), AIMessage("Three [src/pay/retry.py:1-2].")]
    monkeypatch.setattr(server, "_model", lambda: ScriptedModel(messages=iter(replies)))
    response = client.post("/api/ask", json={"repo": "acme__pay", "question": "How many retries?"})
    assert response.headers["content-type"].startswith("text/event-stream")
    got = events(response)
    assert [e["type"] for e in got] == ["search", "token", "done"]
    assert got[0]["hits"][0]["path"] == "src/pay/retry.py"
    assert got[-1]["answer"] == "Three [src/pay/retry.py:1-2]."
    assert got[-1]["unsupported"] == [] and got[-1]["found"]


def test_ask_rejects_bad_input_and_too_many_questions(client, monkeypatch):
    assert client.post("/api/ask", json={"repo": "acme__pay", "question": "x" * 301}).status_code == 422
    assert client.post("/api/ask", json={"repo": "nope__nope", "question": "hello"}).status_code == 404
    monkeypatch.setattr(server, "ASKS_PER_HOUR", 0)
    assert client.post("/api/ask", json={"repo": "acme__pay", "question": "hello"}).status_code == 429


def test_layout_puts_folders_apart():
    chunks = [c for name in ("a/x.py", "a/y.py", "b/z.py") for c in chunk_source(name, "x = 1\n")]
    built = layout.build(chunks)
    a, b = built["folders"]
    gap = ((a["x"] - b["x"]) ** 2 + (a["y"] - b["y"]) ** 2 + (a["z"] - b["z"]) ** 2) ** 0.5
    assert gap > a["radius"] + b["radius"]


def test_adding_a_repo_streams_progress_then_the_repo(client, monkeypatch, tmp_path):
    from codebase_qa import indexer

    def fake_index(url, progress):
        progress({"stage": "cloning", "detail": "Downloading the code"})
        folder = tmp_path / "acme__new"
        (folder / "repo").mkdir(parents=True)
        chunks = chunk_source("a.py", "x = 1\n")
        (folder / "chunks.json").write_text(json.dumps([c.__dict__ for c in chunks]))
        return "acme__new"

    monkeypatch.setattr(indexer, "index_repo", fake_index)
    got = events(client.post("/api/repos", json={"url": "github.com/acme/new/tree/main"}))
    assert [e["type"] for e in got] == ["progress", "done"]
    assert got[-1]["repo"]["name"] == "acme/new"
    # Already indexed: answered at once, without indexing again.
    assert [e["type"] for e in events(client.post("/api/repos", json={"url": "https://github.com/acme/pay"}))] == ["done"]


def test_adding_a_repo_reports_errors_and_limits(client, monkeypatch):
    from codebase_qa import indexer

    def too_big(url, progress):
        raise ValueError("It has 9,999 pieces of code; the limit is 3,000.")

    monkeypatch.setattr(indexer, "index_repo", too_big)
    got = events(client.post("/api/repos", json={"url": "https://github.com/acme/huge"}))
    assert got == [{"type": "error", "message": "It has 9,999 pieces of code; the limit is 3,000."}]
    assert client.post("/api/repos", json={"url": "https://gitlab.com/a/b"}).status_code == 422
    monkeypatch.setattr(server, "INDEXES_PER_HOUR", 0)
    assert client.post("/api/repos", json={"url": "https://github.com/acme/other"}).status_code == 429
