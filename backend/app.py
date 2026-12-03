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
import uuid
import warnings
import zipfile
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

import redis
import redis.asyncio as async_redis
import fitz
import firebase_admin
import img2pdf
import sentry_sdk
from arq import create_pool
from arq.connections import RedisSettings
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials
from firebase_admin.exceptions import FirebaseError
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from google.auth.exceptions import DefaultCredentialsError
from fastapi.responses import FileResponse, Response, StreamingResponse
from PIL import Image
from pillow_heif import register_heif_opener
from redis.exceptions import RedisError
from starlette.background import BackgroundTask
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse

from converters.ocr import OCRConversionError, create_searchable_pdf, recognize_image
from converters.registry import CONVERTER_REGISTRY
from converters.tabular import TabularConversionError, convert_tabular, excel_safe_cell
from job_store import JOB_STORAGE_DIR, JOB_TTL_SECONDS, REDIS_URL, S3_BUCKET, get_s3_client


class JsonLogFormatter(logging.Formatter):
    def format(self, record):
        payload = {
            "timestamp": datetime.fromtimestamp(record.created, timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False)


_log_handler = logging.StreamHandler()
_log_handler.setFormatter(JsonLogFormatter())
logger = logging.getLogger("file-converter")
logger.setLevel(os.getenv("LOG_LEVEL", "INFO").upper())
logger.handlers.clear()
logger.addHandler(_log_handler)
logger.propagate = False

FIREBASE_PROJECT_ID = os.getenv("FIREBASE_PROJECT_ID", "file-converter-6f6eb")
MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_BYTES", str(100 * 1024 * 1024)))
MAX_PDF_PAGES = int(os.getenv("MAX_PDF_PAGES", "200"))
MAX_PDF_TEXT_EDITS = 5000
CONVERSION_TIMEOUT_SECONDS = int(os.getenv("CONVERSION_TIMEOUT_SECONDS", "120"))
RATE_LIMIT_REQUESTS_PER_MINUTE = int(os.getenv("RATE_LIMIT_REQUESTS_PER_MINUTE", "10"))
RATE_LIMIT_WINDOW_SECONDS = 60
MAX_RENDER_PIXELS = 40_000_000
MAX_EXTRACTED_IMAGES = 1000
Image.MAX_IMAGE_PIXELS = MAX_RENDER_PIXELS
warnings.filterwarnings("error", category=Image.DecompressionBombWarning)
IMAGE_FORMATS = {"jpeg", "png", "webp"}
OCR_OPERATIONS = {
    "pdf-ocr",
    "pdf-ocr-to-docx",
    "pdf-ocr-to-text",
    "image-ocr-to-text",
    "image-ocr-to-pdf",
}
OCR_LANGUAGES = {"eng", "hin", "eng+hin"}
PROTECTED_API_PATHS = {"/api/convert", "/api/pdf/text", "/api/pdf/edit-text", "/api/jobs"}
register_heif_opener()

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
    except DefaultCredentialsError as error:
        logger.exception("Firebase Admin credentials are unavailable.")
        raise FirebaseAdminUnavailable from error
    except FirebaseError as error:
        logger.exception("Firebase ID token verification failed.")
        raise FirebaseAdminUnavailable from error


class SlidingWindowRateLimiter:
    def __init__(self, limit: int, window_seconds: int, redis_url: str = ""):
        self.limit = limit
        self.window_seconds = window_seconds
        self.redis_client = (
            redis.Redis.from_url(redis_url, socket_connect_timeout=1, socket_timeout=1)
            if redis_url
            else None
        )
        self.requests: dict[str, deque[float]] = {}
        self.lock = threading.Lock()
        self.next_cleanup = 0.0

    def check(self, key: str, now: float | None = None) -> int | None:
        if self.redis_client is not None:
            result = self.redis_client.eval(
                """
                local now = redis.call('TIME')
                local current = now[1] * 1000 + math.floor(now[2] / 1000)
                local cutoff = current - tonumber(ARGV[1])
                redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, cutoff)
                local count = redis.call('ZCARD', KEYS[1])
                if count >= tonumber(ARGV[2]) then
                    local first = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
                    return math.max(1, math.ceil((tonumber(first[2]) + tonumber(ARGV[1]) - current) / 1000))
                end
                redis.call('ZADD', KEYS[1], current, ARGV[3])
                redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[1]))
                return 0
                """,
                1,
                f"file-converter:rate-limit:{key}",
                self.window_seconds * 1000,
                self.limit,
                f"{time.time_ns()}-{threading.get_ident()}",
            )
            return int(result) or None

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
    REDIS_URL,
)

SENTRY_DSN = os.getenv("SENTRY_DSN", "")
if SENTRY_DSN:
    sentry_sdk.init(
        dsn=SENTRY_DSN,
        send_default_pii=False,
        traces_sample_rate=float(os.getenv("SENTRY_TRACES_SAMPLE_RATE", "0")),
    )


class FirebaseAuthRateLimitMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if (
            scope["type"] != "http"
            or not (
                scope["path"] in PROTECTED_API_PATHS
                or scope["path"].startswith("/api/jobs/")
            )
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
                content={
                    "detail": (
                        "Firebase Admin authentication is unavailable. Check "
                        "FIREBASE_SERVICE_ACCOUNT_JSON or Application Default Credentials."
                    )
                },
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

        should_rate_limit = (
            scope["path"] in PROTECTED_API_PATHS - {"/api/jobs"}
            or (scope["path"] == "/api/jobs" and scope["method"] == "POST")
        )
        try:
            retry_after = await run_in_threadpool(rate_limiter.check, user_id) if should_rate_limit else None
        except RedisError:
            logger.exception("Shared Redis rate limiter is unavailable.")
            response = JSONResponse(
                status_code=503,
                content={"detail": "Rate limiting is temporarily unavailable. Please try again shortly."},
            )
            await response(scope, receive, send)
            return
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


def _job_key(job_id: str) -> str:
    if not re.fullmatch(r"[a-f0-9]{32}", job_id):
        raise HTTPException(status_code=404, detail="Conversion job was not found.")
    return f"conversion-job:{job_id}"


async def _load_owned_job(request: Request, job_id: str) -> dict[str, str]:
    if not REDIS_URL:
        raise HTTPException(status_code=503, detail="The conversion job service is not configured.")
    key = _job_key(job_id)
    async with async_redis.from_url(REDIS_URL, decode_responses=True) as client:
        job = await client.hgetall(key)
    user = request.scope.get("state", {}).get("firebase_user", {})
    if not job or job.get("owner_id") != user.get("uid"):
        raise HTTPException(status_code=404, detail="Conversion job was not found.")
    if int(job.get("expires_at", "0")) <= int(time.time()):
        raise HTTPException(status_code=404, detail="Conversion job has expired.")
    return job


@app.post("/api/jobs", status_code=202)
async def create_conversion_job(
    request: Request,
    operation: str = Form(...),
    files: list[UploadFile] = File(...),
    image_format: str = Form("jpeg"),
    dpi: int = Form(150),
    page_size: str = Form("fit"),
    pages: str = Form(""),
    rotation: int = Form(90),
    watermark: str = Form(""),
    language: str = Form("eng"),
    password: str = Form(""),
    new_password: str = Form(""),
):
    if operation in {"pdf-protect", "pdf-unlock"}:
        raise HTTPException(
            status_code=400,
            detail="PDF password operations must use the synchronous conversion endpoint.",
        )
    if not REDIS_URL:
        raise HTTPException(status_code=503, detail="Conversion jobs require the Redis worker service.")
    suffixes = _validate_conversion_request(
        operation, files, image_format, dpi, page_size, pages, rotation, watermark, language,
        password, new_password,
    )
    user = request.scope.get("state", {}).get("firebase_user", {})
    owner_id = user.get("uid")
    if not isinstance(owner_id, str) or not owner_id:
        raise HTTPException(status_code=401, detail="Your sign-in session is invalid. Please sign in again.")

    job_id = uuid.uuid4().hex
    workdir = JOB_STORAGE_DIR / job_id
    try:
        workdir.mkdir(parents=True, exist_ok=False)
        source_paths = await _store_uploads(files, suffixes, workdir)
        input_names = [path.name for path in source_paths]
        options = {
            "image_format": image_format,
            "dpi": dpi,
            "page_size": page_size,
            "pages": pages,
            "rotation": rotation,
            "watermark": watermark.strip(),
            "language": language,
            "password": password,
            "new_password": new_password,
        }
        now = int(time.time())
        async with async_redis.from_url(REDIS_URL, decode_responses=True) as client:
            await client.hset(
                f"conversion-job:{job_id}",
                mapping={
                    "owner_id": owner_id,
                    "status": "queued",
                    "message": "Waiting for a conversion worker.",
                    "expires_at": now + JOB_TTL_SECONDS,
                },
            )
            await client.expire(f"conversion-job:{job_id}", JOB_TTL_SECONDS + 3600)
            await client.zadd("conversion-jobs:expiry", {job_id: now + JOB_TTL_SECONDS})
            pool = await create_pool(RedisSettings.from_dsn(REDIS_URL))
            try:
                queued = await pool.enqueue_job(
                    "process_conversion",
                    job_id,
                    owner_id,
                    operation,
                    input_names,
                    options,
                    _job_id=job_id,
                )
                if queued is None:
                    raise RuntimeError("The job queue did not accept the conversion.")
            finally:
                await pool.aclose()
        return {"jobId": job_id, "status": "queued"}
    except HTTPException:
        shutil.rmtree(workdir, ignore_errors=True)
        raise
    except Exception as error:
        logger.exception("Could not enqueue conversion job.")
        shutil.rmtree(workdir, ignore_errors=True)
        try:
            async with async_redis.from_url(REDIS_URL, decode_responses=True) as client:
                await client.delete(f"conversion-job:{job_id}")
                await client.zrem("conversion-jobs:expiry", job_id)
        except RedisError:
            logger.exception("Could not clean failed conversion job metadata.")
        raise HTTPException(status_code=503, detail="The conversion queue is temporarily unavailable.") from error


@app.get("/api/jobs/{job_id}")
async def get_conversion_job(request: Request, job_id: str):
    try:
        job = await _load_owned_job(request, job_id)
    except RedisError as error:
        raise HTTPException(status_code=503, detail="The conversion job service is temporarily unavailable.") from error
    response: dict[str, str | int] = {
        "jobId": job_id,
        "status": job["status"],
        "message": job.get("message", ""),
    }
    if job["status"] == "complete":
        response["filename"] = job.get("filename", "")
        response["expiresAt"] = int(job["expires_at"])
    return response


@app.get("/api/jobs/{job_id}/result")
async def download_conversion_job(request: Request, job_id: str):
    try:
        job = await _load_owned_job(request, job_id)
    except RedisError as error:
        raise HTTPException(status_code=503, detail="The conversion job service is temporarily unavailable.") from error
    if job.get("status") != "complete":
        raise HTTPException(status_code=409, detail="The conversion result is not ready.")

    filename = job.get("filename", "converted")
    headers = {"Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename)}"}
    if job.get("storage") == "s3":
        s3 = get_s3_client()
        if s3 is None:
            raise HTTPException(status_code=503, detail="Object storage is not configured.")
        try:
            stored_object = await run_in_threadpool(
                s3.get_object,
                Bucket=S3_BUCKET,
                Key=job["result_key"],
            )
        except Exception as error:
            logger.exception("Could not retrieve conversion result from object storage.")
            raise HTTPException(status_code=503, detail="The conversion result is temporarily unavailable.") from error
        return StreamingResponse(
            stored_object["Body"].iter_chunks(chunk_size=64 * 1024),
            media_type=job.get("media_type", "application/octet-stream"),
            headers=headers,
            background=BackgroundTask(stored_object["Body"].close),
        )

    result_path = Path(job.get("result_path", ""))
    expected_directory = JOB_STORAGE_DIR / job_id
    if result_path.parent != expected_directory or not result_path.is_file():
        raise HTTPException(status_code=404, detail="The conversion result has expired.")
    return FileResponse(result_path, media_type=job.get("media_type"), headers=headers)


class ConversionError(Exception):
    pass


@app.get("/api/health")
def health():
    if rate_limiter.redis_client is not None:
        try:
            rate_limiter.redis_client.ping()
        except RedisError as error:
            raise HTTPException(status_code=503, detail="Redis is unavailable.") from error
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


def _validate_upload_signature(suffix: str, payload: bytes) -> None:
    signatures = {
        ".jpg": payload.startswith(b"\xff\xd8\xff"),
        ".jpeg": payload.startswith(b"\xff\xd8\xff"),
        ".png": payload.startswith(b"\x89PNG\r\n\x1a\n"),
        ".webp": len(payload) >= 12 and payload[:4] == b"RIFF" and payload[8:12] == b"WEBP",
        ".bmp": payload.startswith(b"BM"),
        ".gif": payload.startswith((b"GIF87a", b"GIF89a")),
        ".tif": payload.startswith((b"II*\x00", b"MM\x00*")),
        ".tiff": payload.startswith((b"II*\x00", b"MM\x00*")),
        ".pdf": payload[:1024].find(b"%PDF-") >= 0,
        ".rtf": payload.startswith(b"{\\rtf"),
    }
    if suffix in {".docx", ".pptx", ".xlsx", ".odt"}:
        try:
            with zipfile.ZipFile(io.BytesIO(payload)) as archive:
                entries = set(archive.namelist())
                required = {
                    ".docx": {"[Content_Types].xml", "word/document.xml"},
                    ".pptx": {"[Content_Types].xml", "ppt/presentation.xml"},
                    ".xlsx": {"[Content_Types].xml", "xl/workbook.xml"},
                    ".odt": {"mimetype", "content.xml"},
                }[suffix]
                valid_package = required.issubset(entries)
                if suffix == ".odt" and valid_package:
                    valid_package = archive.read("mimetype") == b"application/vnd.oasis.opendocument.text"
                if valid_package:
                    return
        except (OSError, zipfile.BadZipFile):
            pass
        raise HTTPException(status_code=415, detail="The file content does not match its extension.")
    if suffix == ".ppt":
        valid = payload.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1")
    elif suffix in {".heic", ".heif", ".avif"}:
        brands = {b"heic", b"heix", b"hevc", b"hevx", b"mif1", b"msf1", b"avif", b"avis"}
        valid = len(payload) >= 12 and payload[4:8] == b"ftyp" and payload[8:12] in brands
    elif suffix in signatures:
        valid = signatures[suffix]
    else:
        valid = True
    if not valid:
        raise HTTPException(status_code=415, detail="The file content does not match its extension.")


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
    if operation in {"ppt-to-pdf", "ppt-to-image"}:
        filter_name = "impress_pdf_Export"
    elif operation == "xlsx-to-pdf":
        filter_name = "calc_pdf_Export"
    else:
        filter_name = "writer_pdf_Export"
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


def _parse_page_selection(selection: str, page_count: int) -> list[int]:
    if not selection.strip():
        return list(range(page_count))

    selected = []
    try:
        for item in selection.split(","):
            item = item.strip()
            if not item:
                raise ValueError
            if "-" in item:
                start_text, end_text = item.split("-", 1)
                start, end = int(start_text), int(end_text)
                if not 1 <= start <= end <= page_count:
                    raise ConversionError(f"Selected pages must be between 1 and {page_count}.")
                if len(selected) + end - start + 1 > MAX_PDF_PAGES:
                    raise ConversionError(f"A maximum of {MAX_PDF_PAGES} pages can be selected.")
                selected.extend(range(start - 1, end))
            else:
                page = int(item)
                if not 1 <= page <= page_count:
                    raise ConversionError(f"Selected pages must be between 1 and {page_count}.")
                if len(selected) >= MAX_PDF_PAGES:
                    raise ConversionError(f"A maximum of {MAX_PDF_PAGES} pages can be selected.")
                selected.append(page - 1)
    except ValueError as error:
        raise ConversionError("Enter pages as numbers or ranges, for example 1,3-5.") from error

    if not selected or len(set(selected)) != len(selected):
        raise ConversionError("Select one or more unique pages.")
    if any(page < 0 or page >= page_count for page in selected):
        raise ConversionError(f"Selected pages must be between 1 and {page_count}.")
    if len(selected) > MAX_PDF_PAGES:
        raise ConversionError(f"A maximum of {MAX_PDF_PAGES} pages can be selected.")
    return selected


def _run_pdf_tool(
    operation: str,
    source_paths: list[Path],
    workdir: Path,
    pages: str,
    rotation: int,
    watermark: str,
    password: str = "",
    new_password: str = "",
) -> tuple[Path, str, str]:
    output = workdir / "converted.pdf"
    if operation == "pdf-unlock":
        try:
            document = fitz.open(source_paths[0])
        except Exception as error:
            raise ConversionError("The PDF is invalid or could not be opened.") from error
        with document:
            if not document.is_encrypted or not document.authenticate(password):
                raise ConversionError("The PDF password is incorrect or the document is not encrypted.")
            _validate_pdf_document(document)
            unlocked = workdir / "unlocked.pdf"
            document.save(
                unlocked,
                garbage=4,
                deflate=True,
                encryption=fitz.PDF_ENCRYPT_NONE,
            )
        return unlocked, "application/pdf", unlocked.name

    if operation == "pdf-merge":
        merged = fitz.open()
        try:
            for path in source_paths:
                _check_pdf_pages(path)
                with fitz.open(path) as source:
                    merged.insert_pdf(source)
                    if merged.page_count > MAX_PDF_PAGES:
                        raise ConversionError(f"Merged PDFs cannot exceed {MAX_PDF_PAGES} pages.")
            merged.save(output, garbage=4, deflate=True)
        finally:
            merged.close()
        return output, "application/pdf", "merged.pdf"

    _check_pdf_pages(source_paths[0])
    with fitz.open(source_paths[0]) as document:
        if operation == "pdf-split":
            selected = _parse_page_selection(pages, document.page_count)
            archive_path = workdir / "split-pages.zip"
            with zipfile.ZipFile(archive_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
                for page_index in selected:
                    extracted = fitz.open()
                    try:
                        extracted.insert_pdf(document, from_page=page_index, to_page=page_index)
                        archive.writestr(
                            f"page-{page_index + 1}.pdf",
                            extracted.tobytes(garbage=4, deflate=True),
                        )
                    finally:
                        extracted.close()
            return archive_path, "application/zip", "split-pages.zip"

        if operation == "pdf-reorder":
            selected = _parse_page_selection(pages, document.page_count)
            if len(selected) != document.page_count or set(selected) != set(range(document.page_count)):
                raise ConversionError("Enter every page exactly once to reorder the document.")
            reordered = fitz.open()
            try:
                for page_index in selected:
                    reordered.insert_pdf(document, from_page=page_index, to_page=page_index)
                reordered.save(output, garbage=4, deflate=True)
            finally:
                reordered.close()
            return output, "application/pdf", "reordered.pdf"

        if operation == "pdf-extract-images":
            archive_path = workdir / "extracted-images.zip"
            seen_xrefs = set()
            image_count = 0
            with zipfile.ZipFile(archive_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
                for page in document:
                    for image_info in page.get_images(full=True):
                        xref = image_info[0]
                        if xref in seen_xrefs:
                            continue
                        seen_xrefs.add(xref)
                        image = document.extract_image(xref)
                        extension = image.get("ext", "").lower()
                        if not re.fullmatch(r"[a-z0-9]{1,8}", extension):
                            continue
                        image_count += 1
                        if image_count > MAX_EXTRACTED_IMAGES:
                            raise ConversionError(
                                f"Image extraction is limited to {MAX_EXTRACTED_IMAGES} images."
                            )
                        archive.writestr(
                            f"image-{image_count:04d}.{extension}",
                            image["image"],
                        )
            if image_count == 0:
                raise ConversionError("No embedded images were found in this PDF.")
            return archive_path, "application/zip", "extracted-images.zip"

        if operation == "pdf-protect":
            protected = workdir / "protected.pdf"
            document.save(
                protected,
                garbage=4,
                deflate=True,
                encryption=fitz.PDF_ENCRYPT_AES_256,
                owner_pw=uuid.uuid4().hex,
                user_pw=new_password,
                permissions=fitz.PDF_PERM_PRINT | fitz.PDF_PERM_COPY,
            )
            return protected, "application/pdf", protected.name

        if operation == "pdf-rotate":
            for page in document:
                page.set_rotation((page.rotation + rotation) % 360)
            document.save(output, garbage=4, deflate=True)
        elif operation == "pdf-compress":
            document.save(output, garbage=4, deflate=True, deflate_images=True, deflate_fonts=True)
        elif operation == "pdf-watermark":
            for page in document:
                font_size = min(48, max(8, page.rect.width / (max(len(watermark), 1) * 0.65)))
                page.insert_textbox(
                    page.rect,
                    watermark,
                    fontsize=font_size,
                    fontname="helv",
                    color=(0.65, 0.65, 0.65),
                    align=1,
                    overlay=True,
                )
            document.save(output, garbage=4, deflate=True)
        elif operation == "pdf-page-numbers":
            for page_number, page in enumerate(document, start=1):
                page.insert_text(
                    fitz.Point(page.rect.width / 2 - 12, page.rect.height - 24),
                    f"{page_number} / {document.page_count}",
                    fontsize=10,
                    fontname="helv",
                    color=(0.35, 0.35, 0.35),
                    overlay=True,
                )
            document.save(output, garbage=4, deflate=True)
        elif operation == "pdf-to-text":
            text = "\n\n".join(page.get_text() for page in document)
            if not text.strip():
                raise ConversionError("No selectable text was found. Use an OCR tool for scanned PDFs.")
            text_path = workdir / "extracted.txt"
            text_path.write_text(text, encoding="utf-8")
            return text_path, "text/plain; charset=utf-8", "extracted.txt"
        else:
            raise ConversionError("Unsupported conversion.")
    return output, "application/pdf", "converted.pdf"


def _run_pandoc(source: Path, destination: Path, output_format: str) -> Path:
    executable = shutil.which("pandoc")
    if not executable:
        raise ConversionError("Pandoc is unavailable on the conversion server.")
    try:
        result = subprocess.run(
            [
                executable,
                "--from=gfm",
                f"--to={output_format}",
                "--standalone",
                f"--output={destination}",
                str(source),
            ],
            capture_output=True,
            text=True,
            timeout=CONVERSION_TIMEOUT_SECONDS,
            check=False,
        )
    except subprocess.TimeoutExpired as error:
        raise ConversionError("Conversion took too long. Try a smaller document.") from error
    if result.returncode or not destination.is_file() or destination.stat().st_size == 0:
        logger.warning("Pandoc conversion failed: %s", result.stderr[-2000:])
        raise ConversionError("Pandoc could not convert this document.")
    return destination


def _pdf_to_excel(source: Path, destination: Path) -> Path:
    import pdfplumber
    from openpyxl import Workbook

    workbook = Workbook(write_only=True)
    worksheet = workbook.create_sheet("Extracted tables")
    cell_count = 0
    found_table = False
    try:
        with pdfplumber.open(source) as document:
            for page in document.pages:
                for table in page.extract_tables():
                    if not table:
                        continue
                    found_table = True
                    for row in table:
                        values = row or []
                        cell_count += len(values)
                        if cell_count > 1_000_000:
                            raise ConversionError("PDF table extraction is limited to 1,000,000 cells.")
                        worksheet.append([excel_safe_cell(worksheet, value) for value in values])
                    worksheet.append([])
        if not found_table:
            raise ConversionError("No tables could be extracted from this PDF.")
        workbook.save(destination)
    finally:
        workbook.close()
    return destination


def _pdf_to_pptx(source: Path, destination: Path) -> Path:
    from pptx import Presentation

    _check_pdf_pages(source)
    presentation = Presentation()
    slide_width = presentation.slide_width
    slide_height = presentation.slide_height
    blank_layout = presentation.slide_layouts[6]
    with fitz.open(source) as document:
        for page in document:
            pixel_count = int(page.rect.width * 150 / 72) * int(page.rect.height * 150 / 72)
            if pixel_count > MAX_RENDER_PIXELS:
                raise ConversionError("A PDF page is too large to convert into a presentation.")
            image_data = page.get_pixmap(dpi=150, alpha=False).tobytes("png")
            image = Image.open(io.BytesIO(image_data))
            image_width, image_height = image.size
            image.close()
            scale = min(slide_width / image_width, slide_height / image_height)
            width = int(image_width * scale)
            height = int(image_height * scale)
            slide = presentation.slides.add_slide(blank_layout)
            slide.shapes.add_picture(
                io.BytesIO(image_data),
                left=(slide_width - width) // 2,
                top=(slide_height - height) // 2,
                width=width,
                height=height,
            )
    presentation.save(destination)
    return destination


def _convert_with_ocr(
    operation: str,
    source: Path,
    workdir: Path,
    language: str,
) -> tuple[Path, str, str]:
    if operation.startswith("pdf-ocr"):
        _check_pdf_pages(source)
        searchable_pdf = workdir / "searchable.pdf"
        create_searchable_pdf(source, searchable_pdf, language, CONVERSION_TIMEOUT_SECONDS)
        _check_pdf_pages(searchable_pdf)
        if operation == "pdf-ocr":
            return searchable_pdf, "application/pdf", "searchable.pdf"
        if operation == "pdf-ocr-to-docx":
            from pdf2docx import Converter

            output = workdir / "searchable.docx"
            converter = Converter(str(searchable_pdf))
            try:
                converter.convert(str(output))
            except Exception as error:
                raise ConversionError("Could not convert the OCR result to Word.") from error
            finally:
                converter.close()
            return output, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", output.name
        with fitz.open(searchable_pdf) as document:
            text = "\n\n".join(page.get_text() for page in document)
        if not text.strip():
            raise ConversionError("OCR did not detect readable text. Try another language.")
        output = workdir / "searchable.txt"
        output.write_text(text, encoding="utf-8")
        return output, "text/plain; charset=utf-8", output.name

    try:
        with Image.open(source) as image:
            if getattr(image, "is_animated", False):
                image.seek(0)
            normalized = image.convert("RGB")
            image_path = workdir / "ocr-image.png"
            normalized.save(image_path, format="PNG")
    except Exception as error:
        raise ConversionError("Could not read this image for OCR.") from error

    output = workdir / ("recognized.pdf" if operation == "image-ocr-to-pdf" else "recognized.txt")
    recognize_image(
        image_path,
        output,
        language,
        CONVERSION_TIMEOUT_SECONDS,
        output_pdf=operation == "image-ocr-to-pdf",
    )
    mime_type = "application/pdf" if operation == "image-ocr-to-pdf" else "text/plain; charset=utf-8"
    return output, mime_type, output.name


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
    pages: str = "",
    rotation: int = 90,
    watermark: str = "",
    language: str = "eng",
    password: str = "",
    new_password: str = "",
) -> tuple[Path, str, str]:
    if operation.startswith("pdf-") and operation in {
        "pdf-merge",
        "pdf-split",
        "pdf-rotate",
        "pdf-compress",
        "pdf-watermark",
        "pdf-page-numbers",
        "pdf-to-text",
        "pdf-reorder",
        "pdf-extract-images",
        "pdf-protect",
        "pdf-unlock",
    }:
        return _run_pdf_tool(
            operation, source_paths, workdir, pages, rotation, watermark, password, new_password
        )

    source = source_paths[0]
    stem = "converted"

    if operation in {"csv-to-xlsx", "xlsx-to-csv", "csv-to-json", "json-to-csv", "xlsx-to-json", "json-to-xlsx"}:
        try:
            return convert_tabular(operation, source, workdir)
        except TabularConversionError as error:
            raise ConversionError(str(error)) from error

    if operation in {"pdf-ocr", "pdf-ocr-to-docx", "pdf-ocr-to-text", "image-ocr-to-text", "image-ocr-to-pdf"}:
        try:
            return _convert_with_ocr(operation, source, workdir, language)
        except OCRConversionError as error:
            raise ConversionError(str(error)) from error

    if operation in {"html-to-pdf", "text-to-pdf", "rtf-to-pdf", "odt-to-pdf"}:
        output = _to_pdf(source, workdir, operation)
        return output, "application/pdf", f"{stem}.pdf"

    if operation == "xlsx-to-pdf":
        output = _to_pdf(source, workdir, operation)
        return output, "application/pdf", f"{stem}.pdf"

    if operation in {"markdown-to-pdf", "markdown-to-docx"}:
        extension = ".html" if operation == "markdown-to-pdf" else ".docx"
        output = workdir / f"{stem}{extension}"
        converted = _run_pandoc(source, output, "html5" if extension == ".html" else "docx")
        if operation == "markdown-to-pdf":
            output = _convert_with_libreoffice(converted, workdir, "writer_pdf_Export")
            _check_pdf_pages(output)
            return output, "application/pdf", f"{stem}.pdf"
        return converted, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", f"{stem}.docx"

    if operation == "pdf-to-excel":
        _check_pdf_pages(source)
        output = workdir / f"{stem}.xlsx"
        try:
            _pdf_to_excel(source, output)
        except ImportError as error:
            raise ConversionError("PDF table extraction is unavailable on the conversion server.") from error
        return output, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", f"{stem}.xlsx"

    if operation == "pdf-to-pptx":
        output = workdir / f"{stem}.pptx"
        try:
            _pdf_to_pptx(source, output)
        except ImportError as error:
            raise ConversionError("PowerPoint conversion is unavailable on the conversion server.") from error
        return output, "application/vnd.openxmlformats-officedocument.presentationml.presentation", f"{stem}.pptx"

    if operation == "heic-to-jpg":
        output = workdir / f"{stem}.jpg"
        try:
            with Image.open(source) as image:
                if getattr(image, "is_animated", False):
                    image.seek(0)
                image.convert("RGB").save(output, format="JPEG", quality=95, optimize=True)
        except Exception as error:
            raise ConversionError("Could not decode this HEIC/AVIF image. Ensure the image support package is installed.") from error
        return output, "image/jpeg", output.name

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

    if operation in {"docx-to-image", "ppt-to-image"}:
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


def _validate_conversion_request(
    operation: str,
    files: list[UploadFile],
    image_format: str,
    dpi: int,
    page_size: str,
    pages: str,
    rotation: int,
    watermark: str,
    language: str,
    password: str = "",
    new_password: str = "",
) -> list[str]:
    if operation not in CONVERTER_REGISTRY:
        raise HTTPException(status_code=400, detail="Unsupported conversion.")
    if not files or (not CONVERTER_REGISTRY[operation].multiple_files and len(files) != 1):
        raise HTTPException(status_code=400, detail="This conversion accepts exactly one input file.")
    if operation == "images-to-pdf" and len(files) > 50:
        raise HTTPException(status_code=400, detail="A maximum of 50 images can be combined at once.")
    if operation == "pdf-merge" and len(files) < 2:
        raise HTTPException(status_code=400, detail="Select at least two PDFs to merge.")
    if operation == "pdf-merge" and len(files) > MAX_PDF_PAGES:
        raise HTTPException(status_code=400, detail="Too many PDFs selected to merge.")
    if image_format not in IMAGE_FORMATS:
        raise HTTPException(status_code=400, detail="Choose JPEG, PNG, or WebP output.")
    if not 72 <= dpi <= 300:
        raise HTTPException(status_code=400, detail="Resolution must be between 72 and 300 DPI.")
    if page_size not in {"fit", "a4", "letter"}:
        raise HTTPException(status_code=400, detail="Choose fit, A4, or Letter page size.")
    if operation == "pdf-rotate" and rotation not in {90, 180, 270}:
        raise HTTPException(status_code=400, detail="Choose a rotation of 90, 180, or 270 degrees.")
    if operation == "pdf-split" and len(pages) > 4096:
        raise HTTPException(status_code=400, detail="The page selection is too long.")
    if operation == "pdf-reorder" and (not pages.strip() or len(pages) > 4096):
        raise HTTPException(status_code=400, detail="Enter the new order of every PDF page.")
    if operation == "pdf-watermark" and (not watermark.strip() or len(watermark) > 120):
        raise HTTPException(status_code=400, detail="Watermark text must be between 1 and 120 characters.")
    if operation == "pdf-protect" and not 8 <= len(new_password) <= 128:
        raise HTTPException(status_code=400, detail="Choose a PDF password between 8 and 128 characters.")
    if operation == "pdf-unlock" and not 1 <= len(password) <= 128:
        raise HTTPException(status_code=400, detail="Enter a PDF password of up to 128 characters.")
    if operation in OCR_OPERATIONS and language not in OCR_LANGUAGES:
        raise HTTPException(status_code=400, detail="Choose English, Hindi, or English + Hindi for OCR.")

    suffixes = []
    for upload in files:
        suffix = Path(upload.filename or "").suffix.lower()
        if suffix not in CONVERTER_REGISTRY[operation].input_extensions:
            raise HTTPException(status_code=415, detail=f"Unsupported input file type: {suffix or 'unknown'}.")
        suffixes.append(suffix)
    return suffixes


async def _store_uploads(files: list[UploadFile], suffixes: list[str], workdir: Path) -> list[Path]:
    source_paths = []
    total_size = 0
    for index, upload in enumerate(files):
        try:
            payload = await upload.read(MAX_UPLOAD_BYTES - total_size + 1)
            total_size += len(payload)
            if total_size > MAX_UPLOAD_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail=f"Combined upload size exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.",
                )
            _validate_upload_signature(suffixes[index], payload)
            path = workdir / f"input-{index}{suffixes[index]}"
            path.write_bytes(payload)
            source_paths.append(path)
        finally:
            await upload.close()
    return source_paths


@app.post("/api/convert")
async def convert(
    operation: str = Form(...),
    files: list[UploadFile] = File(...),
    image_format: str = Form("jpeg"),
    dpi: int = Form(150),
    page_size: str = Form("fit"),
    pages: str = Form(""),
    rotation: int = Form(90),
    watermark: str = Form(""),
    language: str = Form("eng"),
    password: str = Form(""),
    new_password: str = Form(""),
):
    suffixes = _validate_conversion_request(
        operation, files, image_format, dpi, page_size, pages, rotation, watermark, language,
        password, new_password,
    )

    workdir = Path(tempfile.mkdtemp(prefix="file-converter-"))
    try:
        source_paths = await _store_uploads(files, suffixes, workdir)

        result_path, media_type, filename = await run_in_threadpool(
            _run_conversion,
            operation,
            source_paths,
            workdir,
            image_format,
            dpi,
            page_size,
            pages,
            rotation,
            watermark.strip(),
            language,
            password,
            new_password,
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
