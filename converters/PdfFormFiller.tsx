import { useState } from 'react'

type InteractivePdfField = {
  getName: () => string
  getText?: () => string
  setText?: (value: string) => void
  check?: () => void
  uncheck?: () => void
  isChecked?: () => boolean
  select?: (value: string) => void
  getOptions?: () => string[]
  getSelected?: () => string | string[]
  isRequired?: () => boolean
}

type FieldDescriptor = {
  name: string
  kind: 'text' | 'checkbox' | 'choice' | 'unsupported'
  options: string[]
  required: boolean
  supported: boolean
  value: string
}

const MAX_FORM_PDF_BYTES = 100 * 1024 * 1024
const MAX_FORM_PDF_PAGES = 200

function describeField(field: InteractivePdfField): FieldDescriptor {
  const isText = typeof field.setText === 'function'
  const isCheckbox = typeof field.check === 'function' && typeof field.uncheck === 'function'
  const isChoice = typeof field.select === 'function' && typeof field.getOptions === 'function'
  const supported = isText || isCheckbox || isChoice
  const options = isChoice ? field.getOptions?.() || [] : []
  const selected = isChoice && typeof field.getSelected === 'function' ? field.getSelected() : ''

  return {
    name: field.getName(),
    kind: isText ? 'text' : isCheckbox ? 'checkbox' : isChoice ? 'choice' : 'unsupported',
    options,
    required: typeof field.isRequired === 'function' && field.isRequired(),
    supported,
    value: isText ? field.getText?.() || '' : isCheckbox ? String(field.isChecked?.() || false) : Array.isArray(selected) ? selected[0] || '' : selected,
  }
}

export default function PdfFormFiller() {
  const [file, setFile] = useState<File | null>(null)
  const [fields, setFields] = useState<FieldDescriptor[]>([])
  const [values, setValues] = useState<Record<string, string>>({})
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  async function inspectFile(nextFile: File) {
    setFile(nextFile)
    setFields([])
    setValues({})
    setError('')
    setStatus('')
    try {
      if (nextFile.size > MAX_FORM_PDF_BYTES) throw new Error('Choose a PDF smaller than 100 MB.')
      const { PDFDocument } = await import('pdf-lib')
      const doc = await PDFDocument.load(await nextFile.arrayBuffer())
      if (doc.getPageCount() > MAX_FORM_PDF_PAGES) throw new Error('PDF form filling supports at most 200 pages.')
      const nextFields = doc.getForm().getFields().map((field) => describeField(field))
      setFields(nextFields)
      setValues(Object.fromEntries(nextFields.filter((field) => field.supported).map((field) => [field.name, field.value])))
      if (!nextFields.length) setStatus('This PDF does not contain interactive form fields.')
      else if (!nextFields.some((field) => field.supported)) setStatus('This PDF contains fields that cannot be filled by this tool.')
      else setStatus('Form detected. Complete the supported fields and download your copy.')
    } catch (loadError) {
      setFile(null)
      setError(loadError instanceof Error ? loadError.message : 'This PDF could not be opened. Check that it is not password-protected or damaged.')
    }
  }

  async function saveForm() {
    if (!file) return
    const missing = fields.find((field) => field.supported && field.required && (
      field.kind === 'checkbox' ? values[field.name] !== 'true' : !values[field.name]?.trim()
    ))
    if (missing) {
      setError(`Complete the required field “${missing.name}” before downloading.`)
      return
    }
    setWorking(true)
    setError('')
    setStatus('')
    try {
      const { PDFDocument } = await import('pdf-lib')
      const doc = await PDFDocument.load(await file.arrayBuffer())
      const form = doc.getForm()
      fields.filter((field) => field.supported).forEach((field) => {
        const pdfField = form.getField(field.name) as InteractivePdfField
        const value = values[field.name] || ''
        if (field.kind === 'text') {
          if (!pdfField.setText) throw new Error(`Text field “${field.name}” is no longer available.`)
          pdfField.setText(value)
        } else if (field.kind === 'checkbox') {
          if (!pdfField.check || !pdfField.uncheck) throw new Error(`Checkbox “${field.name}” is no longer available.`)
          value === 'true' ? pdfField.check() : pdfField.uncheck()
        } else if (field.kind === 'choice' && value) {
          if (!pdfField.select) throw new Error(`Choice field “${field.name}” is no longer available.`)
          pdfField.select(value)
        }
      })
      const bytes = await doc.save()
      const buffer = new ArrayBuffer(bytes.byteLength)
      new Uint8Array(buffer).set(bytes)
      const url = URL.createObjectURL(new Blob([buffer], { type: 'application/pdf' }))
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = file.name.replace(/\.pdf$/i, '_filled.pdf')
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setStatus('Filled PDF downloaded. Processing stayed in your browser.')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'The form could not be saved.')
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className="more-conversions" aria-labelledby="pdf-form-filler-title">
      <header>
        <h1 id="pdf-form-filler-title">PDF form filler</h1>
        <p>Fill supported interactive fields locally. Your PDF is not uploaded.</p>
      </header>
      <div className="more-conversions-card">
        <label htmlFor="pdf-form-file">Choose a fillable PDF</label>
        <input
          id="pdf-form-file"
          type="file"
          accept=".pdf,application/pdf"
          onChange={(event) => {
            const nextFile = event.target.files?.[0]
            if (nextFile) inspectFile(nextFile)
            event.target.value = ''
          }}
        />
        {fields.filter((field) => field.supported).map((field) => (
          <label key={field.name} className="pdf-form-field">
            {field.name}{field.required ? ' *' : ''}
            {field.kind === 'checkbox' ? (
              <input
                type="checkbox"
                checked={values[field.name] === 'true'}
                onChange={(event) => setValues((current) => ({ ...current, [field.name]: String(event.target.checked) }))}
              />
            ) : field.kind === 'choice' ? (
              <select
                value={values[field.name] || ''}
                onChange={(event) => setValues((current) => ({ ...current, [field.name]: event.target.value }))}
              >
                <option value="">Select an option</option>
                {field.options.map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            ) : (
              <input
                type="text"
                value={values[field.name] || ''}
                onChange={(event) => setValues((current) => ({ ...current, [field.name]: event.target.value }))}
              />
            )}
          </label>
        ))}
        {fields.some((field) => !field.supported) && (
          <p>Some signature or specialized fields are not supported and will remain unchanged.</p>
        )}
        {file && fields.some((field) => field.supported) && (
          <button type="button" disabled={working} onClick={saveForm}>
            {working ? 'Saving…' : 'Download filled PDF'}
          </button>
        )}
        {error && <p className="more-conversions-error" role="alert">{error}</p>}
        {status && <p className="more-conversions-status" role="status">{status}</p>}
      </div>
    </section>
  )
}
