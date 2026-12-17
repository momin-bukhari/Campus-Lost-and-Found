import { useState } from 'react'
import ReportCard from './ReportCard.jsx'
import { useSession } from '../../shared/session/session.js'
import { useApiResource } from '../../shared/api/useApiResource.js'
import './Activity.css'

const tabs = [
  { value: 'all', label: 'All activity' },
  { value: 'reports', label: 'My reports' },
  { value: 'claims', label: 'My claims' },
]

function activityUrl(tab, page = 1) {
  const query = new URLSearchParams()
  if (tab !== 'all') query.set('tab', tab)
  if (page > 1) query.set('page', page)
  return query.size ? '/activity?' + query : '/activity'
}

function PersonalReports({ page, tab, onRetry }) {
  const { user, restoring } = useSession()
  const { response, error } = useApiResource(
    user?.role === 'REPORTER' && tab !== 'claims' ? '/me/lost-requests?page=' + page : null,
  )

  if (restoring) return <p className="report-list-empty" role="status">Checking your session…</p>
  if (!user) return <ReportCard unavailableMessage="Sign in to see lost reports linked to your account." />
  if (tab === 'claims') return <p className="report-list-empty">Claim history is unavailable.</p>
  if (user.role !== 'REPORTER') return <p className="report-list-empty">This view is for reporter accounts.</p>
  if (error) return <p className="form-notice" role="alert">{error} <button className="text-button" type="button" onClick={onRetry}>Try again</button></p>
  if (!response) return <p className="report-list-empty" role="status">Loading your lost reports…</p>

  const { data: reports, pageInfo } = response
  return (
    <>
      {reports.length ? reports.map((report) => <ReportCard key={report.id} report={report} />) : (
        <p className="report-list-empty">
          {page === 1 ? 'You haven’t submitted any lost reports yet.' : 'There are no lost reports on this page.'}
        </p>
      )}
      {(page > 1 || pageInfo.nextPage) && (
        <nav className="report-pagination" aria-label="Report pages">
          {page > 1 && <a className="text-link" href={activityUrl(tab, page - 1)}>Previous page</a>}
          {pageInfo.nextPage && <a className="text-link" href={activityUrl(tab, pageInfo.nextPage)}>Next page</a>}
        </nav>
      )}
    </>
  )
}

export default function Activity({ search }) {
  const [attempt, setAttempt] = useState(0)
  const query = new URLSearchParams(search)
  const tab = tabs.find(({ value }) => value === query.get('tab'))?.value ?? 'all'
  const requestedPage = Number(query.get('page'))
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1

  return (
    <>
      <header className="page-title">
        <span className="eyebrow">Your account</span>
        <h1>Reports &amp; claims</h1>
        <p>Follow your activity from report to return.</p>
      </header>
      <nav className="activity-tabs" aria-label="Activity views">
        {tabs.map(({ value, label }) => (
          <a key={value} href={activityUrl(value)} aria-current={value === tab ? 'page' : undefined}>
            {label}
          </a>
        ))}
      </nav>
      <section className="report-list" aria-label="Activity list">
        <PersonalReports key={attempt} page={page} tab={tab} onRetry={() => setAttempt(attempt + 1)} />
      </section>
    </>
  )
}
