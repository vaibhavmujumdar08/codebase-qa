"""Score the agent's final answers, not just its search results.

Each answer gets two checks:
- Citation: did it cite lines inside the code that actually answers the
  question? This is exact and needs no model.
- Correctness: a separate model call compares the answer with that code and
  says correct, partial or wrong. Model judges make mistakes, so every verdict
  is saved with its reason for checking by hand.
"""

import json
import time
from dataclasses import asdict, dataclass
from datetime import date
from pathlib import Path
from typing import Callable, Literal

from pydantic import BaseModel, Field

from .agent import Answer, citations
from .chunker import Chunk

RESULTS_DIR = Path(__file__).resolve().parent.parent / "evals" / "results"

JUDGE_PROMPT = """You grade answers about a code repository.

You get a question, the reference code that answers it, and an answer to grade.
Judge the answer only against the reference code.

- correct: the main point matches the reference code. Extra accurate detail is fine.
- partial: on the right track, but misses the main point or includes a claim the
  reference code contradicts.
- wrong: misses or contradicts the reference code, or says the answer was not found.

Question: {question}

Reference code ({location}):
{code}

Answer to grade:
{answer}"""


class Verdict(BaseModel):
    verdict: Literal["correct", "partial", "wrong"]
    reason: str = Field(description="One sentence explaining the verdict.")


@dataclass
class Graded:
    question: str
    target: str
    answer: str
    verdict: str
    reason: str
    cited_target: bool
    unsupported: list[str]
    seconds: float


def target_span(question: dict, chunks: list[Chunk]) -> tuple[int, int]:
    """Lines of the definition that contains the expected code."""
    matches = [
        c for c in chunks if c.path == question["path"] and question["contains"] in c.code
    ]
    if not matches:
        raise ValueError(f"No chunk in {question['path']} has {question['contains']!r}")
    return min(c.start for c in matches), max(c.end for c in matches)


def cites(answer: str, path: str, start: int, end: int) -> bool:
    return any(
        p == path and s <= end and e >= start for p, s, e in citations(answer)
    )


def make_judge(model) -> Callable[[str, str, str, str], Verdict]:
    structured = model.with_structured_output(Verdict)

    def judge(question: str, location: str, code: str, answer: str) -> Verdict:
        prompt = JUDGE_PROMPT.format(
            question=question, location=location, code=code, answer=answer
        )
        return structured.invoke(prompt)

    return judge


def grade(
    questions: list[dict],
    chunks: list[Chunk],
    ask: Callable[[str], Answer],
    judge: Callable[[str, str, str, str], Verdict],
    on_result: Callable[[list["Graded"]], None] | None = None,
) -> list[Graded]:
    results = []
    for number, question in enumerate(questions, 1):
        start, end = target_span(question, chunks)
        path = question["path"]
        code = "\n".join(
            c.code for c in sorted(chunks, key=lambda c: c.start)
            if c.path == path and c.start >= start and c.end <= end
        )
        location = f"{path}:{start}-{end}"
        began = time.monotonic()
        answer = ask(question["question"])
        seconds = time.monotonic() - began
        verdict = judge(question["question"], location, code, answer.text)
        result = Graded(
            question=question["question"],
            target=location,
            answer=answer.text,
            verdict=verdict.verdict,
            reason=verdict.reason,
            cited_target=cites(answer.text, path, start, end),
            unsupported=answer.unsupported,
            seconds=round(seconds, 1),
        )
        results.append(result)
        mark = "cited" if result.cited_target else "not cited"
        print(f"{number:>2}. {result.verdict:<8} {mark:<10} {question['question']}")
        if on_result:
            on_result(results)
    return results


def check_judge(
    results: list[Graded],
    questions: list[dict],
    chunks: list[Chunk],
    judge: Callable[[str, str, str, str], Verdict],
) -> float:
    """Show the judge each answer next to a different question's code.

    Every pairing is mismatched, so a fair judge should call them all wrong.
    Returns the share it did call wrong.
    """
    if len(results) < 2:
        return 0.0
    rejected = 0
    for i, result in enumerate(results):
        other = questions[(i + 1) % len(results)]
        start, end = target_span(other, chunks)
        code = "\n".join(
            c.code for c in sorted(chunks, key=lambda c: c.start)
            if c.path == other["path"] and c.start >= start and c.end <= end
        )
        location = f"{other['path']}:{start}-{end}"
        verdict = judge(other["question"], location, code, result.answer)
        rejected += verdict.verdict == "wrong"
        print(f"   mismatched pair {i + 1}: judge said {verdict.verdict}")
    return rejected / len(results)


def summarize(results: list[Graded]) -> dict[str, float]:
    n = len(results) or 1
    return {
        "correct": sum(r.verdict == "correct" for r in results) / n,
        "correct_or_partial": sum(r.verdict != "wrong" for r in results) / n,
        "cited_target": sum(r.cited_target for r in results) / n,
        "with_unsupported_citations": sum(bool(r.unsupported) for r in results) / n,
    }


def save(
    name: str, model: str, results: list[Graded], judge_rejects_mismatches: float | None = None
) -> Path:
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    path = RESULTS_DIR / f"{name}-{date.today().isoformat()}.json"
    report = {
        "model": model,
        "summary": summarize(results),
        "judge_rejects_mismatches": judge_rejects_mismatches,
        "results": [asdict(r) for r in results],
    }
    path.write_text(json.dumps(report, indent=2) + "\n")
    return path
