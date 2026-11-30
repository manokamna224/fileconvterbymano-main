import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import fitz
from PIL import Image
from fastapi.testclient import TestClient

from app import (
    ConversionError,
    SlidingWindowRateLimiter,
    _check_pdf_pages,
    _images_to_pdf,
    _render_pdf,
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


class AuthenticationAndRateLimitTests(unittest.TestCase):
    def test_health_endpoint_is_public_but_conversion_requires_authentication(self):
        with TestClient(app) as client:
            self.assertEqual(client.get("/api/health").status_code, 200)

            response = client.post("/api/convert")

        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["detail"], "Sign in is required to use conversion services.")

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

    def test_sliding_window_rate_limit_is_per_user_and_expires(self):
        limiter = SlidingWindowRateLimiter(limit=2, window_seconds=10)

        self.assertIsNone(limiter.check("user-a", now=0))
        self.assertIsNone(limiter.check("user-a", now=1))
        self.assertEqual(limiter.check("user-a", now=2), 8)
        self.assertIsNone(limiter.check("user-b", now=2))
        self.assertIsNone(limiter.check("user-a", now=10))


if __name__ == "__main__":
    unittest.main()
