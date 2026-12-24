from types import SimpleNamespace

import pytest
from langchain_core.language_models import GenericFakeChatModel
from langchain_core.messages import AIMessage

from codebase_qa.agent import Evidence, ask, make_tools
from codebase_qa.chunker import MAX_LINES, Chunk, chunk_source
from codebase_qa.evaluate import evaluate
from codebase_qa.repo import repo_id, resolve_inside, source_files
from codebase_qa.search import HybridSearch, KeywordSearch, tokenize


def names(chunks):
    return [chunk.name for chunk in chunks]


# Splitting code


def test_python_functions_keep_decorators_and_line_numbers():
    source = "import os\n\n@cache\ndef load():\n    return os.name\n"
    header, function = chunk_source("a.py", source)
    assert header.code == "import os"
    assert (function.name, function.start, function.end) == ("load", 3, 5)
    assert function.code.startswith("@cache")


def test_typescript_exports_arrow_functions_and_types():
    source = (
        "export const add = (a: number) => {\n  return a\n}\n"
        "export interface User {\n  id: string\n}\n"
        "export default class Box {\n  open() {}\n}\n"
    )
    assert names(chunk_source("a.ts", source)) == ["add", "User", "Box"]


def test_large_class_is_split_into_named_methods():
    body = "        x = 1\n" * 50
    source = f"class Big:\n    size = 1\n    def a(self):\n{body}    def b(self):\n{body}"
    assert names(chunk_source("a.py", source)) == ["Big", "Big.a", "Big.b"]


def test_every_non_blank_line_is_kept():
    source = "x = 1\n\ndef f():\n    pass\n\ny = 2\n" + "z = 3\n" * 200
    chunks = chunk_source("a.py", source)
    covered = {n for c in chunks for n in range(c.start, c.end + 1)}
    lines = source.split("\n")
    assert {n for n, line in enumerate(lines, 1) if line.strip()} <= covered
    assert all(c.end - c.start < MAX_LINES for c in chunks)
    for c in chunks:
        assert c.code == "\n".join(lines[c.start - 1 : c.end])


def test_broken_and_empty_files_do_not_crash():
    assert chunk_source("a.py", "") == []
    assert chunk_source("a.py", "def broken(:\n  ???")


# Searching


def test_identifiers_match_whole_and_in_parts():
    assert tokenize("retryPayment") == ["retry", "payment", "retrypayment"]
    assert tokenize("parse_HTTPHeader")[:3] == ["parse", "http", "header"]


def chunk(path, code):
    return Chunk(path, 1, 1, "", code)


def test_keyword_search_ranks_the_rare_match_first():
    chunks = [chunk("a.py", "send data"), chunk("b.py", "send retry_payment")]
    assert KeywordSearch(chunks).search("retry payment", 5) == [chunks[1]]
    assert KeywordSearch(chunks).search("nothing", 5) == []
    assert KeywordSearch([]).search("anything", 5) == []


def test_hybrid_prefers_results_both_searches_found():
    a, b, c = (chunk(f"{n}.py", n) for n in "abc")
    keyword = SimpleNamespace(search=lambda query, limit: [a, b])
    vector = SimpleNamespace(search=lambda query, limit: [c, b])
    assert HybridSearch(keyword, vector).search("q", 1) == [b]


# Reading repositories safely


@pytest.mark.parametrize(
    "url",
    [
        "https://github.com/a",
        "https://evil.com/a/b",
        "--upload-pack=x",
        "https://github.com/../..",
        "https://github.com/a/b/../../c",
    ],
)
def test_bad_urls_are_rejected(url):
    with pytest.raises(ValueError):
        repo_id(url)


def test_repo_id():
    assert repo_id("https://github.com/Psf/requests.git") == "psf__requests"


def test_files_outside_the_repo_are_not_readable(tmp_path):
    root = tmp_path / "repo"
    root.mkdir()
    (tmp_path / "secret.py").write_text("key")
    (root / "ok.py").write_text("x")
    (root / "link.py").symlink_to(tmp_path / "secret.py")
    for path in ("../secret.py", "link.py", str(tmp_path / "secret.py")):
        with pytest.raises(ValueError):
            resolve_inside(root, path)
    assert [f.name for f in source_files(root)] == ["ok.py"]


# The agent


class ScriptedModel(GenericFakeChatModel):
    """Plays back fixed replies in place of Gemini."""

    disable_streaming: bool = True  # the fake model cannot stream a tool call

    def bind_tools(self, tools, **kwargs):
        return self


def run(tmp_path, final_answer):
    (tmp_path / "pay.py").write_text("def retry():\n    return 3\n")
    chunks = chunk_source("pay.py", (tmp_path / "pay.py").read_text())
    call = {"name": "search_code", "args": {"query": "retry"}, "id": "1"}
    replies = [AIMessage("", tool_calls=[call]), AIMessage(final_answer)]
    model = ScriptedModel(messages=iter(replies))
    return ask("How many retries?", tmp_path, KeywordSearch(chunks), model)


def test_agent_searches_then_answers_with_a_checked_citation(tmp_path):
    answer = run(tmp_path, "Three times [pay.py:1-2].")
    assert answer.text == "Three times [pay.py:1-2]."
    assert answer.unsupported == []


def test_made_up_citations_are_reported(tmp_path):
    answer = run(tmp_path, "See [pay.py:90-95] and [other.py:1].")
    assert answer.unsupported == ["pay.py:90-95", "other.py:1"]


def test_grouped_and_nested_citations_are_checked():
    evidence = Evidence()
    evidence.add("src/a.py", 1, 10)
    evidence.add("app/[id]/page.tsx", 1, 5)
    text = "[src/a.py:1-3, src/a.py:8] [app/[id]/page.tsx:2-4] [src/a.py:11]"
    assert evidence.unsupported(text) == ["src/a.py:11"]


def test_read_file_limits_and_errors(tmp_path):
    (tmp_path / "a.py").write_text("\n".join(f"line{n}" for n in range(1, 301)))
    evidence = Evidence()
    _, read_file = make_tools(tmp_path, KeywordSearch([]), evidence)
    assert "200: line200" in read_file("a.py", 1, 999)
    assert "201: line201" not in read_file("a.py", 1, 999)
    assert read_file("a.py", 400, 500).startswith("Error")
    assert read_file("../a.py").startswith("Error")
    assert max(evidence.seen["a.py"]) == 200


def test_evaluate_counts_hits_by_rank():
    chunks = [chunk("a.py", "alpha beta"), chunk("b.py", "alpha")]
    questions = [
        {"question": "beta", "path": "a.py", "contains": "beta"},
        {"question": "missing", "path": "a.py", "contains": "beta"},
    ]
    assert evaluate(questions, KeywordSearch(chunks))[1] == 0.5


# Pinecone, with the network replaced


def test_vector_search_uploads_in_batches_and_maps_hits_back(monkeypatch):
    from codebase_qa import vectors

    sent = []

    class Index:
        def delete(self, **kwargs):
            raise vectors.NotFoundError("namespace not found")

        def upsert_records(self, namespace, records):
            sent.append((namespace, len(records)))

        def search(self, **kwargs):
            hits = [SimpleNamespace(id="99"), SimpleNamespace(id="0")]
            return SimpleNamespace(result=SimpleNamespace(hits=hits))

    client = SimpleNamespace(has_index=lambda name: True, Index=lambda name: Index())
    monkeypatch.setattr(vectors, "Pinecone", lambda api_key: client)
    monkeypatch.setenv("PINECONE_API_KEY", "test")
    chunks = [chunk(f"{n}.py", str(n)) for n in range(100)]
    store = vectors.VectorSearch("repo", chunks)
    store.upload()
    assert sent == [("repo", 96), ("repo", 4)]
    assert store.search("q", 2) == [chunks[99], chunks[0]]


# Grading answers


from codebase_qa.agent import Answer, citations  # noqa: E402
from codebase_qa.grade import Verdict, cites, grade, summarize, target_span  # noqa: E402


def test_citations_are_parsed_with_ranges():
    text = "See [a.py:3-5] and [b/c.ts:9]."
    assert citations(text) == [("a.py", 3, 5), ("b/c.ts", 9, 9)]


def test_target_span_covers_every_chunk_with_the_expected_code():
    chunks = [
        Chunk("a.py", 1, 80, "big", "def big():\n    x = 1"),
        Chunk("a.py", 71, 120, "big", "    x = 1\n    return x"),
        Chunk("b.py", 1, 5, "other", "x = 1"),
    ]
    question = {"path": "a.py", "contains": "x = 1"}
    assert target_span(question, chunks) == (1, 120)
    with pytest.raises(ValueError):
        target_span({"path": "a.py", "contains": "missing"}, chunks)


def test_a_citation_counts_only_if_it_overlaps_the_target():
    assert cites("[a.py:10-12]", "a.py", 12, 20)
    assert not cites("[a.py:1-11]", "a.py", 12, 20)
    assert not cites("[b.py:12]", "a.py", 12, 20)


def test_grade_records_verdict_citation_and_judge_input():
    chunks = [Chunk("pay.py", 1, 2, "retry", "def retry():\n    return 3")]
    questions = [{"question": "How many retries?", "path": "pay.py", "contains": "return 3"}]
    seen = {}

    def judge(question, location, code, answer):
        seen.update(location=location, code=code)
        return Verdict(verdict="correct", reason="Matches.")

    results = grade(
        questions,
        chunks,
        ask=lambda q: Answer("Three [pay.py:2].", []),
        judge=judge,
    )
    assert seen == {"location": "pay.py:1-2", "code": "def retry():\n    return 3"}
    assert (results[0].verdict, results[0].cited_target) == ("correct", True)
    assert summarize(results)["correct"] == 1.0


def test_agent_that_never_stops_gives_a_no_answer(tmp_path):
    (tmp_path / "a.py").write_text("x = 1\n")
    call = {"name": "search_code", "args": {"query": "x"}, "id": "1"}
    endless = iter(lambda: AIMessage("", tool_calls=[call]), None)
    answer = ask("q", tmp_path, KeywordSearch([]), ScriptedModel(messages=endless))
    assert answer.text.startswith("No answer")


def test_check_judge_pairs_each_answer_with_another_question():
    from codebase_qa.grade import Graded, check_judge

    chunks = [Chunk("a.py", 1, 1, "f", "one"), Chunk("b.py", 1, 1, "g", "two")]
    questions = [
        {"question": "q1", "path": "a.py", "contains": "one"},
        {"question": "q2", "path": "b.py", "contains": "two"},
    ]
    results = [Graded(q["question"], "", f"answer {i}", "correct", "", True, [], 0) for i, q in enumerate(questions)]
    pairs = []

    def judge(question, location, code, answer):
        pairs.append((question, answer))
        return Verdict(verdict="wrong", reason="")

    assert check_judge(results, questions, chunks, judge) == 1.0
    assert pairs == [("q2", "answer 0"), ("q1", "answer 1")]


# Adding repositories


from codebase_qa import indexer  # noqa: E402
from codebase_qa.repo import normalize_url  # noqa: E402


@pytest.mark.parametrize(
    "text",
    ["github.com/psf/requests", "https://www.github.com/psf/requests.git", "https://github.com/psf/requests/tree/main/src"],
)
def test_links_are_normalized(text):
    assert normalize_url(text) == "https://github.com/psf/requests"


@pytest.mark.parametrize("text", ["psf/requests", "https://gitlab.com/a/b", "https://github.com/onlyowner"])
def test_other_links_are_rejected(text):
    with pytest.raises(ValueError):
        normalize_url(text)


@pytest.fixture
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(indexer, "DATA_DIR", tmp_path)
    monkeypatch.setattr(indexer, "github_info", lambda url: {"full_name": "acme/pay", "size_kb": 10})
    monkeypatch.delenv("PINECONE_API_KEY", raising=False)
    return tmp_path


def fake_clone(source: str):
    def clone(url):
        root = indexer.DATA_DIR / indexer.repo_id(url) / "repo"
        root.mkdir(parents=True)
        (root / "pay.py").write_text(source)
        return root
    return clone


def test_index_repo_saves_chunks_last(data_dir, monkeypatch):
    monkeypatch.setattr(indexer, "clone", fake_clone("def retry():\n    return 3\n"))
    stages = []
    assert indexer.index_repo("github.com/acme/pay", lambda e: stages.append(e["stage"])) == "acme__pay"
    assert stages == ["checking", "cloning", "splitting"]
    assert (data_dir / "acme__pay" / "chunks.json").exists()


def test_index_repo_refuses_and_cleans_up_when_too_big(data_dir, monkeypatch):
    monkeypatch.setattr(indexer, "MAX_CHUNKS", 1)
    monkeypatch.setattr(indexer, "clone", fake_clone("def a():\n    pass\n\n\ndef b():\n    pass\n"))
    with pytest.raises(ValueError, match="limit is 1"):
        indexer.index_repo("github.com/acme/pay")
    assert not (data_dir / "acme__pay").exists()


def test_index_repo_checks_size_and_monthly_allowance(data_dir, monkeypatch):
    monkeypatch.setattr(indexer, "github_info", lambda url: {"full_name": "acme/pay", "size_kb": 10**7})
    with pytest.raises(ValueError, match="MB"):
        indexer.index_repo("github.com/acme/pay")

    monkeypatch.setattr(indexer, "github_info", lambda url: None)
    monkeypatch.setattr(indexer, "clone", fake_clone("x = 1\n"))
    monkeypatch.setenv("PINECONE_API_KEY", "test")
    monkeypatch.setattr(indexer, "MONTHLY_TOKENS", 0)
    with pytest.raises(ValueError, match="allowance"):
        indexer.index_repo("github.com/acme/pay")
    assert not (data_dir / "acme__pay").exists()
