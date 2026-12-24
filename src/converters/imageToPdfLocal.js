const MAX_FILES = 50
const MAX_TOTAL_BYTES = 100 * 1024 * 1024
const MAX_IMAGE_PIXELS = 40_000_000
const PAGE_SIZES = {
  a4: [595.28, 841.89],
  letter: [612, 792],
}

function canvasToPng(canvas, filename) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error(`Could not decode ${filename} into a PDF image.`))
        return
      }
      resolve(blob)
    }, 'image/png')
  })
}

function setCanvasSize(canvas, width, height, filename) {
  if (!width || !height) throw new Error(`Could not decode ${filename}: the image is empty.`)
  if (width * height > MAX_IMAGE_PIXELS) {
    throw new Error(`${filename} exceeds the 40-megapixel image limit.`)
  }
  canvas.width = width
  canvas.height = height
}

async function decodeToPng(file) {
  let canvas = null
  let bitmap = null
  try {
    canvas = document.createElement('canvas')
    const extension = file.name.split('.').pop().toLowerCase()
    if (extension === 'tif' || extension === 'tiff' || file.type === 'image/tiff') {
      const { default: UTIF } = await import('utif')
      const buffer = await file.arrayBuffer()
      const ifds = UTIF.decode(buffer)
      const firstImage = ifds[0]
      if (!firstImage) throw new Error(`Could not decode ${file.name}: no TIFF image was found.`)
      UTIF.decodeImage(buffer, firstImage)
      setCanvasSize(canvas, firstImage.width, firstImage.height, file.name)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('This browser could not create an image canvas.')
      const pixels = UTIF.toRGBA8(firstImage)
      context.putImageData(new ImageData(new Uint8ClampedArray(pixels), canvas.width, canvas.height), 0, 0)
    } else {
      bitmap = await createImageBitmap(file)
      setCanvasSize(canvas, bitmap.width, bitmap.height, file.name)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('This browser could not create an image canvas.')
      context.drawImage(bitmap, 0, 0)
    }
    return await canvasToPng(canvas, file.name)
  } finally {
    bitmap?.close()
    if (canvas) {
      canvas.width = 0
      canvas.height = 0
    }
  }
}

async function embedImage(document, file) {
  const extension = file.name.split('.').pop().toLowerCase()
  const type = file.type.toLowerCase()
  if (type === 'image/jpeg' || type === 'image/jpg' || ['jpg', 'jpeg'].includes(extension)) {
    return document.embedJpg(await file.arrayBuffer())
  }
  if (type === 'image/png' || extension === 'png') {
    return document.embedPng(await file.arrayBuffer())
  }
  return document.embedPng(await decodeToPng(file))
}

export async function convertImagesToPdfLocal(files, pageSize, onProgress = () => {}) {
  if (!files.length) throw new Error('Select at least one image to continue.')
  if (files.length > MAX_FILES) throw new Error(`Select no more than ${MAX_FILES} images at a time.`)
  if (files.reduce((total, file) => total + file.size, 0) > MAX_TOTAL_BYTES) {
    throw new Error('The combined image files exceed the 100 MB browser-processing limit.')
  }

  const { PDFDocument } = await import('pdf-lib')
  const pdf = await PDFDocument.create()
  const fixedPageSize = PAGE_SIZES[pageSize]

  for (const [index, file] of files.entries()) {
    onProgress(`Adding image ${index + 1} of ${files.length}…`)
    if (!file.size) throw new Error(`${file.name} is empty.`)
    let image
    try {
      image = await embedImage(pdf, file)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The image could not be decoded.'
      throw new Error(`${file.name}: ${message}`)
    }
    if (image.width * image.height > MAX_IMAGE_PIXELS) {
      throw new Error(`${file.name} exceeds the 40-megapixel image limit.`)
    }

    const imageWidth = image.width * 0.75
    const imageHeight = image.height * 0.75
    const pageDimensions = fixedPageSize || [imageWidth, imageHeight]
    const scale = Math.min(pageDimensions[0] / imageWidth, pageDimensions[1] / imageHeight, 1)
    const width = imageWidth * scale
    const height = imageHeight * scale
    const page = pdf.addPage(pageDimensions)
    page.drawImage(image, {
      x: (pageDimensions[0] - width) / 2,
      y: (pageDimensions[1] - height) / 2,
      width,
      height,
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
  }

  onProgress('Writing the PDF…')
  return new Blob([await pdf.save()], { type: 'application/pdf' })
}
