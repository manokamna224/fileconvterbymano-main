import { useState } from 'react'
import { createUserWithEmailAndPassword, signInWithPopup } from 'firebase/auth'
import { auth, googleProvider } from '../../lib/firebase'
import { getGoogleSignInErrorMessage } from '../../lib/firebaseAuthErrors'
import './LoginPage.css'

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48">
      <path fill="#FFC107" d="M43.6 20H24v8h11.3C33.6 33.1 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34.1 6.5 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20c11 0 19.7-8 19.7-20 0-1.3-.1-2.7-.1-4z"/>
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.5 15.1 18.9 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34.1 6.5 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-1.9 13.5-5l-6.2-5.2C29.4 35.6 26.8 36 24 36c-5.2 0-9.6-2.9-11.3-7.1l-6.5 5C9.5 39.6 16.2 44 24 44z"/>
      <path fill="#1976D2" d="M43.6 20H24v8h11.3c-.9 2.4-2.5 4.4-4.6 5.8l6.2 5.2C40.8 35.7 44 30.3 44 24c0-1.3-.1-2.7-.4-4z"/>
    </svg>
  )
}

export default function SignUpPage({ onBack, onSignUp }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [errors, setErrors] = useState({})
  const [isLoading, setIsLoading] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [firebaseError, setFirebaseError] = useState('')

  function validate() {
    const errs = {}
    if (!email) errs.email = 'Please enter your email'
    else if (!/^[\w-.]+@([\w-]+\.)+[\w-]{2,4}$/.test(email))
      errs.email = 'Enter a valid email address'
    if (!password) errs.password = 'Please enter a password'
    else if (password.length < 6) errs.password = 'At least 6 characters'
    if (!confirm) errs.confirm = 'Please confirm your password'
    else if (confirm !== password) errs.confirm = 'Passwords do not match'
    return errs
  }

  async function handleSubmit(e) {
    e.preventDefault()
    const errs = validate()
    if (Object.keys(errs).length) return setErrors(errs)
    setErrors({})
    setFirebaseError('')
    setIsLoading(true)
    try {
      await createUserWithEmailAndPassword(auth, email, password)
      onSignUp()
    } catch (err) {
      setFirebaseError(
        err.code === 'auth/email-already-in-use'
          ? 'An account with this email already exists.'
          : 'Something went wrong. Please try again.'
      )
    } finally {
      setIsLoading(false)
    }
  }

  async function handleGoogle() {
    setFirebaseError('')
    setGoogleLoading(true)
    try {
      await signInWithPopup(auth, googleProvider)
      onSignUp()
    } catch (error) {
      setFirebaseError(getGoogleSignInErrorMessage(error))
    } finally {
      setGoogleLoading(false)
    }
  }

  return (
    <div className="page">
      <div className="container">
        <div className="logo">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M7 16V4m0 0L3 8m4-4l4 4M17 8v12m0 0l4-4m-4 4l-4-4" />
          </svg>
        </div>
        <h1 className="title">Create Account</h1>
        <p className="subtitle">Sign up to get started</p>

        <form className="card" onSubmit={handleSubmit} noValidate>
          {firebaseError && <div className="firebase-error">{firebaseError}</div>}

          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" type="email" placeholder="you@example.com"
              value={email} onChange={(e) => setEmail(e.target.value)}
              className={errors.email ? 'input error' : 'input'} />
            {errors.email && <span className="error-msg">{errors.email}</span>}
          </div>

          <div className="field">
            <label htmlFor="password">Password</label>
            <div className="password-wrap">
              <input id="password" type={showPassword ? 'text' : 'password'}
                placeholder="••••••••" value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={errors.password ? 'input error' : 'input'} />
              <button type="button" className="toggle-pw"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}>
                {showPassword ? '🙈' : '👁️'}
              </button>
            </div>
            {errors.password && <span className="error-msg">{errors.password}</span>}
          </div>

          <div className="field">
            <label htmlFor="confirm">Confirm Password</label>
            <input id="confirm" type="password" placeholder="••••••••"
              value={confirm} onChange={(e) => setConfirm(e.target.value)}
              className={errors.confirm ? 'input error' : 'input'} />
            {errors.confirm && <span className="error-msg">{errors.confirm}</span>}
          </div>

          <button type="submit" className="btn-primary" disabled={isLoading}>
            {isLoading ? <span className="spinner" /> : 'Create Account'}
          </button>

          <div className="divider"><span>or</span></div>

          <button type="button" className="btn-google" onClick={handleGoogle} disabled={googleLoading}>
            {googleLoading ? <span className="spinner dark" /> : (
              <><GoogleIcon /> Continue with Google</>
            )}
          </button>
        </form>

        <p className="signup-link">
          Already have an account?{' '}
          <button className="link-btn" onClick={onBack}>Sign In</button>
        </p>
      </div>
    </div>
  )
}
