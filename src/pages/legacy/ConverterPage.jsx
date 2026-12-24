import { useState, useRef, useEffect } from 'react'
import { signOut } from 'firebase/auth'
import { auth } from '../../lib/firebase'
import { convertFiles, downloadBlob, imageArchiveToPreviews } from '../../lib/conversionApi'
import './ConverterPage.css'

export default function ConverterPage({ onLoginClick, user }) {
  const [mode, setMode] = useState('jpg-to-pdf') // 'jpg-to-pdf' | 'pdf-to-jpg'
  const [files, setFiles] = useState([])
  const [dragging, setDragging] = useState(false)
  const [converting, setConverting] = useState(false)
  const [done, setDone] = useState(false)
  const [results, setResults] = useState([]) // for pdf->jpg output
  const [error, setError] = useState('')
  const inputRef = useRef()

  useEffect(() => () => results.forEach(({ url }) => URL.revokeObjectURL(url)), [results])

  const config = {
    'jpg-to-pdf': { accept: '.jpg,.jpeg', label: 'JPG / JPEG', icon: '🖼️', hint: 'Drag & drop JPG files here' },
    'pdf-to-jpg': { accept: '.pdf',       label: 'PDF',        icon: '📄', hint: 'Drag & drop a PDF file here' },
  }

  function switchMode(m) {
    setMode(m)
    setFiles([])
    setDone(false)
    setResults([])
    setError('')
  }

  function handleFiles(incoming) {
    const list = Array.from(incoming)
    if (mode === 'jpg-to-pdf') {
      const jpgs = list.filter((f) => /\.(jpe?g)$/i.test(f.name))
      if (!jpgs.length) return alert('Please upload JPG/JPEG files only.')
      setFiles((prev) => [...prev, ...jpgs])
    } else {
      const pdfs = list.filter((f) => /\.pdf$/i.test(f.name))
      if (!pdfs.length) return alert('Please upload a PDF file.')
      setFiles([pdfs[0]]) // one PDF at a time
    }
    setDone(false)
    setResults([])
    setError('')
  }

  function removeFile(index) {
    setFiles((prev) => prev.filter((_, i) => i !== index))
    setDone(false)
    setResults([])
    setError('')
  }

  async function convertJpgToPdf() {
    const pdf = await convertFiles(files, 'images-to-pdf', { page_size: 'fit' })
    downloadBlob(pdf, 'converted.pdf')
  }

  async function convertPdfToJpg() {
    const archive = await convertFiles([files[0]], 'pdf-to-image', { image_format: 'jpeg', dpi: 150 })
    const imgs = await imageArchiveToPreviews(archive)
    downloadBlob(archive, files[0].name.replace(/\.pdf$/i, '-images.zip'))
    setResults(imgs)
  }

  async function handleConvert() {
    if (!files.length) return
    setConverting(true)
    setError('')
    try {
      if (mode === 'jpg-to-pdf') await convertJpgToPdf()
      else await convertPdfToJpg()
      setDone(true)
    } catch (e) {
      console.error(e)
      setError(e.message)
    } finally {
      setConverting(false)
    }
  }

  async function handleLogout() {
    await signOut(auth)
  }

  return (
    <div className="cv-page">
      {/* Navbar */}
      <nav className="cv-nav">
        <div className="cv-nav-brand">
          <span className="cv-nav-icon">⇄</span>
          File Converter
        </div>
        {user ? (
          <div className="cv-nav-user">
            {user.photoURL
              ? <img src={user.photoURL} alt="profile" className="cv-avatar" referrerPolicy="no-referrer" />
              : <div className="cv-avatar-fallback">{(user.displayName || user.email)[0].toUpperCase()}</div>
            }
            <span className="cv-nav-name">{user.displayName || user.email}</span>
            <button className="cv-nav-btn" onClick={handleLogout}>Sign Out</button>
          </div>
        ) : (
          <button className="cv-nav-btn" onClick={onLoginClick}>Sign In</button>
        )}
      </nav>

      {/* Hero */}
      <header className="cv-hero">
        <h1>File Converter</h1>
        <p>Convert files instantly — no sign-up needed.</p>
      </header>

      {/* Mode tabs */}
      <div className="cv-tabs">
        <button
          className={`cv-tab ${mode === 'jpg-to-pdf' ? 'active' : ''}`}
          onClick={() => switchMode('jpg-to-pdf')}
        >
          🖼️ JPG → PDF
        </button>
        <button
          className={`cv-tab ${mode === 'pdf-to-jpg' ? 'active' : ''}`}
          onClick={() => switchMode('pdf-to-jpg')}
        >
          📄 PDF → JPG
        </button>
      </div>

      {/* Main card */}
      <main className="cv-main">
        <div className="cv-card">
          {/* Drop zone */}
          <div
            className={`cv-dropzone ${dragging ? 'dragging' : ''}`}
            onClick={() => inputRef.current.click()}
            onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); handleFiles(e.dataTransfer.files) }}
          >
            <div className="cv-drop-icon">{config[mode].icon}</div>
            <p className="cv-drop-text">{config[mode].hint}</p>
            <p className="cv-drop-sub">or click to browse</p>
            <input
              ref={inputRef}
              type="file"
              accept={config[mode].accept}
              multiple={mode === 'jpg-to-pdf'}
              hidden
              onChange={(e) => { handleFiles(e.target.files); e.target.value = '' }}
            />
          </div>

          {/* File list */}
          {files.length > 0 && (
            <ul className="cv-file-list">
              {files.map((f, i) => (
                <li key={i} className="cv-file-item">
                  <span className="cv-file-name">📎 {f.name}</span>
                  <span className="cv-file-size">{(f.size / 1024).toFixed(1)} KB</span>
                  <button className="cv-file-remove" onClick={() => removeFile(i)}>✕</button>
                </li>
              ))}
            </ul>
          )}

          {/* Actions */}
          <div className="cv-actions">
            {files.length > 0 && (
              <button className="cv-btn-clear" onClick={() => { setFiles([]); setDone(false); setResults([]); setError('') }}>
                Clear
              </button>
            )}
            <button className="cv-btn-convert" onClick={handleConvert} disabled={!files.length || converting}>
              {converting ? <span className="cv-spinner" /> : mode === 'jpg-to-pdf' ? '⬇ Convert to PDF' : '⬇ Convert to JPG'}
            </button>
          </div>

          {done && (
            <p className="cv-success">
              ✅ {mode === 'jpg-to-pdf' ? 'PDF downloaded!' : `${results.length} page image(s) downloaded in a ZIP!`}
            </p>
          )}

          {/* PDF→JPG preview */}
          {results.length > 0 && (
            <div className="cv-preview-grid">
              {results.map((r, i) => (
                <div key={i} className="cv-preview-item">
                  <img src={r.url} alt={r.name} />
                  <a href={r.url} download={r.name} className="cv-preview-dl">⬇ {r.name}</a>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Info strip */}
        <div className="cv-features">
          <div className="cv-feature">🔒 Temporary processing with automatic cleanup</div>
          <div className="cv-feature">⚡ High-quality server conversion</div>
          <div className="cv-feature">📦 Multiple files supported</div>
        </div>
        {error && <p className="cv-error">❌ {error}</p>}
      </main>
    </div>
  )
}
