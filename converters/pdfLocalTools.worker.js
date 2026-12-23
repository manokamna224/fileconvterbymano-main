import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { degrees, PDFDocument, rgb, StandardFonts } from 'pdf-lib'
import JSZip from 'jszip'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const MAX_FILE_BYTES = 100 * 1024 * 1024
const MAX_PAGES = 200
const MAX_IMAGE_PIXELS = 40_000_000
const MAX_IMAGE_ARCHIVE_BYTES = 256 * 1024 * 1024
const MAX_EXTRACTED_IMAGES = 2_000
const IMAGE_OPERATIONS = new Set([
  pdfjsLib.OPS.paintImageXObject,
  pdfjsLib.OPS.paintImageXObjectRepeat,
  pdfjsLib.OPS.paintJpegXObject,
  pdfjsLib.OPS.paintInlineImageXObject,
  pdfjsLib.OPS.paintInlineImageXObjectGroup,
])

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
    throw new Error('This watermark contains characters the built-in PDF font cannot encode (such as Hindi). Unicode fonts are not embedded; use ASCII text or another PDF tool.')
  }
  const requestedFontSize = Math.max(6, Math.min(144, Number(options.watermarkFontSize) || 48))
  const opacity = Math.max(0, Math.min(1, Number(options.watermarkOpacity) || 0))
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

function waitForPageObject(page, objectId) {
  try {
    return Promise.resolve(page.objs.get(objectId))
  } catch {
    return new Promise((resolve, reject) => {
      try {
        page.objs.get(objectId, resolve)
      } catch (error) {
        reject(error)
      }
    })
  }
}

function imageDataToCanvas(image) {
  const bitmap = image.bitmap
    || (typeof ImageBitmap === 'function' && image instanceof ImageBitmap ? image : null)
  const { width, height, data, kind } = image
  if (!width || !height || width * height > MAX_IMAGE_PIXELS) {
    throw new Error('An embedded image is too large to export safely.')
  }
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('The browser could not create an image canvas.')
  if (bitmap) {
    context.drawImage(bitmap, 0, 0)
    return canvas
  }
  if (!data) throw new Error('An embedded image format could not be decoded.')

  const rgba = new Uint8ClampedArray(width * height * 4)
  if (kind === pdfjsLib.ImageKind.RGBA_32BPP) {
    rgba.set(data.subarray(0, rgba.length))
  } else if (kind === pdfjsLib.ImageKind.RGB_24BPP) {
    for (let source = 0, target = 0; target < rgba.length; source += 3, target += 4) {
      rgba[target] = data[source]
      rgba[target + 1] = data[source + 1]
      rgba[target + 2] = data[source + 2]
      rgba[target + 3] = 255
    }
  } else if (kind === pdfjsLib.ImageKind.GRAYSCALE_1BPP) {
    for (let pixel = 0; pixel < width * height; pixel += 1) {
      const value = (data[pixel >> 3] >> (7 - (pixel & 7))) & 1 ? 255 : 0
      const target = pixel * 4
      rgba[target] = value
      rgba[target + 1] = value
      rgba[target + 2] = value
      rgba[target + 3] = 255
    }
  } else {
    throw new Error('An embedded image uses an unsupported pixel format.')
  }
  context.putImageData(new ImageData(rgba, width, height), 0, 0)
  return canvas
}

async function extractPageImages(page, pageNumber, archive, state) {
  const operatorList = await page.getOperatorList()
  const resourceIds = new Set()
  let pageImageNumber = 0
  for (let operatorIndex = 0; operatorIndex < operatorList.fnArray.length; operatorIndex += 1) {
    if (!IMAGE_OPERATIONS.has(operatorList.fnArray[operatorIndex])) continue
    const args = operatorList.argsArray[operatorIndex]
    const firstArgument = args?.[0]
    const objectId = typeof firstArgument === 'string' ? firstArgument : null
    const uniqueId = objectId || `inline-${operatorIndex}`
    if (resourceIds.has(uniqueId)) continue
    resourceIds.add(uniqueId)

    let image = objectId ? await waitForPageObject(page, objectId) : firstArgument
    if (!image || typeof image !== 'object') continue
    let canvas
    try {
      if (state.imageCount >= MAX_EXTRACTED_IMAGES) {
        throw new Error(`The PDF contains more than ${MAX_EXTRACTED_IMAGES} images; split it into smaller files.`)
      }
      canvas = imageDataToCanvas(image)
      const blob = await canvas.convertToBlob({ type: 'image/png' })
      state.totalBytes += blob.size
      if (state.totalBytes > MAX_IMAGE_ARCHIVE_BYTES) {
        throw new Error('Extracted images exceed the safe 256 MB ZIP limit. Split the PDF into smaller files.')
      }
      state.imageCount += 1
      pageImageNumber += 1
      archive.file(
        `page-${String(pageNumber).padStart(3, '0')}-img-${String(pageImageNumber).padStart(2, '0')}.png`,
        blob,
      )
    } finally {
      if (canvas) {
        canvas.width = 0
        canvas.height = 0
        canvas = null
      }
      const bitmap = image?.bitmap
        || (typeof ImageBitmap === 'function' && image instanceof ImageBitmap ? image : null)
      if (bitmap && typeof bitmap.close === 'function') bitmap.close()
      image = null
    }
  }
}

async function extractImages(document) {
  const archive = new JSZip()
  const state = { imageCount: 0, totalBytes: 0 }
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    report(`Extracting images from page ${pageNumber} of ${document.numPages}…`)
    const page = await document.getPage(pageNumber)
    try {
      await extractPageImages(page, pageNumber, archive, state)
    } finally {
      page.cleanup()
    }
  }
  if (state.imageCount === 0) {
    throw new Error('No embedded images were found in this PDF.')
  }
  report(`Packaging ${state.imageCount} extracted image${state.imageCount === 1 ? '' : 's'}…`)
  return archive.generateAsync({ type: 'blob', compression: 'STORE' })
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
      case 'pdf-extract-images':
        return await extractImages(document)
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
    self.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : 'The local PDF operation failed.',
    })
  }
})
