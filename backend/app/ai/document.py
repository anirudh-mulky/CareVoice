"""A discharge summary as text: typed, from a PDF's text layer, or read from a photo.

Text and text PDFs need no AI at all, so they work in demo mode. A photo (or a scanned PDF)
needs a vision model: the active LLM reads it if it can (read_document), otherwise the nurse
is asked to upload the PDF or paste the text. A failed read is never guessed at.
"""

import asyncio
import io
import logging
from dataclasses import dataclass
from typing import Literal

from app.core.errors import AppError
from app.providers.base import DocumentReader, ProviderError
from app.providers.registry import ProviderRegistry

logger = logging.getLogger("carevoice.ai.document")

MAX_BYTES = 10_000_000
IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp"}
PDF = "application/pdf"
TEXT = "text/plain"
ACCEPTED = IMAGE_TYPES | {PDF, TEXT}
MIN_TEXT_CHARS = 40  # less than this from a PDF's text layer means it is a scan

ReadVia = Literal["text", "pdf_text", "photo"]


@dataclass(frozen=True)
class DocumentText:
    text: str
    read_via: ReadVia


def _pdf_text(data: bytes) -> str:
    from pypdf import PdfReader
    from pypdf.errors import PdfReadError

    try:
        reader = PdfReader(io.BytesIO(data))
        # layout mode keeps "Name: X    Age/Sex: 68/M" on one row with its spacing.
        return "\n".join(
            (page.extract_text(extraction_mode="layout") or "") for page in reader.pages[:6]
        ).strip()
    except (PdfReadError, ValueError, KeyError, TypeError) as exc:
        raise AppError(422, "unreadable_document", "This PDF could not be opened.") from exc


def media_type(content_type: str) -> str:
    return content_type.split(";")[0].strip().lower()


async def summary_text(providers: ProviderRegistry, data: bytes, content_type: str) -> DocumentText:
    kind = media_type(content_type)
    if kind not in ACCEPTED:
        raise AppError(
            415,
            "unsupported_document",
            "Upload a photo (JPEG or PNG), a PDF, or paste the summary as text.",
        )
    if not data.strip():
        raise AppError(422, "empty_document", "The summary is empty.")
    if len(data) > MAX_BYTES:
        raise AppError(413, "document_too_large", "The file is too large (10 MB at most).")

    if kind == TEXT:
        return DocumentText(data.decode("utf-8", errors="replace").strip(), "text")
    if kind == PDF:
        text = _pdf_text(data)
        if len(text) >= MIN_TEXT_CHARS:
            return DocumentText(text, "pdf_text")

    # Readers in order: Gemini (if its key is set), then the LLM's own vision model.
    llm = providers.llm
    readers: list[DocumentReader] = [r for r in (getattr(providers, "photo_reader", None),) if r]
    if llm is not providers.demo_llm and isinstance(llm, DocumentReader):
        readers.append(llm)
    if not readers:
        raise AppError(
            422,
            "photo_needs_ai",
            "Reading a photo needs the AI key (real mode). Upload the hospital's PDF of the "
            "summary, or paste its text.",
        )
    text = ""
    for reader in readers:
        try:
            text = await reader.read_document(data, kind)
            break
        except ProviderError as exc:
            logger.warning("read_document by %s failed: %s", getattr(reader, "name", "?"), exc)
    if not text:
        raise AppError(
            502,
            "document_not_read",
            "The photo could not be read. Take it again in good light, flat and in focus, or "
            "paste the text.",
        )
    return DocumentText(text, "photo")


MAX_PAGES = 10


async def pages_text(providers: ProviderRegistry, pages: list[tuple[bytes, str]]) -> DocumentText:
    """Several pages of one summary (photos, or PDFs) -> one text, in page order.

    Each page is read on its own, then the texts are joined as one document, so a medicine
    list that runs onto page 2 is still one list. Any photo makes it a photo read, so staff
    are told to check every line. A page that cannot be read stops the read and says which.
    """
    if not pages:
        raise AppError(422, "empty_document", "Take a photo of the summary first.")
    if len(pages) > MAX_PAGES:
        raise AppError(
            413,
            "too_many_pages",
            f"A summary can have {MAX_PAGES} pages at most. Leave out blank ones.",
        )
    if any(media_type(content_type) == TEXT for _, content_type in pages):
        raise AppError(415, "unsupported_document", "Pages must be photos or PDFs.")

    async def read(n: int, data: bytes, content_type: str) -> DocumentText:
        try:
            return await summary_text(providers, data, content_type)
        except AppError as exc:
            if len(pages) == 1:
                raise
            raise AppError(exc.status, exc.code, f"Page {n}: {exc.message}", {"page": n}) from exc

    # The pages are read at the same time (a 4-page summary takes about as long as one page);
    # gather keeps their order, and the first page that fails is the one reported.
    documents = await asyncio.gather(
        *(read(n, data, kind) for n, (data, kind) in enumerate(pages, start=1))
    )
    read_via: ReadVia = "photo" if any(d.read_via == "photo" for d in documents) else "pdf_text"
    return DocumentText("\n".join(d.text.strip() for d in documents), read_via)
