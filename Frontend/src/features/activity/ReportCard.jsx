import Icon from '../../shared/ui/Icon.jsx'

const reportStatuses = {
  OPEN: { label: 'Open', tone: 'open' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },
  CLOSED_FOUND: { label: 'Found', tone: 'resolved' },
  CLOSED_NOT_NEEDED: { label: 'Closed', tone: 'neutral' },
  CLOSED_COLLECTED: { label: 'Collected', tone: 'resolved' },
}

export default function ReportCard({ report, unavailableMessage, detailsHref }) {
  const status = reportStatuses[report?.status] ?? { label: 'Unavailable', tone: 'neutral' }

  return (
    <article className="report-card">
      <div className="report-card-icon" aria-hidden="true">
        <Icon name={report ? 'search' : 'activity'} size={25} />
        {report && <span>Lost</span>}
      </div>
      <div className="report-card-body">
        <span className={`report-status ${status.tone}`}>{status.label}</span>
        <h2>{report ? report.category?.name ?? 'Lost item report' : 'Sign in to view your activity'}</h2>
        <p>{report ? report.description : unavailableMessage}</p>
        {report && (
          <small>
            {report.referenceNumber} · Updated{' '}
            <time dateTime={report.updatedAt}>{new Date(report.updatedAt).toLocaleDateString()}</time>
          </small>
        )}
      </div>
      {!report && <a className="text-link" href="/sign-in?next=%2Factivity">Sign in <Icon name="arrow" size={16} /></a>}
      {report && detailsHref && (
        <a className="text-link" href={detailsHref} aria-label={`View report ${report.referenceNumber}`}>
          View details <Icon name="arrow" size={16} />
        </a>
      )}
    </article>
  )
}
