import { useState } from 'react'
import Resource from '../components/Resource.jsx'
import Csv from '../components/Csv.jsx'
import { Pager, PrintButton, QueryForm, Table } from '../components/WorkspaceControls.jsx'
import { formatDate } from '../workspace-utils.js'

export function AuditTable({ rows }) {
  return <Table headers={['Time', 'Action', 'Actor', 'Subject', 'Changes']} rows={rows.map((row) => [
    row.id, formatDate(row.createdAt), row.action, row.actorId, row.subjectType + ' · ' + row.subjectId,
    row.details && Object.keys(row.details).length > 0 ? <details><summary>View changes</summary><pre>{JSON.stringify(row.details, null, 2)}</pre></details> : '—',
  ])} />
}

export default function AuditPage({ apiBase }) {
  const [filters, setFilters] = useState(() => {
    const subjectId = new URLSearchParams(window.location.search).get('subjectId')
    return subjectId ? { subjectId } : {}
  })
  const [offset, setOffset] = useState(0)
  return <>
    <QueryForm fields={[
      ['subjectId', 'Subject ID'], ['actorId', 'Actor ID'], ['participantId', 'Participant ID'],
      ['action', 'Action'], ['from', 'From', 'datetime-local'], ['to', 'To', 'datetime-local'],
    ]} initial={filters} onSearch={(values) => { setFilters(values); setOffset(0) }} />
    <div className="staff-controls">
      <Csv path={apiBase + '/export?' + new URLSearchParams({ ...filters, dataset: 'audit' })} filename="audit" />
      <PrintButton />
    </div>
    <Resource path={apiBase + '/audit?' + new URLSearchParams({ ...filters, offset })}>{(rows) => <>
      <AuditTable rows={rows} />
      <Pager offset={offset} setOffset={setOffset} full={rows.length === 25} />
    </>}</Resource>
  </>
}
