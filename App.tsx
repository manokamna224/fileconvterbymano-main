import { lazy, Suspense, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { onAuthStateChanged, type User } from 'firebase/auth'
import { auth } from './firebase'
import LoginPage from './LoginPage'
import SignUpPage from './SignUpPage'
import ForgotPasswordPage from './ForgotPasswordPage'
import HomePage from './HomePage'
import SeoPages from './SeoPages'

const PdfFormFiller = lazy(() => import('./converters/PdfFormFiller'))
const PdfTools = lazy(() => import('./converters/PdfTools'))

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [authReady, setAuthReady] = useState(false)

  useEffect(() => onAuthStateChanged(auth, (nextUser) => {
    setUser(nextUser)
    setAuthReady(true)
  }), [])

  if (!authReady) {
    return <main role="status" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>Checking sign-in…</main>
  }

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginRoute />} />
      <Route path="/signup" element={user ? <Navigate to="/" replace /> : <SignUpRoute />} />
      <Route path="/forgot-password" element={user ? <Navigate to="/" replace /> : <ForgotRoute />} />
      <Route path="/about" element={<SeoPages page="about" />} />
      <Route path="/faq" element={<SeoPages page="faq" />} />
      <Route path="/features/:slug" element={<SeoPages page="feature" />} />
      <Route path="/local/pdf-form-filler" element={<Suspense fallback={<main role="status">Loading form filler…</main>}><PdfFormFiller /></Suspense>} />
      <Route path="/local/pdf-tools" element={<Suspense fallback={<main role="status">Loading PDF tools…</main>}><PdfTools localOnly /></Suspense>} />
      <Route path="/" element={user ? <HomePage user={user} onLoginClick={() => {}} onLogout={() => {}} /> : <Navigate to="/login" replace />} />
      <Route path="/tools/:toolId" element={user ? <HomePage user={user} onLoginClick={() => {}} onLogout={() => {}} /> : <Navigate to="/login" replace />} />
      <Route path="*" element={<SeoPages page="not-found" />} />
    </Routes>
  )
}

function LoginRoute() {
  const navigate = useNavigate()
  return (
    <LoginPage
      onLogin={() => navigate('/', { replace: true })}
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
