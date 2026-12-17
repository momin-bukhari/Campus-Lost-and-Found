import { useState } from 'react'
import Icon from '../../shared/ui/Icon.jsx'
import { useSession } from '../../shared/session/session.js'
import { useApiResource } from '../../shared/api/useApiResource.js'
import './Home.css'

const metrics = ['Active reports', 'Open claims', 'Items returned']

function DashboardStats({ activeCount, activeLoading }) {
  return (
    <section className="dashboard-stats" aria-label="Dashboard statistics">
      <dl>
        {metrics.map((label) => (
          <div className="dashboard-stat" key={label}>
            <dt className="eyebrow">{label}</dt>
            <dd>
              {label === 'Active reports' && activeCount !== undefined ? (
                <strong>{activeCount}</strong>
              ) : (
                <>
                  <strong aria-hidden="true">—</strong>
                  <small>{label === 'Active reports' && activeLoading ? 'Loading…' : 'Unavailable'}</small>
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
      <div className="dashboard-privacy">
        <Icon name="shield" />
        <p><strong>Keep ownership proof private.</strong> Use the proof field for serial numbers and other identifying details.</p>
      </div>
    </section>
  )
}

function CampusSearch() {
  const [feedback, setFeedback] = useState('')

  function searchCampus(event) {
    event.preventDefault()
    setFeedback('Search could not run because the campus catalogue is disconnected.')
  }

  return (
    <section id="campus-search" aria-labelledby="search-title">
      <span className="eyebrow">Search the campus</span>
      <h2 id="search-title">What are you looking for?</h2>
      <form role="search" onSubmit={searchCampus}>
        <label htmlFor="campus-query">Search campus items</label>
        <div className="dashboard-search">
          <Icon name="search" />
          <input
            id="campus-query"
            type="search"
            placeholder="Try “black wallet” or “calculator”"
            required
            onInput={() => setFeedback('')}
          />
          <button className="btn" type="submit">Search</button>
        </div>
        <p className="dashboard-search-feedback" role="status">{feedback || 'Live search is unavailable.'}</p>
      </form>
    </section>
  )
}

function RecentFinds() {
  return (
    <section className="recent-finds" aria-labelledby="recent-finds-title">
      <span className="eyebrow">Fresh finds</span>
      <h2 id="recent-finds-title">Recently verified</h2>
      <div className="compact-state">
        <span className="icon-tile"><Icon name="box" /></span>
        <div>
          <strong>Verified items unavailable</strong>
          <p>Verified finds will appear here when the campus catalogue is connected.</p>
        </div>
      </div>
    </section>
  )
}

function RecentActivity({ user, canViewReports, restoring, response, error }) {
  const reports = response?.data ?? []
  let status = user
    ? 'Personal lost reports are available to reporter accounts.'
    : 'Sign in to view activity linked to your account.'
  if (restoring || (canViewReports && !response && !error)) status = 'Loading your activity…'
  if (error) status = error
  if (response && reports.length === 0) status = 'You haven’t submitted any lost reports yet.'
  return (
    <aside className="dashboard-updates" aria-labelledby="recent-activity-title">
      <span className="eyebrow">Your updates</span>
      <h2 id="recent-activity-title">Recent activity</h2>
      <ol className="dashboard-timeline">
        {reports.length ? reports.map((report) => (
          <li key={report.id}>
            <span className="timeline-marker"><Icon name="activity" size={16} /></span>
            <div>
              <strong>{report.category?.name ?? 'Lost item report'}</strong>
              <p>{report.referenceNumber} · <time dateTime={report.updatedAt}>{new Date(report.updatedAt).toLocaleDateString()}</time></p>
            </div>
          </li>
        )) : (
          <li>
            <span className="timeline-marker"><Icon name="activity" size={16} /></span>
            <p role="status">{status}</p>
          </li>
        )}
      </ol>
      <a className="text-link" href="/activity">My activity <Icon name="arrow" size={16} /></a>
    </aside>
  )
}

export default function Home() {
  const { user, restoring } = useSession()
  const canViewReports = user?.role === 'REPORTER'
  const active = useApiResource(canViewReports ? '/me/lost-requests?status=OPEN&pageSize=1' : null)
  const activity = useApiResource(canViewReports ? '/me/lost-requests?sort=updatedAt&pageSize=3' : null)
  return (
    <>
      <header className="page-title page-heading-actions">
        <div>
          <span className="eyebrow">NUST student portal</span>
          <h1>Campus Lost &amp; Found</h1>
          <p>Report missing belongings and follow activity across campus.</p>
        </div>
        <a className="btn yellow" href="/report?type=lost">
          <Icon name="plus" size={18} /> Report a lost item
        </a>
      </header>
      <DashboardStats activeCount={active.response?.pageInfo.total} activeLoading={restoring || (canViewReports && !active.response && !active.error)} />
      <div className="dashboard-grid">
        <div>
          <CampusSearch />
          <RecentFinds />
        </div>
        <RecentActivity user={user} canViewReports={canViewReports} restoring={restoring} response={activity.response} error={activity.error} />
      </div>
    </>
  )
}
