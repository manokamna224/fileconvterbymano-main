import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import fitz
from PIL import Image

from app import ConversionError, _check_pdf_pages, _images_to_pdf, _render_pdf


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


if __name__ == "__main__":
    unittest.main()
