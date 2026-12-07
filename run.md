cd rag
conda activate symbiquest-rag
python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload


google/gemini-3.5-flash