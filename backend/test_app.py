import io
import json
import logging
import os
import tempfile
import time
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

import fitz
from docx import Document
from fastapi import HTTPException
from google.auth.exceptions import DefaultCredentialsError
from openpyxl import Workbook, load_workbook
from PIL import Image
from fastapi.testclient import TestClient

from app import (
    ConversionError,
    FirebaseAdminUnavailable,
    InMemoryRateLimiter,
    JsonLogFormatter,
    _check_pdf_pages,
    _images_to_pdf,
    _parse_page_selection,
    _render_pdf,
    _run_pdf_tool,
    _run_conversion,
    _to_pdf,
    _validate_upload_signature,
    _verify_firebase_id_token,
    app,
)


class ConversionHelpersTests(unittest.TestCase):
    def setUp(self):
        self.tempdir = tempfile.TemporaryDirectory()
        self.workdir = Path(self.tempdir.name)

    def tearDown(self):
        self.tempdir.cleanup()

    def test_images_to_pdf_keeps_all_inputs_and_applies_paper_size(self):
        jpeg = self.workdir / "photo.jpg"
        png = self.workdir / "graphic.png"
        Image.new("RGB", (20, 10), "red").save(jpeg, format="JPEG")
        Image.new("RGBA", (10, 20), "blue").save(png, format="PNG")
        output = self.workdir / "combined.pdf"

        _images_to_pdf([jpeg, png], output, "a4")

        with fitz.open(output) as document:
            self.assertEqual(document.page_count, 2)
            self.assertAlmostEqual(document[0].rect.width, 595.28, delta=1)
            self.assertAlmostEqual(document[0].rect.height, 841.89, delta=1)

    def test_images_to_pdf_fit_page_size_uses_default_layout(self):
        image = self.workdir / "photo.png"
        Image.new("RGB", (20, 10), "red").save(image)
        output = self.workdir / "fit.pdf"

        _images_to_pdf([image], output, "fit")

        with fitz.open(output) as document:
            self.assertEqual(document.page_count, 1)
            self.assertAlmostEqual(document[0].rect.width / document[0].rect.height, 2, delta=0.1)

    def test_images_to_pdf_supports_letter_page_size(self):
        image = self.workdir / "photo.png"
        Image.new("RGB", (20, 10), "red").save(image)
        output = self.workdir / "letter.pdf"

        _images_to_pdf([image], output, "letter")

        with fitz.open(output) as document:
            self.assertAlmostEqual(document[0].rect.width, 612, delta=1)
            self.assertAlmostEqual(document[0].rect.height, 792, delta=1)

    def test_pdf_render_honors_dpi_and_webp_format(self):
        pdf_path = self.workdir / "source.pdf"
        document = fitz.open()
        document.new_page(width=72, height=72)
        document.save(pdf_path)
        document.close()

        paths = _render_pdf(pdf_path, self.workdir, "webp", 150)

        self.assertEqual(len(paths), 1)
        with Image.open(paths[0]) as image:
            self.assertEqual(image.format, "WEBP")
            self.assertEqual(image.size, (150, 150))

    def test_invalid_pdf_is_rejected(self):
        invalid_pdf = self.workdir / "invalid.pdf"
        invalid_pdf.write_bytes(b"not a PDF")

        with self.assertRaises(ConversionError):
            _check_pdf_pages(invalid_pdf)

    def test_pdf_page_limit_is_enforced(self):
        pdf_path = self.workdir / "two-pages.pdf"
        document = fitz.open()
        document.new_page()
        document.new_page()
        document.save(pdf_path)
        document.close()

        with patch("app.MAX_PDF_PAGES", 1):
            with self.assertRaises(ConversionError):
                _check_pdf_pages(pdf_path)

    def test_page_selection_parses_ranges_and_rejects_out_of_range_pages(self):
        self.assertEqual(_parse_page_selection("1,3-4", 5), [0, 2, 3])
        with self.assertRaises(ConversionError):
            _parse_page_selection("1,6", 5)
        with self.assertRaises(ConversionError):
            _parse_page_selection("1-999999999", 5)
        with self.assertRaises(ConversionError):
            _parse_page_selection("3-1", 5)
        with self.assertRaises(ConversionError):
            _parse_page_selection("2,2", 5)

    def test_upload_signature_must_match_declared_file_type(self):
        with self.assertRaises(HTTPException):
            _validate_upload_signature(".pdf", b"not a PDF")
        _validate_upload_signature(".pdf", b"%PDF-1.7\n")

    def test_pdf_merge_combines_all_pages(self):
        inputs = []
        for index in range(2):
            path = self.workdir / f"source-{index}.pdf"
            document = fitz.open()
            document.new_page()
            document.save(path)
            document.close()
            inputs.append(path)

        output, media_type, _ = _run_pdf_tool(
            "pdf-merge", inputs, self.workdir, "", 90, ""
        )

        self.assertEqual(media_type, "application/pdf")
        with fitz.open(output) as merged:
            self.assertEqual(merged.page_count, 2)

    def test_pdf_split_exports_only_selected_pages(self):
        source = self.workdir / "source.pdf"
        document = fitz.open()
        for _ in range(3):
            document.new_page()
        document.save(source)
        document.close()

        output, media_type, _ = _run_pdf_tool(
            "pdf-split", [source], self.workdir, "1,3", 90, ""
        )

        self.assertEqual(media_type, "application/zip")
        with zipfile.ZipFile(output) as archive:
            self.assertEqual(archive.namelist(), ["page-1.pdf", "page-3.pdf"])
            for name in archive.namelist():
                with fitz.open(stream=archive.read(name), filetype="pdf") as page:
                    self.assertEqual(page.page_count, 1)

    def test_pdf_reorder_requires_and_applies_a_complete_page_order(self):
        source = self.workdir / "source.pdf"
        document = fitz.open()
        for label in ("first", "second", "third"):
            page = document.new_page()
            page.insert_text((72, 72), label)
        document.save(source)
        document.close()

        output, _, _ = _run_pdf_tool("pdf-reorder", [source], self.workdir, "3,1,2", 90, "")

        with fitz.open(output) as reordered:
            self.assertEqual([page.get_text().strip() for page in reordered], ["third", "first", "second"])
        with self.assertRaises(ConversionError):
            _run_pdf_tool("pdf-reorder", [source], self.workdir, "1,2", 90, "")

    def test_pdf_image_extraction_writes_embedded_images_to_zip(self):
        image_buffer = io.BytesIO()
        Image.new("RGB", (10, 10), "red").save(image_buffer, format="PNG")
        source = self.workdir / "source.pdf"
        document = fitz.open()
        page = document.new_page()
        page.insert_image(page.rect, stream=image_buffer.getvalue())
        document.save(source)
        document.close()

        output, media_type, _ = _run_pdf_tool("pdf-extract-images", [source], self.workdir, "", 90, "")

        self.assertEqual(media_type, "application/zip")
        with zipfile.ZipFile(output) as archive:
            self.assertEqual(len(archive.namelist()), 1)

    def test_pdf_password_protection_and_unlock_round_trip(self):
        source = self.workdir / "source.pdf"
        document = fitz.open()
        document.new_page()
        document.save(source)
        document.close()

        protected, _, _ = _run_pdf_tool(
            "pdf-protect", [source], self.workdir, "", 90, "", new_password="test-password"
        )
        with fitz.open(protected) as encrypted:
            self.assertTrue(encrypted.is_encrypted)
            self.assertEqual(encrypted.authenticate("wrong-password"), 0)
            self.assertGreater(encrypted.authenticate("test-password"), 0)

        unlocked, _, _ = _run_pdf_tool(
            "pdf-unlock", [protected], self.workdir, "", 90, "", password="test-password"
        )
        with fitz.open(unlocked) as decrypted:
            self.assertFalse(decrypted.is_encrypted)
            self.assertEqual(decrypted.page_count, 1)

    def test_xlsx_pdf_uses_libreoffice_calc_export_filter(self):
        source = self.workdir / "source.xlsx"
        source.write_bytes(b"placeholder")
        output = self.workdir / "source.pdf"
        document = fitz.open()
        document.new_page()
        document.save(output)
        document.close()

        with patch("app._convert_with_libreoffice", return_value=output) as convert:
            self.assertEqual(_to_pdf(source, self.workdir, "xlsx-to-pdf"), output)

        self.assertEqual(convert.call_args.args[2], "calc_pdf_Export")

    def test_word_and_excel_conversions_are_available_through_conversion_dispatch(self):
        word_path = self.workdir / "source.docx"
        document = Document()
        document.add_paragraph("Report text")
        document.save(word_path)

        excel_path, excel_type, excel_name = _run_conversion(
            "docx-to-xlsx", [word_path], self.workdir, "jpeg", 150, "fit"
        )
        self.assertEqual(excel_type, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        self.assertEqual(excel_name, "converted.xlsx")
        workbook = load_workbook(excel_path, data_only=True)
        try:
            self.assertEqual(workbook.active["B1"].value, "Report text")
        finally:
            workbook.close()

        source_workbook = Workbook()
        source_workbook.active.append(["Excel text"])
        excel_input = self.workdir / "source.xlsx"
        source_workbook.save(excel_input)
        word_output, word_type, word_name = _run_conversion(
            "xlsx-to-docx", [excel_input], self.workdir, "jpeg", 150, "fit"
        )
        self.assertEqual(
            word_type,
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
        self.assertEqual(word_name, "converted.docx")
        converted_document = Document(word_output)
        self.assertEqual(converted_document.tables[0].cell(0, 0).text, "Excel text")

    def test_pdf_rotation_and_text_extraction(self):
        source = self.workdir / "source.pdf"
        document = fitz.open()
        page = document.new_page()
        page.insert_text((72, 72), "hello pdf")
        document.save(source)
        document.close()

        rotated, _, _ = _run_pdf_tool("pdf-rotate", [source], self.workdir, "", 90, "")
        with fitz.open(rotated) as result:
            self.assertEqual(result[0].rotation, 90)

        text_path, media_type, _ = _run_pdf_tool("pdf-to-text", [source], self.workdir, "", 90, "")
        self.assertEqual(media_type, "text/plain; charset=utf-8")
        self.assertIn("hello pdf", text_path.read_text(encoding="utf-8"))


class AuthenticationAndRateLimitTests(unittest.TestCase):
    def test_missing_google_application_credentials_becomes_auth_service_error(self):
        with (
            patch("app._get_firebase_app", return_value=object()),
            patch(
                "app.firebase_auth.verify_id_token",
                side_effect=DefaultCredentialsError("Application credentials are missing."),
            ),
        ):
            with self.assertRaises(FirebaseAdminUnavailable):
                _verify_firebase_id_token("test-token")

    def test_auth_credentials_failure_returns_service_unavailable(self):
        with (
            patch("app._verify_firebase_id_token", side_effect=FirebaseAdminUnavailable),
            TestClient(app) as client,
        ):
            response = client.post(
                "/api/convert",
                headers={"Authorization": "Bearer test-token"},
            )

        self.assertEqual(response.status_code, 503)
        self.assertEqual(
            response.json()["detail"],
            "Firebase Admin authentication is unavailable. Check "
            "FIREBASE_SERVICE_ACCOUNT_JSON or Application Default Credentials.",
        )

    def test_application_logs_are_structured_json(self):
        record = logging.LogRecord(
            "file-converter",
            logging.INFO,
            __file__,
            1,
            "Conversion complete.",
            (),
            None,
        )

        payload = json.loads(JsonLogFormatter().format(record))

        self.assertEqual(payload["level"], "INFO")
        self.assertEqual(payload["message"], "Conversion complete.")

    def test_health_endpoint_is_public_but_conversion_requires_authentication(self):
        with TestClient(app) as client:
            self.assertEqual(client.get("/api/health").status_code, 200)

            response = client.post("/api/convert")

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["detail"], "Sign in is required to use conversion services.")

    def test_removed_job_routes_return_not_found(self):
        with TestClient(app) as client:
            response = client.post(
                "/api/jobs",
            )

        self.assertEqual(response.status_code, 404)

    def test_conversion_uses_job_storage_and_removes_password_input_after_response(self):
        def fake_conversion(_operation, _sources, workdir, *_options):
            output = workdir / "protected.pdf"
            output.write_bytes(b"%PDF-1.7\n")
            return output, "application/pdf", output.name

        with tempfile.TemporaryDirectory() as tempdir:
            storage = Path(tempdir)
            with (
                patch("app.JOB_STORAGE_DIR", storage),
                patch("app._verify_firebase_id_token", return_value={"uid": "test-user"}),
                patch("app._run_conversion", side_effect=fake_conversion),
                TestClient(app) as client,
            ):
                response = client.post(
                    "/api/convert",
                    headers={"Authorization": "Bearer test-token"},
                    data={"operation": "pdf-protect", "new_password": "safe-password"},
                    files={"files": ("source.pdf", b"%PDF-1.7\n", "application/pdf")},
                )

            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.content, b"%PDF-1.7\n")
            self.assertEqual(list(storage.iterdir()), [])

    def test_busy_conversion_slot_returns_retryable_response_before_storing_upload(self):
        class BusySemaphore:
            async def acquire(self):
                return False

        with tempfile.TemporaryDirectory() as tempdir:
            storage = Path(tempdir)
            with (
                patch("app.JOB_STORAGE_DIR", storage),
                patch("app.conversion_semaphore", BusySemaphore()),
                patch("app._verify_firebase_id_token", return_value={"uid": "test-user"}),
                patch("app.rate_limiter.check", return_value=None),
                TestClient(app) as client,
            ):
                response = client.post(
                    "/api/convert",
                    headers={"Authorization": "Bearer test-token"},
                    data={"operation": "pdf-rotate"},
                    files={"files": ("source.pdf", b"%PDF-1.7\n", "application/pdf")},
                )

            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.headers["retry-after"], "5")
            self.assertEqual(list(storage.iterdir()), [])

    def test_conversion_timeout_keeps_storage_until_background_thread_finishes(self):
        def slow_conversion(_operation, _sources, workdir, *_options):
            time.sleep(0.1)
            output = workdir / "converted.pdf"
            output.write_bytes(b"%PDF-1.7\n")
            return output, "application/pdf", output.name

        with tempfile.TemporaryDirectory() as tempdir:
            storage = Path(tempdir)
            with (
                patch("app.JOB_STORAGE_DIR", storage),
                patch("app.CONVERSION_TIMEOUT_SECONDS", 0.01),
                patch("app._verify_firebase_id_token", return_value={"uid": "test-user"}),
                patch("app.rate_limiter.check", return_value=None),
                patch("app._run_conversion", side_effect=slow_conversion),
                TestClient(app) as client,
            ):
                response = client.post(
                    "/api/convert",
                    headers={"Authorization": "Bearer test-token"},
                    data={"operation": "pdf-rotate"},
                    files={"files": ("source.pdf", b"%PDF-1.7\n", "application/pdf")},
                )
                self.assertEqual(response.status_code, 504)
                self.assertEqual(len(list(storage.iterdir())), 1)
                time.sleep(0.2)

            self.assertEqual(list(storage.iterdir()), [])

    def test_startup_cleanup_removes_expired_conversion_files(self):
        with tempfile.TemporaryDirectory() as tempdir:
            storage = Path(tempdir)
            expired = storage / "conversion-expired"
            expired.mkdir()
            old_timestamp = time.time() - 7200
            old_file = expired / "input.pdf"
            old_file.write_bytes(b"%PDF-1.7\n")
            os.utime(old_file, (old_timestamp, old_timestamp))
            os.utime(expired, (old_timestamp, old_timestamp))

            with (
                patch("app.JOB_STORAGE_DIR", storage),
                patch("app.JOB_TTL_SECONDS", 3600),
                TestClient(app),
            ):
                pass

            self.assertFalse(expired.exists())

    def test_verified_firebase_token_reaches_conversion_route(self):
        with patch("app._verify_firebase_id_token", return_value={"uid": "test-user"}):
            with TestClient(app) as client:
                response = client.post(
                    "/api/convert",
                    headers={"Authorization": "Bearer test-token"},
                    data={"operation": "unsupported"},
                    files={"files": ("test.txt", b"test", "text/plain")},
                )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["detail"], "Unsupported conversion.")

    def test_rate_limited_api_response_includes_retry_after(self):
        with (
            patch("app._verify_firebase_id_token", return_value={"uid": "test-user"}),
            patch("app.rate_limiter.check", return_value=12),
            TestClient(app) as client,
        ):
            response = client.post(
                "/api/convert",
                headers={"Authorization": "Bearer test-token"},
            )

        self.assertEqual(response.status_code, 429)
        self.assertEqual(response.headers["retry-after"], "12")

    def test_conversion_rejects_file_with_mismatched_magic_bytes(self):
        with patch("app._verify_firebase_id_token", return_value={"uid": "test-user"}):
            with TestClient(app) as client:
                response = client.post(
                    "/api/convert",
                    headers={"Authorization": "Bearer test-token"},
                    data={"operation": "pdf-rotate"},
                    files={"files": ("fake.pdf", b"not a PDF", "application/pdf")},
                )

        self.assertEqual(response.status_code, 415)
        self.assertEqual(response.json()["detail"], "The file content does not match its extension.")

    def test_pdf_tool_route_returns_rotated_document(self):
        source = fitz.open()
        source.new_page()
        payload = source.tobytes()
        source.close()

        with patch("app._verify_firebase_id_token", return_value={"uid": "test-user"}):
            with TestClient(app) as client:
                response = client.post(
                    "/api/convert",
                    headers={"Authorization": "Bearer test-token"},
                    data={"operation": "pdf-rotate", "rotation": "180"},
                    files={"files": ("source.pdf", payload, "application/pdf")},
                )

        self.assertEqual(response.status_code, 200)
        with fitz.open(stream=response.content, filetype="pdf") as rotated:
            self.assertEqual(rotated[0].rotation, 180)

    def test_in_memory_rate_limit_is_per_user_and_expires(self):
        limiter = InMemoryRateLimiter(limit=2, window_seconds=10)

        self.assertIsNone(limiter.check("user-a", now=0))
        self.assertIsNone(limiter.check("user-a", now=1))
        self.assertEqual(limiter.check("user-a", now=2), 8)
        self.assertIsNone(limiter.check("user-b", now=2))
        self.assertIsNone(limiter.check("user-a", now=10))


if __name__ == "__main__":
    unittest.main()
