import { useState, useRef } from 'react'

export default function PdfToDocx() {
  const [file, setFile] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef()

  function pickFile(files) {
    const f = Array.from(files).find((f) => /\.pdf$/i.test(f.name))
    if (!f) return alert('Please upload a PDF file.')
    setFile(f); setError('')
  }

  return (
    <div className="cv-wrap">
      <div>
        <div className="cv-title">📋 PDF → DOCX</div>
        <div className="cv-subtitle">Extract text from PDF and create an editable Word document</div>
      </div>

      <div className="cv-note">
        ℹ️ PDF-to-Word conversion requires server-side rendering (LibreOffice) and is not available as a browser-only tool.
        For scanned PDFs, use the OCR tool to extract text first.
      </div>

      <div className="cv-card">
        <div
          className={`cv-dropzone ${dragging ? 'dragging' : ''}`}
          onClick={() => inputRef.current.click()}
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); pickFile(e.dataTransfer.files) }}
        >
          <div className="cv-drop-icon">📋</div>
          <p className="cv-drop-text">Drag & drop a PDF here</p>
          <p className="cv-drop-sub">or click to browse</p>
          <input ref={inputRef} type="file" accept=".pdf" hidden onChange={(e) => { pickFile(e.target.files); e.target.value = '' }} />
        </div>

        {file && (
          <ul className="cv-file-list">
            <li className="cv-file-item">
              <span className="cv-file-name">📎 {file.name}</span>
              <span className="cv-file-size">{(file.size / 1024).toFixed(1)} KB</span>
              <button className="cv-file-remove" onClick={() => { setFile(null); setError('') }}>✕</button>
            </li>
          </ul>
        )}

        {error && <p className="cv-error">❌ {error}</p>}

        <div className="cv-actions">
          {file && <button className="cv-btn-clear" onClick={() => setFile(null)}>Clear</button>}
          <button className="cv-btn-convert" disabled>
            ⬇ Convert to DOCX (unavailable without server)
          </button>
        </div>

        <p className="cv-note" style={{ marginTop: 12 }}>
          This tool needs a backend server to run LibreOffice. This app runs 100% in your browser — no server is configured.
          Try the <strong>Extract text</strong> option in PDF Tools to get text from a PDF locally.
        </p>
      </div>
    </div>
  )
}
