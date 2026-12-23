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
  return new Promise((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./pdfLocalTools.worker.js', import.meta.url), { type: 'module' })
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
