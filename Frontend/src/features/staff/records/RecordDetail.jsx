import Resource from '../components/Resource.jsx'
import { PrintButton } from '../components/WorkspaceControls.jsx'
import { formatDate, title } from '../workspace-utils.js'

export default function RecordDetail({ apiBase, kind, id, href }) {
  const campus = apiBase === '/super'
  const endpoint = apiBase + (campus ? '/records' : '') + '/' + kind + '/' + id
  return <Resource path={endpoint}>{(row) => <>
    <div className="staff-print-record">
      <h2>{row.referenceNumber ?? row.foundItem?.referenceNumber ?? row.id}</h2>
      {row.status && <p>{title(row.status)} · {row.category?.name ?? 'General'}</p>}
      {row.physicalTag && <p className="staff-tag">Physical tag {row.physicalTag}</p>}
      {row.shelf && <p>Shelf {row.shelf}</p>}
      {row.foundLocation && <p>Found at {row.foundLocation.name}</p>}
      {row.areas?.length > 0 && <ul>{row.areas.map((area, index) => <li key={index}>{area.location?.name ?? area.school?.name}</li>)}</ul>}
      {row.description && <p>{row.description}</p>}
      {row.recipientName && <p>Collected by {row.recipientName} on {formatDate(row.handedOverAt)}{row.reversedAt && ' · Reversed'}</p>}
      {row.desk && <p><a href={'/desk/' + row.desk.id}>Custody desk · {row.desk.name}</a></p>}
      {row.filedAtDesk && <p><a href={'/desk/' + row.filedAtDesk.id}>Filing desk · {row.filedAtDesk.name}</a></p>}
      {row.servedDesks?.map((desk) => <p key={desk.id}><a href={'/desk/' + desk.id}>{desk.name}</a></p>)}
    </div>
    <div className="staff-controls"><PrintButton>{row.physicalTag ? 'Print tag' : 'Print record'}</PrintButton>
      <a href={(campus ? '/setup' : href) + '/audit?subjectId=' + id}>Audit history</a>
    </div>
  </>}</Resource>
}
