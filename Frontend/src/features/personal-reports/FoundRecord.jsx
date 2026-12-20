import { activityDate } from '../activity/activityRoutes.js'
import { RecordDates, RecordFacts, RecordHeader, RecordPhotos } from '../activity/RecordSummary.jsx'
import { dispositions, handInMethods } from '../report/reportSubmission.js'

const historyLabels = {
  'found_item.create': 'Report submitted',
  'found_item.edit': 'Description updated',
  'found_item.withdraw': 'Report withdrawn',
  'found_item.direct_receipt': 'Desk intake recorded',
  'found_item.dropoff_confirmed': 'Desk confirmed custody',
  'found_item.dropoff_not_found': 'Desk did not find the drop-off',
}
const classification = { PENDING: 'Pending', CLASSIFIED: 'Classified', UNCERTAIN: 'Uncertain', CORRECTED: 'Corrected by desk' }

export default function FoundRecord({ record }) {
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
    <section aria-label="Found report history">
      <h2>Report history</h2>
      {record.history?.length ? <ol>{record.history.map(({ action, createdAt }, index) => (
        <li key={action + ':' + createdAt + ':' + index}>
          {historyLabels[action] ?? action} · <time dateTime={createdAt}>{activityDate(createdAt)}</time>
        </li>
      ))}</ol> : <p>No history entries were returned for this report.</p>}
    </section>
  </div>
}
