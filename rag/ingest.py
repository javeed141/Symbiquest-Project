import argparse
import logging
from pathlib import Path

from pypdf.errors import PdfReadError

from policy_qa.documents import load_passages
from policy_qa.settings import PDF_PATH, ProviderError, SetupError, embeddings
from policy_qa.vectorstore import save_index


def main() -> int:
    parser = argparse.ArgumentParser(description="Build the local FAISS index for the policy PDF.")
    parser.add_argument("--pdf", type=Path, default=PDF_PATH, help="path to the policy PDF")
    args = parser.parse_args()
    logging.getLogger("pypdf").setLevel(logging.ERROR)

    try:
        passages = load_passages(args.pdf)
        if not passages:
            raise SetupError("The policy PDF contained no extractable text.")
        client = embeddings()
        print(f"Embedding {len(passages)} passages from {args.pdf.name}...", flush=True)
        vectors = []
        for start in range(0, len(passages), 32):
            batch = passages[start : start + 32]
            try:
                vectors.extend(client.embed_documents([passage.context for passage in batch]))
            except Exception as exc:
                raise ProviderError("Mistral embedding failed. Check the API key, quota, and connection.") from exc
        output = save_index(passages, vectors)
    except (OSError, PdfReadError, SetupError, ProviderError, ValueError) as exc:
        parser.exit(1, f"Error: {exc}\n")

    print(f"Saved {len(passages)} passages to {output}. Restart Streamlit or the API to load the rebuilt index.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
