import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import type { CSSProperties } from 'react'
import { useApiAvailability } from '../lib/apiAvailability'
import { applyPageSeo } from '../lib/seo'
import './HomePage.css'

const ImageToPdf = lazy(() => import('./local/ImageToPdf'))
const PdfToImage = lazy(() => import('./local/PdfToImage'))
const DocxToPdf = lazy(() => import('./local/DocxToPdf'))
const PdfToDocx = lazy(() => import('./local/PdfToDocx'))
const DocxToImage = lazy(() => import('./local/DocxToImage'))
const PptToPdf = lazy(() => import('./local/PptToPdf'))
const PdfTools = lazy(() => import('./local/PdfTools'))
const MoreConversions = lazy(() => import('./local/MoreConversions'))
const PdfFormFiller = lazy(() => import('./local/PdfFormFiller'))
const DocxEditor = lazy(() => import('./editors/DocxEditor'))

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: string }>
}

function accentStyle(color: string): CSSProperties & { '--accent': string } {
  return { '--accent': color }
}

const SECTIONS = [
  { id: 'image-to-pdf',  icon: '🖼️', label: 'Image → PDF',   desc: 'JPG, PNG, WEBP, BMP, GIF → PDF',         color: '#6c63ff', component: ImageToPdf  },
  { id: 'pdf-to-image',  icon: '📄', label: 'PDF → Image',   desc: 'PDF pages → JPG / PNG / WEBP',            color: '#f857a6', component: PdfToImage  },
  { id: 'docx-to-pdf',   icon: '📝', label: 'DOCX → PDF',    desc: 'Word document to PDF',                    color: '#43b89c', component: DocxToPdf   },
  { id: 'pdf-to-docx',   icon: '📋', label: 'PDF → DOCX',    desc: 'PDF to editable Word document',           color: '#ff9800', component: PdfToDocx   },
  { id: 'docx-to-image', icon: '🗒️', label: 'DOCX → Image',  desc: 'Word pages → JPG / PNG images',           color: '#e91e63', component: DocxToImage },
  { id: 'ppt-to-pdf',    icon: '📊', label: 'PPT → PDF',     desc: 'PowerPoint slides to PDF',                color: '#ff5722', component: PptToPdf    },
  { id: 'pdf-tools',     icon: '🧰', label: 'PDF Tools',      desc: 'Merge, split, reorder, rotate, extract images and text', color: '#673ab7', component: PdfTools },
  { id: 'pdf-form-filler', icon: '📝', label: 'PDF Form Filler', desc: 'Fill existing interactive PDF forms privately in your browser', color: '#3f51b5', component: PdfFormFiller },
  { id: 'more-conversions', icon: '🧩', label: 'More Conversions', desc: 'OCR, HTML, Markdown, spreadsheet, HEIC, and presentation tools', color: '#009688', component: MoreConversions },
  { id: 'docx-editor',   icon: '📄', label: 'DOCX Editor',   desc: 'Full rich-text Word document editor',     color: '#4caf50', component: DocxEditor, featured: true },
]

const API_ONLY_TOOL_IDS = new Set(['pdf-to-docx', 'docx-to-image', 'ppt-to-pdf'])

const HOME_SEO = {
  title: 'FileConvert PRO — Free Browser-Based File Converter & PDF Tools',
  description: 'Convert and edit PDF, Word (DOCX), image, HEIC, CSV/XLSX/JSON, and scanned OCR files privately in your browser. Free, offline-ready, no uploads or sign-up.',
}

const TOOL_SEO: Record<string, { title: string; description: string }> = {
  'image-to-pdf': {
    title: 'Image to PDF Converter — Free & Private | FileConvert PRO',
    description: 'Convert JPG, PNG, WEBP, BMP, and GIF images to PDF directly in your browser. No uploads, no watermarks, and no account required.',
  },
  'pdf-to-image': {
    title: 'PDF to Image Converter (JPG, PNG, WEBP) | FileConvert PRO',
    description: 'Render PDF pages into high-resolution JPG, PNG, or WEBP images up to 300 DPI directly in your browser with single or ZIP downloads.',
  },
  'docx-to-pdf': {
    title: 'DOCX to PDF Converter — Free Browser Tool | FileConvert PRO',
    description: 'Preview and convert Microsoft Word (.docx) files to PDF privately in your browser without uploading documents to a server.',
  },
  'pdf-tools': {
    title: 'Free PDF Tools — Merge, Split, Rotate & Watermark | FileConvert PRO',
    description: 'Merge, split, reorder, rotate, watermark, add page numbers, and extract text or images from PDFs privately in your browser.',
  },
  'pdf-form-filler': {
    title: 'PDF Form Filler — Fill PDF Forms Locally | FileConvert PRO',
    description: 'Fill interactive PDF form fields (text, checkboxes, dropdowns) right in your browser and download the completed PDF privately.',
  },
  'more-conversions': {
    title: 'OCR, Spreadsheet & HEIC Converter Tools | FileConvert PRO',
    description: 'Run English and Hindi OCR, convert CSV/XLSX/JSON spreadsheets, transform HEIC/HEIF/AVIF to JPG, and convert PDF to image-based PPTX locally.',
  },
  'docx-editor': {
    title: 'Free Online DOCX Editor — Rich Text Word Editor | FileConvert PRO',
    description: 'Create, edit, format, and print or export Word documents directly in your browser with no sign-up required.',
  },
}

const FAQS = [
  { q: 'Where are files processed?',        a: 'Everything runs in your browser. No files are uploaded to any server. All conversion, editing, and OCR happens locally on your device.' },
  { q: 'Do I need to create an account?',   a: 'No. There is no account, login, or sign-up. All tools work immediately without any registration.' },
  { q: 'What file formats are supported?',  a: 'Tools support PDF, DOCX, PPT/PPTX, HTML, Markdown, text, RTF, ODT, CSV, XLSX, JSON, HEIC/HEIF/AVIF, and common image formats. Uploads are limited to 100 MB and PDF work is limited to 200 pages.' },
  { q: 'Does it work on mobile?',           a: 'Yes — the entire app is fully responsive and works on phones and tablets.' },
  { q: 'Does PDF-to-Word preserve every layout?', a: 'It reconstructs editable content, but complex layouts may need cleanup. Use the OCR conversion tools for scanned PDFs.' },
]

export default function HomePage() {
  const navigate = useNavigate()
  const { toolId } = useParams()
  const activeSection = toolId || null
  const [menuOpen, setMenuOpen] = useState(false)
  const [openFaq, setOpenFaq] = useState<number | null>(null)
  const [toolSearch, setToolSearch] = useState('')
  const [theme, setTheme] = useState(() => localStorage.getItem('fileconvert-theme') || 'dark')
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const { apiAvailable } = useApiAvailability()

  useEffect(() => {
    const seo = activeSection ? TOOL_SEO[activeSection] : undefined
    if (activeSection && seo) {
      return applyPageSeo({
        title: seo.title,
        description: seo.description,
        path: `/tools/${activeSection}`,
      })
    }
    if (activeSection) {
      const matched = SECTIONS.find((section) => section.id === activeSection)
      return applyPageSeo({
        title: matched ? `${matched.label} | FileConvert PRO` : 'Tool not found | FileConvert PRO',
        description: matched ? matched.desc : HOME_SEO.description,
        path: matched ? `/tools/${matched.id}` : '/',
        noindex: !matched || API_ONLY_TOOL_IDS.has(matched.id),
      })
    }
    return applyPageSeo({
      title: HOME_SEO.title,
      description: HOME_SEO.description,
      path: '/',
    })
  }, [activeSection])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('fileconvert-theme', theme)
  }, [theme])

  useEffect(() => {
    function captureInstallPrompt(event: Event) {
      event.preventDefault()
      setInstallPrompt(event as BeforeInstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', captureInstallPrompt)
    return () => window.removeEventListener('beforeinstallprompt', captureInstallPrompt)
  }, [])

  function scrollTo(id: string) {
    setMenuOpen(false)
    if (activeSection) navigate('/')
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
  }

  function openSection(id: string) {
    navigate(`/tools/${id}`)
  }

  async function installApp() {
    if (!installPrompt) return
    await installPrompt.prompt()
    await installPrompt.userChoice
    setInstallPrompt(null)
  }

  const visibleSections = SECTIONS.filter((section) => (
    apiAvailable || !API_ONLY_TOOL_IDS.has(section.id)
  ))
  const active = visibleSections.find((s) => s.id === activeSection)
  const ActiveComponent = active?.component
  const visibleConverters = visibleSections.filter((section) => (
    !section.featured
    && `${section.label} ${section.desc}`.toLowerCase().includes(toolSearch.trim().toLowerCase())
  ))

  /* ── Tool view ── */
  if (activeSection && ActiveComponent) {
    return (
      <div className="hp-root" data-theme={theme}>
        <nav className="hp-nav">
          <button className="hp-nav-brand" onClick={() => navigate('/')}>
            <span className="hp-brand-icon">⇄</span>
            <span>FileConvert <span className="hp-pro-badge">PRO</span></span>
          </button>
          <div className="hp-nav-right">
            <button
              type="button"
              className="hp-nav-btn hp-theme-toggle"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              aria-pressed={theme === 'dark'}
              onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}
            >
              {theme === 'dark' ? '☀️ Light' : '🌙 Dark'}
            </button>
          </div>
          <button className="hp-back-btn-nav" onClick={() => navigate('/')}>← Back to Home</button>
        </nav>
        <div className="hp-tool-view">
          <Suspense fallback={<p role="status" className="hp-tool-loading">Loading tool…</p>}>
            <ActiveComponent />
          </Suspense>
        </div>
      </div>
    )
  }

  return (
    <div className="hp-root" data-theme={theme}>

      {/* ══ NAVBAR ══ */}
      <nav className="hp-nav">
        <button className="hp-nav-brand" onClick={() => scrollTo('top')}>
          <span className="hp-brand-icon">⇄</span>
          <span>FileConvert <span className="hp-pro-badge">PRO</span></span>
        </button>

        {/* Desktop nav links */}
        <div className="hp-nav-links">
          <button onClick={() => scrollTo('tools')}>Tools</button>
          <button onClick={() => scrollTo('about')}>About</button>
          <button onClick={() => scrollTo('faq')}>FAQ</button>
        </div>

        <div className="hp-nav-right">
          <button
            type="button"
            className="hp-nav-btn hp-theme-toggle"
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            aria-pressed={theme === 'dark'}
            onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? '☀️ Light' : '🌙 Dark'}
          </button>
          {installPrompt && <button className="hp-nav-btn" onClick={installApp}>Install app</button>}
          {/* Hamburger */}
          <button className="hp-hamburger" onClick={() => setMenuOpen((v) => !v)} aria-label="Menu">
            <span /><span /><span />
          </button>
        </div>
      </nav>

      {/* Mobile menu drawer */}
      {menuOpen && (
        <div className="hp-mobile-menu">
          <button onClick={() => scrollTo('tools')}>🔄 Tools</button>
          <button onClick={() => scrollTo('about')}>ℹ️ About</button>
          <button onClick={() => scrollTo('faq')}>❓ FAQ</button>
        </div>
      )}

      {/* ══ HERO ══ */}
      <header className="hp-hero" id="top">
        <div className="hp-hero-inner">
          <div className="hp-hero-badge">🚀 All-in-One File Converter &amp; Editor</div>
          <h1>Convert &amp; Edit<br />Any File, Instantly</h1>
          <p>PDF · Word · PowerPoint · Images — high-quality conversion and editing, entirely in your browser. No uploads, no account required.</p>
          <div className="hp-hero-ctas">
            <button className="hp-cta-primary" onClick={() => scrollTo('tools')}>Explore Tools →</button>
            <button className="hp-cta-secondary" onClick={() => scrollTo('about')}>Learn More</button>
          </div>
          <div className="hp-hero-stats">
            <div className="hp-stat"><span>9+</span><label>Tools</label></div>
            <div className="hp-stat"><span>30+</span><label>Operations</label></div>
            <div className="hp-stat"><span>100 MB</span><label>Upload limit</label></div>
            <div className="hp-stat"><span>300</span><label>Max image DPI</label></div>
          </div>
        </div>
      </header>

      {/* ══ TOOLS ══ */}
      <div id="tools" />

      {/* Featured editors */}
      <section className="hp-section">
        <div className="hp-section-header">
          <h2>⭐ Featured Editors</h2>
          <p>Edit DOCX documents in your browser.</p>
        </div>
        <div className="hp-featured-grid">
          {SECTIONS.filter((s) => s.featured).map((s) => (
            <button key={s.id} className="hp-featured-card" style={accentStyle(s.color)} onClick={() => openSection(s.id)}>
              <div className="hp-fc-icon">{s.icon}</div>
              <div className="hp-fc-content">
                <h3>{s.label}</h3>
                <p>{s.desc}</p>
              </div>
              <span className="hp-fc-arrow">→</span>
            </button>
          ))}
        </div>
      </section>

      {/* Converters */}
      <section className="hp-section">
        <div className="hp-section-header">
          <h2>🔄 Converters</h2>
          <p>Find a converter or PDF tool</p>
        </div>
        <label className="hp-tool-search">
          <span>Search tools</span>
          <input
            type="search"
            value={toolSearch}
            onChange={(event) => setToolSearch(event.target.value)}
            placeholder="Search PDF, image, Word…"
          />
        </label>
        <div className="hp-tools-grid">
          {visibleConverters.map((s) => (
            <button key={s.id} className="hp-tool-card" style={accentStyle(s.color)} onClick={() => openSection(s.id)}>
              <div className="hp-tc-top">
                <span className="hp-tc-icon">{s.icon}</span>
                <span className="hp-tc-label">{s.label}</span>
              </div>
              <p className="hp-tc-desc">{s.desc}</p>
              <span className="hp-tc-open">Open →</span>
            </button>
          ))}
        </div>
        {visibleConverters.length === 0 && <p className="hp-no-tools">No tools match &quot;{toolSearch}&quot;. Try another search.</p>}
      </section>

      {/* Trust chips */}
      <div className="hp-trust-strip">
        {['🔒 100% browser-local processing', '🧹 No files uploaded', '📦 Batch ZIP workflows', '🖼️ Up to 300 DPI', '📱 Mobile friendly'].map((f) => (
          <div key={f} className="hp-trust-chip">{f}</div>
        ))}
      </div>

      {/* ══ ABOUT ══ */}
      <section className="hp-about" id="about">
        <div className="hp-about-inner">

          {/* ── App info ── */}
          <div className="hp-about-text">
            <div className="hp-section-eyebrow">About the App</div>
            <h2>Built for privacy.<br />Built for speed.</h2>
            <p>
              FileConvert PRO runs entirely in your browser. Every conversion, PDF operation, OCR, and
              document edit happens on your device — nothing is ever sent to a server.
            </p>
            <p>
              No account required, no data collected. Open the app, pick a tool, and get your file.
            </p>
            <div className="hp-about-points">
              {[
                { icon: '🔒', title: '100% private',          body: 'Files never leave your device. All processing happens in your browser.' },
                { icon: '⚡', title: 'No sign-up needed',     body: 'No account, no login, no waiting. Every tool is available instantly.' },
                { icon: '📝', title: 'Document editor',       body: 'Edit and export DOCX documents directly in your browser.' },
                { icon: '🆓', title: 'Free forever',          body: 'Core tools are and always will be free. No paywalls, no watermarks.' },
              ].map((p) => (
                <div key={p.title} className="hp-about-point">
                  <span className="hp-ap-icon">{p.icon}</span>
                  <div>
                    <strong>{p.title}</strong>
                    <p>{p.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* ── Developer card ── */}
          <div className="hp-about-dev">

            {/* Profile */}
            <div className="hp-dev-card">
              <div className="hp-dev-avatar">M</div>
              <div className="hp-dev-info">
                <h3>Manokamna</h3>
                <span className="hp-dev-role">Passionate Developer 🚀</span>
              </div>
            </div>

            <p className="hp-dev-bio">
              Dedicated to building impactful software solutions that solve real-world problems.
              I love clean code and elegant solutions. ⚡
            </p>

            {/* Quick facts */}
            <div className="hp-dev-facts">
              <div className="hp-dev-fact"><span>🔭</span><span>Working on innovative real-world projects</span></div>
              <div className="hp-dev-fact"><span>🌱</span><span>Continuously learning new technologies</span></div>
              <div className="hp-dev-fact"><span>👯</span><span>Open to collaboration on meaningful projects</span></div>
              <div className="hp-dev-fact"><span>💬</span><span>Ask me about web dev &amp; software engineering</span></div>
            </div>

            {/* Tech stack */}
            <div className="hp-dev-stack">
              <span className="hp-dev-stack-label">🛠️ Tech Stack</span>
              <div className="hp-dev-chips">
                {['React','JavaScript','HTML/CSS','Node.js','Git','Vite','Python'].map((t) => (
                  <span key={t} className="hp-dev-chip">{t}</span>
                ))}
              </div>
            </div>

            {/* Contact / social */}
            <div className="hp-dev-social">
              <a href="https://github.com/manokamna8093" target="_blank" rel="noreferrer" className="hp-dev-link github" aria-label="GitHub">
                <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.477 2 2 6.477 2 12c0 4.418 2.865 8.166 6.839 9.489.5.092.682-.217.682-.482 0-.237-.009-.868-.013-1.703-2.782.604-3.369-1.341-3.369-1.341-.454-1.154-1.11-1.462-1.11-1.462-.908-.62.069-.608.069-.608 1.003.07 1.531 1.03 1.531 1.03.892 1.529 2.341 1.087 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.11-4.555-4.943 0-1.091.39-1.984 1.029-2.683-.103-.253-.446-1.27.098-2.647 0 0 .84-.269 2.75 1.025A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.294 2.747-1.025 2.747-1.025.546 1.377.202 2.394.1 2.647.64.699 1.028 1.592 1.028 2.683 0 3.842-2.339 4.687-4.566 4.935.359.309.678.919.678 1.852 0 1.336-.012 2.415-.012 2.741 0 .267.18.578.688.48C19.138 20.161 22 16.416 22 12c0-5.523-4.477-10-10-10z"/></svg>
                GitHub
              </a>
              <a href="mailto:manokamna8093@gmail.com" className="hp-dev-link email" aria-label="Email">
                <svg viewBox="0 0 24 24" fill="currentColor"><path d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z"/></svg>
                manokamna8093@gmail.com
              </a>
            </div>

          </div>
        </div>
      </section>

      {/* ══ FAQ ══ */}
      <section className="hp-section hp-faq-section" id="faq">
        <div className="hp-section-header centered">
          <h2>❓ Frequently Asked Questions</h2>
          <p>Everything you need to know</p>
        </div>
        <div className="hp-faq-list">
          {FAQS.map((item, i) => (
            <div key={i} className={`hp-faq-item ${openFaq === i ? 'open' : ''}`}>
              <button className="hp-faq-q" onClick={() => setOpenFaq(openFaq === i ? null : i)}>
                <span>{item.q}</span>
                <span className="hp-faq-chevron">{openFaq === i ? '▲' : '▼'}</span>
              </button>
              {openFaq === i && <div className="hp-faq-a">{item.a}</div>}
            </div>
          ))}
        </div>
      </section>

      {/* ══ FOOTER ══ */}
      <footer className="hp-footer">

        {/* ── Desktop footer (3-col) ── */}
        <div className="hp-footer-inner">
          <div className="hp-footer-brand">
            <div className="hp-footer-logo">
              <span className="hp-brand-icon">⇄</span>
              <span>FileConvert <span className="hp-pro-badge">PRO</span></span>
            </div>
            <p>File conversion and editing tools — 100% in your browser, no server required.</p>
            <div className="hp-footer-badges">
              <span>🔒 100% Local</span>
              <span>🌐 Open Source</span>
              <span>⚡ Instant</span>
            </div>
            {/* Desktop social icons */}
            <div className="hp-footer-social">
              <a href="https://github.com/manokamna8093" target="_blank" rel="noreferrer" className="hp-fsoc-link" title="GitHub">
                <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.477 2 2 6.477 2 12c0 4.418 2.865 8.166 6.839 9.489.5.092.682-.217.682-.482 0-.237-.009-.868-.013-1.703-2.782.604-3.369-1.341-3.369-1.341-.454-1.154-1.11-1.462-1.11-1.462-.908-.62.069-.608.069-.608 1.003.07 1.531 1.03 1.531 1.03.892 1.529 2.341 1.087 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.11-4.555-4.943 0-1.091.39-1.984 1.029-2.683-.103-.253-.446-1.27.098-2.647 0 0 .84-.269 2.75 1.025A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.294 2.747-1.025 2.747-1.025.546 1.377.202 2.394.1 2.647.64.699 1.028 1.592 1.028 2.683 0 3.842-2.339 4.687-4.566 4.935.359.309.678.919.678 1.852 0 1.336-.012 2.415-.012 2.741 0 .267.18.578.688.48C19.138 20.161 22 16.416 22 12c0-5.523-4.477-10-10-10z"/></svg>
              </a>
              <a href="mailto:manokamna8093@gmail.com" className="hp-fsoc-link" title="Email">
                <svg viewBox="0 0 24 24" fill="currentColor"><path d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z"/></svg>
              </a>
            </div>
          </div>

          <div className="hp-footer-col">
            <h4>Converters</h4>
            <ul>
              {SECTIONS.filter((s) => !s.featured).map((s) => (
                <li key={s.id}><button onClick={() => openSection(s.id)}>{s.label}</button></li>
              ))}
            </ul>
          </div>

          <div className="hp-footer-col">
            <h4>Editors</h4>
            <ul>
              {SECTIONS.filter((s) => s.featured).map((s) => (
                <li key={s.id}><button onClick={() => openSection(s.id)}>{s.label}</button></li>
              ))}
            </ul>
            <h4 style={{ marginTop: 20 }}>Guides</h4>
            <ul>
              <li><Link to="/features/pdf-tools">PDF tools guide</Link></li>
              <li><Link to="/features/document-converter">Document converter</Link></li>
              <li><Link to="/features/image-converter">Image converter</Link></li>
              <li><Link to="/features/ocr">OCR &amp; searchable PDFs</Link></li>
              <li><Link to="/features/pdf-forms">PDF form filler</Link></li>
            </ul>
            <h4 style={{ marginTop: 20 }}>Navigate</h4>
            <ul>
              <li><button onClick={() => scrollTo('top')}>Home</button></li>
              <li><Link to="/about">About</Link></li>
              <li><Link to="/faq">FAQ</Link></li>
            </ul>
          </div>
        </div>

        {/* ── Mobile footer icon bar ── */}
        <div className="hp-footer-mobile">
          <button className="hp-fmob-item" onClick={() => scrollTo('top')}>
            <span className="hp-fmob-icon">🏠</span>
            <span>Home</span>
          </button>
          <button className="hp-fmob-item" onClick={() => scrollTo('tools')}>
            <span className="hp-fmob-icon">🔄</span>
            <span>Tools</span>
          </button>
          <button className="hp-fmob-item" onClick={() => scrollTo('about')}>
            <span className="hp-fmob-icon">👤</span>
            <span>About</span>
          </button>
          <button className="hp-fmob-item" onClick={() => scrollTo('faq')}>
            <span className="hp-fmob-icon">❓</span>
            <span>FAQ</span>
          </button>
          <a href="https://github.com/manokamna8093" target="_blank" rel="noreferrer" className="hp-fmob-item">
            <span className="hp-fmob-icon">
              <svg viewBox="0 0 24 24" fill="currentColor" width="22" height="22"><path d="M12 2C6.477 2 2 6.477 2 12c0 4.418 2.865 8.166 6.839 9.489.5.092.682-.217.682-.482 0-.237-.009-.868-.013-1.703-2.782.604-3.369-1.341-3.369-1.341-.454-1.154-1.11-1.462-1.11-1.462-.908-.62.069-.608.069-.608 1.003.07 1.531 1.03 1.531 1.03.892 1.529 2.341 1.087 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.11-4.555-4.943 0-1.091.39-1.984 1.029-2.683-.103-.253-.446-1.27.098-2.647 0 0 .84-.269 2.75 1.025A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.294 2.747-1.025 2.747-1.025.546 1.377.202 2.394.1 2.647.64.699 1.028 1.592 1.028 2.683 0 3.842-2.339 4.687-4.566 4.935.359.309.678.919.678 1.852 0 1.336-.012 2.415-.012 2.741 0 .267.18.578.688.48C19.138 20.161 22 16.416 22 12c0-5.523-4.477-10-10-10z"/></svg>
            </span>
            <span>GitHub</span>
          </a>
          <a href="mailto:manokamna8093@gmail.com" className="hp-fmob-item">
            <span className="hp-fmob-icon">✉️</span>
            <span>Email</span>
          </a>
        </div>

        {/* Bottom bar */}
        <div className="hp-footer-bottom">
          <span>© {new Date().getFullYear()} FileConvert PRO · Built by <strong>Manokamna</strong></span>
          <span className="hp-footer-bottom-right">Made with ❤️ · React &amp; pdf-lib</span>
        </div>
      </footer>

    </div>
  )
}
