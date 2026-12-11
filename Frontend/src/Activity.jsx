import ReportCard from './ReportCard.jsx'
import './Activity.css'

const tabs = [
  { value: 'all', label: 'All activity', message: 'Personal reports and claims are unavailable without a connected account.' },
  { value: 'reports', label: 'My reports', message: 'Your lost-item reports will appear here once sign-in and report data are connected.' },
  { value: 'claims', label: 'My claims', message: 'Claim history is unavailable until account and claims services are connected.' },
]

function ReportList({ reports, unavailableMessage }) {
  return (
    <section className="report-list" aria-label="Activity list">
      {reports === undefined ? (
        <ReportCard unavailableMessage={unavailableMessage} />
      ) : reports.length > 0 ? (
        reports.map((report) => <ReportCard key={report.id} report={report} />)
      ) : (
        <p className="report-list-empty">No lost reports to display.</p>
      )}
    </section>
  )
}

export default function Activity() {
  const requestedTab = new URLSearchParams(window.location.search).get('tab')
  const activeTab = tabs.find(({ value }) => value === requestedTab) ?? tabs[0]

  return (
    <>
      <header className="page-title">
        <span className="eyebrow">Your account</span>
        <h1>Reports &amp; claims</h1>
        <p>Follow your activity from report to return.</p>
      </header>
      <nav className="activity-tabs" aria-label="Activity views">
        {tabs.map(({ value, label }) => (
          <a
            key={value}
            href={value === 'all' ? '/activity' : `/activity?tab=${value}`}
            aria-current={value === activeTab.value ? 'page' : undefined}
          >
            {label}
          </a>
        ))}
      </nav>
      <ReportList unavailableMessage={activeTab.message} />
    </>
  )
}
