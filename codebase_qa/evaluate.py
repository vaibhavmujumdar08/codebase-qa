"""Measure how often search returns the code that answers a question."""

from .search import Searcher

CUTOFFS = (1, 3, 6)  # the agent sees 6 results per search


def first_hit(question: dict, searcher: Searcher) -> int | None:
    """Rank of the first result containing the expected line, or None."""
    for rank, chunk in enumerate(searcher.search(question["question"], max(CUTOFFS)), 1):
        if chunk.path == question["path"] and question["contains"] in chunk.code:
            return rank
    return None


def evaluate(questions: list[dict], searcher: Searcher) -> dict[int, float]:
    ranks = []
    for question in questions:
        rank = first_hit(question, searcher)
        ranks.append(rank)
        print(f"{rank or 'miss':>5}  {question['question']}")
    scores = {
        k: sum(1 for rank in ranks if rank and rank <= k) / len(ranks) for k in CUTOFFS
    }
    print("\n" + "  ".join(f"found in top {k}: {v:.0%}" for k, v in scores.items()))
    return scores
