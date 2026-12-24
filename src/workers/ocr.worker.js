import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { PDFDocument } from 'pdf-lib'
import { createWorker, OEM } from 'tesseract.js'
import UTIF from 'utif'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const MAX_FILE_BYTES = 100 * 1024 * 1024
const MAX_PAGES = 200
const MAX_PAGE_PIXELS = 40_000_000
const OCR_DPI = 250
const OCR_LANGUAGES = new Set(['eng', 'hin', 'eng+hin'])
const OCR_ASSET_ROOT = new URL('/assets/ocr/', self.location.origin).href

function report(message) {
  self.postMessage({ type: 'progress', message })
}

function normalizePdfError(error) {
  if (error?.name === 'PasswordException' || /encrypt|password|credential/i.test(error?.message || '')) {
    return new Error('This PDF is password-protected or encrypted. Unlock the PDF first, then try OCR again.')
  }
  if (
    ['InvalidPDFException', 'MissingPDFException', 'FormatError'].includes(error?.name)
    || /invalid pdf structure|invalid cross-reference|unexpected eof|missing trailer|invalid startxref/i.test(error?.message || '')
  ) {
    return new Error('This PDF is empty, corrupted, or unsupported. No OCR output was created.')
  }
  return error instanceof Error ? error : new Error('The PDF could not be read for OCR.')
}

function languageLabel(language) {
  if (language === 'eng+hin') return 'English + Hindi'
  return language === 'hin' ? 'Hindi' : 'English'
}

function reportTesseractProgress(message, currentPage, pageCount) {
  const fraction = Math.max(0, Math.min(1, Number(message.progress) || 0))
  const percent = Math.round(fraction * 100)
  const status = String(message.status || '')
  if (status === 'loading tesseract core') {
    report(`Loading the locally bundled OCR engine (${percent}%)…`)
  } else if (status === 'loading language traineddata') {
    const action = navigator.onLine ? 'Loading/downloading' : 'Loading cached'
    report(`${action} ${languageLabel(self.ocrLanguage)} OCR language data (${percent}%)…`)
  } else if (status === 'initializing api') {
    report(`Initializing the ${languageLabel(self.ocrLanguage)} OCR engine (${percent}%)…`)
  } else if (status === 'recognizing text' && currentPage && pageCount) {
    report(`Page ${currentPage} of ${pageCount} (${percent}%) — recognizing text…`)
  }
}

async function createOcrEngine(language, currentPageRef, pageCountRef) {
  self.ocrLanguage = language
  return createWorker(language, OEM.LSTM_ONLY, {
    workerPath: `${OCR_ASSET_ROOT}worker.min.js`,
    corePath: `${OCR_ASSET_ROOT}core`,
    langPath: `${OCR_ASSET_ROOT}lang`,
    cachePath: 'fileconverter-ocr-v1',
    cacheMethod: 'write',
    gzip: false,
    workerBlobURL: false,
    logger: (message) => reportTesseractProgress(message, currentPageRef.value, pageCountRef.value),
  })
}

function normalizeOcrError(error, language) {
  if (error?.name === 'PasswordException' || /encrypt|password|credential/i.test(error?.message || '')) {
    return normalizePdfError(error)
  }
  if (!navigator.onLine && /network|fetch|traineddata|language|failed to load|initializ/i.test(error?.message || '')) {
    return new Error(
      `The ${languageLabel(language)} OCR language data or engine assets are not cached for offline use. Connect to the internet and run OCR once to cache them, then retry offline.`,
    )
  }
  if (/failed to fetch|network error while fetching|response code/i.test(error?.message || '')) {
    return new Error(`Could not load the local ${languageLabel(language)} OCR assets. Check your connection and retry; no file was uploaded.`)
  }
  return error instanceof Error ? error : new Error('Local OCR failed. No output file was created.')
}

async function validateFile(file, operation) {
  if (!file || file.size === 0) throw new Error('The selected file is empty.')
  if (file.size > MAX_FILE_BYTES) throw new Error('OCR files are limited to 100 MB each.')
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  if (operation.startsWith('pdf-')) {
    if (header.length < 5 || String.fromCharCode(...header.subarray(0, 5)) !== '%PDF-') {
      throw new Error('This file is not a valid PDF. The PDF signature is missing.')
    }
    return 'pdf'
  }

  const isPng = header.length >= 8
    && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => header[index] === value)
  const isJpeg = header.length >= 3 && header[0] === 255 && header[1] === 216 && header[2] === 255
  const isWebp = header.length >= 12
    && String.fromCharCode(...header.subarray(0, 4)) === 'RIFF'
    && String.fromCharCode(...header.subarray(8, 12)) === 'WEBP'
  const isBmp = header.length >= 2 && String.fromCharCode(...header.subarray(0, 2)) === 'BM'
  const isTiff = header.length >= 4
    && (
      (header[0] === 0x49 && header[1] === 0x49 && [0x2a, 0x2b].includes(header[2]) && header[3] === 0)
      || (header[0] === 0x4d && header[1] === 0x4d && header[2] === 0 && [0x2a, 0x2b].includes(header[3]))
    )
  if (!isPng && !isJpeg && !isWebp && !isBmp && !isTiff) {
    throw new Error('This file is not a supported image. Use a valid PNG, JPEG, WebP, TIFF, or BMP file.')
  }
  if (isTiff) return 'tiff'
  if (isPng) return 'png'
  if (isJpeg) return 'jpeg'
  if (isWebp) return 'webp'
  return 'bmp'
}

function checkPagePixels(width, height, pageNumber) {
  if (!width || !height || width * height > MAX_PAGE_PIXELS) {
    throw new Error(`Page ${pageNumber} is too large to OCR safely. Reduce the image dimensions or split the file.`)
  }
}

async function imageBlobFromTiffPage(buffer, ifd, pageNumber) {
  UTIF.decodeImage(buffer, ifd)
  checkPagePixels(ifd.width, ifd.height, pageNumber)
  const pixels = UTIF.toRGBA8(ifd)
  const canvas = new OffscreenCanvas(ifd.width, ifd.height)
  try {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('This browser could not create an offscreen canvas for TIFF OCR.')
    context.putImageData(new ImageData(new Uint8ClampedArray(pixels), ifd.width, ifd.height), 0, 0)
    return await canvas.convertToBlob({ type: 'image/png' })
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

async function recognizePage(engine, image, pageNumber, pageCount, outputPdf, outputDocument, state) {
  state.currentPage.value = pageNumber
  state.pageCount.value = pageCount
  report(`Page ${pageNumber} of ${pageCount} (0%) — starting OCR…`)
  const result = await engine.recognize(
    image,
    outputPdf ? { pdfTitle: 'Searchable OCR' } : {},
    outputPdf ? { pdf: true } : {},
  )
  const text = String(result.data.text || '').trim()
  if (text) state.textPages.push({ pageNumber, text })

  if (outputPdf) {
    if (!result.data.pdf?.length) throw new Error(`OCR did not create a searchable PDF for page ${pageNumber}.`)
    const pageDocument = await PDFDocument.load(new Uint8Array(result.data.pdf))
    const pages = await outputDocument.copyPages(pageDocument, pageDocument.getPageIndices())
    for (const page of pages) outputDocument.addPage(page)
  }
  report(`Page ${pageNumber} of ${pageCount} (100%) — complete.`)
}

async function finishResult(outputPdf, outputDocument, textPages, pageCount) {
  if (!textPages.some(({ text }) => text)) {
    throw new Error('No readable text was recognized. Check the image quality and selected OCR language.')
  }
  if (outputPdf) {
    const bytes = await outputDocument.save()
    if (!bytes.length) throw new Error('OCR did not create a searchable PDF.')
    return new Blob([bytes], { type: 'application/pdf' })
  }
  const output = textPages
    .map(({ pageNumber, text }) => pageCount > 1 ? `--- Page ${pageNumber} ---\n${text}` : text)
    .join('\n\n')
  return new Blob([output], { type: 'text/plain;charset=utf-8' })
}

async function processImage(file, operation, engine, state, imageFormat) {
  const outputPdf = operation === 'image-ocr-to-pdf'
  const outputDocument = outputPdf ? await PDFDocument.create() : null
  const textPages = []
  if (imageFormat === 'tiff') {
    let buffer = await file.arrayBuffer()
    const ifds = UTIF.decode(buffer)
    if (!ifds.length) throw new Error('This TIFF image contains no readable pages.')
    if (ifds.length > MAX_PAGES) throw new Error(`This TIFF contains ${ifds.length} pages. The limit is ${MAX_PAGES} pages.`)
    state.pageCount.value = ifds.length
    try {
      for (const [index, ifd] of ifds.entries()) {
        let blob = null
        try {
          blob = await imageBlobFromTiffPage(buffer, ifd, index + 1)
          await recognizePage(engine, blob, index + 1, ifds.length, outputPdf, outputDocument, { ...state, textPages })
        } finally {
          blob = null
          ifd.data = null
        }
      }
    } finally {
      buffer = null
    }
    return finishResult(outputPdf, outputDocument, textPages, ifds.length)
  }

  await recognizePage(engine, file, 1, 1, outputPdf, outputDocument, { ...state, textPages })
  return finishResult(outputPdf, outputDocument, textPages, 1)
}

async function openPdf(file) {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  loadingTask.onPassword = (updatePassword) => {
    const error = new Error('This PDF is password-protected or encrypted. Unlock the PDF first, then try OCR.')
    error.name = 'PasswordException'
    updatePassword(error)
  }
  try {
    const document = await loadingTask.promise
    const pageCount = document.numPages
    if (!pageCount) throw new Error('This PDF contains no pages.')
    if (pageCount > MAX_PAGES) throw new Error(`This PDF has ${pageCount} pages. The limit is ${MAX_PAGES} pages.`)
    if (pageCount > 20) {
      self.postMessage({
        type: 'warning',
        message: `This PDF has ${pageCount} pages. In-browser OCR can take a few seconds per page.`,
      })
    }
    return { document, loadingTask, pageCount }
  } catch (error) {
    await loadingTask.destroy()
    throw normalizePdfError(error)
  }
}

async function processPdf(document, operation, engine, state, pageCount) {
  const outputPdf = operation === 'pdf-ocr'
  const outputDocument = outputPdf ? await PDFDocument.create() : null
  const textPages = []

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const page = await document.getPage(pageNumber)
    let canvas = null
    let imageBlob = null
    try {
      const viewport = page.getViewport({ scale: OCR_DPI / 72 })
      const width = Math.ceil(viewport.width)
      const height = Math.ceil(viewport.height)
      checkPagePixels(width, height, pageNumber)
      if (typeof OffscreenCanvas !== 'function') {
        throw new Error('This browser does not support offscreen PDF rendering required for local OCR.')
      }
      canvas = new OffscreenCanvas(width, height)
      const context = canvas.getContext('2d', { alpha: false })
      if (!context) throw new Error('This browser could not create an offscreen canvas for PDF OCR.')
      await page.render({ canvasContext: context, viewport, background: 'rgb(255,255,255)' }).promise
      imageBlob = await canvas.convertToBlob({ type: 'image/png' })
      await recognizePage(engine, imageBlob, pageNumber, pageCount, outputPdf, outputDocument, { ...state, textPages })
    } finally {
      page.cleanup()
      if (canvas) {
        canvas.width = 0
        canvas.height = 0
        canvas = null
      }
      imageBlob = null
    }
  }
  return finishResult(outputPdf, outputDocument, textPages, pageCount)
}

self.addEventListener('message', async ({ data }) => {
  let engine = null
  let loadingTask = null
  try {
    const { file, operation, language } = data
    if (!OCR_LANGUAGES.has(language)) throw new Error('Choose English, Hindi, or English + Hindi for OCR.')
    const fileFormat = await validateFile(file, operation)
    const state = {
      currentPage: { value: 0 },
      pageCount: { value: 0 },
      textPages: [],
    }
    let document = null
    let pageCount = 1
    if (operation.startsWith('pdf-')) {
      const opened = await openPdf(file)
      document = opened.document
      loadingTask = opened.loadingTask
      pageCount = opened.pageCount
      state.pageCount.value = pageCount
    }

    report(`Preparing local OCR for ${languageLabel(language)}…`)
    engine = await createOcrEngine(language, state.currentPage, state.pageCount)
    const result = operation.startsWith('pdf-')
      ? await processPdf(document, operation, engine, state, pageCount)
      : await processImage(file, operation, engine, state, fileFormat)
    self.postMessage({ type: 'success', blob: result })
  } catch (error) {
    console.error('[converter:ocr]', error)
    const message = normalizeOcrError(error, data?.language)
    self.postMessage({ type: 'error', message: message.message })
  } finally {
    if (engine) await engine.terminate()
    if (loadingTask) await loadingTask.destroy()
  }
})
