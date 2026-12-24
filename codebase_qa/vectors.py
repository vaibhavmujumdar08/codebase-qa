"""Search by meaning, using Pinecone to create and store the embeddings."""

import os

from pinecone import Pinecone
from pinecone.errors import NotFoundError

from .chunker import Chunk

INDEX = os.getenv("PINECONE_INDEX", "codebase-qa")
EMBED_MODEL = os.getenv("PINECONE_EMBED_MODEL", "llama-text-embed-v2")
BATCH = 96  # Pinecone's limit for text records in one request


class VectorSearch:
    def __init__(self, namespace: str, chunks: list[Chunk]):
        self.namespace = namespace
        self.chunks = chunks
        client = Pinecone(api_key=os.environ["PINECONE_API_KEY"])
        if not client.has_index(INDEX):
            client.create_index_for_model(
                name=INDEX,
                cloud="aws",
                region="us-east-1",
                embed={"model": EMBED_MODEL, "field_map": {"text": "text"}},
            )
        self.index = client.Index(INDEX)

    def upload(self, progress=lambda done, total: None) -> None:
        try:  # drop vectors for code that no longer exists
            self.index.delete(delete_all=True, namespace=self.namespace)
        except NotFoundError:
            pass  # first time this repo is indexed
        # Pinecone ids must be ASCII, which file paths may not be, so use positions.
        records = [{"_id": str(i), "text": c.text} for i, c in enumerate(self.chunks)]
        for i in range(0, len(records), BATCH):
            self.index.upsert_records(
                namespace=self.namespace, records=records[i : i + BATCH]
            )
            progress(min(i + BATCH, len(records)), len(records))

    def search(self, query: str, limit: int) -> list[Chunk]:
        response = self.index.search(
            namespace=self.namespace, top_k=limit, inputs={"text": query}, fields=[]
        )
        return [self.chunks[int(hit.id)] for hit in response.result.hits]
