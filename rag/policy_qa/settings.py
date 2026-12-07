import os
from pathlib import Path

from dotenv import load_dotenv
from langchain_mistralai import MistralAIEmbeddings


RAG_ROOT = Path(__file__).resolve().parents[1]
PDF_PATH = RAG_ROOT / "docs" / "suchitra-academy-policies.pdf"
INDEX_PATH = RAG_ROOT / "data" / "policy-index.zip"
EMBEDDING_MODEL = "mistral-embed"
CHAT_MODEL = "deepseek/deepseek-v4.1-flash-1017"
MAX_QUESTION_LENGTH = 2000


class SetupError(RuntimeError):
    pass


class ProviderError(RuntimeError):
    pass


def require_key(name: str) -> str:
    load_dotenv(RAG_ROOT / ".env")
    key = os.getenv(name, "").strip()
    if not key:
        raise SetupError(f"Set {name} in rag/.env or the environment.")
    return key


def embeddings() -> MistralAIEmbeddings:
    return MistralAIEmbeddings(
        model=EMBEDDING_MODEL,
        api_key=require_key("MISTRAL_API_KEY"),
        timeout=30,
        max_retries=3,
        wait_time=2,
    )
