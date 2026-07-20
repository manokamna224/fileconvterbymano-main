import { useState, useRef } from 'react'
import { docxToCanvases } from './renderDocx'

export default function DocxToImage() {
  const [file, setFile] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [converting, setConverting] = useState(false)
  const [results, setResults] = useState([])
  const [done, setDone] = useState(false)
  const [format, setFormat] = useState('jpeg')
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const inputRef = useRef()

  function pickFile(incoming) {
    const f = Array.from(incoming).find((f) => f.name.endsWith('.docx'))
    if (!f) return alert('Please upload a .docx file.')
    setFile(f)
    setDone(false)
    setResults([])
    setError('')
  }

  async function convert() {
    setConverting(true)
    setResults([])
    setDone(false)
    setError('')
    try {
      const buf = await file.arrayBuffer()

      // Render each page as a real canvas screenshot
      const canvases = await docxToCanvases(buf, setProgress)

      setProgress('Exporting images…')

      const mime =
        format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg'
      const ext = format === 'jpeg' ? 'jpg' : format

      const imgs = canvases.map((canvas, i) => ({
        url: canvas.toDataURL(mime, 0.95),
        name: `page-${i + 1}.${ext}`,
      }))

      setResults(imgs)

      // Auto-download all
      for (const { url, name } of imgs) {
        await new Promise((r) => setTimeout(r, 80)) // small delay between downloads
        const a = document.createElement('a')
        a.href = url
        a.download = name
        a.click()
      }

      setDone(true)
    } catch (e) {
      console.error(e)
      setError('Conversion failed: ' + e.message)
    } finally {
      setConverting(false)
      setProgress('')
    }
  }

  return (
    <div className="cv-wrap">
      <div>
        <div className="cv-title">🗒️ DOCX → Image</div>
        <div className="cv-subtitle">
          Every page rendered as a high-res image — same fonts, layout and formatting as the original
        </div>
      </div>

      <div className="cv-card">
        <div
          className={`cv-dropzone ${dragging ? 'dragging' : ''}`}
          onClick={() => inputRef.current.click()}
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); pickFile(e.dataTransfer.files) }}
        >
          <div className="cv-drop-icon">🗒️</div>
          <p className="cv-drop-text">Drag & drop a DOCX file here</p>
          <p className="cv-drop-sub">or click to browse</p>
          <input
            ref={inputRef}
            type="file"
            accept=".docx"
            hidden
            onChange={(e) => pickFile(e.target.files)}
          />
        </div>

        {file && (
          <ul className="cv-file-list">
            <li className="cv-file-item">
              <span className="cv-file-name">📎 {file.name}</span>
              <span className="cv-file-size">{(file.size / 1024).toFixed(1)} KB</span>
              <button
                className="cv-file-remove"
                onClick={() => { setFile(null); setResults([]); setDone(false); setError('') }}
              >✕</button>
            </li>
          </ul>
        )}

        <div className="cv-row">
          <span className="cv-label">Output format:</span>
          <select
            className="cv-select"
            value={format}
            onChange={(e) => setFormat(e.target.value)}
          >
            <option value="jpeg">JPG</option>
            <option value="png">PNG (lossless)</option>
            <option value="webp">WEBP</option>
          </select>
        </div>

        {converting && progress && (
          <p style={{ color: '#a89fff', fontSize: '0.88rem' }}>⏳ {progress}</p>
        )}
        {error && <p className="cv-error">❌ {error}</p>}

        <div className="cv-actions">
          {file && (
            <button
              className="cv-btn-clear"
              onClick={() => { setFile(null); setResults([]); setDone(false); setError('') }}
            >
              Clear
            </button>
          )}
          <button
            className="cv-btn-convert"
            disabled={!file || converting}
            onClick={convert}
          >
            {converting ? <span className="cv-spinner" /> : `⬇ Convert to ${format.toUpperCase()}`}
          </button>
        </div>

        {done && (
          <p className="cv-success">✅ {results.length} image(s) downloaded — pixel-perfect!</p>
        )}

        {results.length > 0 && (
          <div className="cv-preview-grid">
            {results.map((r, i) => (
              <div key={i} className="cv-preview-item">
                <img src={r.url} alt={r.name} />
                <a href={r.url} download={r.name} className="cv-preview-dl">
                  ⬇ {r.name}
                </a>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
