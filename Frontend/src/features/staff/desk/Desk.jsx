import { useSession } from '../../../shared/session/session.js'
import { useApiResource } from '../../../shared/api/useApiResource.js'
import AuditPage from '../audit/AuditPage.jsx'
import RecordDetail from '../records/RecordDetail.jsx'
import Records from '../records/Records.jsx'
import { Tabs } from '../components/WorkspaceControls.jsx'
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
  return <>
    <h1>{desk?.name ?? 'Desk workspace'}</h1>
    <Tabs>{desks.map((row) => <a key={row.id} href={'/desk/' + row.id}>{row.name}</a>)}</Tabs>
    {(campus.error || profile.error) && <p role="alert">{campus.error || profile.error}</p>}
    {!deskId ? <p>{desks.length ? 'Choose a desk.' : 'No desks available.'}</p> : <>
      <Tabs>
        <a href={href}>Overview</a><a href={href + '/dropoffs'}>Drop-offs</a><a href={href + '/items'}>Item register</a>
        <a href={href + '/losses'}>Lost requests</a><a href={href + '/claims'}>Claims</a><a href={href + '/handovers'}>Handovers</a>
        <a href={href + '/records'}>Records search</a><a href={href + '/audit'}>Audit</a>
      </Tabs>
      {!section && <Dashboard apiBase={apiBase} href={href} />}
      {section === 'audit' && <AuditPage apiBase={apiBase} />}
      {section === 'people' && id && <DeskPerson id={id} apiBase={apiBase} href={href} />}
      {section === 'dropoffs' && <Inventory apiBase={apiBase} href={href} pending />}
      {section === 'items' && id === 'new' && <DeskIntake apiBase={apiBase} href={href} />}
      {section === 'items' && !id && <Inventory apiBase={apiBase} href={href} />}
      {section === 'records' && <Records apiBase={apiBase} href={href} />}
      {section === 'lost-requests' && !id && <>
        <p><a href={href + '/losses/new'}>File lost report on behalf</a></p>
        <Records apiBase={apiBase} href={href} kind={section} />
      </>}
      {section === 'lost-requests' && id === 'new' && <DeskLossIntake apiBase={apiBase} href={href} />}
      {section === 'claims' && <ClaimQueue apiBase={apiBase} href={href} />}
      {section === 'handovers' && !id && <>
        <p><a href={href + '/handovers/new'}>Record pickup</a></p>
        <ClaimQueue apiBase={apiBase} href={href} schedule />
        <h2>Completed and reversed handovers</h2>
        <Records apiBase={apiBase} href={href} kind={section} />
      </>}
      {section === 'handovers' && id === 'new' && <NewHandover apiBase={apiBase} href={href} />}
      {section === 'handovers' && id && id !== 'new' && <ReceiptDetail apiBase={apiBase} href={href} id={id} />}
      {section !== 'handovers' && recordKinds.includes(section) && id && id !== 'new' && <RecordDetail apiBase={apiBase} kind={section} id={id} href={href} />}
    </>}
  </>
}
