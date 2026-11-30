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

export async function convertFiles(files, operation, options = {}) {
  const form = new FormData()
  for (const file of files) form.append('files', file, file.name)
  form.append('operation', operation)
  for (const [key, value] of Object.entries(options)) {
    form.append(key, String(value))
  }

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
