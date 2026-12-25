import { useRef, useState } from 'react'
import JSZip from 'jszip'
import { saveAs } from 'file-saver'
import { renderAsync } from 'docx-preview'
import './DocxToPdf.css'

const MAX_DOCX_BYTES = 100 * 1024 * 1024
const OOXML_DOCUMENT_NAMESPACE = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

async function validateDocx(file) {
  if (!file || file.size === 0) throw new Error('The selected DOCX file is empty.')
  if (file.size > MAX_DOCX_BYTES) throw new Error('DOCX files are limited to 100 MB.')

  const bytes = await file.arrayBuffer()
  const signature = new Uint8Array(bytes, 0, Math.min(8, bytes.byteLength))
  if (signature[0] === 0xd0 && signature[1] === 0xcf && signature[2] === 0x11 && signature[3] === 0xe0) {
    throw new Error('This DOCX is password-protected or encrypted. Save an unencrypted copy in Word, then try again.')
  }
  if (signature[0] !== 0x50 || signature[1] !== 0x4b) {
    throw new Error('This file is not a valid DOCX OOXML package.')
  }

  let archive
  try {
    archive = await JSZip.loadAsync(bytes, { checkCRC32: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (/encrypt|password/i.test(message)) {
      throw new Error('This DOCX is password-protected or encrypted. Save an unencrypted copy in Word, then try again.')
    }
    throw new Error('This DOCX is corrupt or incomplete. Check the file and try again.')
  }

  const contentTypesFile = archive.file('[Content_Types].xml')
  const documentFile = archive.file('word/document.xml')
  if (!contentTypesFile || !documentFile) {
    throw new Error('This file is not a valid DOCX document. Required OOXML parts are missing.')
  }
  const [contentTypesXml, documentXml] = await Promise.all([
    contentTypesFile.async('text'),
    documentFile.async('text'),
  ])
  const parser = new DOMParser()
  const contentTypes = parser.parseFromString(contentTypesXml, 'application/xml')
  const document = parser.parseFromString(documentXml, 'application/xml')
  if (
    contentTypes.querySelector('parsererror')
    || document.querySelector('parsererror')
    || contentTypes.documentElement.localName !== 'Types'
    || document.documentElement.localName !== 'document'
    || document.documentElement.namespaceURI !== OOXML_DOCUMENT_NAMESPACE
  ) {
    throw new Error('This DOCX is corrupt or contains invalid OOXML content.')
  }
  return file
}

function pdfFilename(file) {
  return `${file.name.replace(/\.docx$/i, '') || 'document'}.pdf`
}

export default function DocxToPdf() {
  const [file, setFile] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const inputRef = useRef(null)
  const previewRef = useRef(null)
  const stylesRef = useRef(null)

  async function pickFile(incoming) {
    if (processing) return
    const selected = Array.from(incoming).find((item) => /\.docx$/i.test(item.name))
    if (!selected) {
      setError('Choose a .docx file to continue.')
      return
    }
    setFile(selected)
    setProcessing(true)
    setReady(false)
    setError('')
    setStatus('Validating and rendering the document locally…')
    if (previewRef.current) previewRef.current.replaceChildren()
    if (stylesRef.current) stylesRef.current.replaceChildren()

    try {
      await validateDocx(selected)
      if (!previewRef.current || !stylesRef.current) throw new Error('The document preview could not be initialized.')
      await renderAsync(selected, previewRef.current, stylesRef.current, {
        className: 'docx-preview',
        inWrapper: true,
        hideWrapperOnPrint: true,
        ignoreHeight: true,
        breakPages: true,
        ignoreLastRenderedPageBreak: false,
        useBase64URL: true,
      })
      setReady(true)
      setStatus('Document rendered locally. Your file was not uploaded.')
    } catch (renderError) {
      console.error('[converter:docx-to-pdf]', renderError)
      setError(renderError instanceof Error
        ? renderError.message
        : 'This DOCX could not be rendered. It may be corrupt or password-protected.')
      setStatus('')
    } finally {
      setProcessing(false)
    }
  }

  async function downloadPdf() {
    const pages = Array.from(previewRef.current?.querySelectorAll('section.docx-preview') || [])
    if (!pages.length) {
      setError('Render a DOCX document before exporting it to PDF.')
      return
    }
    setProcessing(true)
    setError('')
    setStatus('Preparing your PDF locally…')
    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import('html2canvas'),
        import('jspdf'),
      ])
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true })
      const pageWidthMm = 210
      const pageHeightMm = 297
      let outputPageCount = 0

      for (const page of pages) {
        const canvas = await html2canvas(page, {
          backgroundColor: '#ffffff',
          scale: Math.min(2, 3200 / Math.max(1, page.scrollWidth)),
          useCORS: true,
          logging: false,
        })
        const sliceHeight = Math.max(1, Math.floor(canvas.width * pageHeightMm / pageWidthMm))
        for (let offset = 0; offset < canvas.height; offset += sliceHeight) {
          const height = Math.min(sliceHeight, canvas.height - offset)
          const slice = document.createElement('canvas')
          slice.width = canvas.width
          slice.height = height
          const context = slice.getContext('2d')
          if (!context) throw new Error('This browser could not prepare a PDF page image.')
          context.fillStyle = '#ffffff'
          context.fillRect(0, 0, slice.width, slice.height)
          context.drawImage(canvas, 0, offset, canvas.width, height, 0, 0, canvas.width, height)
          if (outputPageCount > 0) pdf.addPage('a4', 'portrait')
          const renderedHeightMm = Math.min(pageHeightMm, height * pageWidthMm / canvas.width)
          pdf.addImage(slice.toDataURL('image/jpeg', 0.96), 'JPEG', 0, 0, pageWidthMm, renderedHeightMm)
          outputPageCount += 1
          slice.width = 0
          slice.height = 0
        }
        canvas.width = 0
        canvas.height = 0
      }
      saveAs(pdf.output('blob'), pdfFilename(file))
      setStatus('PDF downloaded. Your document was processed locally.')
    } catch (exportError) {
      console.error('[converter:docx-to-pdf-export]', exportError)
      setError(exportError instanceof Error ? `PDF export failed: ${exportError.message}` : 'PDF export failed. Please try again.')
      setStatus('')
    } finally {
      setProcessing(false)
    }
  }

  function printPdf() {
    if (!ready) return
    const previousTitle = document.title
    document.title = pdfFilename(file).replace(/\.pdf$/i, '')
    window.addEventListener('afterprint', () => {
      document.title = previousTitle
    }, { once: true })
    window.print()
  }

  function clearFile() {
    if (processing) return
    setFile(null)
    setReady(false)
    setError('')
    setStatus('')
    previewRef.current?.replaceChildren()
    stylesRef.current?.replaceChildren()
  }

  return (
    <div className="cv-wrap docx-to-pdf">
      <header>
        <div className="cv-title">📝 DOCX → PDF</div>
        <div className="cv-subtitle">Render and export Word documents in your browser. Your file is never uploaded.</div>
      </header>

      <p className="cv-note">
        Complex Word effects (floating shapes, macros, and custom system fonts) may differ slightly from Microsoft Word.
      </p>

      <div className="cv-card">
        <div
          className={`cv-dropzone ${dragging ? 'dragging' : ''}`}
          onClick={() => !processing && inputRef.current?.click()}
          onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault()
            setDragging(false)
            void pickFile(event.dataTransfer.files)
          }}
        >
          <div className="cv-drop-icon">📝</div>
          <p className="cv-drop-text">Drag &amp; drop a DOCX file here</p>
          <p className="cv-drop-sub">or click to browse</p>
          <input
            ref={inputRef}
            id="docx-to-pdf-file"
            type="file"
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            hidden
            disabled={processing}
            onChange={(event) => {
              void pickFile(event.target.files || [])
              event.target.value = ''
            }}
          />
        </div>

        {file && (
          <ul className="cv-file-list" aria-label="Selected DOCX file">
            <li className="cv-file-item">
              <span className="cv-file-name">📎 {file.name}</span>
              <span className="cv-file-size">{(file.size / 1024).toFixed(1)} KB</span>
              <button type="button" className="cv-file-remove" disabled={processing} onClick={clearFile}>✕</button>
            </li>
          </ul>
        )}

        <div className="cv-actions">
          {file && <button type="button" className="cv-btn-clear" disabled={processing} onClick={clearFile}>Clear</button>}
          <button type="button" className="cv-btn-convert" disabled={!ready || processing} onClick={downloadPdf}>
            {processing ? <span className="cv-spinner" /> : '⬇ Download PDF'}
          </button>
          <button type="button" className="cv-btn-clear docx-print-button" disabled={!ready || processing} onClick={printPdf}>
            Print to PDF
          </button>
        </div>

        {processing && status && <p role="status">{status}</p>}
        {error && <p className="cv-error" role="alert">{error}</p>}
        {!processing && status && <p className="cv-success" role="status">{status}</p>}

        <div className="docx-preview-shell">
          <div ref={stylesRef} className="docx-preview-style-container" />
          <div ref={previewRef} className="docx-preview-container" aria-label="DOCX document preview" />
        </div>
      </div>
    </div>
  )
}
