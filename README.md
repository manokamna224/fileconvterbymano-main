# File Converter by Mano

React/Vite web app with a self-hostable Docker conversion API. LibreOffice handles Office documents, PyMuPDF renders PDFs, `pdf2docx` reconstructs editable Word documents, and `img2pdf` assembles images into PDFs.

## Run the full app with Docker

Requirements: Docker Engine and Docker Compose.

```sh
docker compose up --build
```

Open [http://localhost:8080](http://localhost:8080). The web container serves the app and proxies `/api` requests to the conversion API. Redis queues conversions for the worker. Input and output files use a shared temporary volume and are removed after the configured job-retention period (one hour by default).

## Supported conversions

| Tool | Formats and limits |
| --- | --- |
| DOCX → PDF | LibreOffice Writer |
| PPT/PPTX → PDF | LibreOffice Impress |
| PDF → DOCX | `pdf2docx`; optional OCR workflows support scanned PDFs |
| PDF → images | JPEG, PNG, or WebP; 72–300 DPI; ZIP download |
| DOCX → images | LibreOffice rendering; JPEG, PNG, or WebP; ZIP download |
| Images → PDF | JPG, PNG, WebP, BMP, GIF, and TIFF; Fit, A4, or Letter page size |
| PDF tools | Merge, split, reorder, rotate, compress, password-protect/unlock, watermark, add page numbers, and extract images or text |
| OCR | Searchable PDF, PDF-to-text/DOCX, and image-to-text/searchable PDF; English and Hindi |
| Documents | HTML, Markdown, text, RTF, ODT, and Excel to PDF; Markdown to DOCX |
| Spreadsheets | CSV, XLSX, and JSON conversions; PDF table extraction to XLSX |
| Presentations and images | PDF pages to image-based PPTX, PPT/PPTX to image ZIP, and HEIC/HEIF/AVIF to JPG |
| Browser-local PDF tools | Merge, split, reorder, and rotate PDFs without uploading them |
| PDF forms | Fill supported interactive PDF fields and save a local copy |
| Batch conversions | Convert up to 10 matching files (100 MB combined) sequentially into a ZIP |

The installable PWA caches the static app shell for offline loading. Sign-in and API-backed conversions still require a network connection. Public `/about`, `/faq`, and `/features/*` pages provide searchable product information; the sitemap and robots file are served from the web root.

The default deployment accepts at most 100 MB per job, 50 images per PDF, and 200 PDF pages. Conversion time is limited to 120 seconds. Spreadsheet conversions are limited to 100,000 rows, 512 columns, and 1,000,000 cells; JSON inputs are limited to 20 MB. These limits can be changed through the API and worker environment where applicable.

Office-to-PDF rendering depends on installed fonts and LibreOffice. It is not guaranteed to match every Microsoft Office version or proprietary effect exactly. PDF-to-DOCX reconstructs layout and may need manual corrections for complex documents. PDF-to-PPTX creates one image-based slide per PDF page; it does not produce editable text or shapes.

Uploads are checked against file signatures (and OOXML contents for Office files), not only their filename extensions. PDF split downloads a ZIP containing one PDF per selected page; leave its page selector empty to export every page. Text extraction requires selectable PDF text; use an OCR tool for scanned documents. Unlock password-protected PDFs before using other PDF tools.

## Background jobs, storage, and monitoring

The Compose stack starts Redis and an arq worker alongside the API. Job creation and result downloads require Firebase authentication. A Redis-backed sliding-window limiter is shared across API instances; job status polling does not consume conversion quota. The synchronous `/api/convert` endpoint remains available for compatibility and is used by password protect/unlock tools so passwords are not stored in Redis.

By default, uploads and results are stored in the shared `job-data` Docker volume and cleaned after `JOB_TTL_SECONDS` (default 3600). To use S3-compatible output storage, set `S3_BUCKET`, `S3_REGION`, and optionally `S3_ENDPOINT_URL`; provide credentials using `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. The worker still needs its shared temporary volume for inputs and in-progress output. Configure a lifecycle policy on the bucket as an additional safeguard for expired objects.

Structured JSON logs are written to container output. Set `SENTRY_DSN` to enable optional Sentry reporting and `SENTRY_TRACES_SAMPLE_RATE` to configure trace sampling (default `0`). Copy `.env.example` to `.env` for local Compose configuration; do not commit secrets. GitHub Actions runs backend tests and the frontend production build.

## PDF editor text replacement

Choose **Edit text**, then click a selectable text run to replace it. The editor first uses the configured API for text extraction and replacement. If the API is unavailable, the browser attempts text extraction and applies replacements locally. Local replacements use a white background and a standard font, so they may not match colored or image backgrounds, original fonts, or reflow paragraphs. API-based replacements may also use a substitute font when the original font is unavailable. Scanned pages should be OCR-processed before editing. Other annotation tools remain browser-based.

The included Docker setup processes PDFs locally. When using a separately hosted API, documents are sent to that API's operator; use an endpoint you trust.

## Deploying the frontend separately

For a separately hosted frontend such as Netlify, set the build environment variable `VITE_CONVERSION_API_URL` to the API's base URL including `/api`, for example `https://converter.example.com/api`. Set the API container's `CORS_ORIGINS` to the exact frontend origin (for example `https://converter.example.com`) and configure HTTPS, access controls, and request limits at the hosting proxy. Rebuild the frontend after changing its variable.

For Render with separate frontend and API services, set `VITE_CONVERSION_API_URL` in the frontend service to the API's **public HTTPS URL ending in `/api`** (for example `https://file-converter-api.onrender.com/api`) and redeploy the frontend. The default `/api` value is only for the included Docker Compose proxy; it will send requests to the frontend's Nginx instead of a separate Render API. Set the API service's `CORS_ORIGINS` to the exact frontend `onrender.com` origin.

The frontend Docker image can also run without a Compose `api` service; its Nginx proxy resolves the Compose hostname only when an `/api` request arrives. When hosting the frontend separately, build it with the API's absolute URL in `VITE_CONVERSION_API_URL` so requests go directly to that API.

The conversion and PDF text endpoints require a Firebase ID token and are limited to 10 conversion requests per authenticated user per minute by default. The Compose deployment shares this limit through Redis. The UI sends uploaded files to the configured API; deploy it only where you trust the operator and its infrastructure.

## Firebase Authentication setup

The Firebase Web SDK and authentication flows are configured in `firebase.js` for the registered web app. The app supports email/password sign-up and sign-in, Google sign-in, password reset, and sign-out. Users must sign in before accessing the app, and the API independently verifies Firebase ID tokens with the Firebase Admin SDK.

Before using authentication in development or production:

1. In the Firebase console, open **Authentication → Sign-in method** and enable **Email/Password** and **Google**. Choose a support email when prompted for Google.
2. Under **Authentication → Settings → Authorized domains**, add the frontend hostname (without `https://` or a path), such as `your-site.onrender.com`. Add the frontend domain, not the separate API domain. Keep `localhost` for local development.
3. Configure the API's Firebase Admin credentials. On Google Cloud, use an attached service identity. For local Docker, copy `.env.example` to `.env` and set `FIREBASE_SERVICE_ACCOUNT_JSON` to compact service-account JSON from the same Firebase project. Never commit service-account credentials.
4. Deploy the frontend over HTTPS, then test email/password sign-up, Google sign-in, password reset, sign-out, and an API conversion from that domain.

The Firebase web-app configuration in `firebase.js` is client-side configuration, not a service-account credential. Do not put Firebase Admin SDK keys or service-account files in the frontend. The public `/api/health` endpoint does not require authentication.

## Local frontend development

Install Node.js 22+, Python 3.12+, and Redis, then start the API, worker, and frontend in separate terminals. Configure `REDIS_URL=redis://localhost:6379/0` and the same `JOB_STORAGE_DIR` for the API and worker:

```sh
python -m pip install -r backend/requirements.txt
python -m uvicorn app:app --app-dir backend --host 127.0.0.1 --port 8000
npm ci
npm run dev
```

Run the API, worker, and frontend in separate terminals. Start the worker from the backend directory with `arq worker.WorkerSettings`. LibreOffice, Pandoc, Tesseract with English/Hindi language packs, Ghostscript, and qpdf must be installed locally for the corresponding conversions. The Vite development server proxies `/api` to `http://127.0.0.1:8000`.

Build the static frontend with `npm run build`. Run `npm run typecheck` and `npm run lint` for frontend checks. The browser end-to-end checks run with `npx playwright install chromium` followed by `npm run test:e2e`.

The PDF merge, split, reorder, rotate, and form-filling tools run in the browser and do not upload those input files. Other conversion tools send files to the configured API. Batch conversion processes files sequentially and downloads one ZIP; if a file fails, the batch reports the error rather than returning an incomplete archive.
