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
