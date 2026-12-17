import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import Activity from './Activity.jsx'
import AccountEmail from './AccountEmail.jsx'
import Home from './Home.jsx'
import Icon from './Icon.jsx'
import Logo from './Logo.jsx'
import Report from './Report.jsx'
import SignIn from './SignIn.jsx'
import StaffUnlock from './StaffUnlock.jsx'
import { useSession } from './session.js'
import { navigate, usePageUrl } from './navigation.js'
import './App.css'

const StaffWorkspace = lazy(() => import('./StaffWorkspace.jsx'))

const pages = {
  '/home': { title: 'Home', component: Home },
  '/report': { title: 'Report a lost item', component: Report },
  '/activity': { title: 'My activity', component: Activity },
  '/sign-in': { title: 'Sign in', component: SignIn },
  '/sign-up': { title: 'Create an account', component: AccountEmail },
  '/verify-email': { title: 'Verify your email', component: AccountEmail },
  '/forgot-password': { title: 'Request a password reset', component: AccountEmail },
  '/reset-password': { title: 'Reset your password', component: AccountEmail },
}

const staffPath = (path) => /^\/(desk|setup)(\/|$)/.test(path)

function pagePath(url) {
  return url.pathname.replace(/\/$/, '') || '/home'
}

function followPageLink(event) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const link = event.target.closest?.('a[href]')
  if (!link || link.target || link.hasAttribute('download') || link.getAttribute('href').startsWith('#')) return
  const url = new URL(link.href)
  if (url.origin !== window.location.origin || !(Object.hasOwn(pages, pagePath(url)) || staffPath(pagePath(url)))) return
  event.preventDefault()
  link.closest('dialog[open]')?.close()
  if (url.href !== window.location.href) navigate(url)
  else if (url.hash) document.getElementById(url.hash.slice(1))?.scrollIntoView()
  else window.scrollTo(0, 0)
}

const navigation = [
  { path: '/home', label: 'Home', icon: 'home' },
  { path: '/home#campus-search', label: 'Browse', icon: 'search' },
  { path: '/report?type=lost', label: 'Report', icon: 'plus' },
  { path: '/activity', label: 'Activity', icon: 'activity' },
]

function Navigation({ path, className, onNavigate }) {
  const { user } = useSession()
  const links = user?.role === 'SUPER_ADMIN'
    ? [{ path: '/setup', label: 'Campus setup', icon: 'home' }, { path: '/desk', label: 'Desk workspace', icon: 'activity' }]
    : user?.role === 'DESK_OPERATOR' ? [{ path: '/desk', label: 'Desk workspace', icon: 'home' }] : navigation
  return (
    <nav className={className} aria-label="Main navigation">
      {links.map((item) => (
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
      navigate('/home', { replace: true })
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
        {(!user || user.role === 'REPORTER') && <div className="sidebar-help">
          <h2>Lost something?</h2>
          <a href="/report?type=lost">Create a report <Icon name="arrow" size={16} /></a>
        </div>}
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
  const { locked, user } = useSession()
  const url = usePageUrl()
  const path = pagePath(url)
  const workspace = staffPath(path) || (path === '/home' && user && user.role !== 'REPORTER')
  const workspacePath = staffPath(path) ? path : user?.role === 'SUPER_ADMIN' ? '/setup' : '/desk'
  const page = pages[path]
  const Page = page?.component
  const title = locked ? 'Unlock staff session' : (workspace ? 'Staff workspace' : page?.title ?? 'Page unavailable')
  const previousSection = useRef(path + url.hash)

  useEffect(() => {
    document.title = `${title} · Foundry`

    if (url.hash) {
      document.getElementById(url.hash.slice(1))?.scrollIntoView()
    } else if (previousSection.current !== path) {
      document.getElementById('main')?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    }
    previousSection.current = path + url.hash
  }, [path, title, url.hash])

  useEffect(() => {
    function refreshRestoredPage(event) {
      if (event.persisted) window.location.reload()
    }
    window.addEventListener('pageshow', refreshRestoredPage)
    document.addEventListener('click', followPageLink)
    return () => {
      window.removeEventListener('pageshow', refreshRestoredPage)
      document.removeEventListener('click', followPageLink)
    }
  }, [])

  if (locked) return <StaffUnlock />

  if (Page === SignIn || Page === AccountEmail) {
    return (
      <>
        <Page key={path} path={path} search={url.search} hash={url.hash} />
        <Navigation path={path} className="mobile-nav" />
      </>
    )
  }

  return (
    <StudentShell path={path}>
      {workspace ? (
        <Suspense fallback={<p role="status">Loading staff workspace…</p>}>
          <StaffWorkspace key={workspacePath + url.search} path={workspacePath} />
        </Suspense>
      ) : Page ? <Page search={url.search} /> : (
        <header className="page-title">
          <h1>{title}</h1>
          <p><a href="/home">Back to Home</a></p>
        </header>
      )}
    </StudentShell>
  )
}

export default App
