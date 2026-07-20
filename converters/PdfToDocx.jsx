import { useState, useRef } from 'react'
import { Document, Packer, Paragraph, TextRun, HeadingLevel } from 'docx'
import { saveAs } from 'file-saver'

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

export default function PdfToDocx() {
  const [file, setFile] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [converting, setConverting] = useState(false)
  const [done, setDone] = useState(false)
  const [progress, setProgress] = useState('')
  const inputRef = useRef()

  function pickFile(files) {
    const f = Array.from(files).find((f) => f.type === 'application/pdf')
    if (!f) return alert('Please upload a PDF file.')
    setFile(f); setDone(false)
  }

  async function convert() {
    setConverting(true); setDone(false)
    try {
      const lib = await loadPdfJs()
      const buf = await file.arrayBuffer()
      const pdf = await lib.getDocument({ data: buf }).promise

      const allParagraphs = []

      for (let i = 1; i <= pdf.numPages; i++) {
        setProgress(`Extracting page ${i} / ${pdf.numPages}…`)
        const page = await pdf.getPage(i)
        const content = await page.getTextContent()

        // Group items by approximate Y position (lines)
        const lineMap = {}
        for (const item of content.items) {
          if (!item.str) continue
          const y = Math.round(item.transform[5])
          if (!lineMap[y]) lineMap[y] = []
          lineMap[y].push(item)
        }

        const sortedYs = Object.keys(lineMap).map(Number).sort((a, b) => b - a)
        for (const y of sortedYs) {
          const lineItems = lineMap[y].sort((a, b) => a.transform[4] - b.transform[4])
          const lineText = lineItems.map((it) => it.str).join(' ').trim()
          if (!lineText) continue

          const fontSize = lineItems[0].height || 12
          const isBold = lineItems.some((it) => it.fontName && it.fontName.toLowerCase().includes('bold'))
          const isHeading = fontSize > 16

          allParagraphs.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: lineText,
                  bold: isBold || isHeading,
                  size: Math.round(Math.max(fontSize, 10) * 1.8),
                }),
              ],
              heading: isHeading ? HeadingLevel.HEADING_2 : undefined,
              spacing: { after: 120 },
            })
          )
        }

        // Page break between pages
        if (i < pdf.numPages) {
          allParagraphs.push(new Paragraph({ pageBreakBefore: true }))
        }
      }

      const doc = new Document({
        sections: [{ properties: {}, children: allParagraphs }],
      })

      const blob = await Packer.toBlob(doc)
      saveAs(blob, file.name.replace(/\.pdf$/i, '.docx'))
      setDone(true)
    } catch (e) {
      console.error(e)
      alert('Conversion failed: ' + e.message)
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
        ℹ️ Text extraction preserves content and basic formatting. Complex layouts (multi-column, tables) are linearized.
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
          <input ref={inputRef} type="file" accept=".pdf" hidden onChange={(e) => pickFile(e.target.files)} />
        </div>

        {file && (
          <ul className="cv-file-list">
            <li className="cv-file-item">
              <span className="cv-file-name">📎 {file.name}</span>
              <span className="cv-file-size">{(file.size / 1024).toFixed(1)} KB</span>
              <button className="cv-file-remove" onClick={() => { setFile(null); setDone(false) }}>✕</button>
            </li>
          </ul>
        )}

        {converting && progress && <p style={{ color: '#a89fff', fontSize: '0.88rem' }}>⏳ {progress}</p>}

        <div className="cv-actions">
          {file && <button className="cv-btn-clear" onClick={() => { setFile(null); setDone(false) }}>Clear</button>}
          <button className="cv-btn-convert" disabled={!file || converting} onClick={convert}>
            {converting ? <span className="cv-spinner" /> : '⬇ Convert to DOCX'}
          </button>
        </div>

        {done && <p className="cv-success">✅ DOCX downloaded successfully!</p>}
      </div>
    </div>
  )
}
