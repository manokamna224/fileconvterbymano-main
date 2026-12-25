# File Converter by Mano

## $0 zero-server quickstart

Use the browser-local tools without Docker, a Python API, Firebase sign-in, or a server bill. Install Node.js 22+, then run:

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Browser-local conversions keep files on your device. Sign-in is only relevant to optional server-assisted tools.

### Build and deploy the static app

```sh
npm run build
```

Publish the generated `dist/` directory:

| Host | Build command | Output directory |
| --- | --- | --- |
| Cloudflare Pages | `npm ci && npm run build` | `dist` |
| Netlify | `npm ci && npm run build` | `dist` |
| GitHub Pages | `npm ci && npm run build` | `dist` |

Set no `VITE_CONVERSION_API_URL` for a static-only deployment. Cloudflare Pages and the included Netlify config serve app routes through the SPA fallback. GitHub Pages project sites need a matching Vite base path and a 404 fallback. The PWA caches the app shell and static assets as they are loaded. Local tools work offline after their required app chunks and, for OCR, language assets have been cached once.

## What works locally and what needs the optional API

| 100% Browser-Local (Offline, No Login) | Optional Heavy-Conversion API |
| --- | --- |
| DOCX → PDF (local DOCX preview and PDF export); Images → PDF; PDF → images; PDF → image-based PPTX (one image slide per page) | PPT/PPTX/Excel → PDF |
| PDF merge, split, reorder, rotate, watermark, page numbers, text/image extraction, and interactive form filling | PDF → DOCX and PDF table extraction → XLSX |
| CSV, XLSX, and JSON conversions; browser-supported document conversions | Full `qpdf` / `Ghostscript` modes, including server-side PDF compression and protection |
| Local OCR to text or searchable PDF (English and Hindi) | DOCX/XLSX document conversions and office/PDF-to-image ZIP conversions that require server rendering |
| HEIC/HEIF/AVIF → JPG; sequential batches of up to 10 files / 100 MB combined | Other conversions explicitly marked as API-assisted in the app |

DOCX → PDF renders OOXML documents in the browser with `docx-preview`, then downloads a PDF or opens the browser's vector-text print-to-PDF flow. Complex Word effects (floating shapes, macros, and custom system fonts) may differ slightly from Microsoft Word. Single-page PDF → Images downloads the selected image directly; multi-page PDFs show a preview grid with individual downloads, a Download All Images action, and an optional ZIP.

API-only tools are hidden from the main tool grid unless `VITE_CONVERSION_API_URL` is configured and its `/api/health` endpoint is reachable. When the API is unavailable, browser-local tools remain usable. You can use local PDF tools without an account.

Browser-local PDFs are validated and processed in the browser. The app enforces relevant file/page limits, including 100 MB and 200 pages for PDF-to-image/PPTX workflows. PDF-to-PPTX creates one image-based slide per page, not editable text or shapes. HEIC/HEIF/AVIF batch conversion reports an individual file failure instead of producing a partial ZIP. Unlock encrypted PDFs before using local PDF tools.

The PWA shell is bundled with the app and makes no runtime dependency on external CDNs. Some first-use assets, such as OCR language data, need to be fetched from the app host before they are available offline.

## Checks

```sh
npm run typecheck
npm run lint
npm run build
npm run test:e2e
python -m pytest backend -q
```

Playwright uses the production preview server. Install its browser once with `npx playwright install chromium`.

## Optional heavy-conversion API

Run this section only if you need the server-assisted tools above. The API processes conversions directly with bounded concurrency, keeps temporary files under `JOB_STORAGE_DIR`, and removes expired files after `JOB_TTL_SECONDS` (default one hour).

### Run the API with Python

Install Python 3.12+, then install `backend/requirements.txt` and run FastAPI:

```sh
python -m pip install -r backend/requirements.txt
python -m uvicorn app:app --app-dir backend --host 127.0.0.1 --port 8000
```

Install the system tools required by the conversions you enable, such as LibreOffice, Pandoc, Tesseract with the desired language packs, `qpdf`, or Ghostscript. The API listens at `/api`, with a public `/api/health` endpoint.

For a separate frontend/API deployment, build the frontend with `VITE_CONVERSION_API_URL` set to the API base URL ending in `/api`, and configure the API's `CORS_ORIGINS` to the frontend origin. For local Vite development, `VITE_CONVERSION_API_URL=/api` enables its `/api` proxy to `127.0.0.1:8000`. Leave it unset for a static-only app.

### Optional Docker setup

The Compose file keeps the API as one service and the web frontend as an optional companion:

```sh
docker compose up --build api
```

To run both the API and web frontend, use `docker compose up --build`. The API is exposed on `127.0.0.1:8000`; the web frontend is exposed on `http://localhost:8080`.

### Optional Firebase authentication

Browser-local tools do not use Firebase sign-in. API endpoints that require authentication verify Firebase ID tokens. Configure the Firebase Web SDK in `firebase.js`, enable the desired sign-in providers in Firebase Authentication, and configure the API with the matching `FIREBASE_PROJECT_ID` and Firebase Admin credentials. Use an attached service identity where available, or set `FIREBASE_SERVICE_ACCOUNT_JSON` through a secret manager or an untracked local `.env` file. Never commit service-account credentials. The Firebase Web SDK config is public client configuration, not an Admin credential.

Copy `.env.example` only when configuring the optional API. Keep credentials out of source control. The API's in-memory request limiter applies per process; the default heavy-conversion concurrency is one job (up to two can be configured).
