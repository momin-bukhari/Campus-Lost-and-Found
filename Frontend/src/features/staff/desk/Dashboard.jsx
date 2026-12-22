import Resource from '../components/Resource.jsx'
import RecordTable from '../records/RecordTable.jsx'
import { AuditTable } from '../audit/AuditPage.jsx'
import Counters from './Counters.jsx'

export default function Dashboard({ apiBase, href }) {
  return <Resource path={apiBase + '/dashboard'}>{(data) => <>
    <Counters counts={data.counts} />
    <div className="staff-controls"><a href={href + '/items/new'}>Register found item</a>
      <a href={href + '/losses/new'}>File lost report</a><a href={href + '/claims'}>Review claims</a>
      <a href={href + '/handovers/new'}>Record pickup</a>
    </div>
    <h2>Pending drop-offs</h2>
    {data.oldestPendingHours !== null && <p>Oldest report · {Math.floor(data.oldestPendingHours)} hours</p>}
    <RecordTable kind="items" rows={data.pendingPreview} href={href} />
    <p><a href={href + '/dropoffs'}>Open pending queue</a></p>
    <h2>Today’s activity</h2>
    <Counters counts={data.outcomes} />
    <div className="staff-chart" aria-label="Hourly audit activity, campus time">
      {data.hourly.map((count, hour) => <div key={hour} title={`${hour}:00 · ${count} events`}>
        <span>{count}</span><meter min={0} max={Math.max(1, ...data.hourly)} value={count} aria-label={hour + ':00'} />
        <small>{String(hour).padStart(2, '0')}</small>
      </div>)}
    </div>
    <h2>Recent history</h2>
    <AuditTable rows={data.recent} />
  </>}</Resource>
}
