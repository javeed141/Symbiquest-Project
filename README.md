# Suchitra Academy Policy Guide

Run the React frontend, FastAPI policy API, and Node.js account API in three separate terminals. Start each terminal at the project root.

## First-time setup

Use Node.js 22 or later and the `symbiquest-rag` Conda environment. Create the environment only if it is missing.

```bash
conda create -n symbiquest-rag python=3.11
```

- In `rag/.env`, set `MISTRAL_API_KEY` and `OPENROUTER_API_KEY`. Use [`rag/.env.example`](rag/.env.example) for the variable names.
- In `server/.env`, set `MONGODB_URI` and `JWT_SECRET`. Use [`server/.env.example`](server/.env.example) for the defaults. Run `openssl rand -hex 32` to generate a JWT secret for a new setup.
- If you use MongoDB Atlas, use its connection URI. If your URI points to local MongoDB, start your local instance first. On Linux with `mongod` installed as a systemd service, run `sudo systemctl start mongod`.
- Place the policy PDF at `rag/docs/suchitra-academy-policies.pdf`. If `rag/data/policy-index.zip` is missing or the PDF has changed, run `python ingest.py` from `rag/` after installing the Python dependencies.

## Terminal 1 · FastAPI policy API

```bash
cd rag
conda activate symbiquest-rag
python -m pip install -r requirements.txt  # first setup or after requirements change
test -f data/policy-index.zip || python ingest.py
python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

## Terminal 2 · Node.js account API

```bash
cd server
npm ci  # first setup or after the lockfile changes
npm start
```

## Terminal 3 · React frontend

```bash
cd frontend
npm ci  # first setup or after the lockfile changes
npm run dev
```

Open `http://localhost:5173` for the public guide, `/sign-in` to sign in, or `/chat` for saved conversations. FastAPI runs on port `8000`, and the account API runs on port `3001`. If a port is already in use by the project, reuse that process or stop it in its own terminal with `Ctrl+C` before restarting.

## Optional Streamlit tester

```bash
cd rag
conda activate symbiquest-rag
python -m streamlit run streamlit_app.py
```

See the [policy API and evaluation guide](rag/README.md), [account API guide](server/README.md), and [frontend guide](frontend/README.md) for component details.
