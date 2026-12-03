import shutil
import subprocess
from pathlib import Path


class OCRConversionError(Exception):
    pass


def _run(command: list[str], timeout: int) -> subprocess.CompletedProcess:
    try:
        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except FileNotFoundError as error:
        raise OCRConversionError("OCR tools are unavailable on the conversion server.") from error
    except subprocess.TimeoutExpired as error:
        raise OCRConversionError("OCR took too long. Try a smaller document or fewer pages.") from error
    return result


def create_searchable_pdf(source: Path, destination: Path, language: str, timeout: int) -> Path:
    executable = shutil.which("ocrmypdf")
    if not executable:
        raise OCRConversionError("OCRmyPDF is unavailable on the conversion server.")
    result = _run(
        [
            executable,
            "--skip-text",
            "--jobs",
            "1",
            "--language",
            language,
            "--output-type",
            "pdf",
            str(source),
            str(destination),
        ],
        timeout,
    )
    if result.returncode or not destination.is_file() or destination.stat().st_size == 0:
        raise OCRConversionError("Could not OCR this PDF. Check that the selected language is installed.")
    return destination


def recognize_image(source: Path, destination: Path, language: str, timeout: int, output_pdf: bool) -> Path:
    executable = shutil.which("tesseract")
    if not executable:
        raise OCRConversionError("Tesseract is unavailable on the conversion server.")
    output_base = destination.with_suffix("") if output_pdf else Path("stdout")
    command = [executable, str(source), str(output_base), "-l", language]
    if output_pdf:
        command.append("pdf")
    result = _run(command, timeout)
    if result.returncode:
        raise OCRConversionError("Could not recognize text in this image. Check that the selected language is installed.")
    result_path = output_base.with_suffix(".pdf") if output_pdf else destination
    if not output_pdf:
        destination.write_text(result.stdout, encoding="utf-8")
    if not result_path.is_file() or result_path.stat().st_size == 0:
        raise OCRConversionError("OCR did not produce an output file.")
    return result_path
