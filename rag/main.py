from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel

from policy_qa.service import Answer, get_service, validate_question
from policy_qa.settings import PDF_PATH, ProviderError, SetupError


app = FastAPI(title="Suchitra Academy Policy Q&A")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


class Question(BaseModel):
    question: str | None = None


@app.post("/ask", response_model=Answer)
def ask(request: Question | None = None) -> Answer:
    try:
        question = validate_question(request.question if request is not None else None)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    try:
        return get_service().ask(question)
    except SetupError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/handbook", response_class=FileResponse)
def handbook() -> FileResponse:
    if not PDF_PATH.is_file():
        raise HTTPException(status_code=404, detail="The policy handbook is unavailable.")
    return FileResponse(
        PDF_PATH,
        media_type="application/pdf",
        filename=PDF_PATH.name,
        content_disposition_type="inline",
    )
