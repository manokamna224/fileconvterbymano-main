import { useState, useRef } from 'react'
import { convertFiles, downloadBlob } from '../conversionApi'
import ApiAvailabilityNotice from './ApiAvailabilityNotice'
import { useApiAvailability } from '../apiAvailability'

export default function PdfToDocx() {
  const { apiStatus, apiAvailable } = useApiAvailability()
  const [file, setFile] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [converting, setConverting] = useState(false)
  const [done, setDone] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const inputRef = useRef()

  function pickFile(files) {
    if (!apiAvailable) return
    const f = Array.from(files).find((f) => /\.pdf$/i.test(f.name))
    if (!f) return alert('Please upload a PDF file.')
    setFile(f); setDone(false); setError('')
  }

  async function convert() {
    if (!apiAvailable) return
    setConverting(true); setDone(false); setError('')
    try {
      setProgress('Reconstructing document layout…')
      const docx = await convertFiles([file], 'pdf-to-docx')
      downloadBlob(docx, file.name.replace(/\.pdf$/i, '.docx'))
      setDone(true)
    } catch (e) {
      console.error(e)
      setError(e.message)
    } finally {
      setConverting(false); setProgress('')
    }
  }

  return (
    <div className="cv-wrap">
      <div>
        <div className="cv-title">📋 PDF → DOCX</div>
        <div className="cv-subtitle">Extract text from PDF and create an editable Word document</div>
      </div>

      <div className="cv-note">
        ℹ️ PDF-to-Word reconstruction is best-effort; scanned PDFs require OCR and complex layouts may need cleanup.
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
          <div className="cv-drop-icon">📋</div>
          <p className="cv-drop-text">Drag & drop a PDF here</p>
          <p className="cv-drop-sub">or click to browse</p>
          <input ref={inputRef} type="file" accept=".pdf" hidden disabled={!apiAvailable} onChange={(e) => { pickFile(e.target.files); e.target.value = '' }} />
        </div>

        {file && (
          <ul className="cv-file-list">
            <li className="cv-file-item">
              <span className="cv-file-name">📎 {file.name}</span>
              <span className="cv-file-size">{(file.size / 1024).toFixed(1)} KB</span>
              <button className="cv-file-remove" onClick={() => { setFile(null); setDone(false); setError('') }}>✕</button>
            </li>
          </ul>
        )}

        {converting && progress && <p style={{ color: '#a89fff', fontSize: '0.88rem' }}>⏳ {progress}</p>}
        {error && <p className="cv-error">❌ {error}</p>}

        <div className="cv-actions">
          {file && <button className="cv-btn-clear" onClick={() => { setFile(null); setDone(false) }}>Clear</button>}
          <button className="cv-btn-convert" disabled={!file || converting || !apiAvailable} onClick={convert}>
            {converting ? <span className="cv-spinner" /> : '⬇ Convert to DOCX'}
          </button>
        </div>

        {done && <p className="cv-success">✅ DOCX downloaded successfully!</p>}
      </div>
    </div>
  )
}
