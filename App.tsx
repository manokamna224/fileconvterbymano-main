import { lazy, Suspense, useEffect, useState } from 'react'
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { onAuthStateChanged, type User } from 'firebase/auth'
import { auth } from './firebase'
import { startApiAvailabilityMonitoring } from './apiAvailability'
import LoginPage from './LoginPage'
import SignUpPage from './SignUpPage'
import ForgotPasswordPage from './ForgotPasswordPage'
import HomePage from './HomePage'
import SeoPages from './SeoPages'

const PdfFormFiller = lazy(() => import('./converters/PdfFormFiller'))
const PdfTools = lazy(() => import('./converters/PdfTools'))
const PdfToImage = lazy(() => import('./converters/PdfToImage'))
const LocalOcrTools = lazy(() => import('./converters/MoreConversions'))

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const location = useLocation()
  const navigate = useNavigate()

  useEffect(() => onAuthStateChanged(auth, (nextUser) => {
    setUser(nextUser)
  }), [])

  useEffect(() => {
    startApiAvailabilityMonitoring()
  }, [])

  return (
    <Routes>
      <Route path="/login" element={<LoginRoute />} />
      <Route path="/signup" element={<SignUpRoute />} />
      <Route path="/forgot-password" element={<ForgotRoute />} />
      <Route path="/about" element={<SeoPages page="about" />} />
      <Route path="/faq" element={<SeoPages page="faq" />} />
      <Route path="/features/:slug" element={<SeoPages page="feature" />} />
      <Route path="/local/pdf-form-filler" element={<Suspense fallback={<main role="status">Loading form filler…</main>}><PdfFormFiller /></Suspense>} />
      <Route path="/local/pdf-tools" element={<Suspense fallback={<main role="status">Loading PDF tools…</main>}><PdfTools localOnly /></Suspense>} />
      <Route path="/local/pdf-to-image" element={<Suspense fallback={<main role="status">Loading PDF to image…</main>}><PdfToImage /></Suspense>} />
      <Route path="/local/ocr" element={<Suspense fallback={<main role="status">Loading local OCR…</main>}><LocalOcrTools localOnly /></Suspense>} />
      <Route path="/" element={<HomePage user={user} onLoginClick={() => navigate('/login', { state: { from: location.pathname } })} onLogout={() => {}} />} />
      <Route path="/tools/:toolId" element={<HomePage user={user} onLoginClick={() => navigate('/login', { state: { from: location.pathname } })} onLogout={() => {}} />} />
      <Route path="*" element={<SeoPages page="not-found" />} />
    </Routes>
  )
}

function LoginRoute() {
  const navigate = useNavigate()
  const location = useLocation()
  const returnTo = location.state?.from
  return (
    <LoginPage
      onLogin={() => navigate(typeof returnTo === 'string' && returnTo.startsWith('/') ? returnTo : '/', { replace: true })}
      onSignUp={() => navigate('/signup')}
      onForgot={() => navigate('/forgot-password')}
    />
  )
}

function SignUpRoute() {
  const navigate = useNavigate()
  return <SignUpPage onBack={() => navigate('/login')} onSignUp={() => navigate('/', { replace: true })} />
}

function ForgotRoute() {
  const navigate = useNavigate()
  return <ForgotPasswordPage onBack={() => navigate('/login')} />
}
