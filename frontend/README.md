# Suchitra Academy Policy Guide

Start FastAPI from `rag/` with the Python environment active and the policy index built.

```bash
conda activate symbiquest-rag
python -m uvicorn main:app --reload
```

In a second terminal, run these commands from `frontend/`.

```bash
npm ci
npm run dev
```

Open `http://localhost:5173`. Vite forwards `/api/ask` and `/api/handbook` to FastAPI on port `8000`. Set `POLICY_API_TARGET` when starting Vite to use a different backend address. API credentials belong in `rag/.env`.

On a browser with speech recognition, select **Use microphone**, grant permission, and speak your question in English. The app displays and submits the transcript when you finish speaking. On unsupported browsers you can type the question. The browser handles speech recognition and may use its own online service. FastAPI receives the transcript as text.

Run `npm run build` to build the site and `npm run preview` to check the build with FastAPI running.
