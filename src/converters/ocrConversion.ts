export type LocalOcrOperation =
  | 'image-ocr-to-text'
  | 'image-ocr-to-pdf'
  | 'pdf-ocr-to-text'
  | 'pdf-ocr'

type OcrWorkerMessage =
  | { type: 'progress'; message: string }
  | { type: 'warning'; message: string }
  | { type: 'success'; blob: Blob }
  | { type: 'error'; message: string }

export function startLocalOcr(
  file: File,
  operation: LocalOcrOperation,
  language: string,
  onProgress: (message: string) => void,
  onWarning: (message: string) => void,
): { promise: Promise<Blob>; cancel: () => void } {
  let worker: Worker
  try {
    worker = new Worker(new URL('../workers/ocr.worker.js', import.meta.url), { type: 'module' })
  } catch {
    return {
      promise: Promise.reject(new Error('The local OCR worker could not start. Your file was not uploaded; reload the page and retry.')),
      cancel: () => {},
    }
  }

  let settled = false
  let rejectResult: (error: Error) => void = () => {}
  const finish = (callback: () => void) => {
    if (settled) return
    settled = true
    worker.terminate()
    callback()
  }

  const promise = new Promise<Blob>((resolve, reject) => {
    rejectResult = reject
    worker.onmessage = (event: MessageEvent<OcrWorkerMessage>) => {
      const message = event.data
      if (message?.type === 'progress') {
        onProgress(message.message)
      } else if (message?.type === 'warning') {
        onWarning(message.message)
      } else if (message?.type === 'error') {
        finish(() => reject(new Error(message.message)))
      } else if (message?.type === 'success') {
        if (!(message.blob instanceof Blob)) {
          finish(() => reject(new Error('Local OCR returned an invalid output. Your file was not uploaded; retry or use the API fallback.')))
          return
        }
        finish(() => resolve(message.blob))
      }
    }

    worker.onerror = (event) => {
      const languageName = language === 'eng+hin' ? 'English + Hindi' : language === 'hin' ? 'Hindi' : 'English'
      const offlineFailure = typeof navigator !== 'undefined'
        && !navigator.onLine
        && /initializ|language|traineddata|network|fetch/i.test(event.message || '')
      const message = offlineFailure
        ? `The ${languageName} OCR language data is not cached for offline use, or a local engine asset is missing. Connect to the internet and run OCR once to cache them, then retry offline.`
        : `Local OCR failed unexpectedly${event.message ? `: ${event.message}` : '.'} Your file was not uploaded; retry or use the API fallback.`
      finish(() => reject(new Error(message)))
    }
    worker.onmessageerror = () => {
      finish(() => reject(new Error(
        'The local OCR worker returned an unreadable result. Your file was not uploaded; please retry.',
      )))
    }

    try {
      worker.postMessage({ file, operation, language })
    } catch {
      finish(() => reject(new Error(
        'The local OCR worker could not receive this file. Your file was not uploaded; try a smaller file.',
      )))
    }
  })

  return {
    promise,
    cancel: () => finish(() => rejectResult(new Error('OCR cancelled. No output file was created.'))),
  }
}
