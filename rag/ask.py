import argparse

from policy_qa.service import get_service, validate_question
from policy_qa.settings import ProviderError, SetupError


def main() -> int:
    parser = argparse.ArgumentParser(description="Ask a question about Suchitra Academy policies.")
    parser.add_argument("question", help="policy question, in quotes")
    args = parser.parse_args()
    try:
        question = validate_question(args.question)
        result = get_service().ask(question)
    except ValueError as exc:
        parser.error(str(exc))
    except (SetupError, ProviderError) as exc:
        parser.exit(1, f"Error: {exc}\n")

    print(result.answer)
    for citation in result.citations:
        section = f", {citation.section}" if citation.section else ""
        print(f"- {citation.policy}{section}, p. {citation.page}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
