import { useState, useRef } from 'react'
import { convertImagesToPdfLocal } from '../../converters/imageToPdfLocal'

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

const ACCEPT = '.jpg,.jpeg,.png,.webp,.bmp,.gif,.tif,.tiff'
const TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/bmp', 'image/gif', 'image/tiff', 'image/tif']

export default function ImageToPdf() {
  const [files, setFiles] = useState([])
  const [dragging, setDragging] = useState(false)
  const [converting, setConverting] = useState(false)
  const [done, setDone] = useState(false)
  const [pageSize, setPageSize] = useState('fit')
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const inputRef = useRef()

  function addFiles(incoming) {
    const valid = Array.from(incoming).filter((f) =>
      TYPES.includes(f.type) || /\.(jpe?g|png|webp|bmp|gif|tiff?)$/i.test(f.name)
    )
    if (!valid.length) return alert('Please upload image files (JPG, PNG, WEBP, BMP, GIF).')
    setFiles((p) => [...p, ...valid])
    setDone(false)
    setError('')
  }

  async function convert() {
    setConverting(true)
    setDone(false)
    setError('')
    try {
      const pdf = await convertImagesToPdfLocal(files, pageSize, setProgress)
      downloadBlob(pdf, 'converted.pdf')
      setDone(true)
    } catch (e) {
      console.error('[converter:images-to-pdf]', e)
      setError(e.message)
    } finally {
      setConverting(false)
      setProgress('')
    }
  }

  return (
    <div className="cv-wrap">
      <div>
        <div className="cv-title">🖼️ Image → PDF</div>
        <div className="cv-subtitle">
          JPG, PNG, WEBP, BMP, GIF, and TIFF → PDF — converted locally in your browser
        </div>
      </div>

      <div className="cv-card">
        <div
          className={`cv-dropzone ${dragging ? 'dragging' : ''}`}
          onClick={() => inputRef.current.click()}
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files) }}
        >
          <div className="cv-drop-icon">🖼️</div>
          <p className="cv-drop-text">Drag & drop images here</p>
          <p className="cv-drop-sub">JPG · PNG · WEBP · BMP · GIF · TIFF — or click to browse</p>
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            onChange={(e) => { addFiles(e.target.files); e.target.value = '' }}
          />
        </div>

        {files.length > 0 && (
          <ul className="cv-file-list">
            {files.map((f, i) => (
              <li key={i} className="cv-file-item">
                <span className="cv-file-name">📎 {f.name}</span>
                <span className="cv-file-size">{(f.size / 1024).toFixed(1)} KB</span>
                <button
                  className="cv-file-remove"
                  onClick={() => setFiles((p) => p.filter((_, j) => j !== i))}
                >✕</button>
              </li>
            ))}
          </ul>
        )}

        <div className="cv-row">
          <span className="cv-label">Page size:</span>
          <select
            className="cv-select"
            value={pageSize}
            onChange={(e) => setPageSize(e.target.value)}
          >
            <option value="fit">Fit to image (exact size)</option>
            <option value="a4">A4 (centered)</option>
            <option value="letter">US Letter (centered)</option>
          </select>
        </div>

        {converting && progress && (
          <p style={{ color: '#a89fff', fontSize: '0.88rem' }}>⏳ {progress}</p>
        )}
        {error && <p className="cv-error">❌ {error}</p>}

        <div className="cv-actions">
          {files.length > 0 && (
            <button className="cv-btn-clear" onClick={() => { setFiles([]); setDone(false) }}>
              Clear
            </button>
          )}
          <button
            className="cv-btn-convert"
            disabled={!files.length || converting}
            onClick={convert}
          >
            {converting ? <span className="cv-spinner" /> : '⬇ Convert to PDF'}
          </button>
        </div>

        {done && <p className="cv-success">✅ PDF downloaded. Processing stayed in your browser.</p>}
      </div>
    </div>
  )
}
