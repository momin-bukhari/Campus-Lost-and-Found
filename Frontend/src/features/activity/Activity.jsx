import { useState } from 'react'
import { navigate } from '../../app/navigation.js'
import { useSession } from '../../shared/session/session.js'
import { useApiResource } from '../../shared/api/useApiResource.js'
import ReportCard from './ReportCard.jsx'
import { activityFilters, activityHref, activityQuery, statuses, tabs } from './activityRoutes.js'
import './Activity.css'

function ActivityFilters({ filters }) {
  const [error, setError] = useState('')
  const tab = filters.get('tab') ?? 'all'

  function search(event) {
    event.preventDefault()
    const values = new URLSearchParams(new FormData(event.currentTarget))
    const from = values.get('from')
    const to = values.get('to')
    if (from && to && from > to) {
      setError('The end date must be on or after the start date.')
      return
    }
    setError('')
    values.set('tab', tab)
    navigate(activityHref(values))
  }

  return <form className="activity-filters" onSubmit={search}>
    {statuses[tab] && <div className="field">
      <label htmlFor="activity-status">Status</label>
      <select id="activity-status" name="status" defaultValue={filters.get('status') ?? ''}>
        <option value="">All statuses</option>
        {Object.entries(statuses[tab]).map(([status, label]) => <option key={status} value={status}>{label}</option>)}
      </select>
    </div>}
    <div className="field">
      <label htmlFor="activity-reference">Reference</label>
      <input id="activity-reference" name="reference" defaultValue={filters.get('reference') ?? ''} maxLength={13}
        pattern="(LR|lr|FR|fr)-?[0-9]{1,10}" placeholder="LR-00001 or FR-00001" />
    </div>
    <div className="field">
      <label htmlFor="activity-from">Created from</label>
      <input id="activity-from" type="date" name="from" defaultValue={filters.get('from') ?? ''} />
    </div>
    <div className="field">
      <label htmlFor="activity-through">Created through</label>
      <input id="activity-through" type="date" name="to" defaultValue={filters.get('to') ?? ''} />
    </div>
    <div className="activity-actions">
      <button type="submit" className="btn">Apply filters</button>
      <a className="text-link" href={activityHref({ tab })}>Clear filters</a>
    </div>
    {error && <p className="form-notice" role="alert">{error}</p>}
  </form>
}

function ActivityResults({ filters, retry }) {
  const query = activityQuery(filters)
  const { response, error } = useApiResource('/me/activity' + (query.size ? '?' + query : ''))
  const next = response?.pageInfo.nextCursor
  const cursor = filters.get('cursor')

  if (error) return <p className="form-notice" role="alert">Could not load your activity.{' '}
    <button type="button" className="text-button" onClick={retry}>Retry activity</button>{' '}
    {cursor && <a href={activityHref(filters)}>First page</a>}</p>
  if (!response) return <p className="report-list-empty" role="status">Loading activity…</p>

  return <>
    <p className="report-list-empty" role="status">{response.pageInfo.total} {response.pageInfo.total === 1 ? 'record' : 'records'}</p>
    <section className="report-list" aria-label="Activity list">
      {response.data.length ? response.data.map((entry) => (
        <ReportCard key={entry.type + ':' + entry.id} entry={entry} filters={filters} />
      )) : <p className="report-list-empty">No activity matches this view.</p>}
    </section>
    {(cursor || next) && <nav className="report-pagination" aria-label="Activity pages">
      {cursor && <a className="text-link" href={activityHref(filters)}>First page</a>}
      {next && <a className="text-link" href={activityHref(filters, next)}>Next page</a>}
    </nav>}
  </>
}

export default function Activity({ search }) {
  const { user, restoring } = useSession()
  const [attempt, setAttempt] = useState(0)
  const filters = activityFilters(search)
  const tab = filters.get('tab') ?? 'all'
  const returnPath = activityHref(filters, filters.get('cursor'))

  return <>
    <header className="page-title">
      <span className="eyebrow">Your account</span>
      <h1>My Activity</h1>
      <p>View and manage your reports and claims.</p>
    </header>
    {restoring ? <p className="report-list-empty" role="status">Checking your session…</p>
      : user?.role === 'REPORTER' ? <>
        <nav className="activity-tabs" aria-label="Activity views">
          {Object.entries(tabs).map(([id, label]) => {
            const next = new URLSearchParams(filters)
            next.set('tab', id)
            next.delete('status')
            return <a key={id} href={id === tab ? returnPath : activityHref(next)} aria-current={id === tab ? 'page' : undefined}>{label}</a>
          })}
        </nav>
        <ActivityFilters key={filters.toString()} filters={filters} />
        <ActivityResults key={user.id + ':' + filters + ':' + attempt} filters={filters} retry={() => setAttempt((value) => value + 1)} />
      </> : <p className="report-list-empty">{user ? 'This view is available to reporter accounts.'
        : <a className="text-link" href={'/sign-in?next=' + encodeURIComponent(returnPath)}>Sign in to see your activity</a>}</p>}
  </>
}
