import { useRef, useState } from 'react'
import { saveAs } from 'file-saver'
import { renderPdfToImages } from '../../converters/pdfToImages.mjs'

export default function PdfToImage() {
  const [file, setFile] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [converting, setConverting] = useState(false)
  const [done, setDone] = useState(false)
  const [format, setFormat] = useState('jpeg')
  const [dpi, setDpi] = useState('150')
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const inputRef = useRef(null)
  const abortControllerRef = useRef(null)

  function pickFile(incoming) {
    if (converting) return
    const selected = Array.from(incoming)[0]
    if (!selected) return
    setFile(selected)
    setDone(false)
    setError('')
  }

  async function convert() {
    if (!file) return
    const controller = new AbortController()
    abortControllerRef.current = controller
    setConverting(true)
    setDone(false)
    setError('')
    try {
      const archive = await renderPdfToImages(file, {
        format,
        dpi,
        signal: controller.signal,
        onProgress: setProgress,
      })
      saveAs(archive, file.name.replace(/\.pdf$/i, '') + '-images.zip')
      setDone(true)
    } catch (conversionError) {
      console.error('[converter:pdf-to-images]', conversionError)
      setError(conversionError instanceof Error ? conversionError.message : 'PDF rendering failed.')
    } finally {
      abortControllerRef.current = null
      setConverting(false)
      setProgress('')
    }
  }

  function cancel() {
    abortControllerRef.current?.abort()
  }

  function clearFile() {
    if (converting) return
    setFile(null)
    setDone(false)
    setError('')
  }

  return (
    <div className="cv-wrap">
      <div>
        <div className="cv-title">📄 PDF → Image</div>
        <div className="cv-subtitle">Render PDF pages locally as JPEG, PNG, or WebP at 72–300 DPI. Your file stays in this browser.</div>
        <p>Maximum input: 100 MB and 200 pages. Very large pages may require a lower DPI.</p>
      </div>

      <div className="cv-card">
        <div
          className={`cv-dropzone ${dragging ? 'dragging' : ''}`}
          onClick={() => inputRef.current?.click()}
          onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault()
            setDragging(false)
            pickFile(event.dataTransfer.files)
          }}
        >
          <div className="cv-drop-icon">📄</div>
          <p className="cv-drop-text">Drag &amp; drop a PDF here</p>
          <p className="cv-drop-sub">or click to browse</p>
          <input
            ref={inputRef}
            id="pdf-to-image-file"
            type="file"
            accept=".pdf,application/pdf"
            hidden
            disabled={converting}
            onChange={(event) => {
              pickFile(event.target.files)
              event.target.value = ''
            }}
          />
        </div>

        {file && (
          <ul className="cv-file-list">
            <li className="cv-file-item">
              <span className="cv-file-name">📎 {file.name}</span>
              <span className="cv-file-size">{(file.size / 1024).toFixed(1)} KB</span>
              <button className="cv-file-remove" disabled={converting} onClick={clearFile}>✕</button>
            </li>
          </ul>
        )}

        <div className="cv-row" style={{ flexWrap: 'wrap', gap: 16 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="cv-label">Format:</span>
            <select
              id="pdf-to-image-format"
              className="cv-select"
              value={format}
              disabled={converting}
              onChange={(event) => setFormat(event.target.value)}
            >
              <option value="jpeg">JPG</option>
              <option value="png">PNG (lossless)</option>
              <option value="webp">WebP</option>
            </select>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="cv-label">Resolution:</span>
            <select
              id="pdf-to-image-dpi"
              className="cv-select"
              value={dpi}
              disabled={converting}
              onChange={(event) => setDpi(event.target.value)}
            >
              <option value="72">72 DPI (screen)</option>
              <option value="150">150 DPI (recommended)</option>
              <option value="200">200 DPI (high quality)</option>
              <option value="300">300 DPI (print quality)</option>
            </select>
          </label>
        </div>

        {converting && (
          <div role="status" style={{ color: '#a89fff', fontSize: '0.88rem' }}>
            <p>{progress || 'Preparing PDF…'}</p>
            <button type="button" className="cv-btn-clear" onClick={cancel}>Cancel</button>
          </div>
        )}
        {error && <p className="cv-error" role="alert">{error}</p>}

        <div className="cv-actions">
          {file && !converting && <button className="cv-btn-clear" onClick={clearFile}>Clear</button>}
          <button
            className="cv-btn-convert"
            disabled={!file || converting}
            onClick={convert}
          >
            {converting ? <span className="cv-spinner" /> : `⬇ Convert to ${format.toUpperCase()}`}
          </button>
        </div>

        {done && <p className="cv-success" role="status">✅ PDF pages downloaded as a ZIP in page order.</p>}
      </div>
    </div>
  )
}
