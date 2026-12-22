import { useState } from 'react'
import BulkVerification from './BulkVerification.jsx'
import { title } from '../workspace-utils.js'
import Resource from '../components/Resource.jsx'
import Csv from '../components/Csv.jsx'
import { PrintButton, QueryForm } from '../components/WorkspaceControls.jsx'
import RecordTable from '../records/RecordTable.jsx'

export default function Inventory({ apiBase, href, pending }) {
  const [filters, setFilters] = useState(() => pending ? {} : { status: 'HELD_AT_DESK' })
  const [cursors, setCursors] = useState([])
  const [revision, setRevision] = useState(0)
  const [results, setResults] = useState([])
  const refresh = () => { setCursors([]); setRevision((value) => value + 1) }
  const type = pending ? 'pending' : 'items'
  const query = new URLSearchParams({
    ...filters,
    ...(cursors.length ? { cursor: cursors.at(-1) } : {}),
  })
  return <>
    {!pending && <p><a href={href + '/items/new'}>Register found item</a></p>}
    <QueryForm fields={pending ? [['age', 'Age', ['NEW', 'WARNING', 'URGENT']]] : [['tag', 'Physical tag'], ['reference', 'Found report reference'], ['status', 'Status',
        ['HELD_AT_DESK', 'PENDING_DESK', 'IN_PLACE', 'GONE', 'NOT_FOUND_AT_DESK', 'COLLECTED', 'WITHDRAWN']]]}
      initial={pending ? {} : { status: 'HELD_AT_DESK' }} onSearch={(values) => {
        setFilters(values)
        setCursors([])
      }} />
    {pending && <div className="staff-controls">
      <Csv path={apiBase + '/export?' + new URLSearchParams({ ...filters, dataset: 'pending' })} filename="pending" />
      <PrintButton />
    </div>}
    {results.length > 0 && <section aria-label="Verification results"><h3>Verification results</h3><ul>
      {results.map(({ itemId, reference, result, physicalTag, status }) => <li key={itemId}>
        <a href={href + '/items/' + itemId}>{reference}</a> · {title(result)}{status && ' · ' + title(status)}{physicalTag && ' · ' + physicalTag}
      </li>)}
    </ul></section>}
    <Resource revision={revision} path={apiBase + '/' + type + '?' + query}>{(rows, paging) => <>
      <p>{paging.total} records</p>
      {pending && rows.length > 0 ? <BulkVerification rows={rows} apiBase={apiBase} href={href} reload={refresh}
        onSaved={(outcomes) => { setResults(outcomes); refresh() }} />
        : <RecordTable kind="items" rows={rows} href={href} />}
      <div className="staff-controls">
        <button type="button" disabled={!cursors.length} onClick={() => setCursors(cursors.slice(0, -1))}>Previous</button>
        <button type="button" disabled={!paging.nextCursor} onClick={() => setCursors([...cursors, paging.nextCursor])}>Next</button>
      </div>
    </>}</Resource>
  </>
}
