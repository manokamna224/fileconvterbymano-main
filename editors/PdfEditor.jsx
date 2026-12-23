import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import './PdfEditor.css'
import { applyPdfTextEdits, extractPdfText } from '../conversionApi'
import { auth } from '../firebase'
import { useApiAvailability } from '../apiAvailability'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

function loadPdfJs() {
  return Promise.resolve(pdfjsLib)
}

async function extractPdfTextLocally(doc, pdfjsLib) {
  const items = []
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
    const page = await doc.getPage(pageNumber)
    if (page.rotate % 360 !== 0) continue
    const viewport = page.getViewport({ scale: 1 })
    const content = await page.getTextContent()
    for (const [index, item] of content.items.entries()) {
      if (!('str' in item) || !item.str.trim()) continue
      const transform = pdfjsLib.Util.transform(viewport.transform, item.transform)
      if (Math.abs(transform[1]) > 0.02 || transform[0] < 0) continue

      const style = content.styles[item.fontName] || {}
      const fontSize = Math.hypot(transform[2], transform[3])
      const ascent = style.ascent ?? 0.8
      const descent = style.descent ?? -0.2
      const baseline = transform[5]
      const height = Math.max(fontSize, Math.abs(item.height || 0))
      const top = baseline - height * ascent
      const bottom = baseline - height * descent
      items.push({
        id: `local:${pageNumber}:${index}`,
        page: pageNumber,
        text: item.str,
        bbox: [transform[4], top, transform[4] + Math.abs(item.width), bottom],
        origin: [transform[4], baseline],
        font: style.fontFamily || 'Helvetica',
        size: fontSize,
        color: '#000000',
        bold: false,
        italic: false,
      })
    }
  }
  return items
}

/* ── helpers ── */
function hexToRgb01(hex) {
  const h = hex.replace('#', '')
  return {
    r: parseInt(h.slice(0, 2), 16) / 255,
    g: parseInt(h.slice(2, 4), 16) / 255,
    b: parseInt(h.slice(4, 6), 16) / 255,
  }
}

const HIGHLIGHT_COLORS = ['#FFFF00', '#00FF00', '#FF69B4', '#00BFFF', '#FFA500']
const PEN_COLORS = ['#E53935', '#1E88E5', '#43A047', '#FB8C00', '#8E24AA', '#000000', '#ffffff']
const TEXT_COLORS = ['#000000', '#E53935', '#1E88E5', '#43A047', '#FB8C00', '#8E24AA', '#ffffff']
const FONTS = ['Helvetica', 'Times New Roman', 'Arial', 'Courier New', 'Georgia']
const FONT_SIZES = [8, 10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72]

function getEditorFont(fontName) {
  if (/courier|mono/i.test(fontName)) return 'Courier New'
  if (/times|serif/i.test(fontName)) return 'Times New Roman'
  return 'Arial'
}

function measureTextWidth(text, fontSize, fontName, bold, italic) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) return fontSize * Math.max(text.length, 1)
  context.font = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${fontSize}px ${getEditorFont(fontName)}`
  return context.measureText(text || ' ').width
}

/* ── Upload screen ── */
function UploadScreen({ onFile }) {
  const [drag, setDrag] = useState(false)
  const ref = useRef()
  function pick(files) {
    const f = Array.from(files).find((f) => f.type === 'application/pdf')
    if (!f) return alert('Please select a PDF file.')
    onFile(f)
  }
  return (
    <div className="cv-wrap">
      <div>
        <div className="cv-title">✏️ PDF Editor</div>
        <div className="cv-subtitle">Edit detected PDF text, annotate, draw, add images, and export</div>
      </div>
      <div className="cv-card">
        <div
          className={`cv-dropzone ${drag ? 'dragging' : ''}`}
          onClick={() => ref.current.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files) }}
        >
          <div className="cv-drop-icon">📄</div>
          <p className="cv-drop-text">Click or drag a PDF here to start editing</p>
          <p className="cv-drop-sub">PDF text editing uses your conversion server when available, with a browser fallback</p>
          <input ref={ref} type="file" accept=".pdf" hidden onChange={(e) => { pick(e.target.files); e.target.value = '' }} />
        </div>
        <div className="cv-note">
          ✨ Click a detected text line to replace it. Scanned pages require OCR.
        </div>
      </div>
    </div>
  )
}

/* ══════════════════════════════════════════════
   MAIN EDITOR
══════════════════════════════════════════════ */
export default function PdfEditor() {
  const { apiAvailable } = useApiAvailability()
  const [pdfFile, setPdfFile] = useState(null)
  const [pdfDoc, setPdfDoc] = useState(null)   // pdfjs doc
  const [totalPages, setTotalPages] = useState(0)
  const [pageNum, setPageNum] = useState(1)
  const [zoom, setZoom] = useState(1.4)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [statusMsg, setStatusMsg] = useState('')
  const [pdfTextItems, setPdfTextItems] = useState([])
  const [pdfTextNotice, setPdfTextNotice] = useState('')

  /* tool: 'select' | 'text' | 'highlight' | 'pen' | 'rect' | 'ellipse' | 'line' | 'image' | 'sign' */
  const [tool, setTool] = useState('select')

  /* per-tool options */
  const [penColor, setPenColor] = useState('#E53935')
  const [penWidth, setPenWidth] = useState(3)
  const [hlColor, setHlColor] = useState('#FFFF00')
  const [shapeColor, setShapeColor] = useState('#E53935')
  const [shapeFill, setShapeFill] = useState(false)
  const [shapeWidth, setShapeWidth] = useState(2)
  const [txtColor, setTxtColor] = useState('#000000')
  const [txtFont, setTxtFont] = useState('Helvetica')
  const [txtSize, setTxtSize] = useState(16)
  const [txtBold, setTxtBold] = useState(false)
  const [txtItalic, setTxtItalic] = useState(false)

  /* annotations: { [pageNum]: Annotation[] }
     Annotation = { id, type, page, ...props } */
  const [annMap, setAnnMap] = useState({})   // committed
  const [history, setHistory] = useState([]) // undo stack
  const [redoStack, setRedoStack] = useState([])

  /* selection & drag */
  const [selId, setSelId] = useState(null)
  const dragRef = useRef(null) // { id, ox, oy, annSnapshot }
  const resizeRef = useRef(null)

  /* inline text editing */
  const [editingId, setEditingId] = useState(null)
  const editingSnapshotRef = useRef(null)

  /* drawing state */
  const isDrawing = useRef(false)
  const drawStart = useRef(null)
  const liveStroke = useRef([])
  const liveAnn = useRef(null) // preview annotation while drawing

  /* canvas refs */
  const canvasRef = useRef(null)   // pdf page
  const overlayRef = useRef(null)  // annotations
  const wrapRef = useRef(null)

  /* signature pad */
  const [showSignPad, setShowSignPad] = useState(false)
  const signRef = useRef(null)
  const signDrawing = useRef(false)

  /* thumbnail strip */
  const [thumbs, setThumbs] = useState([]) // data-urls

  /* ── load PDF ── */
  async function openPdf(file) {
    setLoading(true)
    setStatusMsg('Loading PDF…')
    try {
      const lib = await loadPdfJs()
      const buf = await file.arrayBuffer()
      const doc = await lib.getDocument({ data: buf }).promise
      setPdfDoc(doc)
      setTotalPages(doc.numPages)
      setPageNum(1)
      setAnnMap({})
      setHistory([])
      setRedoStack([])
      setSelId(null)
      setPdfTextItems([])
      setPdfTextNotice('')
      setPdfFile(file)
      if (auth.currentUser && apiAvailable) {
        try {
          const items = await extractPdfText(file)
          setPdfTextItems(items)
          if (!items.length) setPdfTextNotice('No selectable text was found. Scanned pages require OCR before their text can be edited.')
        } catch (apiError) {
          console.error(apiError)
          try {
            const items = await extractPdfTextLocally(doc, lib)
            setPdfTextItems(items)
            setPdfTextNotice(items.length
              ? `Text service unavailable: ${apiError.message}. Browser-based text editing is active; replacements may use a white background and a substitute font.`
              : `Text service unavailable: ${apiError.message}. No selectable text was found; scanned pages require OCR.`)
          } catch (fallbackError) {
            console.error(fallbackError)
            setPdfTextNotice(`Text detection failed: ${apiError.message}. Browser fallback failed: ${fallbackError.message}`)
          }
        }
      } else {
        try {
          const items = await extractPdfTextLocally(doc, lib)
          setPdfTextItems(items)
          if (!items.length) setPdfTextNotice('No selectable text was found. Scanned pages require OCR before their text can be edited.')
        } catch (localError) {
          console.error(localError)
          setPdfTextNotice(`Local text detection failed: ${localError.message}`)
        }
      }
      // build thumbnails
      buildThumbs(doc, doc.numPages)
    } catch (e) {
      alert('Failed to load PDF: ' + e.message)
    } finally {
      setLoading(false)
      setStatusMsg('')
    }
  }

  async function buildThumbs(doc, n) {
    const t = []
    for (let i = 1; i <= Math.min(n, 50); i++) {
      const page = await doc.getPage(i)
      const vp = page.getViewport({ scale: 0.18 })
      const c = document.createElement('canvas')
      c.width = vp.width; c.height = vp.height
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise
      t.push(c.toDataURL('image/jpeg', 0.7))
    }
    setThumbs(t)
  }

  /* ── render page ── */
  const renderPage = useCallback(async () => {
    if (!pdfDoc || !canvasRef.current) return
    const page = await pdfDoc.getPage(pageNum)
    const vp = page.getViewport({ scale: zoom })
    const canvas = canvasRef.current
    canvas.width = vp.width
    canvas.height = vp.height
    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: ctx, viewport: vp }).promise
  }, [pdfDoc, pageNum, zoom])

  useEffect(() => { renderPage() }, [renderPage])
  useEffect(() => { drawOverlay() }, [annMap, pageNum, selId, zoom, editingId])

  /* ── annotation helpers ── */
  function getAnns(pg = pageNum) { return annMap[pg] || [] }
  const textItemsForPage = useMemo(
    () => pdfTextItems.filter((item) => item.page === pageNum),
    [pdfTextItems, pageNum],
  )

  function pushHistory(map) {
    setHistory((h) => [...h, map])
    setRedoStack([])
  }

  function commitAnn(ann) {
    setAnnMap((prev) => {
      const next = { ...prev, [ann.page]: [...(prev[ann.page] || []), ann] }
      pushHistory(prev)
      return next
    })
  }

  function updateAnn(id, updates) {
    setAnnMap((prev) => {
      let next = { ...prev }
      for (const pg of Object.keys(next)) {
        next[pg] = next[pg].map((a) => (a.id === id ? { ...a, ...updates } : a))
      }
      return next
    })
  }

  function startTextEditing(ann) {
    editingSnapshotRef.current = { map: annMap, id: ann.id, text: ann.text }
    setSelId(ann.id)
    setEditingId(ann.id)
  }

  function finishTextEditing(cancel = false) {
    const snapshot = editingSnapshotRef.current
    if (!snapshot) return
    if (cancel) {
      setAnnMap(snapshot.map)
    } else {
      const current = Object.values(annMap).flat().find((ann) => ann.id === snapshot.id)
      if (current && current.text !== snapshot.text) {
        setHistory((items) => [...items, snapshot.map])
        setRedoStack([])
      }
    }
    editingSnapshotRef.current = null
    setEditingId(null)
  }

  function beginPdfTextEdit(item) {
    const existing = Object.values(annMap).flat().find(
      (ann) => ann.type === 'pdfText' && ann.sourceId === item.id,
    )
    if (existing) {
      startTextEditing(existing)
      return
    }

    const ann = {
      id: uid(),
      type: 'pdfText',
      page: item.page,
      sourceId: item.id,
      originalText: item.text,
      text: item.text,
      bbox: item.bbox,
      origin: item.origin,
      font: item.font,
      size: item.size,
      color: item.color,
      bold: item.bold,
      italic: item.italic,
      opacity: 1,
    }
    const nextMap = { ...annMap, [item.page]: [...(annMap[item.page] || []), ann] }
    commitAnn(ann)
    editingSnapshotRef.current = { map: nextMap, id: ann.id, text: ann.text }
    setSelId(ann.id)
    setEditingId(ann.id)
  }

  function deleteAnn(id) {
    setAnnMap((prev) => {
      pushHistory(prev)
      const next = {}
      for (const pg of Object.keys(prev)) {
        next[pg] = prev[pg].filter((a) => a.id !== id)
      }
      return next
    })
    setSelId(null)
  }

  function undo() {
    if (!history.length) return
    const prev = history[history.length - 1]
    setRedoStack((r) => [...r, annMap])
    setAnnMap(prev)
    setHistory((h) => h.slice(0, -1))
    setSelId(null)
  }

  function redo() {
    if (!redoStack.length) return
    const next = redoStack[redoStack.length - 1]
    setHistory((h) => [...h, annMap])
    setAnnMap(next)
    setRedoStack((r) => r.slice(0, -1))
  }

  function uid() { return Math.random().toString(36).slice(2) }

  /* ── coordinate helpers ── */
  function getCanvasPos(e) {
    const rect = overlayRef.current.getBoundingClientRect()
    const sx = overlayRef.current.width / rect.width
    const sy = overlayRef.current.height / rect.height
    const cx = e.clientX ?? (e.touches?.[0]?.clientX)
    const cy = e.clientY ?? (e.touches?.[0]?.clientY)
    return [(cx - rect.left) * sx, (cy - rect.top) * sy]
  }

  /* hit-test: returns annotation id or null */
  function hitTest(x, y) {
    const anns = getAnns()
    for (let i = anns.length - 1; i >= 0; i--) {
      const b = bounds(anns[i])
      if (b && x >= b.x - 6 && x <= b.x + b.w + 6 && y >= b.y - 6 && y <= b.y + b.h + 6)
        return anns[i].id
    }
    return null
  }

  function bounds(a) {
    if (!a) return null
    if (a.type === 'pdfText') {
      const [x0, y0, x1, y1] = a.bbox
      return { x: x0 * zoom, y: y0 * zoom, w: (x1 - x0) * zoom, h: (y1 - y0) * zoom }
    }
    if (a.type === 'text') {
      const W = (a.text?.length || 1) * a.size * 0.6
      const H = a.size * 1.4
      return { x: a.x, y: a.y - a.size, w: Math.max(W, 40), h: H }
    }
    if (a.type === 'pen') {
      if (!a.pts?.length) return null
      const xs = a.pts.map(([x]) => x), ys = a.pts.map(([, y]) => y)
      return { x: Math.min(...xs) - a.w, y: Math.min(...ys) - a.w, w: Math.max(...xs) - Math.min(...xs) + a.w * 2, h: Math.max(...ys) - Math.min(...ys) + a.w * 2 }
    }
    if (['highlight', 'rect', 'ellipse', 'image', 'sign'].includes(a.type))
      return { x: a.x, y: a.y, w: a.w, h: a.h }
    if (a.type === 'line')
      return { x: Math.min(a.x1, a.x2) - a.w, y: Math.min(a.y1, a.y2) - a.w, w: Math.abs(a.x2 - a.x1) + a.w * 2, h: Math.abs(a.y2 - a.y1) + a.w * 2 }
    return null
  }

  /* resize handle positions (8 handles) */
  function handlePositions(b) {
    const { x, y, w, h } = b
    return [
      { id: 'nw', cx: x, cy: y }, { id: 'n', cx: x + w / 2, cy: y }, { id: 'ne', cx: x + w, cy: y },
      { id: 'w', cx: x, cy: y + h / 2 }, { id: 'e', cx: x + w, cy: y + h / 2 },
      { id: 'sw', cx: x, cy: y + h }, { id: 's', cx: x + w / 2, cy: y + h }, { id: 'se', cx: x + w, cy: y + h },
    ]
  }

  /* ── draw overlay ── */
  function drawOverlay() {
    const overlay = overlayRef.current
    const base = canvasRef.current
    if (!overlay || !base) return
    overlay.width = base.width
    overlay.height = base.height
    const ctx = overlay.getContext('2d')
    ctx.clearRect(0, 0, overlay.width, overlay.height)

    const anns = getAnns()
    for (const a of anns) {
      if (a.id === editingId && a.type === 'text') continue // hide while editing
      drawAnn(ctx, a, a.id === selId)
    }
  }

  function drawAnn(ctx, a, selected) {
    ctx.save()
    ctx.globalAlpha = a.opacity ?? 1

    if (a.type === 'pdfText') {
      const [x0, y0, x1, y1] = a.bbox
      const scale = zoom
      ctx.fillStyle = '#fff'
      ctx.fillRect(x0 * scale, y0 * scale, (x1 - x0) * scale, (y1 - y0) * scale)
      if (a.text) {
        ctx.font = `${a.italic ? 'italic ' : ''}${a.bold ? 'bold ' : ''}${a.size * scale}px ${getEditorFont(a.font)}`
        ctx.fillStyle = a.color
        ctx.fillText(a.text, a.origin[0] * scale, a.origin[1] * scale)
      }
    } else if (a.type === 'text') {
      const style = `${a.italic ? 'italic ' : ''}${a.bold ? 'bold ' : ''}${a.size}px ${a.font}`
      ctx.font = style
      ctx.fillStyle = a.color
      ctx.fillText(a.text, a.x, a.y)
    } else if (a.type === 'pen') {
      if (!a.pts?.length) { ctx.restore(); return }
      ctx.beginPath()
      ctx.strokeStyle = a.color; ctx.lineWidth = a.w
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'
      a.pts.forEach(([x, y], i) => i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y))
      ctx.stroke()
    } else if (a.type === 'highlight') {
      ctx.globalAlpha = (a.opacity ?? 1) * 0.42
      ctx.fillStyle = a.color
      ctx.fillRect(a.x, a.y, a.w, a.h)
    } else if (a.type === 'rect') {
      ctx.strokeStyle = a.color; ctx.lineWidth = a.w
      if (a.fill) { ctx.fillStyle = a.color; ctx.globalAlpha = (a.opacity ?? 1) * 0.25; ctx.fillRect(a.x, a.y, a.w2, a.h2); ctx.globalAlpha = a.opacity ?? 1 }
      ctx.strokeRect(a.x, a.y, a.w2, a.h2)
    } else if (a.type === 'ellipse') {
      ctx.strokeStyle = a.color; ctx.lineWidth = a.w
      ctx.beginPath()
      ctx.ellipse(a.x + a.w2 / 2, a.y + a.h2 / 2, Math.abs(a.w2 / 2), Math.abs(a.h2 / 2), 0, 0, Math.PI * 2)
      if (a.fill) { ctx.fillStyle = a.color; ctx.globalAlpha = (a.opacity ?? 1) * 0.25; ctx.fill(); ctx.globalAlpha = a.opacity ?? 1 }
      ctx.stroke()
    } else if (a.type === 'line') {
      ctx.strokeStyle = a.color; ctx.lineWidth = a.w; ctx.lineCap = 'round'
      ctx.beginPath(); ctx.moveTo(a.x1, a.y1); ctx.lineTo(a.x2, a.y2); ctx.stroke()
    } else if (a.type === 'image' || a.type === 'sign') {
      const img = new Image()
      img.onload = () => {
        ctx.save(); ctx.globalAlpha = a.opacity ?? 1
        ctx.drawImage(img, a.x, a.y, a.w, a.h)
        ctx.restore()
        if (selected) drawSelectionHandles(ctx, { x: a.x, y: a.y, w: a.w, h: a.h })
      }
      img.src = a.src
    }

    if (selected && a.type !== 'image' && a.type !== 'sign') {
      const b = bounds(a)
      if (b) drawSelectionHandles(ctx, b)
    }
    ctx.restore()
  }

  function drawSelectionHandles(ctx, b) {
    ctx.save()
    ctx.globalAlpha = 1
    ctx.strokeStyle = '#6c63ff'; ctx.lineWidth = 1.5
    ctx.setLineDash([4, 3])
    ctx.strokeRect(b.x - 4, b.y - 4, b.w + 8, b.h + 8)
    ctx.setLineDash([])
    for (const hp of handlePositions(b)) {
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#6c63ff'; ctx.lineWidth = 1.5
      ctx.beginPath(); ctx.arc(hp.cx, hp.cy, 5, 0, Math.PI * 2)
      ctx.fill(); ctx.stroke()
    }
    ctx.restore()
  }

  /* ── pointer events ── */
  function onPointerDown(e) {
    e.preventDefault()
    const [x, y] = getCanvasPos(e)

    /* select tool ── */
    if (tool === 'select') {
      // check resize handles first
      if (selId) {
        const ann = getAnns().find((a) => a.id === selId)
        if (ann) {
          const b = bounds(ann)
          if (b) {
            for (const hp of handlePositions(b)) {
              const dx = x - hp.cx, dy = y - hp.cy
              if (Math.sqrt(dx * dx + dy * dy) <= 8) {
                resizeRef.current = { id: selId, handle: hp.id, startX: x, startY: y, origBounds: { ...b }, orig: { ...ann } }
                return
              }
            }
          }
        }
      }
      const hit = hitTest(x, y)
      if (hit) {
        setSelId(hit)
        const ann = getAnns().find((a) => a.id === hit)
        if (ann?.type === 'pdfText') {
          if (editingId !== hit) finishTextEditing()
          return
        }
        dragRef.current = { id: hit, ox: x, oy: y, orig: { ...ann } }
        if (editingId !== hit) finishTextEditing()
      } else {
        setSelId(null)
        finishTextEditing()
      }
      return
    }

    /* text tool — click to place / click existing to edit */
    if (tool === 'text') {
      const hit = hitTest(x, y)
      if (hit) {
        const ann = getAnns().find((a) => a.id === hit)
        if (ann?.type === 'pdfText' || ann?.type === 'text') startTextEditing(ann)
        return
      }
      // place new text annotation
      const newId = uid()
      const ann = { id: newId, type: 'text', page: pageNum, x, y, text: '', color: txtColor, font: txtFont, size: txtSize, bold: txtBold, italic: txtItalic, opacity: 1 }
      commitAnn(ann)
      setSelId(newId)
      setEditingId(newId)
      setTool('select')
      return
    }

    /* drawing tools */
    isDrawing.current = true
    drawStart.current = { x, y }
    liveStroke.current = [[x, y]]
  }

  function onPointerMove(e) {
    e.preventDefault()
    const [x, y] = getCanvasPos(e)

    /* drag selected annotation */
    if (dragRef.current && !resizeRef.current) {
      const { id, ox, oy, orig } = dragRef.current
      const dx = x - ox, dy = y - oy
      const updates = {}
      const ann = getAnns().find((a) => a.id === id) || orig
      if (ann.type === 'text') { updates.x = orig.x + dx; updates.y = orig.y + dy }
      else if (ann.type === 'pen') { updates.pts = orig.pts.map(([px, py]) => [px + dx, py + dy]) }
      else if (ann.type === 'line') { updates.x1 = orig.x1 + dx; updates.y1 = orig.y1 + dy; updates.x2 = orig.x2 + dx; updates.y2 = orig.y2 + dy }
      else { updates.x = orig.x + dx; updates.y = orig.y + dy }
      updateAnn(id, updates)
      drawOverlay()
      return
    }

    /* resize */
    if (resizeRef.current) {
      const { id, handle, startX, startY, origBounds: ob, orig } = resizeRef.current
      const dx = x - startX, dy = y - startY
      let nx = ob.x, ny = ob.y, nw = ob.w, nh = ob.h
      if (handle.includes('e')) nw = Math.max(20, ob.w + dx)
      if (handle.includes('s')) nh = Math.max(20, ob.h + dy)
      if (handle.includes('w')) { nx = ob.x + dx; nw = Math.max(20, ob.w - dx) }
      if (handle.includes('n')) { ny = ob.y + dy; nh = Math.max(20, ob.h - dy) }
      const ann = getAnns().find((a) => a.id === id)
      if (ann) {
        if (['highlight', 'image', 'sign'].includes(ann.type)) updateAnn(id, { x: nx, y: ny, w: nw, h: nh })
        else if (['rect', 'ellipse'].includes(ann.type)) updateAnn(id, { x: nx, y: ny, w2: nw, h2: nh })
      }
      drawOverlay()
      return
    }

    if (!isDrawing.current) return
    const { x: sx, y: sy } = drawStart.current

    /* live preview */
    const overlay = overlayRef.current
    const ctx = overlay.getContext('2d')

    if (tool === 'pen') {
      liveStroke.current.push([x, y])
      const pts = liveStroke.current
      ctx.beginPath(); ctx.strokeStyle = penColor; ctx.lineWidth = penWidth; ctx.lineCap = 'round'; ctx.lineJoin = 'round'
      ctx.moveTo(pts[pts.length - 2][0], pts[pts.length - 2][1])
      ctx.lineTo(x, y); ctx.stroke()
    } else {
      drawOverlay()
      ctx.save(); ctx.globalAlpha = 0.7
      if (tool === 'highlight') { ctx.globalAlpha = 0.42; ctx.fillStyle = hlColor; ctx.fillRect(sx, sy, x - sx, y - sy) }
      else if (tool === 'rect') { ctx.strokeStyle = shapeColor; ctx.lineWidth = shapeWidth; if (shapeFill) { ctx.globalAlpha = 0.25; ctx.fillStyle = shapeColor; ctx.fillRect(sx, sy, x - sx, y - sy); ctx.globalAlpha = 0.7 } ctx.strokeRect(sx, sy, x - sx, y - sy) }
      else if (tool === 'ellipse') { ctx.strokeStyle = shapeColor; ctx.lineWidth = shapeWidth; ctx.beginPath(); ctx.ellipse(sx + (x - sx) / 2, sy + (y - sy) / 2, Math.abs((x - sx) / 2), Math.abs((y - sy) / 2), 0, 0, Math.PI * 2); if (shapeFill) { ctx.globalAlpha = 0.25; ctx.fillStyle = shapeColor; ctx.fill(); ctx.globalAlpha = 0.7 } ctx.stroke() }
      else if (tool === 'line') { ctx.strokeStyle = shapeColor; ctx.lineWidth = shapeWidth; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(x, y); ctx.stroke() }
      ctx.restore()
    }
  }

  function onPointerUp(e) {
    const [x, y] = getCanvasPos(e)

    if (resizeRef.current) { pushHistory(annMap); resizeRef.current = null; return }
    if (dragRef.current) { pushHistory(annMap); dragRef.current = null; return }

    if (!isDrawing.current) return
    isDrawing.current = false
    const { x: sx, y: sy } = drawStart.current || {}

    if (tool === 'pen') {
      if (liveStroke.current.length > 1)
        commitAnn({ id: uid(), type: 'pen', page: pageNum, pts: [...liveStroke.current], color: penColor, w: penWidth, opacity: 1 })
      liveStroke.current = []
    } else if (tool === 'highlight') {
      const w = x - sx, h = y - sy
      if (Math.abs(w) > 4 && Math.abs(h) > 4)
        commitAnn({ id: uid(), type: 'highlight', page: pageNum, x: w < 0 ? x : sx, y: h < 0 ? y : sy, w: Math.abs(w), h: Math.abs(h), color: hlColor, opacity: 1 })
    } else if (tool === 'rect') {
      const w2 = x - sx, h2 = y - sy
      if (Math.abs(w2) > 4 && Math.abs(h2) > 4)
        commitAnn({ id: uid(), type: 'rect', page: pageNum, x: w2 < 0 ? x : sx, y: h2 < 0 ? y : sy, w: shapeWidth, w2: Math.abs(w2), h2: Math.abs(h2), color: shapeColor, fill: shapeFill, opacity: 1 })
    } else if (tool === 'ellipse') {
      const w2 = x - sx, h2 = y - sy
      if (Math.abs(w2) > 4 && Math.abs(h2) > 4)
        commitAnn({ id: uid(), type: 'ellipse', page: pageNum, x: w2 < 0 ? x : sx, y: h2 < 0 ? y : sy, w: shapeWidth, w2: Math.abs(w2), h2: Math.abs(h2), color: shapeColor, fill: shapeFill, opacity: 1 })
    } else if (tool === 'line') {
      if (Math.abs(x - sx) > 4 || Math.abs(y - sy) > 4)
        commitAnn({ id: uid(), type: 'line', page: pageNum, x1: sx, y1: sy, x2: x, y2: y, color: shapeColor, w: shapeWidth, opacity: 1 })
    }
  }

  /* ── double-click to edit text ── */
  function onDblClick(e) {
    const [x, y] = getCanvasPos(e)
    const hit = hitTest(x, y)
    if (hit) {
      const ann = getAnns().find((a) => a.id === hit)
      if (ann?.type === 'text' || ann?.type === 'pdfText') startTextEditing(ann)
    }
  }

  /* ── add image ── */
  function addImage() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'
    inp.onchange = (e) => {
      const f = e.target.files[0]; if (!f) return
      const reader = new FileReader()
      reader.onload = (ev) => {
        const img = new Image()
        img.onload = () => {
          const cw = canvasRef.current?.width || 600
          const iw = Math.min(img.naturalWidth, cw * 0.5)
          const ih = (img.naturalHeight / img.naturalWidth) * iw
          commitAnn({ id: uid(), type: 'image', page: pageNum, src: ev.target.result, x: 60, y: 60, w: iw, h: ih, opacity: 1 })
        }
        img.src = ev.target.result
      }
      reader.readAsDataURL(f)
    }
    inp.click()
  }

  /* ── signature pad ── */
  function openSignPad() { setShowSignPad(true) }

  function onSignDown(e) {
    signDrawing.current = true
    const c = signRef.current; const r = c.getBoundingClientRect()
    const ctx = c.getContext('2d')
    ctx.beginPath()
    ctx.moveTo((e.clientX || e.touches[0].clientX) - r.left, (e.clientY || e.touches[0].clientY) - r.top)
  }
  function onSignMove(e) {
    if (!signDrawing.current) return
    const c = signRef.current; const r = c.getBoundingClientRect()
    const ctx = c.getContext('2d')
    ctx.lineTo((e.clientX || e.touches[0].clientX) - r.left, (e.clientY || e.touches[0].clientY) - r.top)
    ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.stroke()
  }
  function onSignUp() { signDrawing.current = false }
  function clearSign() {
    const c = signRef.current; const ctx = c.getContext('2d')
    ctx.clearRect(0, 0, c.width, c.height)
  }
  function applySign() {
    const c = signRef.current
    const dataUrl = c.toDataURL('image/png')
    const cw = canvasRef.current?.width || 600
    commitAnn({ id: uid(), type: 'sign', page: pageNum, src: dataUrl, x: 60, y: canvasRef.current?.height - 120 || 400, w: 200, h: 80, opacity: 1 })
    clearSign()
    setShowSignPad(false)
  }

  /* ── keyboard shortcuts ── */
  useEffect(() => {
    function onKey(e) {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.contentEditable === 'true') return
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo() }
      if ((e.ctrlKey || e.metaKey) && e.key === 'y') { e.preventDefault(); redo() }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'z') { e.preventDefault(); redo() }
      if (e.key === 'Delete' || e.key === 'Backspace') { if (selId && !editingId) { e.preventDefault(); deleteAnn(selId) } }
      if (e.key === 'Escape') { setSelId(null); finishTextEditing(true); setTool('select') }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selId, editingId, history, redoStack, annMap])

  /* ── export PDF ── */
  async function exportPdf() {
    setSaving(true); setStatusMsg('Exporting…')
    try {
      const textEdits = Object.values(annMap).flat()
        .filter((ann) => ann.type === 'pdfText' && ann.text !== ann.originalText)
        .map(({ sourceId, originalText, text }) => ({
          id: sourceId,
          originalText,
          text,
        }))
      let sourceFile = pdfFile
      let localTextEdits = textEdits.filter((edit) => edit.id.startsWith('local:'))
      const serverTextEdits = textEdits.filter((edit) => !edit.id.startsWith('local:'))
      if (serverTextEdits.length && apiAvailable && auth.currentUser) {
        setStatusMsg(`Updating ${serverTextEdits.length} text line(s)…`)
        try {
          const result = await applyPdfTextEdits(pdfFile, serverTextEdits)
          sourceFile = result.blob
          if (result.warning) setPdfTextNotice(result.warning)
        } catch (error) {
          console.error(error)
          localTextEdits = textEdits
          setPdfTextNotice(`Server text replacement failed: ${error.message}. Browser replacements may use white backgrounds and substitute fonts.`)
        }
      } else if (serverTextEdits.length) {
        localTextEdits = textEdits
      }

      const { PDFDocument, rgb } = await import('pdf-lib')
      const { default: fontkit } = await import('@pdf-lib/fontkit')
      const buf = await sourceFile.arrayBuffer()
      const pdfLibDoc = await PDFDocument.load(buf)
      pdfLibDoc.registerFontkit(fontkit)

      const pages = pdfLibDoc.getPages()
      const { StandardFonts } = await import('pdf-lib')
      const helv = await pdfLibDoc.embedFont(StandardFonts.Helvetica)
      const helvB = await pdfLibDoc.embedFont(StandardFonts.HelveticaBold)
      const timesR = await pdfLibDoc.embedFont(StandardFonts.TimesRoman)
      const timesB = await pdfLibDoc.embedFont(StandardFonts.TimesRomanBold)
      const courier = await pdfLibDoc.embedFont(StandardFonts.Courier)

      function pickFont(name, bold) {
        if (name.toLowerCase().includes('times')) return bold ? timesB : timesR
        if (name.toLowerCase().includes('courier')) return courier
        return bold ? helvB : helv
      }

      for (const [pgStr, anns] of Object.entries(annMap)) {
        const pIdx = parseInt(pgStr) - 1
        if (pIdx < 0 || pIdx >= pages.length) continue
        const page = pages[pIdx]
        const { width: PW, height: PH } = page.getSize()

        // Scale factors: canvas coords → PDF coords
        const pdfPage = await pdfDoc.getPage(parseInt(pgStr))
        const vp = pdfPage.getViewport({ scale: zoom })
        const scaleX = PW / vp.width
        const scaleY = PH / vp.height

        for (const a of anns) {
          if (a.type === 'pdfText') {
            const edit = localTextEdits.find((item) => item.id === a.sourceId)
            if (!edit) continue
            const [x0, y0, x1, y1] = a.bbox
            const color = hexToRgb01(a.color || '#000000')
            page.drawRectangle({
              x: x0 * scaleX,
              y: PH - y1 * scaleY,
              width: (x1 - x0) * scaleX,
              height: (y1 - y0) * scaleY,
              color: rgb(1, 1, 1),
            })
            if (a.text) {
              page.drawText(a.text, {
                x: a.origin[0] * scaleX,
                y: PH - a.origin[1] * scaleY,
                size: a.size,
                font: pickFont(a.font || 'Helvetica', a.bold),
                color: rgb(color.r, color.g, color.b),
              })
            }
            continue
          }
          const c = hexToRgb01(a.color || '#000000')
          const col = rgb(c.r, c.g, c.b)
          const op = a.opacity ?? 1

          if (a.type === 'text') {
            const font = pickFont(a.font || 'Helvetica', a.bold)
            page.drawText(a.text || '', {
              x: a.x * scaleX,
              y: PH - a.y * scaleY,
              size: a.size,
              font,
              color: col,
              opacity: op,
            })
          } else if (a.type === 'highlight') {
            const hc = hexToRgb01(a.color || '#ffff00')
            page.drawRectangle({ x: a.x * scaleX, y: PH - (a.y + a.h) * scaleY, width: a.w * scaleX, height: Math.abs(a.h) * scaleY, color: rgb(hc.r, hc.g, hc.b), opacity: 0.42 })
          } else if (a.type === 'rect') {
            page.drawRectangle({ x: a.x * scaleX, y: PH - (a.y + a.h2) * scaleY, width: a.w2 * scaleX, height: Math.abs(a.h2) * scaleY, borderColor: col, borderWidth: a.w, opacity: op })
          } else if (a.type === 'ellipse') {
            page.drawEllipse({ x: (a.x + a.w2 / 2) * scaleX, y: PH - (a.y + a.h2 / 2) * scaleY, xScale: Math.abs(a.w2 / 2) * scaleX, yScale: Math.abs(a.h2 / 2) * scaleY, borderColor: col, borderWidth: a.w, opacity: op })
          } else if (a.type === 'line') {
            page.drawLine({ start: { x: a.x1 * scaleX, y: PH - a.y1 * scaleY }, end: { x: a.x2 * scaleX, y: PH - a.y2 * scaleY }, thickness: a.w, color: col, opacity: op })
          } else if (a.type === 'pen') {
            for (let i = 1; i < a.pts.length; i++) {
              const [x1, y1] = a.pts[i - 1]; const [x2, y2] = a.pts[i]
              page.drawLine({ start: { x: x1 * scaleX, y: PH - y1 * scaleY }, end: { x: x2 * scaleX, y: PH - y2 * scaleY }, thickness: a.w, color: col, opacity: op })
            }
          } else if (a.type === 'image' || a.type === 'sign') {
            try {
              const base64 = a.src.split(',')[1]
              const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0))
              const emb = a.src.startsWith('data:image/png') ? await pdfLibDoc.embedPng(bytes) : await pdfLibDoc.embedJpg(bytes)
              page.drawImage(emb, { x: a.x * scaleX, y: PH - (a.y + a.h) * scaleY, width: a.w * scaleX, height: a.h * scaleY, opacity: op })
            } catch (err) { console.warn('embed img', err) }
          }
        }
      }

      const bytes = await pdfLibDoc.save()
      const blob = new Blob([bytes], { type: 'application/pdf' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a'); a.href = url
      a.download = pdfFile.name.replace(/\.pdf$/i, '_edited.pdf')
      a.click()
      URL.revokeObjectURL(url)
      setStatusMsg('✅ Saved!')
      setTimeout(() => setStatusMsg(''), 2500)
    } catch (err) {
      console.error(err)
      alert('Export failed: ' + err.message)
    } finally {
      setSaving(false)
    }
  }

  /* ── cursor for active tool ── */
  const cursors = { select: 'default', text: 'text', pen: 'crosshair', highlight: 'crosshair', rect: 'crosshair', ellipse: 'crosshair', line: 'crosshair', image: 'copy', sign: 'copy' }

  /* ── selected annotation (for property panel) ── */
  const selAnn = selId ? (getAnns().find((a) => a.id === selId) || null) : null

  if (!pdfFile) return <UploadScreen onFile={openPdf} />

  /* ── inline text editor overlay ── */
  const editAnn = editingId ? (getAnns().find((a) => a.id === editingId) || null) : null

  return (
    <div className="pde-root">

      {/* ══ TOPBAR ══ */}
      <div className="pde-topbar">
        <div className="pde-topbar-left">
          <button className="pde-ghost-btn" onClick={() => { setPdfFile(null); setPdfDoc(null) }}>
            ← Close
          </button>
          <span className="pde-filename" title={pdfFile.name}>{pdfFile.name}</span>
        </div>

        <div className="pde-topbar-center">
          <button className="pde-nav-btn" disabled={pageNum <= 1} onClick={() => setPageNum((p) => p - 1)}>‹</button>
          <span className="pde-page-label">
            <input
              className="pde-page-input"
              type="number" min={1} max={totalPages}
              value={pageNum}
              onChange={(e) => { const v = parseInt(e.target.value); if (v >= 1 && v <= totalPages) setPageNum(v) }}
            />
            <span> / {totalPages}</span>
          </span>
          <button className="pde-nav-btn" disabled={pageNum >= totalPages} onClick={() => setPageNum((p) => p + 1)}>›</button>
          <select className="pde-zoom-sel" value={zoom} onChange={(e) => setZoom(parseFloat(e.target.value))}>
            <option value="0.75">75%</option>
            <option value="1">100%</option>
            <option value="1.25">125%</option>
            <option value="1.4">140%</option>
            <option value="1.75">175%</option>
            <option value="2">200%</option>
          </select>
        </div>

        <div className="pde-topbar-right">
          {statusMsg && <span className="pde-status">{statusMsg}</span>}
          <button className="pde-ghost-btn" onClick={undo} disabled={!history.length} title="Undo (Ctrl+Z)">↩ Undo</button>
          <button className="pde-ghost-btn" onClick={redo} disabled={!redoStack.length} title="Redo (Ctrl+Y)">↪ Redo</button>
          <button className="pde-save-btn" onClick={exportPdf} disabled={saving}>
            {saving ? <span className="cv-spinner" style={{ width: 14, height: 14 }} /> : '⬇ Download PDF'}
          </button>
        </div>
      </div>

      {/* ══ BODY ══ */}
      <div className="pde-body">

        {/* ── TOOL SIDEBAR ── */}
        <div className="pde-sidebar">
          {[
            { id: 'select',    icon: '↖',  label: 'Select'    },
            { id: 'text',      icon: 'T',  label: 'Edit text' },
            { id: 'highlight', icon: '▐',  label: 'Highlight' },
            { id: 'pen',       icon: '✒',  label: 'Draw'      },
            { id: 'rect',      icon: '▭',  label: 'Rectangle' },
            { id: 'ellipse',   icon: '◯',  label: 'Ellipse'   },
            { id: 'line',      icon: '╱',  label: 'Line'      },
            { id: 'image',     icon: '🖼',  label: 'Image'     },
            { id: 'sign',      icon: '✍',  label: 'Signature' },
          ].map((t) => (
            <button
              key={t.id}
              className={`pde-tool-btn ${tool === t.id ? 'active' : ''}`}
              title={t.label}
              onClick={() => {
                if (t.id === 'image') { addImage(); return }
                if (t.id === 'sign')  { openSignPad(); return }
                setTool(t.id)
                setSelId(null); finishTextEditing()
              }}
            >
              <span className="pde-tbtn-icon">{t.icon}</span>
              <span className="pde-tbtn-label">{t.label}</span>
            </button>
          ))}

          <div className="pde-sidebar-sep" />

          {/* ── Properties panel ── */}
          {tool === 'text' && (
            <div className="pde-props">
              <div className="pde-prop-row">
                <span className="pde-prop-lbl">Font</span>
                <select className="pde-prop-sel" value={txtFont} onChange={(e) => { setTxtFont(e.target.value); if (selAnn?.type === 'text') updateAnn(selId, { font: e.target.value }) }}>
                  {FONTS.map((f) => <option key={f}>{f}</option>)}
                </select>
              </div>
              <div className="pde-prop-row">
                <span className="pde-prop-lbl">Size</span>
                <select className="pde-prop-sel sm" value={txtSize} onChange={(e) => { setTxtSize(+e.target.value); if (selAnn?.type === 'text') updateAnn(selId, { size: +e.target.value }) }}>
                  {FONT_SIZES.map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
              <div className="pde-prop-row gap">
                <button className={`pde-fmt-btn ${txtBold ? 'on' : ''}`} onClick={() => { setTxtBold((v) => !v); if (selAnn?.type === 'text') updateAnn(selId, { bold: !txtBold }) }}><b>B</b></button>
                <button className={`pde-fmt-btn ${txtItalic ? 'on' : ''}`} onClick={() => { setTxtItalic((v) => !v); if (selAnn?.type === 'text') updateAnn(selId, { italic: !txtItalic }) }}><i>I</i></button>
              </div>
              <span className="pde-prop-lbl">Color</span>
              <div className="pde-color-row">
                {TEXT_COLORS.map((c) => <button key={c} className={`pde-dot ${txtColor === c ? 'on' : ''}`} style={{ background: c }} onClick={() => { setTxtColor(c); if (selAnn?.type === 'text') updateAnn(selId, { color: c }) }} />)}
                <input type="color" className="pde-custom-color" value={txtColor} onChange={(e) => { setTxtColor(e.target.value); if (selAnn?.type === 'text') updateAnn(selId, { color: e.target.value }) }} />
              </div>
            </div>
          )}

          {tool === 'highlight' && (
            <div className="pde-props">
              <span className="pde-prop-lbl">Color</span>
              <div className="pde-color-row">
                {HIGHLIGHT_COLORS.map((c) => <button key={c} className={`pde-dot ${hlColor === c ? 'on' : ''}`} style={{ background: c }} onClick={() => setHlColor(c)} />)}
                <input type="color" className="pde-custom-color" value={hlColor} onChange={(e) => setHlColor(e.target.value)} />
              </div>
            </div>
          )}

          {tool === 'pen' && (
            <div className="pde-props">
              <span className="pde-prop-lbl">Color</span>
              <div className="pde-color-row">
                {PEN_COLORS.map((c) => <button key={c} className={`pde-dot ${penColor === c ? 'on' : ''}`} style={{ background: c, border: c === '#ffffff' ? '1px solid #555' : 'none' }} onClick={() => setPenColor(c)} />)}
                <input type="color" className="pde-custom-color" value={penColor} onChange={(e) => setPenColor(e.target.value)} />
              </div>
              <div className="pde-prop-row" style={{ marginTop: 6 }}>
                <span className="pde-prop-lbl">Width {penWidth}px</span>
                <input type="range" min={1} max={20} value={penWidth} className="pde-range" onChange={(e) => setPenWidth(+e.target.value)} />
              </div>
            </div>
          )}

          {(tool === 'rect' || tool === 'ellipse' || tool === 'line') && (
            <div className="pde-props">
              <span className="pde-prop-lbl">Color</span>
              <div className="pde-color-row">
                {PEN_COLORS.map((c) => <button key={c} className={`pde-dot ${shapeColor === c ? 'on' : ''}`} style={{ background: c, border: c === '#ffffff' ? '1px solid #555' : 'none' }} onClick={() => setShapeColor(c)} />)}
                <input type="color" className="pde-custom-color" value={shapeColor} onChange={(e) => setShapeColor(e.target.value)} />
              </div>
              <div className="pde-prop-row" style={{ marginTop: 6 }}>
                <span className="pde-prop-lbl">Width {shapeWidth}px</span>
                <input type="range" min={1} max={16} value={shapeWidth} className="pde-range" onChange={(e) => setShapeWidth(+e.target.value)} />
              </div>
              {tool !== 'line' && (
                <label className="pde-check-row">
                  <input type="checkbox" checked={shapeFill} onChange={(e) => setShapeFill(e.target.checked)} />
                  <span>Fill shape</span>
                </label>
              )}
            </div>
          )}

          {/* selected annotation controls */}
          {selAnn && (
            <div className="pde-props" style={{ marginTop: 8 }}>
              <div className="pde-sidebar-sep" />
              <span className="pde-prop-lbl">Opacity</span>
              <input type="range" min={10} max={100} value={Math.round((selAnn.opacity ?? 1) * 100)} className="pde-range"
                onChange={(e) => updateAnn(selId, { opacity: +e.target.value / 100 })} />
              <button className="pde-del-btn" onClick={() => deleteAnn(selId)}>🗑 Delete</button>
            </div>
          )}
        </div>

        {/* ── CANVAS AREA ── */}
        <div className="pde-canvas-area" ref={wrapRef}>
          {loading && <div className="pde-loading-overlay"><span className="cv-spinner" style={{ width: 32, height: 32, borderWidth: 3 }} /></div>}
          {(pdfTextNotice || (tool === 'text' && !textItemsForPage.length)) && (
            <div className="pde-text-notice">
              {pdfTextNotice || 'No selectable text was found on this page. Scanned pages require OCR; you can still add text by clicking an empty area.'}
            </div>
          )}

          <div className="pde-canvas-wrap">
            {/* pdf page */}
            <canvas ref={canvasRef} className="pde-page-canvas" />

            {/* annotation overlay */}
            <canvas
              ref={overlayRef}
              className="pde-overlay-canvas"
              style={{ cursor: cursors[tool] || 'default' }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={onPointerUp}
              onDoubleClick={onDblClick}
            />

            {tool === 'text' && (
              <div className="pde-text-hit-layer">
                {textItemsForPage.map((item) => {
                  const [x0, y0, x1, y1] = item.bbox
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="pde-text-target"
                      style={{
                        left: x0 * zoom,
                        top: y0 * zoom,
                        width: Math.max(8, (x1 - x0) * zoom),
                        height: Math.max(8, (y1 - y0) * zoom),
                      }}
                      title={item.text}
                      aria-label={`Edit PDF text: ${item.text.slice(0, 120)}`}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={() => beginPdfTextEdit(item)}
                    />
                  )
                })}
              </div>
            )}

            {/* inline text editor — absolutely positioned over the canvas */}
            {editAnn && (editAnn.type === 'text' || editAnn.type === 'pdfText') && (() => {
              const rect = overlayRef.current?.getBoundingClientRect()
              const pageRect = canvasRef.current?.parentElement?.getBoundingClientRect()
              if (!rect || !pageRect) return null
              const scaleX = rect.width / (overlayRef.current?.width || 1)
              const scaleY = rect.height / (overlayRef.current?.height || 1)
              const isPdfText = editAnn.type === 'pdfText'
              const [x0, y0, x1] = isPdfText ? editAnn.bbox : []
              const fontName = isPdfText ? getEditorFont(editAnn.font) : editAnn.font
              const fontSize = (isPdfText ? editAnn.size * zoom : editAnn.size) * scaleX
              const left = rect.left - pageRect.left + (isPdfText ? x0 * zoom : editAnn.x) * scaleX
              const top = rect.top - pageRect.top + (isPdfText ? y0 * zoom : editAnn.y - editAnn.size) * scaleY
              const width = Math.max(
                isPdfText ? (x1 - x0) * zoom * scaleX : 40,
                measureTextWidth(editAnn.text, fontSize, fontName, editAnn.bold, editAnn.italic) + 12,
              )
              return (
                <input
                  type="text"
                  value={editAnn.text}
                  className="pde-inline-text"
                  style={{
                    left, top,
                    width,
                    fontFamily: fontName,
                    fontSize,
                    fontWeight: editAnn.bold ? 'bold' : 'normal',
                    fontStyle: editAnn.italic ? 'italic' : 'normal',
                    color: editAnn.color,
                    height: fontSize + 6,
                    background: isPdfText ? '#fff' : 'transparent',
                  }}
                  onChange={(event) => updateAnn(editAnn.id, { text: event.currentTarget.value })}
                  onBlur={() => finishTextEditing()}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() }
                    if (event.key === 'Escape') { event.preventDefault(); finishTextEditing(true) }
                    event.stopPropagation()
                  }}
                  ref={(element) => {
                    if (element && document.activeElement !== element) {
                      element.focus()
                      element.select()
                    }
                  }}
                />
              )
            })()}
          </div>
        </div>

        {/* ── THUMBNAIL STRIP ── */}
        {thumbs.length > 1 && (
          <div className="pde-thumbs">
            {thumbs.map((src, i) => (
              <button
                key={i}
                className={`pde-thumb ${pageNum === i + 1 ? 'active' : ''}`}
                onClick={() => setPageNum(i + 1)}
              >
                <img src={src} alt={`Page ${i + 1}`} />
                <span>{i + 1}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ══ SIGNATURE MODAL ══ */}
      {showSignPad && (
        <div className="pde-modal-overlay" onClick={() => setShowSignPad(false)}>
          <div className="pde-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pde-modal-header">
              <span>Draw your Signature</span>
              <button className="pde-modal-close" onClick={() => setShowSignPad(false)}>✕</button>
            </div>
            <canvas
              ref={signRef} width={480} height={200}
              className="pde-sign-canvas"
              onMouseDown={onSignDown} onMouseMove={onSignMove} onMouseUp={onSignUp}
              onTouchStart={onSignDown} onTouchMove={onSignMove} onTouchEnd={onSignUp}
            />
            <div className="pde-modal-footer">
              <button className="pde-ghost-btn" onClick={clearSign}>Clear</button>
              <button className="pde-save-btn" onClick={applySign}>Apply Signature</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
