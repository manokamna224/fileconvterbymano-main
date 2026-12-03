import csv
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from openpyxl import load_workbook

from converters.ocr import recognize_image
from converters.tabular import convert_tabular


class TabularConversionTests(unittest.TestCase):
    def setUp(self):
        self.tempdir = tempfile.TemporaryDirectory()
        self.workdir = Path(self.tempdir.name)

    def tearDown(self):
        self.tempdir.cleanup()

    def test_csv_to_xlsx_keeps_formula_like_values_as_text(self):
        source = self.workdir / "source.csv"
        source.write_text("label,value\n=1+1,-42\n", encoding="utf-8")

        output, _, _ = convert_tabular("csv-to-xlsx", source, self.workdir)

        workbook = load_workbook(output, data_only=False)
        try:
            cell = workbook.active["A2"]
            self.assertEqual(cell.value, "=1+1")
            self.assertEqual(cell.data_type, "s")
        finally:
            workbook.close()

    def test_json_to_csv_escapes_formula_values_and_preserves_numbers(self):
        source = self.workdir / "source.json"
        source.write_text(
            json.dumps([{"formula": "=1+1", "text": "  @SUM(A1)", "number": -42}]),
            encoding="utf-8",
        )

        output, _, _ = convert_tabular("json-to-csv", source, self.workdir)

        with output.open(encoding="utf-8", newline="") as stream:
            rows = list(csv.reader(stream))
        self.assertEqual(rows[1], ["'=1+1", "'  @SUM(A1)", "-42"])

    def test_image_ocr_reads_tesseract_stdout_and_writes_text_file(self):
        source = self.workdir / "source.png"
        source.write_bytes(b"image")
        destination = self.workdir / "recognized.txt"
        completed = subprocess.CompletedProcess([], 0, stdout="recognized words\n")

        with (
            patch("converters.ocr.shutil.which", return_value="tesseract"),
            patch("converters.ocr._run", return_value=completed) as run,
        ):
            result = recognize_image(source, destination, "eng", 30, output_pdf=False)

        self.assertEqual(result, destination)
        self.assertEqual(destination.read_text(encoding="utf-8"), "recognized words\n")
        self.assertEqual(
            run.call_args.args[0],
            ["tesseract", str(source), "stdout", "-l", "eng"],
        )


if __name__ == "__main__":
    unittest.main()
