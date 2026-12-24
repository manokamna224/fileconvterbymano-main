import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

export type LocalPdfOperation =
  | 'pdf-watermark'
  | 'pdf-page-numbers'
  | 'pdf-to-text'
  | 'pdf-extract-images'

export type LocalPdfOptions = {
  watermark: string
  watermarkOpacity: number
  watermarkFontSize: number
  watermarkRotation: number
  watermarkColor: string
  watermarkPosition: string
  watermarkDiagonal: boolean
  pageNumberStart: number
  pageNumberFormat: string
  pageNumberVertical: string
  pageNumberHorizontal: string
  pageNumberFontSize: number
  pageNumberMargin: number
}

const MAX_FILE_BYTES = 100 * 1024 * 1024
const MAX_PAGES = 200
const MAX_IMAGE_PIXELS = 40_000_000
const MAX_IMAGE_ARCHIVE_BYTES = 256 * 1024 * 1024
const MAX_EXTRACTED_IMAGES = 2_000
const IMAGE_OPERATIONS = new Set([
  pdfjsLib.OPS.paintImageXObject,
  pdfjsLib.OPS.paintImageXObjectRepeat,
  pdfjsLib.OPS.paintInlineImageXObject,
  pdfjsLib.OPS.paintInlineImageXObjectGroup,
])

type EmbeddedImage = {
  width: number
  height: number
  data?: ArrayLike<number>
  kind: number
  bitmap?: ImageBitmap
}

function normalizePdfError(error: unknown): Error {
  const message = error instanceof Error ? error.message : ''
  const name = error instanceof Error ? error.name : ''
  if (name === 'PasswordException' || /encrypt|password|credential/i.test(message)) {
    return new Error('This PDF is password-protected or encrypted. Unlock the PDF first, then try again.')
  }
  if (
    ['InvalidPDFException', 'MissingPDFException', 'FormatError'].includes(name)
    || /invalid pdf structure|invalid cross-reference|unexpected eof|missing trailer|invalid startxref/i.test(message)
  ) {
    return new Error('This PDF is empty, corrupted, or unsupported. No output was created.')
  }
  return error instanceof Error ? error : new Error('The PDF operation failed.')
}

async function extractPdfImages(
  file: File,
  onProgress: (message: string) => void,
): Promise<Blob> {
  if (!file || file.size === 0) throw new Error('The selected PDF is empty.')
  if (file.size > MAX_FILE_BYTES) throw new Error('PDF tools are limited to 100 MB per file.')
  if (file.size < 5) throw new Error('This file is not a valid PDF. The PDF signature is missing.')
  const header = new Uint8Array(await file.slice(0, 5).arrayBuffer())
  if (String.fromCharCode(...header) !== '%PDF-') {
    throw new Error('This file is not a valid PDF. The PDF signature is missing.')
  }

  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })

  let pdfDocument: pdfjsLib.PDFDocumentProxy | null = null
  try {
    pdfDocument = await loadingTask.promise
    if (!pdfDocument.numPages) throw new Error('This PDF contains no pages.')
    if (pdfDocument.numPages > MAX_PAGES) {
      throw new Error(`This PDF has ${pdfDocument.numPages} pages. The limit is ${MAX_PAGES} pages.`)
    }

    const { default: JSZip } = await import('jszip')
    const archive = new JSZip()
    const state = { imageCount: 0, totalBytes: 0 }

    for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber += 1) {
      onProgress(`Extracting images from page ${pageNumber} of ${pdfDocument.numPages}…`)
      const page = await pdfDocument.getPage(pageNumber)
      try {
        const operatorList = await page.getOperatorList()
        const resourceIds = new Set<string>()
        let pageImageNumber = 0

        for (let operatorIndex = 0; operatorIndex < operatorList.fnArray.length; operatorIndex += 1) {
          if (!IMAGE_OPERATIONS.has(operatorList.fnArray[operatorIndex])) continue
          const firstArgument = operatorList.argsArray[operatorIndex]?.[0]
          const objectId = typeof firstArgument === 'string' ? firstArgument : null
          const uniqueId = objectId || `inline-${operatorIndex}`
          if (resourceIds.has(uniqueId)) continue
          resourceIds.add(uniqueId)

          let imageValue: unknown = firstArgument
          if (objectId) {
            const imageObjects = page.objs as {
              get: (id: string, callback?: (value: unknown) => void) => unknown
            }
            try {
              imageValue = imageObjects.get(objectId)
            } catch {
              imageValue = await new Promise((resolve) => imageObjects.get(objectId, resolve))
            }
          }
          let canvas: HTMLCanvasElement | null = null
          try {
            if (!imageValue || typeof imageValue !== 'object') continue
            if (state.imageCount >= MAX_EXTRACTED_IMAGES) {
              throw new Error(`The PDF contains more than ${MAX_EXTRACTED_IMAGES} images; split it into smaller files.`)
            }
            const image = imageValue as EmbeddedImage
            if (!image.width || !image.height || image.width * image.height > MAX_IMAGE_PIXELS) {
              throw new Error('An embedded image is too large to export safely.')
            }
            const bitmap = image.bitmap
              || (typeof ImageBitmap === 'function' && imageValue instanceof ImageBitmap ? imageValue : null)
            const imageCanvas = document.createElement('canvas')
            canvas = imageCanvas
            imageCanvas.width = image.width
            imageCanvas.height = image.height
            const context = imageCanvas.getContext('2d')
            if (!context) throw new Error('The browser could not create an image canvas.')
            if (bitmap) {
              context.drawImage(bitmap, 0, 0)
            } else {
              if (!image.data) throw new Error('An embedded image format could not be decoded.')
              const rgba = new Uint8ClampedArray(image.width * image.height * 4)
              if (image.kind === pdfjsLib.ImageKind.RGBA_32BPP) {
                rgba.set(image.data)
              } else if (image.kind === pdfjsLib.ImageKind.RGB_24BPP) {
                for (let source = 0, target = 0; target < rgba.length; source += 3, target += 4) {
                  rgba[target] = image.data[source]
                  rgba[target + 1] = image.data[source + 1]
                  rgba[target + 2] = image.data[source + 2]
                  rgba[target + 3] = 255
                }
              } else if (image.kind === pdfjsLib.ImageKind.GRAYSCALE_1BPP) {
                for (let pixel = 0; pixel < image.width * image.height; pixel += 1) {
                  const value = (image.data[pixel >> 3] >> (7 - (pixel & 7))) & 1 ? 255 : 0
                  const target = pixel * 4
                  rgba[target] = value
                  rgba[target + 1] = value
                  rgba[target + 2] = value
                  rgba[target + 3] = 255
                }
              } else {
                throw new Error('An embedded image uses an unsupported pixel format.')
              }
              context.putImageData(new ImageData(rgba, image.width, image.height), 0, 0)
            }

            const blob = await new Promise<Blob>((resolve, reject) => {
              imageCanvas.toBlob(
                (result) => result ? resolve(result) : reject(new Error('The browser could not encode an embedded image.')),
                'image/png',
              )
            })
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
            }
            const image = imageValue as EmbeddedImage | null
            const bitmap = image?.bitmap
              || (typeof ImageBitmap === 'function' && imageValue instanceof ImageBitmap ? imageValue : null)
            if (bitmap && 'close' in bitmap && typeof bitmap.close === 'function') bitmap.close()
            imageValue = null
          }
        }
      } finally {
        page.cleanup()
      }
      await new Promise((resolve) => setTimeout(resolve, 0))
    }

    if (state.imageCount === 0) throw new Error('No embedded images were found in this PDF.')
    onProgress(`Packaging ${state.imageCount} extracted image${state.imageCount === 1 ? '' : 's'}…`)
    return await archive.generateAsync({ type: 'blob', compression: 'STORE' })
  } catch (error) {
    throw normalizePdfError(error)
  } finally {
    await loadingTask.destroy()
  }
}

function isBlobLike(value: unknown): value is { arrayBuffer: () => Promise<ArrayBuffer>; type?: string } {
  return typeof value === 'object'
    && value !== null
    && 'arrayBuffer' in value
    && typeof value.arrayBuffer === 'function'
}

export function runLocalPdfOperation(
  file: File,
  operation: LocalPdfOperation,
  options: LocalPdfOptions,
  onProgress: (message: string) => void = () => {},
): Promise<Blob> {
  if (operation === 'pdf-extract-images') return extractPdfImages(file, onProgress)

  return new Promise((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('../workers/pdfLocalTools.worker.js', import.meta.url), { type: 'module' })
    } catch {
      reject(new Error('The local PDF worker could not start. Your file was not uploaded; reload the page and try again.'))
      return
    }

    let settled = false
    const finish = (callback: () => void) => {
      if (settled) return
      settled = true
      worker.terminate()
      callback()
    }

    worker.onmessage = async (event: MessageEvent<
      | { type: 'progress'; message: string }
      | { type: 'success'; blob: unknown }
      | { type: 'error'; message: string }
    >) => {
      if (event.data.type === 'progress') {
        onProgress(event.data.message)
      } else if (event.data.type === 'error') {
        const { message } = event.data
        finish(() => reject(new Error(message)))
      } else if (event.data.type === 'success') {
        const { blob } = event.data
        if (!(blob instanceof Blob) && !isBlobLike(blob)) {
          finish(() => reject(new Error('The local PDF worker returned an invalid output. Your file was not uploaded; retry or use the API fallback.')))
          return
        }
        try {
          const output = blob instanceof Blob
            ? blob
            : new Blob([await blob.arrayBuffer()], { type: blob.type || 'application/octet-stream' })
          finish(() => resolve(output))
        } catch {
          finish(() => reject(new Error('The local PDF worker output could not be read. Your file was not uploaded; retry or use the API fallback.')))
        }
      }
    }

    worker.onerror = (event) => {
      const message = event.message || 'unknown worker error'
      finish(() => reject(new Error(
        `Local PDF processing failed: ${message}. Your file was not uploaded; try again or use the API tool.`,
      )))
    }
    worker.onmessageerror = () => {
      finish(() => reject(new Error(
        'The local PDF worker returned an unreadable result. Your file was not uploaded; please retry.',
      )))
    }

    try {
      worker.postMessage({ file, operation, options })
    } catch {
      finish(() => reject(new Error(
        'The PDF could not be sent to the local worker. Your file was not uploaded; try a smaller file.',
      )))
    }
  })
}
