import { useState } from 'react'
import { sendPasswordResetEmail } from 'firebase/auth'
import { auth } from '../../lib/firebase'
import './LoginPage.css'

export default function ForgotPasswordPage({ onBack }) {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [isLoading, setIsLoading] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    if (!email) return setError('Please enter your email')
    setError('')
    setIsLoading(true)
    try {
      await sendPasswordResetEmail(auth, email)
      setSent(true)
    } catch (err) {
      setError(
        err.code === 'auth/user-not-found'
          ? 'No account found with this email.'
          : 'Something went wrong. Please try again.'
      )
    } finally {
      setIsLoading(false)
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
        <h1 className="title">Reset Password</h1>
        <p className="subtitle">We'll send a reset link to your email</p>

        <form className="card" onSubmit={handleSubmit} noValidate>
          {sent ? (
            <p className="cv-success">
              ✅ Reset email sent! Check your inbox.
            </p>
          ) : (
            <>
              {error && <div className="firebase-error">{error}</div>}
              <div className="field">
                <label htmlFor="email">Email</label>
                <input id="email" type="email" placeholder="you@example.com"
                  value={email} onChange={(e) => setEmail(e.target.value)}
                  className={error ? 'input error' : 'input'} />
              </div>
              <button type="submit" className="btn-primary" disabled={isLoading}>
                {isLoading ? <span className="spinner" /> : 'Send Reset Link'}
              </button>
            </>
          )}
        </form>

        <p className="signup-link">
          <button className="link-btn" onClick={onBack}>← Back to Sign In</button>
        </p>
      </div>
    </div>
  )
}
