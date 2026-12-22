import { useState } from 'react'
import { submitAccountForm } from '../../shared/api/api.js'
import Icon from '../../shared/ui/Icon.jsx'
import Logo from '../../shared/ui/Logo.jsx'
import { navigate } from '../../app/navigation.js'
import './SignIn.css'

export default function SignUp() {
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting) return
    const data = Object.fromEntries(new FormData(event.currentTarget))
    if (data.confirmPassword !== undefined && data.confirmPassword !== data.password) {
      setError('Passwords must match.')
      return
    }
    setError('')
    setSubmitting(true)
    try {
      await submitAccountForm('signup', data)
      navigate('/sign-in?registered=1', { replace: true })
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
          <header><h1 id="account-email-title">Create a Foundry account</h1></header>
          <form method="post" onSubmit={handleSubmit}>
            <div className="field"><label htmlFor="name">Name</label><input id="name" name="name" autoComplete="name" minLength={2} maxLength={80} required /></div>
            <div className="field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" maxLength={254} required /></div>
            <div className="field"><label htmlFor="new-password">Password (at least 12 characters)</label><input id="new-password" name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></div>
            <div className="field"><label htmlFor="confirm-password">Confirm password</label><input id="confirm-password" name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></div>
            <button className="btn" type="submit" disabled={submitting}>{submitting ? 'Submitting…' : 'Create account'}</button>
            {error && <p className="form-notice" role="alert">{error}</p>}
          </form>
        </section>
      </div>
    </main>
  )
}
