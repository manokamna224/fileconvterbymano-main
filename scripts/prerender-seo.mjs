import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const SITE_URL = 'https://cloudfileconverterpro.com'
const DIST_DIR = path.resolve('dist')
const LASTMOD = '2027-01-01'

const ROUTES = [
  {
    path: '/about',
    title: 'About FileConvert PRO',
    description: 'Learn about FileConvert PRO, its conversion tools, privacy model, and supported formats.',
    h1: 'File conversion built for practical work',
    summary: 'FileConvert PRO brings PDF, document, image, spreadsheet, presentation, and OCR tools together in one browser-based web app. Browser-local tools work offline after their required assets are cached.',
    ogType: 'website',
    breadcrumb: 'About',
  },
  {
    path: '/faq',
    title: 'File converter FAQ',
    description: 'Answers about supported formats, privacy, conversion limits, and PDF tools.',
    h1: 'Frequently asked questions',
    summary: 'Answers about supported formats (PDF, DOCX, PPTX, HTML, Markdown, CSV, XLSX, JSON, HEIC), browser-local privacy, English and Hindi OCR, and offline PWA support.',
    ogType: 'website',
    breadcrumb: 'FAQ',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'Where are files processed?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: '100% browser-local conversions and PDF tools stay on your device. Office-to-PDF, PDF-to-DOCX, PDF table extraction, and selected advanced PDF modes use the optional API when configured and reachable.',
          },
        },
        {
          '@type': 'Question',
          name: 'What formats are supported?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'PDF, DOCX, PPT/PPTX, HTML, Markdown, text, RTF, ODT, CSV, XLSX, JSON, HEIC-family formats, and common images.',
          },
        },
        {
          '@type': 'Question',
          name: 'Does OCR work on scanned documents?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Yes. Image and PDF OCR run locally in English and Hindi.',
          },
        },
        {
          '@type': 'Question',
          name: 'Can I use the app offline?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Browser-local tools work offline after the app shell and required assets have been cached.',
          },
        },
      ],
    },
  },
  {
    path: '/features/pdf-tools',
    title: 'PDF tools | FileConvert PRO',
    description: 'Merge, split, reorder, rotate, compress, protect, and extract PDF documents.',
    h1: 'PDF tools',
    summary: 'Merge, split, reorder, rotate, add watermarks and page numbers, fill forms, and extract text or images from PDF documents right in your browser, including offline after caching.',
    ogType: 'article',
    breadcrumb: 'PDF tools',
  },
  {
    path: '/features/document-converter',
    title: 'Document converter | FileConvert PRO',
    description: 'Convert Word, PowerPoint, spreadsheet, HTML, and text documents to practical formats.',
    h1: 'Document converter',
    summary: 'Convert DOCX to PDF and transform CSV, XLSX, and JSON spreadsheets directly in your browser without uploading files.',
    ogType: 'article',
    breadcrumb: 'Document converter',
  },
  {
    path: '/features/image-converter',
    title: 'Image converter | FileConvert PRO',
    description: 'Convert images to PDF, render document pages to images, and prepare image files for sharing.',
    h1: 'Image converter',
    summary: 'Convert images to PDF, render PDF pages to JPG, PNG, or WEBP up to 300 DPI, and convert HEIC/HEIF/AVIF photos to JPG locally.',
    ogType: 'article',
    breadcrumb: 'Image converter',
  },
  {
    path: '/features/ocr',
    title: 'OCR and searchable documents | FileConvert PRO',
    description: 'Create searchable PDFs or extract text from scanned PDFs and images.',
    h1: 'OCR and searchable documents',
    summary: 'Run image and PDF OCR locally in English and Hindi to extract UTF-8 text or create searchable PDFs directly in your browser.',
    ogType: 'article',
    breadcrumb: 'OCR and searchable documents',
  },
  {
    path: '/features/pdf-forms',
    title: 'PDF form filler | FileConvert PRO',
    description: 'Fill supported interactive PDF forms directly in your browser without uploading the file.',
    h1: 'PDF form filler',
    summary: 'Fill text, checkbox, and selection fields in interactive PDF forms locally and download the completed PDF privately.',
    ogType: 'article',
    breadcrumb: 'PDF form filler',
  },
  {
    path: '/tools/image-to-pdf',
    title: 'Image to PDF Converter — Free & Private | FileConvert PRO',
    description: 'Convert JPG, PNG, WEBP, BMP, and GIF images to PDF directly in your browser. No uploads, no watermarks, and no account required.',
    h1: 'Image to PDF Converter',
    summary: 'Combine JPG, PNG, WEBP, BMP, and GIF images into a clean PDF document privately in your browser.',
    ogType: 'website',
    breadcrumb: 'Image to PDF',
  },
  {
    path: '/tools/pdf-to-image',
    title: 'PDF to Image Converter (JPG, PNG, WEBP) | FileConvert PRO',
    description: 'Render PDF pages into high-resolution JPG, PNG, or WEBP images up to 300 DPI directly in your browser with single or ZIP downloads.',
    h1: 'PDF to Image Converter',
    summary: 'Convert PDF pages to high-resolution JPG, PNG, or WEBP images up to 300 DPI with individual and ZIP downloads.',
    ogType: 'website',
    breadcrumb: 'PDF to Image',
  },
  {
    path: '/tools/docx-to-pdf',
    title: 'DOCX to PDF Converter — Free Browser Tool | FileConvert PRO',
    description: 'Preview and convert Microsoft Word (.docx) files to PDF privately in your browser without uploading documents to a server.',
    h1: 'DOCX to PDF Converter',
    summary: 'Preview Word (.docx) documents in your browser and export or print to PDF with zero uploads.',
    ogType: 'website',
    breadcrumb: 'DOCX to PDF',
  },
  {
    path: '/tools/pdf-tools',
    title: 'Free PDF Tools — Merge, Split, Rotate & Watermark | FileConvert PRO',
    description: 'Merge, split, reorder, rotate, watermark, add page numbers, and extract text or images from PDFs privately in your browser.',
    h1: 'PDF Tools',
    summary: 'Merge, split, reorder, rotate, watermark, number pages, and extract text or images from PDFs directly in your browser.',
    ogType: 'website',
    breadcrumb: 'PDF Tools',
  },
  {
    path: '/tools/pdf-form-filler',
    title: 'PDF Form Filler — Fill PDF Forms Locally | FileConvert PRO',
    description: 'Fill interactive PDF form fields (text, checkboxes, dropdowns) right in your browser and download the completed PDF privately.',
    h1: 'PDF Form Filler',
    summary: 'Fill text, checkbox, and dropdown fields in interactive PDF forms locally with zero uploads.',
    ogType: 'website',
    breadcrumb: 'PDF Form Filler',
  },
  {
    path: '/tools/more-conversions',
    title: 'OCR, Spreadsheet & HEIC Converter Tools | FileConvert PRO',
    description: 'Run English and Hindi OCR, convert CSV/XLSX/JSON spreadsheets, transform HEIC/HEIF/AVIF to JPG, and convert PDF to image-based PPTX locally.',
    h1: 'OCR, Spreadsheet & HEIC Conversions',
    summary: 'Local English and Hindi OCR, CSV/XLSX/JSON conversions, HEIC/HEIF/AVIF to JPG, and PDF to image-based PPTX.',
    ogType: 'website',
    breadcrumb: 'More Conversions',
  },
  {
    path: '/tools/docx-editor',
    title: 'Free Online DOCX Editor — Rich Text Word Editor | FileConvert PRO',
    description: 'Create, edit, format, and print or export Word documents directly in your browser with no sign-up required.',
    h1: 'DOCX Editor',
    summary: 'Rich-text browser Word document editor with instant print and PDF export — no account required.',
    ogType: 'website',
    breadcrumb: 'DOCX Editor',
  },
  {
    path: '/local/pdf-tools',
    title: 'Local PDF Tools — Offline Browser Processing | FileConvert PRO',
    description: 'Merge, split, reorder, rotate, watermark, number pages, and extract PDF text or images offline in your browser.',
    h1: 'Local PDF Tools',
    summary: 'Process PDF documents locally in your browser using Web Workers, including offline after caching.',
    ogType: 'website',
    breadcrumb: 'Local PDF Tools',
  },
  {
    path: '/local/pdf-form-filler',
    title: 'Local PDF Form Filler — No Upload Required | FileConvert PRO',
    description: 'Fill existing interactive PDF forms privately on your device with no server uploads.',
    h1: 'Local PDF Form Filler',
    summary: 'Fill supported interactive PDF form fields privately in your browser and download the filled copy.',
    ogType: 'website',
    breadcrumb: 'Local PDF Form Filler',
  },
  {
    path: '/local/pdf-to-image',
    title: 'Local PDF to Image Converter — Up to 300 DPI | FileConvert PRO',
    description: 'Render PDF pages to JPG, PNG, or WEBP directly on your device without uploading files.',
    h1: 'Local PDF to Image',
    summary: 'Convert PDF pages to high-resolution images locally with individual, bulk, and ZIP downloads.',
    ogType: 'website',
    breadcrumb: 'Local PDF to Image',
  },
  {
    path: '/local/ocr',
    title: 'Local OCR — English & Hindi Text Recognition | FileConvert PRO',
    description: 'Extract text or build searchable PDFs from scanned documents and images in English and Hindi right in your browser.',
    h1: 'Local OCR Tools',
    summary: 'Private browser-based English and Hindi OCR for images, TIFFs, and scanned PDFs.',
    ogType: 'website',
    breadcrumb: 'Local OCR',
  },
]

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function replaceTag(html, regex, replacement) {
  if (!regex.test(html)) {
    throw new Error(`Could not match SEO tag pattern: ${regex}`)
  }
  return html.replace(regex, replacement)
}

function renderRouteHtml(template, route) {
  const canonical = `${SITE_URL}${route.path}`
  const titleEsc = escapeHtml(route.title)
  const descEsc = escapeHtml(route.description)

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
      { '@type': 'ListItem', position: 2, name: route.breadcrumb, item: canonical },
    ],
  }
  const graph = [breadcrumbJsonLd]
  if (route.jsonLd) graph.push(route.jsonLd)
  const jsonLdScript = `<script id="route-jsonld" type="application/ld+json">${JSON.stringify(
    graph.length === 1 ? graph[0] : { '@context': 'https://schema.org', '@graph': graph.map(({ '@context': _ctx, ...rest }) => rest) },
  )}</script>`

  let html = template
  html = replaceTag(html, /<title>[\s\S]*?<\/title>/, `<title>${titleEsc}</title>`)
  html = replaceTag(html, /<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${descEsc}" />`)
  html = replaceTag(html, /<link rel="canonical" href="[^"]*"\s*\/?>/, `<link rel="canonical" href="${canonical}" />`)
  html = replaceTag(html, /<meta property="og:type" content="[^"]*"\s*\/?>/, `<meta property="og:type" content="${route.ogType}" />`)
  html = replaceTag(html, /<meta property="og:title" content="[^"]*"\s*\/?>/, `<meta property="og:title" content="${titleEsc}" />`)
  html = replaceTag(html, /<meta property="og:description" content="[^"]*"\s*\/?>/, `<meta property="og:description" content="${descEsc}" />`)
  html = replaceTag(html, /<meta property="og:url" content="[^"]*"\s*\/?>/, `<meta property="og:url" content="${canonical}" />`)
  html = replaceTag(html, /<meta name="twitter:title" content="[^"]*"\s*\/?>/, `<meta name="twitter:title" content="${titleEsc}" />`)
  html = replaceTag(html, /<meta name="twitter:description" content="[^"]*"\s*\/?>/, `<meta name="twitter:description" content="${descEsc}" />`)
  html = replaceTag(html, /<script type="application\/ld\+json">[\s\S]*?<\/script>/, jsonLdScript)

  const fallbackContent = `<main style="max-width:760px;margin:48px auto;padding:0 24px;font-family:system-ui,sans-serif"><h1>${escapeHtml(route.h1)}</h1><p>${escapeHtml(route.summary)}</p><p><a href="/">Back to FileConvert PRO</a></p></main>`
  html = replaceTag(html, /<div id="root"><\/div>/, `<div id="root">${fallbackContent}</div>`)
  return html
}

const template = await readFile(path.join(DIST_DIR, 'index.html'), 'utf8')
await Promise.all(
  ROUTES.map(async (route) => {
    const outputDir = path.join(DIST_DIR, ...route.path.split('/').filter(Boolean))
    await mkdir(outputDir, { recursive: true })
    await writeFile(path.join(outputDir, 'index.html'), renderRouteHtml(template, route), 'utf8')
  }),
)

const sitemapUrls = ['/', ...ROUTES.map((route) => route.path)]
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls
  .map((urlPath) => `  <url><loc>${SITE_URL}${urlPath}</loc><lastmod>${LASTMOD}</lastmod></url>`)
  .join('\n')}\n</urlset>\n`
await writeFile(path.join(DIST_DIR, 'sitemap.xml'), sitemap, 'utf8')
console.log(`Prerendered ${ROUTES.length} static SEO routes and updated dist/sitemap.xml (${sitemapUrls.length} URLs).`)
