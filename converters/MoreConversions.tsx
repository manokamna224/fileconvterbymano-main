import { useState } from 'react'
import { convertFiles, downloadBlob } from '../conversionApi'
import './MoreConversions.css'

type ConversionRow = [id: string, label: string, extensions: string]
type ConversionGroup = { label: string; operations: ConversionRow[] }
type ConversionOperation = string
const MAX_BATCH_FILES = 10
const MAX_BATCH_BYTES = 100 * 1024 * 1024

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
    ],
  },
  {
    label: 'PDF and presentations',
    operations: [
      ['pdf-ocr', 'Scanned PDF to searchable PDF', '.pdf'],
      ['pdf-ocr-to-docx', 'Scanned PDF to DOCX', '.pdf'],
      ['pdf-ocr-to-text', 'Scanned PDF to text', '.pdf'],
      ['pdf-to-excel', 'PDF tables to Excel', '.pdf'],
      ['pdf-to-pptx', 'PDF pages to PowerPoint slides', '.pdf'],
      ['ppt-to-image', 'PowerPoint to images', '.ppt,.pptx'],
    ],
  },
  {
    label: 'Spreadsheets and data',
    operations: [
      ['csv-to-xlsx', 'CSV to Excel', '.csv'],
      ['xlsx-to-csv', 'Excel to CSV', '.xlsx'],
      ['csv-to-json', 'CSV to JSON', '.csv'],
      ['json-to-csv', 'JSON to CSV', '.json'],
      ['xlsx-to-json', 'Excel to JSON', '.xlsx'],
      ['json-to-xlsx', 'JSON to Excel', '.json'],
    ],
  },
  {
    label: 'Images and OCR',
    operations: [
      ['heic-to-jpg', 'HEIC / HEIF / AVIF to JPG', '.heic,.heif,.avif'],
      ['image-ocr-to-text', 'Image to text (OCR)', '.jpg,.jpeg,.png,.webp,.bmp,.gif,.tif,.tiff,.heic,.heif,.avif'],
      ['image-ocr-to-pdf', 'Image to searchable PDF (OCR)', '.jpg,.jpeg,.png,.webp,.bmp,.gif,.tif,.tiff,.heic,.heif,.avif'],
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

export default function MoreConversions() {
  const [operation, setOperation] = useState<ConversionOperation>('')
  const [files, setFiles] = useState<File[]>([])
  const [batch, setBatch] = useState(false)
  const [language, setLanguage] = useState('eng')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [progress, setProgress] = useState('')
  const selected = GROUPS.flatMap((group) => group.operations).find(([id]) => id === operation)

  function chooseFiles(fileList: FileList | null) {
    const incoming = Array.from(fileList || [])
    if (!incoming.length) return
    const extensions = selected?.[2].split(',') ?? []
    if (incoming.some((next) => !extensions.some((extension) => next.name.toLowerCase().endsWith(extension)))) {
      setFiles([])
      setError(`Choose files in one of these formats: ${extensions.join(', ')}.`)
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
    setFiles(batch ? incoming : [incoming[0]])
    setError('')
    setStatus('')
    setProgress('')
  }

  function chooseOperation(nextOperation: ConversionOperation) {
    setOperation(nextOperation)
    setFiles([])
    setError('')
    setStatus('')
    setProgress('')
  }

  async function runConversion() {
    if (!selected || !files.length) return
    setWorking(true)
    setError('')
    setStatus('')
    setProgress('')
    try {
      const options: Record<string, string> = OCR_OPERATIONS.has(operation) ? { language } : {}
      if (batch) {
        const { default: JSZip } = await import('jszip')
        const zip = new JSZip()
        for (const [index, file] of files.entries()) {
          setProgress(`Converting ${index + 1} of ${files.length}: ${file.name}`)
          let result: Blob
          try {
            result = await convertFiles([file], operation, options, (job) => setProgress(`${file.name}: ${job.message}`))
          } catch (conversionError) {
            const reason = conversionError instanceof Error ? conversionError.message : 'Conversion failed.'
            throw new Error(`Could not convert ${file.name}: ${reason}`)
          }
          const safeName = file.name.replace(/[<>:"/\\|?*]+/g, '_').replace(/\.[^.]+$/, '')
          zip.file(`${String(index + 1).padStart(2, '0')}-${safeName}.${OUTPUT_EXTENSIONS[operation]}`, result)
        }
        downloadBlob(await zip.generateAsync({ type: 'blob' }), 'converted-files.zip')
        setStatus(`${files.length} files converted. Your ZIP download has started.`)
      } else {
        const result = await convertFiles([files[0]], operation, options, (job) => setProgress(job.message))
        downloadBlob(result, `converted.${OUTPUT_EXTENSIONS[operation]}`)
        setStatus('Conversion complete. Your download has started.')
      }
    } catch (conversionError) {
      setError(conversionError instanceof Error ? conversionError.message : 'Conversion failed. Please try again.')
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className="more-conversions" aria-labelledby="more-conversions-heading">
      <header>
        <h1 id="more-conversions-heading">More conversions</h1>
        <p>OCR, document, spreadsheet, presentation, and image conversions.</p>
        <p>Enable batch mode to convert up to 10 matching files (100 MB combined) sequentially into a single ZIP.</p>
      </header>
      <div className="more-conversions-card">
        <label className="more-conversions-batch">
          <input
            type="checkbox"
            checked={batch}
            onChange={(event) => {
              setBatch(event.target.checked)
              setFiles([])
              setError('')
              setStatus('')
            }}
          />
          <span>Batch conversion (up to 10 files, 100 MB combined)</span>
        </label>
        <label htmlFor="conversion-operation">Choose a conversion</label>
        <select
          id="conversion-operation"
          value={operation}
          onChange={(event) => {
            const nextOperation = GROUPS.flatMap((group) => group.operations).find(([id]) => id === event.target.value)
            if (nextOperation) chooseOperation(nextOperation[0])
          }}
        >
          <option value="" disabled>Select a format conversion</option>
          {GROUPS.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.operations.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </optgroup>
          ))}
        </select>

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

        {OCR_OPERATIONS.has(operation) && (
          <label htmlFor="ocr-language">
            OCR language
            <select id="ocr-language" value={language} onChange={(event) => setLanguage(event.target.value)}>
              <option value="eng">English</option>
              <option value="hin">Hindi</option>
              <option value="eng+hin">English + Hindi</option>
            </select>
          </label>
        )}

        <button type="button" disabled={!selected || !files.length || working} onClick={runConversion}>
          {working ? 'Processing…' : batch ? 'Convert and download ZIP' : 'Convert'}
        </button>
        {error && <p className="more-conversions-error" role="alert">{error}</p>}
        {working && progress && <p role="status">{progress}</p>}
        {status && <p className="more-conversions-status" role="status">{status}</p>}
      </div>
    </section>
  )
}
