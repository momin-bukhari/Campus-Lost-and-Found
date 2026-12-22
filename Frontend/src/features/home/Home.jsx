import { useState } from 'react'
import { navigate } from '../../app/navigation.js'
import { browseHref } from '../catalogue/catalogueQuery.js'
import Icon from '../../shared/ui/Icon.jsx'
import { useSession } from '../../shared/session/session.js'
import { useApiResource } from '../../shared/api/useApiResource.js'
import AuthenticatedPhoto from '../../shared/photos/AuthenticatedPhoto.jsx'
import { itemDetailHref } from '../catalogue/itemRoutes.js'
import { recordHref, statusLabel } from '../activity/activityRoutes.js'
import { noticeHref, noticeLabel } from '../notifications/notificationLinks.js'
import './Home.css'

function DashboardStats({ counts, loading }) {
  const metrics = [
    ['Active reports', counts && counts.openLosses + counts.activeFinds],
    ['Open claims', counts?.activeClaims],
    ['Items returned to you', counts?.collectedItems],
  ]
  return <section className="dashboard-stats" aria-label="Dashboard statistics">
    <dl>{metrics.map(([label, value]) => <div className="dashboard-stat" key={label}>
      <dt className="eyebrow">{label}</dt>
      <dd>{value !== undefined ? <strong>{value}</strong> : <small>{loading ? 'Loading…' : 'Unavailable'}</small>}</dd>
    </div>)}</dl>
    <div className="dashboard-privacy"><Icon name="shield" />
      <p><strong>Keep ownership proof private.</strong> Use the proof field for serial numbers and identifying details.</p>
    </div>
  </section>
}

function CampusSearch() {
  function searchCampus(event) {
    event.preventDefault()
    navigate(browseHref(new FormData(event.currentTarget)))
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
            name="q"
            maxLength={100}
            placeholder="Try “black wallet” or “calculator”"
            required
          />
          <button className="btn" type="submit">Search</button>
        </div>
      </form>
    </section>
  )
}

function RecentFinds({ dashboard }) {
  const [verifiedOnly, setVerifiedOnly] = useState(true)
  const items = verifiedOnly ? dashboard.verifiedFinds : dashboard.latestFinds

  return <section className="recent-finds" aria-labelledby="recent-finds-title">
    <h2 id="recent-finds-title">Recent finds</h2>
    <button type="button" className="btn secondary" aria-pressed={verifiedOnly}
      onClick={() => setVerifiedOnly(!verifiedOnly)}>Recently verified only</button>
    {items.length ? <div className="catalogue-grid">{items.map((item) => <article className="catalogue-card" key={item.id}>
      <div className="catalogue-photo">
        <AuthenticatedPhoto src={item.photos[0]?.thumbnailUrl} alt={'Photo of ' + item.title} />
      </div>
      <div className="catalogue-card-text"><h3><a href={itemDetailHref(item.id)}>{item.title}</a></h3>
        <p>{item.foundLocation.name}</p><p>{statusLabel('found', item.status)}</p>
      </div>
    </article>)}</div> : <p>No {verifiedOnly ? 'recently verified items' : 'recent finds'} are listed.</p>}
  </section>
}

function RecentActivity({ dashboard }) {
  return <aside className="dashboard-updates" aria-labelledby="recent-activity-title">
    <h2 id="recent-activity-title">Your activity</h2>
    <h3>Open lost reports</h3>
    {dashboard.openRequests.length ? <ul>{dashboard.openRequests.map((report) => <li key={report.id}>
      <a href={recordHref('lost', report.id)}>{report.referenceNumber} · {report.category?.name ?? 'Lost item'}</a>
      {' · '}{report.matchCount} {report.matchCount === 1 ? 'match' : 'matches'}
    </li>)}</ul> : <p>No open lost reports.</p>}
    {dashboard.reportsNeedingAttention.length > 0 && <>
      <h3>Drop-offs needing attention</h3>
      <ul>{dashboard.reportsNeedingAttention.map((item) => <li key={item.id}>
        <a href={recordHref('found', item.id)}>{item.referenceNumber}</a> · {statusLabel('found', item.status)}
      </li>)}</ul>
    </>}
    {dashboard.unreadNotices.length > 0 && <>
      <h3>Unread notifications</h3>
      <ul>{dashboard.unreadNotices.map((notice) => <li key={notice.id}><a href={noticeHref(notice)}>{noticeLabel(notice)}</a></li>)}</ul>
      <p><a href="/notifications">View inbox</a></p>
    </>}
    <a className="text-link" href="/activity">My activity <Icon name="arrow" size={16} /></a>
  </aside>
}

export default function Home() {
  const { user, restoring } = useSession()
  const [revision, setRevision] = useState(0)
  const reporter = user?.role === 'REPORTER'
  const { response, error } = useApiResource(reporter ? '/me/dashboard' : null, revision)
  const dashboard = response?.data
  const loading = restoring || (reporter && !dashboard && !error)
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
      <DashboardStats counts={dashboard?.counts} loading={loading} />
      {error && <p className="form-notice" role="alert">{error}{' '}
        <button type="button" className="text-button" onClick={() => setRevision((value) => value + 1)}>Retry dashboard</button>
      </p>}
      <div className="dashboard-grid">
        <div><CampusSearch />{dashboard && <RecentFinds dashboard={dashboard} />}</div>
        {dashboard ? <RecentActivity dashboard={dashboard} /> : !loading && !user && <p><a href="/sign-in">Sign in</a> to see your reports, claims, and notifications.</p>}
      </div>
    </>
  )
}
