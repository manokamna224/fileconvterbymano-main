import { useState, useRef, useEffect } from 'react'
import { convertFiles, downloadBlob, imageArchiveToPreviews } from '../conversionApi'
import ApiAvailabilityNotice from './ApiAvailabilityNotice'
import { useApiAvailability } from '../apiAvailability'

export default function DocxToImage() {
  const { apiStatus, apiAvailable } = useApiAvailability()
  const [file, setFile] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [converting, setConverting] = useState(false)
  const [results, setResults] = useState([])
  const [done, setDone] = useState(false)
  const [format, setFormat] = useState('jpeg')
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const inputRef = useRef()

  useEffect(() => () => results.forEach(({ url }) => URL.revokeObjectURL(url)), [results])

  function pickFile(incoming) {
    if (!apiAvailable) return
    const f = Array.from(incoming).find((f) => /\.docx$/i.test(f.name))
    if (!f) return alert('Please upload a .docx file.')
    setFile(f)
    setDone(false)
    setResults([])
    setError('')
  }

  async function convert() {
    if (!apiAvailable) return
    setConverting(true)
    setResults([])
    setDone(false)
    setError('')
    try {
      setProgress('Rendering document on the conversion server…')
      const archive = await convertFiles([file], 'docx-to-image', {
        image_format: format,
        dpi: 150,
      })
      const imgs = await imageArchiveToPreviews(archive)
      downloadBlob(archive, file.name.replace(/\.docx$/i, '-images.zip'))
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
        <div className="cv-title">🗒️ DOCX → Image</div>
        <div className="cv-subtitle">
          Each page is rendered by LibreOffice and downloaded as a ZIP of images
        </div>
      </div>

      <ApiAvailabilityNotice status={apiStatus} />
      <div className="cv-card">
        <div
          className={`cv-dropzone ${dragging ? 'dragging' : ''}`}
          aria-disabled={!apiAvailable}
          onClick={() => apiAvailable && inputRef.current.click()}
          onDragOver={(e) => { e.preventDefault(); if (apiAvailable) setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); if (apiAvailable) pickFile(e.dataTransfer.files) }}
        >
          <div className="cv-drop-icon">🗒️</div>
          <p className="cv-drop-text">Drag & drop a DOCX file here</p>
          <p className="cv-drop-sub">or click to browse</p>
          <input
            ref={inputRef}
            type="file"
            accept=".docx"
            hidden
            disabled={!apiAvailable}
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
            disabled={!file || converting || !apiAvailable}
            onClick={convert}
          >
            {converting ? <span className="cv-spinner" /> : `⬇ Convert to ${format.toUpperCase()}`}
          </button>
        </div>

        {done && <p className="cv-success">✅ {results.length} page image(s) downloaded.</p>}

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
