import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { expect, test } from '@playwright/test'
import { PDFDocument, rgb } from 'pdf-lib'

test.setTimeout(90_000)
test.describe.configure({ mode: 'serial' })

const PASSWORD_PADDING = Buffer.from(
  '28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A',
  'hex',
)

function md5(data) {
  return createHash('md5').update(data).digest()
}

function rc4(data, key) {
  const state = Array.from({ length: 256 }, (_, index) => index)
  let j = 0
  for (let i = 0; i < 256; i++) {
    j = (j + state[i] + key[i % key.length]) & 255
    ;[state[i], state[j]] = [state[j], state[i]]
  }
  const output = Buffer.alloc(data.length)
  let i = 0
  j = 0
  for (let index = 0; index < data.length; index++) {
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

async function onePagePdf(width = 72, height = 72, color) {
  const document = await PDFDocument.create()
  const page = document.addPage([width, height])
  if (color) page.drawRectangle({ x: 0, y: 0, width, height, color })
  return Buffer.from(await document.save())
}

async function prepareConversion(page, pdfBytes, { format = 'png', dpi = '72', name = 'input.pdf' } = {}) {
  await page.goto('/local/pdf-to-image')
  await page.locator('#pdf-to-image-file').setInputFiles({
    name,
    mimeType: 'application/pdf',
    buffer: pdfBytes,
  })
  await page.locator('#pdf-to-image-format').selectOption(format)
  await page.locator('#pdf-to-image-dpi').selectOption(dpi)
}

async function startConversion(page, pdfBytes, options = {}) {
  await prepareConversion(page, pdfBytes, options)
  const format = options.format || 'png'
  await page.getByRole('button', { name: `⬇ Convert to ${format.toUpperCase()}` }).click()
}

async function convertAndReadImage(page, pdfBytes, options = {}) {
  await prepareConversion(page, pdfBytes, options)
  const downloadPromise = page.waitForEvent('download')
  const format = options.format || 'png'
  await page.getByRole('button', { name: `⬇ Convert to ${format.toUpperCase()}` }).click()
  const download = await downloadPromise
  return {
    download,
    bytes: await readFile(await download.path()),
  }
}

test('downloads a single-page image directly at 72 and 300 DPI', async ({ page }) => {
  const input = await onePagePdf()
  for (const dpi of ['72', '300']) {
    const { download, bytes: image } = await convertAndReadImage(page, input, { dpi })
    expect(download.suggestedFilename()).toBe('input-page-001.png')
    expect(image.readUInt32BE(16)).toBe(Number(dpi))
    expect(image.readUInt32BE(20)).toBe(Number(dpi))
  }
})

test('fills transparent page backgrounds white for JPEG output', async ({ page }) => {
  const { download, bytes } = await convertAndReadImage(page, await onePagePdf(), { format: 'jpeg', dpi: '150' })
  expect(download.suggestedFilename()).toBe('input-page-001.jpg')
  const jpeg = bytes.toString('base64')
  const rendered = await page.evaluate(async (base64) => {
    const binary = atob(base64)
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
    const canvas = new OffscreenCanvas(image.width, image.height)
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    return {
      width: image.width,
      height: image.height,
      pixel: Array.from(context.getImageData(0, 0, 1, 1).data),
    }
  }, jpeg)
  expect(rendered.width).toBe(150)
  expect(rendered.height).toBe(150)
  expect(rendered.pixel[0]).toBeGreaterThan(240)
  expect(rendered.pixel[1]).toBeGreaterThan(240)
  expect(rendered.pixel[2]).toBeGreaterThan(240)
})

test('creates WebP files with the matching extension and encoding', async ({ page }) => {
  const { download, bytes: image } = await convertAndReadImage(page, await onePagePdf(), { format: 'webp' })
  expect(download.suggestedFilename()).toBe('input-page-001.webp')
  expect(image.toString('ascii', 8, 12)).toBe('WEBP')
})

test('rejects encrypted and corrupt PDFs without downloading an image', async ({ page }) => {
  await page.goto('/local/pdf-to-image')
  await page.locator('#pdf-to-image-file').setInputFiles({
    name: 'protected.pdf',
    mimeType: 'application/pdf',
    buffer: encryptedPdf(),
  })
  await page.getByRole('button', { name: '⬇ Convert to JPEG' }).click()
  await expect(page.getByRole('alert')).toContainText('Unlock the PDF first', { timeout: 20_000 })

  await page.locator('#pdf-to-image-file').setInputFiles({
    name: 'corrupt.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('not a pdf'),
  })
  await page.getByRole('button', { name: '⬇ Convert to JPEG' }).click()
  await expect(page.getByRole('alert')).toContainText('PDF signature is missing')

  await page.locator('#pdf-to-image-file').setInputFiles({
    name: 'empty.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.alloc(0),
  })
  await page.getByRole('button', { name: '⬇ Convert to JPEG' }).click()
  await expect(page.getByRole('alert')).toContainText('file is empty')
})

test('rejects PDFs over 200 pages and files over 100 MB before rendering', async ({ page }) => {
  await page.goto('/local/pdf-to-image')
  await page.locator('#pdf-to-image-file').waitFor({ state: 'attached' })
  await page.evaluate(() => {
    const file = new File([new Uint8Array([37, 80, 68, 70, 45])], 'oversized.pdf', { type: 'application/pdf' })
    Object.defineProperty(file, 'size', { value: 100 * 1024 * 1024 + 1 })
    const transfer = new DataTransfer()
    transfer.items.add(file)
    const input = document.querySelector('#pdf-to-image-file')
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await page.getByRole('button', { name: '⬇ Convert to JPEG' }).click()
  await expect(page.getByRole('alert')).toContainText('smaller than 100 MB')

  const document = await PDFDocument.create()
  for (let pageIndex = 0; pageIndex <= 200; pageIndex++) document.addPage([72, 72])
  await page.goto('/local/pdf-to-image')
  await page.locator('#pdf-to-image-file').setInputFiles({
    name: 'over-limit.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await document.save()),
  })
  await page.getByRole('button', { name: '⬇ Convert to JPEG' }).click()
  await expect(page.getByRole('alert')).toContainText('limit is 200 pages', { timeout: 30_000 })
})

test('previews every multi-page image with individual, all-image, and ZIP downloads', async ({ page }) => {
  const document = await PDFDocument.create()
  const first = document.addPage([72, 72])
  first.drawRectangle({ x: 0, y: 0, width: 72, height: 72, color: rgb(1, 0, 0) })
  const second = document.addPage([72, 72])
  second.drawRectangle({ x: 0, y: 0, width: 72, height: 72, color: rgb(0, 0, 1) })
  await startConversion(page, Buffer.from(await document.save()))
  const previews = page.locator('.pdf-image-card img')
  await expect(previews).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Download All Images' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download as ZIP' })).toBeVisible()
  const colors = await previews.evaluateAll(async (images) => Promise.all(images.map(async (image) => {
    const bitmap = await createImageBitmap(await (await fetch(image.src)).blob())
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')
    context.drawImage(bitmap, 0, 0)
    return Array.from(context.getImageData(36, 36, 1, 1).data)
  })))
  expect(colors[0][0]).toBeGreaterThan(colors[0][2])
  expect(colors[1][2]).toBeGreaterThan(colors[1][0])

  const individualDownloadPromise = page.waitForEvent('download')
  await page.locator('.pdf-image-card').first().getByRole('button', { name: 'Download' }).click()
  expect((await individualDownloadPromise).suggestedFilename()).toBe('input-page-001.png')

  const firstDownloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download All Images' }).click()
  const firstDownload = await firstDownloadPromise
  const secondDownload = await page.waitForEvent('download')
  expect([firstDownload.suggestedFilename(), secondDownload.suggestedFilename()]).toEqual([
    'input-page-001.png', 'input-page-002.png',
  ])

  const zipDownloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download as ZIP' }).click()
  const zipDownload = await zipDownloadPromise
  const zip = await JSZip.loadAsync(await readFile(await zipDownload.path()))
  expect(Object.keys(zip.files).filter((name) => !zip.files[name].dir)).toEqual([
    'page-001.png',
    'page-002.png',
  ])
})

test('uses the main-thread canvas fallback when OffscreenCanvas is unavailable', async ({ page }) => {
  await page.addInitScript(() => { delete window.OffscreenCanvas })
  const { bytes } = await convertAndReadImage(page, await onePagePdf())
  expect(bytes.readUInt32BE(16)).toBe(72)
})

test('reuses cached renderer assets while offline after the first conversion', async ({ page, context }) => {
  const input = await onePagePdf()
  await page.goto('/local/pdf-to-image')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    return true
  })
  await page.reload()
  await convertAndReadImage(page, input)
  await context.setOffline(true)
  await page.reload()
  const { bytes } = await convertAndReadImage(page, input)
  expect(bytes.readUInt32BE(16)).toBe(72)
})
