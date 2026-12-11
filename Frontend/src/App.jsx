import { useEffect } from 'react'
import Icon from './Icon.jsx'
import Activity from './Activity.jsx'
import Report from './Report.jsx'
import SignIn from './SignIn.jsx'
import './App.css'

const pages = [
  { path: '/home', title: 'Home', label: 'Home', icon: 'home', component: Home },
  { path: '/report', title: 'Report a lost item', label: 'Report', icon: 'plus', component: Report },
  { path: '/activity', title: 'My activity', label: 'My activity', icon: 'activity', component: Activity },
  { path: '/sign-in', title: 'Sign in', label: 'Sign in', icon: 'user', component: SignIn },
]

function Home() {
  return (
    <>
      <header className="page-title">
        <h1>Campus Lost &amp; Found</h1>
        <p>Report a missing item on the NUST campus and follow your lost-item reports.</p>
      </header>
      <div className="home-grid">
        <section className="home-report">
          <span className="icon-tile"><Icon name="search" /></span>
          <h2>Lost something?</h2>
          <p>Describe what went missing and where you last remember having it.</p>
          <a className="btn yellow" href="/report?type=lost">
            <Icon name="plus" /> Report a lost item
          </a>
        </section>
        <section className="home-activity">
          <span className="icon-tile"><Icon name="activity" /></span>
          <h2>Your lost reports</h2>
          <p>Sign in to see the lost-item reports linked to your account.</p>
          <a className="text-link" href="/activity">
            My activity <Icon name="arrow" />
          </a>
        </section>
      </div>
    </>
  )
}

function App() {
  const path = window.location.pathname.replace(/\/$/, '') || '/home'
  const page = pages.find((entry) => entry.path === path)
  const Page = page?.component
  const title = page?.title ?? 'Page unavailable'

  useEffect(() => {
    document.title = `${title} · Foundry`
  }, [title])

  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <a className="logo" href="/home">
          <span className="logo-mark" aria-hidden="true">F<small>&amp;</small></span>
          <span><strong>Foundry</strong><small>NUST campus service</small></span>
        </a>
        <nav className="site-nav" aria-label="Main navigation">
          {pages.map(({ path, label, icon }) => (
            <a
              key={path}
              href={path === '/report' ? '/report?type=lost' : path}
              aria-current={page?.path === path ? 'page' : undefined}
            >
              <Icon name={icon} />
              {label}
            </a>
          ))}
        </nav>
      </header>
      <main className="page" id="main" tabIndex={-1}>
        {Page ? <Page /> : (
          <header className="page-title">
            <h1>{title}</h1>
            <p><a href="/home">Back to Home</a></p>
          </header>
        )}
      </main>
    </div>
  )
}

export default App
