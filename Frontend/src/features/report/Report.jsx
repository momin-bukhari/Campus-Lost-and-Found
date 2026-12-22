import Icon from '../../shared/ui/Icon.jsx'
import { useSession } from '../../shared/session/session.js'
import { catalogueItemId } from '../catalogue/itemRoutes.js'
import ReportWizard from './ReportWizard.jsx'
import { reportTitle, reportType } from './reportSubmission.js'
import './Report.css'

export default function Report({ search }) {
  const { user, restoring } = useSession()
  const type = reportType(search)
  const sourceItem = catalogueItemId('/items/' + new URLSearchParams(search).get('sourceItem'))

  if (user?.role === 'REPORTER' && user.status === 'ACTIVE') {
    return <ReportWizard key={user.id} type={type} sourceItem={sourceItem} />
  }

  return (
    <header className="page-title report-confirmation">
      <span className="eyebrow">Create a report</span>
      <h1>{reportTitle(type)}</h1>
      {restoring ? (
        <p role="status">Checking your session…</p>
      ) : user ? (
        <p>An active reporter account is required to submit reports.</p>
      ) : (
        <>
          <p>Sign in with your Foundry account to submit a report.</p>
          <a className="btn yellow" href={'/sign-in?next=' + encodeURIComponent('/report?type=' + type)}>Sign in <Icon name="arrow" size={16} /></a>
        </>
      )}
    </header>
  )
}
