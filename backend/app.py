import io
import json
import logging
import math
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
import warnings
import zipfile
from collections import deque
from pathlib import Path

import fitz
import firebase_admin
import img2pdf
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials
from firebase_admin.exceptions import FirebaseError
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from google.auth.exceptions import DefaultCredentialsError
from fastapi.responses import FileResponse, Response
from PIL import Image
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse


logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO"))
logger = logging.getLogger("file-converter")

FIREBASE_PROJECT_ID = os.getenv("FIREBASE_PROJECT_ID", "file-converter-6f6eb")
MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_BYTES", str(100 * 1024 * 1024)))
MAX_PDF_PAGES = int(os.getenv("MAX_PDF_PAGES", "200"))
MAX_PDF_TEXT_EDITS = 5000
CONVERSION_TIMEOUT_SECONDS = int(os.getenv("CONVERSION_TIMEOUT_SECONDS", "120"))
RATE_LIMIT_REQUESTS_PER_MINUTE = int(os.getenv("RATE_LIMIT_REQUESTS_PER_MINUTE", "10"))
RATE_LIMIT_WINDOW_SECONDS = 60
MAX_RENDER_PIXELS = 40_000_000
Image.MAX_IMAGE_PIXELS = MAX_RENDER_PIXELS
warnings.filterwarnings("error", category=Image.DecompressionBombWarning)
ALLOWED_OPERATIONS = {
    "docx-to-pdf": {".docx"},
    "ppt-to-pdf": {".ppt", ".pptx"},
    "pdf-to-docx": {".pdf"},
    "pdf-to-image": {".pdf"},
    "docx-to-image": {".docx"},
    "images-to-pdf": {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif", ".tif", ".tiff"},
}
IMAGE_FORMATS = {"jpeg", "png", "webp"}
PROTECTED_API_PATHS = {"/api/convert", "/api/pdf/text", "/api/pdf/edit-text"}

if RATE_LIMIT_REQUESTS_PER_MINUTE < 1:
    raise ValueError("RATE_LIMIT_REQUESTS_PER_MINUTE must be at least 1.")


class FirebaseAdminUnavailable(Exception):
    pass


class InvalidFirebaseToken(Exception):
    pass


_firebase_app = None
_firebase_app_lock = threading.Lock()


def _get_firebase_app():
    global _firebase_app
    with _firebase_app_lock:
        if _firebase_app is not None:
            return _firebase_app

        service_account_json = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON")
        try:
            credential = (
                credentials.Certificate(json.loads(service_account_json))
                if service_account_json
                else credentials.ApplicationDefault()
            )
            _firebase_app = firebase_admin.initialize_app(
                credential,
                {"projectId": FIREBASE_PROJECT_ID},
            )
        except (DefaultCredentialsError, ValueError) as error:
            logger.exception("Firebase Admin credentials are unavailable or invalid.")
            raise FirebaseAdminUnavailable from error
        return _firebase_app


def _verify_firebase_id_token(token: str) -> dict:
    try:
        return firebase_auth.verify_id_token(
            token,
            app=_get_firebase_app(),
            check_revoked=False,
        )
    except (firebase_auth.InvalidIdTokenError, ValueError) as error:
        raise InvalidFirebaseToken from error
    except FirebaseError as error:
        logger.exception("Firebase ID token verification failed.")
        raise FirebaseAdminUnavailable from error


class SlidingWindowRateLimiter:
    def __init__(self, limit: int, window_seconds: int):
        self.limit = limit
        self.window_seconds = window_seconds
        self.requests: dict[str, deque[float]] = {}
        self.lock = threading.Lock()
        self.next_cleanup = 0.0

    def check(self, key: str, now: float | None = None) -> int | None:
        current_time = time.monotonic() if now is None else now
        cutoff = current_time - self.window_seconds
        with self.lock:
            if current_time >= self.next_cleanup:
                for existing_key, timestamps in list(self.requests.items()):
                    while timestamps and timestamps[0] <= cutoff:
                        timestamps.popleft()
                    if not timestamps:
                        del self.requests[existing_key]
                self.next_cleanup = current_time + self.window_seconds

            timestamps = self.requests.setdefault(key, deque())
            while timestamps and timestamps[0] <= cutoff:
                timestamps.popleft()
            if len(timestamps) >= self.limit:
                return max(1, math.ceil(self.window_seconds - (current_time - timestamps[0])))

            timestamps.append(current_time)
            return None


rate_limiter = SlidingWindowRateLimiter(
    RATE_LIMIT_REQUESTS_PER_MINUTE,
    RATE_LIMIT_WINDOW_SECONDS,
)


class FirebaseAuthRateLimitMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if (
            scope["type"] != "http"
            or scope["path"] not in PROTECTED_API_PATHS
            or scope["method"] == "OPTIONS"
        ):
            await self.app(scope, receive, send)
            return

        headers = dict(scope.get("headers", []))
        authorization = headers.get(b"authorization", b"").decode("latin-1")
        scheme, separator, token = authorization.partition(" ")
        if (
            not separator
            or scheme.lower() != "bearer"
            or not token
            or token.strip() != token
        ):
            response = JSONResponse(
                status_code=401,
                content={"detail": "Sign in is required to use conversion services."},
                headers={"WWW-Authenticate": "Bearer"},
            )
            await response(scope, receive, send)
            return

        try:
            decoded_token = await run_in_threadpool(_verify_firebase_id_token, token)
        except InvalidFirebaseToken:
            response = JSONResponse(
                status_code=401,
                content={"detail": "Your sign-in session is invalid or expired. Please sign in again."},
                headers={"WWW-Authenticate": "Bearer"},
            )
            await response(scope, receive, send)
            return
        except FirebaseAdminUnavailable:
            response = JSONResponse(
                status_code=503,
                content={"detail": "Authentication service is temporarily unavailable."},
            )
            await response(scope, receive, send)
            return

        user_id = decoded_token.get("uid")
        if not isinstance(user_id, str) or not user_id:
            response = JSONResponse(
                status_code=401,
                content={"detail": "Your sign-in session is invalid. Please sign in again."},
                headers={"WWW-Authenticate": "Bearer"},
            )
            await response(scope, receive, send)
            return

        retry_after = rate_limiter.check(user_id)
        if retry_after is not None:
            response = JSONResponse(
                status_code=429,
                content={"detail": "Too many requests. Please wait before trying again."},
                headers={"Retry-After": str(retry_after)},
            )
            await response(scope, receive, send)
            return

        scope.setdefault("state", {})["firebase_user"] = decoded_token
        await self.app(scope, receive, send)


app = FastAPI(title="File Converter API", docs_url=None, redoc_url=None)
app.add_middleware(FirebaseAuthRateLimitMiddleware)
origins = [origin.strip() for origin in os.getenv("CORS_ORIGINS", "").split(",") if origin.strip()]
if origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_methods=["GET", "POST"],
        allow_headers=["Authorization", "Content-Type"],
        expose_headers=["Retry-After", "X-Pdf-Edit-Warning"],
    )


class ConversionError(Exception):
    pass


@app.get("/api/health")
def health():
    return {"status": "ok"}


def _validate_pdf_document(document) -> None:
    if document.is_encrypted:
        raise ConversionError("Password-protected PDFs are not supported.")
    if not 1 <= document.page_count <= MAX_PDF_PAGES:
        raise ConversionError(f"PDFs must contain between 1 and {MAX_PDF_PAGES} pages.")


def _check_pdf_pages(path: Path) -> None:
    try:
        with fitz.open(path) as document:
            _validate_pdf_document(document)
    except ConversionError:
        raise
    except Exception as error:
        raise ConversionError("The PDF is invalid or could not be opened.") from error


def _open_pdf_bytes(payload: bytes):
    try:
        document = fitz.open(stream=payload, filetype="pdf")
        _validate_pdf_document(document)
        return document
    except ConversionError:
        if "document" in locals():
            document.close()
        raise
    except Exception as error:
        if "document" in locals():
            document.close()
        raise ConversionError("The PDF is invalid or could not be opened.") from error


async def _read_pdf_upload(upload: UploadFile) -> bytes:
    try:
        if Path(upload.filename or "").suffix.lower() != ".pdf":
            raise HTTPException(status_code=415, detail="Please upload a PDF file.")
        payload = await upload.read(MAX_UPLOAD_BYTES + 1)
        if len(payload) > MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"Upload size exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.",
            )
        return payload
    finally:
        await upload.close()


def _pdf_span_id(page_number: int, block_index: int, line_index: int, span_index: int) -> str:
    return f"{page_number}:{block_index}:{line_index}:{span_index}"


def _iter_pdf_spans(page):
    for block_index, block in enumerate(page.get_text("dict")["blocks"]):
        if block.get("type") != 0:
            continue
        for line_index, line in enumerate(block.get("lines", [])):
            direction = line.get("dir", (1, 0))
            if abs(direction[1]) > 0.02 or direction[0] < 0:
                continue
            for span_index, span in enumerate(line.get("spans", [])):
                text = span.get("text", "")
                if text.strip():
                    yield block_index, line_index, span_index, line, span


def _describe_pdf_spans(document) -> list[dict]:
    result = []
    for page_index in range(document.page_count):
        page = document[page_index]
        page_number = page_index + 1
        for block_index, line_index, span_index, line, span in _iter_pdf_spans(page):
            x0, y0, x1, y1 = span["bbox"]
            origin_x, origin_y = span["origin"]
            flags = int(span.get("flags", 0))
            color = int(span.get("color", 0))
            result.append({
                "id": _pdf_span_id(page_number, block_index, line_index, span_index),
                "page": page_number,
                "text": span["text"],
                "bbox": [x0, y0, x1, y1],
                "origin": [origin_x, origin_y],
                "font": span.get("font", "Helvetica"),
                "size": float(span.get("size", 12)),
                "color": f"#{(color >> 16) & 255:02x}{(color >> 8) & 255:02x}{color & 255:02x}",
                "bold": bool(flags & 16),
                "italic": bool(flags & 2),
            })
    return result


def _span_from_id(document, span_id: str):
    parts = span_id.split(":")
    if len(parts) != 4 or not all(part.isdigit() for part in parts):
        raise ConversionError("A text edit refers to an invalid PDF text position.")
    page_number, block_index, line_index, span_index = map(int, parts)
    if not 1 <= page_number <= document.page_count:
        raise ConversionError("A text edit refers to a page that is not in this PDF.")
    page = document[page_number - 1]
    blocks = page.get_text("dict")["blocks"]
    if block_index >= len(blocks):
        raise ConversionError("The PDF changed before the text edit could be applied.")
    block = blocks[block_index]
    lines = block.get("lines", [])
    if line_index >= len(lines):
        raise ConversionError("The PDF changed before the text edit could be applied.")
    spans = lines[line_index].get("spans", [])
    if span_index >= len(spans) or not spans[span_index].get("text", "").strip():
        raise ConversionError("The selected PDF text could not be found.")
    if abs(lines[line_index].get("dir", (1, 0))[1]) > 0.02:
        raise ConversionError("Rotated PDF text cannot be edited in place.")
    return page, spans[span_index]


def _standard_pdf_font(font_name: str, bold: bool, italic: bool) -> str:
    normalized = font_name.lower()
    if "courier" in normalized or "mono" in normalized:
        return "cobi" if bold and italic else "cobo" if bold else "coit" if italic else "cour"
    if "times" in normalized or "serif" in normalized:
        return "tibi" if bold and italic else "tibo" if bold else "tiit" if italic else "tiro"
    return "hebi" if bold and italic else "hebo" if bold else "heit" if italic else "helv"


def _normalize_pdf_font_name(font_name: str) -> str:
    return re.sub(r"^[A-Z]{6}\+", "", font_name, flags=re.IGNORECASE).lower()


def _font_supports_text(font_data: bytes, text: str) -> bool:
    try:
        font = fitz.Font(fontbuffer=font_data)
        return all(character.isspace() or font.has_glyph(ord(character)) for character in text)
    except Exception as error:
        logger.warning("Could not inspect an embedded PDF font: %s", error)
        return False


def _font_for_pdf_span(document, page, span, text: str, font_cache: dict, warnings: set[str]) -> str:
    font_name = span.get("font", "Helvetica")
    bold = bool(span.get("flags", 0) & 16)
    italic = bool(span.get("flags", 0) & 2)
    fallback = _standard_pdf_font(font_name, bold, italic)
    normalized_name = _normalize_pdf_font_name(font_name)
    cache_key = (page.number, normalized_name)
    if cache_key in font_cache:
        cached_data, cached_name = font_cache[cache_key]
        if cached_data and _font_supports_text(cached_data, text):
            if cached_name:
                return cached_name
            embedded_name = f"FEdit{page.number}_{len(font_cache)}"
            try:
                page.insert_font(fontname=embedded_name, fontbuffer=cached_data)
                font_cache[cache_key] = (cached_data, embedded_name)
                return embedded_name
            except Exception as error:
                logger.warning("Could not embed PDF font %s; using a standard font: %s", font_name, error)
                warnings.add("Some original fonts were unavailable; a standard substitute was used.")
                return fallback
        if cached_data:
            warnings.add("Some original fonts lacked the replacement characters; a standard substitute was used.")
            return fallback
        return fallback

    matching_font_found = False
    for font_info in page.get_fonts(full=True):
        xref, _, _, base_font = font_info[:4]
        candidate = _normalize_pdf_font_name(base_font)
        if not xref or candidate != normalized_name:
            continue
        matching_font_found = True
        try:
            _, _, _, font_data = document.extract_font(xref)
            if font_data:
                if _font_supports_text(font_data, text):
                    embedded_name = f"FEdit{page.number}_{len(font_cache)}"
                    page.insert_font(fontname=embedded_name, fontbuffer=font_data)
                    font_cache[cache_key] = (font_data, embedded_name)
                    return embedded_name
                font_cache[cache_key] = (font_data, None)
                warnings.add("Some original fonts lacked the replacement characters; a standard substitute was used.")
                return fallback
        except Exception as error:
            logger.warning("Could not embed PDF font %s; using a standard font: %s", font_name, error)
            warnings.add("Some original fonts were unavailable; a standard substitute was used.")
            break

    font_cache[cache_key] = (None, None)
    if matching_font_found or not normalized_name.startswith(("helvetica", "times-roman", "timesroman", "courier")):
        warnings.add("Some original fonts were unavailable; a standard substitute was used.")
    return fallback


def _apply_pdf_text_edits(payload: bytes, edits: list[dict]) -> tuple[bytes, set[str]]:
    document = _open_pdf_bytes(payload)
    warnings = set()
    font_cache = {}
    try:
        replacements = []
        seen_ids = set()
        for edit in edits:
            if not isinstance(edit, dict):
                raise ConversionError("Text edits must be objects.")
            span_id = edit.get("id")
            text = edit.get("text")
            original_text = edit.get("originalText")
            if (
                not isinstance(span_id, str)
                or not isinstance(text, str)
                or len(text) > 10_000
                or not isinstance(original_text, str)
            ):
                raise ConversionError("A text edit is malformed or too long.")
            if span_id in seen_ids:
                raise ConversionError("A PDF text position can only be edited once per request.")
            seen_ids.add(span_id)
            page, span = _span_from_id(document, span_id)
            if span["text"] != original_text:
                raise ConversionError("The PDF text no longer matches the selected line. Reopen the PDF and try again.")
            font_name = _font_for_pdf_span(document, page, span, text, font_cache, warnings)
            replacements.append((page, span, text, font_name))

        pages_to_redact = {}
        for page, span, _, _ in replacements:
            x0, y0, x1, y1 = span["bbox"]
            rect = fitz.Rect(x0, y0, x1, y1)
            pages_to_redact.setdefault(page.number, (page, []))[1].append(rect)

        for page, rects in pages_to_redact.values():
            for rect in rects:
                page.add_redact_annot(rect, fill=(1, 1, 1), cross_out=False)
            page.apply_redactions(images=0, graphics=0, text=0)

        for page, span, text, font_name in replacements:
            if text:
                color = int(span.get("color", 0))
                rgb_color = ((color >> 16 & 255) / 255, (color >> 8 & 255) / 255, (color & 255) / 255)
                try:
                    page.insert_text(
                        span["origin"],
                        text,
                        fontname=font_name,
                        fontsize=span.get("size", 12),
                        color=rgb_color,
                        overlay=True,
                    )
                except Exception as error:
                    raise ConversionError("Could not place replacement text using this PDF's font.") from error
        return document.tobytes(garbage=4, deflate=True), warnings
    finally:
        document.close()


@app.post("/api/pdf/text")
async def extract_pdf_text(file: UploadFile = File(...)):
    payload = await _read_pdf_upload(file)
    try:
        document = _open_pdf_bytes(payload)
    except ConversionError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    try:
        items = await run_in_threadpool(_describe_pdf_spans, document)
        return {"items": items}
    finally:
        document.close()


@app.post("/api/pdf/edit-text")
async def edit_pdf_text(
    file: UploadFile = File(...),
    edits: str = Form(...),
):
    payload = await _read_pdf_upload(file)
    try:
        parsed_edits = json.loads(edits)
    except json.JSONDecodeError as error:
        raise HTTPException(status_code=400, detail="Text edits must be valid JSON.") from error
    if not isinstance(parsed_edits, list) or not parsed_edits:
        raise HTTPException(status_code=400, detail="Provide at least one PDF text edit.")
    if len(parsed_edits) > MAX_PDF_TEXT_EDITS:
        raise HTTPException(status_code=413, detail=f"A maximum of {MAX_PDF_TEXT_EDITS} text edits can be applied at once.")
    try:
        result, warnings = await run_in_threadpool(_apply_pdf_text_edits, payload, parsed_edits)
    except ConversionError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    response_headers = {}
    if warnings:
        response_headers["X-Pdf-Edit-Warning"] = "Some original fonts were unavailable; a standard substitute was used."
    return Response(
        content=result,
        media_type="application/pdf",
        headers=response_headers,
    )


def _convert_with_libreoffice(source: Path, workdir: Path, filter_name: str) -> Path:
    executable = shutil.which("soffice")
    if not executable:
        raise ConversionError("LibreOffice is unavailable on the conversion server.")

    profile = workdir / "lo-profile"
    output = workdir / f"{source.stem}.pdf"
    try:
        result = subprocess.run(
            [
                executable,
                "--headless",
                f"-env:UserInstallation={profile.as_uri()}",
                "--convert-to",
                f"pdf:{filter_name}",
                "--outdir",
                str(workdir),
                str(source),
            ],
            capture_output=True,
            text=True,
            timeout=CONVERSION_TIMEOUT_SECONDS,
            check=False,
        )
    except subprocess.TimeoutExpired as error:
        raise ConversionError("Conversion took too long. Try a smaller document.") from error

    if result.returncode != 0 or not output.is_file() or output.stat().st_size == 0:
        logger.warning("LibreOffice conversion failed: %s", result.stderr[-2000:])
        raise ConversionError("LibreOffice could not convert this document.")
    return output


def _to_pdf(source: Path, workdir: Path, operation: str) -> Path:
    filter_name = "impress_pdf_Export" if operation == "ppt-to-pdf" else "writer_pdf_Export"
    pdf_path = _convert_with_libreoffice(source, workdir, filter_name)
    _check_pdf_pages(pdf_path)
    return pdf_path


def _render_pdf(pdf_path: Path, output_dir: Path, image_format: str, dpi: int) -> list[Path]:
    _check_pdf_pages(pdf_path)
    extension = "jpg" if image_format == "jpeg" else image_format
    output_paths = []
    try:
        with fitz.open(pdf_path) as document:
            for page_number, page in enumerate(document, start=1):
                width = int(page.rect.width * dpi / 72)
                height = int(page.rect.height * dpi / 72)
                if width * height > MAX_RENDER_PIXELS:
                    raise ConversionError("A PDF page is too large to render at this resolution.")
                pixmap = page.get_pixmap(dpi=dpi, alpha=False)
                path = output_dir / f"page-{page_number}.{extension}"
                if image_format == "png":
                    pixmap.save(path)
                elif image_format == "jpeg":
                    pixmap.save(path, jpg_quality=95)
                else:
                    image = Image.open(io.BytesIO(pixmap.tobytes("png")))
                    image.save(path, format="WEBP", quality=95, method=4)
                output_paths.append(path)
    except ConversionError:
        raise
    except Exception as error:
        raise ConversionError("Could not render this PDF.") from error
    return output_paths


def _zip_images(paths: list[Path], destination: Path) -> None:
    with zipfile.ZipFile(destination, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for path in paths:
            archive.write(path, arcname=path.name)


def _prepare_image(path: Path) -> bytes:
    if path.suffix.lower() in {".jpg", ".jpeg", ".png", ".tif", ".tiff"}:
        return path.read_bytes()
    try:
        with Image.open(path) as image:
            if getattr(image, "is_animated", False):
                image.seek(0)
            converted = image.convert("RGBA" if "A" in image.getbands() else "RGB")
            buffer = io.BytesIO()
            converted.save(buffer, format="PNG")
            return buffer.getvalue()
    except Exception as error:
        raise ConversionError(f"Could not read image {path.name}.") from error


def _images_to_pdf(paths: list[Path], destination: Path, page_size: str) -> None:
    layout = None
    if page_size in {"a4", "letter"}:
        dimensions = (
            (img2pdf.mm_to_pt(210), img2pdf.mm_to_pt(297))
            if page_size == "a4"
            else (img2pdf.mm_to_pt(215.9), img2pdf.mm_to_pt(279.4))
        )
        layout = img2pdf.get_layout_fun(pagesize=dimensions, fit=img2pdf.FitMode.into)
    try:
        image_bytes = [_prepare_image(path) for path in paths]
        if layout is None:
            destination.write_bytes(img2pdf.convert(*image_bytes))
        else:
            destination.write_bytes(img2pdf.convert(*image_bytes, layout_fun=layout))
    except ConversionError:
        raise
    except Exception as error:
        raise ConversionError("Could not assemble the selected images into a PDF.") from error


def _run_conversion(
    operation: str,
    source_paths: list[Path],
    workdir: Path,
    image_format: str,
    dpi: int,
    page_size: str,
) -> tuple[Path, str, str]:
    source = source_paths[0]
    stem = "converted"

    if operation in {"docx-to-pdf", "ppt-to-pdf"}:
        output = _to_pdf(source, workdir, operation)
        return output, "application/pdf", f"{stem}.pdf"

    if operation == "pdf-to-docx":
        _check_pdf_pages(source)
        from pdf2docx import Converter

        output = workdir / f"{stem}.docx"
        converter = Converter(str(source))
        try:
            converter.convert(str(output))
        except Exception as error:
            raise ConversionError("Could not reconstruct this PDF as a Word document.") from error
        finally:
            converter.close()
        if not output.is_file() or output.stat().st_size == 0:
            raise ConversionError("No editable content could be extracted from this PDF.")
        return (
            output,
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            f"{stem}.docx",
        )

    if operation == "docx-to-image":
        pdf_path = _to_pdf(source, workdir, operation)
        paths = _render_pdf(pdf_path, workdir, image_format, dpi)
        output = workdir / "images.zip"
        _zip_images(paths, output)
        return output, "application/zip", f"{stem}-images.zip"

    if operation == "pdf-to-image":
        paths = _render_pdf(source, workdir, image_format, dpi)
        output = workdir / "images.zip"
        _zip_images(paths, output)
        return output, "application/zip", f"{stem}-images.zip"

    if operation == "images-to-pdf":
        output = workdir / f"{stem}.pdf"
        _images_to_pdf(source_paths, output, page_size)
        return output, "application/pdf", f"{stem}.pdf"

    raise ConversionError("Unsupported conversion.")


@app.post("/api/convert")
async def convert(
    operation: str = Form(...),
    files: list[UploadFile] = File(...),
    image_format: str = Form("jpeg"),
    dpi: int = Form(150),
    page_size: str = Form("fit"),
):
    if operation not in ALLOWED_OPERATIONS:
        raise HTTPException(status_code=400, detail="Unsupported conversion.")
    if not files or (operation != "images-to-pdf" and len(files) != 1):
        raise HTTPException(status_code=400, detail="This conversion accepts exactly one input file.")
    if operation == "images-to-pdf" and len(files) > 50:
        raise HTTPException(status_code=400, detail="A maximum of 50 images can be combined at once.")
    if image_format not in IMAGE_FORMATS:
        raise HTTPException(status_code=400, detail="Choose JPEG, PNG, or WebP output.")
    if not 72 <= dpi <= 300:
        raise HTTPException(status_code=400, detail="Resolution must be between 72 and 300 DPI.")
    if page_size not in {"fit", "a4", "letter"}:
        raise HTTPException(status_code=400, detail="Choose fit, A4, or Letter page size.")

    suffixes = []
    for upload in files:
        suffix = Path(upload.filename or "").suffix.lower()
        if suffix not in ALLOWED_OPERATIONS[operation]:
            raise HTTPException(status_code=415, detail=f"Unsupported input file type: {suffix or 'unknown'}.")
        suffixes.append(suffix)

    workdir = Path(tempfile.mkdtemp(prefix="file-converter-"))
    try:
        source_paths = []
        total_size = 0
        for index, upload in enumerate(files):
            payload = await upload.read(MAX_UPLOAD_BYTES - total_size + 1)
            total_size += len(payload)
            if total_size > MAX_UPLOAD_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail=f"Combined upload size exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.",
                )
            path = workdir / f"input-{index}{suffixes[index]}"
            path.write_bytes(payload)
            source_paths.append(path)
            await upload.close()

        result_path, media_type, filename = await run_in_threadpool(
            _run_conversion,
            operation,
            source_paths,
            workdir,
            image_format,
            dpi,
            page_size,
        )
        return FileResponse(
            result_path,
            media_type=media_type,
            filename=filename,
            background=BackgroundTask(shutil.rmtree, workdir, ignore_errors=True),
        )
    except HTTPException:
        shutil.rmtree(workdir, ignore_errors=True)
        raise
    except ConversionError as error:
        shutil.rmtree(workdir, ignore_errors=True)
        raise HTTPException(status_code=422, detail=str(error)) from error
    except Exception as error:
        logger.exception("Unexpected conversion failure.")
        shutil.rmtree(workdir, ignore_errors=True)
        raise HTTPException(status_code=500, detail="An unexpected conversion error occurred.") from error
