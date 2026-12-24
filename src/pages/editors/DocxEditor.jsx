import { useState, useRef, useCallback, useEffect } from 'react'
import mammoth from 'mammoth'
import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, ImageRun } from 'docx'
import { saveAs } from 'file-saver'
import './DocxEditor.css'

const FONTS = ['Arial', 'Times New Roman', 'Helvetica', 'Georgia', 'Verdana', 'Courier New', 'Tahoma', 'Trebuchet MS']
const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72]
const PAGE_HEIGHT = 1123

export default function DocxEditor() {
  const [file, setFile] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [saving, setSaving] = useState(false)
  const [pageNum, setPageNum] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const editorRef = useRef(null)
  const editorWrapRef = useRef(null)
  const inputRef = useRef(null)
  const fileInputRef = useRef(null)

  const updatePageInfo = useCallback(() => {
    const editor = editorRef.current
    const wrap = editorWrapRef.current
    if (!editor || !wrap) return

    const pageCount = Math.max(1, Math.ceil(editor.scrollHeight / PAGE_HEIGHT))
    const viewportCenter = wrap.scrollTop + wrap.clientHeight / 2
    const currentPage = Math.min(pageCount, Math.floor(viewportCenter / PAGE_HEIGHT) + 1)
    setTotalPages((previous) => previous === pageCount ? previous : pageCount)
    setPageNum((previous) => previous === currentPage ? previous : currentPage)
  }, [])

  useEffect(() => {
    const editor = editorRef.current
    const wrap = editorWrapRef.current
    if (!file || !editor || !wrap) return undefined

    const observer = new ResizeObserver(updatePageInfo)
    observer.observe(editor)
    observer.observe(wrap)
    wrap.addEventListener('scroll', updatePageInfo)
    updatePageInfo()
    return () => {
      observer.disconnect()
      wrap.removeEventListener('scroll', updatePageInfo)
    }
  }, [file, updatePageInfo])

  function goToPage(value) {
    const requestedPage = Number.parseInt(value, 10)
    if (!Number.isInteger(requestedPage) || requestedPage < 1 || requestedPage > totalPages) return
    setPageNum(requestedPage)
    editorWrapRef.current?.scrollTo({
      top: (requestedPage - 1) * PAGE_HEIGHT,
      behavior: 'smooth',
    })
  }

  // Format state (for toolbar display)
  const [fmt, setFmt] = useState({ bold: false, italic: false, underline: false, align: 'left', font: 'Arial', size: 12 })

  function updateFmt() {
    const sel = window.getSelection()
    if (!sel || !sel.rangeCount) return
    setFmt({
      bold: document.queryCommandState('bold'),
      italic: document.queryCommandState('italic'),
      underline: document.queryCommandState('underline'),
      align: document.queryCommandValue('justifyLeft') === 'true' ? 'left'
        : document.queryCommandValue('justifyCenter') === 'true' ? 'center'
        : document.queryCommandValue('justifyRight') === 'true' ? 'right'
        : document.queryCommandValue('justifyFull') === 'true' ? 'justify' : 'left',
      font: document.queryCommandValue('fontName').replace(/['"]/g, '') || 'Arial',
      size: parseInt(document.queryCommandValue('fontSize')) || 3,
    })
  }

  async function loadDocx(f) {
    setFile(f)
    setPageNum(1)
    setTotalPages(1)
    const buf = await f.arrayBuffer()
    const result = await mammoth.convertToHtml({ arrayBuffer: buf })
    if (editorRef.current) {
      editorRef.current.innerHTML = result.value || '<p>Empty document</p>'
      requestAnimationFrame(updatePageInfo)
    }
  }

  function pickFile(files) {
    const f = Array.from(files).find((f) => f.name.endsWith('.docx'))
    if (!f) return alert('Please upload a .docx file.')
    loadDocx(f)
  }

  function newDoc() {
    setFile({ name: 'untitled.docx' })
    setPageNum(1)
    setTotalPages(1)
    if (editorRef.current) {
      editorRef.current.innerHTML = '<p><br></p>'
      requestAnimationFrame(updatePageInfo)
    }
  }

  function exec(cmd, value = null) {
    editorRef.current?.focus()
    document.execCommand(cmd, false, value)
    updateFmt()
  }

  function setFont(font) { exec('fontName', font) }
  function setSize(size) { exec('fontSize', size) }

  function insertHr() { exec('insertHorizontalRule') }

  function insertImage() {
    const inp = document.createElement('input')
    inp.type = 'file'; inp.accept = 'image/*'
    inp.onchange = (e) => {
      const f = e.target.files[0]; if (!f) return
      const reader = new FileReader()
      reader.onload = (ev) => exec('insertImage', ev.target.result)
      reader.readAsDataURL(f)
    }
    inp.click()
  }

  function insertLink() {
    const url = prompt('Enter URL:')
    if (url) exec('createLink', url)
  }

  function insertTable() {
    const rows = parseInt(prompt('Rows:', 3)) || 3
    const cols = parseInt(prompt('Columns:', 3)) || 3
    let html = '<table style="border-collapse:collapse;width:100%;margin:8px 0">'
    for (let r = 0; r < rows; r++) {
      html += '<tr>'
      for (let c = 0; c < cols; c++) {
        html += '<td style="border:1px solid #ccc;padding:6px 10px;min-width:60px"> </td>'
      }
      html += '</tr>'
    }
    html += '</table><p><br></p>'
    exec('insertHTML', html)
  }

  // ── Export as DOCX ──
  async function exportDocx() {
    if (!editorRef.current) return
    setSaving(true)
    try {
      const html = editorRef.current.innerHTML
      const parser = new DOMParser()
      const parsed = parser.parseFromString(html, 'text/html')
      const elements = Array.from(parsed.body.childNodes)

      const children = []

      function nodeToRuns(node) {
        const runs = []
        if (node.nodeType === Node.TEXT_NODE) {
          const text = node.textContent
          if (text.trim()) runs.push(new TextRun({ text }))
        } else if (node.nodeName === 'STRONG' || node.nodeName === 'B') {
          for (const child of node.childNodes) {
            for (const r of nodeToRuns(child)) runs.push(new TextRun({ ...r, bold: true }))
          }
        } else if (node.nodeName === 'EM' || node.nodeName === 'I') {
          for (const child of node.childNodes) {
            for (const r of nodeToRuns(child)) runs.push(new TextRun({ ...r, italics: true }))
          }
        } else if (node.nodeName === 'U') {
          for (const child of node.childNodes) {
            for (const r of nodeToRuns(child)) runs.push(new TextRun({ ...r, underline: {} }))
          }
        } else if (node.nodeName === 'SPAN') {
          const style = node.style || {}
          const bold = style.fontWeight === 'bold' || parseInt(style.fontWeight) >= 700
          const italic = style.fontStyle === 'italic'
          const underline = style.textDecoration?.includes('underline')
          const size = style.fontSize ? parseInt(style.fontSize) * 2 : undefined
          const color = style.color ? style.color.replace('#','') : undefined
          for (const child of node.childNodes) {
            for (const r of nodeToRuns(child)) {
              runs.push(new TextRun({
                text: r.text || r._F || '',
                bold: bold || r.bold,
                italics: italic || r.italics,
                underline: underline ? {} : r.underline,
                size: size || r.size,
                color: color || r.color,
              }))
            }
          }
        } else {
          for (const child of node.childNodes) runs.push(...nodeToRuns(child))
        }
        return runs
      }

      for (const el of elements) {
        const tag = el.nodeName
        if (tag === 'H1' || tag === 'H2' || tag === 'H3') {
          const lvl = tag === 'H1' ? HeadingLevel.HEADING_1 : tag === 'H2' ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3
          children.push(new Paragraph({ heading: lvl, children: nodeToRuns(el) }))
        } else if (tag === 'UL') {
          for (const li of el.querySelectorAll('li')) {
            children.push(new Paragraph({ bullet: { level: 0 }, children: nodeToRuns(li) }))
          }
        } else if (tag === 'OL') {
          let n = 1
          for (const li of el.querySelectorAll('li')) {
            children.push(new Paragraph({ numbering: { reference: 'default-numbering', level: 0 }, children: nodeToRuns(li) }))
            n++
          }
        } else if (tag === 'HR') {
          children.push(new Paragraph({ border: { bottom: { color: '999999', space: 1, style: 'single', size: 6 } }, children: [] }))
        } else if (tag === 'TABLE') {
          // Simplified table — just extract text row by row
          for (const row of el.querySelectorAll('tr')) {
            const cells = Array.from(row.querySelectorAll('td,th'))
            const text = cells.map((c) => c.innerText || c.textContent).join(' | ')
            children.push(new Paragraph({ children: [new TextRun({ text })] }))
          }
        } else {
          const runs = nodeToRuns(el)
          if (runs.length) children.push(new Paragraph({ children: runs, spacing: { after: 120 } }))
          else children.push(new Paragraph({ children: [new TextRun({ text: '' })], spacing: { after: 120 } }))
        }
      }

      const doc = new Document({
        numbering: {
          config: [{ reference: 'default-numbering', levels: [{ level: 0, format: 'decimal', text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 260 } } } }] }],
        },
        sections: [{ properties: {}, children }],
      })

      const blob = await Packer.toBlob(doc)
      saveAs(blob, file?.name || 'document.docx')
    } catch (e) {
      console.error(e)
      alert('Export failed: ' + e.message)
    } finally {
      setSaving(false)
    }
  }

  // ── Export as PDF ──
  async function exportPdf() {
    setSaving(true)
    try {
      const { jsPDF } = await import('jspdf')
      const content = editorRef.current?.innerText || ''
      const pdf = new jsPDF({ unit: 'pt', format: 'a4' })
      const W = pdf.internal.pageSize.getWidth()
      const H = pdf.internal.pageSize.getHeight()
      const margin = 50
      pdf.setFontSize(12)
      pdf.setFont('helvetica')
      const lines = pdf.splitTextToSize(content, W - margin * 2)
      let y = margin + 20
      for (const line of lines) {
        if (y + 16 > H - margin) { pdf.addPage(); y = margin + 20 }
        pdf.text(line, margin, y); y += 18
      }
      pdf.save((file?.name || 'document').replace(/\.docx$/i, '') + '.pdf')
    } catch (e) {
      alert('Export failed: ' + e.message)
    } finally {
      setSaving(false)
    }
  }

  if (!file) {
    return (
      <div className="cv-wrap">
        <div>
          <div className="cv-title">📄 DOCX Editor</div>
          <div className="cv-subtitle">Full rich-text Word document editor — edit, format, and export</div>
        </div>
        <div className="cv-card">
          <div
            className={`cv-dropzone ${dragging ? 'dragging' : ''}`}
            onClick={() => fileInputRef.current.click()}
            onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); pickFile(e.dataTransfer.files) }}
          >
            <div className="cv-drop-icon">📄</div>
            <p className="cv-drop-text">Open a DOCX to edit</p>
            <p className="cv-drop-sub">Drag & drop or click to browse</p>
            <input ref={fileInputRef} type="file" accept=".docx" hidden onChange={(e) => { pickFile(e.target.files); e.target.value = '' }} />
          </div>
          <div style={{ textAlign: 'center' }}>
            <button className="cv-btn-convert" onClick={newDoc} style={{ margin: '0 auto' }}>📝 Create New Document</button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="dxe-root">
      {/* ── Top bar ── */}
      <div className="dxe-topbar">
        <div className="dxe-topbar-left">
          <button className="pde-file-btn" onClick={() => setFile(null)}>📂 Change File</button>
          <span className="pde-filename">{file.name}</span>
        </div>
        <div className="dxe-topbar-center" aria-label="Document page navigation">
          <button
            className="dxe-page-nav-btn"
            aria-label="Previous page"
            disabled={pageNum <= 1}
            onClick={() => goToPage(pageNum - 1)}
          >‹</button>
          <label className="dxe-page-label">
            <input
              className="dxe-page-input"
              type="number"
              min={1}
              max={totalPages}
              aria-label="Current page"
              value={pageNum}
              onChange={(event) => goToPage(event.target.value)}
            />
            <span> / {totalPages}</span>
          </label>
          <button
            className="dxe-page-nav-btn"
            aria-label="Next page"
            disabled={pageNum >= totalPages}
            onClick={() => goToPage(pageNum + 1)}
          >›</button>
        </div>
        <div className="dxe-topbar-right">
          <button className="dxe-export-btn secondary" onClick={exportPdf} disabled={saving}>⬇ Save as PDF</button>
          <button className="dxe-export-btn" onClick={exportDocx} disabled={saving}>
            {saving ? <span className="cv-spinner" style={{ width:16, height:16 }} /> : '⬇ Save as DOCX'}
          </button>
        </div>
      </div>

      {/* ── Toolbar ── */}
      <div className="dxe-toolbar">
        {/* History */}
        <button className="dxe-tbtn" title="Undo" onClick={() => exec('undo')}>↩</button>
        <button className="dxe-tbtn" title="Redo" onClick={() => exec('redo')}>↪</button>
        <div className="dxe-sep" />

        {/* Font */}
        <select className="dxe-select" title="Font Family" onChange={(e) => setFont(e.target.value)}>
          {FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <select className="dxe-select sm" title="Font Size" onChange={(e) => setSize(e.target.value)}>
          {FONT_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <div className="dxe-sep" />

        {/* Style */}
        <button className={`dxe-tbtn ${fmt.bold ? 'active' : ''}`} onClick={() => exec('bold')} title="Bold"><b>B</b></button>
        <button className={`dxe-tbtn ${fmt.italic ? 'active' : ''}`} onClick={() => exec('italic')} title="Italic"><i>I</i></button>
        <button className={`dxe-tbtn ${fmt.underline ? 'active' : ''}`} onClick={() => exec('underline')} title="Underline"><u>U</u></button>
        <button className="dxe-tbtn" onClick={() => exec('strikeThrough')} title="Strikethrough"><s>S</s></button>
        <div className="dxe-sep" />

        {/* Heading */}
        <button className="dxe-tbtn" onClick={() => exec('formatBlock', 'h1')} title="Heading 1">H1</button>
        <button className="dxe-tbtn" onClick={() => exec('formatBlock', 'h2')} title="Heading 2">H2</button>
        <button className="dxe-tbtn" onClick={() => exec('formatBlock', 'h3')} title="Heading 3">H3</button>
        <button className="dxe-tbtn" onClick={() => exec('formatBlock', 'p')} title="Normal text">¶</button>
        <div className="dxe-sep" />

        {/* Alignment */}
        <button className={`dxe-tbtn`} onClick={() => exec('justifyLeft')} title="Align Left">⬛L</button>
        <button className={`dxe-tbtn`} onClick={() => exec('justifyCenter')} title="Center">⬛C</button>
        <button className={`dxe-tbtn`} onClick={() => exec('justifyRight')} title="Align Right">⬛R</button>
        <button className={`dxe-tbtn`} onClick={() => exec('justifyFull')} title="Justify">⬛J</button>
        <div className="dxe-sep" />

        {/* Lists */}
        <button className="dxe-tbtn" onClick={() => exec('insertUnorderedList')} title="Bullet List">• ≡</button>
        <button className="dxe-tbtn" onClick={() => exec('insertOrderedList')} title="Numbered List">1 ≡</button>
        <button className="dxe-tbtn" onClick={() => exec('indent')} title="Indent">→</button>
        <button className="dxe-tbtn" onClick={() => exec('outdent')} title="Outdent">←</button>
        <div className="dxe-sep" />

        {/* Color */}
        <div className="dxe-color-wrap" title="Text Color">
          <span>A</span>
          <input type="color" className="dxe-color-pick" defaultValue="#000000"
            onChange={(e) => exec('foreColor', e.target.value)} />
        </div>
        <div className="dxe-color-wrap highlight" title="Highlight">
          <span>H</span>
          <input type="color" className="dxe-color-pick" defaultValue="#ffff00"
            onChange={(e) => exec('hiliteColor', e.target.value)} />
        </div>
        <div className="dxe-sep" />

        {/* Insert */}
        <button className="dxe-tbtn" onClick={insertLink} title="Insert Link">🔗</button>
        <button className="dxe-tbtn" onClick={insertImage} title="Insert Image">🖼</button>
        <button className="dxe-tbtn" onClick={insertTable} title="Insert Table">⊞</button>
        <button className="dxe-tbtn" onClick={insertHr} title="Horizontal Rule">—</button>

        <div style={{ flex: 1 }} />
        <button className="dxe-tbtn danger" onClick={() => {
          if (confirm('Clear all content?')) { if (editorRef.current) editorRef.current.innerHTML = '<p><br></p>' }
        }} title="Clear">🗑</button>
      </div>

      {/* ── Editor ── */}
      <div className="dxe-editor-wrap" ref={editorWrapRef}>
        <div className="dxe-page-shadow">
          <div
            ref={editorRef}
            className="dxe-editor"
            contentEditable
            suppressContentEditableWarning
            onKeyUp={updateFmt}
            onMouseUp={updateFmt}
            onInput={() => {
              updateFmt()
              updatePageInfo()
            }}
            spellCheck
          />
        </div>
      </div>
    </div>
  )
}
