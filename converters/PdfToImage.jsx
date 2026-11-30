import { useState, useRef, useEffect } from 'react'
import { convertFiles, downloadBlob, imageArchiveToPreviews } from '../conversionApi'

export default function PdfToImage() {
  const [file, setFile] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [converting, setConverting] = useState(false)
  const [results, setResults] = useState([])
  const [done, setDone] = useState(false)
  const [format, setFormat] = useState('jpeg')
  const [dpi, setDpi] = useState('150')
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const inputRef = useRef()

  useEffect(() => () => results.forEach(({ url }) => URL.revokeObjectURL(url)), [results])

  function pickFile(incoming) {
    const f = Array.from(incoming).find((f) => /\.pdf$/i.test(f.name))
    if (!f) return alert('Please upload a PDF file.')
    setFile(f)
    setResults([])
    setDone(false)
    setError('')
  }

  async function convert() {
    setConverting(true)
    setResults([])
    setDone(false)
    setError('')
    try {
      setProgress('Rendering PDF on the conversion server…')
      const archive = await convertFiles([file], 'pdf-to-image', {
        image_format: format,
        dpi,
      })
      const imgs = await imageArchiveToPreviews(archive)
      downloadBlob(archive, file.name.replace(/\.pdf$/i, '-images.zip'))
      setResults(imgs)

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
        <div className="cv-title">📄 PDF → Image</div>
        <div className="cv-subtitle">Render PDF pages with PyMuPDF at up to 300 DPI and download them in a ZIP</div>
      </div>

      <div className="cv-card">
        <div
          className={`cv-dropzone ${dragging ? 'dragging' : ''}`}
          onClick={() => inputRef.current.click()}
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); pickFile(e.dataTransfer.files) }}
        >
          <div className="cv-drop-icon">📄</div>
          <p className="cv-drop-text">Drag & drop a PDF here</p>
          <p className="cv-drop-sub">or click to browse</p>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf"
            hidden
            onChange={(e) => { pickFile(e.target.files); e.target.value = '' }}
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

        <div className="cv-row" style={{ flexWrap: 'wrap', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="cv-label">Format:</span>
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="cv-label">Resolution:</span>
            <select
              className="cv-select"
              value={dpi}
              onChange={(e) => setDpi(e.target.value)}
            >
              <option value="72">72 DPI (screen)</option>
              <option value="150">150 DPI (recommended)</option>
              <option value="200">200 DPI (high quality)</option>
              <option value="300">300 DPI (print quality)</option>
            </select>
          </div>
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
          <p className="cv-success">✅ {results.length} page image(s) downloaded.</p>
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
