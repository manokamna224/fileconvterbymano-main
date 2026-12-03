import asyncio
import logging
import shutil
import time
from arq import cron
from arq.connections import RedisSettings

from app import (
    CONVERSION_TIMEOUT_SECONDS,
    ConversionError,
    _run_conversion,
)
from job_store import JOB_STORAGE_DIR, JOB_TTL_SECONDS, REDIS_URL, S3_BUCKET, get_s3_client

logger = logging.getLogger("file-converter.worker")
JOB_PREFIX = "conversion-job:"
JOB_EXPIRY_INDEX = "conversion-jobs:expiry"


async def process_conversion(
    ctx,
    job_id: str,
    owner_id: str,
    operation: str,
    input_names: list[str],
    options: dict,
) -> None:
    redis = ctx["redis"]
    job_key = f"{JOB_PREFIX}{job_id}"
    workdir = JOB_STORAGE_DIR / job_id
    await redis.hset(job_key, mapping={"status": "processing", "message": "Conversion started."})
    try:
        source_paths = [workdir / name for name in input_names]
        if not source_paths or any(path.parent != workdir or not path.is_file() for path in source_paths):
            raise ConversionError("The uploaded job files are no longer available. Please upload them again.")
        if operation.startswith("pdf-") and operation in {"pdf-split", "pdf-merge"}:
            pages = options.get("pages", "")
            if len(pages) > 4096:
                raise ConversionError("The page selection is too long.")

        result_path, media_type, filename = await asyncio.wait_for(
            asyncio.to_thread(
                _run_conversion,
                operation,
                source_paths,
                workdir,
                options.get("image_format", "jpeg"),
                int(options.get("dpi", 150)),
                options.get("page_size", "fit"),
                options.get("pages", ""),
                int(options.get("rotation", 90)),
                options.get("watermark", ""),
                options.get("language", "eng"),
            ),
            timeout=CONVERSION_TIMEOUT_SECONDS + 15,
        )
        storage = "local"
        result_key = ""
        s3 = get_s3_client()
        if s3 is not None:
            result_key = f"conversion-jobs/{job_id}/{filename}"
            await asyncio.to_thread(
                s3.upload_file,
                str(result_path),
                S3_BUCKET,
                result_key,
                ExtraArgs={"ContentType": media_type},
            )
            result_path.unlink()
            storage = "s3"

        now = int(time.time())
        await redis.hset(
            job_key,
            mapping={
                "status": "complete",
                "message": "Conversion complete.",
                "filename": filename,
                "media_type": media_type,
                "result_path": str(result_path) if storage == "local" else "",
                "result_key": result_key,
                "storage": storage,
                "expires_at": now + JOB_TTL_SECONDS,
                "owner_id": owner_id,
            },
        )
        await redis.zadd(JOB_EXPIRY_INDEX, {job_id: now + JOB_TTL_SECONDS})
    except asyncio.TimeoutError:
        await redis.hset(
            job_key,
            mapping={"status": "failed", "message": "Conversion took too long. Try a smaller document."},
        )
    except ConversionError as error:
        await redis.hset(job_key, mapping={"status": "failed", "message": str(error)})
    except Exception:
        logger.exception("Unexpected conversion job failure: %s", job_id)
        await redis.hset(
            job_key,
            mapping={"status": "failed", "message": "An unexpected conversion error occurred."},
        )
    finally:
        await redis.expire(job_key, JOB_TTL_SECONDS + 3600)


async def cleanup_expired_jobs(ctx) -> None:
    redis = ctx["redis"]
    now = int(time.time())
    job_ids = await redis.zrangebyscore(JOB_EXPIRY_INDEX, min="-inf", max=now)
    for raw_job_id in job_ids:
        job_id = raw_job_id.decode() if isinstance(raw_job_id, bytes) else raw_job_id
        job_key = f"{JOB_PREFIX}{job_id}"
        try:
            job_data = await redis.hgetall(job_key)
            if isinstance(job_data, dict):
                job_data = {
                    key.decode() if isinstance(key, bytes) else key:
                    value.decode() if isinstance(value, bytes) else value
                    for key, value in job_data.items()
                }
            result_key = job_data.get("result_key", "") if job_data else ""
            s3 = get_s3_client()
            if result_key and s3 is not None:
                await asyncio.to_thread(s3.delete_object, Bucket=S3_BUCKET, Key=result_key)
            await asyncio.to_thread(shutil.rmtree, JOB_STORAGE_DIR / job_id, True)
            await redis.delete(job_key)
            await redis.zrem(JOB_EXPIRY_INDEX, job_id)
        except Exception:
            logger.exception("Could not clean up expired conversion job: %s", job_id)


class WorkerSettings:
    functions = [process_conversion]
    cron_jobs = [cron(cleanup_expired_jobs, minute={0, 10, 20, 30, 40, 50})]
    redis_settings = RedisSettings.from_dsn(REDIS_URL or "redis://localhost:6379/0")
    max_jobs = 2
    job_timeout = CONVERSION_TIMEOUT_SECONDS + 30
    max_tries = 1
