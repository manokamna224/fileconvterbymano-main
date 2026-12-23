import csv
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from docx import Document
from openpyxl import Workbook, load_workbook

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

    def test_docx_to_xlsx_keeps_paragraphs_and_tables_in_order_as_text(self):
        source = self.workdir / "source.docx"
        document = Document()
        document.add_paragraph("A report")
        table = document.add_table(rows=1, cols=2)
        table.cell(0, 0).text = "Name"
        table.cell(0, 1).text = "=SUM(A1)"
        document.save(source)

        output, _, _ = convert_tabular("docx-to-xlsx", source, self.workdir)

        workbook = load_workbook(output, data_only=False)
        try:
            self.assertEqual(
                list(workbook.active.values),
                [("Text", "A report"), ("Table 1", None), ("Name", "=SUM(A1)")],
            )
            self.assertEqual(workbook.active["B3"].data_type, "s")
        finally:
            workbook.close()

    def test_xlsx_to_docx_converts_each_sheet_to_a_labeled_table(self):
        source = self.workdir / "source.xlsx"
        workbook = Workbook()
        workbook.active.title = "Summary"
        workbook.active.append(["Name", "Amount"])
        workbook.active.append(["Tea", 12])
        details = workbook.create_sheet("Details")
        details.append(["Item"])
        details.append(["Coffee"])
        workbook.save(source)

        output, _, _ = convert_tabular("xlsx-to-docx", source, self.workdir)

        document = Document(output)
        self.assertEqual([paragraph.text for paragraph in document.paragraphs], ["Summary", "Details"])
        self.assertEqual(
            [[[cell.text for cell in row.cells] for row in table.rows] for table in document.tables],
            [
                [["Name", "Amount"], ["Tea", "12"]],
                [["Item"], ["Coffee"]],
            ],
        )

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
