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
  { q: 'Where are files processed?',        a: 'Conversions upload files to the configured conversion server. The self-hosted Docker setup uses temporary files and removes them after the response. Only upload files to a server you trust.' },
  { q: 'Do I need to create an account?',   a: 'Yes. Sign in with Firebase before using converters or editors. Files are processed by the configured conversion server and are not saved to your account.' },
  { q: 'What file formats are supported?',  a: 'The conversion tools support PDF, DOCX, PPT/PPTX, and JPG, PNG, WEBP, BMP, GIF, and TIFF images. Uploads are limited to 100 MB and PDF work is limited to 200 pages.' },
  { q: 'Does it work on mobile?',           a: 'Yes — the entire app is fully responsive and works on phones and tablets.' },
  { q: 'Does PDF-to-Word preserve every layout?', a: 'It reconstructs editable content, but complex layouts may need cleanup. Scanned PDFs require OCR, which is not included.' },
  { q: 'Can I edit an existing PDF?',       a: 'Yes. Choose Edit text, then click a selectable text run to replace it. The PDF is sent to your configured conversion API for text detection and replacement. Scanned pages need OCR, and complex backgrounds or unavailable fonts may not match perfectly.' },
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
          <p>PDF · Word · PowerPoint · Images — high-quality conversion and editing.<br />Files are processed by your configured server. No sign-up needed.</p>
          <div className="hp-hero-ctas">
            <button className="hp-cta-primary" onClick={() => scrollTo('tools')}>Explore Tools →</button>
            <button className="hp-cta-secondary" onClick={() => scrollTo('about')}>Learn More</button>
          </div>
          <div className="hp-hero-stats">
            <div className="hp-stat"><span>8+</span><label>Tools</label></div>
            <div className="hp-stat"><span>10+</span><label>Formats</label></div>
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
          <p>Document editing tools, including line-by-line PDF text replacement</p>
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
        {['🔒 Self-hostable processing', '🧹 Temporary file cleanup', '📦 Batch image support', '🖼️ Up to 300 DPI', '📱 Mobile friendly'].map((f) => (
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
              FileConvert PRO combines server-side file conversion with browser-based document editors.
              Conversion files and PDFs opened in the PDF Editor are sent to the configured API; the included
              Docker setup processes them locally and deletes temporary files after the response.
            </p>
            <p>
              For privacy, deploy the API on infrastructure you control and configure network access,
              HTTPS, and any access controls required by your use case.
            </p>
            <div className="hp-about-points">
              {[
                { icon: '🔒', title: 'Self-hostable',         body: 'Run the conversion API and web app together using Docker Compose.' },
                { icon: '🧹', title: 'Temporary processing',  body: 'Uploaded files are stored temporarily and removed after the response.' },
                { icon: '📝', title: 'Document editors',      body: 'PDF text replacement uses the configured API; other PDF annotations and DOCX editing run in the browser.' },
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
                {['React','JavaScript','HTML/CSS','Node.js','Firebase','Git','Vite','Python'].map((t) => (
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
            <p>File conversion and editing tools with a self-hostable conversion backend.</p>
            <div className="hp-footer-badges">
              <span>🔒 GDPR Safe</span>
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
                <li key={s.id}><button onClick={() => setActiveSection(s.id)}>{s.label}</button></li>
              ))}
            </ul>
          </div>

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
