import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import HomePage from './pages/HomePage'
import SeoPages from './pages/SeoPages'

const PdfFormFiller = lazy(() => import('./pages/local/PdfFormFiller'))
const PdfTools = lazy(() => import('./pages/local/PdfTools'))
const PdfToImage = lazy(() => import('./pages/local/PdfToImage'))
const LocalOcrTools = lazy(() => import('./pages/local/MoreConversions'))

export default function App() {
  return (
    <Routes>
      <Route path="/about" element={<SeoPages page="about" />} />
      <Route path="/faq" element={<SeoPages page="faq" />} />
      <Route path="/features/:slug" element={<SeoPages page="feature" />} />
      <Route path="/local/pdf-form-filler" element={<Suspense fallback={<main role="status">Loading form filler…</main>}><PdfFormFiller /></Suspense>} />
      <Route path="/local/pdf-tools" element={<Suspense fallback={<main role="status">Loading PDF tools…</main>}><PdfTools /></Suspense>} />
      <Route path="/local/pdf-to-image" element={<Suspense fallback={<main role="status">Loading PDF to image…</main>}><PdfToImage /></Suspense>} />
      <Route path="/local/ocr" element={<Suspense fallback={<main role="status">Loading local OCR…</main>}><LocalOcrTools localOnly /></Suspense>} />
      <Route path="/" element={<HomePage />} />
      <Route path="/tools/:toolId" element={<HomePage />} />
      <Route path="*" element={<SeoPages page="not-found" />} />
    </Routes>
  )
}
