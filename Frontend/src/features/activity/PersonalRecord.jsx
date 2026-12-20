import { useState } from 'react'
import { useApiResource } from '../../shared/api/useApiResource.js'
import { useSession } from '../../shared/session/session.js'
import Icon from '../../shared/ui/Icon.jsx'
import ClaimRecord from '../claims/ClaimRecord.jsx'
import FoundRecord from '../personal-reports/FoundRecord.jsx'
import LostRecord from '../personal-reports/LostRecord.jsx'
import { activityFilters, activityHref, ownerRecordRoute, recordHref } from './activityRoutes.js'
import './PersonalRecord.css'

const recordPages = { lost: LostRecord, found: FoundRecord, claims: ClaimRecord }

function UnavailableRecord() {
  return <header className="page-title">
    <h1>Record unavailable</h1>
    <p>This record could not be opened.</p>
  </header>
}

function RecordLoader({ route, onSaved, reload }) {
  const { response, error, status } = useApiResource(route.endpoint)
  if ([400, 403, 404].includes(status) || (response && !response.data)) return <UnavailableRecord />
  if (error) return <p className="form-notice" role="alert">Could not load this record.{' '}
    <button type="button" className="text-button" onClick={reload}>Retry record</button></p>
  if (!response) return <p role="status">Loading record…</p>
  const Detail = recordPages[route.tab]
  return <Detail record={response.data} endpoint={route.endpoint} onSaved={onSaved} reload={reload} />
}

function RecordWorkspace({ route }) {
  const [revision, setRevision] = useState(0)
  const [notice, setNotice] = useState('')
  const reload = () => setRevision((current) => current + 1)

  function onSaved(message) {
    setNotice(message)
    reload()
  }

  return <>
    {notice && <p className="form-notice" role="status">{notice}</p>}
    <RecordLoader key={revision} route={route} onSaved={onSaved} reload={reload} />
  </>
}

export default function PersonalRecord({ path, search }) {
  const { user, restoring } = useSession()
  const route = ownerRecordRoute(path)
  const filters = activityFilters(search)
  const back = activityHref(filters, filters.get('cursor'))

  return <>
    <a className="text-link record-back" href={back}><Icon name="back" size={16} /> Back to My Activity</a>
    {!route ? <UnavailableRecord />
      : restoring ? <p role="status">Checking your session…</p>
      : user?.role === 'REPORTER' ? <RecordWorkspace key={user.id + ':' + route.endpoint} route={route} />
      : user ? <UnavailableRecord />
      : <header className="page-title">
        <h1>Personal record</h1>
        <p>Sign in to view your own reports and claims.</p>
        <a className="btn" href={'/sign-in?next=' + encodeURIComponent(recordHref(route.tab, route.id, search))}>Sign in to view record</a>
      </header>}
  </>
}
