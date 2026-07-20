import { useState, useRef } from 'react'
import JSZip from 'jszip'
import { jsPDF } from 'jspdf'

// Parses PPTX (which is a ZIP of XML files) and extracts slide text + images
export default function PptToPdf() {
  const [file, setFile] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [converting, setConverting] = useState(false)
  const [done, setDone] = useState(false)
  const [progress, setProgress] = useState('')
  const inputRef = useRef()

  function pickFile(files) {
    const f = Array.from(files).find((f) =>
      f.name.endsWith('.pptx') ||
      f.type === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    )
    if (!f) return alert('Please upload a .pptx file.')
    setFile(f); setDone(false)
  }

  async function convert() {
    setConverting(true); setDone(false)
    try {
      const buf = await file.arrayBuffer()
      const zip = await JSZip.loadAsync(buf)

      // Find slides
      const slideFiles = Object.keys(zip.files)
        .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
        .sort((a, b) => {
          const na = parseInt(a.match(/(\d+)/)[1])
          const nb = parseInt(b.match(/(\d+)/)[1])
          return na - nb
        })

      if (!slideFiles.length) throw new Error('No slides found in this PPTX file.')

      const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: [720, 540] })
      const W = 720, H = 540

      for (let si = 0; si < slideFiles.length; si++) {
        setProgress(`Processing slide ${si + 1} / ${slideFiles.length}…`)
        const xml = await zip.files[slideFiles[si]].async('string')

        // Extract text runs
        const texts = []
        const tReg = /<a:t[^>]*>([\s\S]*?)<\/a:t>/g
        let m
        while ((m = tReg.exec(xml)) !== null) {
          const t = m[1].replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").trim()
          if (t) texts.push(t)
        }

        // Check for title (sp with ph type="title")
        let title = ''
        const titleReg = /<p:ph\s[^>]*type="title"[\s\S]*?<a:t[^>]*>([\s\S]*?)<\/a:t>/
        const tm = titleReg.exec(xml)
        if (tm) title = tm[1].replace(/&amp;/g,'&').trim()

        // Try to find any images embedded
        const relFile = slideFiles[si].replace('slides/slide', 'slides/_rels/slide').replace('.xml', '.xml.rels')
        let imgDataUrl = null
        if (zip.files[relFile]) {
          const relsXml = await zip.files[relFile].async('string')
          const imgReg = /Target="\.\.\/media\/([^"]+)"/g
          let rm
          while ((rm = imgReg.exec(relsXml)) !== null) {
            const mediaPath = 'ppt/media/' + rm[1]
            if (zip.files[mediaPath]) {
              const imgBuf = await zip.files[mediaPath].async('uint8array')
              const ext = rm[1].split('.').pop().toLowerCase()
              const mime = ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : 'image/jpeg'
              const b64 = btoa(String.fromCharCode(...imgBuf))
              imgDataUrl = `data:${mime};base64,${b64}`
              break
            }
          }
        }

        if (si > 0) pdf.addPage([W, H], 'landscape')

        // Draw slide background
        pdf.setFillColor(255, 255, 255)
        pdf.rect(0, 0, W, H, 'F')

        // Draw image if found
        if (imgDataUrl) {
          try {
            pdf.addImage(imgDataUrl, 0, 0, W, H)
            pdf.setFillColor(0, 0, 0, 0.45)
            pdf.rect(0, 0, W, 70, 'F')
          } catch {}
        }

        // Draw slide number badge
        pdf.setFillColor(108, 99, 255)
        pdf.roundedRect(W - 52, H - 30, 44, 22, 4, 4, 'F')
        pdf.setFontSize(10); pdf.setTextColor(255, 255, 255)
        pdf.text(`${si + 1}/${slideFiles.length}`, W - 30, H - 15, { align: 'center' })

        // Draw texts
        pdf.setTextColor(imgDataUrl ? 255 : 30, imgDataUrl ? 255 : 30, imgDataUrl ? 255 : 30)

        const uniqueTexts = [...new Set(texts)]
        if (uniqueTexts.length > 0) {
          const titleText = title || uniqueTexts[0]
          pdf.setFontSize(22); pdf.setFont('helvetica', 'bold')
          const titleLines = pdf.splitTextToSize(titleText, W - 80)
          pdf.text(titleLines, 40, 50)

          pdf.setFontSize(13); pdf.setFont('helvetica', 'normal')
          let y = 110
          for (const t of uniqueTexts.slice(title ? 0 : 1)) {
            if (t === titleText) continue
            const lines = pdf.splitTextToSize('• ' + t, W - 80)
            pdf.text(lines, 40, y)
            y += lines.length * 18 + 6
            if (y > H - 50) break
          }
        } else {
          pdf.setFontSize(16); pdf.setFont('helvetica', 'italic')
          pdf.setTextColor(150, 150, 150)
          pdf.text(`Slide ${si + 1}`, W / 2, H / 2, { align: 'center' })
        }
      }

      pdf.save(file.name.replace(/\.pptx$/i, '.pdf'))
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
        <div className="cv-title">📊 PowerPoint → PDF</div>
        <div className="cv-subtitle">Convert PPTX slides to a PDF document — fully in-browser</div>
      </div>

      <div className="cv-note">
        ℹ️ Supports .pptx format. Extracts slide text, titles, and embedded images. Complex animations are not preserved.
      </div>

      <div className="cv-card">
        <div
          className={`cv-dropzone ${dragging ? 'dragging' : ''}`}
          onClick={() => inputRef.current.click()}
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); pickFile(e.dataTransfer.files) }}
        >
          <div className="cv-drop-icon">📊</div>
          <p className="cv-drop-text">Drag & drop a PPTX file here</p>
          <p className="cv-drop-sub">or click to browse (.pptx)</p>
          <input ref={inputRef} type="file" accept=".pptx" hidden onChange={(e) => pickFile(e.target.files)} />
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
            {converting ? <span className="cv-spinner" /> : '⬇ Convert to PDF'}
          </button>
        </div>

        {done && <p className="cv-success">✅ PDF downloaded successfully!</p>}
      </div>
    </div>
  )
}
