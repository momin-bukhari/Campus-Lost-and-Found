import { useState } from 'react'
import { useSession } from '../../../shared/session/session.js'
import { useApiResource } from '../../../shared/api/useApiResource.js'
import Resource from '../components/Resource.jsx'
import { Form, Options } from '../components/WorkspaceForm.jsx'
import { selected, title } from '../workspace-utils.js'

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

export default function ReferencePage({ kind }) {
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
