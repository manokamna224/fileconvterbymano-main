import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'

const FEATURES = {
  'pdf-tools': {
    title: 'PDF tools',
    description: 'Merge, split, reorder, rotate, compress, protect, and extract PDF documents.',
    detail: 'Use local browser processing for common page operations, or choose server tools for OCR and advanced conversions.',
  },
  'document-converter': {
    title: 'Document converter',
    description: 'Convert Word, PowerPoint, spreadsheet, HTML, and text documents to practical formats.',
    detail: 'Office rendering uses the configured conversion API. Complex formatting can vary between applications.',
  },
  'image-converter': {
    title: 'Image converter',
    description: 'Convert images to PDF, render document pages to images, and prepare image files for sharing.',
    detail: 'Choose supported image formats and page settings from the image conversion tools.',
  },
  ocr: {
    title: 'OCR and searchable documents',
    description: 'Create searchable PDFs or extract text from scanned PDFs and images.',
    detail: 'OCR requires the conversion service and supports English and Hindi when configured.',
  },
  'pdf-forms': {
    title: 'PDF form filler',
    description: 'Fill supported interactive PDF forms directly in your browser without uploading the file.',
    detail: 'Text, checkbox, and selection fields can be filled locally. Unsupported signature and specialized fields remain unchanged.',
  },
}

const PAGE_META = {
  about: {
    title: 'About FileConvert PRO',
    description: 'Learn about FileConvert PRO, its conversion tools, privacy model, and supported formats.',
  },
  faq: {
    title: 'File converter FAQ',
    description: 'Answers about supported formats, privacy, conversion limits, and PDF editing.',
  },
  'not-found': {
    title: 'Page not found',
    description: 'The page you requested could not be found.',
  },
}

type PageKind = keyof typeof PAGE_META | 'feature'

function isFeatureSlug(slug: string | undefined): slug is keyof typeof FEATURES {
  return slug !== undefined && Object.hasOwn(FEATURES, slug)
}

export default function SeoPages({ page }: { page: PageKind }) {
  const { slug } = useParams()
  const feature = page === 'feature' && isFeatureSlug(slug) ? FEATURES[slug] : null
  const meta = feature
    ? { title: `${feature.title} | FileConvert PRO`, description: feature.description }
    : page === 'feature' ? PAGE_META['not-found'] : PAGE_META[page]

  useEffect(() => {
    document.title = meta.title
    let descriptionTag = document.querySelector('meta[name="description"]')
    if (!descriptionTag) {
      descriptionTag = document.createElement('meta')
      descriptionTag.setAttribute('name', 'description')
      document.head.appendChild(descriptionTag)
    }
    descriptionTag.setAttribute('content', meta.description)
    let canonical = document.querySelector('link[rel="canonical"]')
    if (!canonical) {
      canonical = document.createElement('link')
      canonical.setAttribute('rel', 'canonical')
      document.head.appendChild(canonical)
    }
    canonical.setAttribute('href', window.location.href)
  }, [meta.title, meta.description])

  return (
    <main className="seo-page">
      <nav className="seo-nav" aria-label="Main navigation">
        <Link className="seo-brand" to="/">⇄ FileConvert PRO</Link>
        <div>
          <Link to="/about">About</Link>
          <Link to="/faq">FAQ</Link>
          <Link className="seo-signin" to="/login">Sign in</Link>
        </div>
      </nav>
      {feature ? (
        <article className="seo-content">
          <p className="seo-eyebrow">FileConvert PRO features</p>
          <h1>{feature.title}</h1>
          <p className="seo-lead">{feature.description}</p>
          <p>{feature.detail}</p>
          <Link className="seo-cta" to={slug === 'pdf-forms' ? '/local/pdf-form-filler' : slug === 'pdf-tools' ? '/local/pdf-tools' : '/login'}>
            {slug === 'pdf-forms' ? 'Open the local PDF form filler' : slug === 'pdf-tools' ? 'Open local PDF tools' : 'Sign in to use these tools'}
          </Link>
          <section className="seo-related">
            <h2>Explore more</h2>
            <ul>{Object.entries(FEATURES).filter(([id]) => id !== slug).map(([id, item]) => (
              <li key={id}><Link to={`/features/${id}`}>{item.title}</Link></li>
            ))}</ul>
          </section>
        </article>
      ) : page === 'about' ? (
        <article className="seo-content">
          <p className="seo-eyebrow">About the product</p>
          <h1>File conversion built for practical work</h1>
          <p className="seo-lead">FileConvert PRO brings PDF, document, image, spreadsheet, presentation, and OCR tools together in one web app.</p>
          <p>The web app can be self-hosted with its conversion API. Files sent to a conversion service are handled by that service operator; use an endpoint you trust.</p>
          <Link className="seo-cta" to="/features/pdf-tools">Explore PDF tools</Link>
        </article>
      ) : page === 'faq' ? (
        <article className="seo-content">
          <p className="seo-eyebrow">Help center</p>
          <h1>Frequently asked questions</h1>
          <h2>What formats are supported?</h2>
          <p>PDF, DOCX, PPT/PPTX, HTML, Markdown, text, RTF, ODT, CSV, XLSX, JSON, HEIC-family formats, and common images.</p>
          <h2>Where are my files processed?</h2>
          <p>Browser PDF page operations stay on your device. Other conversions upload files to the API configured by the app. In self-hosted deployments, you control that service.</p>
          <h2>Does OCR work on scanned documents?</h2>
          <p>Yes, using the configured conversion API. English and Hindi are supported when the service has the corresponding OCR language packs.</p>
          <h2>Can I use the app offline?</h2>
          <p>The installable app shell can load offline after it has been visited. Authentication and API-based conversions still require network access.</p>
          <Link className="seo-cta" to="/login">Sign in to continue</Link>
        </article>
      ) : (
        <article className="seo-content">
          <h1>{meta.title}</h1>
          <p className="seo-lead">{meta.description}</p>
          <Link className="seo-cta" to="/">Return to the app</Link>
        </article>
      )}
      <footer className="seo-footer">© {new Date().getFullYear()} FileConvert PRO</footer>
    </main>
  )
}
