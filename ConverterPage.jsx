import { useState, useRef } from 'react'
import { jsPDF } from 'jspdf'
import { signOut } from 'firebase/auth'
import { auth } from './firebase'
import './ConverterPage.css'

export default function ConverterPage({ onLoginClick, user }) {
  const [mode, setMode] = useState('jpg-to-pdf') // 'jpg-to-pdf' | 'pdf-to-jpg'
  const [files, setFiles] = useState([])
  const [dragging, setDragging] = useState(false)
  const [converting, setConverting] = useState(false)
  const [done, setDone] = useState(false)
  const [results, setResults] = useState([]) // for pdf->jpg output
  const inputRef = useRef()

  const config = {
    'jpg-to-pdf': { accept: '.jpg,.jpeg', label: 'JPG / JPEG', icon: '🖼️', hint: 'Drag & drop JPG files here' },
    'pdf-to-jpg': { accept: '.pdf',       label: 'PDF',        icon: '📄', hint: 'Drag & drop a PDF file here' },
  }

  function switchMode(m) {
    setMode(m)
    setFiles([])
    setDone(false)
    setResults([])
  }

  function handleFiles(incoming) {
    const list = Array.from(incoming)
    if (mode === 'jpg-to-pdf') {
      const jpgs = list.filter((f) => ['image/jpeg', 'image/jpg'].includes(f.type))
      if (!jpgs.length) return alert('Please upload JPG/JPEG files only.')
      setFiles((prev) => [...prev, ...jpgs])
    } else {
      const pdfs = list.filter((f) => f.type === 'application/pdf')
      if (!pdfs.length) return alert('Please upload a PDF file.')
      setFiles([pdfs[0]]) // one PDF at a time
    }
    setDone(false)
    setResults([])
  }

  function removeFile(index) {
    setFiles((prev) => prev.filter((_, i) => i !== index))
    setDone(false)
    setResults([])
  }

  function readAsDataURL(file) {
    return new Promise((res) => {
      const reader = new FileReader()
      reader.onload = (e) => res(e.target.result)
      reader.readAsDataURL(file)
    })
  }

  function loadImage(src) {
    return new Promise((res) => {
      const img = new Image()
      img.onload = () => res(img)
      img.src = src
    })
  }

  async function convertJpgToPdf() {
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'px' })
    let first = true
    for (const file of files) {
      const dataUrl = await readAsDataURL(file)
      const img = await loadImage(dataUrl)
      const pageW = pdf.internal.pageSize.getWidth()
      const pageH = (img.height / img.width) * pageW
      if (!first) pdf.addPage([pageW, pageH])
      pdf.internal.pageSize.height = pageH
      pdf.addImage(dataUrl, 'JPEG', 0, 0, pageW, pageH)
      first = false
    }
    pdf.save('converted.pdf')
  }

  async function convertPdfToJpg() {
    // Dynamically load pdf.js
    if (!window.pdfjsLib) {
      await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js')
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'
    }

    const arrayBuffer = await files[0].arrayBuffer()
    const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise
    const imgs = []

    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i)
      const viewport = page.getViewport({ scale: 2 })
      const canvas = document.createElement('canvas')
      canvas.width = viewport.width
      canvas.height = viewport.height
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
      imgs.push({ url: canvas.toDataURL('image/jpeg', 0.92), name: `page-${i}.jpg` })
    }

    setResults(imgs)

    // Auto-download all
    imgs.forEach(({ url, name }) => {
      const a = document.createElement('a')
      a.href = url
      a.download = name
      a.click()
    })
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = src
      s.onload = resolve
      s.onerror = reject
      document.head.appendChild(s)
    })
  }

  async function handleConvert() {
    if (!files.length) return
    setConverting(true)
    try {
      if (mode === 'jpg-to-pdf') await convertJpgToPdf()
      else await convertPdfToJpg()
      setDone(true)
    } catch (e) {
      alert('Conversion failed. Please try again.')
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
              onChange={(e) => handleFiles(e.target.files)}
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
              <button className="cv-btn-clear" onClick={() => { setFiles([]); setDone(false); setResults([]) }}>
                Clear
              </button>
            )}
            <button className="cv-btn-convert" onClick={handleConvert} disabled={!files.length || converting}>
              {converting ? <span className="cv-spinner" /> : mode === 'jpg-to-pdf' ? '⬇ Convert to PDF' : '⬇ Convert to JPG'}
            </button>
          </div>

          {done && (
            <p className="cv-success">
              ✅ {mode === 'jpg-to-pdf' ? 'PDF downloaded!' : `${results.length} JPG(s) downloaded!`}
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
          <div className="cv-feature">🔒 No upload to server</div>
          <div className="cv-feature">⚡ Instant conversion</div>
          <div className="cv-feature">📦 Multiple files supported</div>
        </div>
      </main>
    </div>
  )
}
