import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from worker import process_conversion


class FakeRedis:
    def __init__(self):
        self.hashes = {}
        self.expiry = {}
        self.sorted_sets = {}

    async def hset(self, key, mapping):
        self.hashes.setdefault(key, {}).update(mapping)

    async def expire(self, key, seconds):
        self.expiry[key] = seconds

    async def zadd(self, key, mapping):
        self.sorted_sets.setdefault(key, {}).update(mapping)


class WorkerTests(unittest.IsolatedAsyncioTestCase):
    async def test_conversion_result_is_saved_for_the_owning_job(self):
        with tempfile.TemporaryDirectory() as tempdir:
            storage = Path(tempdir)
            job_id = "a" * 32
            workdir = storage / job_id
            workdir.mkdir()
            (workdir / "input.pdf").write_bytes(b"%PDF-1.7\n")
            output = workdir / "converted.pdf"
            output.write_bytes(b"%PDF-1.7\n")
            redis = FakeRedis()

            with (
                patch("worker.JOB_STORAGE_DIR", storage),
                patch("worker.get_s3_client", return_value=None),
                patch(
                    "worker.asyncio.to_thread",
                    new=AsyncMock(return_value=(output, "application/pdf", "converted.pdf")),
                ),
            ):
                await process_conversion(
                    {"redis": redis},
                    job_id,
                    "owner-1",
                    "pdf-rotate",
                    ["input.pdf"],
                    {},
                )

            job = redis.hashes[f"conversion-job:{job_id}"]
            self.assertEqual(job["status"], "complete")
            self.assertEqual(job["owner_id"], "owner-1")
            self.assertEqual(job["result_path"], str(output))
            self.assertGreater(redis.expiry[f"conversion-job:{job_id}"], 0)
            self.assertIn(job_id, redis.sorted_sets["conversion-jobs:expiry"])


if __name__ == "__main__":
    unittest.main()
