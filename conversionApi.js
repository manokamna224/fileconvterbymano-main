import JSZip from 'jszip'
import { auth } from './firebase'

const API_BASE = (import.meta.env.VITE_CONVERSION_API_URL || '/api').replace(/\/$/, '')

const OUTPUT_TYPES = {
  'docx-to-pdf': ['application/pdf'],
  'ppt-to-pdf': ['application/pdf'],
  'pdf-to-docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  'pdf-to-image': ['application/zip'],
  'docx-to-image': ['application/zip'],
  'images-to-pdf': ['application/pdf'],
  'pdf-merge': ['application/pdf'],
  'pdf-split': ['application/zip'],
  'pdf-reorder': ['application/pdf'],
  'pdf-rotate': ['application/pdf'],
  'pdf-compress': ['application/pdf'],
  'pdf-extract-images': ['application/zip'],
  'pdf-protect': ['application/pdf'],
  'pdf-unlock': ['application/pdf'],
  'pdf-watermark': ['application/pdf'],
  'pdf-page-numbers': ['application/pdf'],
  'pdf-to-text': ['text/plain'],
  'pdf-ocr': ['application/pdf'],
  'pdf-ocr-to-docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  'pdf-ocr-to-text': ['text/plain'],
  'image-ocr-to-text': ['text/plain'],
  'image-ocr-to-pdf': ['application/pdf'],
  'html-to-pdf': ['application/pdf'],
  'markdown-to-pdf': ['application/pdf'],
  'markdown-to-docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  'text-to-pdf': ['application/pdf'],
  'rtf-to-pdf': ['application/pdf'],
  'odt-to-pdf': ['application/pdf'],
  'xlsx-to-pdf': ['application/pdf'],
  'heic-to-jpg': ['image/jpeg'],
  'pdf-to-excel': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  'pdf-to-pptx': ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  'ppt-to-image': ['application/zip'],
  'csv-to-xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  'xlsx-to-csv': ['text/csv'],
  'csv-to-json': ['application/json'],
  'json-to-csv': ['text/csv'],
  'xlsx-to-json': ['application/json'],
  'json-to-xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
}

function getErrorMessage(body, status) {
  if (body) {
    try {
      const payload = JSON.parse(body)
      const detail = payload?.detail
      if (typeof detail === 'string' && detail.trim()) return detail
      if (Array.isArray(detail)) {
        const messages = detail
          .map((item) => item?.msg)
          .filter((message) => typeof message === 'string' && message.trim())
        if (messages.length) return messages.join('; ')
      }
    } catch {
      // Use the raw response when the server does not return JSON.
    }
    if (/^\s*<(?:!doctype html|html|head|body)\b/i.test(body)) {
      return `The conversion API returned an HTML error (HTTP ${status}). Check its URL and service health.`
    }
    return body
  }
  return `Conversion failed (${status}).`
}

async function authenticatedFetch(path, options) {
  const user = auth.currentUser
  if (!user) throw new Error('Sign in is required to use conversion services.')

  const headers = new Headers(options.headers)
  headers.set('Authorization', `Bearer ${await user.getIdToken()}`)
  return fetch(`${API_BASE}${path}`, { ...options, headers })
}

const pause = (milliseconds) => new Promise((resolve) => window.setTimeout(resolve, milliseconds))

/**
 * @param {File[]} files
 * @param {string} operation
 * @param {Record<string, string | number | boolean>} [options]
 * @param {(job: { message: string }) => void} [onProgress]
 */
export async function convertFiles(files, operation, options = {}, onProgress = () => {}) {
  const form = new FormData()
  for (const file of files) form.append('files', file, file.name)
  form.append('operation', operation)
  for (const [key, value] of Object.entries(options)) {
    form.append(key, String(value))
  }

  if (operation === 'pdf-protect' || operation === 'pdf-unlock') {
    const response = await authenticatedFetch('/convert', { method: 'POST', body: form })
    if (!response.ok) {
      throw new Error(getErrorMessage(await response.text(), response.status))
    }
    const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
    const expectedTypes = OUTPUT_TYPES[operation]
    if (contentType && expectedTypes && !expectedTypes.includes(contentType) && contentType !== 'application/octet-stream') {
      throw new Error('The conversion server returned an unexpected response. Please try again later.')
    }
    return response.blob()
  }

  const response = await authenticatedFetch('/jobs', { method: 'POST', body: form })
  if (!response.ok) {
    throw new Error(getErrorMessage(await response.text(), response.status))
  }

  const job = await response.json()
  if (typeof job.jobId !== 'string' || !/^[a-f0-9]{32}$/.test(job.jobId)) {
    throw new Error('The conversion server returned an invalid job identifier.')
  }

  const deadline = Date.now() + 5 * 60 * 1000
  let status
  do {
    if (Date.now() >= deadline) {
      throw new Error('The conversion is taking longer than expected. Please try again later.')
    }
    await pause(1200)
    const statusResponse = await authenticatedFetch(`/jobs/${job.jobId}`, { method: 'GET' })
    if (!statusResponse.ok) {
      throw new Error(getErrorMessage(await statusResponse.text(), statusResponse.status))
    }
    status = await statusResponse.json()
    if (typeof status.status !== 'string') {
      throw new Error('The conversion server returned an invalid job status.')
    }
    onProgress(status)
    if (status.status === 'failed') {
      throw new Error(status.message || 'The conversion failed.')
    }
    if (!['queued', 'processing', 'complete'].includes(status.status)) {
      throw new Error('The conversion server returned an unknown job status.')
    }
  } while (status.status !== 'complete')

  const resultResponse = await authenticatedFetch(`/jobs/${job.jobId}/result`, { method: 'GET' })
  if (!resultResponse.ok) {
    throw new Error(getErrorMessage(await resultResponse.text(), resultResponse.status))
  }

  const contentType = resultResponse.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
  const expectedTypes = OUTPUT_TYPES[operation]
  if (contentType && expectedTypes && !expectedTypes.includes(contentType) && contentType !== 'application/octet-stream') {
    throw new Error('The conversion server returned an unexpected response. Please try again later.')
  }
  return resultResponse.blob()
}

export async function extractPdfText(file) {
  const form = new FormData()
  form.append('file', file, file.name)
  const response = await authenticatedFetch('/pdf/text', { method: 'POST', body: form })
  if (!response.ok) {
    throw new Error(getErrorMessage(await response.text(), response.status))
  }

  const result = await response.json()
  if (!Array.isArray(result.items)) {
    throw new Error('The conversion server returned invalid PDF text data.')
  }
  return result.items
}

export async function applyPdfTextEdits(file, edits) {
  const form = new FormData()
  form.append('file', file, file.name)
  form.append('edits', JSON.stringify(edits))
  const response = await authenticatedFetch('/pdf/edit-text', { method: 'POST', body: form })
  if (!response.ok) {
    throw new Error(getErrorMessage(await response.text(), response.status))
  }

  const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
  if (contentType && contentType !== 'application/pdf' && contentType !== 'application/octet-stream') {
    throw new Error('The text-editing service returned an unexpected response.')
  }
  return {
    blob: await response.blob(),
    warning: response.headers.get('x-pdf-edit-warning') || '',
  }
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export async function imageArchiveToPreviews(blob) {
  const archive = await JSZip.loadAsync(blob)
  const entries = Object.values(archive.files).filter((entry) => !entry.dir)
  const images = await Promise.all(entries.map(async (entry) => {
    const data = await entry.async('uint8array')
    const extension = entry.name.split('.').pop().toLowerCase()
    const type = extension === 'jpg' || extension === 'jpeg'
      ? 'image/jpeg'
      : extension === 'webp' ? 'image/webp' : 'image/png'
    return {
      name: entry.name.split('/').pop(),
      url: URL.createObjectURL(new Blob([data], { type })),
    }
  }))

  if (!images.length) throw new Error('The server returned no images.')
  return images
}
