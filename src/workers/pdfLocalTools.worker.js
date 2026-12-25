import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { degrees, PDFDocument, rgb, StandardFonts } from 'pdf-lib'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const MAX_FILE_BYTES = 100 * 1024 * 1024
const MAX_PAGES = 200

function report(message) {
  self.postMessage({ type: 'progress', message })
}

function normalizePdfError(error) {
  if (error?.name === 'PasswordException' || /encrypt|password|credential/i.test(error?.message || '')) {
    return new Error('This PDF is password-protected or encrypted. Unlock the PDF first, then try again.')
  }
  if (
    ['InvalidPDFException', 'MissingPDFException', 'FormatError'].includes(error?.name)
    || /invalid pdf structure|invalid cross-reference|unexpected eof|missing trailer|invalid startxref/i.test(error?.message || '')
  ) {
    return new Error('This PDF is empty, corrupted, or unsupported. No output was created.')
  }
  return error instanceof Error ? error : new Error('The PDF operation failed.')
}

async function validateInput(file) {
  if (!file || file.size === 0) throw new Error('The selected PDF is empty.')
  if (file.size > MAX_FILE_BYTES) throw new Error('PDF tools are limited to 100 MB per file.')
  if (file.size < 5) throw new Error('This file is not a valid PDF. The PDF signature is missing.')
  const header = new Uint8Array(await file.slice(0, 5).arrayBuffer())
  if (String.fromCharCode(...header) !== '%PDF-') {
    throw new Error('This file is not a valid PDF. The PDF signature is missing.')
  }
  return new Uint8Array(await file.arrayBuffer())
}

async function openPdf(bytes) {
  const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() })
  loadingTask.onPassword = (updatePassword) => {
    const error = new Error('This PDF is password-protected or encrypted. Unlock the PDF first, then try again.')
    error.name = 'PasswordException'
    updatePassword(error)
  }
  try {
    const document = await loadingTask.promise
    if (!document.numPages) {
      await loadingTask.destroy()
      throw new Error('This PDF contains no pages.')
    }
    if (document.numPages > MAX_PAGES) {
      await loadingTask.destroy()
      throw new Error(`This PDF has ${document.numPages} pages. The limit is ${MAX_PAGES} pages.`)
    }
    return { document, loadingTask }
  } catch (error) {
    await loadingTask.destroy()
    throw normalizePdfError(error)
  }
}

function parseHexColor(value) {
  const match = /^#?([0-9a-f]{6})$/i.exec(value)
  if (!match) throw new Error('Choose a valid six-digit watermark color.')
  const color = match[1]
  return rgb(
    Number.parseInt(color.slice(0, 2), 16) / 255,
    Number.parseInt(color.slice(2, 4), 16) / 255,
    Number.parseInt(color.slice(4, 6), 16) / 255,
  )
}

function normalizeAngle(angle) {
  return ((angle % 360) + 360) % 360
}

function inversePageRotation(box, rotation, visualX, visualY) {
  const { x, y, width, height } = box
  switch (normalizeAngle(rotation)) {
    case 90:
      return { x: x + visualY, y: y + visualX }
    case 180:
      return { x: x + width - visualX, y: y + visualY }
    case 270:
      return { x: x + width - visualY, y: y + height - visualX }
    default:
      return { x: x + visualX, y: y + height - visualY }
  }
}

function visualDimensions(box, rotation) {
  return normalizeAngle(rotation) % 180 === 0
    ? { width: box.width, height: box.height }
    : { width: box.height, height: box.width }
}

function watermarkAnchor(box, rotation, position, halfWidth, halfHeight) {
  const visual = visualDimensions(box, rotation)
  const margin = Math.min(36, visual.height * 0.08)
  const visualX = visual.width / 2
  const visualY = position === 'top'
    ? margin + halfHeight
    : position === 'bottom'
      ? visual.height - margin - halfHeight
      : visual.height / 2
  return inversePageRotation(box, rotation, visualX, visualY)
}

async function addWatermark(bytes, options) {
  const text = String(options.watermark || '').trim()
  if (!text) throw new Error('Enter watermark text before processing the PDF.')
  const document = await PDFDocument.load(bytes, { updateMetadata: false })
  const font = await document.embedFont(StandardFonts.Helvetica)
  try {
    font.encodeText(text)
  } catch {
    throw new Error('This watermark contains characters the built-in PDF font cannot encode (such as Hindi). Unicode fonts are not embedded; use supported Western text.')
  }
  const requestedFontSize = Math.max(6, Math.min(144, Number(options.watermarkFontSize) || 48))
  const opacity = Number(options.watermarkOpacity)
  if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) {
    throw new Error('Enter a watermark opacity between 0 and 1.')
  }
  const angle = Number(options.watermarkRotation) || 0
  const diagonal = Boolean(options.watermarkDiagonal)
  const color = parseHexColor(options.watermarkColor)
  const pages = document.getPages()

  for (const [index, page] of pages.entries()) {
    report(`Adding watermark to page ${index + 1} of ${pages.length}…`)
    const box = page.getCropBox()
    const pageRotation = page.getRotation().angle
    const effectiveAngle = pageRotation + angle + (diagonal ? -45 : 0)
    const radians = (effectiveAngle * Math.PI) / 180
    const visual = visualDimensions(box, pageRotation)
    const baseWidth = font.widthOfTextAtSize(text, 1)
    const baseHeight = font.heightAtSize(1)
    const rotatedWidth = Math.abs(Math.cos(radians)) * baseWidth + Math.abs(Math.sin(radians)) * baseHeight
    const rotatedHeight = Math.abs(Math.sin(radians)) * baseWidth + Math.abs(Math.cos(radians)) * baseHeight
    const fitScale = Math.min(1, (visual.width * 0.9) / rotatedWidth, (visual.height * 0.9) / rotatedHeight)
    const fontSize = Math.max(6, requestedFontSize * fitScale)
    const textWidth = baseWidth * fontSize
    const textHeight = baseHeight * fontSize
    const halfWidth = Math.abs(Math.cos(radians)) * textWidth / 2 + Math.abs(Math.sin(radians)) * textHeight / 2
    const halfHeight = Math.abs(Math.sin(radians)) * textWidth / 2 + Math.abs(Math.cos(radians)) * textHeight / 2
    const anchor = watermarkAnchor(box, pageRotation, options.watermarkPosition, halfWidth, halfHeight)
    const offsetX = (textWidth / 2) * Math.cos(radians) - (textHeight / 2) * Math.sin(radians)
    const offsetY = (textWidth / 2) * Math.sin(radians) + (textHeight / 2) * Math.cos(radians)
    page.drawText(text, {
      x: anchor.x - offsetX,
      y: anchor.y - offsetY,
      font,
      size: fontSize,
      rotate: degrees(effectiveAngle),
      opacity,
      color,
    })
  }
  return new Blob([await document.save()], { type: 'application/pdf' })
}

function formatPageNumber(format, number, total) {
  switch (format) {
    case 'fraction':
      return `${number} / ${total}`
    case 'page-of':
      return `Page ${number} of ${total}`
    default:
      return String(number)
  }
}

async function addPageNumbers(bytes, options) {
  const document = await PDFDocument.load(bytes, { updateMetadata: false })
  const font = await document.embedFont(StandardFonts.Helvetica)
  const pages = document.getPages()
  const start = Math.max(1, Math.min(1_000_000, Math.floor(Number(options.pageNumberStart) || 1)))
  const fontSize = Math.max(6, Math.min(72, Number(options.pageNumberFontSize) || 12))
  const margin = Math.max(0, Math.min(200, Number(options.pageNumberMargin) || 0))

  for (const [index, page] of pages.entries()) {
    report(`Adding page number ${index + 1} of ${pages.length}…`)
    const text = formatPageNumber(options.pageNumberFormat, start + index, pages.length)
    const box = page.getCropBox()
    const rotation = page.getRotation().angle
    const visual = visualDimensions(box, rotation)
    let renderedFontSize = fontSize
    let textWidth = font.widthOfTextAtSize(text, renderedFontSize)
    while (textWidth > visual.width && renderedFontSize > 6) {
      renderedFontSize = Math.max(6, renderedFontSize - 1)
      textWidth = font.widthOfTextAtSize(text, renderedFontSize)
    }
    const safeMarginX = Math.min(margin, Math.max(0, (visual.width - textWidth) / 2))
    const safeMarginY = Math.min(margin, Math.max(0, (visual.height - renderedFontSize) / 2))
    const visualX = options.pageNumberHorizontal === 'left'
      ? safeMarginX
      : options.pageNumberHorizontal === 'right'
        ? visual.width - safeMarginX - textWidth
        : (visual.width - textWidth) / 2
    const visualY = options.pageNumberVertical === 'top'
      ? safeMarginY + renderedFontSize
      : visual.height - safeMarginY
    const anchor = inversePageRotation(box, rotation, visualX, visualY)
    page.drawText(text, {
      x: anchor.x,
      y: anchor.y,
      font,
      size: renderedFontSize,
      rotate: degrees(rotation),
      color: rgb(0, 0, 0),
    })
  }
  return new Blob([await document.save()], { type: 'application/pdf' })
}

function textForPage(items) {
  let text = ''
  for (const item of items) {
    if (typeof item.str !== 'string' || item.str.length === 0) continue
    text += item.str
    if (item.hasEOL) text += '\n'
    else text += ' '
  }
  return text.trim()
}

async function extractText(document) {
  const pages = []
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
    report(`Extracting text from page ${pageNumber} of ${document.numPages}…`)
    const page = await document.getPage(pageNumber)
    try {
      const content = await page.getTextContent({ includeMarkedContent: false })
      pages.push({ pageNumber, text: textForPage(content.items) })
    } finally {
      page.cleanup()
    }
  }
  if (!pages.some(({ text }) => text)) {
    throw new Error('No selectable text was found. This may be a scanned PDF; use the OCR tool to recognize its text.')
  }
  const output = pages.map(({ pageNumber, text }) => `--- Page ${pageNumber} ---\n${text}`).join('\n\n')
  return new Blob([output], { type: 'text/plain;charset=utf-8' })
}

async function processPdf(file, operation, options) {
  const bytes = await validateInput(file)
  const { document, loadingTask } = await openPdf(bytes)
  try {
    switch (operation) {
      case 'pdf-watermark':
        return await addWatermark(bytes, options)
      case 'pdf-page-numbers':
        return await addPageNumbers(bytes, options)
      case 'pdf-to-text':
        return await extractText(document)
      default:
        throw new Error('Unsupported local PDF operation.')
    }
  } catch (error) {
    throw normalizePdfError(error)
  } finally {
    await loadingTask.destroy()
  }
}

self.addEventListener('message', async ({ data }) => {
  try {
    const blob = await processPdf(data.file, data.operation, data.options || {})
    self.postMessage({ type: 'success', blob })
  } catch (error) {
    console.error('[converter:pdf-tools]', error)
    self.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : 'The local PDF operation failed.',
    })
  }
})
