import { useState, useRef } from 'react'

export default function DocxToImage() {
  const [file, setFile] = useState(null)
  const [dragging, setDragging] = useState(false)
  const inputRef = useRef()

  function pickFile(incoming) {
    const f = Array.from(incoming).find((f) => /\.docx$/i.test(f.name))
    if (!f) return alert('Please upload a .docx file.')
    setFile(f)
  }

  return (
    <div className="cv-wrap">
      <div>
        <div className="cv-title">🗒️ DOCX → Image</div>
        <div className="cv-subtitle">
          Each page rendered to images and downloaded as a ZIP
        </div>
      </div>

      <div className="cv-note">
        ℹ️ DOCX-to-Image conversion requires server-side rendering (LibreOffice) and is not available as a browser-only tool.
        To view a DOCX as images: open it in the DOCX Editor, then use your browser's print-to-PDF or screenshot features.
      </div>

      <div className="cv-card">
        <div
          className={`cv-dropzone ${dragging ? 'dragging' : ''}`}
          onClick={() => inputRef.current.click()}
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); pickFile(e.dataTransfer.files) }}
        >
          <div className="cv-drop-icon">🗒️</div>
          <p className="cv-drop-text">Drag & drop a DOCX file here</p>
          <p className="cv-drop-sub">or click to browse</p>
          <input
            ref={inputRef}
            type="file"
            accept=".docx"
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
                onClick={() => setFile(null)}
              >✕</button>
            </li>
          </ul>
        )}

        <div className="cv-actions">
          {file && (
            <button className="cv-btn-clear" onClick={() => setFile(null)}>Clear</button>
          )}
          <button className="cv-btn-convert" disabled>
            ⬇ Convert to Images (unavailable without server)
          </button>
        </div>

        <p className="cv-note" style={{ marginTop: 12 }}>
          This tool needs a backend server to run LibreOffice. This app runs 100% in your browser — no server is configured.
        </p>
      </div>
    </div>
  )
}
