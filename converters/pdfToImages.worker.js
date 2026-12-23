import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import JSZip from 'jszip'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const MAX_PAGES = 200
const MAX_PAGE_PIXELS = 40_000_000
const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024
const MIME_TYPES = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

self.addEventListener('message', async ({ data }) => {
  if (data.type !== 'render') return

  let document
  let loadingTask
  try {
    loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(data.buffer) })
    loadingTask.onPassword = (updatePassword) => {
      const error = new Error('This PDF is password-protected. Unlock the PDF first, then try again.')
      error.name = 'PasswordException'
      updatePassword(error)
    }
    document = await loadingTask.promise
    const pageCount = document.numPages
    if (!pageCount) throw new Error('This PDF contains no pages.')
    if (pageCount > MAX_PAGES) throw new Error(`This PDF has ${pageCount} pages. The limit is ${MAX_PAGES} pages.`)

    const zip = new JSZip()
    let totalBytes = 0
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
      self.postMessage({ type: 'progress', pageNumber, pageCount })
      const page = await document.getPage(pageNumber)
      let canvas
      try {
        const viewport = page.getViewport({ scale: data.dpi / 72 })
        const width = Math.ceil(viewport.width)
        const height = Math.ceil(viewport.height)
        if (!width || !height || width * height > MAX_PAGE_PIXELS) {
          throw new Error(`Page ${pageNumber} is too large to render safely at ${data.dpi} DPI. Choose a lower resolution.`)
        }

        canvas = new OffscreenCanvas(width, height)
        const context = canvas.getContext('2d', { alpha: data.format !== 'jpeg' })
        if (!context) throw new Error('This browser could not create an offscreen canvas.')
        if (data.format === 'jpeg') {
          context.fillStyle = '#fff'
          context.fillRect(0, 0, width, height)
        }
        await page.render({
          canvasContext: context,
          viewport,
          background: data.format === 'jpeg' ? 'rgb(255, 255, 255)' : undefined,
        }).promise

        let imageBlob = await canvas.convertToBlob({
          type: MIME_TYPES[data.format],
          ...(data.format === 'jpeg' ? { quality: 0.92 } : {}),
        })
        if (imageBlob.type !== MIME_TYPES[data.format]) {
          throw new Error(`${data.format.toUpperCase()} encoding is not supported by this browser. Choose another image format.`)
        }
        totalBytes += imageBlob.size
        if (totalBytes > MAX_ARCHIVE_BYTES) {
          throw new Error('The rendered images exceed the safe 256 MB ZIP limit. Choose a lower DPI or split the PDF.')
        }

        const extension = data.format === 'jpeg' ? 'jpg' : data.format
        zip.file(`page-${String(pageNumber).padStart(3, '0')}.${extension}`, imageBlob)
        imageBlob = null
      } finally {
        page.cleanup()
        if (canvas) {
          canvas.width = 0
          canvas.height = 0
          canvas = null
        }
      }
    }

    const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' })
    self.postMessage({ type: 'result', blob })
  } catch (error) {
    self.postMessage({
      type: 'error',
      name: error?.name || 'Error',
      message: error?.message || 'PDF rendering failed.',
    })
  } finally {
    await loadingTask?.destroy()
  }
})
