import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs'
import { expect, test } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import UTIF from 'utif'

test.setTimeout(180_000)
test.describe.configure({ mode: 'serial' })

const PASSWORD_PADDING = Buffer.from(
  '28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A',
  'hex',
)

pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(
  path.resolve('node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs'),
).href

function md5(data) {
  return createHash('md5').update(data).digest()
}

function rc4(data, key) {
  const state = Array.from({ length: 256 }, (_, index) => index)
  let j = 0
  for (let i = 0; i < 256; i += 1) {
    j = (j + state[i] + key[i % key.length]) & 255
    ;[state[i], state[j]] = [state[j], state[i]]
  }
  const output = Buffer.alloc(data.length)
  let i = 0
  j = 0
  for (let index = 0; index < data.length; index += 1) {
    i = (i + 1) & 255
    j = (j + state[i]) & 255
    ;[state[i], state[j]] = [state[j], state[i]]
    output[index] = data[index] ^ state[(state[i] + state[j]) & 255]
  }
  return output
}

function padPassword(password) {
  return Buffer.concat([Buffer.from(password), PASSWORD_PADDING]).subarray(0, 32)
}

function encryptedPdf() {
  const fileId = Buffer.from('0123456789ABCDEF0123456789ABCDEF', 'hex')
  const ownerEntry = rc4(padPassword('user-password'), md5(padPassword('owner-password')).subarray(0, 5))
  const permissions = Buffer.alloc(4)
  permissions.writeInt32LE(-4)
  const fileKey = md5(Buffer.concat([
    padPassword('user-password'),
    ownerEntry,
    permissions,
    fileId,
  ])).subarray(0, 5)
  const userEntry = rc4(PASSWORD_PADDING, fileKey)
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] /Resources << >> /Contents 4 0 R >>',
    '<< /Length 0 >>\nstream\n\nendstream',
    `<< /Filter /Standard /V 1 /R 2 /O <${ownerEntry.toString('hex')}> /U <${userEntry.toString('hex')}> /P -4 >>`,
  ]
  const chunks = [Buffer.from('%PDF-1.4\n')]
  const offsets = [0]
  for (const [index, body] of objects.entries()) {
    offsets.push(Buffer.concat(chunks).length)
    chunks.push(Buffer.from(`${index + 1} 0 obj\n${body}\nendobj\n`))
  }
  const xrefOffset = Buffer.concat(chunks).length
  chunks.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`))
  for (const offset of offsets.slice(1)) {
    chunks.push(Buffer.from(`${String(offset).padStart(10, '0')} 00000 n \n`))
  }
  chunks.push(Buffer.from(
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Encrypt 5 0 R /ID [<${fileId.toString('hex')}><${fileId.toString('hex')}>] >>\nstartxref\n${xrefOffset}\n%%EOF`,
  ))
  return Buffer.concat(chunks)
}

async function textImage(page, text) {
  const base64 = await page.evaluate((content) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1800
    canvas.height = 300
    const context = canvas.getContext('2d')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#000'
    context.textBaseline = 'middle'
    context.font = '96px "Nirmala UI", "Noto Sans Devanagari", sans-serif'
    context.fillText(content, 48, canvas.height / 2)
    return canvas.toDataURL('image/png').split(',')[1]
  }, text)
  return Buffer.from(base64, 'base64')
}

async function tiffTextImage(page, text) {
  const { base64, width, height } = await page.evaluate((content) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1800
    canvas.height = 300
    const context = canvas.getContext('2d')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#000'
    context.textBaseline = 'middle'
    context.font = '96px "Nirmala UI", "Noto Sans Devanagari", sans-serif'
    context.fillText(content, 48, canvas.height / 2)
    const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data
    let binary = ''
    for (let index = 0; index < rgba.length; index += 32_768) {
      binary += String.fromCharCode(...rgba.subarray(index, index + 32_768))
    }
    return { base64: btoa(binary), width: canvas.width, height: canvas.height }
  }, text)
  return Buffer.from(UTIF.encodeImage(Buffer.from(base64, 'base64'), width, height))
}

async function scannedPdf(page, pageTexts) {
  const document = await PDFDocument.create()
  for (const text of pageTexts) {
    const imageBytes = await textImage(page, text)
    const image = await document.embedPng(imageBytes)
    const pdfPage = document.addPage([612, 150])
    pdfPage.drawImage(image, { x: 0, y: 0, width: 612, height: 150 })
  }
  return Buffer.from(await document.save())
}

async function selectOcr(page, operation, language, fileName, bytes) {
  await page.goto('/local/ocr')
  await page.locator('#conversion-operation').selectOption(operation)
  await page.locator('#conversion-file').setInputFiles({
    name: fileName,
    mimeType: fileName.toLowerCase().endsWith('.pdf')
      ? 'application/pdf'
      : /\.(?:tif|tiff)$/i.test(fileName) ? 'image/tiff' : 'image/png',
    buffer: bytes,
  })
  await page.locator('#ocr-language').selectOption(language)
}

async function runOcr(page, operation, language, fileName, bytes) {
  await selectOcr(page, operation, language, fileName, bytes)
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Convert', exact: true }).click()
  const result = await Promise.race([
    downloadPromise.then((download) => ({ download })),
    page.getByRole('alert').waitFor({ state: 'visible', timeout: 150_000 }).then(async () => ({
      error: await page.getByRole('alert').innerText(),
    })),
  ])
  if (result.error) throw new Error(result.error)
  return readFile(await result.download.path())
}

async function expectOcrError(page, operation, language, fileName, bytes, message) {
  await selectOcr(page, operation, language, fileName, bytes)
  await page.getByRole('button', { name: 'Convert', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText(message, { timeout: 60_000 })
}

async function extractedPdfText(bytes) {
  const document = await pdfjsLib.getDocument({
    data: new Uint8Array(bytes),
    useWorkerFetch: false,
    isEvalSupported: false,
  }).promise
  try {
    const pages = []
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber)
      const content = await page.getTextContent()
      pages.push(content.items.map((item) => item.str).join(' '))
      page.cleanup()
    }
    return pages
  } finally {
    await document.destroy()
  }
}

test('recognizes English text from an image and downloads UTF-8 text locally', async ({ page }) => {
  const output = await runOcr(page, 'image-ocr-to-text', 'eng', 'english.png', await textImage(page, 'HELLO WORLD'))
  expect(output.toString('utf8')).toMatch(/HELLO\s+WORLD/i)
  await expect(page.getByRole('status')).toContainText('not uploaded')
})

test('decodes and recognizes a valid TIFF image locally', async ({ page }) => {
  const output = await runOcr(page, 'image-ocr-to-text', 'eng', 'tiff-image.tiff', await tiffTextImage(page, 'TIFF OCR'))
  expect(output.toString('utf8')).toMatch(/TIFF\s+OCR/i)
})

test('recognizes Hindi and mixed English + Hindi image text', async ({ page }) => {
  const hindi = await runOcr(page, 'image-ocr-to-text', 'hin', 'hindi.png', await textImage(page, 'नमस्ते दुनिया'))
  expect(hindi.toString('utf8')).toMatch(/[\u0900-\u097f]/)

  const mixed = await runOcr(page, 'image-ocr-to-text', 'eng+hin', 'mixed.png', await textImage(page, 'HELLO नमस्ते'))
  expect(mixed.toString('utf8')).toMatch(/HELLO/i)
  expect(mixed.toString('utf8')).toMatch(/[\u0900-\u097f]/)
})

test('extracts multi-page scanned PDF text in page order with page separators', async ({ page }) => {
  const input = await scannedPdf(page, ['PAGE ONE', 'PAGE TWO'])
  const output = (await runOcr(page, 'pdf-ocr-to-text', 'eng', 'scanned.pdf', input)).toString('utf8')
  expect(output.indexOf('--- Page 1 ---')).toBeLessThan(output.indexOf('PAGE ONE'))
  expect(output.indexOf('PAGE ONE')).toBeLessThan(output.indexOf('--- Page 2 ---'))
  expect(output.indexOf('--- Page 2 ---')).toBeLessThan(output.indexOf('PAGE TWO'))
})

test('creates searchable PDFs from images and scanned PDFs with selectable text', async ({ page }) => {
  const imageOutput = await runOcr(
    page,
    'image-ocr-to-pdf',
    'eng',
    'searchable-image.png',
    await textImage(page, 'IMAGE SEARCHABLE'),
  )
  const imageText = (await extractedPdfText(imageOutput)).join(' ')
  expect(imageText).toMatch(/IMAGE\s+SEARCHABLE/i)

  const hindiImageOutput = await runOcr(
    page,
    'image-ocr-to-pdf',
    'hin',
    'hindi-searchable.png',
    await textImage(page, 'नमस्ते दुनिया'),
  )
  const hindiSearchText = (await extractedPdfText(hindiImageOutput)).join(' ')
  expect(hindiSearchText).toMatch(/[\u0900-\u097f]/)

  const pdfInput = await scannedPdf(page, ['PDF SEARCHABLE'])
  const pdfOutput = await runOcr(page, 'pdf-ocr', 'eng', 'scanned.pdf', pdfInput)
  const pdfText = (await extractedPdfText(pdfOutput)).join(' ')
  expect(pdfText).toMatch(/PDF\s+SEARCHABLE/i)
})

test('cancels a running multi-page OCR job and does not download partial output', async ({ page }) => {
  const input = await scannedPdf(page, Array.from({ length: 21 }, (_, index) => `CANCEL PAGE ${index + 1}`))
  await selectOcr(page, 'pdf-ocr-to-text', 'eng', 'many-pages.pdf', input)
  const downloadPromise = page.waitForEvent('download', { timeout: 5_000 }).catch(() => null)
  await page.getByRole('button', { name: 'Convert', exact: true }).click()
  await expect(page.getByText(/few seconds per page/)).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText(/recognizing text/)).toBeVisible({ timeout: 90_000 })
  await page.getByRole('button', { name: 'Cancel OCR' }).click()
  await expect(page.getByRole('alert')).toContainText('OCR cancelled')
  expect(await downloadPromise).toBeNull()
})

test('uses cached Hindi OCR data offline and clearly rejects uncached Hindi data', async ({ browser, page }) => {
  const hindiImage = await textImage(page, 'नमस्ते')
  const cachedContext = await browser.newContext()
  const cachedPage = await cachedContext.newPage()
  try {
    await cachedPage.goto('/local/ocr')
    await cachedPage.evaluate(async () => navigator.serviceWorker.ready)
    await cachedPage.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
    const onlineOutput = await runOcr(cachedPage, 'image-ocr-to-text', 'hin', 'hindi.png', hindiImage)
    expect(onlineOutput.toString('utf8')).toMatch(/[\u0900-\u097f]/)
    await cachedContext.setOffline(true)
    const offlineOutput = await runOcr(cachedPage, 'image-ocr-to-text', 'hin', 'hindi.png', hindiImage)
    expect(offlineOutput.toString('utf8')).toMatch(/[\u0900-\u097f]/)
  } finally {
    await cachedContext.close()
  }

  const uncachedContext = await browser.newContext()
  const uncachedPage = await uncachedContext.newPage()
  try {
    await uncachedPage.goto('/local/ocr')
    await uncachedPage.evaluate(async () => navigator.serviceWorker.ready)
    await uncachedPage.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
    const englishImage = await textImage(uncachedPage, 'OFFLINE ENGLISH')
    await runOcr(uncachedPage, 'image-ocr-to-text', 'eng', 'english.png', englishImage)
    await uncachedContext.setOffline(true)
    await expectOcrError(
      uncachedPage,
      'image-ocr-to-text',
      'hin',
      'hindi.png',
      hindiImage,
      'not cached for offline use',
    )
  } finally {
    await uncachedContext.close()
  }
})

test('rejects encrypted, corrupt, empty, oversized, and over-200-page inputs', async ({ page }) => {
  await expectOcrError(page, 'pdf-ocr-to-text', 'eng', 'locked.pdf', encryptedPdf(), 'Unlock the PDF first')
  await expectOcrError(page, 'pdf-ocr-to-text', 'eng', 'fake.pdf', Buffer.from('not a PDF'), 'signature is missing')
  await expectOcrError(page, 'image-ocr-to-text', 'eng', 'fake.png', Buffer.from('not an image'), 'not a supported image')
  await expectOcrError(page, 'image-ocr-to-text', 'eng', 'empty.png', Buffer.alloc(0), 'file is empty')

  await page.goto('/local/ocr')
  await page.locator('#conversion-operation').selectOption('pdf-ocr-to-text')
  await page.evaluate(() => {
    const file = new File([new Uint8Array([37, 80, 68, 70, 45])], 'oversized.pdf', { type: 'application/pdf' })
    Object.defineProperty(file, 'size', { value: 100 * 1024 * 1024 + 1 })
    const transfer = new DataTransfer()
    transfer.items.add(file)
    const input = document.querySelector('#conversion-file')
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await expect(page.getByRole('alert')).toContainText('limited to 100 MB')

  const document = await PDFDocument.create()
  for (let index = 0; index <= 200; index += 1) document.addPage([72, 72])
  await expectOcrError(
    page,
    'pdf-ocr-to-text',
    'eng',
    'over-limit.pdf',
    Buffer.from(await document.save()),
    'limit is 200 pages',
  )
})
