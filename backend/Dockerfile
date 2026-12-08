FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOME=/tmp

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
       libreoffice-core \
       libreoffice-calc \
       libreoffice-writer \
       libreoffice-impress \
       pandoc \
       tesseract-ocr \
       tesseract-ocr-eng \
       tesseract-ocr-hin \
       ghostscript \
       qpdf \
       fonts-crosextra-carlito \
       fonts-crosextra-caladea \
       fonts-dejavu-core \
       fonts-liberation \
       fonts-noto-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app.py job_store.py worker.py render_start.py ./
COPY converters ./converters

RUN useradd --create-home --uid 10001 appuser \
    && mkdir -p /tmp/file-converter /data/jobs \
    && chown -R appuser:appuser /app /tmp/file-converter /data/jobs
USER 10001:10001

EXPOSE 8000
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--limit-concurrency", "4", "--timeout-keep-alive", "10"]
