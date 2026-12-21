import { useState } from 'react'
import { activityDate, statusLabel } from '../activity/activityRoutes.js'
import { ConfirmRecordAction, RecordError } from '../activity/RecordControls.jsx'
import { RecordFacts, RecordHeader } from '../activity/RecordSummary.jsx'
import { useRecordCommand } from '../activity/useRecordCommand.js'
import { useSession } from '../../shared/session/session.js'
import { canWithdrawClaim, claimWithdrawal } from './claimManagement.js'

export default function ClaimRecord({ record, endpoint, onSaved, reload }) {
  const { user } = useSession()
  const [confirm, setConfirm] = useState(false)
  const command = useRecordCommand()
  const allowed = canWithdrawClaim(user, record)
  const item = record.foundItem

  function withdraw() {
    if (!allowed || command.stale) return
    void command.send(endpoint + '/withdraw', 'POST', claimWithdrawal(record), () => onSaved('Claim withdrawn.'))
  }

  return <div className="record-content">
    <RecordHeader tab="claims" record={record} title="Claim details" />
    <section aria-label="Claim information">
      <RecordFacts entries={[
        ['Associated item category', item?.category?.name ?? 'General'],
        ['Item status', item ? statusLabel('found', item.status) : 'Item unavailable'],
        ['Custody desk', item?.desk?.name], ['Submitted', activityDate(record.createdAt)],
        ['Your private ownership proof', record.proof],
      ]} />
    </section>
    <section aria-label="Claim actions">
      <h2>Manage claim</h2>
      <RecordError command={command} reload={reload} />
      {!allowed && <p>{user.status === 'ACTIVE' ? 'Only active claims can be withdrawn.' : 'Your account has read-only access to this claim.'}</p>}
      {allowed && !command.stale && (confirm ? (
        <ConfirmRecordAction label="Confirm withdrawal" busy={command.busy} onConfirm={withdraw} onCancel={() => setConfirm(false)}>
          <p>Withdraw this claim? It will stay in your claim history as withdrawn.</p>
        </ConfirmRecordAction>
      ) : <button type="button" className="btn secondary" onClick={() => setConfirm(true)}>Withdraw claim</button>)}
    </section>
  </div>
}
