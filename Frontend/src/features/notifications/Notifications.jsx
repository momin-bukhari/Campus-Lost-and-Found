import { useState } from 'react'
import { useApiResource } from '../../shared/api/useApiResource.js'
import { useSession } from '../../shared/session/session.js'
import { activityDate } from '../activity/activityRoutes.js'
import { noticeHref, noticeLabel } from './notificationLinks.js'

function Inbox() {
  const { api, user } = useSession()
  const [onlyUnread, setOnlyUnread] = useState(false)
  const [cursor, setCursor] = useState(null)
  const [revision, setRevision] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const query = new URLSearchParams({ unread: String(onlyUnread), ...(cursor && { cursor }) })
  const inbox = useApiResource('/notifications?' + query, revision)
  const { data, unreadCount, pageInfo } = inbox.response ?? {}
  const active = user.status === 'ACTIVE'
  function reload() {
    setRevision((version) => version + 1)
  }

  async function markRead(id) {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      await api(id ? '/notifications/' + id + '/read' : '/notifications/read-all', { method: 'POST' })
      if (!id || (onlyUnread && data.length === 1)) setCursor(null)
      reload()
    } catch (failure) {
      setError(failure.message)
    } finally {
      setSaving(false)
    }
  }

  return <>
    <div className="activity-actions">
      <button type="button" className="btn secondary" aria-pressed={onlyUnread} disabled={saving}
        onClick={() => { setOnlyUnread(!onlyUnread); setCursor(null) }}>Unread only</button>
      {active && <button type="button" className="btn secondary" disabled={saving || !unreadCount}
        onClick={() => markRead()}>Mark all as read</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {inbox.error && <p role="alert">{inbox.error} <button type="button" className="text-button" onClick={reload}>Retry</button></p>}
    {!data && !inbox.error && <p role="status">Loading notifications…</p>}
    {data && <>
      <p role="status">{unreadCount} unread</p>
      {!data.length ? <p>No {onlyUnread ? 'unread ' : ''}notifications on this page.</p> : <ul>
        {data.map((notice) => <li key={notice.id}>
          <p><a href={noticeHref(notice)}>{noticeLabel(notice)}</a></p>
          <p>{notice.readAt ? 'Read' : 'Unread'} · {activityDate(notice.createdAt)}</p>
          {active && !notice.readAt && <button type="button" className="text-button" disabled={saving}
            onClick={() => markRead(notice.id)}>Mark as read</button>}
        </li>)}
      </ul>}
      <div className="activity-actions">
        {cursor && <button type="button" className="btn secondary" disabled={saving} onClick={() => setCursor(null)}>First page</button>}
        {pageInfo.nextCursor && <button type="button" className="btn secondary" disabled={saving}
          onClick={() => setCursor(pageInfo.nextCursor)}>Next page</button>}
      </div>
    </>}
  </>
}

export default function Notifications() {
  const { user, restoring } = useSession()
  return <>
    <header className="page-title"><h1>Notifications</h1></header>
    {restoring ? <p role="status">Checking your session…</p> : user?.role === 'REPORTER' ? <Inbox key={user.id} />
      : user ? <p>Notifications are available to reporter accounts.</p>
      : <a className="btn" href="/sign-in?next=%2Fnotifications">Sign in to view notifications</a>}
  </>
}
