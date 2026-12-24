import * as XLSX from 'xlsx'
import JSZip from 'jszip'

const MAX_FILE_BYTES = 100 * 1024 * 1024
const MAX_JSON_BYTES = 20 * 1024 * 1024
const MAX_ROWS = 100_000
const MAX_COLUMNS = 512
const MAX_CELLS = 1_000_000
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

function assertFileSize(file, operation) {
  if (file.size === 0) throw new Error('The input file is empty.')
  if (file.size > MAX_FILE_BYTES) throw new Error('Spreadsheet conversion files are limited to 100 MB.')
  if (operation.startsWith('json-') && file.size > MAX_JSON_BYTES) {
    throw new Error('JSON inputs are limited to 20 MB.')
  }
}

function validateDimensions(rows, counters) {
  if (rows.length > MAX_ROWS) throw new Error(`Spreadsheet conversions are limited to ${MAX_ROWS.toLocaleString()} rows.`)
  let width = 0
  for (const row of rows) {
    if (row.length > MAX_COLUMNS) {
      throw new Error(`Spreadsheet rows cannot exceed ${MAX_COLUMNS} columns.`)
    }
    width = Math.max(width, row.length)
  }
  const cells = rows.length * width
  if (cells > MAX_CELLS || counters.cells + cells > MAX_CELLS) {
    throw new Error(`Spreadsheet conversions are limited to ${MAX_CELLS.toLocaleString()} cells.`)
  }
  if (counters.rows + rows.length > MAX_ROWS) {
    throw new Error(`Spreadsheet conversions are limited to ${MAX_ROWS.toLocaleString()} rows across all sheets.`)
  }
  counters.rows += rows.length
  counters.cells += cells
  return width
}

function readWorksheetRows(worksheet, counters) {
  if (!worksheet['!ref']) return []
  let range
  try {
    range = XLSX.utils.decode_range(worksheet['!ref'])
  } catch {
    throw new Error('The spreadsheet contains an invalid worksheet range.')
  }

  const rowCount = range.e.r - range.s.r + 1
  const columnCount = range.e.c - range.s.c + 1
  if (rowCount > MAX_ROWS || counters.rows + rowCount > MAX_ROWS) {
    throw new Error(`Spreadsheet conversions are limited to ${MAX_ROWS.toLocaleString()} rows across all sheets.`)
  }
  if (columnCount > MAX_COLUMNS) {
    throw new Error(`Spreadsheet rows cannot exceed ${MAX_COLUMNS} columns.`)
  }
  const cells = rowCount * columnCount
  if (cells > MAX_CELLS || counters.cells + cells > MAX_CELLS) {
    throw new Error(`Spreadsheet conversions are limited to ${MAX_CELLS.toLocaleString()} cells.`)
  }

  const rows = XLSX.utils.sheet_to_json(worksheet, {
    header: 1,
    raw: true,
    defval: null,
    blankrows: true,
  })
  counters.rows += rowCount
  counters.cells += cells
  return rows
}

function uniqueHeaders(headerRow) {
  const used = new Set()
  return headerRow.map((value, index) => {
    const base = value === null || value === undefined || String(value).trim() === ''
      ? `column_${index + 1}`
      : String(value).trim()
    let name = base
    let suffix = 2
    while (used.has(name)) {
      name = `${base}_${suffix}`
      suffix += 1
    }
    used.add(name)
    return name
  })
}

function rowsToRecords(rows) {
  if (rows.length === 0) return { columns: [], records: [] }
  const firstRow = rows[0] || []
  if (firstRow.length === 0) {
    throw new Error('The spreadsheet must contain a header row with at least one column.')
  }
  const columns = uniqueHeaders(firstRow)
  const records = rows.slice(1).map((row) => {
    const record = Object.create(null)
    for (let index = 0; index < columns.length; index += 1) {
      record[columns[index]] = jsonValue(row[index])
    }
    return record
  })
  return { columns, records }
}

function jsonValue(value) {
  if (value instanceof Date) return value.toISOString()
  if (value === undefined) return null
  if (value && typeof value === 'object') return JSON.stringify(value)
  return value
}

function excelSerialToJson(serial, numberFormat) {
  const parts = XLSX.SSF.parse_date_code(serial)
  if (!parts) return null
  const pad = (part) => String(part).padStart(2, '0')
  const datePart = `${String(parts.y).padStart(4, '0')}-${pad(parts.m)}-${pad(parts.d)}`
  const hasTime = /(?:h{1,2}|s{1,2}|am\/pm|a\/p|\[h+\])/i.test(numberFormat || '')
    || parts.H !== 0
    || parts.M !== 0
    || parts.S !== 0
    || parts.u !== 0
  if (!hasTime) return datePart
  const milliseconds = Math.round(parts.u * 1000)
  const fraction = milliseconds ? `.${String(milliseconds).padStart(3, '0')}` : ''
  return `${datePart}T${pad(parts.H)}:${pad(parts.M)}:${pad(parts.S)}${fraction}`
}

function cellValueForJson(worksheet, range, rowIndex, columnIndex) {
  const cell = worksheet[XLSX.utils.encode_cell({
    r: range.s.r + rowIndex,
    c: range.s.c + columnIndex,
  })]
  if (!cell || cell.v === undefined || cell.v === null) return null
  if (cell.t === 'd' || cell.v instanceof Date) {
    return cell.v instanceof Date ? cell.v.toISOString().replace(/Z$/, '') : String(cell.v)
  }
  if (cell.t === 'n' && typeof cell.v === 'number') {
    const displayed = cell.w || XLSX.utils.format_cell(cell)
    if (typeof cell.z === 'string' && XLSX.SSF.is_date(cell.z)) {
      return excelSerialToJson(cell.v, cell.z) ?? displayed
    }
    const hasLeadingZeroFormat = typeof cell.z === 'string' && /^0+$/.test(cell.z)
    if (hasLeadingZeroFormat || (Number.isInteger(cell.v) && !Number.isSafeInteger(cell.v))) return displayed
  }
  return jsonValue(cell.v)
}

function worksheetToRecords(worksheet, counters) {
  if (!worksheet['!ref']) return { columns: [], records: [] }
  const range = XLSX.utils.decode_range(worksheet['!ref'])
  const rows = readWorksheetRows(worksheet, counters)
  if (rows.length === 0) return { columns: [], records: [] }
  const columns = uniqueHeaders(rows[0] || [])
  const records = rows.slice(1).map((row, rowIndex) => {
    const record = Object.create(null)
    for (let columnIndex = 0; columnIndex < columns.length; columnIndex += 1) {
      record[columns[columnIndex]] = cellValueForJson(worksheet, range, rowIndex + 1, columnIndex)
    }
    return record
  })
  return { columns, records }
}

function stringifyOrderedRecord(record, columns) {
  const entries = columns.map((column) => (
    `${JSON.stringify(column)}:${JSON.stringify(record[column] === undefined ? null : record[column])}`
  ))
  return `{${entries.join(',')}}`
}

function stringifyRecords(records, columns) {
  return `[\n${records.map((record) => `  ${stringifyOrderedRecord(record, columns)}`).join(',\n')}\n]`
}

function stringifySheetMap(sheets) {
  const entries = sheets.map(({ name, records, columns }) => (
    `  ${JSON.stringify(name)}: ${stringifyRecords(records, columns).replace(/\n/g, '\n  ')}`
  ))
  return `{\n${entries.join(',\n')}\n}\n`
}

function normalizeForSheet(value) {
  if (value === null || value === undefined) return null
  if (typeof value === 'object') return JSON.stringify(value)
  return value
}

function validateJsonRecords(records, counters, sheetName) {
  if (!Array.isArray(records) || !records.every((record) => (
    record !== null && typeof record === 'object' && !Array.isArray(record)
  ))) {
    throw new Error(`Sheet "${sheetName}" must contain an array of objects.`)
  }
  if (records.length > MAX_ROWS) {
    throw new Error(`Spreadsheet conversions are limited to ${MAX_ROWS.toLocaleString()} rows.`)
  }
  const columns = []
  const seen = new Set()
  for (const record of records) {
    for (const key of Object.keys(record)) {
      if (!seen.has(key)) {
        columns.push(key)
        seen.add(key)
      }
    }
  }
  if (columns.length > MAX_COLUMNS) {
    throw new Error(`Spreadsheet rows cannot exceed ${MAX_COLUMNS} columns.`)
  }
  const outputRows = records.length === 0 || columns.length === 0 ? 0 : records.length + 1
  const cells = outputRows * columns.length
  if (cells > MAX_CELLS || counters.cells + cells > MAX_CELLS) {
    throw new Error(`Spreadsheet conversions are limited to ${MAX_CELLS.toLocaleString()} cells.`)
  }
  if (counters.rows + outputRows > MAX_ROWS) {
    throw new Error(`Spreadsheet conversions are limited to ${MAX_ROWS.toLocaleString()} rows across all sheets.`)
  }
  counters.rows += outputRows
  counters.cells += cells
  return { name: sheetName, records, columns }
}

function parseJsonText(bytes) {
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error('The JSON file must be valid UTF-8 text.')
  }
  text = text.replace(/^\uFEFF/, '')
  if (!text.trim()) throw new Error('The JSON file is empty.')
  try {
    return JSON.parse(text)
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    const position = message.match(/position\s+(\d+)/i)
    const token = message.match(/Unexpected token ['"](.+?)['"]/i)
    const offset = position
      ? Number(position[1])
      : token
        ? Math.max(0, text.lastIndexOf(token[1]))
        : text.length
    const beforeError = text.slice(0, offset)
    const line = beforeError.split('\n').length
    const column = offset - beforeError.lastIndexOf('\n')
    throw new Error(`Invalid JSON at line ${line}, column ${column}.`)
  }
}

function parseJsonSheets(value) {
  const counters = { rows: 0, cells: 0 }
  if (Array.isArray(value)) {
    return [validateJsonRecords(value, counters, 'Data')]
  }
  if (!value || typeof value !== 'object') {
    throw new Error('JSON must contain an array of objects or an object mapping sheet names to arrays of objects.')
  }
  const entries = Object.entries(value)
  if (entries.length === 0) {
    throw new Error('The JSON sheet map is empty. Provide at least one named sheet.')
  }
  const seenNames = new Set()
  return entries.map(([name, records]) => {
    if (seenNames.has(name.toLowerCase())) {
      throw new Error(`Sheet names must be unique regardless of capitalization: "${name}".`)
    }
    seenNames.add(name.toLowerCase())
    return validateJsonRecords(records, counters, name)
  })
}

function validateSheetName(name) {
  if (!name || name.length > 31 || /[\\/?*:[\]]/.test(name) || name.startsWith("'") || name.endsWith("'")) {
    throw new Error(`"${name}" is not a valid Excel sheet name. Names must be 1–31 characters and cannot contain : \\ / ? * [ ].`)
  }
}

function safeCsvValue(value) {
  if (typeof value !== 'string') return value
  const candidate = value.replace(/^[ \t\r\n]+/, '')
  const number = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(candidate)
  if (/^[=+\-@]/.test(candidate) && !number) return `'${value}`
  return value
}

function csvTextFromRows(rows, includeBom) {
  const worksheet = XLSX.utils.aoa_to_sheet(rows.map((row) => row.map(safeCsvValue)))
  const text = XLSX.utils.sheet_to_csv(worksheet, { FS: ',', RS: '\r\n' })
  return `${includeBom ? '\uFEFF' : ''}${text}`
}

function sheetCsvRows(worksheet, counters) {
  return readWorksheetRows(worksheet, counters)
}

function safeZipEntryName(name, used) {
  const base = name.replace(/[<>:"/\\|?*]+/g, '_').replace(/[. ]+$/, '') || 'Sheet'
  let candidate = base
  let suffix = 2
  while (used.has(candidate.toLowerCase())) {
    candidate = `${base}_${suffix}`
    suffix += 1
  }
  used.add(candidate.toLowerCase())
  return `${candidate}.csv`
}

async function zipCsvSheets(sheets, includeBom) {
  const zip = new JSZip()
  const usedNames = new Set()
  for (const { name, rows } of sheets) {
    zip.file(safeZipEntryName(name, usedNames), csvTextFromRows(rows, includeBom))
  }
  return zip.generateAsync({ type: 'blob', compression: 'STORE' })
}

async function parseXlsx(bytes) {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error('The .xlsx file is not a valid OOXML ZIP archive (missing PK signature).')
  }
  let archive
  try {
    archive = await JSZip.loadAsync(bytes)
  } catch {
    throw new Error('The .xlsx file is not a valid OOXML ZIP archive.')
  }
  if (
    !archive.file('[Content_Types].xml')
    || !archive.file('xl/workbook.xml')
    || !Object.keys(archive.files).some((path) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(path))
  ) {
    throw new Error('The .xlsx ZIP is missing required workbook or worksheet contents.')
  }
  let workbook
  try {
    workbook = XLSX.read(bytes, {
      type: 'array',
      raw: true,
      cellNF: true,
      cellText: true,
      cellFormula: false,
    })
  } catch {
    throw new Error('The Excel workbook is corrupt or could not be read.')
  }
  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error('The Excel workbook does not contain any worksheets.')
  }
  return workbook
}

function parseCsv(bytes) {
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Error('CSV files must be valid UTF-8 text.')
  }
  text = text.replace(/^\uFEFF/, '')
  if (!text.trim()) throw new Error('The CSV file is empty.')
  let workbook
  try {
    workbook = XLSX.read(text, {
      type: 'string',
      raw: true,
      codepage: 65001,
      cellFormula: false,
    })
  } catch {
    throw new Error('The CSV file could not be parsed. Check its quoting and UTF-8 encoding.')
  }
  const worksheet = workbook.Sheets[workbook.SheetNames[0]]
  if (!worksheet || !worksheet['!ref']) throw new Error('The CSV file does not contain any rows.')
  return worksheet
}

function createWorkbook(sheets) {
  const workbook = XLSX.utils.book_new()
  for (const { name, records, columns } of sheets) {
    validateSheetName(name)
    const rows = columns.length === 0
      ? []
      : [columns, ...records.map((record) => columns.map((column) => normalizeForSheet(record[column])))]
    const worksheet = XLSX.utils.aoa_to_sheet(rows)
    XLSX.utils.book_append_sheet(workbook, worksheet, name)
  }
  return workbook
}

function csvRowsToJson(rows, counters) {
  if (rows.length === 0) throw new Error('The CSV file must contain a header row.')
  validateDimensions(rows, counters)
  return rowsToRecords(rows)
}

async function convert(file, operation, includeCsvBom) {
  assertFileSize(file, operation)
  const bytes = new Uint8Array(await file.arrayBuffer())

  if (operation === 'csv-to-xlsx') {
    const worksheet = parseCsv(bytes)
    const rows = readWorksheetRows(worksheet, { rows: 0, cells: 0 })
    validateDimensions(rows, { rows: 0, cells: 0 })
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Data')
    const data = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
    return { blob: new Blob([data], { type: XLSX_MIME }), extension: 'xlsx' }
  }

  if (operation === 'csv-to-json') {
    const worksheet = parseCsv(bytes)
    const rows = readWorksheetRows(worksheet, { rows: 0, cells: 0 })
    const result = csvRowsToJson(rows, { rows: 0, cells: 0 })
    return {
      blob: new Blob([stringifyRecords(result.records, result.columns)], { type: 'application/json;charset=utf-8' }),
      extension: 'json',
    }
  }

  if (operation === 'json-to-xlsx' || operation === 'json-to-csv') {
    const sheets = parseJsonSheets(parseJsonText(bytes))
    if (operation === 'json-to-xlsx') {
      const workbook = createWorkbook(sheets)
      const data = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
      return { blob: new Blob([data], { type: XLSX_MIME }), extension: 'xlsx' }
    }
    if (sheets.length === 1) {
      const { columns, records } = sheets[0]
      const rows = columns.length > 0
        ? [columns, ...records.map((record) => columns.map((column) => normalizeForSheet(record[column])))]
        : []
      return {
        blob: new Blob([csvTextFromRows(rows, includeCsvBom)], { type: 'text/csv;charset=utf-8' }),
        extension: 'csv',
      }
    }
    const csvSheets = sheets.map(({ name, columns, records }) => ({
      name,
      rows: columns.length > 0
        ? [columns, ...records.map((record) => columns.map((column) => normalizeForSheet(record[column])))]
        : [],
    }))
    return { blob: await zipCsvSheets(csvSheets, includeCsvBom), extension: 'zip' }
  }

  if (operation === 'xlsx-to-json' || operation === 'xlsx-to-csv') {
    const workbook = await parseXlsx(bytes)
    const counters = { rows: 0, cells: 0 }
    if (operation === 'xlsx-to-json') {
      const sheets = workbook.SheetNames.map((name) => {
        const result = worksheetToRecords(workbook.Sheets[name], counters)
        return { name, ...result }
      })
      return {
        blob: new Blob([stringifySheetMap(sheets)], { type: 'application/json;charset=utf-8' }),
        extension: 'json',
      }
    }

    const sheets = workbook.SheetNames.map((name) => ({
      name,
      rows: sheetCsvRows(workbook.Sheets[name], counters),
    }))
    if (sheets.length === 1) {
      return {
        blob: new Blob([csvTextFromRows(sheets[0].rows, includeCsvBom)], { type: 'text/csv;charset=utf-8' }),
        extension: 'csv',
      }
    }
    return { blob: await zipCsvSheets(sheets, includeCsvBom), extension: 'zip' }
  }

  throw new Error('Unsupported local spreadsheet conversion.')
}

self.addEventListener('message', async (event) => {
  const { file, operation, includeCsvBom = true } = event.data
  try {
    const result = await convert(file, operation, includeCsvBom)
    self.postMessage({ type: 'success', ...result })
  } catch (error) {
    console.error('[converter:spreadsheet]', error)
    self.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : 'Local spreadsheet conversion failed.',
    })
  }
})
