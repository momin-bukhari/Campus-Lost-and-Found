import { useState } from 'react'
import Resource from '../components/Resource.jsx'
import Csv from '../components/Csv.jsx'
import { Pager, PrintButton, QueryForm } from '../components/WorkspaceControls.jsx'
import RecordTable from './RecordTable.jsx'
import { recordKinds, title } from '../workspace-utils.js'

export default function Records({ apiBase, href, kind }) {
  const [filters, setFilters] = useState({})
  const [offset, setOffset] = useState(0)
  const endpoint = apiBase === '/super' ? '/records' : '/search'
  const query = new URLSearchParams({ ...filters, offset, ...(kind ? { kind } : {}) })
  return <>
    <QueryForm fields={kind === 'handovers' ? [
      ['q', 'Item reference, tag or recipient'], ['from', 'From', 'datetime-local'], ['to', 'To', 'datetime-local'],
    ] : [['q', 'Reference, physical tag, person or keyword']]}
      onSearch={(values) => { setFilters(values); setOffset(0) }} />
    {kind === 'handovers' && <div className="staff-controls">
      <Csv path={apiBase + '/export?' + new URLSearchParams({
        dataset: 'handovers', ...(filters.from ? { from: filters.from } : {}), ...(filters.to ? { to: filters.to } : {}),
        ...(filters.q ? { q: filters.q } : {}),
      })} filename="handovers" />
      <PrintButton />
    </div>}
    <Resource path={apiBase + endpoint + '?' + query}>{(groups) => <>
      {(kind ? [kind] : recordKinds).map((section) => <section key={section}>
        {!kind && <h3>{title(section)}</h3>}
        <RecordTable kind={section} rows={groups[section]} href={href} />
      </section>)}
      {groups.people.length > 0 && <section><h3>People</h3><ul>{groups.people.map((person) =>
        <li key={person.id}><a href={href + '/people/' + person.id}>{person.name}</a></li>)}</ul></section>}
      <Pager offset={offset} setOffset={setOffset} full={Object.values(groups).some((rows) => rows.length === 25)} />
    </>}</Resource>
  </>
}
