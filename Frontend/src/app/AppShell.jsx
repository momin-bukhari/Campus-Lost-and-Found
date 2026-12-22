import { useRef, useState } from 'react'
import { useApiResource } from '../shared/api/useApiResource.js'
import Icon from '../shared/ui/Icon.jsx'
import Logo from '../shared/ui/Logo.jsx'
import { useSession } from '../shared/session/session.js'
import { navigate } from './navigation.js'
import Navigation from './Navigation.jsx'

export default function AppShell({ path, children }) {
  const menu = useRef(null)
  const { user, restoring, authError, signOut } = useSession()
  const { response: inbox } = useApiResource(user?.role === 'REPORTER' && path !== '/notifications' ? '/notifications?pageSize=1' : null, path)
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
          {user?.role === 'REPORTER' && <a className="account-link" href="/notifications" aria-current={path === '/notifications' ? 'page' : undefined} aria-label={
            inbox?.unreadCount > 0 ? 'Notifications, ' + inbox.unreadCount + ' unread' : 'Notifications'
          }>
            <Icon name="bell" size={17} /><span className="topbar-inbox-label">Notifications</span>
            {inbox?.unreadCount > 0 && <span aria-hidden="true">{inbox.unreadCount}</span>}
          </a>}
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
