import os
import tempfile
from pathlib import Path

JOB_TTL_SECONDS = int(os.getenv("JOB_TTL_SECONDS", "3600"))
JOB_STORAGE_DIR = Path(
    os.getenv("JOB_STORAGE_DIR", str(Path(tempfile.gettempdir()) / "file-converter-jobs"))
)
REDIS_URL = os.getenv("REDIS_URL", "")
S3_BUCKET = os.getenv("S3_BUCKET", "")
S3_REGION = os.getenv("S3_REGION", "")
S3_ENDPOINT_URL = os.getenv("S3_ENDPOINT_URL", "")


def get_s3_client():
    if not S3_BUCKET:
        return None
    import boto3

    return boto3.client(
        "s3",
        region_name=S3_REGION or None,
        endpoint_url=S3_ENDPOINT_URL or None,
    )
