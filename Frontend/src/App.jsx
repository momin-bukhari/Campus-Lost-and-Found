import { useEffect, useRef, useState } from 'react'
import Activity from './Activity.jsx'
import Home from './Home.jsx'
import Icon from './Icon.jsx'
import Logo from './Logo.jsx'
import Report from './Report.jsx'
import SignIn from './SignIn.jsx'
import { useSession } from './session.js'
import './App.css'

const pages = {
  '/home': { title: 'Home', component: Home },
  '/report': { title: 'Report a lost item', component: Report },
  '/activity': { title: 'My activity', component: Activity },
  '/sign-in': { title: 'Sign in', component: SignIn },
}

const navigation = [
  { path: '/home', label: 'Home', icon: 'home' },
  { path: '/home#campus-search', label: 'Browse', icon: 'search' },
  { path: '/report?type=lost', label: 'Report', icon: 'plus' },
  { path: '/activity', label: 'Activity', icon: 'activity' },
]

function Navigation({ path, className, onNavigate }) {
  return (
    <nav className={className} aria-label="Main navigation">
      {navigation.map((item) => (
        <a
          key={item.path}
          href={item.path}
          onClick={onNavigate}
          aria-current={item.path.split('?')[0] === path ? 'page' : undefined}
        >
          <Icon name={item.icon} />
          <span>{item.label}</span>
        </a>
      ))}
    </nav>
  )
}

function StudentShell({ path, children }) {
  const menu = useRef(null)
  const { user, restoring, authError, signOut } = useSession()
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState('')

  async function handleSignOut() {
    setSigningOut(true)
    setSignOutError('')
    try {
      await signOut()
      window.location.replace('/home')
    } catch (error) {
      setSignOutError(error.message)
      setSigningOut(false)
    }
  }

  function closeMenu() {
    menu.current.close()
  }

  return (
    <div className="shell">
      <a className="skip-link" href="#main">Skip to content</a>
      <div className="sidebar">
        <Logo />
        <Navigation path={path} className="side-nav" />
        <div className="sidebar-help">
          <h2>Lost something?</h2>
          <a href="/report?type=lost">Create a report <Icon name="arrow" size={16} /></a>
        </div>
      </div>
      <div className="shell-main">
        <header className="topbar">
          <div className="topbar-mobile">
            <button
              className="icon-button"
              aria-label="Open navigation menu"
              aria-haspopup="dialog"
              onClick={() => menu.current.showModal()}
            >
              <Icon name="menu" />
            </button>
            <Logo />
          </div>
          <span className="topbar-campus"><Icon name="pin" size={16} /> NUST · H-12 Campus</span>
          {user ? (
            <button type="button" className="account-link text-button" disabled={signingOut} onClick={handleSignOut}>
              <span className="account-icon"><Icon name="user" size={17} /></span>
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
          ) : restoring ? (
            <span className="topbar-session" role="status">Checking session…</span>
          ) : (
            <a className="account-link" href="/sign-in">
              <span className="account-icon"><Icon name="user" size={17} /></span>
              Sign in
            </a>
          )}
        </header>
        <main className="page" id="main" tabIndex={-1}>
          {(signOutError || authError) && <p className="form-notice session-notice" role="status">{signOutError || authError}</p>}
          {children}
        </main>
      </div>
      <Navigation path={path} className="mobile-nav" />
      <dialog className="mobile-menu" ref={menu} aria-label="Navigation menu">
        <div className="mobile-menu-heading">
          <Logo />
          <button className="icon-button" aria-label="Close navigation menu" onClick={closeMenu}>
            <Icon name="close" />
          </button>
        </div>
        <Navigation path={path} className="side-nav" onNavigate={closeMenu} />
        {!user && !restoring && <a className="drawer-sign-in" href="/sign-in"><Icon name="user" /> Sign in</a>}
      </dialog>
    </div>
  )
}

function App() {
  const path = window.location.pathname.replace(/\/$/, '') || '/home'
  const page = pages[path]
  const Page = page?.component
  const title = page?.title ?? 'Page unavailable'

  useEffect(() => {
    document.title = `${title} · Foundry`

    if (window.location.hash === '#campus-search') {
      document.getElementById('campus-search')?.scrollIntoView()
    }

    function refreshRestoredPage(event) {
      if (event.persisted) window.location.reload()
    }
    window.addEventListener('pageshow', refreshRestoredPage)
    return () => window.removeEventListener('pageshow', refreshRestoredPage)
  }, [title])

  if (path === '/sign-in') {
    return (
      <>
        <SignIn />
        <Navigation path={path} className="mobile-nav" />
      </>
    )
  }

  return (
    <StudentShell path={path}>
      {Page ? <Page /> : (
        <header className="page-title">
          <h1>{title}</h1>
          <p><a href="/home">Back to Home</a></p>
        </header>
      )}
    </StudentShell>
  )
}

export default App
