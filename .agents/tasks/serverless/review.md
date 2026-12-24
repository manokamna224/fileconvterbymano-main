# Serverless Migration Review — Pass 2

## Evidence Summary

### Build
`dist/index.html` exists. The coder recorded `vite build` completing with exit 0. Build requirement is met.

### Dist bundle scan
Grep over `dist/**` for `firebase`, `apiAvailability`, `conversionApi`, `LoginPage`, `SignUpPage`, `ForgotPassword`, `onAuthStateChanged`, `sign-in`, `Sign In`, `Sign Out` returned one match: a false-positive `"minus sign in the middle"` comment inside `dist/assets/pdf.worker.min-CXgfMxHN.mjs` (a third-party pdf.js worker), unrelated to auth or Firebase. No auth or API-client code is present in the bundle.

### package.json
`firebase` does not appear in `dependencies` or `devDependencies`. ✓

### App.tsx
No Firebase imports. No auth routes (`/login`, `/signup`, `/forgot-password`). No `startApiAvailabilityMonitoring`. No `onAuthStateChanged`. Routes are limited to `/`, `/tools/:toolId`, `/about`, `/faq`, `/features/:slug`, and `/local/*`. ✓

### main.tsx
No Firebase or auth imports. PWA service-worker registration is preserved. ✓

### HomePage.tsx
No `user` prop, no sign-in/sign-out buttons, no auth state. Dark/light theme toggle, hero section, tools grid, FAQ, and footer are all intact. Mobile menu contains only Tools/About/FAQ links. No sign-in references anywhere in the file. ✓

### SeoPages.tsx — Prior blocker resolved
Pass 1 found a sign-in reference at line 122 of SeoPages.tsx: `"API-assisted tools require VITE_CONVERSION_API_URL, a reachable service, network access, and sign-in when the service requires authentication."` That line is gone. The current "Can I use the app offline?" FAQ answer reads: `"Browser-local tools work offline after the app shell and required assets have been cached."` — no sign-in mention. ✓

### Converters (PdfTools.tsx, MoreConversions.tsx, PdfFormFiller.tsx, etc.)
None import `apiAvailability`, `conversionApi`, `ApiAvailabilityNotice`, or `firebase`. All operations run locally in the browser. ✓

### Legacy dead-code files
`firebase.js`, `conversionApi.js`, `apiAvailability.ts`, `converters/ApiAvailabilityNotice.tsx`, `LoginPage.jsx`, `SignUpPage.jsx`, `ForgotPasswordPage.jsx`, `firebaseAuthErrors.js`, `ConverterPage.jsx` are still present on disk but are unreachable from any active import chain. The dist scan confirms none entered the bundle. The functional requirement (browser-only, no Firebase, no API calls at runtime) is satisfied.

## Verdict
APPROVED — all blockers resolved, build succeeded, dist bundle is clean.
