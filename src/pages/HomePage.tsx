import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import type { ComponentType, CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react'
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

type ToolCategory = 'all' | 'pdf' | 'docs' | 'images' | 'data'

type ToolSection = {
  id: string
  icon: string
  label: string
  desc: string
  color: string
  categories: Exclude<ToolCategory, 'all'>[]
  keywords: string
  component: ComponentType
  featured?: boolean
}

function accentStyle(color: string): CSSProperties & { '--accent': string } {
  return { '--accent': color }
}

function handleSpotlightMove(event: ReactPointerEvent<HTMLElement>) {
  const rect = event.currentTarget.getBoundingClientRect()
  const x = ((event.clientX - rect.left) / rect.width) * 100
  const y = ((event.clientY - rect.top) / rect.height) * 100
  event.currentTarget.style.setProperty('--mx', `${x.toFixed(1)}%`)
  event.currentTarget.style.setProperty('--my', `${y.toFixed(1)}%`)
}

const SECTIONS: ToolSection[] = [
  { id: 'image-to-pdf', icon: '🖼️', label: 'Image → PDF', desc: 'JPG, PNG, WEBP, BMP, GIF → PDF', color: '#6c63ff', categories: ['pdf', 'images'], keywords: 'jpg png webp bmp gif photo picture combine', component: ImageToPdf },
  { id: 'pdf-to-image', icon: '📄', label: 'PDF → Image', desc: 'PDF pages → JPG / PNG / WEBP', color: '#f857a6', categories: ['pdf', 'images'], keywords: 'render export pages dpi zip png jpg webp', component: PdfToImage },
  { id: 'docx-to-pdf', icon: '📝', label: 'DOCX → PDF', desc: 'Word document to PDF', color: '#43b89c', categories: ['pdf', 'docs'], keywords: 'word ooxml document print export', component: DocxToPdf },
  { id: 'pdf-to-docx', icon: '📋', label: 'PDF → DOCX', desc: 'PDF to editable Word document', color: '#ff9800', categories: ['pdf', 'docs'], keywords: 'word editable extract', component: PdfToDocx },
  { id: 'docx-to-image', icon: '🗒️', label: 'DOCX → Image', desc: 'Word pages → JPG / PNG images', color: '#e91e63', categories: ['docs', 'images'], keywords: 'word jpg png', component: DocxToImage },
  { id: 'ppt-to-pdf', icon: '📊', label: 'PPT → PDF', desc: 'PowerPoint slides to PDF', color: '#ff5722', categories: ['pdf', 'docs'], keywords: 'powerpoint pptx slides presentation', component: PptToPdf },
  { id: 'pdf-tools', icon: '🧰', label: 'PDF Tools', desc: 'Merge, split, reorder, rotate, extract images and text', color: '#673ab7', categories: ['pdf'], keywords: 'merge split reorder rotate watermark page numbers extract text images', component: PdfTools },
  { id: 'pdf-form-filler', icon: '✍️', label: 'PDF Form Filler', desc: 'Fill existing interactive PDF forms privately in your browser', color: '#3f51b5', categories: ['pdf', 'docs'], keywords: 'form fill checkbox dropdown text field acroform', component: PdfFormFiller },
  { id: 'more-conversions', icon: '🧩', label: 'More Conversions', desc: 'OCR, HTML, Markdown, spreadsheet, HEIC, and presentation tools', color: '#009688', categories: ['images', 'data', 'docs'], keywords: 'ocr hindi english searchable csv xlsx json heic heif avif tiff pptx markdown html', component: MoreConversions },
  { id: 'docx-editor', icon: '📄', label: 'DOCX Editor', desc: 'Full rich-text Word document editor', color: '#4caf50', categories: ['docs'], keywords: 'edit write document word rich text print', component: DocxEditor, featured: true },
]

const CATEGORIES: { id: ToolCategory; label: string; icon: string }[] = [
  { id: 'all', label: 'All Tools', icon: '✨' },
  { id: 'pdf', label: 'PDF', icon: '📕' },
  { id: 'docs', label: 'Documents', icon: '📝' },
  { id: 'images', label: 'Images', icon: '🖼️' },
  { id: 'data', label: 'OCR & Data', icon: '🔍' },
]

const QUICK_FORMATS: { label: string; toolId: string; hint: string }[] = [
  { label: 'PDF', toolId: 'pdf-tools', hint: 'Open PDF Tools' },
  { label: 'DOCX', toolId: 'docx-to-pdf', hint: 'Open DOCX → PDF' },
  { label: 'JPG / PNG', toolId: 'image-to-pdf', hint: 'Open Image → PDF' },
  { label: 'HEIC', toolId: 'more-conversions', hint: 'Open HEIC Converter' },
  { label: 'CSV / XLSX', toolId: 'more-conversions', hint: 'Open Spreadsheet Converter' },
  { label: 'OCR', toolId: 'more-conversions', hint: 'Open OCR Tools' },
]

const GUIDE_ITEMS = [
  { label: 'PDF tools guide', path: '/features/pdf-tools', icon: '🧰', desc: 'Merge, split, rotate, watermark & extract' },
  { label: 'Document converter', path: '/features/document-converter', icon: '📄', desc: 'Word, spreadsheet, HTML & text workflows' },
  { label: 'Image converter', path: '/features/image-converter', icon: '🖼️', desc: 'Image-to-PDF, PDF-to-image & HEIC' },
  { label: 'OCR & searchable PDFs', path: '/features/ocr', icon: '🔍', desc: 'English & Hindi local text recognition' },
  { label: 'PDF form filler', path: '/features/pdf-forms', icon: '✍️', desc: 'Fill interactive PDF forms privately' },
  { label: 'About FileConvert PRO', path: '/about', icon: 'ℹ️', desc: 'Privacy model & capabilities' },
  { label: 'FAQ', path: '/faq', icon: '❓', desc: 'Limits, formats & offline help' },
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
  { q: 'Where are files processed?', a: 'Everything runs in your browser. No files are uploaded to any server. All conversion, editing, and OCR happens locally on your device.' },
  { q: 'Do I need to create an account?', a: 'No. There is no account, login, or sign-up. All tools work immediately without any registration.' },
  { q: 'What file formats are supported?', a: 'Tools support PDF, DOCX, PPT/PPTX, HTML, Markdown, text, RTF, ODT, CSV, XLSX, JSON, HEIC/HEIF/AVIF, and common image formats. Uploads are limited to 100 MB and PDF work is limited to 200 pages.' },
  { q: 'Does it work on mobile?', a: 'Yes — the entire app is fully responsive and works on phones and tablets.' },
  { q: 'Does PDF-to-Word preserve every layout?', a: 'It reconstructs editable content, but complex layouts may need cleanup. Use the OCR conversion tools for scanned PDFs.' },
]

export default function HomePage() {
  const navigate = useNavigate()
  const { toolId } = useParams()
  const activeSection = toolId || null
  const [menuOpen, setMenuOpen] = useState(false)
  const [openFaq, setOpenFaq] = useState<number | null>(0)
  const [toolSearch, setToolSearch] = useState('')
  const [activeCategory, setActiveCategory] = useState<ToolCategory>('all')
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [paletteQuery, setPaletteQuery] = useState('')
  const [paletteIndex, setPaletteIndex] = useState(0)
  const [scrolled, setScrolled] = useState(false)
  const [scrollProgress, setScrollProgress] = useState(0)
  const [theme, setTheme] = useState(() => localStorage.getItem('fileconvert-theme') || 'dark')
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const paletteInputRef = useRef<HTMLInputElement | null>(null)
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

  useEffect(() => {
    function handleScroll() {
      const y = window.scrollY
      setScrolled(y > 16)
      const max = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1)
      setScrollProgress(Math.min(100, Math.max(0, (y / max) * 100)))
    }
    handleScroll()
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [activeSection])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((open) => !open)
        setPaletteQuery('')
        setPaletteIndex(0)
      } else if (event.key === 'Escape' && paletteOpen) {
        setPaletteOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [paletteOpen])

  useEffect(() => {
    if (paletteOpen) {
      window.setTimeout(() => paletteInputRef.current?.focus(), 0)
    }
  }, [paletteOpen])

  useEffect(() => {
    if (activeSection) return
    const nodes = document.querySelectorAll('.hp-reveal')
    if (!nodes.length || typeof IntersectionObserver === 'undefined') {
      nodes.forEach((node) => node.classList.add('is-visible'))
      return
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible')
          observer.unobserve(entry.target)
        }
      })
    }, { threshold: 0.1, rootMargin: '0px 0px -30px 0px' })
    nodes.forEach((node) => observer.observe(node))
    return () => observer.disconnect()
  }, [activeSection])

  function scrollTo(id: string) {
    setMenuOpen(false)
    if (activeSection) {
      navigate('/')
      window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 60)
      return
    }
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
  }

  function openSection(id: string) {
    setMenuOpen(false)
    setPaletteOpen(false)
    navigate(`/tools/${id}`)
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  async function installApp() {
    if (!installPrompt) return
    await installPrompt.prompt()
    await installPrompt.userChoice
    setInstallPrompt(null)
  }

  const visibleSections = useMemo(() => (
    SECTIONS.filter((section) => apiAvailable || !API_ONLY_TOOL_IDS.has(section.id))
  ), [apiAvailable])

  const active = visibleSections.find((s) => s.id === activeSection)
  const ActiveComponent = active?.component

  const converterSections = useMemo(() => (
    visibleSections.filter((section) => !section.featured)
  ), [visibleSections])

  const visibleConverters = useMemo(() => {
    const q = toolSearch.trim().toLowerCase()
    return converterSections.filter((section) => {
      const matchesCat = activeCategory === 'all' || section.categories.includes(activeCategory)
      const matchesQuery = !q || `${section.label} ${section.desc} ${section.keywords}`.toLowerCase().includes(q)
      return matchesCat && matchesQuery
    })
  }, [converterSections, activeCategory, toolSearch])

  const paletteResults = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase()
    const toolItems = visibleSections.map((section) => ({
      id: `tool-${section.id}`,
      group: 'Tools',
      icon: section.icon,
      label: section.label,
      desc: section.desc,
      search: `${section.label} ${section.desc} ${section.keywords}`.toLowerCase(),
      action: () => openSection(section.id),
    }))
    const guideItems = GUIDE_ITEMS.map((guide) => ({
      id: `guide-${guide.path}`,
      group: 'Guides',
      icon: guide.icon,
      label: guide.label,
      desc: guide.desc,
      search: `${guide.label} ${guide.desc}`.toLowerCase(),
      action: () => {
        setPaletteOpen(false)
        navigate(guide.path)
      },
    }))
    const all = [...toolItems, ...guideItems]
    return q ? all.filter((item) => item.search.includes(q)) : all
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paletteQuery, visibleSections])

  function openPalette() {
    setMenuOpen(false)
    setPaletteQuery('')
    setPaletteIndex(0)
    setPaletteOpen(true)
  }

  function handlePaletteKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setPaletteIndex((current) => paletteResults.length ? (current + 1) % paletteResults.length : 0)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setPaletteIndex((current) => paletteResults.length ? (current - 1 + paletteResults.length) % paletteResults.length : 0)
    } else if (event.key === 'Enter' && paletteResults[paletteIndex]) {
      event.preventDefault()
      paletteResults[paletteIndex].action()
    }
  }

  const commandPalette = paletteOpen && (
    <div className="hp-palette-backdrop" role="dialog" aria-modal="true" aria-label="Quick launch" onClick={() => setPaletteOpen(false)}>
      <div className="hp-palette" onClick={(event) => event.stopPropagation()}>
        <div className="hp-palette-input-row">
          <span className="hp-palette-icon" aria-hidden="true">⌘</span>
          <input
            ref={paletteInputRef}
            type="search"
            value={paletteQuery}
            onChange={(event) => {
              setPaletteQuery(event.target.value)
              setPaletteIndex(0)
            }}
            onKeyDown={handlePaletteKeyDown}
            placeholder="Jump to a tool, format, or guide…"
            aria-label="Search tools and guides"
          />
          <button type="button" className="hp-palette-esc" onClick={() => setPaletteOpen(false)}>Esc</button>
        </div>
        <div className="hp-palette-list">
          {paletteResults.length === 0 ? (
            <p className="hp-palette-empty">No matches for &quot;{paletteQuery}&quot;.</p>
          ) : (
            paletteResults.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className={`hp-palette-item ${idx === paletteIndex ? 'active' : ''}`}
                onMouseEnter={() => setPaletteIndex(idx)}
                onClick={item.action}
              >
                <span className="hp-pi-icon">{item.icon}</span>
                <span className="hp-pi-body">
                  <strong>{item.label}</strong>
                  <small>{item.desc}</small>
                </span>
                <span className="hp-pi-group">{item.group}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )

  const themeButton = (
    <button
      type="button"
      className="hp-nav-btn hp-theme-toggle"
      aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
      aria-pressed={theme === 'dark'}
      onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')}
    >
      {theme === 'dark' ? '☀️ Light' : '🌙 Dark'}
    </button>
  )

  /* ── Tool view ── */
  if (activeSection && ActiveComponent) {
    return (
      <div className="hp-root" data-theme={theme}>
        <nav className={`hp-nav ${scrolled ? 'is-scrolled' : ''}`}>
          <button className="hp-nav-brand" onClick={() => navigate('/')}>
            <span className="hp-brand-icon">⇄</span>
            <span>FileConvert <span className="hp-pro-badge">PRO</span></span>
          </button>
          <div className="hp-nav-right">
            <button type="button" className="hp-cmd-trigger" onClick={openPalette} aria-label="Quick search tools">
              <span aria-hidden="true">🔍</span>
              <span className="hp-cmd-text">Quick jump</span>
              <kbd>Ctrl K</kbd>
            </button>
            {themeButton}
            <button className="hp-back-btn-nav" onClick={() => navigate('/')}>← Back<span className="hp-back-long"> to Home</span></button>
          </div>
        </nav>
        <div className="hp-tool-view hp-fade-up">
          <Suspense fallback={<p role="status" className="hp-tool-loading">Loading tool…</p>}>
            <ActiveComponent />
          </Suspense>
        </div>
        {commandPalette}
      </div>
    )
  }

  return (
    <div className="hp-root" data-theme={theme}>
      <div className="hp-scroll-progress" style={{ transform: `scaleX(${scrollProgress / 100})` }} aria-hidden="true" />

      {/* ══ NAVBAR ══ */}
      <nav className={`hp-nav ${scrolled ? 'is-scrolled' : ''}`}>
        <button className="hp-nav-brand" onClick={() => scrollTo('top')}>
          <span className="hp-brand-icon">⇄</span>
          <span>FileConvert <span className="hp-pro-badge">PRO</span></span>
        </button>

        {/* Desktop nav links */}
        <div className="hp-nav-links">
          <button onClick={() => scrollTo('tools')}>Tools</button>
          <button onClick={() => scrollTo('how')}>How it works</button>
          <button onClick={() => scrollTo('about')}>About</button>
          <button onClick={() => scrollTo('faq')}>FAQ</button>
        </div>

        <div className="hp-nav-right">
          <button type="button" className="hp-cmd-trigger" onClick={openPalette} aria-label="Quick search tools">
            <span aria-hidden="true">🔍</span>
            <span className="hp-cmd-text">Search</span>
            <kbd>Ctrl K</kbd>
          </button>
          {themeButton}
          {installPrompt && <button className="hp-nav-btn hp-install-btn" onClick={installApp}>Install</button>}
          <button
            className={`hp-hamburger ${menuOpen ? 'open' : ''}`}
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Menu"
            aria-expanded={menuOpen}
          >
            <span /><span /><span />
          </button>
        </div>
      </nav>

      {/* Mobile menu drawer */}
      <div className={`hp-mobile-menu ${menuOpen ? 'open' : ''}`} aria-hidden={!menuOpen}>
        <button tabIndex={menuOpen ? 0 : -1} onClick={openPalette}>🔍 Quick jump…</button>
        <button tabIndex={menuOpen ? 0 : -1} onClick={() => scrollTo('tools')}>🔄 Tools</button>
        <button tabIndex={menuOpen ? 0 : -1} onClick={() => scrollTo('how')}>⚡ How it works</button>
        <button tabIndex={menuOpen ? 0 : -1} onClick={() => scrollTo('about')}>ℹ️ About</button>
        <button tabIndex={menuOpen ? 0 : -1} onClick={() => scrollTo('faq')}>❓ FAQ</button>
      </div>

      {/* ══ HERO ══ */}
      <header className="hp-hero" id="top">
        <div className="hp-hero-aurora" aria-hidden="true">
          <span className="hp-orb hp-orb-1" />
          <span className="hp-orb hp-orb-2" />
          <span className="hp-orb hp-orb-3" />
        </div>
        <div className="hp-hero-grid-bg" aria-hidden="true" />
        <div className="hp-hero-inner">
          <div className="hp-hero-badge">
            <span className="hp-pulse-dot" aria-hidden="true" />
            100% Browser-Local · Private &amp; Offline-Ready
          </div>
          <h1>
            Convert &amp; Edit<br />
            <span className="hp-gradient-text">Any File, Instantly</span>
          </h1>
          <p>PDF · Word · PowerPoint · Images · OCR — fast, high-quality conversion and editing right on your device. No uploads, no account required.</p>
          <div className="hp-hero-ctas">
            <button className="hp-cta-primary" onClick={() => scrollTo('tools')}>Explore Tools →</button>
            <button className="hp-cta-secondary" onClick={openPalette}>⌘ Quick Jump</button>
          </div>
          <div className="hp-format-pills" aria-label="Popular formats">
            {QUICK_FORMATS.map((item) => (
              <button
                key={item.label}
                type="button"
                className="hp-format-pill"
                title={item.hint}
                onClick={() => openSection(item.toolId)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="hp-hero-stats">
            <div className="hp-stat"><span>{visibleSections.length}+</span><label>Tools</label></div>
            <div className="hp-stat"><span>30+</span><label>Operations</label></div>
            <div className="hp-stat"><span>100 MB</span><label>File limit</label></div>
            <div className="hp-stat"><span>300</span><label>Max DPI</label></div>
          </div>
        </div>
      </header>

      {/* ══ TOOLS ══ */}
      <div id="tools" />

      {/* Featured editors */}
      <section className="hp-section hp-reveal">
        <div className="hp-section-header">
          <h2>⭐ Featured Editors</h2>
          <p>Create, edit, and export rich documents directly in your browser.</p>
        </div>
        <div className="hp-featured-grid">
          {SECTIONS.filter((s) => s.featured).map((s) => (
            <button
              key={s.id}
              className="hp-featured-card hp-spotlight"
              style={accentStyle(s.color)}
              onPointerMove={handleSpotlightMove}
              onClick={() => openSection(s.id)}
            >
              <div className="hp-fc-icon">{s.icon}</div>
              <div className="hp-fc-content">
                <h3>{s.label}</h3>
                <p>{s.desc}</p>
              </div>
              <span className="hp-fc-arrow" aria-hidden="true">→</span>
            </button>
          ))}
        </div>
      </section>

      {/* Converters */}
      <section className="hp-section hp-reveal">
        <div className="hp-section-header hp-section-header-flex">
          <div>
            <h2>🔄 Converters</h2>
            <p>Find a converter, OCR utility, or PDF tool</p>
          </div>
          <span className="hp-count-pill">{visibleConverters.length} shown</span>
        </div>

        <div className="hp-tools-controls">
          <label className="hp-tool-search">
            <span>Search tools</span>
            <div className="hp-search-box">
              <span className="hp-search-ico" aria-hidden="true">🔍</span>
              <input
                type="search"
                value={toolSearch}
                onChange={(event) => setToolSearch(event.target.value)}
                placeholder="Search PDF, image, Word, OCR, CSV…"
              />
              {toolSearch && (
                <button
                  type="button"
                  className="hp-search-clear"
                  aria-label="Clear search"
                  onClick={() => setToolSearch('')}
                >
                  ✕
                </button>
              )}
            </div>
          </label>

          <div className="hp-category-pills" role="tablist" aria-label="Filter tools by category">
            {CATEGORIES.map((category) => {
              const count = category.id === 'all'
                ? converterSections.length
                : converterSections.filter((section) => section.categories.includes(category.id as Exclude<ToolCategory, 'all'>)).length
              return (
                <button
                  key={category.id}
                  type="button"
                  role="tab"
                  aria-selected={activeCategory === category.id}
                  className={`hp-cat-pill ${activeCategory === category.id ? 'active' : ''}`}
                  onClick={() => setActiveCategory(category.id)}
                >
                  <span aria-hidden="true">{category.icon}</span>
                  <span>{category.label}</span>
                  <small>{count}</small>
                </button>
              )
            })}
          </div>
        </div>

        <div className="hp-tools-grid">
          {visibleConverters.map((s) => (
            <button
              key={s.id}
              className="hp-tool-card hp-spotlight"
              style={accentStyle(s.color)}
              onPointerMove={handleSpotlightMove}
              onClick={() => openSection(s.id)}
            >
              <div className="hp-tc-top">
                <span className="hp-tc-icon">{s.icon}</span>
                <span className="hp-tc-label">{s.label}</span>
              </div>
              <p className="hp-tc-desc">{s.desc}</p>
              <span className="hp-tc-open">Open →</span>
            </button>
          ))}
        </div>
        {visibleConverters.length === 0 && (
          <div className="hp-no-tools-card">
            <p className="hp-no-tools">No tools match &quot;{toolSearch}&quot;.</p>
            <button
              type="button"
              className="hp-cta-secondary hp-reset-btn"
              onClick={() => { setToolSearch(''); setActiveCategory('all') }}
            >
              Reset filters
            </button>
          </div>
        )}
      </section>

      {/* ══ HOW IT WORKS ══ */}
      <section className="hp-section hp-reveal" id="how">
        <div className="hp-section-header centered">
          <div className="hp-section-eyebrow">Simple Workflow</div>
          <h2>Three steps. Zero uploads.</h2>
          <p>Your files stay on your device from start to finish.</p>
        </div>
        <div className="hp-steps-grid">
          {[
            { num: '01', icon: '📂', title: 'Drop your file', body: 'Choose PDF, Word, image, HEIC, or spreadsheet files up to 100 MB.' },
            { num: '02', icon: '⚡', title: 'Process in browser', body: 'Fast local Web Workers convert, edit, or run OCR right on your device.' },
            { num: '03', icon: '⬇️', title: 'Download instantly', body: 'Save single files or ZIP batches with zero watermarks or sign-ups.' },
          ].map((step) => (
            <div key={step.num} className="hp-step-card hp-spotlight" onPointerMove={handleSpotlightMove}>
              <span className="hp-step-num">{step.num}</span>
              <span className="hp-step-icon">{step.icon}</span>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Trust strip */}
      <div className="hp-trust-strip">
        {['🔒 100% browser-local processing', '🧹 No files uploaded', '📦 Batch ZIP workflows', '🖼️ Up to 300 DPI', '📱 Mobile & PWA ready'].map((f) => (
          <div key={f} className="hp-trust-chip">{f}</div>
        ))}
      </div>

      {/* ══ ABOUT ══ */}
      <section className="hp-about hp-reveal" id="about">
        <div className="hp-about-inner">
          <div className="hp-about-text">
            <div className="hp-section-eyebrow">About the App</div>
            <h2>Built for privacy.<br />Built for speed.</h2>
            <p>
              FileConvert PRO runs entirely in your browser. Every conversion, PDF operation, OCR, and
              document edit happens on your device — nothing is ever sent to a server.
            </p>
            <p>
              No account required, and your files stay private. Open the app, pick a tool, and get your file. Anonymous site analytics help improve the app.
            </p>
            <div className="hp-about-points">
              {[
                { icon: '🔒', title: '100% private', body: 'Files never leave your device. All processing happens in your browser.' },
                { icon: '⚡', title: 'No sign-up needed', body: 'No account, no login, no waiting. Every tool is available instantly.' },
                { icon: '📝', title: 'Document editor', body: 'Edit and export DOCX documents directly in your browser.' },
                { icon: '🆓', title: 'Free forever', body: 'Core tools are and always will be free. No paywalls, no watermarks.' },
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

          <div className="hp-about-dev">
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

            <div className="hp-dev-facts">
              <div className="hp-dev-fact"><span>🔭</span><span>Working on innovative real-world projects</span></div>
              <div className="hp-dev-fact"><span>🌱</span><span>Continuously learning new technologies</span></div>
              <div className="hp-dev-fact"><span>👯</span><span>Open to collaboration on meaningful projects</span></div>
              <div className="hp-dev-fact"><span>💬</span><span>Ask me about web dev &amp; software engineering</span></div>
            </div>

            <div className="hp-dev-stack">
              <span className="hp-dev-stack-label">🛠️ Tech Stack</span>
              <div className="hp-dev-chips">
                {['React', 'JavaScript', 'HTML/CSS', 'Node.js', 'Git', 'Vite', 'Python'].map((t) => (
                  <span key={t} className="hp-dev-chip">{t}</span>
                ))}
              </div>
            </div>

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
      <section className="hp-section hp-faq-section hp-reveal" id="faq">
        <div className="hp-section-header centered">
          <h2>❓ Frequently Asked Questions</h2>
          <p>Everything you need to know</p>
        </div>
        <div className="hp-faq-list">
          {FAQS.map((item, i) => {
            const isOpen = openFaq === i
            return (
              <div key={i} className={`hp-faq-item ${isOpen ? 'open' : ''}`}>
                <button
                  className="hp-faq-q"
                  aria-expanded={isOpen}
                  onClick={() => setOpenFaq(isOpen ? null : i)}
                >
                  <span>{item.q}</span>
                  <span className="hp-faq-chevron" aria-hidden="true">▾</span>
                </button>
                <div className="hp-faq-panel">
                  <div className="hp-faq-a">{item.a}</div>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* ══ FOOTER ══ */}
      <footer className="hp-footer">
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

        <div className="hp-launch-badge-row">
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
        </div>

        <div className="hp-footer-bottom">
          <span>© {new Date().getFullYear()} FileConvert PRO · Built by <strong>Manokamna</strong></span>
          <span className="hp-footer-bottom-right">Made with ❤️ · React &amp; pdf-lib</span>
        </div>
      </footer>

      {commandPalette}
    </div>
  )
}
