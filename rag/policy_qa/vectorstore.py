import json
from dataclasses import asdict, dataclass
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import BadZipFile, ZipFile

import faiss
import numpy as np

from .settings import EMBEDDING_MODEL, INDEX_PATH, SetupError


@dataclass(frozen=True)
class Passage:
    text: str
    policy: str
    section: str | None
    page: int

    @property
    def context(self) -> str:
        title = f"{self.policy} / {self.section}" if self.section else self.policy
        return f"{title}\n{self.text}"


def normalize(vectors: list[list[float]]) -> np.ndarray:
    matrix = np.array(vectors, dtype=np.float32, order="C")
    if matrix.ndim != 2 or not matrix.size:
        raise ValueError("Expected a non-empty embedding matrix.")
    lengths = np.linalg.norm(matrix, axis=1)
    if not np.isfinite(lengths).all() or np.any(lengths == 0):
        raise ValueError("Received an invalid embedding vector.")
    faiss.normalize_L2(matrix)
    return matrix


def save_index(passages: list[Passage], vectors: list[list[float]], path: Path = INDEX_PATH) -> Path:
    if len(passages) != len(vectors):
        raise ValueError("The number of embeddings did not match the number of passages.")
    matrix = normalize(vectors)
    index = faiss.IndexFlatIP(matrix.shape[1])
    index.add(matrix)
    metadata = {"embedding_model": EMBEDDING_MODEL, "passages": [asdict(p) for p in passages]}

    # Publish the vectors and their matching metadata together.
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, prefix=".policy-index-", delete=False) as stream:
        temporary = Path(stream.name)
    try:
        with ZipFile(temporary, "w") as bundle:
            bundle.writestr("index.faiss", faiss.serialize_index(index).tobytes())
            bundle.writestr("passages.json", json.dumps(metadata, ensure_ascii=False))
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)
    return path


@dataclass
class PolicyIndex:
    index: faiss.Index
    passages: list[Passage]

    @classmethod
    def load(cls, path: Path = INDEX_PATH) -> "PolicyIndex":
        if not path.is_file():
            raise SetupError("Policy index is missing. Run python ingest.py from rag/.")
        try:
            with ZipFile(path) as bundle:
                metadata = json.loads(bundle.read("passages.json"))
                if metadata["embedding_model"] != EMBEDDING_MODEL:
                    raise ValueError("Embedding model changed.")
                passages = [Passage(**item) for item in metadata["passages"]]
                index = faiss.deserialize_index(np.frombuffer(bundle.read("index.faiss"), dtype=np.uint8))
            if not passages or index.ntotal != len(passages):
                raise ValueError("Vector and passage counts disagree.")
        except (BadZipFile, KeyError, OSError, RuntimeError, TypeError, ValueError) as exc:
            raise SetupError("Policy index is invalid or incompatible. Rebuild it with python ingest.py.") from exc
        return cls(index, passages)

    def search(self, vector: list[float], limit: int = 4) -> list[Passage]:
        query = normalize([vector])
        if query.shape[1] != self.index.d:
            raise SetupError("Embedding dimension changed. Rebuild with python ingest.py.")
        _, rows = self.index.search(query, min(limit, len(self.passages)))
        return [self.passages[row] for row in rows[0]]
