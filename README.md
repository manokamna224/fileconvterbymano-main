# File Converter by Mano

React/Vite web app with a self-hostable Docker conversion API. LibreOffice handles Office documents, PyMuPDF renders PDFs, `pdf2docx` reconstructs editable Word documents, and `img2pdf` assembles images into PDFs.

## Run the full app with Docker

Requirements: Docker Engine and Docker Compose.

```sh
docker compose up --build
```

Open [http://localhost:8080](http://localhost:8080). The web container serves the app and proxies `/api` requests to the conversion API. Uploaded files are processed in temporary storage and removed after each response, including failed conversions.

## Supported conversions

| Tool | Formats and limits |
| --- | --- |
| DOCX → PDF | LibreOffice Writer |
| PPT/PPTX → PDF | LibreOffice Impress |
| PDF → DOCX | `pdf2docx`; scanned PDFs need OCR, which is not included |
| PDF → images | JPEG, PNG, or WebP; 72–300 DPI; ZIP download |
| DOCX → images | LibreOffice rendering; JPEG, PNG, or WebP; ZIP download |
| Images → PDF | JPG, PNG, WebP, BMP, GIF, and TIFF; Fit, A4, or Letter page size |

The default deployment accepts at most 100 MB per request, 50 images per PDF, and 200 PDF pages. Conversion time is limited to 120 seconds. These limits can be changed through the API container's `MAX_UPLOAD_BYTES`, `MAX_PDF_PAGES`, and `CONVERSION_TIMEOUT_SECONDS` environment variables.

Office-to-PDF rendering depends on installed fonts and LibreOffice. It is not guaranteed to match every Microsoft Office version or proprietary effect exactly. PDF-to-DOCX reconstructs layout and may need manual corrections for complex documents.

## PDF editor text replacement

Choose **Edit text**, then click a selectable text run to replace it. The editor first uses the configured API for text extraction and replacement. If the API is unavailable, the browser attempts text extraction and applies replacements locally. Local replacements use a white background and a standard font, so they may not match colored or image backgrounds, original fonts, or reflow paragraphs. API-based replacements may also use a substitute font when the original font is unavailable. Scanned pages need OCR, which is not included. Other annotation tools remain browser-based.

The included Docker setup processes PDFs locally. When using a separately hosted API, documents are sent to that API's operator; use an endpoint you trust.

## Deploying the frontend separately

For a separately hosted frontend such as Netlify, set the build environment variable `VITE_CONVERSION_API_URL` to the API's base URL including `/api`, for example `https://converter.example.com/api`. Set the API container's `CORS_ORIGINS` to the exact frontend origin (for example `https://converter.example.com`) and configure HTTPS, access controls, and request limits at the hosting proxy. Rebuild the frontend after changing its variable.

For Render with separate frontend and API services, set `VITE_CONVERSION_API_URL` in the frontend service to the API's **public HTTPS URL ending in `/api`** (for example `https://file-converter-api.onrender.com/api`) and redeploy the frontend. The default `/api` value is only for the included Docker Compose proxy; it will send requests to the frontend's Nginx instead of a separate Render API. Set the API service's `CORS_ORIGINS` to the exact frontend `onrender.com` origin.

The frontend Docker image can also run without a Compose `api` service; its Nginx proxy resolves the Compose hostname only when an `/api` request arrives. When hosting the frontend separately, build it with the API's absolute URL in `VITE_CONVERSION_API_URL` so requests go directly to that API.

The conversion and PDF text endpoints require a Firebase ID token and are limited to 10 requests per authenticated user per minute by default. This in-memory limit is per API process; for multi-instance production deployments, also configure a shared rate limiter or a trusted edge/API gateway. The UI sends uploaded files to the configured API; deploy it only where you trust the operator and its infrastructure.

## Firebase Authentication setup

The Firebase Web SDK and authentication flows are configured in `firebase.js` for the registered web app. The app supports email/password sign-up and sign-in, Google sign-in, password reset, and sign-out. Users must sign in before accessing the app, and the API independently verifies Firebase ID tokens with the Firebase Admin SDK.

Before using authentication in development or production:

1. In the Firebase console, open **Authentication → Sign-in method** and enable **Email/Password** and **Google**. Choose a support email when prompted for Google.
2. Under **Authentication → Settings → Authorized domains**, add the frontend hostname (without `https://` or a path), such as `your-site.onrender.com`. Add the frontend domain, not the separate API domain. Keep `localhost` for local development.
3. Configure the API's Firebase Admin credentials. On Google Cloud, use an attached service identity. For local Docker, copy `.env.example` to `.env` and set `FIREBASE_SERVICE_ACCOUNT_JSON` to compact service-account JSON from the same Firebase project. Never commit service-account credentials.
4. Deploy the frontend over HTTPS, then test email/password sign-up, Google sign-in, password reset, sign-out, and an API conversion from that domain.

The Firebase web-app configuration in `firebase.js` is client-side configuration, not a service-account credential. Do not put Firebase Admin SDK keys or service-account files in the frontend. The public `/api/health` endpoint does not require authentication.

## Local frontend development

Install Node.js 22+ and Python 3.12+, then start the API and frontend in separate terminals:

```sh
python -m pip install -r backend/requirements.txt
python -m uvicorn app:app --app-dir backend --host 127.0.0.1 --port 8000
npm ci
npm run dev
```

LibreOffice must be installed locally for DOCX/PPT/PPTX conversion. The Vite development server proxies `/api` to `http://127.0.0.1:8000`.

Build the static frontend with `npm run build`.
