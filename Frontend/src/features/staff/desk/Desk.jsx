import { useSession } from '../../../shared/session/session.js'
import { useApiResource } from '../../../shared/api/useApiResource.js'
import AuditPage from '../audit/AuditPage.jsx'
import RecordDetail from '../records/RecordDetail.jsx'
import Records from '../records/Records.jsx'
import { Tabs } from '../components/WorkspaceControls.jsx'
import Dashboard from './Dashboard.jsx'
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
  return <>
    <h1>{desk?.name ?? 'Desk workspace'}</h1>
    <Tabs>{desks.map((row) => <a key={row.id} href={'/desk/' + row.id}>{row.name}</a>)}</Tabs>
    {(campus.error || profile.error) && <p role="alert">{campus.error || profile.error}</p>}
    {!deskId ? <p>{desks.length ? 'Choose a desk.' : 'No desks available.'}</p> : <>
      <Tabs>
        <a href={href}>Overview</a><a href={href + '/dropoffs'}>Drop-offs</a><a href={href + '/items'}>Item register</a>
        <a href={href + '/losses'}>Lost requests</a><a href={href + '/handovers'}>Handovers</a>
        <a href={href + '/records'}>Records search</a><a href={href + '/audit'}>Audit</a>
      </Tabs>
      {!section && <Dashboard apiBase={apiBase} href={href} />}
      {section === 'audit' && <AuditPage apiBase={apiBase} />}
      {section === 'people' && id && <DeskPerson id={id} apiBase={apiBase} href={href} />}
      {section === 'dropoffs' && <Inventory apiBase={apiBase} href={href} pending />}
      {section === 'items' && id === 'new' && <DeskIntake apiBase={apiBase} href={href} />}
      {section === 'items' && !id && <Inventory apiBase={apiBase} href={href} />}
      {section === 'records' && <Records apiBase={apiBase} href={href} />}
      {['lost-requests', 'handovers'].includes(section) && !id && <Records apiBase={apiBase} href={href} kind={section} />}
      {recordKinds.includes(section) && id && id !== 'new' && <RecordDetail apiBase={apiBase} kind={section} id={id} href={href} />}
    </>}
  </>
}
