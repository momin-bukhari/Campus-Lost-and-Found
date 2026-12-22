import { useState } from 'react'
import Icon from '../../shared/ui/Icon.jsx'
import Logo from '../../shared/ui/Logo.jsx'
import { useSession } from '../../shared/session/session.js'
import { navigate } from '../../app/navigation.js'
import { browseHref, catalogueQuery } from '../catalogue/catalogueQuery.js'
import { itemSignInReturn } from '../catalogue/itemRoutes.js'
import { activitySignInReturn } from '../activity/activityRoutes.js'
import './SignIn.css'

export default function SignIn({ search }) {
  const { user, restoring, signIn } = useSession()
  const next = new URLSearchParams(search).get('next')
  let destination = ['/activity', '/notifications', '/report?type=lost', '/report?type=found'].includes(next) ? next : '/home'
  if (next === '/browse' || next?.startsWith('/browse?')) {
    const filters = catalogueQuery(next.slice('/browse'.length))
    destination = browseHref(filters, filters.get('cursor'))
  } else {
    destination = itemSignInReturn(next) ?? activitySignInReturn(next) ?? destination
  }
  const [submitting, setSubmitting] = useState(false)
  const [role, setRole] = useState('student')
  const [feedback, setFeedback] = useState('')

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting || restoring) return

    const { email, password, rememberMe } = event.currentTarget.elements
    setSubmitting(true)
    setFeedback('')
    try {
      const account = await signIn({
        email: email.value.trim(),
        password: password.value,
        rememberMe: rememberMe.checked,
      })
      password.value = ''
      navigate(account.role === 'REPORTER' ? destination : account.role === 'SUPER_ADMIN' ? '/setup' : '/desk', { replace: true })
    } catch (error) {
      password.value = ''
      setFeedback(error.message)
      setSubmitting(false)
    }
  }

  return (
    <main className="auth-page" id="main" tabIndex={-1}>
      <a className="text-link auth-back" href="/home"><Icon name="back" size={17} /> Back to Foundry</a>
      <div className="auth-card">
        <aside className="auth-panel" aria-label="About Foundry">
          <Logo />
          <p>Find what you’ve lost.<br />Help it get back home.</p>
          <small>NUST Campus Lost &amp; Found</small>
        </aside>
        <section className="auth-form" aria-labelledby="sign-in-title">
          <header>
            <span className="eyebrow">Welcome back</span>
            <h1 id="sign-in-title">Sign in to Foundry</h1>
            <p>{role === 'student'
              ? 'Use the email registered to your Foundry account.'
              : 'Use the email registered to your desk administrator account.'}</p>
          </header>
          {user ? (
            <p className="form-notice"><a href={destination}>Continue as {user.name}</a></p>
          ) : (
            <form method="post" onSubmit={handleSubmit} onInput={() => setFeedback('')}>
              <fieldset className="role-switch">
                <legend>Account type</legend>
                <label>
                  <input
                    type="radio"
                    name="account-type"
                    value="student"
                    checked={role === 'student'}
                    onChange={(event) => setRole(event.target.value)}
                  />
                  <span>Student</span>
                </label>
                <label>
                  <input
                    type="radio"
                    name="account-type"
                    value="desk"
                    checked={role === 'desk'}
                    onChange={(event) => setRole(event.target.value)}
                  />
                  <span>Desk administrator</span>
                </label>
              </fieldset>
              <div className="field">
                <label htmlFor="email">Email</label>
                <input id="email" name="email" type="email" autoComplete="username" required />
              </div>
              <div className="field">
                <label htmlFor="password">Password</label>
                <input id="password" name="password" type="password" autoComplete="current-password" maxLength={128} required />
              </div>
              <div className="auth-account-options">
                <label><input type="checkbox" name="rememberMe" /> Keep me signed in</label>
                <a className="text-link" href="/forgot-password">Forgot password?</a>
              </div>
              <button type="submit" className="btn" disabled={restoring || submitting}>
                {submitting ? 'Signing in…' : 'Sign in'} <Icon name="arrow" size={18} />
              </button>
              <div className="auth-connection">
                <a className="text-link" href="/sign-up">Create an account</a>
                <a className="text-link" href="/verify-email">Resend verification</a>
              </div>
              <p className={feedback ? 'form-notice' : 'auth-feedback-empty'} role="status">{feedback}</p>
            </form>
          )}
        </section>
      </div>
    </main>
  )
}
