"""UK statute retrieval: ingest legislation.gov.uk, chunk by provision, index with BM25.

Run ``uv run python -m claimscope.law build``. It writes web/data/law_chunks.json,
web/data/law_index.json and web/data/metrics_law.json, and the parity fixture the TypeScript
retriever in web/lib/law is tested against. This is deterministic lexical retrieval over a
small curated corpus, used as one tool by the investigation harness, not a vector store.
"""
