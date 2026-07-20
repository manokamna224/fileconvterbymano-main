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
  { id: 'image-to-pdf',  icon: '🖼️', label: 'Image → PDF',   desc: 'JPG, PNG, WEBP, BMP, GIF → PDF',         color: '#6c63ff', component: ImageToPdf  },
  { id: 'pdf-to-image',  icon: '📄', label: 'PDF → Image',   desc: 'PDF pages → JPG / PNG / WEBP',            color: '#f857a6', component: PdfToImage  },
  { id: 'docx-to-pdf',   icon: '📝', label: 'DOCX → PDF',    desc: 'Word document to PDF',                    color: '#43b89c', component: DocxToPdf   },
  { id: 'pdf-to-docx',   icon: '📋', label: 'PDF → DOCX',    desc: 'PDF to editable Word document',           color: '#ff9800', component: PdfToDocx   },
  { id: 'docx-to-image', icon: '🗒️', label: 'DOCX → Image',  desc: 'Word pages → JPG / PNG images',           color: '#e91e63', component: DocxToImage },
  { id: 'ppt-to-pdf',    icon: '📊', label: 'PPT → PDF',     desc: 'PowerPoint slides to PDF',                color: '#ff5722', component: PptToPdf    },
  { id: 'pdf-editor',    icon: '✏️', label: 'PDF Editor',    desc: 'Edit text, annotate, draw, sign PDFs',    color: '#2196f3', component: PdfEditor,  featured: true },
  { id: 'docx-editor',   icon: '📄', label: 'DOCX Editor',   desc: 'Full rich-text Word document editor',     color: '#4caf50', component: DocxEditor, featured: true },
]

const FAQS = [
  { q: 'Is my file data safe?',              a: 'Completely. All conversions run inside your browser using JavaScript. Your files never leave your device — nothing is uploaded to any server.' },
  { q: 'Do I need to create an account?',   a: 'No account is needed to use any converter or editor. Sign-in is optional and only used to save preferences.' },
  { q: 'What file formats are supported?',  a: 'Images (JPG, PNG, WEBP, BMP, GIF), PDF, DOCX (Word), and PPTX (PowerPoint). More formats are being added continuously.' },
  { q: 'Does it work on mobile?',           a: 'Yes — the entire app is fully responsive and works on phones and tablets.' },
  { q: 'Is there a file size limit?',       a: 'No server-side limit. Performance depends on your device. Very large files (100MB+) may be slow on low-end devices.' },
  { q: 'Can I edit an existing PDF?',       a: 'Yes. The PDF Editor lets you add text, highlight, draw, insert images, and sign PDFs, then export the modified version.' },
]

export default function HomePage({ user, onLoginClick, onLogout }) {
  const [activeSection, setActiveSection] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [openFaq, setOpenFaq] = useState(null)

  async function handleLogout() {
    await signOut(auth)
    onLogout()
  }

  function scrollTo(id) {
    setMenuOpen(false)
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
  }

  const active = SECTIONS.find((s) => s.id === activeSection)
  const ActiveComponent = active?.component

  /* ── Tool view ── */
  if (activeSection && ActiveComponent) {
    return (
      <div className="hp-root">
        <nav className="hp-nav">
          <button className="hp-nav-brand" onClick={() => setActiveSection(null)}>
            <span className="hp-brand-icon">⇄</span>
            <span>FileConvert <span className="hp-pro-badge">PRO</span></span>
          </button>
          <button className="hp-back-btn-nav" onClick={() => setActiveSection(null)}>← Back to Home</button>
        </nav>
        <div className="hp-tool-view">
          <ActiveComponent />
        </div>
      </div>
    )
  }

  return (
    <div className="hp-root">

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
          <div className="hp-mm-sep" />
          {user
            ? <button onClick={() => { handleLogout(); setMenuOpen(false) }}>Sign Out</button>
            : <button onClick={() => { onLoginClick(); setMenuOpen(false) }}>Sign In</button>
          }
        </div>
      )}

      {/* ══ HERO ══ */}
      <header className="hp-hero" id="top">
        <div className="hp-hero-inner">
          <div className="hp-hero-badge">🚀 All-in-One File Converter &amp; Editor</div>
          <h1>Convert &amp; Edit<br />Any File, Instantly</h1>
          <p>PDF · Word · PowerPoint · Images — all in one place.<br />100% in-browser. No upload. No sign-up needed.</p>
          <div className="hp-hero-ctas">
            <button className="hp-cta-primary" onClick={() => scrollTo('tools')}>Explore Tools →</button>
            <button className="hp-cta-secondary" onClick={() => scrollTo('about')}>Learn More</button>
          </div>
          <div className="hp-hero-stats">
            <div className="hp-stat"><span>8+</span><label>Tools</label></div>
            <div className="hp-stat"><span>10+</span><label>Formats</label></div>
            <div className="hp-stat"><span>100%</span><label>Private</label></div>
            <div className="hp-stat"><span>0</span><label>Uploads</label></div>
          </div>
        </div>
      </header>

      {/* ══ TOOLS ══ */}
      <div id="tools" />

      {/* Featured editors */}
      <section className="hp-section">
        <div className="hp-section-header">
          <h2>⭐ Featured Editors</h2>
          <p>Professional document editing, right in your browser</p>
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

      {/* Converters */}
      <section className="hp-section">
        <div className="hp-section-header">
          <h2>🔄 Converters</h2>
          <p>Fast, lossless format conversions — no quality loss</p>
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

      {/* Trust chips */}
      <div className="hp-trust-strip">
        {['🔒 No server upload', '⚡ Instant conversion', '🌐 Works offline', '📦 Batch support', '🎨 Lossless quality', '📱 Mobile friendly'].map((f) => (
          <div key={f} className="hp-trust-chip">{f}</div>
        ))}
      </div>

      {/* ══ ABOUT ══ */}
      <section className="hp-about" id="about">
        <div className="hp-about-inner">
          <div className="hp-about-text">
            <div className="hp-section-eyebrow">About</div>
            <h2>Built for privacy.<br />Built for speed.</h2>
            <p>
              FileConvert PRO is a fully client-side file conversion and editing suite. Every conversion —
              whether PDF, Word, PowerPoint, or image — happens entirely inside your browser using
              modern Web APIs. <strong>Nothing is ever sent to a server.</strong>
            </p>
            <p>
              Most online converters upload your documents to third-party servers, store them, and
              sometimes use them for training data. We believe your files are yours alone.
            </p>
            <div className="hp-about-points">
              {[
                { icon: '🔒', title: 'Zero data collection',   body: 'We never see your files. They stay on your device the entire time.' },
                { icon: '⚡', title: 'Instant processing',     body: 'No upload wait times. Conversions run at native browser speed.' },
                { icon: '🌐', title: 'Works offline',          body: 'Once loaded, tools work without an internet connection.' },
                { icon: '🆓', title: 'Free forever',           body: 'Core tools are and always will be free. No paywalls, no watermarks.' },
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
          <div className="hp-about-visual">
            <div className="hp-av-card">
              <div className="hp-av-row"><span>🖥️</span><span>Your Browser</span></div>
              <div className="hp-av-arrow">↓ processing happens here</div>
              <div className="hp-av-row accent"><span>📄</span><span>Your File</span></div>
              <div className="hp-av-arrow">↓ converted locally</div>
              <div className="hp-av-row success"><span>✅</span><span>Output File</span></div>
              <div className="hp-av-blocked">
                <span>🚫</span>
                <span>Server never involved</span>
              </div>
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
        <div className="hp-footer-inner">

          {/* Brand */}
          <div className="hp-footer-brand">
            <div className="hp-footer-logo">
              <span className="hp-brand-icon">⇄</span>
              <span>FileConvert <span className="hp-pro-badge">PRO</span></span>
            </div>
            <p>The privacy-first file conversion suite. No uploads, no tracking, no nonsense.</p>
            <div className="hp-footer-badges">
              <span>🔒 GDPR Safe</span>
              <span>🌐 Open Source</span>
              <span>⚡ Instant</span>
            </div>
          </div>

          {/* Tools column */}
          <div className="hp-footer-col">
            <h4>Converters</h4>
            <ul>
              {SECTIONS.filter((s) => !s.featured).map((s) => (
                <li key={s.id}><button onClick={() => setActiveSection(s.id)}>{s.label}</button></li>
              ))}
            </ul>
          </div>

          {/* Editors column */}
          <div className="hp-footer-col">
            <h4>Editors</h4>
            <ul>
              {SECTIONS.filter((s) => s.featured).map((s) => (
                <li key={s.id}><button onClick={() => setActiveSection(s.id)}>{s.label}</button></li>
              ))}
            </ul>
            <h4 style={{ marginTop: 20 }}>Navigate</h4>
            <ul>
              <li><button onClick={() => scrollTo('top')}>Home</button></li>
              <li><button onClick={() => scrollTo('about')}>About</button></li>
              <li><button onClick={() => scrollTo('faq')}>FAQ</button></li>
            </ul>
          </div>

        </div>

        {/* Bottom bar */}
        <div className="hp-footer-bottom">
          <span>© {new Date().getFullYear()} FileConvert PRO — All processing is local. Zero data stored.</span>
          <span>Built with ❤️ using React &amp; pdf-lib</span>
        </div>
      </footer>

    </div>
  )
}
