import Icon from '../../shared/ui/Icon.jsx'
import { useSession } from '../../shared/session/session.js'
import ReportWizard from './ReportWizard.jsx'
import './Report.css'

export default function Report() {
  const { user, restoring } = useSession()

  if (user?.role === 'REPORTER' && user.status === 'ACTIVE') {
    return <ReportWizard key={user.id} />
  }

  return (
    <header className="page-title report-confirmation">
      <span className="eyebrow">Create a report</span>
      <h1>Report a lost item</h1>
      {restoring ? (
        <p role="status">Checking your session…</p>
      ) : user ? (
        <p>An active reporter account is required to submit lost reports.</p>
      ) : (
        <>
          <p>Sign in with your Foundry account to submit a lost report.</p>
          <a className="btn yellow" href="/sign-in?next=%2Freport%3Ftype%3Dlost">Sign in <Icon name="arrow" size={16} /></a>
        </>
      )}
    </header>
  )
}
