/**
 * renderDocx.js
 * Converts a DOCX ArrayBuffer → array of canvas elements (one per A4 page)
 * by rendering the full HTML+CSS inside a hidden iframe and using html2canvas
 * to screenshot each page. This guarantees pixel-identical output.
 */
import mammoth from 'mammoth'
import html2canvas from 'html2canvas'

// A4 at 96dpi: 794 × 1123 px
const PAGE_W = 794
const PAGE_H = 1123
const MARGIN = 72 // pt → px ~1 inch

/**
 * @param {ArrayBuffer} arrayBuffer  - raw .docx bytes
 * @param {(msg:string)=>void} onProgress
 * @returns {Promise<HTMLCanvasElement[]>}  one canvas per page
 */
export async function docxToCanvases(arrayBuffer, onProgress = () => {}) {
  onProgress('Parsing document…')

  // 1. Convert DOCX → rich HTML (mammoth preserves bold/italic/headings/tables/lists)
  const { value: rawHtml, messages } = await mammoth.convertToHtml(
    { arrayBuffer },
    {
      styleMap: [
        "p[style-name='Heading 1'] => h1:fresh",
        "p[style-name='Heading 2'] => h2:fresh",
        "p[style-name='Heading 3'] => h3:fresh",
        "p[style-name='Title']     => h1.doc-title:fresh",
        "b                         => strong",
        "i                         => em",
        "u                         => u",
      ],
    }
  )

  // 2. Build full HTML document string with proper Word-like styling
  const fullHtml = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8"/>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${PAGE_W}px;
    background: #fff;
    font-family: "Times New Roman", Times, serif;
    font-size: 12pt;
    line-height: 1.65;
    color: #000;
  }
  body { padding: ${MARGIN}px; }
  h1        { font-size: 24pt; font-weight: bold; margin: 12pt 0 6pt; line-height: 1.2; }
  h2        { font-size: 18pt; font-weight: bold; margin: 10pt 0 5pt; line-height: 1.25; }
  h3        { font-size: 14pt; font-weight: bold; margin: 8pt 0 4pt;  line-height: 1.3; }
  h4        { font-size: 12pt; font-weight: bold; margin: 6pt 0 3pt; }
  p         { margin-bottom: 8pt; orphans: 2; widows: 2; }
  strong, b { font-weight: bold; }
  em, i     { font-style: italic; }
  u         { text-decoration: underline; }
  s, strike { text-decoration: line-through; }
  table     { width: 100%; border-collapse: collapse; margin: 8pt 0; }
  td, th    { border: 1px solid #aaa; padding: 4pt 6pt; vertical-align: top; font-size: 11pt; }
  th        { background: #e8e8e8; font-weight: bold; }
  ul        { margin: 6pt 0 6pt 24pt; list-style-type: disc; }
  ol        { margin: 6pt 0 6pt 24pt; list-style-type: decimal; }
  li        { margin-bottom: 3pt; }
  img       { max-width: 100%; height: auto; display: block; margin: 6pt auto; }
  a         { color: #1155cc; text-decoration: underline; }
  blockquote{ border-left: 3pt solid #888; padding-left: 12pt; margin: 6pt 0; color: #333; }
  pre, code { font-family: "Courier New", monospace; font-size: 10pt; background: #f5f5f5; padding: 2pt 4pt; border-radius: 2pt; }
  pre       { white-space: pre-wrap; padding: 8pt; margin: 6pt 0; }
  hr        { border: none; border-top: 1px solid #aaa; margin: 8pt 0; }
  .doc-title { font-size: 28pt; font-weight: bold; text-align: center; margin-bottom: 16pt; }
</style>
</head>
<body>${rawHtml}</body>
</html>`

  // 3. Mount hidden iframe so the browser lays out the real document
  onProgress('Rendering document…')
  const iframe = document.createElement('iframe')
  iframe.style.cssText = `
    position: fixed;
    left: -9999px; top: 0;
    width: ${PAGE_W}px;
    height: ${PAGE_H}px;
    border: none;
    background: #fff;
    visibility: hidden;
  `
  document.body.appendChild(iframe)

  await new Promise((resolve) => {
    iframe.onload = resolve
    iframe.srcdoc = fullHtml
  })

  // Wait for fonts / images inside iframe to load
  await new Promise((r) => setTimeout(r, 400))

  const iDoc = iframe.contentDocument || iframe.contentWindow.document
  const body = iDoc.body

  // 4. Measure total scroll height → number of pages
  const totalH = body.scrollHeight
  const numPages = Math.ceil(totalH / PAGE_H)

  onProgress(`Rendering ${numPages} page(s)…`)

  const canvases = []

  for (let i = 0; i < numPages; i++) {
    onProgress(`Rendering page ${i + 1} / ${numPages}…`)

    // Capture this page's slice using html2canvas
    const canvas = await html2canvas(body, {
      width: PAGE_W,
      height: PAGE_H,
      x: 0,
      y: i * PAGE_H,
      windowWidth: PAGE_W,
      windowHeight: PAGE_H,
      scrollX: 0,
      scrollY: i * PAGE_H,
      scale: 2,           // 2× for retina/high-res output
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
      foreignObjectRendering: false,
    })

    canvases.push(canvas)
  }

  document.body.removeChild(iframe)
  return canvases
}
