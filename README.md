# Suchitra Academy Policy Q&A

A RAG-based Q&A tool over the ~100-page Suchitra Academy Policies PDF with policy/section/page citations and abstention on unanswerable questions. Includes a CLI (`rag/ask.py`), eval script (`rag/evaluate.py`), FastAPI service (`rag/`), Node/MongoDB account API (`server/`), and React UI (`frontend/`).

**Quick run (from `rag/`):** `python ingest.py` → `python ask.py "<question>"` → `python evaluate.py` (see [`rag/README.md`](rag/README.md), [`server/README.md`](server/README.md), and [`frontend/README.md`](frontend/README.md) for full setup & deploy).

## Key Design Decisions & Why
- **Local FAISS retrieval over full-prompt stuffing:** Indexing the PDF once (`ingest.py`) with Mistral embeddings into a local FAISS index keeps query latency/cost low and attaches exact policy title, section, and page metadata to every chunk.
- **Metadata-backed citations & strict abstention:** The OpenRouter LLM answers only from the retrieved excerpts, while Python formats citations from stored metadata rather than letting the model invent section names or page numbers.
- **Full-stack wrapper:** Added FastAPI + React + Node/MongoDB auth/history so the tool works both as a CLI/eval script and as a deployable web app.

## What Works Well
- Accurate factual lookups with exact policy, section, and page citations.
- Reliable abstention when questions are outside the document (no hallucinated policies).
- Fast local querying once the FAISS index is built, with reproducible CLI and `evaluate.py` runs.

## What Doesn’t & Why
- **Layout-dependent heading detection:** Section parsing relies on the PDF's formatting; irregular headings or tables can split context awkwardly.
- **Top-4 retrieval limit:** Fetching only 4 passages can miss answers that require combining rules spread across multiple sections or policies.
- **Heuristic eval scoring:** `evaluate.py` checks expected concepts, cited sources, and abstention rather than full semantic equivalence, so nuanced answers still need manual review.

## What I’d Change With More Time
- Add hybrid search (BM25 + dense embeddings) with a reranker and higher/adaptive `k` to improve recall on multi-section questions.
- Improve PDF table/layout parsing and add an LLM-as-a-judge step alongside keyword checks in `evaluate.py`.
