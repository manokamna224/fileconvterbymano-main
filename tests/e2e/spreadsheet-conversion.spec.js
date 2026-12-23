import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import JSZip from 'jszip'
import * as XLSX from 'xlsx'
import { expect, test } from '@playwright/test'

test.setTimeout(120_000)
test.describe.configure({ mode: 'serial' })

let workerUrl

test.beforeEach(async ({ page }) => {
  const assets = await readdir(join(process.cwd(), 'dist', 'assets'))
  const workerAsset = assets.find((name) => name.startsWith('spreadsheet.worker') && name.endsWith('.js'))
  expect(workerAsset, 'bundled spreadsheet worker asset').toBeTruthy()
  await page.goto('/local/pdf-to-image')
  workerUrl = await page.evaluate((path) => new URL(path, location.origin).href, `/assets/${workerAsset}`)
})

async function convertInWorker(page, {
  operation,
  name,
  content = '',
  size,
  includeBom = true,
}) {
  const base64 = Buffer.isBuffer(content) ? content.toString('base64') : undefined
  const textContent = base64 ? '' : content
  return page.evaluate(async ({ workerUrl, operation, name, content, base64, size, includeBom }) => {
    const fileContent = base64
      ? Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
      : content
    let fileParts = [fileContent]
    if (size !== undefined) {
      const chunk = new Blob([new Uint8Array(1024 * 1024)])
      fileParts = Array(Math.floor(size / chunk.size)).fill(chunk)
      const remainder = size % chunk.size
      if (remainder) fileParts.push(new Uint8Array(remainder))
    }
    const worker = new Worker(workerUrl, { type: 'module' })
    try {
      const result = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Worker timed out')), 90_000)
        worker.onmessage = async ({ data }) => {
          clearTimeout(timer)
          if (data.type === 'error') {
            resolve({ error: data.message })
            return
          }
          const output = new Uint8Array(await data.blob.arrayBuffer())
          let binary = ''
          for (let offset = 0; offset < output.length; offset += 0x8000) {
            binary += String.fromCharCode(...output.subarray(offset, offset + 0x8000))
          }
          resolve({ extension: data.extension, mime: data.blob.type, base64: btoa(binary) })
        }
        worker.onerror = (error) => {
          clearTimeout(timer)
          reject(new Error(error.message || 'Worker failed'))
        }
        worker.postMessage({
          file: new File(fileParts, name),
          operation,
          includeCsvBom: includeBom,
        })
      })
      return result
    } finally {
      worker.terminate()
    }
  }, { workerUrl, operation, name, content: textContent, base64, size, includeBom })
}

function outputBuffer(result) {
  expect(result.error).toBeUndefined()
  return Buffer.from(result.base64, 'base64')
}

test('parses quoted CSV, preserves Hindi, embedded newlines, and leading-zero IDs', async ({ page }) => {
  const csv = 'id,name,note\r\n000012345678901234,नाम,"first line,\nsecond ""quoted"" line"\r\n'
  const jsonResult = await convertInWorker(page, {
    operation: 'csv-to-json',
    name: 'quoted.csv',
    content: csv,
  })
  expect(jsonResult.error).toBeUndefined()
  const records = JSON.parse(outputBuffer(jsonResult).toString('utf8'))
  expect(records).toEqual([{
    id: '000012345678901234',
    name: 'नाम',
    note: 'first line,\nsecond "quoted" line',
  }])

  const xlsxResult = await convertInWorker(page, {
    operation: 'csv-to-xlsx',
    name: 'quoted.csv',
    content: csv,
  })
  const workbook = XLSX.read(outputBuffer(xlsxResult), { type: 'buffer', raw: true })
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]]
  expect(firstSheet.A2).toMatchObject({ t: 's', v: '000012345678901234' })
  expect(firstSheet.B2.v).toBe('नाम')
  expect(firstSheet.C2.v).toContain('\n')
})

test('round-trips multi-sheet XLSX with names, order, typed values, and CSV ZIP entries', async ({ page }) => {
  const workbook = XLSX.utils.book_new()
  const north = XLSX.utils.aoa_to_sheet([
    ['ID', 'Count', 'Enabled', 'Date', 'Formatted ID'],
    ['000123', 42, true, 45325, 42],
  ])
  north.D2.z = 'yyyy-mm-dd'
  north.E2.z = '000000'
  XLSX.utils.book_append_sheet(workbook, north, 'North')
  const south = XLSX.utils.aoa_to_sheet([
    ['City', 'Code'],
    ['चेन्नई', '0007'],
  ])
  XLSX.utils.book_append_sheet(workbook, south, 'दक्षिण')
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([]), 'Empty')
  const bytes = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })
  const jsonResult = await convertInWorker(page, {
    operation: 'xlsx-to-json',
    name: 'regions.xlsx',
    content: bytes,
  })
  const jsonText = outputBuffer(jsonResult).toString('utf8')
  const sheets = JSON.parse(jsonText)
  expect(Object.keys(sheets)).toEqual(['North', 'दक्षिण', 'Empty'])
  expect(sheets.Empty).toEqual([])
  expect(Object.keys(sheets.North[0])).toEqual(['ID', 'Count', 'Enabled', 'Date', 'Formatted ID'])
  expect(sheets.North[0]).toMatchObject({
    ID: '000123',
    Count: 42,
    Enabled: true,
    Date: '2024-02-03',
    'Formatted ID': '000042',
  })
  expect(sheets['दक्षिण'][0]).toEqual({ City: 'चेन्नई', Code: '0007' })

  const csvResult = await convertInWorker(page, {
    operation: 'xlsx-to-csv',
    name: 'regions.xlsx',
    content: bytes,
  })
  expect(csvResult.extension).toBe('zip')
  const zip = await JSZip.loadAsync(outputBuffer(csvResult))
  expect(Object.keys(zip.files).sort()).toEqual(['North.csv', 'दक्षिण.csv', 'Empty.csv'].sort())
  expect(await zip.file('North.csv').async('text')).toContain('000123')
  expect(await zip.file('दक्षिण.csv').async('text')).toContain('चेन्नई')
})

test('supports sheet-map JSON input and UTF-8 BOM CSV output', async ({ page }) => {
  const content = JSON.stringify({
    West: [{ city: 'दिल्ली', id: '001' }],
    East: [{ id: '002', city: 'मुंबई' }],
  })
  const xlsxResult = await convertInWorker(page, {
    operation: 'json-to-xlsx',
    name: 'regions.json',
    content,
  })
  const workbook = XLSX.read(outputBuffer(xlsxResult), { type: 'buffer' })
  expect(workbook.SheetNames).toEqual(['West', 'East'])
  expect(workbook.Sheets.West.A2.v).toBe('दिल्ली')

  const csvResult = await convertInWorker(page, {
    operation: 'json-to-csv',
    name: 'regions.json',
    content,
  })
  expect(csvResult.extension).toBe('zip')
  const zip = await JSZip.loadAsync(outputBuffer(csvResult))
  const westCsv = await zip.file('West.csv').async('uint8array')
  expect(Array.from(westCsv.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf])
  expect(await zip.file('West.csv').async('text')).toContain('दिल्ली')

  const noBom = await convertInWorker(page, {
    operation: 'json-to-csv',
    name: 'records.json',
    content: '[{"city":"दिल्ली","id":"001"}]',
    includeBom: false,
  })
  expect(Array.from(outputBuffer(noBom).subarray(0, 3))).not.toEqual([0xef, 0xbb, 0xbf])
})

test('reports invalid, empty, and structurally unsupported JSON with useful details', async ({ page }) => {
  const invalid = await convertInWorker(page, {
    operation: 'json-to-csv',
    name: 'bad.json',
    content: '{\n  "broken":\n}',
  })
  expect(invalid.error).toMatch(/Invalid JSON at line \d+, column \d+/)

  const empty = await convertInWorker(page, {
    operation: 'json-to-csv',
    name: 'empty.json',
    content: '',
  })
  expect(empty.error).toContain('input file is empty')

  const emptyCsv = await convertInWorker(page, {
    operation: 'csv-to-json',
    name: 'empty.csv',
    content: '',
  })
  expect(emptyCsv.error).toContain('input file is empty')

  const unsupported = await convertInWorker(page, {
    operation: 'json-to-xlsx',
    name: 'structure.json',
    content: '{"value": 1}',
  })
  expect(unsupported.error).toContain('array of objects')

  const tooLarge = await convertInWorker(page, {
    operation: 'json-to-csv',
    name: 'large.json',
    size: 20 * 1024 * 1024 + 1,
  })
  expect(tooLarge.error).toContain('JSON inputs are limited to 20 MB')

  const overJobLimit = await convertInWorker(page, {
    operation: 'csv-to-xlsx',
    name: 'over-limit.csv',
    size: 100 * 1024 * 1024 + 1,
  })
  expect(overJobLimit.error).toContain('limited to 100 MB')
})

test('rejects fake XLSX files and enforces row, column, and cell caps', async ({ page }) => {
  const fakeXlsx = await convertInWorker(page, {
    operation: 'xlsx-to-json',
    name: 'renamed.xlsx',
    content: 'this is a CSV file, not an OOXML archive',
  })
  expect(fakeXlsx.error).toContain('missing PK signature')

  const fakeArchive = new JSZip()
  fakeArchive.file('notes.txt', 'not an OOXML workbook')
  const nonWorkbookZip = await fakeArchive.generateAsync({ type: 'nodebuffer' })
  const missingWorkbook = await convertInWorker(page, {
    operation: 'xlsx-to-json',
    name: 'not-a-workbook.xlsx',
    content: nonWorkbookZip,
  })
  expect(missingWorkbook.error).toContain('missing required workbook or worksheet contents')

  const tooManyRows = await convertInWorker(page, {
    operation: 'csv-to-xlsx',
    name: 'rows.csv',
    content: `id\n${'x\n'.repeat(100_000)}`,
  })
  expect(tooManyRows.error).toContain('100,000 rows')

  const tooManyColumns = await convertInWorker(page, {
    operation: 'csv-to-xlsx',
    name: 'columns.csv',
    content: `${Array(513).fill('x').join(',')}\n`,
  })
  expect(tooManyColumns.error).toContain('512 columns')

  const wideRows = Array(1_957).fill(Array(511).fill('x').join(',')).join('\n')
  const tooManyCells = await convertInWorker(page, {
    operation: 'csv-to-xlsx',
    name: 'cells.csv',
    content: wideRows,
  })
  expect(tooManyCells.error).toContain('1,000,000 cells')
})

test('converts with the bundled worker offline after its assets are cached', async ({ page, context }) => {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
  const online = await convertInWorker(page, {
    operation: 'csv-to-json',
    name: 'online.csv',
    content: 'key,value\n1,online',
  })
  expect(online.error).toBeUndefined()

  await context.setOffline(true)
  try {
    const offline = await convertInWorker(page, {
      operation: 'csv-to-json',
      name: 'offline.csv',
      content: 'key,value\n2,offline',
    })
    expect(offline.error).toBeUndefined()
    expect(JSON.parse(outputBuffer(offline).toString('utf8'))).toEqual([{ key: '2', value: 'offline' }])
  } finally {
    await context.setOffline(false)
  }
})
