import { useState } from 'react'
import { signOut } from 'firebase/auth'
import { auth } from './firebase'
import ImageToPdf from './converters/ImageToPdf'
import PdfToImage from './converters/PdfToImage'
import DocxToPdf from './converters/DocxToPdf'
import PdfToDocx from './converters/PdfToDocx'
import DocxToImage from './converters/DocxToImage'
import PptToPdf from './converters/PptToPdf'
import PdfEditor from './editors/PdfEditor'
import DocxEditor from './editors/DocxEditor'
import './HomePage.css'

const SECTIONS = [
  {
    id: 'image-to-pdf',
    icon: '🖼️',
    label: 'Image → PDF',
    desc: 'JPG, PNG, WEBP, BMP, GIF → PDF',
    color: '#6c63ff',
    component: ImageToPdf,
  },
  {
    id: 'pdf-to-image',
    icon: '📄',
    label: 'PDF → Image',
    desc: 'PDF pages → JPG / PNG / WEBP',
    color: '#f857a6',
    component: PdfToImage,
  },
  {
    id: 'docx-to-pdf',
    icon: '📝',
    label: 'DOCX → PDF',
    desc: 'Word document to PDF',
    color: '#43b89c',
    component: DocxToPdf,
  },
  {
    id: 'pdf-to-docx',
    icon: '📋',
    label: 'PDF → DOCX',
    desc: 'PDF to editable Word document',
    color: '#ff9800',
    component: PdfToDocx,
  },
  {
    id: 'docx-to-image',
    icon: '🗒️',
    label: 'DOCX → Image',
    desc: 'Word pages → JPG / PNG images',
    color: '#e91e63',
    component: DocxToImage,
  },
  {
    id: 'ppt-to-pdf',
    icon: '📊',
    label: 'PPT → PDF',
    desc: 'PowerPoint slides to PDF',
    color: '#ff5722',
    component: PptToPdf,
  },
  {
    id: 'pdf-editor',
    icon: '✏️',
    label: 'PDF Editor',
    desc: 'Edit text, fonts, add images, annotate',
    color: '#2196f3',
    component: PdfEditor,
    featured: true,
  },
  {
    id: 'docx-editor',
    icon: '📄',
    label: 'DOCX Editor',
    desc: 'Full rich-text Word document editor',
    color: '#4caf50',
    component: DocxEditor,
    featured: true,
  },
]

export default function HomePage({ user, onLoginClick, onLogout }) {
  const [activeSection, setActiveSection] = useState(null)

  async function handleLogout() {
    await signOut(auth)
    onLogout()
  }

  const active = SECTIONS.find((s) => s.id === activeSection)
  const ActiveComponent = active?.component

  return (
    <div className="hp-root">
      {/* ─── Navbar ─── */}
      <nav className="hp-nav">
        <button className="hp-nav-brand" onClick={() => setActiveSection(null)}>
          <span className="hp-brand-icon">⇄</span>
          <span>FileConvert <span className="hp-pro-badge">PRO</span></span>
        </button>

        <div className="hp-nav-right">
          {user ? (
            <div className="hp-nav-user">
              {user.photoURL
                ? <img src={user.photoURL} alt="profile" className="hp-avatar" referrerPolicy="no-referrer" />
                : <div className="hp-avatar-fallback">{(user.displayName || user.email)[0].toUpperCase()}</div>
              }
              <span className="hp-nav-name">{user.displayName || user.email}</span>
              <button className="hp-nav-btn" onClick={handleLogout}>Sign Out</button>
            </div>
          ) : (
            <button className="hp-nav-btn" onClick={onLoginClick}>Sign In</button>
          )}
        </div>
      </nav>

      {/* ─── If a section is open ─── */}
      {activeSection && ActiveComponent ? (
        <div className="hp-tool-view">
          <button className="hp-back-btn" onClick={() => setActiveSection(null)}>
            ← Back to Home
          </button>
          <ActiveComponent />
        </div>
      ) : (
        <>
          {/* ─── Hero ─── */}
          <header className="hp-hero">
            <div className="hp-hero-inner">
              <div className="hp-hero-badge">🚀 All-in-One File Converter & Editor</div>
              <h1>Convert & Edit Any File</h1>
              <p>PDF, Word, PowerPoint, Images — all conversions &amp; editing in one place.<br />100% in-browser. No upload. No sign-up needed.</p>
              <div className="hp-hero-stats">
                <div className="hp-stat"><span>8+</span> Tools</div>
                <div className="hp-stat"><span>10+</span> Formats</div>
                <div className="hp-stat"><span>100%</span> Private</div>
              </div>
            </div>
          </header>

          {/* ─── Featured (Editors) ─── */}
          <section className="hp-section">
            <div className="hp-section-header">
              <h2>⭐ Featured Tools</h2>
              <p>Professional editors right in your browser</p>
            </div>
            <div className="hp-featured-grid">
              {SECTIONS.filter((s) => s.featured).map((s) => (
                <button key={s.id} className="hp-featured-card" style={{ '--accent': s.color }} onClick={() => setActiveSection(s.id)}>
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

          {/* ─── Converters Grid ─── */}
          <section className="hp-section">
            <div className="hp-section-header">
              <h2>🔄 Converters</h2>
              <p>Fast, lossless file format conversions</p>
            </div>
            <div className="hp-tools-grid">
              {SECTIONS.filter((s) => !s.featured).map((s) => (
                <button key={s.id} className="hp-tool-card" style={{ '--accent': s.color }} onClick={() => setActiveSection(s.id)}>
                  <div className="hp-tc-top">
                    <span className="hp-tc-icon">{s.icon}</span>
                    <span className="hp-tc-label">{s.label}</span>
                  </div>
                  <p className="hp-tc-desc">{s.desc}</p>
                  <span className="hp-tc-open">Open →</span>
                </button>
              ))}
            </div>
          </section>

          {/* ─── Features strip ─── */}
          <section className="hp-features-strip">
            {['🔒 No server upload', '⚡ Instant conversion', '🌐 Works offline', '📦 Batch support', '🎨 High quality output'].map((f) => (
              <div key={f} className="hp-feature-chip">{f}</div>
            ))}
          </section>

          <footer className="hp-footer">
            <p>Built with ❤️ · All processing happens in your browser · Zero data stored</p>
          </footer>
        </>
      )}
    </div>
  )
}
