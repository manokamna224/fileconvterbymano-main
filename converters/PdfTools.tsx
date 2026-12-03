import { useRef, useState } from 'react'
import { convertFiles, downloadBlob } from '../conversionApi'
import './PdfTools.css'

const OPERATIONS = [
  { id: 'pdf-merge', label: 'Merge PDFs', multiple: true, description: 'Combine multiple PDF files into one document.' },
  { id: 'pdf-split', label: 'Split PDF', description: 'Export selected pages as separate PDF files in a ZIP.' },
  { id: 'pdf-reorder', label: 'Reorder pages', description: 'Export every page in the order you enter.' },
  { id: 'pdf-rotate', label: 'Rotate pages', description: 'Rotate every page clockwise.' },
  { id: 'pdf-compress', label: 'Compress PDF', description: 'Remove unused objects and deflate document streams.' },
  { id: 'pdf-extract-images', label: 'Extract images', description: 'Download embedded PDF images as a ZIP.' },
  { id: 'pdf-protect', label: 'Protect PDF', description: 'Encrypt the PDF with a password.' },
  { id: 'pdf-unlock', label: 'Unlock PDF', description: 'Remove password encryption from a PDF you can open.' },
  { id: 'pdf-watermark', label: 'Add watermark', description: 'Overlay text on each page.' },
  { id: 'pdf-page-numbers', label: 'Add page numbers', description: 'Add a page number footer to each page.' },
  { id: 'pdf-to-text', label: 'Extract text', description: 'Download searchable PDF text as a UTF-8 text file.' },
] as const

type PdfOperation = typeof OPERATIONS[number]['id']
type PdfOptions = { pages: string; rotation: string; password: string; new_password: string; watermark?: string }
const MAX_LOCAL_PDF_BYTES = 100 * 1024 * 1024
const MAX_LOCAL_PDF_PAGES = 200

const OUTPUT_FILENAMES: Record<string, string> = {
  'pdf-merge': 'merged.pdf',
  'pdf-split': 'split-pages.zip',
  'pdf-reorder': 'reordered.pdf',
  'pdf-extract-images': 'extracted-images.zip',
  'pdf-protect': 'protected.pdf',
  'pdf-unlock': 'unlocked.pdf',
  'pdf-to-text': 'extracted.txt',
}

const BROWSER_OPERATIONS = new Set<PdfOperation>(['pdf-merge', 'pdf-split', 'pdf-reorder', 'pdf-rotate'])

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
  const operationOptions = localOnly ? OPERATIONS.filter((item) => BROWSER_OPERATIONS.has(item.id)) : OPERATIONS
  const [operation, setOperation] = useState<PdfOperation>('pdf-merge')
  const [files, setFiles] = useState<File[]>([])
  const [pages, setPages] = useState('')
  const [rotation, setRotation] = useState('90')
  const [watermark, setWatermark] = useState('')
  const [password, setPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [progress, setProgress] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const selectedOperation = operationOptions.find((item) => item.id === operation) || operationOptions[0]

  function chooseOperation(nextOperation: PdfOperation) {
    setOperation(nextOperation)
    setFiles([])
    setError('')
    setSuccess('')
    setProgress('')
    setPassword('')
    setNewPassword('')
  }

  function addFiles(fileList: FileList | null) {
    const incoming = Array.from(fileList || [])
    if (!incoming.length || incoming.some((file) => !/\.pdf$/i.test(file.name))) {
      setError('Select PDF files to continue.')
      return
    }
    setFiles((current) => operation === 'pdf-merge' ? [...current, ...incoming] : [incoming[0]])
    setError('')
    setSuccess('')
  }

  async function runTool() {
    if (!files.length) return
    setWorking(true)
    setError('')
    setSuccess('')
    setProgress('')
    try {
      const options: PdfOptions = { pages, rotation, password, new_password: newPassword }
      if (operation === 'pdf-watermark') options.watermark = watermark
      const output = BROWSER_OPERATIONS.has(operation)
        ? await runBrowserOperation(operation, files, options)
        : await convertFiles(files, operation, options, (job) => setProgress(job.message))
      downloadBlob(output, OUTPUT_FILENAMES[operation] || 'updated.pdf')
      setSuccess(`${selectedOperation.label} completed. Your download has started.`)
    } catch (conversionError) {
      setError(conversionError instanceof Error ? conversionError.message : 'The PDF operation failed. Please try again.')
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className="pdf-tools" aria-labelledby="pdf-tools-title">
      <header className="pdf-tools-header">
        <h1 id="pdf-tools-title">PDF tools</h1>
        <p>Merge, split, transform, and extract PDF files with browser-local or server-side tools.</p>
        <p>
          {localOnly
            ? 'Merge, split, reorder, and rotate PDFs directly in your browser. Your files stay on this device.'
            : 'Merge, split, reorder, and rotate operations run locally in your browser; the other tools use your configured conversion service.'}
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

        <button
          type="button"
          className="pdf-tools-dropzone"
          onClick={() => inputRef.current?.click()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            addFiles(event.dataTransfer.files)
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
          <label className="pdf-tools-field">
            Watermark text
            <input
              value={watermark}
              onChange={(event) => setWatermark(event.target.value)}
              maxLength={120}
              placeholder="Confidential"
            />
          </label>
        )}

        <button
          type="button"
          className="pdf-tools-submit"
          disabled={
            !files.length
            || working
            || (operation === 'pdf-merge' && files.length < 2)
            || (operation === 'pdf-watermark' && !watermark.trim())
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
      </div>
    </section>
  )
}
