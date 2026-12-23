import { useRef, useState } from 'react'
import { convertFiles, downloadBlob } from '../conversionApi'
import { runLocalPdfOperation, type LocalPdfOperation, type LocalPdfOptions } from './pdfLocalOperations'
import ApiAvailabilityNotice from './ApiAvailabilityNotice'
import { useApiAvailability } from '../apiAvailability'
import './PdfTools.css'

const OPERATIONS = [
  { id: 'pdf-merge', label: 'Merge PDFs', multiple: true, description: 'Combine multiple PDF files into one document.' },
  { id: 'pdf-split', label: 'Split PDF', description: 'Export selected pages as separate PDF files in a ZIP.' },
  { id: 'pdf-reorder', label: 'Reorder pages', description: 'Export every page in the order you enter.' },
  { id: 'pdf-rotate', label: 'Rotate pages', description: 'Rotate every page clockwise.' },
  { id: 'pdf-compress', label: 'Compress PDF', description: 'Remove unused objects and deflate document streams.' },
  { id: 'pdf-extract-images', label: 'Extract images (local)', description: 'Download embedded PDF images as a ZIP without uploading the file.' },
  { id: 'pdf-protect', label: 'Protect PDF', description: 'Encrypt the PDF with a password.' },
  { id: 'pdf-unlock', label: 'Unlock PDF', description: 'Remove password encryption from a PDF you can open.' },
  { id: 'pdf-watermark', label: 'Add watermark (local)', description: 'Overlay a configurable text watermark on each page without uploading the file.' },
  { id: 'pdf-page-numbers', label: 'Add page numbers (local)', description: 'Add configurable page numbers without uploading the file.' },
  { id: 'pdf-to-text', label: 'Extract text (local)', description: 'Download selectable PDF text as a UTF-8 text file without uploading the file.' },
] as const

type PdfOperation = typeof OPERATIONS[number]['id']
type PdfOptions = LocalPdfOptions & { pages: string; rotation: string; password: string; new_password: string }
const MAX_LOCAL_PDF_BYTES = 100 * 1024 * 1024
const MAX_LOCAL_PDF_PAGES = 200

const OUTPUT_FILENAMES: Record<string, string> = {
  'pdf-merge': 'merged.pdf',
  'pdf-split': 'split-pages.zip',
  'pdf-reorder': 'reordered.pdf',
  'pdf-extract-images': 'extracted-images.zip',
  'pdf-to-text': 'extracted.txt',
  'pdf-watermark': 'watermarked.pdf',
  'pdf-page-numbers': 'numbered.pdf',
  'pdf-protect': 'protected.pdf',
  'pdf-unlock': 'unlocked.pdf',
}

const LOCAL_OPERATIONS = new Set<LocalPdfOperation>([
  'pdf-watermark',
  'pdf-page-numbers',
  'pdf-to-text',
  'pdf-extract-images',
])
const BROWSER_OPERATIONS = new Set<PdfOperation>([
  'pdf-merge',
  'pdf-split',
  'pdf-reorder',
  'pdf-rotate',
  ...LOCAL_OPERATIONS,
])

function pdfBlob(bytes: Uint8Array) {
  const buffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(buffer).set(bytes)
  return new Blob([buffer], { type: 'application/pdf' })
}

function parsePageList(value: string, pageCount: number): number[] {
  const pages = []
  for (const token of value.split(',').map((part) => part.trim()).filter(Boolean)) {
    const range = token.match(/^(\d+)\s*-\s*(\d+)$/)
    if (range) {
      const start = Number(range[1])
      const end = Number(range[2])
      if (start < 1 || end < start || end > pageCount) throw new Error(`Invalid page range: ${token}.`)
      for (let page = start; page <= end; page++) pages.push(page - 1)
      continue
    }
    if (!/^\d+$/.test(token)) throw new Error(`Invalid page number: ${token}.`)
    const page = Number(token)
    if (page < 1 || page > pageCount) throw new Error(`Page ${page} is outside this PDF.`)
    pages.push(page - 1)
  }
  if (!pages.length) throw new Error('Enter at least one page number.')
  return pages
}

async function runBrowserOperation(operation: PdfOperation, files: File[], options: PdfOptions): Promise<Blob> {
  if (files.reduce((total, file) => total + file.size, 0) > MAX_LOCAL_PDF_BYTES) {
    throw new Error('The combined PDF files exceed the 100 MB browser-processing limit.')
  }
  const [{ degrees, PDFDocument }, { default: JSZip }] = await Promise.all([
    import('pdf-lib'),
    import('jszip'),
  ])
  const documents = await Promise.all(files.map(async (file) => (
    PDFDocument.load(await file.arrayBuffer())
  )))
  if (documents.some((document) => document.getPageCount() > MAX_LOCAL_PDF_PAGES)
    || documents.reduce((total, document) => total + document.getPageCount(), 0) > MAX_LOCAL_PDF_PAGES) {
    throw new Error('Browser PDF tools support at most 200 pages per operation.')
  }

  if (operation === 'pdf-merge') {
    if (documents.length < 2) throw new Error('Select at least two PDF files to merge.')
    const merged = await PDFDocument.create()
    for (const document of documents) {
      const pages = await merged.copyPages(document, document.getPageIndices())
      pages.forEach((page) => merged.addPage(page))
    }
    return pdfBlob(await merged.save())
  }

  const document = documents[0]
  if (operation === 'pdf-rotate') {
    const amount = Number(options.rotation)
    document.getPages().forEach((page) => page.setRotation(degrees((page.getRotation().angle + amount) % 360)))
    return pdfBlob(await document.save())
  }

  const pageIndices = operation === 'pdf-split' && !options.pages.trim()
    ? document.getPageIndices()
    : parsePageList(options.pages, document.getPageCount())
  if (operation === 'pdf-reorder') {
    if (pageIndices.length !== document.getPageCount() || new Set(pageIndices).size !== document.getPageCount()) {
      throw new Error('Enter every page exactly once to create a complete page order.')
    }
    const reordered = await PDFDocument.create()
    const pages = await reordered.copyPages(document, pageIndices)
    pages.forEach((page) => reordered.addPage(page))
    return pdfBlob(await reordered.save())
  }

  const zip = new JSZip()
  for (const [index, pageIndex] of pageIndices.entries()) {
    const singlePage = await PDFDocument.create()
    const [page] = await singlePage.copyPages(document, [pageIndex])
    singlePage.addPage(page)
    zip.file(`page-${String(index + 1).padStart(3, '0')}.pdf`, await singlePage.save())
  }
  return zip.generateAsync({ type: 'blob' })
}

export default function PdfTools({ localOnly = false }: { localOnly?: boolean } = {}) {
  const { apiStatus, apiAvailable } = useApiAvailability()
  const operationOptions = localOnly ? OPERATIONS.filter((item) => BROWSER_OPERATIONS.has(item.id)) : OPERATIONS
  const [operation, setOperation] = useState<PdfOperation>('pdf-merge')
  const [files, setFiles] = useState<File[]>([])
  const [pages, setPages] = useState('')
  const [rotation, setRotation] = useState('90')
  const [watermark, setWatermark] = useState('')
  const [watermarkOpacity, setWatermarkOpacity] = useState('0.35')
  const [watermarkFontSize, setWatermarkFontSize] = useState('48')
  const [watermarkRotation, setWatermarkRotation] = useState('0')
  const [watermarkColor, setWatermarkColor] = useState('#808080')
  const [watermarkPosition, setWatermarkPosition] = useState('center')
  const [watermarkDiagonal, setWatermarkDiagonal] = useState(true)
  const [pageNumberStart, setPageNumberStart] = useState('1')
  const [pageNumberFormat, setPageNumberFormat] = useState('number')
  const [pageNumberVertical, setPageNumberVertical] = useState('bottom')
  const [pageNumberHorizontal, setPageNumberHorizontal] = useState('center')
  const [pageNumberFontSize, setPageNumberFontSize] = useState('12')
  const [pageNumberMargin, setPageNumberMargin] = useState('24')
  const [password, setPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [progress, setProgress] = useState('')
  const [apiFallbackAvailable, setApiFallbackAvailable] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const selectedOperation = operationOptions.find((item) => item.id === operation) || operationOptions[0]
  const apiRequired = !BROWSER_OPERATIONS.has(operation)

  function chooseOperation(nextOperation: PdfOperation) {
    setOperation(nextOperation)
    setFiles([])
    setError('')
    setSuccess('')
    setProgress('')
    setApiFallbackAvailable(false)
    setPassword('')
    setNewPassword('')
  }

  function addFiles(fileList: FileList | null) {
    if (apiRequired && !apiAvailable) return
    const incoming = Array.from(fileList || [])
    if (!incoming.length || incoming.some((file) => !/\.pdf$/i.test(file.name))) {
      setError('Select PDF files to continue.')
      return
    }
    setFiles((current) => operation === 'pdf-merge' ? [...current, ...incoming] : [incoming[0]])
    setError('')
    setSuccess('')
    setApiFallbackAvailable(false)
  }

  async function runTool() {
    if (!files.length || (apiRequired && !apiAvailable)) return
    setWorking(true)
    setError('')
    setSuccess('')
    setProgress('')
    setApiFallbackAvailable(false)
    try {
      const options: PdfOptions = {
        pages,
        rotation,
        password,
        new_password: newPassword,
        watermark,
        watermarkOpacity: Number(watermarkOpacity),
        watermarkFontSize: Number(watermarkFontSize),
        watermarkRotation: Number(watermarkRotation),
        watermarkColor,
        watermarkPosition,
        watermarkDiagonal,
        pageNumberStart: Number(pageNumberStart),
        pageNumberFormat,
        pageNumberVertical,
        pageNumberHorizontal,
        pageNumberFontSize: Number(pageNumberFontSize),
        pageNumberMargin: Number(pageNumberMargin),
      }
      const output = LOCAL_OPERATIONS.has(operation as LocalPdfOperation)
        ? await runLocalPdfOperation(files[0], operation as LocalPdfOperation, options, setProgress)
        : BROWSER_OPERATIONS.has(operation)
          ? await runBrowserOperation(operation, files, options)
          : await convertFiles(files, operation, options, (job) => setProgress(job.message))
      downloadBlob(output, OUTPUT_FILENAMES[operation] || 'updated.pdf')
      setSuccess(LOCAL_OPERATIONS.has(operation as LocalPdfOperation) || BROWSER_OPERATIONS.has(operation)
        ? `${selectedOperation.label} completed locally. Your file was not uploaded.`
        : `${selectedOperation.label} completed. Your download has started.`)
    } catch (conversionError) {
      setError(conversionError instanceof Error ? conversionError.message : 'The PDF operation failed. Please try again.')
      setApiFallbackAvailable(LOCAL_OPERATIONS.has(operation as LocalPdfOperation))
    } finally {
      setWorking(false)
    }
  }

  async function runApiFallback() {
    if (!files.length || !apiAvailable) return
    setWorking(true)
    setError('')
    setSuccess('')
    setProgress('')
    setApiFallbackAvailable(false)
    try {
      const options: PdfOptions = {
        pages,
        rotation,
        password,
        new_password: newPassword,
        watermark,
        watermarkOpacity: Number(watermarkOpacity),
        watermarkFontSize: Number(watermarkFontSize),
        watermarkRotation: Number(watermarkRotation),
        watermarkColor,
        watermarkPosition,
        watermarkDiagonal,
        pageNumberStart: Number(pageNumberStart),
        pageNumberFormat,
        pageNumberVertical,
        pageNumberHorizontal,
        pageNumberFontSize: Number(pageNumberFontSize),
        pageNumberMargin: Number(pageNumberMargin),
      }
      const output = await convertFiles(files, operation, options, (job) => setProgress(job.message))
      downloadBlob(output, OUTPUT_FILENAMES[operation] || 'updated.pdf')
      setSuccess(`${selectedOperation.label} completed with the API. Your download has started.`)
    } catch (conversionError) {
      setError(conversionError instanceof Error ? conversionError.message : 'API fallback failed. Please try again.')
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className="pdf-tools" aria-labelledby="pdf-tools-title">
      <header className="pdf-tools-header">
        <h1 id="pdf-tools-title">PDF tools</h1>
        <p>Merge, split, transform, and extract PDFs locally. Compression and password protection/unlocking use the optional API.</p>
        <p>
          {localOnly
            ? 'Merge, split, reorder, rotate, watermark, number, and extract content directly in your browser. Your files stay on this device.'
            : 'Merge, split, reorder, rotate, watermark, page numbering, and extraction run locally in your browser; compression, protection, and unlocking use the optional API.'}
        </p>
      </header>

      <div className="pdf-tools-card">
        <label className="pdf-tools-label" htmlFor="pdf-tool-operation">Choose a tool</label>
        <select
          id="pdf-tool-operation"
          className="pdf-tools-select"
          value={operation}
          onChange={(event) => {
            const nextOperation = OPERATIONS.find((item) => item.id === event.target.value)
            if (nextOperation) chooseOperation(nextOperation.id)
          }}
        >
          {operationOptions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
        <p className="pdf-tools-description">{selectedOperation.description}</p>
        {apiRequired && <ApiAvailabilityNotice status={apiStatus} />}

        <button
          type="button"
          className="pdf-tools-dropzone"
          disabled={apiRequired && !apiAvailable}
          onClick={() => !(apiRequired && !apiAvailable) && inputRef.current?.click()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            if (!(apiRequired && !apiAvailable)) addFiles(event.dataTransfer.files)
          }}
          aria-label="Choose or drop PDF files"
        >
          <span aria-hidden="true">📄</span>
          <strong>{operation === 'pdf-merge' ? 'Choose or drop two or more PDFs' : 'Choose or drop a PDF'}</strong>
          <span>PDF files only</span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf"
          multiple={('multiple' in selectedOperation && selectedOperation.multiple) || operation === 'pdf-merge'}
          hidden
          disabled={apiRequired && !apiAvailable}
          onChange={(event) => {
            addFiles(event.target.files)
            event.target.value = ''
          }}
        />

        {files.length > 0 && (
          <ul className="pdf-tools-files" aria-label="Selected PDF files">
            {files.map((file, index) => (
              <li key={`${file.name}-${index}`}>
                <span>{file.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${file.name}`}
                  onClick={() => {
                    setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index))
                    setError('')
                    setSuccess('')
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}

        {(operation === 'pdf-split' || operation === 'pdf-reorder') && (
          <label className="pdf-tools-field">
            {operation === 'pdf-split' ? 'Pages to split' : 'New page order'}
            <input
              value={pages}
              onChange={(event) => setPages(event.target.value)}
              placeholder={operation === 'pdf-split' ? 'All pages, or e.g. 1-3,5' : 'e.g. 3,1,2'}
            />
          </label>
        )}
        {operation === 'pdf-protect' && (
          <label className="pdf-tools-field">
            New PDF password
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="At least 8 characters"
            />
          </label>
        )}
        {operation === 'pdf-unlock' && (
          <label className="pdf-tools-field">
            Current PDF password
            <input
              type="password"
              autoComplete="current-password"
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
        )}
        {operation === 'pdf-rotate' && (
          <label className="pdf-tools-field">
            Clockwise rotation
            <select value={rotation} onChange={(event) => setRotation(event.target.value)}>
              <option value="90">90°</option>
              <option value="180">180°</option>
              <option value="270">270°</option>
            </select>
          </label>
        )}
        {operation === 'pdf-watermark' && (
          <>
            <label className="pdf-tools-field">
              Watermark text
              <input
                id="pdf-watermark-text"
                value={watermark}
                onChange={(event) => setWatermark(event.target.value)}
                maxLength={120}
                placeholder="Confidential"
              />
            </label>
            <label className="pdf-tools-field">
              Font size
              <input id="pdf-watermark-font-size" type="number" min="6" max="144" value={watermarkFontSize} onChange={(event) => setWatermarkFontSize(event.target.value)} />
            </label>
            <label className="pdf-tools-field">
              Opacity
              <input id="pdf-watermark-opacity" type="number" min="0" max="1" step="0.05" value={watermarkOpacity} onChange={(event) => setWatermarkOpacity(event.target.value)} />
            </label>
            <label className="pdf-tools-field">
              Rotation (degrees)
              <input id="pdf-watermark-rotation" type="number" min="-180" max="180" value={watermarkRotation} onChange={(event) => setWatermarkRotation(event.target.value)} />
            </label>
            <label className="pdf-tools-field">
              Text color
              <input id="pdf-watermark-color" type="color" value={watermarkColor} onChange={(event) => setWatermarkColor(event.target.value)} />
            </label>
            <label className="pdf-tools-field">
              Position
              <select id="pdf-watermark-position" value={watermarkPosition} onChange={(event) => setWatermarkPosition(event.target.value)}>
                <option value="center">Center</option>
                <option value="top">Top center</option>
                <option value="bottom">Bottom center</option>
              </select>
            </label>
            <label className="pdf-tools-checkbox">
              <input id="pdf-watermark-diagonal" type="checkbox" checked={watermarkDiagonal} onChange={(event) => setWatermarkDiagonal(event.target.checked)} />
              <span>Diagonal watermark</span>
            </label>
            <p className="pdf-tools-hint">The built-in font supports Western text only. Hindi and other unsupported Unicode characters require an embedded Unicode font.</p>
          </>
        )}
        {operation === 'pdf-page-numbers' && (
          <>
            <label className="pdf-tools-field">
              Start number
              <input id="pdf-page-number-start" type="number" min="1" max="1000000" value={pageNumberStart} onChange={(event) => setPageNumberStart(event.target.value)} />
            </label>
            <label className="pdf-tools-field">
              Number format
              <select id="pdf-page-number-format" value={pageNumberFormat} onChange={(event) => setPageNumberFormat(event.target.value)}>
                <option value="number">1</option>
                <option value="fraction">1 / N</option>
                <option value="page-of">Page 1 of N</option>
              </select>
            </label>
            <label className="pdf-tools-field">
              Vertical position
              <select id="pdf-page-number-vertical" value={pageNumberVertical} onChange={(event) => setPageNumberVertical(event.target.value)}>
                <option value="bottom">Bottom</option>
                <option value="top">Top</option>
              </select>
            </label>
            <label className="pdf-tools-field">
              Horizontal position
              <select id="pdf-page-number-horizontal" value={pageNumberHorizontal} onChange={(event) => setPageNumberHorizontal(event.target.value)}>
                <option value="left">Left</option>
                <option value="center">Center</option>
                <option value="right">Right</option>
              </select>
            </label>
            <label className="pdf-tools-field">
              Font size
              <input id="pdf-page-number-font-size" type="number" min="6" max="72" value={pageNumberFontSize} onChange={(event) => setPageNumberFontSize(event.target.value)} />
            </label>
            <label className="pdf-tools-field">
              Margin
              <input id="pdf-page-number-margin" type="number" min="0" max="200" value={pageNumberMargin} onChange={(event) => setPageNumberMargin(event.target.value)} />
            </label>
          </>
        )}

        <button
          type="button"
          className="pdf-tools-submit"
          disabled={
            !files.length
            || working
            || (apiRequired && !apiAvailable)
            || (operation === 'pdf-merge' && files.length < 2)
            || (operation === 'pdf-watermark' && !watermark.trim())
            || (operation === 'pdf-watermark' && !Number.isFinite(Number(watermarkOpacity)))
            || (operation === 'pdf-page-numbers' && !Number.isFinite(Number(pageNumberStart)))
            || (operation === 'pdf-protect' && newPassword.length < 8)
            || (operation === 'pdf-unlock' && !password)
          }
          onClick={runTool}
        >
          {working ? 'Processing…' : selectedOperation.label}
        </button>
        {error && <p className="pdf-tools-error" role="alert">{error}</p>}
        {working && progress && <p role="status">{progress}</p>}
        {success && <p className="pdf-tools-success" role="status">{success}</p>}
        {apiFallbackAvailable && files.length > 0 && (
          <div className="pdf-tools-fallback">
            <p>The local operation failed. The file stayed on this device. You can try the configured API instead; this uploads the PDF to that service.</p>
            <ApiAvailabilityNotice status={apiStatus} />
            <button type="button" className="pdf-tools-fallback-button" disabled={working || !apiAvailable} onClick={runApiFallback}>
              Try API fallback (uploads PDF)
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
