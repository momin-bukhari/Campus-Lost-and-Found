import { useSession } from '../../../shared/session/session.js'
import { useApiResource } from '../../../shared/api/useApiResource.js'
import AuditPage from '../audit/AuditPage.jsx'
import RecordDetail from '../records/RecordDetail.jsx'
import Records from '../records/Records.jsx'
import { useEffect } from 'react'
import { navigate } from '../../../app/navigation.js'
import Icon from '../../../shared/ui/Icon.jsx'
import { deskSections } from './sections.js'
import ClaimQueue from './ClaimQueue.jsx'
import NewHandover from './NewHandover.jsx'
import ReceiptDetail from './Receipt.jsx'
import Dashboard from './Dashboard.jsx'
import DeskLossIntake from './DeskLossIntake.jsx'
import DeskIntake from './DeskIntake.jsx'
import DeskPerson from './DeskPerson.jsx'
import Inventory from './Inventory.jsx'
import { recordKinds } from '../workspace-utils.js'

export default function Desk({ parts }) {
  const { user } = useSession()
  const [, deskId, segment, id] = parts
  const section = segment === 'losses' ? 'lost-requests' : segment
  const campus = useApiResource(user.role === 'SUPER_ADMIN' ? '/super/reference/desks' : null)
  const profile = useApiResource(user.role === 'DESK_OPERATOR' ? '/me' : null)
  const desks = campus.response?.data ?? profile.response?.data.deskAssignments ?? user.deskAssignments ?? []
  const desk = desks.find((row) => row.id === deskId)
  const href = '/desk/' + deskId
  const apiBase = '/desks/' + deskId
  const singleDesk = desks.length === 1 ? desks[0].id : null
  const error = campus.error || profile.error
  const loaded = campus.response || profile.response
  useEffect(() => {
    if (!deskId && loaded && singleDesk) navigate('/desk/' + singleDesk, { replace: true })
  }, [deskId, loaded, singleDesk])

  if (!deskId) return <>
    <h1>Choose a desk</h1>
    {error ? <p role="alert">{error}</p> : !loaded || singleDesk ? <p role="status">Opening workspace…</p>
      : !desks.length ? <p>No desks available.</p>
      : <div className="desk-picker">{desks.map((row) =>
        <a key={row.id} href={'/desk/' + row.id}><Icon name="pin" />{row.name}<Icon name="arrow" /></a>)}</div>}
  </>

  const slug = section === 'lost-requests' ? 'losses' : section ?? ''
  const heading = deskSections.find(([key]) => key === slug)?.[1] ?? 'Participant'
  const date = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Karachi' })
  return <>
    <header className="desk-heading">
      <div>
        <div className="eyebrow">{date}</div>
        <h1>{section ? heading : 'Desk overview'}</h1>
        <p>{desk?.name ?? 'Desk workspace'} · {user.name}</p>
      </div>
      {!id && <div className="desk-actions">
        {(!section || slug === 'losses') && <a href={href + '/losses/new'}>File lost report</a>}
        {(!section || slug === 'items') && <a className="primary" href={href + '/items/new'}><Icon name="plus" size={17} />Register found item</a>}
        {slug === 'handovers' && <a className="primary" href={href + '/handovers/new'}>Record pickup</a>}
      </div>}
    </header>
    {error && <p role="alert">{error}</p>}
    {!section && <Dashboard apiBase={apiBase} href={href} />}
    {section === 'audit' && <AuditPage apiBase={apiBase} />}
    {section === 'people' && id && <DeskPerson id={id} apiBase={apiBase} href={href} />}
    {section === 'dropoffs' && <Inventory apiBase={apiBase} href={href} pending />}
    {section === 'items' && id === 'new' && <DeskIntake apiBase={apiBase} href={href} />}
    {section === 'items' && !id && <Inventory apiBase={apiBase} href={href} />}
    {section === 'records' && <Records apiBase={apiBase} href={href} />}
    {section === 'lost-requests' && !id && <Records apiBase={apiBase} href={href} kind={section} />}
    {section === 'lost-requests' && id === 'new' && <DeskLossIntake apiBase={apiBase} href={href} />}
    {section === 'claims' && <ClaimQueue apiBase={apiBase} href={href} />}
    {section === 'handovers' && !id && <>
      <ClaimQueue apiBase={apiBase} href={href} schedule />
      <h2>Completed and reversed handovers</h2>
      <Records apiBase={apiBase} href={href} kind={section} />
    </>}
    {section === 'handovers' && id === 'new' && <NewHandover apiBase={apiBase} href={href} />}
    {section === 'handovers' && id && id !== 'new' && <ReceiptDetail apiBase={apiBase} href={href} id={id} />}
    {section !== 'handovers' && recordKinds.includes(section) && id && id !== 'new' && <RecordDetail apiBase={apiBase} kind={section} id={id} href={href} />}
  </>
}
