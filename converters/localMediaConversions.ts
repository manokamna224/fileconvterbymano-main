import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import PptxGenJS from 'pptxgenjs'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const MAX_PDF_BYTES = 100 * 1024 * 1024
const MAX_PDF_PAGES = 200
const MAX_PAGE_PIXELS = 40_000_000
const RENDER_DPI = 160
const HEIF_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'])
const AVIF_BRANDS = new Set(['avif', 'avis'])

type ImageFormat = 'heif' | 'avif'

function isAbortError(signal: AbortSignal) {
  return signal.aborted
}

function abortError() {
  return new Error('Conversion cancelled.')
}

async function validateImageContainer(file: File): Promise<ImageFormat> {
  if (!file.size) throw new Error('The selected image file is empty.')
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const boxType = String.fromCharCode(...header.subarray(4, 8))
  const brand = String.fromCharCode(...header.subarray(8, 12))
  if (header.length < 12 || boxType !== 'ftyp') {
    throw new Error('This file is not a valid HEIC, HEIF, or AVIF image. The ISO BMFF ftyp signature is missing.')
  }
  if (AVIF_BRANDS.has(brand)) return 'avif'
  if (HEIF_BRANDS.has(brand)) return 'heif'
  throw new Error(`Unsupported ISO BMFF image brand "${brand}". Use a HEIC, HEIF, or AVIF file.`)
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('The browser could not encode this image as JPEG.'))
        return
      }
      if (blob.type !== 'image/jpeg') {
        reject(new Error('The browser does not support JPEG encoding for this image.'))
        return
      }
      resolve(blob)
    }, 'image/jpeg', quality / 100)
  })
}

async function decodedImageToJpeg(source: Blob, quality: number): Promise<Blob> {
  let bitmap: ImageBitmap | null = null
  let canvas: HTMLCanvasElement | null = null
  try {
    bitmap = await createImageBitmap(source)
    if (!bitmap.width || !bitmap.height) throw new Error('The image has no drawable pixels.')
    canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('This browser could not create a canvas to encode the image.')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0)
    return await canvasToJpeg(canvas, quality)
  } finally {
    bitmap?.close()
    if (canvas) {
      canvas.width = 0
      canvas.height = 0
      canvas = null
    }
  }
}

export async function convertHeifToJpeg(file: File, quality: number): Promise<Blob> {
  const format = await validateImageContainer(file)
  if (format === 'avif') {
    let bitmap: ImageBitmap | null = null
    let canvas: HTMLCanvasElement | null = null
    try {
      bitmap = await createImageBitmap(file)
      if (!bitmap.width || !bitmap.height) throw new Error('The AVIF image has no drawable pixels.')
      canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const context = canvas.getContext('2d', { alpha: false })
      if (!context) throw new Error('This browser could not create a canvas to encode the AVIF image.')
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(bitmap, 0, 0)
      return await canvasToJpeg(canvas, quality)
    } catch (error) {
      if (error instanceof Error && /ftyp|brand|canvas|encode|pixels/i.test(error.message)) throw error
      throw new Error('This browser could not decode this AVIF variant. Try an up-to-date browser or use the API fallback.')
    } finally {
      bitmap?.close()
      if (canvas) {
        canvas.width = 0
        canvas.height = 0
        canvas = null
      }
    }
  }

  try {
    const { default: heic2any } = await import('heic2any')
    const decoded = await heic2any({ blob: file, toType: 'image/png' })
    if (Array.isArray(decoded)) {
      throw new Error('This HEIF file contains multiple images. Convert each image separately.')
    }
    return await decodedImageToJpeg(decoded, quality)
  } catch (error) {
    if (error instanceof Error && /multiple images|canvas|JPEG/i.test(error.message)) throw error
    throw new Error('The browser could not decode this HEIC/HEIF variant. Try an up-to-date browser or use the API fallback.')
  }
}

function normalizePdfError(error: unknown, passwordRequested: boolean): Error {
  if (
    passwordRequested
    || (error instanceof Error && (error.name === 'PasswordException' || /encrypt|password|credential/i.test(error.message)))
  ) {
    return new Error('This PDF is encrypted or password-protected. Unlock it first, then try again.')
  }
  if (
    error instanceof Error
    && (
      ['InvalidPDFException', 'MissingPDFException', 'FormatError'].includes(error.name)
      || /invalid pdf structure|invalid cross-reference|unexpected eof|missing trailer|invalid startxref/i.test(error.message)
    )
  ) {
    return new Error('This PDF is empty, corrupted, or unsupported. No presentation was created.')
  }
  return error instanceof Error ? error : new Error('The PDF could not be read.')
}

export async function convertPdfToPptx(
  file: File,
  signal: AbortSignal,
  onProgress: (message: string) => void,
): Promise<Blob> {
  if (!file.size) throw new Error('The selected PDF file is empty.')
  if (file.size > MAX_PDF_BYTES) throw new Error('PDF-to-PPTX supports files up to 100 MB.')
  const signature = new Uint8Array(await file.slice(0, 5).arrayBuffer())
  if (String.fromCharCode(...signature) !== '%PDF-') {
    throw new Error('This file is not a valid PDF. The PDF signature is missing.')
  }
  if (isAbortError(signal)) throw abortError()

  let loadingTask: ReturnType<typeof pdfjsLib.getDocument> | null = null
  let document: pdfjsLib.PDFDocumentProxy | null = null
  let passwordRequested = false
  let passwordAttempts = 0
  let activeRender: ReturnType<pdfjsLib.PDFPageProxy['render']> | null = null
  let abortHandler: (() => void) | null = null
  const pptx = new PptxGenJS()

  try {
    const data = new Uint8Array(await file.arrayBuffer())
    loadingTask = pdfjsLib.getDocument({ data })
    loadingTask.onPassword = (updatePassword: (password: string) => void) => {
      passwordRequested = true
      passwordAttempts += 1
      updatePassword(passwordAttempts === 1 ? '' : 'invalid-password')
    }
    abortHandler = () => activeRender?.cancel()
    signal.addEventListener('abort', abortHandler)

    try {
      document = await loadingTask.promise
      if (passwordRequested) {
        throw new Error('This PDF is encrypted or password-protected. Unlock it first, then try again.')
      }
      if (!document.numPages) throw new Error('This PDF contains no pages.')
      if (document.numPages > MAX_PDF_PAGES) {
        throw new Error(`This PDF has ${document.numPages} pages. The limit is ${MAX_PDF_PAGES} pages.`)
      }

      let slideWidth = 0
      let slideHeight = 0
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
        if (isAbortError(signal)) throw abortError()
        onProgress(`Rendering page ${pageNumber} of ${document.numPages}…`)
        const page = await document.getPage(pageNumber)
        if (isAbortError(signal)) {
          page.cleanup()
          throw abortError()
        }
        let canvas: HTMLCanvasElement | null = null
        let imageData = ''
        try {
          const pageDimensions = page.getViewport({ scale: 1 })
          if (pageNumber === 1) {
            slideWidth = pageDimensions.width / 72
            slideHeight = pageDimensions.height / 72
            if (!slideWidth || !slideHeight) throw new Error('The PDF page dimensions are invalid.')
            pptx.defineLayout({ name: 'PDF_PAGE', width: slideWidth, height: slideHeight })
            pptx.layout = 'PDF_PAGE'
          }

          const viewport = page.getViewport({ scale: RENDER_DPI / 72 })
          const width = Math.ceil(viewport.width)
          const height = Math.ceil(viewport.height)
          if (!width || !height || width * height > MAX_PAGE_PIXELS) {
            throw new Error(`Page ${pageNumber} is too large to render safely at ${RENDER_DPI} DPI.`)
          }

          canvas = window.document.createElement('canvas')
          canvas.width = width
          canvas.height = height
          const context = canvas.getContext('2d', { alpha: false })
          if (!context) throw new Error('This browser could not create a canvas for PDF rendering.')
          context.fillStyle = '#fff'
          context.fillRect(0, 0, width, height)
          activeRender = page.render({
            canvas,
            canvasContext: context,
            viewport,
            background: 'rgb(255,255,255)',
          })
          await activeRender.promise
          activeRender = null
          if (isAbortError(signal)) throw abortError()

          imageData = canvas.toDataURL('image/jpeg', 0.86)
          const imageScale = Math.min(slideWidth / pageDimensions.width, slideHeight / pageDimensions.height)
          const imageWidth = pageDimensions.width * imageScale
          const imageHeight = pageDimensions.height * imageScale
          const slide = pptx.addSlide()
          slide.background = { color: 'FFFFFF' }
          slide.addImage({
            data: imageData,
            x: (slideWidth - imageWidth) / 2,
            y: (slideHeight - imageHeight) / 2,
            w: imageWidth,
            h: imageHeight,
          })
        } finally {
          activeRender = null
          page.cleanup()
          imageData = ''
          if (canvas) {
            canvas.width = 0
            canvas.height = 0
            canvas = null
          }
        }
        await new Promise((resolve) => window.setTimeout(resolve, 0))
      }

      if (isAbortError(signal)) throw abortError()
      onProgress('Writing the PowerPoint file…')
      const output = await pptx.write({ outputType: 'blob' })
      if (isAbortError(signal)) throw abortError()
      if (!(output instanceof Blob)) throw new Error('The browser did not produce a valid PowerPoint file.')
      return output
    } catch (error) {
      if (isAbortError(signal)) throw abortError()
      throw normalizePdfError(error, passwordRequested)
    }
  } finally {
    if (abortHandler) signal.removeEventListener('abort', abortHandler)
    activeRender = null
    await loadingTask?.destroy()
    document = null
  }
}
