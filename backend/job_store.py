import os
import tempfile
from pathlib import Path

JOB_TTL_SECONDS = int(os.getenv("JOB_TTL_SECONDS", "3600"))
JOB_STORAGE_DIR = Path(
    os.getenv("JOB_STORAGE_DIR", str(Path(tempfile.gettempdir()) / "file-converter-jobs"))
)

if JOB_TTL_SECONDS < 1:
    raise ValueError("JOB_TTL_SECONDS must be at least 1.")
