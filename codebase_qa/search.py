"""Find relevant chunks by exact words, by meaning, or by both."""

import math
import re
from collections import Counter, defaultdict
from typing import Protocol

from .chunker import Chunk

_WORD = re.compile(r"[A-Za-z_][A-Za-z0-9_]*|\d+")
_PART = re.compile(r"[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+|\d+")
_STOPWORDS = frozenset(
    "a an and are as at be by do does for from how in is it of on or that the "
    "this to what when where which who why with".split()
)


class Searcher(Protocol):
    def search(self, query: str, limit: int) -> list[Chunk]: ...


def tokenize(text: str) -> list[str]:
    """Keep whole identifiers and also their parts.

    `retryPayment` becomes retrypayment, retry, payment, so both the exact name
    and a plain-English question can match it.
    """
    tokens = []
    for word in _WORD.findall(text):
        parts = [part.lower() for part in _PART.findall(word)]
        tokens.extend(parts)
        if len(parts) > 1:
            tokens.append(word.lower())
    return [token for token in tokens if token not in _STOPWORDS]


class KeywordSearch:
    """BM25: rare words count for more, and long chunks are not favoured."""

    def __init__(self, chunks: list[Chunk], k1: float = 1.5, b: float = 0.75):
        self.chunks = chunks
        self._postings: dict[str, list[tuple[int, float]]] = defaultdict(list)
        counts = [Counter(tokenize(chunk.text)) for chunk in chunks]
        lengths = [sum(count.values()) for count in counts]
        average = sum(lengths) / len(lengths) if lengths else 1
        frequency = Counter(token for count in counts for token in count)
        for i, count in enumerate(counts):
            norm = k1 * (1 - b + b * lengths[i] / average)
            for token, n in count.items():
                df = frequency[token]
                idf = math.log(1 + (len(chunks) - df + 0.5) / (df + 0.5))
                self._postings[token].append((i, idf * n * (k1 + 1) / (n + norm)))

    def search(self, query: str, limit: int) -> list[Chunk]:
        scores: dict[int, float] = defaultdict(float)
        for token in set(tokenize(query)):
            for i, score in self._postings.get(token, ()):
                scores[i] += score
        ranked = sorted(scores, key=lambda i: (-scores[i], i))
        return [self.chunks[i] for i in ranked[:limit]]


class HybridSearch:
    """Merge several searches with reciprocal rank fusion.

    Keyword and vector scores are on different scales, so adding them directly
    is meaningless. Fusion uses only each chunk's position in each list.

    Not the default: on both test repositories it scored below vector search
    alone, because weak keyword matches push good results down (see README).
    """

    def __init__(self, *searchers: Searcher, k: int = 60, pool: int = 30):
        self.searchers = searchers
        self.k = k
        self.pool = pool

    def search(self, query: str, limit: int) -> list[Chunk]:
        scores: dict[Chunk, float] = defaultdict(float)
        for searcher in self.searchers:
            found = searcher.search(query, max(limit, self.pool))
            for rank, chunk in enumerate(found, start=1):
                scores[chunk] += 1 / (self.k + rank)
        return sorted(scores, key=lambda c: (-scores[c], c.location))[:limit]
