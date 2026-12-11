import { useState } from 'react'
import Icon from './Icon.jsx'
import './SignIn.css'

export default function SignIn() {
  const [showFeedback, setShowFeedback] = useState(false)

  function handleSubmit(event) {
    event.preventDefault()
    event.currentTarget.reset()
    setShowFeedback(true)
  }

  return (
    <div className="auth-card">
      <div className="auth-panel">
        <p>Foundry</p>
        <p>NUST Campus Lost &amp; Found</p>
      </div>
      <section className="auth-form" aria-labelledby="sign-in-title">
        <header className="page-title">
          <h1 id="sign-in-title">Sign in to Foundry</h1>
          <p>Use your email and password to access your lost reports.</p>
        </header>
        <form onSubmit={handleSubmit} onInput={() => setShowFeedback(false)}>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" type="email" autoComplete="username" required />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input id="password" type="password" autoComplete="current-password" required />
          </div>
          <button type="submit" className="btn">
            Sign in <Icon name="arrow" />
          </button>
          <p className="auth-feedback" role="status">
            {showFeedback && 'Sign-in is not connected yet.'}
          </p>
        </form>
      </section>
    </div>
  )
}
