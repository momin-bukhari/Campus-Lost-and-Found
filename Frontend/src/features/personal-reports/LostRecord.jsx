import { useState } from 'react'
import MatchList from './MatchList.jsx'
import { activityDate } from '../activity/activityRoutes.js'
import { ConfirmRecordAction, RecordError } from '../activity/RecordControls.jsx'
import { RecordDates, RecordFacts, RecordHeader, RecordPhotos } from '../activity/RecordSummary.jsx'
import { useRecordCommand } from '../activity/useRecordCommand.js'
import { useApiResource } from '../../shared/api/useApiResource.js'
import AuthenticatedPhoto from '../../shared/photos/AuthenticatedPhoto.jsx'
import PhotoUpload from '../../shared/photos/PhotoUpload.jsx'
import { usePhotoUploads } from '../../shared/photos/usePhotoUploads.js'
import { useSession } from '../../shared/session/session.js'
import { ItemDescription } from '../report/ReportFields.jsx'
import { areaKey, areaLabel, closeReasons, localMinute, lostActions, lostDraft, lostPatch, lostTransition } from './lost-management.js'

function Areas({ areas }) {
  return <ul>{areas.map((area) => <li key={areaKey(area)}>{areaLabel(area)}{area.note && ' · ' + area.note}</li>)}</ul>
}

function EditAreas({ areas, setAreas, reference, categoryId }) {
  const [choice, setChoice] = useState('')
  const available = [
    ...(reference?.schools ?? []).map((school) => ({ schoolId: school.id, school })),
    ...(reference?.locations ?? []).map((location) => ({ locationId: location.id, location })),
  ]
  const byKey = new Map(available.map((area) => [areaKey(area), area]))
  const editable = reference?.categories.some(({ id }) => id === categoryId) && areas.every((area) => byKey.has(areaKey(area)))
  const options = available.filter((candidate) => !areas.some((area) => areaKey(area) === areaKey(candidate)))

  function addArea() {
    const area = options.find((option) => areaKey(option) === choice)
    if (!area || areas.length >= 20) return
    setAreas([...areas, area])
    setChoice('')
  }

  if (!editable) return <>
    <h3>Loss areas</h3>
    <Areas areas={areas} />
    <p>{reference ? 'The current category or an area is unavailable for selection. These areas will be kept.' : 'Your existing loss areas will be kept while reference options are unavailable.'}</p>
  </>

  return <>
    <h3>Loss areas</h3>
    <ul className="record-area-edit">
      {areas.map((area, index) => <li key={areaKey(area)}>
        <strong>{areaLabel(area)}</strong>
        <label className="field">Area note
          <input value={area.note ?? ''} maxLength={300}
            onChange={(event) => setAreas(areas.map((entry, i) => i === index ? { ...entry, note: event.target.value } : entry))} />
        </label>
        <button type="button" className="text-button" disabled={areas.length === 1}
          aria-label={'Remove area ' + areaLabel(area)} onClick={() => setAreas(areas.filter((entry) => entry !== area))}>Remove area</button>
      </li>)}
    </ul>
    <div className="field">
      <label htmlFor="edit-area-choice">Additional loss area</label>
      <select id="edit-area-choice" value={choice} onChange={(event) => setChoice(event.target.value)}>
        <option value="">Choose an area</option>
        {options.map((area) => <option key={areaKey(area)} value={areaKey(area)}>{areaLabel(area)}</option>)}
      </select>
    </div>
    <button type="button" className="btn secondary" disabled={!options.some((area) => areaKey(area) === choice) || areas.length >= 20}
      onClick={addArea}>Add area</button>
  </>
}

function LostEdit({ record, endpoint, onSaved, reload, cancel }) {
  const [draft, setDraft] = useState(() => lostDraft(record))
  const uploads = usePhotoUploads('lost', 3 - draft.retained.length)
  const reference = useApiResource('/reference')
  const command = useRecordCommand()
  const ready = uploads.photos.every((photo) => photo.staged)
  const patch = ready ? lostPatch(record, draft, uploads.photos.map(({ staged }) => staged)) : null
  const categories = reference.response?.data.categories ?? []
  const historicalCategory = record.category && !categories.some(({ id }) => id === record.category.id)

  function updateField(event) {
    const { name, value } = event.target
    setDraft((previous) => ({ ...previous, [name]: value }))
  }

  function save(event) {
    event.preventDefault()
    if (!patch || command.stale) return
    void command.send(endpoint, 'PATCH', patch, () => onSaved('Lost report updated.'), (error) => {
      if (error.code === 'INVALID_UPLOAD') uploads.markUnavailable()
    })
  }

  return <form className="record-edit" onSubmit={save}>
    <h2>Edit lost report</h2>
    <RecordError command={command} reload={reload} />
    <fieldset disabled={command.busy || command.stale}>
      <label className="field">Category
        <select name="categoryId" value={draft.categoryId} onChange={updateField} disabled={!reference.response} required>
          {historicalCategory && <option value={record.category.id} disabled>{record.category.name} (current)</option>}
          {categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <ItemDescription description={draft.description} onFieldChange={updateField} />
      <label className="field">Private ownership proof
        <textarea name="proofDetail" rows={3} maxLength={300} value={draft.proofDetail} onChange={updateField} />
      </label>
      <label className="field">Approximate loss date and time
        <input type="datetime-local" name="approximateLoss" max={localMinute(new Date())} value={draft.approximateLoss} onChange={updateField} />
      </label>
      <EditAreas areas={draft.areas} setAreas={(areas) => setDraft((previous) => ({ ...previous, areas }))}
        reference={reference.response?.data} categoryId={draft.categoryId} />
      <h3>Attached photos</h3>
      <ul className="record-photos">
        {draft.retained.map((photo) => <li key={photo.id}>
          <AuthenticatedPhoto src={photo.thumbnailUrl} alt={'Attached photo ' + photo.slot} />
          <button type="button" className="text-button" aria-label={'Remove attached photo ' + photo.slot}
            onClick={() => setDraft((previous) => ({ ...previous, retained: previous.retained.filter(({ id }) => id !== photo.id) }))}>Remove</button>
        </li>)}
      </ul>
      {uploads.maxPhotos > 0 ? <PhotoUpload uploads={uploads} label="Add photos" /> : <p>Remove an attached photo to add another.</p>}
      {!ready && <p role="status">Wait for uploads to finish, or retry or remove failed photos.</p>}
      <div className="activity-actions">
        <button type="submit" className="btn" disabled={!patch}>{command.busy ? 'Saving…' : 'Save changes'}</button>
        <button type="button" className="btn secondary" onClick={cancel}>Cancel edit</button>
      </div>
    </fieldset>
  </form>
}

const actionText = {
  close: ['Close report', 'Closing stops new matching for this report.'],
  extend: ['Extend report', 'Extending sets a new expiry from today using the campus reporting policy.'],
  reopen: ['Reopen report', 'Reopening sets a new expiry from today, subject to the campus limit on open reports.'],
}

export default function LostRecord({ record, endpoint, onSaved, reload }) {
  const { user } = useSession()
  const [mode, setMode] = useState(null)
  const [reason, setReason] = useState('')
  const command = useRecordCommand()
  const actions = lostActions(user, record)

  function confirm() {
    const body = lostTransition(record, mode, reason)
    if (!body || !actions.includes(mode) || command.stale) return
    const messages = { close: 'Lost report closed.', extend: 'Lost report extended.', reopen: 'Lost report reopened.' }
    void command.send(endpoint + '/' + mode, 'POST', body, () => onSaved(messages[mode]))
  }

  return <div className="record-content">
    <RecordHeader tab="lost" record={record} title="Lost report" />
    <section aria-label="Lost report details">
      <RecordFacts entries={[
        ['Category', record.category?.name], ['Description', record.description],
        ['Private ownership proof', record.proofDetail],
        ['Approximate loss time', activityDate(record.approximateLoss)],
        ['Expiry', activityDate(record.expiresAt)],
      ]} />
      <RecordDates record={record} />
      <h2>Loss areas</h2>
      <Areas areas={record.areas} />
      <h2>Photos</h2>
      <RecordPhotos photos={record.photos} />
    </section>
    {record.history?.length > 0 && <section aria-label="Lost report history"><h2>Report history</h2><ul>
      {record.history.map((entry, index) => <li key={index}>
        {entry.action.split('.').at(-1).replaceAll('_', ' ')} · {activityDate(entry.createdAt)}
      </li>)}
    </ul></section>}
    {record.status === 'OPEN' && <MatchList endpoint={endpoint} requestId={record.id} />}
    {mode === 'edit' && actions.includes('edit') ? <LostEdit record={record} endpoint={endpoint}
      onSaved={onSaved} reload={reload} cancel={() => setMode(null)} /> : <section aria-label="Lost report actions">
      <h2>Manage lost report</h2>
      <RecordError command={command} reload={reload} />
      {!actions.length && <p>{user.status === 'ACTIVE' ? 'This report has no available actions in its current status.' : 'Your account has read-only access to this report.'}</p>}
      {actionText[mode] && actions.includes(mode) && !command.stale ? (
        <ConfirmRecordAction label={'Confirm ' + mode} busy={command.busy} disabled={mode === 'close' && !reason}
          onConfirm={confirm} onCancel={() => setMode(null)}>
          <p>{actionText[mode][1]}</p>
          {mode === 'close' && <div className="field">
            <label htmlFor="close-reason">Close reason</label>
            <select id="close-reason" value={reason} onChange={(event) => setReason(event.target.value)} disabled={command.busy}>
              <option value="">Choose a reason</option>
              {Object.entries(closeReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>}
        </ConfirmRecordAction>
      ) : !command.stale && <div className="activity-actions">
        {actions.map((action) => <button type="button" key={action} className="btn secondary" disabled={command.busy}
          onClick={() => setMode(action)}>{action === 'edit' ? 'Edit report' : actionText[action][0]}</button>)}
      </div>}
    </section>}
  </div>
}
