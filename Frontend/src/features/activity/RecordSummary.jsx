import AuthenticatedPhoto from '../../shared/photos/AuthenticatedPhoto.jsx'
import { activityDate, statusLabel } from './activityRoutes.js'

export function RecordHeader({ tab, record, title }) {
  return <header className="page-title">
    <h1>{title}</h1>
    {record.referenceNumber && <p>{record.referenceNumber}</p>}
    <p>Status: <strong>{statusLabel(tab, record.status)}</strong></p>
  </header>
}

export function RecordFacts({ entries }) {
  return <dl className="record-facts">
    {entries.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? 'Not provided'}</dd></div>)}
  </dl>
}

export function RecordDates({ record }) {
  return <RecordFacts entries={[
    ['Created', activityDate(record.createdAt)], ['Last updated', activityDate(record.updatedAt)],
  ]} />
}

export function RecordPhotos({ photos }) {
  if (!Array.isArray(photos)) return <p>Photo information unavailable.</p>
  if (!photos.length) return <p>No photos attached.</p>

  return <ul className="record-photos" aria-label="Report photos">
    {photos.map((photo, index) => <li key={photo.id}>
      <AuthenticatedPhoto src={photo.thumbnailUrl} alt={'Report photo ' + (index + 1)} />
    </li>)}
  </ul>
}
