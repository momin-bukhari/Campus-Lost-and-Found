import { lazy, Suspense, useEffect, useRef } from 'react'
import Browse from '../features/catalogue/Browse.jsx'
import ItemDetail from '../features/catalogue/ItemDetail.jsx'
import { isItemDetailPath } from '../features/catalogue/itemRoutes.js'
import Activity from '../features/activity/Activity.jsx'
import PersonalRecord from '../features/activity/PersonalRecord.jsx'
import { isRecordPath } from '../features/activity/activityRoutes.js'
import AccountEmail from '../features/auth/AccountEmail.jsx'
import Notifications from '../features/notifications/Notifications.jsx'
import Landing from '../features/home/Landing.jsx'
import Home from '../features/home/Home.jsx'
import Report from '../features/report/Report.jsx'
import { reportTitle, reportType } from '../features/report/reportSubmission.js'
import SignIn from '../features/auth/SignIn.jsx'
import StaffUnlock from '../features/auth/StaffUnlock.jsx'
import { useSession } from '../shared/session/session.js'
import { navigate, usePageUrl } from './navigation.js'
import Navigation from './Navigation.jsx'
import AppShell from './AppShell.jsx'
import './App.css'

const StaffWorkspace = lazy(() => import('../features/staff/StaffWorkspace.jsx'))

const pages = {
  '/home': { title: 'Home', component: Home },
  '/report': { component: Report },
  '/browse': { title: 'Browse found items', component: Browse },
  '/notifications': { title: 'Notifications', component: Notifications },
  '/activity': { title: 'My activity', component: Activity },
  '/sign-in': { title: 'Sign in', component: SignIn },
  '/sign-up': { title: 'Create an account', component: AccountEmail },
  '/verify-email': { title: 'Verify your email', component: AccountEmail },
  '/forgot-password': { title: 'Request a password reset', component: AccountEmail },
  '/reset-password': { title: 'Reset your password', component: AccountEmail },
}

const itemPage = { title: 'Found item', component: ItemDetail }
const personalPage = { title: 'Personal record', component: PersonalRecord }

function routePage(path) {
  if (Object.hasOwn(pages, path)) return pages[path]
  if (isItemDetailPath(path)) return itemPage
  return isRecordPath(path) ? personalPage : null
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
  if (url.origin !== window.location.origin || !(routePage(pagePath(url)) || staffPath(pagePath(url)))) return
  event.preventDefault()
  link.closest('dialog[open]')?.close()
  if (url.href !== window.location.href) navigate(url)
  else if (url.hash) document.getElementById(url.hash.slice(1))?.scrollIntoView()
  else window.scrollTo(0, 0)
}

function App() {
  const { locked, user, authError } = useSession()
  const url = usePageUrl()
  const path = pagePath(url)
  const workspace = staffPath(path) || (path === '/home' && user && user.role !== 'REPORTER')
  const workspacePath = staffPath(path) ? path : user?.role === 'SUPER_ADMIN' ? '/setup' : '/desk'
  const page = routePage(path)
  const Page = page?.component
  const pageTitle = Page === Report ? reportTitle(reportType(url.search)) : page?.title
  const title = locked ? 'Unlock staff session' : (workspace ? 'Staff workspace' : pageTitle ?? 'Page unavailable')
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

  if (Page === Home && !user) return <Landing authError={authError} />

  if (Page === SignIn || Page === AccountEmail) {
    return (
      <>
        <Page key={path} path={path} search={url.search} hash={url.hash} />
        <Navigation path={path} className="mobile-nav" />
      </>
    )
  }

  return (
    <AppShell path={path}>
      {workspace ? (
        <Suspense fallback={<p role="status">Loading staff workspace…</p>}>
          <StaffWorkspace key={workspacePath + url.search} path={workspacePath} />
        </Suspense>
      ) : Page ? <Page path={path} search={url.search} /> : (
        <header className="page-title">
          <h1>{title}</h1>
          <p><a href="/home">Back to Home</a></p>
        </header>
      )}
    </AppShell>
  )
}

export default App
