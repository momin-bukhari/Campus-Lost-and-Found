import { useState } from 'react'
import SightingControls from '../catalogue/SightingControls.jsx'
import { activityDate } from '../activity/activityRoutes.js'
import { ConfirmRecordAction, RecordError } from '../activity/RecordControls.jsx'
import { RecordDates, RecordFacts, RecordHeader, RecordPhotos } from '../activity/RecordSummary.jsx'
import { useRecordCommand } from '../activity/useRecordCommand.js'
import { useSession } from '../../shared/session/session.js'
import { ItemDescription } from '../report/ReportFields.jsx'
import { dispositions, handInMethods } from '../report/reportSubmission.js'
import { foundActions, foundPatch, foundWithdrawal } from './found-management.js'

const historyLabels = {
  'found_item.create': 'Report submitted',
  'found_item.edit': 'Description updated',
  'found_item.withdraw': 'Report withdrawn',
  'found_item.direct_receipt': 'Desk intake recorded',
  'found_item.dropoff_confirmed': 'Desk confirmed custody',
  'found_item.dropoff_not_found': 'Desk did not find the drop-off',
}
const classification = { PENDING: 'Pending', CLASSIFIED: 'Classified', UNCERTAIN: 'Uncertain', CORRECTED: 'Corrected by desk' }

export default function FoundRecord({ record, endpoint, onSaved, reload }) {
  const { user } = useSession()
  const [mode, setMode] = useState(null)
  const [description, setDescription] = useState(record.description ?? '')
  const command = useRecordCommand()
  const actions = foundActions(user, record)
  const patch = foundPatch(record, description)

  function edit(event) {
    event.preventDefault()
    if (!patch || command.stale || !actions.includes('EDIT')) return
    void command.send(endpoint, 'PATCH', patch, () => onSaved('Found report updated.'))
  }

  function withdraw() {
    if (command.stale || !actions.includes('WITHDRAW')) return
    void command.send(endpoint + '/withdraw', 'POST', foundWithdrawal(record), () => onSaved('Found report withdrawn.'))
  }

  return <div className="record-content">
    <RecordHeader tab="found" record={record} title="Found report" />
    <section aria-label="Found report details">
      <RecordFacts entries={[
        ['Category', record.category?.name ?? 'General'], ['Classification', classification[record.classificationStatus]],
        ['Original found location', record.foundLocation?.name], ['Found date and time', activityDate(record.foundAt)],
        ['Description', record.description], ['Location note', record.locationNote],
        ['Reporting disposition', dispositions[record.disposition]], ['Custody desk', record.desk?.name],
        ['Hand-in method', handInMethods[record.handInMethod]], ['Verified at', activityDate(record.verifiedAt)],
        ['Listing expiry', activityDate(record.visibleUntil)],
      ]} />
      <RecordDates record={record} />
      {record.listingExpired && <p>The public listing has expired.</p>}
      <h2>Photos</h2>
      <RecordPhotos photos={record.photos} />
    </section>
    <SightingControls item={record} reload={reload} onSaved={onSaved} />
    <section aria-label="Found report history">
      <h2>Report history</h2>
      {record.history?.length ? <ol>{record.history.map(({ action, createdAt }, index) => (
        <li key={action + ':' + createdAt + ':' + index}>
          {historyLabels[action] ?? action} · <time dateTime={createdAt}>{activityDate(createdAt)}</time>
        </li>
      ))}</ol> : <p>No history entries were returned for this report.</p>}
    </section>
    <section aria-label="Found report actions">
      <h2>Manage found report</h2>
      <RecordError command={command} reload={reload} />
      {!actions.length && <p>{user.status === 'ACTIVE' ? 'This report is no longer eligible for editing or withdrawal.' : 'Your account has read-only access to this report.'}</p>}
      {mode === 'edit' && actions.includes('EDIT') ? <form className="record-edit" onSubmit={edit}>
        <fieldset disabled={command.busy || command.stale}>
          <ItemDescription description={description} onFieldChange={(event) => setDescription(event.target.value)} />
          <div className="activity-actions">
            <button type="submit" className="btn" disabled={!patch}>Save changes</button>
            <button type="button" className="btn secondary" onClick={() => setMode(null)}>Cancel edit</button>
          </div>
        </fieldset>
      </form> : mode === 'withdraw' && actions.includes('WITHDRAW') && !command.stale ? (
        <ConfirmRecordAction label="Confirm withdrawal" busy={command.busy} onConfirm={withdraw} onCancel={() => setMode(null)}>
          <p>Withdraw this report? Its public listing will end, and the report will stay in your activity.</p>
        </ConfirmRecordAction>
      ) : !command.stale && <div className="activity-actions">
        {actions.includes('EDIT') && <button type="button" className="btn secondary"
          onClick={() => { setDescription(record.description ?? ''); setMode('edit') }}>Edit description</button>}
        {actions.includes('WITHDRAW') && <button type="button" className="btn secondary" onClick={() => setMode('withdraw')}>Withdraw report</button>}
      </div>}
    </section>
  </div>
}
