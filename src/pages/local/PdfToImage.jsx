import { useEffect, useRef, useState } from 'react'
import { saveAs } from 'file-saver'
import JSZip from 'jszip'
import { renderPdfToImages } from '../../converters/pdfToImages.mjs'
import './PdfToImage.css'

export default function PdfToImage() {
  const [file, setFile] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [converting, setConverting] = useState(false)
  const [done, setDone] = useState(false)
  const [format, setFormat] = useState('jpeg')
  const [dpi, setDpi] = useState('150')
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [images, setImages] = useState([])
  const [packagingZip, setPackagingZip] = useState(false)
  const inputRef = useRef(null)
  const abortControllerRef = useRef(null)

  useEffect(() => () => {
    images.forEach((image) => URL.revokeObjectURL(image.url))
  }, [images])

  function pickFile(incoming) {
    if (converting) return
    const selected = Array.from(incoming)[0]
    if (!selected) return
    setImages([])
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
      const renderedImages = await renderPdfToImages(file, {
        format,
        dpi,
        signal: controller.signal,
        onProgress: setProgress,
      })
      const baseName = file.name.replace(/\.pdf$/i, '')
      const pageImages = renderedImages.map((image) => ({
        ...image,
        url: URL.createObjectURL(image.blob),
        downloadName: `${baseName}-${image.filename}`,
      }))
      setImages(pageImages)
      if (pageImages.length === 1) saveAs(pageImages[0].blob, pageImages[0].downloadName)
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
    setImages([])
    setFile(null)
    setDone(false)
    setError('')
  }

  function downloadAllImages() {
    images.forEach((image, index) => {
      window.setTimeout(() => saveAs(image.blob, image.downloadName), index * 250)
    })
  }

  async function downloadZip() {
    setPackagingZip(true)
    setError('')
    try {
      const archive = new JSZip()
      images.forEach((image) => archive.file(image.filename, image.blob))
      const blob = await archive.generateAsync({ type: 'blob', compression: 'STORE' })
      saveAs(blob, file.name.replace(/\.pdf$/i, '') + '-images.zip')
    } catch (zipError) {
      console.error('[converter:pdf-to-images-zip]', zipError)
      setError(zipError instanceof Error ? zipError.message : 'The image ZIP could not be created.')
    } finally {
      setPackagingZip(false)
    }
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

        {done && images.length === 1 && (
          <p className="cv-success" role="status">✅ Image downloaded. Your PDF was processed locally.</p>
        )}
        {done && images.length > 1 && (
          <section className="pdf-image-results" aria-label="Converted PDF page images">
            <div className="pdf-image-results-actions">
              <button type="button" className="cv-btn-convert" onClick={downloadAllImages}>
                Download All Images
              </button>
              <button type="button" className="cv-btn-clear" disabled={packagingZip} onClick={downloadZip}>
                {packagingZip ? 'Creating ZIP…' : 'Download as ZIP'}
              </button>
            </div>
            <div className="pdf-image-grid">
              {images.map((image, index) => (
                <article className="pdf-image-card" key={image.filename}>
                  <img src={image.url} alt={`Converted page ${index + 1}`} />
                  <p>{image.filename}</p>
                  <button type="button" className="cv-btn-clear" onClick={() => saveAs(image.blob, image.downloadName)}>
                    Download
                  </button>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
