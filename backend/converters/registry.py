from dataclasses import dataclass


@dataclass(frozen=True)
class ConverterSpec:
    input_extensions: frozenset[str]
    output_mime: str
    output_extension: str
    multiple_files: bool = False


PDF = "application/pdf"
ZIP = "application/zip"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
TEXT = "text/plain; charset=utf-8"
CSV = "text/csv; charset=utf-8"
JSON = "application/json"
IMAGE_EXTENSIONS = frozenset({
    ".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif", ".tif", ".tiff",
    ".heic", ".heif", ".avif",
})

CONVERTER_REGISTRY = {
    "docx-to-pdf": ConverterSpec(frozenset({".docx"}), PDF, ".pdf"),
    "ppt-to-pdf": ConverterSpec(frozenset({".ppt", ".pptx"}), PDF, ".pdf"),
    "pdf-to-docx": ConverterSpec(frozenset({".pdf"}), DOCX, ".docx"),
    "pdf-to-image": ConverterSpec(frozenset({".pdf"}), ZIP, ".zip"),
    "docx-to-image": ConverterSpec(frozenset({".docx"}), ZIP, ".zip"),
    "images-to-pdf": ConverterSpec(IMAGE_EXTENSIONS, PDF, ".pdf", multiple_files=True),
    "pdf-merge": ConverterSpec(frozenset({".pdf"}), PDF, ".pdf", multiple_files=True),
    "pdf-split": ConverterSpec(frozenset({".pdf"}), ZIP, ".zip"),
    "pdf-rotate": ConverterSpec(frozenset({".pdf"}), PDF, ".pdf"),
    "pdf-compress": ConverterSpec(frozenset({".pdf"}), PDF, ".pdf"),
    "pdf-watermark": ConverterSpec(frozenset({".pdf"}), PDF, ".pdf"),
    "pdf-page-numbers": ConverterSpec(frozenset({".pdf"}), PDF, ".pdf"),
    "pdf-to-text": ConverterSpec(frozenset({".pdf"}), TEXT, ".txt"),
    "pdf-reorder": ConverterSpec(frozenset({".pdf"}), PDF, ".pdf"),
    "pdf-extract-images": ConverterSpec(frozenset({".pdf"}), ZIP, ".zip"),
    "pdf-protect": ConverterSpec(frozenset({".pdf"}), PDF, ".pdf"),
    "pdf-unlock": ConverterSpec(frozenset({".pdf"}), PDF, ".pdf"),
    "pdf-ocr": ConverterSpec(frozenset({".pdf"}), PDF, ".pdf"),
    "pdf-ocr-to-docx": ConverterSpec(frozenset({".pdf"}), DOCX, ".docx"),
    "pdf-ocr-to-text": ConverterSpec(frozenset({".pdf"}), TEXT, ".txt"),
    "image-ocr-to-text": ConverterSpec(IMAGE_EXTENSIONS, TEXT, ".txt"),
    "image-ocr-to-pdf": ConverterSpec(IMAGE_EXTENSIONS, PDF, ".pdf"),
    "html-to-pdf": ConverterSpec(frozenset({".html", ".htm"}), PDF, ".pdf"),
    "markdown-to-pdf": ConverterSpec(frozenset({".md", ".markdown"}), PDF, ".pdf"),
    "markdown-to-docx": ConverterSpec(frozenset({".md", ".markdown"}), DOCX, ".docx"),
    "text-to-pdf": ConverterSpec(frozenset({".txt"}), PDF, ".pdf"),
    "rtf-to-pdf": ConverterSpec(frozenset({".rtf"}), PDF, ".pdf"),
    "odt-to-pdf": ConverterSpec(frozenset({".odt"}), PDF, ".pdf"),
    "xlsx-to-pdf": ConverterSpec(frozenset({".xlsx"}), PDF, ".pdf"),
    "heic-to-jpg": ConverterSpec(frozenset({".heic", ".heif", ".avif"}), "image/jpeg", ".jpg"),
    "pdf-to-excel": ConverterSpec(frozenset({".pdf"}), XLSX, ".xlsx"),
    "pdf-to-pptx": ConverterSpec(frozenset({".pdf"}), "application/vnd.openxmlformats-officedocument.presentationml.presentation", ".pptx"),
    "ppt-to-image": ConverterSpec(frozenset({".ppt", ".pptx"}), ZIP, ".zip"),
    "csv-to-xlsx": ConverterSpec(frozenset({".csv"}), XLSX, ".xlsx"),
    "xlsx-to-csv": ConverterSpec(frozenset({".xlsx"}), CSV, ".csv"),
    "csv-to-json": ConverterSpec(frozenset({".csv"}), JSON, ".json"),
    "json-to-csv": ConverterSpec(frozenset({".json"}), CSV, ".csv"),
    "xlsx-to-json": ConverterSpec(frozenset({".xlsx"}), JSON, ".json"),
    "json-to-xlsx": ConverterSpec(frozenset({".json"}), XLSX, ".xlsx"),
    "docx-to-xlsx": ConverterSpec(frozenset({".docx"}), XLSX, ".xlsx"),
    "xlsx-to-docx": ConverterSpec(frozenset({".xlsx"}), DOCX, ".docx"),
}
