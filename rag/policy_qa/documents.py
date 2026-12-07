import re
from collections.abc import Iterator
from pathlib import Path

from langchain_text_splitters import RecursiveCharacterTextSplitter
from pypdf import PdfReader

from .settings import SetupError
from .vectorstore import Passage


DEPARTMENT = re.compile(r"^Department Name\s*:", re.IGNORECASE)
POLICY_NUMBER = re.compile(r"^Policy (?:Number|No\.?)\s*:", re.IGNORECASE)
SECTION = re.compile(r"^(?:●\s*|\d+[.)]\s*)?([A-Z][^:,;]{1,85})\s*:$")
END_MATTER = {"document details:", "sign off by:"}
UNLABELED_POLICY = "Suchitra Academy School Policies"
INVISIBLE = str.maketrans("", "", "\u200b\ufeff\x00")


def read_sections(path: Path) -> Iterator[Passage]:
    if not path.is_file():
        raise SetupError(f"PDF not found at {path}. Copy the policy PDF there or pass --pdf.")

    reader = PdfReader(path)
    lines = []
    for page, pdf_page in enumerate(reader.pages, start=1):
        for raw in pdf_page.extract_text(extraction_mode="layout").splitlines():
            line = " ".join(raw.translate(INVISIBLE).split())
            if line and line != str(page):
                lines.append((page, line))

    # Titles precede department metadata, sometimes on the previous page.
    titles = {
        i - 1
        for i in range(1, len(lines) - 1)
        if DEPARTMENT.match(lines[i][1]) and POLICY_NUMBER.match(lines[i + 1][1])
    }
    policy = UNLABELED_POLICY
    section = None
    page = 1
    body = []
    end_matter = False
    for i, (line_page, line) in enumerate(lines):
        title = i in titles
        heading = SECTION.fullmatch(line)
        end = line.casefold() in END_MATTER
        if body and (line_page != page or title or heading or end):
            yield Passage("\n".join(body), policy, section, page)
            body = []
        page = line_page
        if title:
            policy, section, end_matter = line, None, False
        elif end:
            end_matter = True
        elif end_matter or DEPARTMENT.match(line) or POLICY_NUMBER.match(line):
            continue
        elif heading:
            section = heading.group(1).strip()
        else:
            body.append(line)
    if body:
        yield Passage("\n".join(body), policy, section, page)


def load_passages(path: Path) -> list[Passage]:
    splitter = RecursiveCharacterTextSplitter(chunk_size=1000, chunk_overlap=200)
    return [
        Passage(text, part.policy, part.section, part.page)
        for part in read_sections(path)
        for text in splitter.split_text(part.text)
    ]
