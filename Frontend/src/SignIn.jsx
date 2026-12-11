import { useState } from 'react'
import Icon from './Icon.jsx'
import Logo from './Logo.jsx'
import './SignIn.css'

export default function SignIn() {
  const [role, setRole] = useState('student')
  const [feedback, setFeedback] = useState('')

  function handleSubmit(event) {
    event.preventDefault()
    const { email, password } = event.currentTarget.elements
    email.value = ''
    password.value = ''
    setFeedback('Sign-in is not connected yet.')
  }

  return (
    <main className="auth-page" id="main">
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
              <input id="password" name="password" type="password" autoComplete="current-password" required />
            </div>
            <div className="auth-account-options">
              <label><input type="checkbox" name="rememberMe" /> Keep me signed in</label>
              <button
                type="button"
                className="text-button"
                onClick={() => setFeedback('Password reset is not connected yet.')}
              >
                Forgot password?
              </button>
            </div>
            <button type="submit" className="btn">
              Sign in <Icon name="arrow" size={18} />
            </button>
            <div className="auth-connection">
              <Icon name="shield" size={17} />
              <span>Account services are currently unavailable.</span>
            </div>
            <p className={feedback ? 'form-notice' : 'auth-feedback-empty'} role="status">{feedback}</p>
          </form>
        </section>
      </div>
    </main>
  )
}
