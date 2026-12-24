export type SpreadsheetOperation =
  | 'csv-to-xlsx'
  | 'xlsx-to-csv'
  | 'csv-to-json'
  | 'json-to-csv'
  | 'xlsx-to-json'
  | 'json-to-xlsx'

export type SpreadsheetConversionResult = {
  blob: Blob
  extension: string
}

export function convertSpreadsheetFile(
  file: File,
  operation: SpreadsheetOperation,
  includeCsvBom: boolean,
): Promise<SpreadsheetConversionResult> {
  return new Promise((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('../workers/spreadsheet.worker.js', import.meta.url), { type: 'module' })
    } catch {
      reject(new Error('Local spreadsheet conversion could not start. Your file was not uploaded; try a browser that supports Web Workers.'))
      return
    }

    const finish = (callback: () => void) => {
      worker.terminate()
      callback()
    }

    worker.onmessage = (event: MessageEvent<
      | { type: 'success'; blob: Blob; extension: string }
      | { type: 'error'; message: string }
    >) => {
      const result = event.data
      if (result.type === 'error') {
        const { message } = result
        finish(() => reject(new Error(message)))
        return
      }
      const { blob, extension } = result
      finish(() => resolve({ blob, extension }))
    }

    worker.onerror = () => {
      finish(() => reject(new Error(
        'Local spreadsheet conversion failed unexpectedly. Your file was not uploaded; please retry or use a different file.',
      )))
    }
    worker.onmessageerror = () => {
      finish(() => reject(new Error(
        'The local spreadsheet worker returned an unreadable result. Your file was not uploaded; please retry.',
      )))
    }

    try {
      worker.postMessage({ file, operation, includeCsvBom })
    } catch {
      finish(() => reject(new Error(
        'The local spreadsheet worker could not receive this file. Your file was not uploaded; try a smaller file.',
      )))
    }
  })
}
