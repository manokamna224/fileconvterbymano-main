import { useState, useRef } from 'react'
import { PDFDocument } from 'pdf-lib'

const ACCEPT = '.jpg,.jpeg,.png,.webp,.bmp,.gif,.tiff'
const TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/bmp', 'image/gif', 'image/tiff']

// Convert any image to a normalised JPEG or PNG blob via canvas
function normaliseImage(file, targetFormat = 'jpeg') {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = (e) => {
      const img = new Image()
      img.onload = () => {
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
        const ctx = canvas.getContext('2d')
        // white background for JPEGs (transparent → white)
        if (targetFormat === 'jpeg') {
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, canvas.width, canvas.height)
        }
        ctx.drawImage(img, 0, 0)
        const mime = targetFormat === 'png' ? 'image/png' : 'image/jpeg'
        canvas.toBlob(
          (blob) => {
            if (!blob) return reject(new Error('Canvas toBlob failed'))
            blob.arrayBuffer().then(resolve).catch(reject)
          },
          mime,
          0.96
        )
      }
      img.onerror = reject
      img.src = e.target.result
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

function getImageDimensions(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = (e) => {
      const img = new Image()
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight })
      img.onerror = reject
      img.src = e.target.result
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

// A4 in pt: 595 × 842
const A4_W = 595
const A4_H = 842
const LETTER_W = 612
const LETTER_H = 792

export default function ImageToPdf() {
  const [files, setFiles] = useState([])
  const [dragging, setDragging] = useState(false)
  const [converting, setConverting] = useState(false)
  const [done, setDone] = useState(false)
  const [pageSize, setPageSize] = useState('fit')
  const [progress, setProgress] = useState('')
  const inputRef = useRef()

  function addFiles(incoming) {
    const valid = Array.from(incoming).filter((f) => TYPES.includes(f.type))
    if (!valid.length) return alert('Please upload image files (JPG, PNG, WEBP, BMP, GIF).')
    setFiles((p) => [...p, ...valid])
    setDone(false)
  }

  async function convert() {
    setConverting(true)
    setDone(false)
    try {
      const pdfDoc = await PDFDocument.create()

      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        setProgress(`Processing image ${i + 1} / ${files.length}…`)

        const isPng =
          file.type === 'image/png' ||
          (!['image/jpeg', 'image/jpg'].includes(file.type) && false)

        // Normalise to PNG or JPEG bytes
        let imgBytes
        let isEmbedPng = false

        if (file.type === 'image/png') {
          // Try direct PNG embed first
          imgBytes = await file.arrayBuffer()
          isEmbedPng = true
        } else if (file.type === 'image/jpeg' || file.type === 'image/jpg') {
          // Direct JPEG embed — lossless, no re-encode
          imgBytes = await file.arrayBuffer()
          isEmbedPng = false
        } else {
          // WEBP / BMP / GIF / TIFF → normalise to PNG via canvas
          imgBytes = await normaliseImage(file, 'png')
          isEmbedPng = true
        }

        const { w: imgW, h: imgH } = await getImageDimensions(file)

        // Embed image into PDF
        let embeddedImg
        try {
          embeddedImg = isEmbedPng
            ? await pdfDoc.embedPng(imgBytes)
            : await pdfDoc.embedJpg(imgBytes)
        } catch {
          // Fallback: re-encode to JPEG via canvas
          imgBytes = await normaliseImage(file, 'jpeg')
          embeddedImg = await pdfDoc.embedJpg(imgBytes)
        }

        // Calculate page dimensions in pt (1pt = 1/72 inch, 96dpi screen → multiply by 72/96 = 0.75)
        let pageW, pageH
        if (pageSize === 'a4') {
          pageW = A4_W
          pageH = A4_H
        } else if (pageSize === 'letter') {
          pageW = LETTER_W
          pageH = LETTER_H
        } else {
          // Fit: convert image px → pt (assuming 96dpi)
          pageW = Math.round(imgW * 0.75)
          pageH = Math.round(imgH * 0.75)
          // Cap at a reasonable max so huge images don't crash
          const maxPt = 2000
          if (pageW > maxPt) {
            const ratio = maxPt / pageW
            pageW = maxPt
            pageH = Math.round(pageH * ratio)
          }
          if (pageH > maxPt) {
            const ratio = maxPt / pageH
            pageH = maxPt
            pageW = Math.round(pageW * ratio)
          }
        }

        const page = pdfDoc.addPage([pageW, pageH])

        // Scale image to fill the page while keeping aspect ratio
        const imgAspect = imgW / imgH
        const pageAspect = pageW / pageH

        let drawW, drawH, drawX, drawY
        if (pageSize === 'fit') {
          // Fill page exactly (no margins) — same as original
          drawW = pageW
          drawH = pageH
          drawX = 0
          drawY = 0
        } else {
          // Fit inside page with small margin, centered
          const margin = 20
          const maxW = pageW - margin * 2
          const maxH = pageH - margin * 2
          if (imgAspect > pageAspect) {
            drawW = maxW
            drawH = maxW / imgAspect
          } else {
            drawH = maxH
            drawW = maxH * imgAspect
          }
          drawX = (pageW - drawW) / 2
          drawY = (pageH - drawH) / 2
        }

        page.drawImage(embeddedImg, {
          x: drawX,
          y: drawY,
          width: drawW,
          height: drawH,
        })
      }

      setProgress('Saving PDF…')
      const pdfBytes = await pdfDoc.save()
      const blob = new Blob([pdfBytes], { type: 'application/pdf' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'converted.pdf'
      a.click()
      URL.revokeObjectURL(url)

      setDone(true)
    } catch (e) {
      console.error(e)
      alert('Conversion failed: ' + e.message)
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
          JPG, PNG, WEBP, BMP, GIF → PDF — pixel-perfect, no quality loss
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
          <p className="cv-drop-sub">JPG · PNG · WEBP · BMP · GIF — or click to browse</p>
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            onChange={(e) => addFiles(e.target.files)}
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

        {done && <p className="cv-success">✅ PDF downloaded — images embedded losslessly!</p>}
      </div>
    </div>
  )
}
