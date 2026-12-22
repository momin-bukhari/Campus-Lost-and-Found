import { useState } from 'react'
import { RecordPhotos } from '../../activity/RecordSummary.jsx'
import DeskItemActions from '../desk/DeskItemActions.jsx'
import DeskLossActions from '../desk/DeskLossActions.jsx'
import VerifyDropoff from '../desk/VerifyDropoff.jsx'
import Resource from '../components/Resource.jsx'
import { PrintButton } from '../components/WorkspaceControls.jsx'
import { formatDate, title } from '../workspace-utils.js'

export default function RecordDetail({ apiBase, kind, id, href }) {
  const [revision, setRevision] = useState(0)
  const [notice, setNotice] = useState('')
  const reload = () => setRevision((value) => value + 1)
  function onSaved(message) {
    setNotice(message)
    reload()
  }
  const campus = apiBase === '/super'
  const endpoint = apiBase + (campus ? '/records' : '') + '/' + kind + '/' + id
  return <>
    {notice && <p role="status">{notice}</p>}
    <Resource path={endpoint} revision={revision}>{(row) => <>
      <div className="staff-print-record">
        <h2>{row.referenceNumber ?? row.foundItem?.referenceNumber ?? row.id}</h2>
        {row.status && <p>{title(row.status)} · {row.category?.name ?? 'General'}</p>}
        {row.physicalTag && <p className="staff-tag">Physical tag {row.physicalTag}</p>}
        {row.shelf && <p>Shelf {row.shelf}</p>}
        {row.foundLocation && <p>Found at {row.foundLocation.name}</p>}
        {row.areas?.length > 0 && <ul>{row.areas.map((area) => <li key={area.id}>{area.location?.name ?? area.school?.name}</li>)}</ul>}
        {row.description && <p>{row.description}</p>}
        {row.recipientName && <p>Collected by {row.recipientName} on {formatDate(row.handedOverAt)}{row.reversedAt && ' · Reversed'}</p>}
        {row.desk && <p><a href={'/desk/' + row.desk.id}>Custody desk · {row.desk.name}</a></p>}
        {row.filedAtDesk && <p><a href={'/desk/' + row.filedAtDesk.id}>Filing desk · {row.filedAtDesk.name}</a></p>}
        {row.servedDesks?.map((desk) => <p key={desk.id}><a href={'/desk/' + desk.id}>{desk.name}</a></p>)}
      </div>
      {!campus && kind === 'items' && <section>
        <h3>Item photos</h3>
        <RecordPhotos photos={row.photos} />
        {row.verificationHistory?.length > 0 && <ul aria-label="Verification history">
          {row.verificationHistory.map((entry) => <li key={entry.id}>
            {title(entry.action.split('.').at(-1))} · {formatDate(entry.createdAt)}
          </li>)}
        </ul>}
        {row.status === 'PENDING_DESK' && <VerifyDropoff endpoint={endpoint} row={row} reload={reload} />}
      </section>}
      {!campus && kind === 'items' && <DeskItemActions row={row} apiBase={apiBase} href={href}
        endpoint={endpoint} onSaved={onSaved} reload={reload} />}
      {kind === 'lost-requests' && <DeskLossActions row={row} href={href} campus={campus}
        endpoint={endpoint} onSaved={onSaved} reload={reload} />}
      <div className="staff-controls"><PrintButton>{row.physicalTag ? 'Print tag' : 'Print record'}</PrintButton>
        <a href={(campus ? '/setup' : href) + '/audit?subjectId=' + id}>Audit history</a>
      </div>
    </>}</Resource>
  </>
}
