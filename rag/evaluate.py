import json
import re
import sys

from policy_qa.service import Answer, get_service
from policy_qa.settings import RAG_ROOT, ProviderError, SetupError


def citation_key(source: dict) -> tuple[str, str | None, int]:
    return source["policy"], source["section"], source["page"]


def score_answer(case: dict, result: Answer) -> tuple[bool, bool]:
    expected = {citation_key(source) for source in case["sources"]}
    observed = {citation_key(source.model_dump()) for source in result.citations}
    if not expected:
        return result.abstained, not observed

    concepts_matched = not result.abstained and all(
        re.search(pattern, result.answer, re.IGNORECASE) for pattern in case["required_patterns"]
    )
    # All expected sections must appear. Additional citations on those pages
    # are allowed and printed so a reviewer can judge their relevance.
    allowed_pages = {(policy, page) for policy, _, page in expected}
    citations_matched = expected <= observed and all(
        (policy, page) in allowed_pages for policy, _, page in observed
    )
    return concepts_matched, citations_matched


def main() -> int:
    cases = json.loads((RAG_ROOT / "evals" / "questions.json").read_text(encoding="utf-8"))
    try:
        service = get_service()
    except SetupError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    answerable = sum(bool(case["sources"]) for case in cases)
    unanswerable = len(cases) - answerable
    concepts = citations = abstentions = passed = errors = 0
    for case in cases:
        print(f"\n{case['id']}: {case['question']}")
        print(f"  Expected: {case['expected_answer']}")
        try:
            result = service.ask(case["question"])
        except (SetupError, ProviderError) as exc:
            errors += 1
            print(f"  Error: {exc}")
            continue

        content_ok, citations_ok = score_answer(case, result)
        if case["sources"]:
            concepts += content_ok
            citations += citations_ok
        else:
            abstentions += content_ok and citations_ok
        passed += content_ok and citations_ok
        print(f"  Actual: {result.answer}")
        print("  Citations:", [source.model_dump() for source in result.citations])
        print(f"  Content or abstention: {'PASS' if content_ok else 'FAIL'}")
        print(f"  Citations: {'PASS' if citations_ok else 'FAIL'}")

    print(f"\nExpected concepts: {concepts}/{answerable}")
    print(f"Expected citations: {citations}/{answerable}")
    print(f"Correct abstentions: {abstentions}/{unanswerable}")
    print(f"Cases passing both checks: {passed}/{len(cases)}. Runtime errors: {errors}.")
    print("Concept matches are a heuristic. Review the printed answers for contradictions or missing nuance.")
    return int(passed != len(cases))


if __name__ == "__main__":
    raise SystemExit(main())
