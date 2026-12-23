import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { expect, test } from '@playwright/test'
import { degrees, PDFDocument, rgb } from 'pdf-lib'

test.setTimeout(120_000)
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

async function createPdf({ pages = 1, rotated = false, cropBox = false, withText = false } = {}) {
  const document = await PDFDocument.create()
  for (let index = 0; index < pages; index += 1) {
    const page = document.addPage([360, 240])
    if (cropBox) page.setCropBox(35, 25, 250, 150)
    if (rotated && index === 0) page.setRotation(degrees(90))
    if (withText) page.drawText(`Text on page ${index + 1}`, { x: 60, y: 120, size: 14 })
  }
  return Buffer.from(await document.save())
}

async function runTool(page, operation, bytes, {
  name = 'input.pdf',
  configure = async () => {},
  expectDownload = true,
} = {}) {
  await page.goto('/local/pdf-tools')
  await page.locator('#pdf-tool-operation').selectOption(operation)
  await page.locator('input[type="file"]').setInputFiles({
    name,
    mimeType: 'application/pdf',
    buffer: bytes,
  })
  if (operation === 'pdf-watermark') {
    await page.locator('#pdf-watermark-text').fill('CONFIDENTIAL')
  }
  await configure(page)
  if (!expectDownload) {
    await page.locator('.pdf-tools-submit').click()
    return null
  }
  await page.locator('.pdf-tools-submit').click()
  const result = await Promise.race([
    page.waitForEvent('download').then((download) => ({ download })),
    page.getByRole('alert').waitFor({ state: 'visible', timeout: 15_000 }).then(async () => ({
      error: await page.getByRole('alert').innerText(),
    })),
  ])
  if (result.error) throw new Error(result.error)
  const download = result.download
  return readFile(await download.path())
}

async function runToolExpectError(page, operation, bytes, expectedMessage, options) {
  await runTool(page, operation, bytes, { ...options, expectDownload: false })
  await expect(page.getByRole('alert')).toContainText(expectedMessage, { timeout: 20_000 })
}

test('watermarks rotated pages within their CropBox and rejects unsupported Hindi text', async ({ page }) => {
  const input = await createPdf({ rotated: true, cropBox: true })
  const output = await runTool(page, 'pdf-watermark', input, {
    configure: async (currentPage) => {
      await currentPage.locator('#pdf-watermark-text').fill('CONFIDENTIAL')
      await currentPage.locator('#pdf-watermark-diagonal').uncheck()
      await currentPage.locator('#pdf-watermark-position').selectOption('center')
      await currentPage.locator('#pdf-watermark-opacity').fill('0.4')
      await currentPage.locator('#pdf-watermark-font-size').fill('22')
    },
  })
  const result = await PDFDocument.load(output)
  const resultPage = result.getPage(0)
  expect(resultPage.getRotation().angle).toBe(90)
  expect(resultPage.getCropBox()).toMatchObject({ x: 35, y: 25, width: 250, height: 150 })

  await runToolExpectError(page, 'pdf-watermark', input, 'Unicode fonts are not embedded', {
    configure: async (currentPage) => currentPage.locator('#pdf-watermark-text').fill('गोपनीय'),
  })
})

test('page numbers honor start, format, placement, rotation, and CropBox', async ({ page }) => {
  const input = await createPdf({ rotated: true, cropBox: true })
  const output = await runTool(page, 'pdf-page-numbers', input, {
    configure: async (currentPage) => {
      await currentPage.locator('#pdf-page-number-start').fill('7')
      await currentPage.locator('#pdf-page-number-format').selectOption('page-of')
      await currentPage.locator('#pdf-page-number-vertical').selectOption('top')
      await currentPage.locator('#pdf-page-number-horizontal').selectOption('right')
      await currentPage.locator('#pdf-page-number-font-size').fill('14')
      await currentPage.locator('#pdf-page-number-margin').fill('12')
    },
  })
  const result = await PDFDocument.load(output)
  expect(result.getPage(0).getRotation().angle).toBe(90)
  expect(result.getPage(0).getCropBox()).toMatchObject({ x: 35, y: 25, width: 250, height: 150 })
  await page.locator('#pdf-tool-operation').selectOption('pdf-to-text')
  await page.locator('input[type="file"]').setInputFiles({
    name: 'numbered.pdf',
    mimeType: 'application/pdf',
    buffer: output,
  })
  const textDownloadPromise = page.waitForEvent('download')
  await page.locator('.pdf-tools-submit').click()
  const textDownload = await textDownloadPromise
  expect((await readFile(await textDownload.path())).toString('utf8')).toContain('Page 7 of 1')
})

test('extracts selectable text in page order with page separators and directs scans to OCR', async ({ page }) => {
  const input = await createPdf({ pages: 2, withText: true })
  const output = await runTool(page, 'pdf-to-text', input)
  const text = output.toString('utf8')
  expect(text.indexOf('--- Page 1 ---')).toBeLessThan(text.indexOf('Text on page 1'))
  expect(text.indexOf('Text on page 1')).toBeLessThan(text.indexOf('--- Page 2 ---'))
  expect(text.indexOf('--- Page 2 ---')).toBeLessThan(text.indexOf('Text on page 2'))

  await runToolExpectError(page, 'pdf-to-text', await createPdf(), 'use the OCR tool')
})

test('extracts embedded images per page with zero-padded names and reports none', async ({ page }) => {
  const imageBase64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 3
    canvas.height = 2
    const context = canvas.getContext('2d')
    context.fillStyle = '#e53935'
    context.fillRect(0, 0, 3, 2)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  const imageBytes = Buffer.from(imageBase64, 'base64')
  const document = await PDFDocument.create()
  for (let pageIndex = 0; pageIndex < 2; pageIndex += 1) {
    const page = document.addPage([200, 200])
    const image = await document.embedPng(imageBytes)
    page.drawImage(image, { x: 20, y: 20, width: 50, height: 50 })
  }
  const input = Buffer.from(await document.save())
  const output = await runTool(page, 'pdf-extract-images', input)
  const archive = await JSZip.loadAsync(output)
  expect(Object.keys(archive.files).filter((name) => !archive.files[name].dir).sort()).toEqual([
    'page-001-img-01.png',
    'page-002-img-01.png',
  ])
  expect((await archive.file('page-001-img-01.png').async('nodebuffer')).subarray(0, 8))
    .toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))

  await runToolExpectError(page, 'pdf-extract-images', await createPdf(), 'No embedded images were found')
})

test('rejects encrypted, corrupt, empty, and over-200-page PDFs', async ({ page }) => {
  for (const operation of ['pdf-watermark', 'pdf-page-numbers', 'pdf-to-text', 'pdf-extract-images']) {
    await runToolExpectError(page, operation, encryptedPdf(), 'Unlock the PDF first')
  }
  await runToolExpectError(page, 'pdf-to-text', Buffer.from('not a PDF'), 'signature is missing')
  await runToolExpectError(page, 'pdf-to-text', Buffer.alloc(0), 'PDF is empty')
  await runToolExpectError(page, 'pdf-to-text', await createPdf({ pages: 201 }), 'limit is 200 pages')
})

test('runs the local PDF worker offline after its assets are cached', async ({ page, context }) => {
  await page.goto('/local/pdf-tools')
  await page.evaluate(async () => navigator.serviceWorker.ready)
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
  const input = await createPdf({ withText: true })
  const firstOutput = await runTool(page, 'pdf-to-text', input)
  expect(firstOutput.toString('utf8')).toContain('Text on page 1')

  await context.setOffline(true)
  try {
    const offlineOutput = await runTool(page, 'pdf-to-text', input)
    expect(offlineOutput.toString('utf8')).toContain('Text on page 1')
  } finally {
    await context.setOffline(false)
  }
})
