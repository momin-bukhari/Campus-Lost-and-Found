import { useState } from 'react'
import { submitAccountForm } from '../../shared/api/api.js'
import Icon from '../../shared/ui/Icon.jsx'
import Logo from '../../shared/ui/Logo.jsx'
import { navigate } from '../../app/navigation.js'
import './SignIn.css'

const forms = {
  '/sign-up': { endpoint: 'signup', title: 'Create a Foundry account', button: 'Create account', success: 'Check your inbox for a verification link.' },
  '/verify-email': { endpoint: 'verify', title: 'Verify your email', button: 'Verify email', success: 'Your email is verified. You can now sign in.' },
  '/verify-email/resend': { endpoint: 'resend-verification', title: 'Resend verification email', button: 'Send verification link', success: 'If your account needs verification, you’ll receive a link shortly.' },
  '/forgot-password': { endpoint: 'forgot', title: 'Request a password reset', button: 'Send reset link', success: 'If an account exists for that email, you’ll receive a reset link shortly.' },
  '/reset-password': { endpoint: 'reset', title: 'Reset your password', button: 'Save password', success: 'Your password has changed. Sign in with your new password.' },
}

export default function AccountEmail({ path, hash }) {
  const token = new URLSearchParams(hash.slice(1)).get('token')
  const form = forms[path === '/verify-email' && !token ? '/verify-email/resend' : path]
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(null)
  const signup = form.endpoint === 'signup'
  const reset = form.endpoint === 'reset'
  const needsEmail = signup || form.endpoint === 'resend-verification' || form.endpoint === 'forgot'

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting) return
    const data = Object.fromEntries(new FormData(event.currentTarget))
    if (data.confirmPassword !== undefined && data.confirmPassword !== data.password) {
      setError('Passwords must match.')
      return
    }
    if (reset) delete data.confirmPassword
    if (!needsEmail) data.token = token

    setError('')
    setSubmitting(true)
    try {
      await submitAccountForm(form.endpoint, data)
      setSuccess({ title: form.title, message: form.success })
      if (token) navigate(path, { replace: true })
    } catch (failure) {
      setError(failure.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="auth-page" id="main" tabIndex={-1}>
      <a className="text-link auth-back" href="/sign-in"><Icon name="back" size={17} /> Back to sign in</a>
      <div className="auth-card">
        <aside className="auth-panel" aria-label="Foundry"><Logo /><small>NUST Campus Lost &amp; Found</small></aside>
        <section className="auth-form" aria-labelledby="account-email-title">
          <header><h1 id="account-email-title">{success?.title ?? form.title}</h1></header>
          {success ? (
            <p className="form-notice" role="status">{success.message}</p>
          ) : reset && !token ? (
            <p className="form-notice">Open the link from your inbox or <a href="/forgot-password">request a new link</a>.</p>
          ) : (
            <form method="post" onSubmit={handleSubmit}>
              {signup && <div className="field"><label htmlFor="name">Name</label><input id="name" name="name" autoComplete="name" minLength={2} maxLength={80} required /></div>}
              {needsEmail && <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" maxLength={254} required /></div>}
              {(signup || reset) && (
                <>
                  <div className="field"><label htmlFor="new-password">Password (at least 12 characters)</label><input id="new-password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></div>
                  <div className="field"><label htmlFor="confirm-password">Confirm password</label><input id="confirm-password" name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></div>
                </>
              )}
              <button className="btn" type="submit" disabled={submitting}>{submitting ? 'Submitting…' : form.button}</button>
              {error && <p className="form-notice" role="alert">{error}</p>}
              {reset && error && <a className="text-link" href="/forgot-password">Request a new link</a>}
              {form.endpoint === 'verify' && error && <a className="text-link" href="/verify-email" onClick={() => setError('')}>Resend verification</a>}
            </form>
          )}
        </section>
      </div>
    </main>
  )
}
