import { activityDate } from '../activity/activityRoutes.js'
import { RecordDates, RecordFacts, RecordHeader, RecordPhotos } from '../activity/RecordSummary.jsx'
import { areaKey, areaLabel } from './lost-management.js'

function Areas({ areas }) {
  return <ul>{areas.map((area) => <li key={areaKey(area)}>{areaLabel(area)}{area.note && ' · ' + area.note}</li>)}</ul>
}

export default function LostRecord({ record }) {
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
  </div>
}
