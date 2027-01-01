import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import { applyPageSeo, SITE_URL } from '../lib/seo'

const FEATURES = {
  'pdf-tools': {
    title: 'PDF tools',
    description: 'Merge, split, reorder, rotate, compress, protect, and extract PDF documents.',
    detail: 'Merge, split, reorder, rotate, add watermarks and page numbers, fill forms, and extract content in your browser, including offline after assets are cached. Compression, encryption, and unlocking use the optional API.',
  },
  'document-converter': {
    title: 'Document converter',
    description: 'Convert Word, PowerPoint, spreadsheet, HTML, and text documents to practical formats.',
    detail: 'CSV/XLSX/JSON transforms run in your browser. Office rendering, PDF reconstruction, and table extraction use the optional API when configured and reachable.',
  },
  'image-converter': {
    title: 'Image converter',
    description: 'Convert images to PDF, render document pages to images, and prepare image files for sharing.',
    detail: 'Image-to-PDF, PDF-to-image, and HEIC/HEIF/AVIF-to-JPG conversions run in your browser without an API. PDF-to-PPTX also runs locally and creates one image-based slide per page, not editable text or shapes.',
  },
  ocr: {
    title: 'OCR and searchable documents',
    description: 'Create searchable PDFs or extract text from scanned PDFs and images.',
    detail: 'Image/PDF OCR and searchable-PDF creation run in your browser in English and Hindi. OCR-assisted PDF-to-DOCX uses the optional API.',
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
    description: 'Answers about supported formats, privacy, conversion limits, and PDF tools.',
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
  const isNotFound = page === 'not-found' || (page === 'feature' && !feature)
  const meta = feature
    ? { title: `${feature.title} | FileConvert PRO`, description: feature.description }
    : page === 'feature' || page === 'not-found' ? PAGE_META['not-found'] : PAGE_META[page]
  const path = feature && slug
    ? `/features/${slug}`
    : page === 'about'
      ? '/about'
      : page === 'faq'
        ? '/faq'
        : '/'

  useEffect(() => {
    const jsonLd = feature && slug
      ? {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
            { '@type': 'ListItem', position: 2, name: feature.title, item: `${SITE_URL}/features/${slug}` },
          ],
        }
      : page === 'faq'
        ? {
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: [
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
                name: 'Where are my files processed?',
                acceptedAnswer: {
                  '@type': 'Answer',
                  text: '100% browser-local conversions and PDF tools stay on your device. Office-to-PDF, PDF-to-DOCX, PDF table extraction, and selected advanced PDF modes use the optional API when configured and reachable.',
                },
              },
              {
                '@type': 'Question',
                name: 'Does OCR work on scanned documents?',
                acceptedAnswer: {
                  '@type': 'Answer',
                  text: 'Yes. Image and PDF OCR run locally in English and Hindi. OCR-assisted PDF-to-DOCX uses the configured conversion API.',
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
          }
        : undefined

    return applyPageSeo({
      title: meta.title,
      description: meta.description,
      path,
      noindex: isNotFound,
      ogType: feature ? 'article' : 'website',
      jsonLd,
    })
  }, [meta.title, meta.description, path, isNotFound, feature, slug, page])

  return (
    <main className="seo-page">
      <nav className="seo-nav" aria-label="Main navigation">
        <Link className="seo-brand" to="/">⇄ FileConvert PRO</Link>
        <div>
          <Link to="/about">About</Link>
          <Link to="/faq">FAQ</Link>
        </div>
      </nav>
      {feature ? (
        <article className="seo-content">
          <p className="seo-eyebrow">FileConvert PRO features</p>
          <h1>{feature.title}</h1>
          <p className="seo-lead">{feature.description}</p>
          <p>{feature.detail}</p>
          <Link className="seo-cta" to={slug === 'pdf-forms' ? '/local/pdf-form-filler' : slug === 'pdf-tools' ? '/local/pdf-tools' : slug === 'ocr' ? '/local/ocr' : '/'}>
            {slug === 'pdf-forms' ? 'Open the local PDF form filler' : slug === 'pdf-tools' ? 'Open local PDF tools' : slug === 'ocr' ? 'Open local OCR tools' : 'Browse conversion tools'}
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
          <p>Browser-local tools work without a backend, including offline after their required assets are cached. Optional server-assisted conversions require a reachable API; files sent to it are handled by that service operator, so use an endpoint you trust.</p>
          <p>
            <a
              href="https://websitelaunches.com/site/cloudfileconverterpro.com"
              target="_blank"
              rel="noopener noreferrer"
              className="hp-launch-badge"
            >
              <img
                src="https://websitelaunches.com/badge/cloudfileconverterpro.com.svg"
                alt="Established online - Public launch record"
                width={255}
                height={55}
              />
            </a>
          </p>
          <Link className="seo-cta" to="/features/pdf-tools">Explore PDF tools</Link>
        </article>
      ) : page === 'faq' ? (
        <article className="seo-content">
          <p className="seo-eyebrow">Help center</p>
          <h1>Frequently asked questions</h1>
          <h2>What formats are supported?</h2>
          <p>PDF, DOCX, PPT/PPTX, HTML, Markdown, text, RTF, ODT, CSV, XLSX, JSON, HEIC-family formats, and common images.</p>
          <h2>Where are my files processed?</h2>
          <p>100% browser-local conversions and PDF tools stay on your device. Office-to-PDF, PDF-to-DOCX, PDF table extraction, and selected advanced PDF modes use the optional API when configured and reachable. Those conversions upload files to that service; in self-hosted deployments, you control it.</p>
          <h2>Does OCR work on scanned documents?</h2>
          <p>Yes. Image and PDF OCR run locally in English and Hindi. OCR-assisted PDF-to-DOCX uses the configured conversion API.</p>
          <h2>Can I use the app offline?</h2>
          <p>Browser-local tools work offline after the app shell and required assets have been cached.</p>
          <Link className="seo-cta" to="/">Browse conversion tools</Link>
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
