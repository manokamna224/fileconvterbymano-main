import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const MAX_FILE_BYTES = 100 * 1024 * 1024
const MAX_PAGES = 200
const MAX_PAGE_PIXELS = 40_000_000
const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024
const MIME_TYPES = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

function abortError() {
  return new DOMException('Conversion cancelled.', 'AbortError')
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError()
}

function normalizePdfError(error) {
  if (error?.name === 'PasswordException') {
    return new Error('This PDF is password-protected. Unlock the PDF first, then try again.')
  }
  if (['InvalidPDFException', 'MissingPDFException', 'FormatError'].includes(error?.name)) {
    return new Error('This PDF is empty, corrupted, or unsupported.')
  }
  return error instanceof Error ? error : new Error('PDF rendering failed.')
}

async function validatePdfFile(file) {
  if (!file || file.size === 0) throw new Error('The selected file is empty.')
  if (file.size > MAX_FILE_BYTES) throw new Error('Choose a PDF smaller than 100 MB.')
  if (file.size < 5) throw new Error('This file is not a valid PDF. The PDF signature is missing.')

  const header = new Uint8Array(await file.slice(0, 5).arrayBuffer())
  if (String.fromCharCode(...header) !== '%PDF-') {
    throw new Error('This file is not a valid PDF. The PDF signature is missing.')
  }
}

function clampDpi(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.min(300, Math.max(72, parsed)) : 150
}

function validateFormat(format) {
  if (!Object.hasOwn(MIME_TYPES, format)) throw new Error('Choose JPEG, PNG, or WebP output.')
}

async function renderOnMainThread(buffer, format, dpi, onProgress, signal) {
  throwIfAborted(signal)

  let pdfDocument
  let loadingTask
  try {
    loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) })
    loadingTask.onPassword = (updatePassword) => {
      const error = new Error('This PDF is password-protected. Unlock the PDF first, then try again.')
      error.name = 'PasswordException'
      updatePassword(error)
    }
    pdfDocument = await loadingTask.promise
    const pageCount = pdfDocument.numPages
    if (!pageCount) throw new Error('This PDF contains no pages.')
    if (pageCount > MAX_PAGES) throw new Error(`This PDF has ${pageCount} pages. The limit is ${MAX_PAGES} pages.`)

    const zip = (await import('jszip')).default
    const archive = new zip()
    let totalBytes = 0
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
      throwIfAborted(signal)
      onProgress(`Rendering page ${pageNumber} of ${pageCount}…`)
      const page = await pdfDocument.getPage(pageNumber)
      let canvas
      let renderTask
      const cancelRender = () => renderTask?.cancel()
      signal?.addEventListener('abort', cancelRender, { once: true })
      try {
        const viewport = page.getViewport({ scale: dpi / 72 })
        const width = Math.ceil(viewport.width)
        const height = Math.ceil(viewport.height)
        if (!width || !height || width * height > MAX_PAGE_PIXELS) {
          throw new Error(`Page ${pageNumber} is too large to render safely at ${dpi} DPI. Choose a lower resolution.`)
        }

        canvas = globalThis.document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d', { alpha: format !== 'jpeg' })
        if (!context) throw new Error('This browser could not create a canvas.')
        if (format === 'jpeg') {
          context.fillStyle = '#fff'
          context.fillRect(0, 0, width, height)
        }
        renderTask = page.render({
          canvasContext: context,
          viewport,
          background: format === 'jpeg' ? 'rgb(255, 255, 255)' : undefined,
        })
        await renderTask.promise
        throwIfAborted(signal)

        const imageBlob = await new Promise((resolve, reject) => {
          canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('The browser could not encode this page.')), MIME_TYPES[format], format === 'jpeg' ? 0.92 : undefined)
        })
        throwIfAborted(signal)
        if (imageBlob.type !== MIME_TYPES[format]) {
          throw new Error(`${format.toUpperCase()} encoding is not supported by this browser. Choose another image format.`)
        }
        totalBytes += imageBlob.size
        if (totalBytes > MAX_ARCHIVE_BYTES) {
          throw new Error('The rendered images exceed the safe 256 MB ZIP limit. Choose a lower DPI or split the PDF.')
        }
        const extension = format === 'jpeg' ? 'jpg' : format
        archive.file(`page-${String(pageNumber).padStart(3, '0')}.${extension}`, imageBlob)
      } catch (error) {
        if (signal?.aborted) throw abortError()
        throw normalizePdfError(error)
      } finally {
        signal?.removeEventListener('abort', cancelRender)
        page.cleanup()
        if (canvas) {
          canvas.width = 0
          canvas.height = 0
          canvas = null
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    throwIfAborted(signal)
    return await archive.generateAsync({ type: 'blob', compression: 'STORE' })
  } catch (error) {
    throw normalizePdfError(error)
  } finally {
    await loadingTask?.destroy()
  }
}

export async function renderPdfToImages(file, { format, dpi, onProgress = () => {}, signal } = {}) {
  await validatePdfFile(file)
  validateFormat(format)
  throwIfAborted(signal)

  const buffer = await file.arrayBuffer()
  throwIfAborted(signal)
  const renderDpi = clampDpi(dpi)
  onProgress('Opening PDF…')
  return renderOnMainThread(buffer, format, renderDpi, onProgress, signal)
}
