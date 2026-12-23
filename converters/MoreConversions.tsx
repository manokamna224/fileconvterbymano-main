import { useEffect, useRef, useState } from 'react'
import { convertFiles, downloadBlob } from '../conversionApi'
import { convertSpreadsheetFile, type SpreadsheetOperation } from './spreadsheetConversion'
import { startLocalOcr, type LocalOcrOperation } from './ocrConversion'
import { convertHeifToJpeg, convertPdfToPptx } from './localMediaConversions'
import ApiAvailabilityNotice from './ApiAvailabilityNotice'
import { useApiAvailability } from '../apiAvailability'
import './MoreConversions.css'

type ConversionRow = [id: string, label: string, extensions: string]
type ConversionGroup = { label: string; operations: ConversionRow[] }
type ConversionOperation = string
const MAX_BATCH_FILES = 10
const MAX_BATCH_BYTES = 100 * 1024 * 1024
const MAX_OCR_FILE_BYTES = 100 * 1024 * 1024
const MAX_PDF_TO_PPTX_BYTES = 100 * 1024 * 1024
const SPREADSHEET_OPERATIONS = new Set([
  'csv-to-xlsx',
  'xlsx-to-csv',
  'csv-to-json',
  'json-to-csv',
  'xlsx-to-json',
  'json-to-xlsx',
])

function isSpreadsheetOperation(operation: string): operation is SpreadsheetOperation {
  return SPREADSHEET_OPERATIONS.has(operation)
}

const GROUPS: ConversionGroup[] = [
  {
    label: 'Documents',
    operations: [
      ['html-to-pdf', 'HTML to PDF', '.html,.htm'],
      ['markdown-to-pdf', 'Markdown to PDF', '.md,.markdown'],
      ['markdown-to-docx', 'Markdown to DOCX', '.md,.markdown'],
      ['text-to-pdf', 'Text to PDF', '.txt'],
      ['rtf-to-pdf', 'RTF to PDF', '.rtf'],
      ['odt-to-pdf', 'ODT to PDF', '.odt'],
      ['xlsx-to-pdf', 'Excel to PDF', '.xlsx'],
      ['docx-to-xlsx', 'Word to Excel', '.docx'],
      ['xlsx-to-docx', 'Excel to Word', '.xlsx'],
    ],
  },
  {
    label: 'PDF and presentations',
    operations: [
      ['pdf-ocr', 'Scanned PDF to searchable PDF (local)', '.pdf'],
      ['pdf-ocr-to-docx', 'Scanned PDF to DOCX (API)', '.pdf'],
      ['pdf-ocr-to-text', 'Scanned PDF to text (local)', '.pdf'],
      ['pdf-to-excel', 'PDF tables to Excel (API)', '.pdf'],
      ['pdf-to-pptx', 'PDF pages to PowerPoint slides', '.pdf'],
      ['ppt-to-image', 'PowerPoint to images', '.ppt,.pptx'],
    ],
  },
  {
    label: 'Spreadsheets and data',
    operations: [
      ['csv-to-xlsx', 'CSV to Excel (local)', '.csv'],
      ['xlsx-to-csv', 'Excel to CSV (local)', '.xlsx'],
      ['csv-to-json', 'CSV to JSON (local)', '.csv'],
      ['json-to-csv', 'JSON to CSV (local)', '.json'],
      ['xlsx-to-json', 'Excel to JSON (local)', '.xlsx'],
      ['json-to-xlsx', 'JSON to Excel (local)', '.json'],
    ],
  },
  {
    label: 'Images and OCR',
    operations: [
      ['heic-to-jpg', 'HEIC / HEIF / AVIF to JPG', '.heic,.heif,.avif'],
      ['image-ocr-to-text', 'Image to text (local OCR)', '.jpg,.jpeg,.png,.webp,.bmp,.gif,.tif,.tiff,.heic,.heif,.avif'],
      ['image-ocr-to-pdf', 'Image to searchable PDF (local OCR)', '.jpg,.jpeg,.png,.webp,.bmp,.gif,.tif,.tiff,.heic,.heif,.avif'],
    ],
  },
]

const OUTPUT_EXTENSIONS: Record<string, string> = {
  'html-to-pdf': 'pdf',
  'markdown-to-pdf': 'pdf',
  'markdown-to-docx': 'docx',
  'text-to-pdf': 'pdf',
  'rtf-to-pdf': 'pdf',
  'odt-to-pdf': 'pdf',
  'xlsx-to-pdf': 'pdf',
  'docx-to-xlsx': 'xlsx',
  'xlsx-to-docx': 'docx',
  'pdf-ocr': 'pdf',
  'pdf-ocr-to-docx': 'docx',
  'pdf-ocr-to-text': 'txt',
  'pdf-to-excel': 'xlsx',
  'pdf-to-pptx': 'pptx',
  'ppt-to-image': 'zip',
  'csv-to-xlsx': 'xlsx',
  'xlsx-to-csv': 'csv',
  'csv-to-json': 'json',
  'json-to-csv': 'csv',
  'xlsx-to-json': 'json',
  'json-to-xlsx': 'xlsx',
  'heic-to-jpg': 'jpg',
  'image-ocr-to-text': 'txt',
  'image-ocr-to-pdf': 'pdf',
}

const OCR_OPERATIONS = new Set<string>([
  'pdf-ocr',
  'pdf-ocr-to-docx',
  'pdf-ocr-to-text',
  'image-ocr-to-text',
  'image-ocr-to-pdf',
])
const LOCAL_MEDIA_OPERATIONS = new Set(['heic-to-jpg', 'pdf-to-pptx'])

function isLocalOcrOperation(operation: string): operation is LocalOcrOperation {
  return operation === 'pdf-ocr'
    || operation === 'pdf-ocr-to-text'
    || operation === 'image-ocr-to-text'
    || operation === 'image-ocr-to-pdf'
}

function isBrowserOperation(operation: string) {
  return isSpreadsheetOperation(operation)
    || isLocalOcrOperation(operation)
    || LOCAL_MEDIA_OPERATIONS.has(operation)
}

export default function MoreConversions({ localOnly = false }: { localOnly?: boolean }) {
  const { apiStatus, apiAvailable } = useApiAvailability()
  const visibleGroups = localOnly
    ? GROUPS
      .map((group) => ({ ...group, operations: group.operations.filter(([id]) => isLocalOcrOperation(id)) }))
      .filter((group) => group.operations.length > 0)
    : GROUPS
  const [operation, setOperation] = useState<ConversionOperation>(localOnly ? 'image-ocr-to-text' : '')
  const [files, setFiles] = useState<File[]>([])
  const [batch, setBatch] = useState(false)
  const [language, setLanguage] = useState('eng')
  const [working, setWorking] = useState(false)
  const [localOcrActive, setLocalOcrActive] = useState(false)
  const [includeCsvBom, setIncludeCsvBom] = useState(true)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [progress, setProgress] = useState('')
  const [warning, setWarning] = useState('')
  const [apiFallbackAvailable, setApiFallbackAvailable] = useState(false)
  const localOcrCancelRef = useRef<(() => void) | null>(null)
  const localMediaCancelRef = useRef<AbortController | null>(null)
  const [localMediaActive, setLocalMediaActive] = useState(false)
  const [jpegQuality, setJpegQuality] = useState(90)
  const selected = visibleGroups.flatMap((group) => group.operations).find(([id]) => id === operation)
  const apiRequired = Boolean(operation) && !isBrowserOperation(operation)

  useEffect(() => () => localOcrCancelRef.current?.(), [])

  function chooseFiles(fileList: FileList | null) {
    if (apiRequired && !apiAvailable) return
    const incoming = Array.from(fileList || [])
    if (!incoming.length) return
    const extensions = selected?.[2].split(',') ?? []
    if (incoming.some((next) => !extensions.some((extension) => next.name.toLowerCase().endsWith(extension)))) {
      setFiles([])
      setError(`Choose files in one of these formats: ${extensions.join(', ')}.`)
      setStatus('')
      return
    }
    if (OCR_OPERATIONS.has(operation) && incoming.some((file) => file.size > MAX_OCR_FILE_BYTES)) {
      setFiles([])
      setError('OCR files are limited to 100 MB each.')
      setStatus('')
      return
    }
    if (batch && incoming.length > MAX_BATCH_FILES) {
      setFiles([])
      setError(`Batch conversion supports up to ${MAX_BATCH_FILES} files at a time.`)
      setStatus('')
      return
    }
    if (batch && incoming.reduce((total, file) => total + file.size, 0) > MAX_BATCH_BYTES) {
      setFiles([])
      setError('The combined batch input cannot exceed 100 MB.')
      setStatus('')
      return
    }
    if (operation === 'pdf-to-pptx' && incoming.some((file) => file.size > MAX_PDF_TO_PPTX_BYTES)) {
      setFiles([])
      setError('PDF-to-PPTX supports files up to 100 MB.')
      setStatus('')
      return
    }
    if (isSpreadsheetOperation(operation) && incoming.some((file) => file.size > MAX_BATCH_BYTES)) {
      setFiles([])
      setError('Spreadsheet conversion files are limited to 100 MB each.')
      setStatus('')
      return
    }
    if (operation.startsWith('json-') && incoming.some((file) => file.size > 20 * 1024 * 1024)) {
      setFiles([])
      setError('JSON inputs are limited to 20 MB.')
      setStatus('')
      return
    }
    setFiles(batch ? incoming : [incoming[0]])
    setError('')
    setStatus('')
    setProgress('')
    setWarning('')
    setApiFallbackAvailable(false)
  }

  function chooseOperation(nextOperation: ConversionOperation) {
    setOperation(nextOperation)
    if (nextOperation === 'pdf-to-pptx') setBatch(false)
    setFiles([])
    setError('')
    setStatus('')
    setProgress('')
    setWarning('')
    setApiFallbackAvailable(false)
  }

  async function convertOneFile(file: File) {
    if (operation === 'heic-to-jpg') {
      const blob = await convertHeifToJpeg(file, jpegQuality)
      return { blob, extension: 'jpg' }
    }
    if (operation === 'pdf-to-pptx') {
      const controller = new AbortController()
      localMediaCancelRef.current = controller
      setLocalMediaActive(true)
      try {
        const blob = await convertPdfToPptx(file, controller.signal, setProgress)
        return { blob, extension: 'pptx' }
      } finally {
        if (localMediaCancelRef.current === controller) localMediaCancelRef.current = null
        setLocalMediaActive(false)
      }
    }
    if (isSpreadsheetOperation(operation)) {
      const converted = await convertSpreadsheetFile(file, operation, includeCsvBom)
      return { blob: converted.blob, extension: converted.extension }
    }
    if (isLocalOcrOperation(operation)) {
      const job = startLocalOcr(
        file,
        operation,
        language,
        setProgress,
        setWarning,
      )
      localOcrCancelRef.current = job.cancel
      setLocalOcrActive(true)
      try {
        return { blob: await job.promise, extension: OUTPUT_EXTENSIONS[operation] }
      } finally {
        if (localOcrCancelRef.current === job.cancel) localOcrCancelRef.current = null
        setLocalOcrActive(false)
      }
    }
    const blob = await convertFiles(
      [file],
      operation,
      OCR_OPERATIONS.has(operation) ? { language } : {},
      (job) => setProgress(job.message),
    )
    return { blob, extension: OUTPUT_EXTENSIONS[operation] }
  }

  async function runConversion() {
    if (!selected || !files.length || (apiRequired && !apiAvailable)) return
    setWorking(true)
    setError('')
    setStatus('')
    setProgress('')
    setWarning('')
    setApiFallbackAvailable(false)
    try {
      if (batch) {
        const { default: JSZip } = await import('jszip')
        const zip = new JSZip()
        for (const [index, file] of files.entries()) {
          setProgress(`Converting ${index + 1} of ${files.length}: ${file.name}`)
          let result: { blob: Blob; extension: string }
          try {
            result = await convertOneFile(file)
          } catch (conversionError) {
            const reason = conversionError instanceof Error ? conversionError.message : 'Conversion failed.'
            throw new Error(`Could not convert ${file.name}: ${reason}`)
          }
          const safeName = file.name.replace(/[<>:"/\\|?*]+/g, '_').replace(/\.[^.]+$/, '')
          zip.file(`${String(index + 1).padStart(2, '0')}-${safeName}.${result.extension}`, result.blob)
        }
        downloadBlob(await zip.generateAsync({ type: 'blob' }), 'converted-files.zip')
        setStatus(`${files.length} files converted. Your ZIP download has started.`)
      } else {
        const result = await convertOneFile(files[0])
        downloadBlob(result.blob, `converted.${result.extension}`)
        setStatus(isSpreadsheetOperation(operation) || isLocalOcrOperation(operation) || LOCAL_MEDIA_OPERATIONS.has(operation)
          ? 'Converted locally in your browser. Your file was not uploaded.'
          : 'Conversion complete. Your download has started.')
      }
    } catch (conversionError) {
      setError(conversionError instanceof Error ? conversionError.message : 'Conversion failed. Please try again.')
      setApiFallbackAvailable(isLocalOcrOperation(operation) || LOCAL_MEDIA_OPERATIONS.has(operation))
    } finally {
      setWorking(false)
      setLocalOcrActive(false)
      localOcrCancelRef.current = null
    }
  }

  async function runApiFallback() {
    if (!apiAvailable || !files.length || (!isLocalOcrOperation(operation) && !LOCAL_MEDIA_OPERATIONS.has(operation))) return
    setWorking(true)
    setError('')
    setStatus('')
    try {
      if (files.length === 1) {
        const options: Record<string, string | number | boolean> = isLocalOcrOperation(operation) ? { language } : {}
        const result = await convertFiles([files[0]], operation, options, (job) => setProgress(job.message))
        downloadBlob(result, `converted.${OUTPUT_EXTENSIONS[operation]}`)
      } else {
        const { default: JSZip } = await import('jszip')
        const zip = new JSZip()
        for (const [index, file] of files.entries()) {
          setProgress(`Uploading ${index + 1} of ${files.length}: ${file.name}`)
          const options: Record<string, string | number | boolean> = isLocalOcrOperation(operation) ? { language } : {}
          const result = await convertFiles([file], operation, options, (job) => setProgress(`${file.name}: ${job.message}`))
          const safeName = file.name.replace(/[<>:"/\\|?*]+/g, '_').replace(/\.[^.]+$/, '')
          zip.file(`${String(index + 1).padStart(2, '0')}-${safeName}.${OUTPUT_EXTENSIONS[operation]}`, result)
        }
        downloadBlob(await zip.generateAsync({ type: 'blob' }), 'ocr-api-fallback.zip')
      }
      setStatus('API fallback complete. The selected file(s) were uploaded to the configured conversion service.')
      setApiFallbackAvailable(false)
    } catch (fallbackError) {
      setError(fallbackError instanceof Error ? fallbackError.message : 'API fallback failed. Please try again.')
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className="more-conversions" aria-labelledby="more-conversions-heading">
      <header>
        <h1 id="more-conversions-heading">More conversions</h1>
        <p>{localOnly ? 'Recognize English and Hindi text or create searchable PDFs entirely in your browser.' : 'OCR, document, spreadsheet, presentation, and image conversions.'}</p>
        {!localOnly && <p>Enable batch mode to convert up to 10 matching files (100 MB combined) sequentially into a single ZIP.</p>}
      </header>
      <div className="more-conversions-card">
        {!localOnly && (
          <label className="more-conversions-batch">
            <input
              type="checkbox"
              checked={batch}
              disabled={working || operation === 'pdf-to-pptx'}
              onChange={(event) => {
                setBatch(event.target.checked)
                setFiles([])
                setError('')
                setStatus('')
                setWarning('')
                setApiFallbackAvailable(false)
              }}
            />
            <span>Batch conversion (up to 10 files, 100 MB combined)</span>
          </label>
        )}
        <label htmlFor="conversion-operation">Choose a conversion</label>
        <select
          id="conversion-operation"
          value={operation}
          disabled={working}
          onChange={(event) => {
            const nextOperation = GROUPS.flatMap((group) => group.operations).find(([id]) => id === event.target.value)
            if (nextOperation) chooseOperation(nextOperation[0])
          }}
        >
          <option value="" disabled>Select a format conversion</option>
          {visibleGroups.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.operations.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </optgroup>
          ))}
        </select>

        {apiRequired && <ApiAvailabilityNotice status={apiStatus} />}

        {selected && (
          <>
            <label className="more-conversions-upload" htmlFor="conversion-file">
              <span>Select file</span>
              <small>Accepted: {selected[2]}</small>
            </label>
            <input
              id="conversion-file"
              type="file"
              accept={selected[2]}
              multiple={batch}
              disabled={working || (apiRequired && !apiAvailable)}
              onChange={(event) => {
                chooseFiles(event.target.files)
                event.target.value = ''
              }}
            />
            {files.length > 0 && (
              <ul className="more-conversions-file-list">
                {files.map((file, index) => <li key={`${file.name}-${index}`}>{file.name}</li>)}
              </ul>
            )}
          </>
        )}

        {isLocalOcrOperation(operation) && (
          <p className="more-conversions-local-note">
            Runs in a Web Worker on this device. OCR language data loads from locally hosted assets and is cached for offline use after the first successful load. Limit: 100 MB and 200 PDF pages.
          </p>
        )}

        {operation === 'pdf-ocr-to-docx' && (
          <p className="more-conversions-local-note">
            This conversion remains API-based; the PDF is uploaded to the configured conversion service.
          </p>
        )}

        {isSpreadsheetOperation(operation) && (
          <p className="more-conversions-local-note">
            Converted in your browser; files are not uploaded. Limit: 100 MB per file, 20 MB for JSON, 100,000 rows, 512 columns, and 1,000,000 cells. Multi-sheet XLSX exports include every sheet.
          </p>
        )}

        {operation === 'heic-to-jpg' && (
          <label htmlFor="heic-jpeg-quality">
            JPEG quality ({jpegQuality}%)
            <input
              id="heic-jpeg-quality"
              type="range"
              min="85"
              max="95"
              value={jpegQuality}
              disabled={working}
              onChange={(event) => setJpegQuality(Number(event.target.value))}
            />
          </label>
        )}

        {operation === 'heic-to-jpg' && (
          <p className="more-conversions-local-note">
            HEIC/HEIF and AVIF images are signature-checked and converted on this device. Batch mode processes up to 10 files (100 MB combined) sequentially and creates a ZIP only if every file succeeds.
          </p>
        )}

        {operation === 'pdf-to-pptx' && (
          <p className="more-conversions-local-note">
            Runs locally with a 100 MB and 200-page limit. Creates one image-based slide per PDF page; text and shapes are not editable. Mixed page orientations are centered and scaled to fit the presentation.
          </p>
        )}

        {(operation === 'xlsx-to-csv' || operation === 'json-to-csv') && (
          <label className="more-conversions-batch">
            <input
              type="checkbox"
              checked={includeCsvBom}
              onChange={(event) => setIncludeCsvBom(event.target.checked)}
            />
            <span>Add UTF-8 BOM for Excel compatibility</span>
          </label>
        )}

        {OCR_OPERATIONS.has(operation) && (
          <label htmlFor="ocr-language">
            OCR language
            <select id="ocr-language" value={language} disabled={working} onChange={(event) => setLanguage(event.target.value)}>
              <option value="eng">English</option>
              <option value="hin">Hindi</option>
              <option value="eng+hin">English + Hindi</option>
            </select>
          </label>
        )}

        <button
          type="button"
          disabled={!selected || !files.length || working || (apiRequired && !apiAvailable)}
          onClick={runConversion}
        >
          {working ? 'Processing…' : batch ? 'Convert and download ZIP' : 'Convert'}
        </button>
        {working && (localOcrActive || localMediaActive) && (
          <button
            type="button"
            className="more-conversions-cancel"
            onClick={() => {
              localOcrCancelRef.current?.()
              localMediaCancelRef.current?.abort()
            }}
          >
            Cancel conversion
          </button>
        )}
        {error && <p className="more-conversions-error" role="alert">{error}</p>}
        {working && progress && <p role="status">{progress}</p>}
        {warning && <p className="more-conversions-warning" role="status">{warning}</p>}
        {status && <p className="more-conversions-status" role="status">{status}</p>}
        {apiFallbackAvailable && (
          <div className="more-conversions-fallback">
            <p>The local conversion failed. Your file stayed on this device. The API fallback uploads the selected file(s) to the configured service.</p>
            <ApiAvailabilityNotice status={apiStatus} />
            {!localOnly && (
              <button type="button" disabled={working || !apiAvailable} onClick={runApiFallback}>
                Try API fallback (uploads file)
              </button>
            )}
            {localOnly && apiAvailable && <a href="/login">Sign in to use the API fallback</a>}
          </div>
        )}
      </div>
    </section>
  )
}
