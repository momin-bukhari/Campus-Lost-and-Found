import { activityDate, statusLabel } from '../activity/activityRoutes.js'
import { RecordFacts, RecordHeader } from '../activity/RecordSummary.jsx'

export default function ClaimRecord({ record }) {
  const item = record.foundItem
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
  </div>
}
