import { useState, useRef } from 'react'

function loadPdfJs() {
  return new Promise((resolve, reject) => {
    if (window.pdfjsLib) return resolve(window.pdfjsLib)
    const s = document.createElement('script')
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js'
    s.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'
      resolve(window.pdfjsLib)
    }
    s.onerror = reject
    document.head.appendChild(s)
  })
}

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

  function pickFile(incoming) {
    const f = Array.from(incoming).find((f) => f.type === 'application/pdf')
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
      const lib = await loadPdfJs()
      const buf = await file.arrayBuffer()
      const pdf = await lib.getDocument({ data: buf }).promise

      // DPI → scale factor (PDF native = 72dpi)
      const scale = parseInt(dpi) / 72

      const mime =
        format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg'
      const ext = format === 'jpeg' ? 'jpg' : format

      const imgs = []

      for (let i = 1; i <= pdf.numPages; i++) {
        setProgress(`Rendering page ${i} / ${pdf.numPages}…`)

        const page = await pdf.getPage(i)
        const viewport = page.getViewport({ scale })

        const canvas = document.createElement('canvas')
        canvas.width = viewport.width
        canvas.height = viewport.height

        const ctx = canvas.getContext('2d')

        // White background (important for JPEG — no transparency)
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)

        await page.render({ canvasContext: ctx, viewport }).promise

        // Quality: PNG = lossless, JPEG/WEBP = 0.96
        const quality = format === 'png' ? 1 : 0.96
        imgs.push({
          url: canvas.toDataURL(mime, quality),
          name: `${file.name.replace(/\.pdf$/i, '')}-page-${i}.${ext}`,
        })
      }

      setResults(imgs)

      // Auto-download with small delay between each
      for (const { url, name } of imgs) {
        await new Promise((r) => setTimeout(r, 80))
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
        <div className="cv-title">📄 PDF → Image</div>
        <div className="cv-subtitle">
          Every PDF page rendered as a high-res image — exact same appearance as the PDF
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
          <div className="cv-drop-icon">📄</div>
          <p className="cv-drop-text">Drag & drop a PDF here</p>
          <p className="cv-drop-sub">or click to browse</p>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf"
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
              <option value="72">72 dpi (screen)</option>
              <option value="150">150 dpi (recommended)</option>
              <option value="200">200 dpi (high quality)</option>
              <option value="300">300 dpi (print quality)</option>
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
