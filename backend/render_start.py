import shutil
import signal
import subprocess
import sys
import time


def _stop_processes(processes):
    for process in processes:
        if process.poll() is None:
            process.terminate()

    for process in processes:
        if process.poll() is None:
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


def main():
    worker = shutil.which("arq")
    if worker is None:
        print("The arq executable is not installed.", file=sys.stderr, flush=True)
        return 1

    processes = []
    shutting_down = False

    def request_shutdown(_signum, _frame):
        nonlocal shutting_down
        shutting_down = True

    signal.signal(signal.SIGTERM, request_shutdown)
    signal.signal(signal.SIGINT, request_shutdown)

    try:
        processes.append(subprocess.Popen([worker, "worker.WorkerSettings"]))
        processes.append(
            subprocess.Popen(
                [
                    sys.executable,
                    "-m",
                    "uvicorn",
                    "app:app",
                    "--host",
                    "0.0.0.0",
                    "--port",
                    "8000",
                    "--workers",
                    "1",
                    "--limit-concurrency",
                    "4",
                    "--timeout-keep-alive",
                    "10",
                ]
            )
        )

        while not shutting_down:
            for process in processes:
                exit_code = process.poll()
                if exit_code is not None:
                    print(
                        f"API or worker process exited with status {exit_code}.",
                        file=sys.stderr,
                        flush=True,
                    )
                    return exit_code or 1
            time.sleep(0.25)
        return 0
    finally:
        _stop_processes(processes)


if __name__ == "__main__":
    sys.exit(main())
