import { useState, useEffect } from 'react'
import { onAuthStateChanged } from 'firebase/auth'
import { auth } from './firebase'
import LoginPage from './LoginPage'
import SignUpPage from './SignUpPage'
import ForgotPasswordPage from './ForgotPasswordPage'
import HomePage from './HomePage'

export default function App() {
  const [page, setPage] = useState('home') // home | login | signup | forgot
  const [user, setUser] = useState(null)
  const [authReady, setAuthReady] = useState(false)

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u)
      setAuthReady(true)
    })
    return unsub
  }, [])

  if (!authReady)
    return <main role="status" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>Checking sign-in…</main>

  if (page === 'login')
    return (
      <LoginPage
        onLogin={() => setPage('home')}
        onSignUp={() => setPage('signup')}
        onForgot={() => setPage('forgot')}
      />
    )

  if (page === 'signup')
    return <SignUpPage onBack={() => setPage('login')} onSignUp={() => setPage('home')} />

  if (page === 'forgot')
    return <ForgotPasswordPage onBack={() => setPage('login')} />

  if (!user)
    return (
      <LoginPage
        onLogin={() => setPage('home')}
        onSignUp={() => setPage('signup')}
        onForgot={() => setPage('forgot')}
      />
    )

  return <HomePage user={user} onLoginClick={() => setPage('login')} onLogout={() => setPage('home')} />
}
