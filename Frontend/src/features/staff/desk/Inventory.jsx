import { useState } from 'react'
import Resource from '../components/Resource.jsx'
import Csv from '../components/Csv.jsx'
import { PrintButton, QueryForm } from '../components/WorkspaceControls.jsx'
import RecordTable from '../records/RecordTable.jsx'

export default function Inventory({ apiBase, href, pending }) {
  const [filters, setFilters] = useState({})
  const [cursors, setCursors] = useState([])
  const type = pending ? 'pending' : 'items'
  const query = new URLSearchParams({
    ...filters, ...(!pending && !filters.tag ? { status: 'HELD_AT_DESK' } : {}),
    ...(cursors.length ? { cursor: cursors.at(-1) } : {}),
  })
  return <>
    <QueryForm fields={pending ? [['age', 'Age', ['NEW', 'WARNING', 'URGENT']]] : [['tag', 'Physical tag']]}
      onSearch={(values) => { setFilters(values); setCursors([]) }} />
    {pending && <div className="staff-controls">
      <Csv path={apiBase + '/export?' + new URLSearchParams({ ...filters, dataset: 'pending' })} filename="pending" />
      <PrintButton />
    </div>}
    <Resource path={apiBase + '/' + type + '?' + query}>{(rows, paging) => <>
      <p>{paging.total} records</p>
      <RecordTable kind="items" rows={rows} href={href} />
      <div className="staff-controls">
        <button type="button" disabled={!cursors.length} onClick={() => setCursors(cursors.slice(0, -1))}>Previous</button>
        <button type="button" disabled={!paging.nextCursor} onClick={() => setCursors([...cursors, paging.nextCursor])}>Next</button>
      </div>
    </>}</Resource>
  </>
}
