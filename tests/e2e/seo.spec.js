import { expect, test } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'

test('public feature pages expose searchable metadata and navigation', async ({ page }) => {
  await page.goto('/features/pdf-tools')

  await expect(page).toHaveTitle(/PDF tools/i)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/PDF tools/i)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /PDF/i)
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toHaveAttribute('href', '/login')
  await expect(page.getByRole('link', { name: 'Open local PDF tools' })).toHaveAttribute('href', '/local/pdf-tools')
})

test('the app and local PDF tools are available while signed out', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /Convert & Edit/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible()

  await page.goto('/tools/pdf-tools')
  await expect(page.getByRole('heading', { name: 'PDF tools' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible()
})

test('server-assisted conversions show API availability before file selection', async ({ page }) => {
  const healthRequests = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/health')) healthRequests.push(request.url())
  })
  await page.goto('/tools/docx-to-pdf')
  const notice = page.locator('.api-availability-notice')
  const input = page.locator('input[type="file"]')
  await expect(notice).toBeVisible()
  await expect(notice).not.toContainText('Checking the configured service', { timeout: 5000 })

  if (await input.isDisabled()) {
    const noticeText = await notice.innerText()
    expect(noticeText).toMatch(/VITE_CONVERSION_API_URL|API offline/)
    expect(healthRequests).toHaveLength(noticeText.includes('VITE_CONVERSION_API_URL') ? 0 : 1)
    return
  }

  expect(healthRequests).toHaveLength(1)
  await input.setInputFiles({
    name: 'example.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from('not a real document'),
  })
  await page.getByRole('button', { name: '⬇ Convert to PDF' }).click()
  await expect(page.locator('.cv-error')).toContainText('Sign in is only required for server-assisted conversions')
})

test('image-to-PDF converts images locally without an account', async ({ page }) => {
  const pngBase64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 16
    canvas.height = 12
    const context = canvas.getContext('2d')
    context.fillStyle = '#2468ac'
    context.fillRect(0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png').split(',')[1]
  })

  await page.goto('/tools/image-to-pdf')
  await page.locator('input[type="file"]').setInputFiles({
    name: 'sample.png',
    mimeType: 'image/png',
    buffer: Buffer.from(pngBase64, 'base64'),
  })
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '⬇ Convert to PDF' }).click()
  const download = await downloadPromise
  const { readFile } = await import('node:fs/promises')
  const output = await PDFDocument.load(await readFile(await download.path()))
  expect(output.getPageCount()).toBe(1)
})

test('sitemap and PWA manifest are served', async ({ request }) => {
  const [sitemap, manifest] = await Promise.all([
    request.get('/sitemap.xml'),
    request.get('/manifest.webmanifest'),
  ])
  expect(sitemap.ok()).toBeTruthy()
  expect(await sitemap.text()).toContain('/features/pdf-tools')
  expect(manifest.ok()).toBeTruthy()
  expect((await manifest.json()).display).toBe('standalone')
})

test('PDF form filler edits a PDF locally and downloads the filled document', async ({ page }) => {
  const document = await PDFDocument.create()
  const form = document.getForm()
  const name = form.createTextField('customer.name')
  name.addToPage(document.addPage())
  const consent = form.createCheckBox('customer.consent')
  consent.addToPage(document.getPage(0))
  const bytes = await document.save()

  await page.goto('/local/pdf-form-filler')
  await page.locator('#pdf-form-file').setInputFiles({
    name: 'application.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(bytes),
  })
  await page.getByLabel('customer.name').fill('Example Customer')
  await page.getByLabel('customer.consent').check()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download filled PDF' }).click()
  const download = await downloadPromise
  const outputPath = await download.path()
  const filled = await PDFDocument.load(await import('node:fs/promises').then(({ readFile }) => readFile(outputPath)))
  expect(filled.getForm().getTextField('customer.name').getText()).toBe('Example Customer')
  expect(filled.getForm().getCheckBox('customer.consent').isChecked()).toBeTruthy()
})

test('browser PDF tools merge files locally', async ({ page }) => {
  const inputs = await Promise.all([0, 1].map(async (pageIndex) => {
    const document = await PDFDocument.create()
    document.addPage([300 + pageIndex, 400])
    return {
      name: `input-${pageIndex + 1}.pdf`,
      mimeType: 'application/pdf',
      buffer: Buffer.from(await document.save()),
    }
  }))

  await page.goto('/local/pdf-tools')
  await page.locator('input[type="file"]').setInputFiles(inputs)
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Merge PDFs' }).click()
  const download = await downloadPromise
  const outputPath = await download.path()
  const merged = await PDFDocument.load(await import('node:fs/promises').then(({ readFile }) => readFile(outputPath)))
  expect(merged.getPageCount()).toBe(2)
})

test('the cached PWA shell and local PDF tools work offline without API or Firebase errors', async ({ page }) => {
  const apiRequests = []
  const failedApiOrFirebaseRequests = []
  const firebaseConsoleErrors = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/')) apiRequests.push(request.url())
  })
  page.on('requestfailed', (request) => {
    if (/\/api\/|identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com/i.test(request.url())) {
      failedApiOrFirebaseRequests.push(request.url())
    }
  })
  page.on('console', (message) => {
    if (message.type() === 'error' && /firebase|identitytoolkit|securetoken/i.test(message.text())) {
      firebaseConsoleErrors.push(message.text())
    }
  })

  await page.goto('/')
  await expect(page.getByRole('heading', { name: /Convert & Edit/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible()
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))

  await page.goto('/local/pdf-tools')
  await expect(page.getByRole('heading', { name: 'PDF tools' })).toBeVisible()

  const inputs = await Promise.all([0, 1].map(async (pageIndex) => {
    const document = await PDFDocument.create()
    document.addPage([300 + pageIndex, 400])
    return {
      name: `offline-${pageIndex + 1}.pdf`,
      mimeType: 'application/pdf',
      buffer: Buffer.from(await document.save()),
    }
  }))

  await page.context().setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'PDF tools' })).toBeVisible()
  await page.locator('input[type="file"]').setInputFiles(inputs)
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Merge PDFs' }).click()
  const download = await downloadPromise
  const { readFile } = await import('node:fs/promises')
  const output = await PDFDocument.load(await readFile(await download.path()))

  expect(output.getPageCount()).toBe(2)
  expect(apiRequests).toEqual([])
  expect(failedApiOrFirebaseRequests).toEqual([])
  expect(firebaseConsoleErrors).toEqual([])
})
