import { useState, useRef } from 'react'
import { convertFiles, downloadBlob } from '../conversionApi'
import ApiAvailabilityNotice from './ApiAvailabilityNotice'
import { useApiAvailability } from '../apiAvailability'

export default function DocxToPdf() {
  const { apiStatus, apiAvailable } = useApiAvailability()
  const [file, setFile] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [converting, setConverting] = useState(false)
  const [done, setDone] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const inputRef = useRef()

  function pickFile(incoming) {
    if (!apiAvailable) return
    const f = Array.from(incoming).find(
      (f) =>
      /\.docx$/i.test(f.name) ||
        f.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    )
    if (!f) return alert('Please upload a .docx file.')
    setFile(f)
    setDone(false)
    setError('')
  }

  async function convert() {
    if (!apiAvailable) return
    setConverting(true)
    setDone(false)
    setError('')
    try {
      setProgress('Converting with LibreOffice…')
      const pdf = await convertFiles([file], 'docx-to-pdf')
      downloadBlob(pdf, file.name.replace(/\.docx$/i, '.pdf'))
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
          Converts DOCX using LibreOffice through the optional API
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
          <div className="cv-drop-icon">📝</div>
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
            disabled={!file || converting || !apiAvailable}
            onClick={convert}
          >
            {converting ? <span className="cv-spinner" /> : '⬇ Convert to PDF'}
          </button>
        </div>

        {done && <p className="cv-success">✅ PDF downloaded successfully.</p>}
      </div>
    </div>
  )
}
