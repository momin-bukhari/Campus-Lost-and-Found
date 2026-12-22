import { useState } from 'react'
import { useSession } from '../../../shared/session/session.js'
import { useApiResource } from '../../../shared/api/useApiResource.js'
import Resource from '../components/Resource.jsx'
import { Form, Options } from '../components/WorkspaceForm.jsx'
import Flags from '../components/Flags.jsx'
import { Pager, QueryForm, Table } from '../components/WorkspaceControls.jsx'
import { selected, title } from '../workspace-utils.js'

const statuses = ['ACTIVE', 'RESTRICTED', 'DISABLED']

export default function Accounts({ id }) {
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
    {account.role !== 'SUPER_ADMIN' && account.status !== 'DISABLED' && <Form onSave={async (data, form) => {
      await api('/super/users/' + id + '/password', { method: 'POST', body: { password: data.get('password') } })
      form.reset()
    }} label="Reset password and sign out all sessions">
      <label>New password <input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
    </Form>}
    <h3>Participant flags</h3>
    <Flags flags={account.flagsReceived} resolve={async (flag, data) => {
      await api('/super/flags/' + flag.id + '/resolve', { method: 'POST', body: { reason: data.get('reason') } })
      refresh()
    }} />
  </>}</Resource>

  return <>
    {desks.error && <p role="alert">{desks.error}</p>}
    {desks.response && <details>
      <summary>Create an operator</summary>
      <Form onSave={async (data, form) => {
        await api('/super/operators', { method: 'POST', body: {
          name: data.get('name'), email: data.get('email'), password: data.get('password'), deskIds: selected(form.elements.desks),
        } })
        form.reset()
        refresh()
      }} label="Create operator">
        <label>Name <input name="name" minLength={2} maxLength={80} required /></label>
        <label>Email <input name="email" type="email" maxLength={254} required /></label>
        <label>Initial password <input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
        <label>Assigned desks <Options name="desks" rows={activeDesks} multiple /></label>
      </Form>
    </details>}
    <QueryForm fields={[
      ['q', 'Name or full email'], ['role', 'Role', ['REPORTER', 'DESK_OPERATOR', 'SUPER_ADMIN']],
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
