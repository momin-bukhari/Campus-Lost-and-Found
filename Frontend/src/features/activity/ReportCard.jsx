import Icon from '../../shared/ui/Icon.jsx'
import { activityDate, recordHref, statusLabel, typeLabels, typeTabs } from './activityRoutes.js'

export default function ReportCard({ entry, filters }) {
  const tab = typeTabs[entry.type]
  return <article className="report-card">
    <div className="report-card-icon" aria-hidden="true"><Icon name={entry.type === 'FIND' ? 'box' : 'activity'} /></div>
    <div className="report-card-body">
      <p className="eyebrow">{typeLabels[entry.type]}</p>
      <h2><a href={recordHref(tab, entry.id, filters)}>{entry.referenceNumber} · {entry.title}</a></h2>
      <p><span className="report-status">{statusLabel(tab, entry.status)}</span></p>
      <small>Created <time dateTime={entry.createdAt}>{activityDate(entry.createdAt)}</time></small>
    </div>
  </article>
}
