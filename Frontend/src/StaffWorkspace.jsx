import { useState } from 'react'
import { useSession } from './session.js'
import { useApiResource } from './useApiResource.js'
import './StaffWorkspace.css'

const referenceKinds = ['desks', 'locations', 'schools', 'categories']
const recordKinds = ['items', 'lost-requests', 'handovers']
const statuses = ['ACTIVE', 'RESTRICTED', 'DISABLED']
const labels = {
  visibilityDays: 'Listing lifetime (days)', requestDays: 'Lost request lifetime (days)',
  reminderDays: 'Reminder lead (days)', pendingWarningHours: 'Pending warning (hours)',
  pendingUrgentHours: 'Pending urgent alert (hours)', maxOpenLosses: 'Open requests per reporter',
  maxDailyFinds: 'Daily finds per reporter', maxActiveClaims: 'Active claims per reporter',
  confidenceThreshold: 'Classification confidence threshold',
}
const title = (value) => String(value).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ').replace(/^./, (char) => char.toUpperCase())
const formatDate = (value) => value ? new Date(value).toLocaleString() : '—'
const selected = (field) => Array.from(field.selectedOptions, (option) => option.value)
const itemLink = (base, kind, id) => base + '/' + kind + '/' + id

function Tabs({ children }) {
  return <nav className="staff-tabs" aria-label="Workspace sections">{children}</nav>
}

function PrintButton({ children = 'Print' }) {
  return <button type="button" className="staff-print-control" onClick={() => window.print()}>{children}</button>
}

function Resource({ path, children, revision = 0 }) {
  const separator = path.includes('?') ? '&' : '?'
  const { response, error } = useApiResource(path + (revision ? separator + '_refresh=' + revision : ''))
  if (error) return <p role="alert" className="form-notice">{error}</p>
  return response ? children(response.data, response.pageInfo) : <p role="status">Loading…</p>
}

function Form({ onSave, children, label = 'Save' }) {
  const { user } = useSession()
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState(null)

  async function submit(event) {
    event.preventDefault()
    const form = event.currentTarget
    setBusy(true)
    setFeedback(null)
    try {
      await onSave(new FormData(form), form)
      setFeedback({ message: 'Saved.' })
    } catch (error) {
      setFeedback({ message: error.message, error: true })
    } finally {
      setBusy(false)
    }
  }

  return <form className="staff-form" onSubmit={submit}>
    <fieldset disabled={busy || user.status !== 'ACTIVE'}>
      {children}
      <button type="submit">{busy ? 'Saving…' : label}</button>
    </fieldset>
    {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
  </form>
}

function Options({ rows, empty, multiple = false, name, value }) {
  return <select name={name} multiple={multiple} defaultValue={value ?? (multiple ? [] : '')} required={!multiple && !empty}>
    {empty && <option value="">{empty}</option>}
    {rows.map((row) => <option key={row.id} value={row.id}>{row.name}{row.isActive === false ? ' (inactive)' : ''}</option>)}
  </select>
}

function ReferenceForm({ kind, row, schools, locations, save }) {
  const desk = kind === 'desks'
  return <Form onSave={(data, form) => save({
    name: data.get('name'),
    isActive: data.has('isActive'),
    ...(['desks', 'schools'].includes(kind) && data.get('code') ? { code: data.get('code') } : {}),
    ...(['desks', 'locations'].includes(kind) ? { schoolId: data.get('schoolId') || null } : {}),
    ...(kind === 'categories' ? { icon: data.get('icon') || null } : {}),
    ...(desk ? { locationId: data.get('locationId'), serviceLocationIds: selected(form.elements.serviceLocations) } : {}),
  }, form)} label={row ? 'Save reference' : 'Create reference'}>
    <label>Name <input name="name" defaultValue={row?.name} minLength={2} maxLength={100} required /></label>
    {['desks', 'schools'].includes(kind) && <label>Code <input name="code" defaultValue={row?.code} maxLength={24} pattern="[A-Za-z0-9]+" /></label>}
    {['desks', 'locations'].includes(kind) && <label>School <Options rows={schools} name="schoolId" empty="Shared / unaffiliated" value={row?.schoolId} /></label>}
    {kind === 'categories' && <label>Icon <input name="icon" defaultValue={row?.icon ?? ''} maxLength={80} /></label>}
    {desk && <>
      <label>Pickup location <Options rows={locations} name="locationId" value={row?.locationId} /></label>
      <label>Additional service locations <Options rows={locations} name="serviceLocations" multiple value={row?.servedLocations?.map((entry) => entry.locationId)} /></label>
    </>}
    <label className="staff-check"><input name="isActive" type="checkbox" defaultChecked={row?.isActive ?? true} /> Active</label>
  </Form>
}

function ReferencePage({ kind }) {
  const { api } = useSession()
  const [revision, setRevision] = useState(0)
  const schools = useApiResource(['desks', 'locations'].includes(kind) ? '/super/reference/schools' : null)
  const locations = useApiResource(kind === 'desks' ? '/super/reference/locations' : null)
  const lists = {
    schools: schools.response?.data ?? [],
    locations: locations.response?.data ?? [],
  }
  const base = '/super/reference/' + kind
  const lookupError = schools.error || locations.error
  if (lookupError) return <p role="alert">{lookupError}</p>
  if ((['desks', 'locations'].includes(kind) && !schools.response) || (kind === 'desks' && !locations.response)) {
    return <p role="status">Loading reference options…</p>
  }

  async function save(row, body, form) {
    await api(base + (row ? '/' + row.id : ''), { method: row ? 'PATCH' : 'POST', body })
    if (!row) form.reset()
    setRevision((value) => value + 1)
  }

  return <>
    <h2>{title(kind)}</h2>
    <ReferenceForm kind={kind} {...lists} save={(body, form) => save(null, body, form)} />
    <Resource path={base} revision={revision}>{(rows) => rows.map((row) => <details key={row.id}>
      <summary>{row.name}{!row.isActive && ' (inactive)'}</summary>
      {kind === 'desks' && <a href={'/desk/' + row.id}>Open desk workspace</a>}
      <ReferenceForm kind={kind} row={row} {...lists} save={(body) => save(row, body)} />
    </details>)}</Resource>
  </>
}

function Settings() {
  const { api } = useSession()
  const [revision, setRevision] = useState(0)
  return <Resource path="/super/settings" revision={revision}>{(settings) =>
    <Form onSave={async (data) => {
      const body = Object.fromEntries(Object.keys(labels).map((key) => [key, Number(data.get(key))]))
      await api('/super/settings', { method: 'PATCH', body: { ...body, version: settings.version } })
      setRevision((value) => value + 1)
    }}>
      {Object.entries(labels).map(([key, label]) => <label key={key}>{label}
        <input type="number" name={key} required defaultValue={settings[key]} min={key === 'confidenceThreshold' ? 0 : 1}
          max={key === 'confidenceThreshold' ? 1 : undefined} step={key === 'confidenceThreshold' ? 'any' : 1} />
      </label>)}
    </Form>
  }</Resource>
}

function QueryForm({ fields, onSearch, initial = {} }) {
  return <form className="staff-controls" onSubmit={(event) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const query = Object.fromEntries(fields.flatMap(([name, , type]) => {
      const value = data.get(name).trim()
      return value ? [[name, type === 'datetime-local' ? new Date(value).toISOString() : value]] : []
    }))
    onSearch(query)
  }}>
    {fields.map(([name, label, type]) => <label key={name}>{label}
      {Array.isArray(type) ? <select name={name}><option value="">Any</option>{type.map((value) => <option key={value}>{value}</option>)}</select>
        : <input name={name} type={type ?? 'search'} defaultValue={initial[name]} maxLength={254} />}
    </label>)}
    <button>Apply filters</button>
  </form>
}

function Pager({ offset, setOffset, full }) {
  return <div className="staff-controls">
    <button type="button" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 25))}>Previous</button>
    <button type="button" disabled={!full} onClick={() => setOffset(offset + 25)}>Next</button>
  </div>
}

function Accounts({ id }) {
  const { api } = useSession()
  const [filters, setFilters] = useState({})
  const [offset, setOffset] = useState(0)
  const [revision, setRevision] = useState(0)
  const desks = useApiResource('/super/reference/desks')
  const activeDesks = (desks.response?.data ?? []).filter(({ isActive }) => isActive)
  const refresh = () => setRevision((value) => value + 1)

  if (id) return <Resource path={'/super/users/' + id} revision={revision}>{(account) => <>
    <h2>{account.name}</h2>
    <p>{account.email} · {title(account.role)} · {title(account.status)}</p>
    {account.role === 'DESK_OPERATOR' && desks.response && <Form onSave={async (_, form) => {
      await api('/super/operators/' + id + '/desks', { method: 'PUT', body: { deskIds: selected(form.elements.desks) } })
      refresh()
    }} label="Update desk assignments">
      <label>Assigned desks <Options name="desks" rows={activeDesks} multiple value={account.deskAssignments.map(({ desk }) => desk.id)} /></label>
    </Form>}
    <Form onSave={async (data) => {
      await api('/super/users/' + id + '/status', { method: 'PATCH', body: { status: data.get('status'), reason: data.get('reason') } })
      refresh()
    }} label="Change account status">
      <label>Status <select name="status" defaultValue={account.status}>{statuses.map((status) => <option key={status}>{status}</option>)}</select></label>
      <label>Reason <input name="reason" maxLength={500} required /></label>
    </Form>
    <Form onSave={() => api('/super/users/' + id + '/send-reset', { method: 'POST' })} label="Email password link" />
    <h3>Participant flags</h3>
    <Flags flags={account.flagsReceived} resolve={async (flag, data) => {
      await api('/super/flags/' + flag.id + '/resolve', { method: 'POST', body: { reason: data.get('reason') } })
      refresh()
    }} />
  </>}</Resource>

  return <>
    {desks.error && <p role="alert">{desks.error}</p>}
    {desks.response && <details>
      <summary>Invite an operator</summary>
      <Form onSave={async (data, form) => {
        await api('/super/operators', { method: 'POST', body: {
          name: data.get('name'), email: data.get('email'), deskIds: selected(form.elements.desks),
        } })
        form.reset()
        refresh()
      }} label="Send invitation">
        <label>Name <input name="name" minLength={2} maxLength={80} required /></label>
        <label>Email <input name="email" type="email" maxLength={254} required /></label>
        <label>Assigned desks <Options name="desks" rows={activeDesks} multiple /></label>
      </Form>
    </details>}
    <QueryForm fields={[
      ['q', 'Name or email'], ['role', 'Role', ['REPORTER', 'DESK_OPERATOR', 'SUPER_ADMIN']],
      ['status', 'Status', statuses], ['flagged', 'Has unresolved flags', ['true', 'false']],
    ]} onSearch={(values) => { setFilters(values); setOffset(0) }} />
    <Resource path={'/super/users?' + new URLSearchParams({ ...filters, offset })} revision={revision}>{(rows) => <>
      <Table headers={['Name', 'Email', 'Role', 'Status']} rows={rows.map((row) => [
        row.id, <a href={'/setup/accounts/' + row.id}>{row.name}</a>, row.email, title(row.role), title(row.status),
      ])} />
      <Pager offset={offset} setOffset={setOffset} full={rows.length === 25} />
    </>}</Resource>
  </>
}

function Flags({ flags, resolve }) {
  return flags.length ? <ul>{flags.map((flag) => <li key={flag.id}>
    {flag.reason} · {formatDate(flag.createdAt)}
    {flag.resolvedAt ? <p>Resolved {formatDate(flag.resolvedAt)} · {flag.resolution}</p> : resolve &&
      <Form label="Resolve flag" onSave={(data) => resolve(flag, data)}>
        <label>Resolution <input name="reason" maxLength={500} required /></label>
      </Form>}
  </li>)}</ul> : <p>No flags.</p>
}

function Csv({ path, filename }) {
  const { api } = useSession()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function download() {
    setBusy(true)
    setError('')
    try {
      const blob = await api(path, { format: 'blob' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename + '.csv'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  return <><button type="button" disabled={busy} onClick={download}>{busy ? 'Preparing…' : 'Download CSV'}</button>
    {error && <p role="alert">{error}</p>}</>
}

function Table({ headers, rows }) {
  if (!rows.length) return <p>No records found.</p>
  return <div className="staff-table"><table>
    <thead><tr>{headers.map((heading) => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
    <tbody>{rows.map(([id, ...cells]) => <tr key={id}>{cells.map((cell, index) => <td key={headers[index]}>{cell ?? '—'}</td>)}</tr>)}</tbody>
  </table></div>
}

function AuditTable({ rows }) {
  return <Table headers={['Time', 'Action', 'Actor', 'Subject', 'Changes']} rows={rows.map((row) => [
    row.id, formatDate(row.createdAt), row.action, row.actorId, row.subjectType + ' · ' + row.subjectId,
    row.details && Object.keys(row.details).length > 0 ? <details><summary>View changes</summary><pre>{JSON.stringify(row.details, null, 2)}</pre></details> : '—',
  ])} />
}

function AuditPage({ apiBase }) {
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

function RecordTable({ kind, rows, href }) {
  const receipt = kind === 'handovers'
  return <Table headers={['Record', 'Category', receipt ? 'Recipient' : 'Status', 'Date']}
    rows={rows.map((row) => [
      row.id,
      <a href={itemLink(href, kind, row.id)}>{row.referenceNumber ?? row.foundItem?.referenceNumber ?? row.id}</a>,
      (row.category ?? row.foundItem?.category)?.name ?? 'General',
      receipt ? row.recipientName : title(row.status),
      formatDate(row.createdAt ?? row.handedOverAt),
    ])} />
}

function Records({ apiBase, href, kind }) {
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

function DeskPerson({ id, apiBase, href }) {
  const { api } = useSession()
  const [revision, setRevision] = useState(0)
  const [offset, setOffset] = useState(0)
  const endpoint = apiBase + '/people/' + id
  return <Resource path={endpoint + '?offset=' + offset} revision={revision}>{(profile) => <>
    <h2>{profile.name}</h2>
    <Counters counts={profile.counts} />
    <Form label="File participant flag" onSave={async (data, form) => {
      await api(endpoint + '/flags', { method: 'POST', body: { reason: data.get('reason') } })
      form.reset()
      setRevision((value) => value + 1)
    }}>
      <label>Reason <input name="reason" required maxLength={500} /></label>
    </Form>
    <h3>Flags at this desk</h3>
    <Flags flags={profile.flags} />
    {recordKinds.map((kind) => <section key={kind}><h3>{title(kind)}</h3>
      <RecordTable kind={kind} rows={profile[kind]} href={href} />
    </section>)}
    <h3>Claims</h3>
    <Table headers={['Item', 'Status', 'Date']} rows={profile.claims.map((row) => [
      row.id, <a href={href + '/items/' + row.foundItem.id}>{row.foundItem.referenceNumber}</a>,
      title(row.status), formatDate(row.createdAt),
    ])} />
    <Pager offset={offset} setOffset={setOffset} full={[...recordKinds, 'flags', 'claims'].some((kind) => profile[kind].length === 25)} />
  </>}</Resource>
}

function Counters({ counts }) {
  return <dl className="staff-counters">{Object.entries(counts).map(([name, value]) =>
    <div key={name}><dt>{title(name)}</dt><dd>{value}</dd></div>)}</dl>
}

function Dashboard({ apiBase, href }) {
  return <Resource path={apiBase + '/dashboard'}>{(data) => <>
    <Counters counts={data.counts} />
    <h2>Pending drop-offs</h2>
    {data.oldestPendingHours !== null && <p>Oldest report · {Math.floor(data.oldestPendingHours)} hours</p>}
    <RecordTable kind="items" rows={data.pendingPreview} href={href} />
    <p><a href={href + '/dropoffs'}>Open pending queue</a></p>
    <h2>Today’s activity</h2>
    <Counters counts={data.outcomes} />
    <div className="staff-chart" aria-label="Hourly audit activity, campus time">
      {data.hourly.map((count, hour) => <div key={hour} title={`${hour}:00 · ${count} events`}>
        <span>{count}</span><meter min={0} max={Math.max(1, ...data.hourly)} value={count} aria-label={hour + ':00'} />
        <small>{String(hour).padStart(2, '0')}</small>
      </div>)}
    </div>
    <h2>Recent history</h2>
    <AuditTable rows={data.recent} />
  </>}</Resource>
}

function Inventory({ apiBase, href, pending }) {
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

function RecordDetail({ apiBase, kind, id, href }) {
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

function Setup({ parts }) {
  const [, section, id, record] = parts
  return <>
    <h1>Campus setup</h1>
    <Tabs>
      <a href="/setup">Reference data</a><a href="/setup/accounts">Accounts</a><a href="/setup/settings">Settings</a>
      <a href="/setup/records">Campus records</a><a href="/setup/audit">Audit</a>
    </Tabs>
    {(!section || section === 'reference') && <>
      <Tabs>{referenceKinds.map((kind) => <a key={kind} href={'/setup/reference/' + kind}>{title(kind)}</a>)}</Tabs>
      {(!id || referenceKinds.includes(id)) && <ReferencePage key={id ?? 'desks'} kind={id ?? 'desks'} />}
    </>}
    {section === 'accounts' && <Accounts id={id} />}
    {section === 'settings' && <Settings />}
    {section === 'audit' && <AuditPage apiBase="/super" />}
    {section === 'records' && (record ? <RecordDetail apiBase="/super" kind={id} id={record} href="/setup/records" />
      : <Records apiBase="/super" href="/setup/records" kind={id} />)}
  </>
}

function Desk({ parts }) {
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
      {section === 'items' && !id && <Inventory apiBase={apiBase} href={href} />}
      {section === 'records' && <Records apiBase={apiBase} href={href} />}
      {['lost-requests', 'handovers'].includes(section) && !id && <Records apiBase={apiBase} href={href} kind={section} />}
      {recordKinds.includes(section) && id && <RecordDetail apiBase={apiBase} kind={section} id={id} href={href} />}
    </>}
  </>
}

export default function StaffWorkspace({ path }) {
  const { user, restoring } = useSession()
  const parts = path.split('/').slice(1)
  const setup = parts[0] === 'setup'
  if (restoring) return <p role="status">Checking session…</p>
  if (!user) return <p><a href="/sign-in">Sign in to continue</a></p>
  if (user.role === 'REPORTER' || (setup && user.role !== 'SUPER_ADMIN')) return <p>Access denied.</p>
  return <div className="staff-workspace">
    {user.status !== 'ACTIVE' && <p role="status">Your account has read-only access.</p>}
    {setup ? <Setup parts={parts} /> : <Desk parts={parts} />}
  </div>
}
