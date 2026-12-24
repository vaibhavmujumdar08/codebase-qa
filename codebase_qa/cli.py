"""Command line: index a repo, search it, ask about it, or measure search quality."""

import argparse
import json
import os
import sys
from dataclasses import asdict
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

from .chunker import Chunk, chunk_repo  # noqa: E402  (settings must load first)
from .evaluate import evaluate  # noqa: E402
from .repo import DATA_DIR, clone, repo_id  # noqa: E402
from .search import HybridSearch, KeywordSearch, Searcher  # noqa: E402


def _searcher(url: str, chunks: list[Chunk], mode: str) -> Searcher:
    if mode == "keyword":
        return KeywordSearch(chunks)
    from .vectors import VectorSearch

    vectors = VectorSearch(repo_id(url), chunks)
    if mode == "vector":
        return vectors
    return HybridSearch(KeywordSearch(chunks), vectors)


def _load(url: str) -> tuple[Path, list[Chunk]]:
    folder = DATA_DIR / repo_id(url)
    saved = folder / "chunks.json"
    if not saved.exists():
        sys.exit(f"Not indexed yet. Run: python -m codebase_qa index {url}")
    return folder / "repo", [Chunk(**item) for item in json.loads(saved.read_text())]


def index(url: str) -> None:
    root = clone(url)
    chunks = chunk_repo(root)
    (root.parent / "chunks.json").write_text(json.dumps([asdict(c) for c in chunks]))
    print(f"{len(chunks)} chunks from {len({c.path for c in chunks})} files")
    if os.getenv("PINECONE_API_KEY"):
        from .vectors import VectorSearch

        VectorSearch(repo_id(url), chunks).upload()
        print("Uploaded to Pinecone. New vectors can take a few seconds to appear.")
    else:
        print("PINECONE_API_KEY is not set, so only keyword search is available.")


def _grade(args, root: Path, chunks: list[Chunk], searcher: Searcher) -> None:
    from .agent import MODEL, ask, gemini
    from .grade import check_judge, grade, make_judge, save, summarize

    questions = json.loads(args.questions.read_text())[: args.limit]
    model = gemini()  # one model, so the agent and the judge share the rate limit
    judge = make_judge(model)
    results = grade(
        questions,
        chunks,
        ask=lambda q: ask(q, root, searcher, model),
        judge=judge,
        on_result=lambda done: save(args.questions.stem, MODEL, done),  # keep progress
    )
    summary = summarize(results)
    print("\n" + "  ".join(f"{k.replace('_', ' ')}: {v:.0%}" for k, v in summary.items()))
    print("\nChecking the judge with deliberately mismatched answers:")
    rejected = check_judge(results, questions, chunks, judge)
    print(f"judge rejected {rejected:.0%} of mismatched answers")
    print("Saved to", save(args.questions.stem, MODEL, results, rejected))


def main() -> None:
    default = "vector" if os.getenv("PINECONE_API_KEY") else "keyword"
    parser = argparse.ArgumentParser(prog="codebase_qa", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("index", "search", "ask", "eval", "grade"):
        command = commands.add_parser(name)
        command.add_argument("url", help="public GitHub repository URL")
        if name in ("search", "ask"):
            command.add_argument("text", help="what to search for or ask")
        if name in ("eval", "grade"):
            command.add_argument("questions", type=Path, help="JSON question file")
        if name == "grade":
            command.add_argument(
                "--limit", type=int, default=10, help="questions to grade (default 10)"
            )
        if name != "index":
            command.add_argument(
                "--mode", choices=("keyword", "vector", "hybrid"), default=default
            )
    args = parser.parse_args()

    try:
        if args.command == "index":
            return index(args.url)
        root, chunks = _load(args.url)
    except ValueError as error:
        sys.exit(str(error))
    if args.command in ("ask", "grade") and not os.getenv("GOOGLE_API_KEY"):
        sys.exit("Set GOOGLE_API_KEY in .env to ask questions.")
    if args.mode != "keyword" and not os.getenv("PINECONE_API_KEY"):
        sys.exit("Set PINECONE_API_KEY in .env, or use --mode keyword.")

    searcher = _searcher(args.url, chunks, args.mode)
    if args.command == "search":
        for chunk in searcher.search(args.text, 8):
            print(chunk.location, chunk.name)
    elif args.command == "eval":
        evaluate(json.loads(args.questions.read_text()), searcher)
    elif args.command == "grade":
        _grade(args, root, chunks, searcher)
    else:
        from langchain_core.exceptions import ModelError

        from .agent import MODEL, ask, gemini

        try:
            answer = ask(args.text, root, searcher, gemini())
        except ModelError as error:
            sys.exit(f"{MODEL} could not answer: {str(error)[:300]}")
        print(answer.text)
        if answer.unsupported:
            print("\nUnverified citations:", ", ".join(answer.unsupported))
