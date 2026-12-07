import streamlit as st

from policy_qa.service import get_service, validate_question
from policy_qa.settings import INDEX_PATH, MAX_QUESTION_LENGTH, ProviderError, SetupError


EXAMPLES = {
    "Food policy": "What is the school's policy on non-vegetarian food?",
    "Missed schoolwork": "If a student is absent for a week, what happens to their pending work?",
    "Unlisted tuition fee": "What is the exact annual tuition fee for Grade 7 in 2027–28?",
}


def select_example(question: str) -> None:
    st.session_state.policy_question = question
    st.session_state.pop("policy_answer", None)


def main() -> None:
    st.set_page_config(page_title="Suchitra Academy Policy Q&A")
    st.title("Suchitra Academy Policy Q&A")
    st.write("Ask about the school policy handbook and check the cited sections and pages.")

    if not INDEX_PATH.is_file():
        st.info("To enable answers, add the API keys to `rag/.env` and run `python ingest.py` from `rag/`.")

    st.caption("Try an example")
    columns = st.columns(len(EXAMPLES))
    for column, (label, example) in zip(columns, EXAMPLES.items(), strict=True):
        column.button(label, width="stretch", on_click=select_example, args=(example,))

    with st.form("policy_question_form"):
        question = st.text_area(
            "Policy question",
            key="policy_question",
            placeholder="How long can a student borrow a library book?",
            max_chars=MAX_QUESTION_LENGTH,
            height=105,
        )
        submitted = st.form_submit_button("Ask", type="primary")

    if submitted:
        st.session_state.pop("policy_answer", None)
        try:
            question = validate_question(question)
            with st.spinner("Searching the policy handbook…"):
                st.session_state.policy_answer = get_service().ask(question)
        except ValueError as exc:
            st.warning(str(exc))
        except (SetupError, ProviderError) as exc:
            st.error(str(exc))

    answer = st.session_state.get("policy_answer")
    if answer is None:
        return

    with st.container(border=True):
        st.subheader("Answer")
        if answer.abstained:
            st.warning(answer.answer)
        else:
            st.markdown(answer.answer)
            st.markdown("**Policy citations**")
            for citation in answer.citations:
                parts = [citation.policy]
                if citation.section:
                    parts.append(citation.section)
                parts.append(f"PDF page {citation.page}")
                st.markdown("- " + " · ".join(parts))


if __name__ == "__main__":
    main()
