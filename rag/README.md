# Suchitra Academy Policy Q&A

From `rag/`, set `MISTRAL_API_KEY` and `OPENROUTER_API_KEY` in `.env` using `.env.example` as a template. Place the supplied PDF at `docs/suchitra-academy-policies.pdf`. See the [project startup guide](../README.md) for React and the account API.

```bash
conda activate symbiquest-rag
python -m pip install -r requirements.txt  # first setup or after requirements change
python ingest.py  # when the index is missing or the PDF has changed
python ask.py "How long does the school bus wait at the pickup point?"
python evaluate.py
python -m streamlit run streamlit_app.py  # one-page browser tester
python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

`policy_qa/` contains the shared code. `docs/` holds the source PDF, `data/` holds the generated FAISS index, and `evals/` holds the questions and expected answers. After rebuilding the index, restart any running Streamlit or FastAPI process.

One PDF fits in an exact local FAISS index. Indexing once keeps question requests small and preserves the policy title, section, and PDF page for each passage. Mistral embeds the passages and questions. The model accessed through OpenRouter selects evidence from retrieved excerpts, and Python formats citations from the stored metadata.

The previous Groq configuration scored 8/10 on the live eval. The OpenRouter configuration has been checked with simulated responses. Heading detection depends on this PDF’s layout, and four passages can miss evidence across sections. The eval checks concepts, sources, and abstention. Review the printed answers for nuance. With more time I’d measure retrieval recall on questions that span policies.
