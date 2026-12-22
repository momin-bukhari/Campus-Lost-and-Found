import { useState } from 'react'
import Resource from '../components/Resource.jsx'
import Csv from '../components/Csv.jsx'
import { Pager, PrintButton, QueryForm } from '../components/WorkspaceControls.jsx'
import { actionLabel, changeLabel, label } from './audit-labels.js'
import { formatDate } from '../workspace-utils.js'

export function AuditTable({ rows }) {
  if (!rows.length) return <p>No records found.</p>
  return <ol className="audit-history">
    {rows.map((row) => <li key={row.id}>
      <time dateTime={row.createdAt}>{formatDate(row.createdAt)}</time>
      <div>
        <strong>{actionLabel(row.action)}</strong>
        <p>{row.subjectReference ?? label(row.subjectType)} · {row.actorRole ? label(row.actorRole) : row.actorId ? 'User' : 'System'}</p>
      </div>
      <span>{changeLabel(row.details)}</span>
      <details>
        <summary>Event details</summary>
        <dl>
          <dt>Action</dt><dd>{row.action}</dd>
          <dt>Actor ID</dt><dd>{row.actorId ?? '—'}</dd>
          <dt>Subject</dt><dd>{row.subjectType} · {row.subjectId}</dd>
          {row.details && Object.keys(row.details).length > 0 && <>
            <dt>Changes</dt><dd><pre>{JSON.stringify(row.details, null, 2)}</pre></dd>
          </>}
        </dl>
      </details>
    </li>)}
  </ol>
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
