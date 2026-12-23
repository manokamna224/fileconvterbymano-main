import csv
import json
import re
from itertools import chain
from pathlib import Path

from docx import Document
from docx.oxml.ns import qn
from docx.table import Table as DocxTable
from docx.text.paragraph import Paragraph
from openpyxl import Workbook, load_workbook
from openpyxl.cell import WriteOnlyCell

MAX_ROWS = 100_000
MAX_COLUMNS = 512
MAX_CELLS = 1_000_000
MAX_JSON_BYTES = 20 * 1024 * 1024


class TabularConversionError(Exception):
    pass


def _validate_row(row: list, row_number: int) -> list:
    if len(row) > MAX_COLUMNS:
        raise TabularConversionError(f"Spreadsheet rows cannot exceed {MAX_COLUMNS} columns.")
    if row_number > MAX_ROWS:
        raise TabularConversionError(f"Conversions are limited to {MAX_ROWS} rows.")
    return row


def _csv_rows(path: Path):
    with path.open("r", encoding="utf-8-sig", newline="") as stream:
        for row_number, row in enumerate(csv.reader(stream), start=1):
            yield _validate_row(row, row_number)


def _xlsx_rows(path: Path):
    workbook = load_workbook(path, read_only=True, data_only=True)
    try:
        if not workbook.worksheets:
            raise TabularConversionError("The Excel workbook does not contain a worksheet.")
        for row_number, row in enumerate(workbook.worksheets[0].iter_rows(values_only=True), start=1):
            yield _validate_row(list(row), row_number)
    finally:
        workbook.close()


def _json_objects(path: Path) -> tuple[list[str], list[dict]]:
    if path.stat().st_size > MAX_JSON_BYTES:
        raise TabularConversionError(f"JSON files are limited to {MAX_JSON_BYTES // (1024 * 1024)} MB.")
    try:
        with path.open("r", encoding="utf-8-sig") as stream:
            records = json.load(stream)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise TabularConversionError("The JSON file is invalid or is not UTF-8 encoded.") from error
    if not isinstance(records, list) or not all(isinstance(record, dict) for record in records):
        raise TabularConversionError("JSON spreadsheet conversions require an array of objects.")
    if len(records) > MAX_ROWS:
        raise TabularConversionError(f"Conversions are limited to {MAX_ROWS} rows.")

    columns = []
    seen = set()
    for record in records:
        for key in record:
            if not isinstance(key, str):
                raise TabularConversionError("JSON object keys must be strings.")
            if key not in seen:
                columns.append(key)
                seen.add(key)
    if len(columns) > MAX_COLUMNS:
        raise TabularConversionError(f"Spreadsheet rows cannot exceed {MAX_COLUMNS} columns.")
    if len(columns) * len(records) > MAX_CELLS:
        raise TabularConversionError(f"Conversions are limited to {MAX_CELLS} cells.")
    return columns, records


def _excel_safe_cell(worksheet, value):
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, (dict, list)):
        value = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    else:
        value = str(value)
    cell = WriteOnlyCell(worksheet, value=value)
    cell.data_type = "s"
    return cell


def _csv_safe_cell(value):
    if not isinstance(value, str):
        return value
    candidate = value.lstrip(" \t\r\n")
    is_number = re.fullmatch(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?", candidate)
    if candidate.startswith(("=", "+", "-", "@")) and not is_number:
        return f"'{value}"
    return value


def excel_safe_cell(worksheet, value):
    return _excel_safe_cell(worksheet, value)


def _write_xlsx(path: Path, rows) -> None:
    workbook = Workbook(write_only=True)
    worksheet = workbook.create_sheet("Data")
    cell_count = 0
    for row_number, row in enumerate(rows, start=1):
        _validate_row(row, row_number)
        cell_count += len(row)
        if cell_count > MAX_CELLS:
            raise TabularConversionError(f"Conversions are limited to {MAX_CELLS} cells.")
        worksheet.append([_excel_safe_cell(worksheet, value) for value in row])
    workbook.save(path)


def convert_tabular(operation: str, source: Path, output_dir: Path) -> tuple[Path, str, str]:
    if operation == "docx-to-xlsx":
        destination = output_dir / "converted.xlsx"
        _docx_to_xlsx(source, destination)
        return destination, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", destination.name

    if operation == "xlsx-to-docx":
        destination = output_dir / "converted.docx"
        _xlsx_to_docx(source, destination)
        return destination, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", destination.name

    if operation in {"csv-to-xlsx", "json-to-xlsx"}:
        destination = output_dir / "converted.xlsx"
        if operation == "csv-to-xlsx":
            rows = _csv_rows(source)
        else:
            columns, records = _json_objects(source)
            rows = chain(
                [columns],
                ([record.get(column) for column in columns] for record in records),
            )
        _write_xlsx(destination, rows)
        return destination, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", destination.name

    if operation in {"xlsx-to-csv", "json-to-csv"}:
        destination = output_dir / "converted.csv"
        rows = _xlsx_rows(source) if operation == "xlsx-to-csv" else _json_csv_rows(source)
        with destination.open("w", encoding="utf-8", newline="") as stream:
            writer = csv.writer(stream)
            cell_count = 0
            for row_number, row in enumerate(rows, start=1):
                row = _validate_row(row, row_number)
                cell_count += len(row)
                if cell_count > MAX_CELLS:
                    raise TabularConversionError(f"Conversions are limited to {MAX_CELLS} cells.")
                writer.writerow([_csv_safe_cell(value) for value in row])
        return destination, "text/csv; charset=utf-8", destination.name

    if operation in {"csv-to-json", "xlsx-to-json"}:
        source_rows = _csv_rows(source) if operation == "csv-to-json" else _xlsx_rows(source)
        destination = output_dir / "converted.json"
        _rows_to_json(source_rows, destination)
        return destination, "application/json", destination.name

    raise TabularConversionError("Unsupported spreadsheet conversion.")


def _docx_to_xlsx(source: Path, destination: Path) -> None:
    try:
        document = Document(source)
        workbook = Workbook(write_only=True)
        worksheet = workbook.create_sheet("Document")
        cell_count = 0
        row_count = 0
        table_number = 0

        for block in document.element.body.iterchildren():
            if block.tag == qn("w:p"):
                text = Paragraph(block, document).text
                if text.strip():
                    row_count += 1
                    if row_count > MAX_ROWS:
                        raise TabularConversionError(f"Conversions are limited to {MAX_ROWS} rows.")
                    worksheet.append(["Text", _excel_safe_cell(worksheet, text)])
                    cell_count += 2
            elif block.tag == qn("w:tbl"):
                table_number += 1
                row_count += 1
                if row_count > MAX_ROWS:
                    raise TabularConversionError(f"Conversions are limited to {MAX_ROWS} rows.")
                worksheet.append([f"Table {table_number}"])
                cell_count += 1
                for row_number, row in enumerate(DocxTable(block, document).rows, start=1):
                    values = [cell.text for cell in row.cells]
                    _validate_row(values, row_number)
                    row_count += 1
                    if row_count > MAX_ROWS:
                        raise TabularConversionError(f"Conversions are limited to {MAX_ROWS} rows.")
                    worksheet.append([_excel_safe_cell(worksheet, value) for value in values])
                    cell_count += len(values)
                    if cell_count > MAX_CELLS:
                        raise TabularConversionError(f"Conversions are limited to {MAX_CELLS} cells.")
            if cell_count > MAX_CELLS:
                raise TabularConversionError(f"Conversions are limited to {MAX_CELLS} cells.")

        workbook.save(destination)
    except TabularConversionError:
        raise
    except Exception as error:
        raise TabularConversionError("The Word document could not be converted to Excel.") from error


def _xlsx_to_docx(source: Path, destination: Path) -> None:
    workbook = None
    try:
        workbook = load_workbook(source, read_only=True, data_only=True)
        if not workbook.worksheets:
            raise TabularConversionError("The Excel workbook does not contain a worksheet.")

        document = Document()
        cell_count = 0
        for worksheet in workbook.worksheets:
            if worksheet.max_row > MAX_ROWS:
                raise TabularConversionError(f"Conversions are limited to {MAX_ROWS} rows.")
            if worksheet.max_column > MAX_COLUMNS:
                raise TabularConversionError(f"Spreadsheet rows cannot exceed {MAX_COLUMNS} columns.")

            document.add_heading(worksheet.title, level=1)
            table = None
            for row_number, row in enumerate(worksheet.iter_rows(values_only=True), start=1):
                values = _validate_row(list(row), row_number)
                cell_count += len(values)
                if cell_count > MAX_CELLS:
                    raise TabularConversionError(f"Conversions are limited to {MAX_CELLS} cells.")
                if not any(value is not None for value in values):
                    continue
                if table is None:
                    table = document.add_table(rows=0, cols=len(values))
                    table.style = "Table Grid"
                cells = table.add_row().cells
                for index, value in enumerate(values):
                    cells[index].text = "" if value is None else str(value)
            if table is None:
                document.add_paragraph("No data.")

        document.save(destination)
    except TabularConversionError:
        raise
    except Exception as error:
        raise TabularConversionError("The Excel workbook could not be converted to Word.") from error
    finally:
        if workbook is not None:
            workbook.close()


def _json_csv_rows(source: Path):
    columns, records = _json_objects(source)
    yield columns
    for record in records:
        yield [record.get(column) for column in columns]


def _rows_to_json(rows, destination: Path) -> None:
    iterator = iter(rows)
    try:
        headers = next(iterator)
    except StopIteration:
        raise TabularConversionError("The input file is empty.")
    if not headers:
        raise TabularConversionError("The input file must include a header row.")
    names = []
    used = set()
    for index, value in enumerate(headers, start=1):
        name = str(value).strip() if value is not None else ""
        if not name:
            name = f"column_{index}"
        candidate = name
        suffix = 2
        while candidate in used:
            candidate = f"{name}_{suffix}"
            suffix += 1
        names.append(candidate)
        used.add(candidate)

    records = []
    cell_count = len(names)
    for row_number, row in enumerate(iterator, start=2):
        row = _validate_row(row, row_number)
        cell_count += len(names)
        if cell_count > MAX_CELLS:
            raise TabularConversionError(f"Conversions are limited to {MAX_CELLS} cells.")
        records.append({
            name: row[index] if index < len(row) else None
            for index, name in enumerate(names)
        })
    with destination.open("w", encoding="utf-8") as stream:
        json.dump(records, stream, ensure_ascii=False, indent=2, default=str)
