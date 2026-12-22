import { useState } from 'react'
import AuthenticatedPhoto from '../../../shared/photos/AuthenticatedPhoto.jsx'
import { DeskCommandForm } from '../components/DeskCommand.jsx'
import { field, useDeskCommand } from '../components/desk-command.js'
import Resource from '../components/Resource.jsx'
import { QueryForm } from '../components/WorkspaceControls.jsx'

function MergeSelection({ row, duplicate, endpoint, onSaved, reload }) {
  const command = useDeskCommand()
  const compatible = row.desk?.id === duplicate.desk?.id && !['WITHDRAWN', 'COLLECTED'].includes(duplicate.status)
    && (duplicate.status !== 'HELD_AT_DESK' || row.status === 'HELD_AT_DESK')
  if (!compatible) return <p>These reports cannot be merged in their current custody states.</p>
  return <>
    <p>Keep {row.referenceNumber} and withdraw {duplicate.referenceNumber} as a duplicate. Active claims on the duplicate will close.</p>
    <DeskCommandForm command={command} reload={reload} label="Merge duplicate" onSubmit={(data) => {
      const photoIds = data.getAll('photoIds')
      if (!photoIds.length || photoIds.length > 5) throw new Error('Select one to five photos.')
      command.send(endpoint + '/merge', 'POST', {
        duplicateId: duplicate.id, expectedVersion: row.version, duplicateExpectedVersion: duplicate.version,
        reason: field(data, 'reason'), photoIds,
      }, () => onSaved('Duplicate merged.'))
    }}>
      {[row, duplicate].map((item) => <section key={item.id}>
        <h4>{item.referenceNumber} photos</h4>
        <ul className="record-photos">{item.photos.map((photo) => <li key={photo.id}>
          <AuthenticatedPhoto src={photo.thumbnailUrl} alt={item.referenceNumber + ' photo ' + photo.slot} />
          <label className="staff-check"><input type="checkbox" name="photoIds" value={photo.id} defaultChecked={item.id === row.id} />
            Keep photo {photo.slot}
          </label>
        </li>)}</ul>
      </section>)}
      <label>Reason <textarea name="reason" maxLength={500} required /></label>
      <label className="staff-check"><input type="checkbox" required /> Confirm which report stays active</label>
    </DeskCommandForm>
  </>
}

export default function MergeItems({ apiBase, row, endpoint, onSaved, reload }) {
  const [reference, setReference] = useState('')
  return <>
    <QueryForm fields={[[ 'reference', 'Duplicate found report reference' ]]}
      onSearch={(query) => setReference(query.reference ?? '')} />
    {reference && <Resource path={apiBase + '/items?' + new URLSearchParams({ reference })}>{(rows) => {
      const duplicate = rows.find((item) => item.id !== row.id)
      return duplicate ? <MergeSelection key={duplicate.id} row={row} duplicate={duplicate} endpoint={endpoint}
        onSaved={onSaved} reload={reload} /> : <p>No matching duplicate is available at this desk.</p>
    }}</Resource>}
  </>
}
