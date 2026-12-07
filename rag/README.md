# Suchitra Academy Policy Q&A

From `rag/`, activate `symbiquest-rag` (Python 3.11), install `requirements.txt`, and copy `.env.example` to `.env`. Set `MISTRAL_API_KEY` and `GROQ_API_KEY`. Place the supplied PDF at `docs/suchitra-academy-policies.pdf`.

```bash
python ingest.py
python ask.py "How long does the school bus wait at the pickup point?"
python evaluate.py
python -m streamlit run streamlit_app.py  # one-page browser tester
python -m uvicorn main:app --reload  # optional API at POST /ask
```

`policy_qa/` contains the shared code. `docs/` holds the source PDF, `data/` holds the generated FAISS index, and `evals/` holds the questions and expected answers. After rebuilding the index, restart any running Streamlit or FastAPI process.

One PDF fits in an exact local FAISS index. Indexing once keeps question requests small and preserves the policy title, section, and PDF page for each passage. Mistral embeds the passages and questions. Groq selects evidence from retrieved excerpts, and Python formats citations from the stored metadata.

Live Streamlit spot checks returned the expected citations and abstained on an unlisted fee. The full live eval is unmeasured. Heading detection depends on this PDF’s layout, and four passages can miss evidence across sections. The eval checks concepts, sources, and abstention. Review the printed answers for nuance. With more time I’d measure retrieval recall on questions that span policies.
