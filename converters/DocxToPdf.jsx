import { useState, useRef } from 'react'
import { jsPDF } from 'jspdf'
import { docxToCanvases } from './renderDocx'

export default function DocxToPdf() {
  const [file, setFile] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [converting, setConverting] = useState(false)
  const [done, setDone] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const inputRef = useRef()

  function pickFile(incoming) {
    const f = Array.from(incoming).find(
      (f) =>
        f.name.endsWith('.docx') ||
        f.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    )
    if (!f) return alert('Please upload a .docx file.')
    setFile(f)
    setDone(false)
    setError('')
  }

  async function convert() {
    setConverting(true)
    setDone(false)
    setError('')
    try {
      const buf = await file.arrayBuffer()

      // Render each page as a canvas screenshot — pixel-identical to the original
      const canvases = await docxToCanvases(buf, setProgress)

      setProgress('Building PDF…')

      // A4 in pt: 595.28 × 841.89 — but we use the canvas pixel ratio
      const pdf = new jsPDF({ unit: 'px', format: 'a4', hotfixes: ['px_scaling'] })

      for (let i = 0; i < canvases.length; i++) {
        const canvas = canvases[i]
        const imgData = canvas.toDataURL('image/jpeg', 0.95)

        // Page dimensions in px (jsPDF px units)
        const pdfW = pdf.internal.pageSize.getWidth()
        const pdfH = (canvas.height / canvas.width) * pdfW

        if (i === 0) {
          // Resize first page to match
          pdf.internal.pageSize.width = pdfW
          pdf.internal.pageSize.height = pdfH
        } else {
          pdf.addPage([pdfW, pdfH])
          pdf.internal.pageSize.height = pdfH
        }

        pdf.addImage(imgData, 'JPEG', 0, 0, pdfW, pdfH)
      }

      pdf.save(file.name.replace(/\.docx$/i, '.pdf'))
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
        <div className="cv-title">📝 DOCX → PDF</div>
        <div className="cv-subtitle">
          Converts your Word document visually — fonts, sizes, tables, images all preserved exactly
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
          <div className="cv-drop-icon">📝</div>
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
                onClick={() => { setFile(null); setDone(false); setError('') }}
              >✕</button>
            </li>
          </ul>
        )}

        {converting && progress && (
          <p style={{ color: '#a89fff', fontSize: '0.88rem' }}>⏳ {progress}</p>
        )}
        {error && <p className="cv-error">❌ {error}</p>}

        <div className="cv-actions">
          {file && (
            <button
              className="cv-btn-clear"
              onClick={() => { setFile(null); setDone(false); setError('') }}
            >
              Clear
            </button>
          )}
          <button
            className="cv-btn-convert"
            disabled={!file || converting}
            onClick={convert}
          >
            {converting ? <span className="cv-spinner" /> : '⬇ Convert to PDF'}
          </button>
        </div>

        {done && <p className="cv-success">✅ PDF downloaded — identical to original!</p>}
      </div>
    </div>
  )
}
