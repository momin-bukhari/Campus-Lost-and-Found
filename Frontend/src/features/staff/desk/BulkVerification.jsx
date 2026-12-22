import AuthenticatedPhoto from '../../../shared/photos/AuthenticatedPhoto.jsx'
import { DeskCommandForm } from '../components/DeskCommand.jsx'
import { field, useDeskCommand } from '../components/desk-command.js'
import { Table } from '../components/WorkspaceControls.jsx'
import { label } from '../audit/audit-labels.js'

export default function BulkVerification({ rows, apiBase, href, onSaved, reload }) {
  const command = useDeskCommand()
  return <DeskCommandForm command={command} reload={reload} label="Verify selected drop-offs" onSubmit={(data) => {
    const selected = new Set(data.getAll('items'))
    const items = rows.filter(({ id }) => selected.has(id)).map(({ id, version }) => ({ itemId: id, expectedVersion: version }))
    if (!items.length) throw new Error('Select at least one drop-off.')
    const outcome = data.get('outcome')
    if (outcome === 'NOT_FOUND' && !data.has('confirmAbsent')) throw new Error('Confirm that the selected items were not found.')
    command.send(apiBase + '/bulk-verify', 'POST', { items, outcome, reason: field(data, 'reason') },
      (results) => onSaved(results.map((result) => ({
        ...result, reference: rows.find(({ id }) => id === result.itemId)?.referenceNumber,
      }))))
  }}>
    <Table headers={['Select', 'Report', 'Found at', 'Age', 'Hand-in']} rows={rows.map((row) => [
      row.id, <label><input type="checkbox" name="items" value={row.id} aria-label={'Select ' + row.referenceNumber} /></label>,
      <a className="desk-report" href={href + '/items/' + row.id}>
        {row.photos?.[0] && <span className="desk-thumb"><AuthenticatedPhoto src={row.photos[0].thumbnailUrl} alt="" /></span>}
        <span>{row.referenceNumber}<small>{row.category?.name ?? 'General'}</small></span>
      </a>, row.foundLocation?.name,
      <span className="desk-age" data-band={row.ageBand}>{Math.floor(row.ageHours)}h · {row.ageBand}</span>, row.handInMethod ? label(row.handInMethod) : '—',
    ])} />
    <label>Outcome <select name="outcome"><option value="PRESENT">Present</option>
      <option value="NOT_FOUND">Not found</option></select></label>
    <label>Reason <textarea name="reason" maxLength={500} /></label>
    <label><input type="checkbox" name="confirmAbsent" /> Confirm absence when marking items not found</label>
  </DeskCommandForm>
}
