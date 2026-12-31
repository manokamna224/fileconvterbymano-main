import { expect, test } from '@playwright/test'
import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, WidthType } from 'docx'
import { PDFDocument } from 'pdf-lib'

test('public feature pages expose searchable metadata and local-tool navigation', async ({ page }) => {
  await page.goto('/features/pdf-tools')

  await expect(page).toHaveTitle(/PDF tools/i)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/PDF tools/i)
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /PDF/i)
  await expect(page.getByRole('link', { name: 'Open local PDF tools' })).toHaveAttribute('href', '/local/pdf-tools')
})

test('the app and local PDF tools are available without a sign-in gate', async ({ page }) => {
  const consoleErrors = []
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /Convert & Edit/ })).toBeVisible()
  await expect(page.locator('.hp-tools-grid').getByRole('button', { name: /PDF Tools/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /PDF Editor/ })).toHaveCount(0)
  await expect(page.locator('.hp-tools-grid').getByRole('button', { name: /PowerPoint → PDF/ })).toHaveCount(0)
  await expect(page.locator('.hp-tools-grid').getByRole('button', { name: /PDF → DOCX/ })).toHaveCount(0)
  await expect(page.locator('.hp-tools-grid').getByRole('button', { name: /DOCX → Image/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /unavailable without server/i })).toHaveCount(0)

  await page.goto('/tools/pdf-tools')
  await expect(page.getByRole('heading', { name: 'PDF tools' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: 'Merge PDFs' })).toBeVisible()
  expect(consoleErrors).toEqual([])
})

test('DOCX to PDF validates OOXML, renders locally, and exports PDF or print output', async ({ page }) => {
  const errors = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  const document = new Document({
    sections: [{
      children: [
        new Paragraph({ text: 'Local DOCX heading', heading: HeadingLevel.HEADING_1 }),
        new Paragraph({ text: 'A rendered bullet item', bullet: { level: 0 } }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [new TableRow({
            children: [
              new TableCell({ children: [new Paragraph('First table cell')] }),
              new TableCell({ children: [new Paragraph('Second table cell')] }),
            ],
          })],
        }),
      ],
    }],
  })
  const input = Buffer.from(await Packer.toBuffer(document))
  await page.goto('/tools/docx-to-pdf')
  await page.locator('#docx-to-pdf-file').setInputFiles({
    name: 'styled-document.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: input,
  })

  const preview = page.locator('.docx-preview-wrapper > section.docx-preview')
  await expect(preview).toBeVisible()
  await expect(preview.getByText('Local DOCX heading')).toBeVisible()
  await expect(preview.getByText('A rendered bullet item')).toBeVisible()
  await expect(preview.getByText('First table cell')).toBeVisible()
  const pageStyle = await preview.evaluate((element) => ({
    background: getComputedStyle(element).backgroundColor,
    minHeight: getComputedStyle(element).minHeight,
    color: getComputedStyle(element).color,
    height: getComputedStyle(element).height,
  }))
  expect(pageStyle.background).toBe('rgb(255, 255, 255)')
  expect(pageStyle.color).toBe('rgb(17, 24, 39)')
  expect(Number.parseFloat(pageStyle.minHeight)).toBeGreaterThan(1120)
  expect(pageStyle.height).not.toBe('0px')

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '⬇ Download PDF' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('styled-document.pdf')
  const { readFile } = await import('node:fs/promises')
  const output = await PDFDocument.load(await readFile(await download.path()))
  expect(output.getPageCount()).toBeGreaterThan(0)

  await page.evaluate(() => { window.print = () => { window.__printCalled = true } })
  await page.getByRole('button', { name: 'Print to PDF' }).click()
  expect(await page.evaluate(() => window.__printCalled)).toBeTruthy()
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.hp-nav')).toBeHidden()
  await expect(page.locator('.docx-preview-wrapper')).toBeVisible()
  expect(errors).toEqual([])
})

test('DOCX to PDF reports invalid and password-protected inputs clearly', async ({ page }) => {
  await page.goto('/tools/docx-to-pdf')
  await page.locator('#docx-to-pdf-file').setInputFiles({
    name: 'corrupt.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from('not a docx'),
  })
  await expect(page.getByRole('alert')).toContainText('not a valid DOCX')

  await page.locator('#docx-to-pdf-file').setInputFiles({
    name: 'encrypted.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  })
  await expect(page.getByRole('alert')).toContainText('password-protected or encrypted')
})

test('DOCX editor keeps long content on a white page and exports through browser print', async ({ page }) => {
  await page.goto('/tools/docx-editor')
  await page.getByRole('button', { name: /Create New Document/ }).click()
  const editor = page.locator('.dxe-editor')
  await editor.evaluate((element) => {
    element.innerHTML = '<h1>Document heading</h1><ul>'
      + Array.from({ length: 80 }, (_, index) => `<li>Bullet item ${index + 1}</li>`).join('')
      + '</ul>'
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })

  const pageDimensions = await page.evaluate(() => {
    const canvas = document.querySelector('.dxe-page-shadow')
    const editorElement = document.querySelector('.dxe-editor')
    return {
      pageHeight: canvas.getBoundingClientRect().height,
      editorHeight: editorElement.getBoundingClientRect().height,
      pageBackground: getComputedStyle(canvas).backgroundColor,
      textColor: getComputedStyle(editorElement).color,
    }
  })
  expect(pageDimensions.pageHeight).toBeGreaterThan(1123)
  expect(pageDimensions.pageHeight).toBeGreaterThanOrEqual(pageDimensions.editorHeight)
  expect(pageDimensions.pageBackground).toBe('rgb(255, 255, 255)')
  expect(pageDimensions.textColor).toBe('rgb(17, 24, 39)')

  await page.evaluate(() => {
    window.print = () => { window.__printCalled = true }
  })
  await page.locator('.dxe-export-btn.secondary').click()
  expect(await page.evaluate(() => window.__printCalled)).toBeTruthy()
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('.dxe-toolbar')).toBeHidden()
  await expect(page.locator('.dxe-topbar')).toBeHidden()
  expect(await page.locator('.dxe-page-shadow').evaluate((element) => getComputedStyle(element).boxShadow)).toBe('none')
})

test('DOCX-to-PDF remains available locally with no backend configured', async ({ page }) => {
  await page.goto('/tools/docx-to-pdf')
  await expect(page.getByText('📝 DOCX → PDF')).toBeVisible()
  await expect(page.getByRole('button', { name: '⬇ Download PDF' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Print to PDF' })).toBeDisabled()
  await expect(page.locator('.api-availability-notice')).toHaveCount(0)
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

test('sitemap, robots.txt, and PWA manifest are served with absolute canonical URLs', async ({ request }) => {
  const [sitemap, robots, manifest] = await Promise.all([
    request.get('/sitemap.xml'),
    request.get('/robots.txt'),
    request.get('/manifest.webmanifest'),
  ])
  expect(sitemap.ok()).toBeTruthy()
  expect(await sitemap.text()).toContain('https://cloudfileconverterpro.com/features/pdf-tools')
  expect(robots.ok()).toBeTruthy()
  expect(await robots.text()).toContain('Sitemap: https://cloudfileconverterpro.com/sitemap.xml')
  expect(manifest.ok()).toBeTruthy()
  expect((await manifest.json()).display).toBe('standalone')
})

test('pages expose canonical, Open Graph, and route-specific SEO metadata', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://cloudfileconverterpro.com/')
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://cloudfileconverterpro.com/og-image.png')
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image')

  await page.goto('/tools/docx-to-pdf')
  await expect(page).toHaveTitle(/DOCX to PDF Converter/i)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://cloudfileconverterpro.com/tools/docx-to-pdf')

  await page.goto('/does-not-exist')
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex,follow')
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
  test.setTimeout(60_000)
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
  await expect(page.locator('.hp-tools-grid').getByRole('button', { name: /PDF Tools/ })).toBeVisible()
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
  await page.reload()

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

  await page.locator('input[type="file"]').setInputFiles(inputs)
  const onlineDownloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Merge PDFs' }).click()
  const onlineDownload = await onlineDownloadPromise
  const { readFile } = await import('node:fs/promises')
  const onlineOutput = await PDFDocument.load(await readFile(await onlineDownload.path()))
  expect(onlineOutput.getPageCount()).toBe(2)

  await page.context().setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'PDF tools' })).toBeVisible()
  await page.locator('input[type="file"]').setInputFiles(inputs)
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Merge PDFs' }).click()
  const download = await downloadPromise
  const output = await PDFDocument.load(await readFile(await download.path()))

  expect(output.getPageCount()).toBe(2)
  expect(apiRequests).toEqual([])
  expect(failedApiOrFirebaseRequests).toEqual([])
  expect(firebaseConsoleErrors).toEqual([])
})
