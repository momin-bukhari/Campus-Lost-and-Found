import Icon from '../../../shared/ui/Icon.jsx'
import AuthenticatedPhoto from '../../../shared/photos/AuthenticatedPhoto.jsx'
import Resource from '../components/Resource.jsx'
import { AuditTable } from '../audit/AuditPage.jsx'
import { actionLabel } from '../audit/audit-labels.js'

function Metrics({ counts, href }) {
  const metrics = [
    ['dropoffs', 'inbox', 'Pending drop-offs', counts.pending, counts.urgent + ' urgent · ' + counts.warning + ' warning'],
    ['items', 'box', 'Items in custody', counts.inventory, 'Held at this desk'],
    ['claims', 'shield', 'Active claims', counts.activeClaims, counts.contested + (counts.contested === 1 ? ' contested item' : ' contested items')],
    ['handovers', 'handover', 'Awaiting pickup', counts.awaitingCollection, 'Items with active claims'],
  ]
  return <div className="desk-metrics">
    {metrics.map(([path, icon, label, value, note]) =>
      <a key={path} href={href + '/' + path}>
        <span><Icon name={icon} size={18} />{label}</span>
        <strong>{value}</strong><small>{note}</small>
      </a>)}
  </div>
}

function PendingQueue({ data, href }) {
  return <section className="desk-queue">
    <header>
      <div>
        <div className="eyebrow">Custody verification</div>
        <h2>Pending drop-offs</h2>
      </div>
      <a href={href + '/dropoffs'}>View queue <Icon name="arrow" size={16} /></a>
    </header>
    {data.pendingPreview.length === 0
      ? <p className="desk-empty"><Icon name="check" />All drop-offs have been reviewed.</p>
      : <div>
        {data.pendingPreview.map((item) =>
          <a className="desk-row" key={item.id} href={href + '/items/' + item.id}>
            <span className="desk-thumb">{item.photos?.[0]
              ? <AuthenticatedPhoto src={item.photos[0].thumbnailUrl} alt="" />
              : <Icon name="box" />}</span>
            <span>
              <strong>{item.safeDisplayText || item.category?.name || 'General item'}</strong>
              <small>{item.referenceNumber} · {item.foundLocation?.name}</small>
            </span>
            <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString('en-GB', {
              day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Karachi',
            })}</time>
            <Icon name="arrow" size={17} />
          </a>)}
      </div>}
    {data.oldestPendingHours !== null && <small>Oldest report · {Math.floor(data.oldestPendingHours)}h ago</small>}
  </section>
}

function ActivityChart({ hourly, outcomes }) {
  const total = hourly.reduce((sum, count) => sum + count, 0)
  const peak = Math.max(1, ...hourly)
  return <section className="desk-activity">
    <div>
      <div className="eyebrow">Today at the desk</div>
      <h2>{total} {total === 1 ? 'action' : 'actions'} recorded</h2>
    </div>
    <div className="desk-bars" role="list" aria-label="Hourly activity in campus time">
      {hourly.map((count, hour) => {
        const label = hour + ':00 · ' + count + ' events'
        return <div key={hour} role="listitem" aria-label={label} title={label}>
          <i style={{ height: count / peak * 100 + '%' }} className={count === peak ? 'peak' : ''} />
          {hour % 6 === 0 && <small>{hour}:00</small>}
        </div>
      })}
    </div>
    <dl>{Object.entries(outcomes).map(([action, count]) =>
      <div key={action}><dt>{actionLabel(action)}</dt><dd>{count}</dd></div>)}</dl>
  </section>
}

export default function Dashboard({ apiBase, href }) {
  return <Resource path={apiBase + '/dashboard'}>{(data) => <>
    <Metrics counts={data.counts} href={href} />
    <div className="desk-grid">
      <div>
        <PendingQueue data={data} href={href} />
        <div className="desk-summary">
          <a href={href + '/losses'}><b>{data.counts.newLosses}</b> Lost today</a>
          <span><b>{data.counts.expiring}</b> Expiring within 7 days</span>
          <span><b>{data.counts.general}</b> Uncategorized</span>
        </div>
      </div>
      <div>
        <ActivityChart hourly={data.hourly} outcomes={data.outcomes} />
        <a className="desk-pickup" href={href + '/handovers/new'}><Icon name="handover" />Record pickup<Icon name="arrow" size={17} /></a>
      </div>
    </div>
    <section className="desk-history">
      <header><h2>Recent activity</h2><a href={href + '/audit'}>View audit history <Icon name="arrow" size={16} /></a></header>
      <AuditTable rows={data.recent} />
    </section>
  </>}</Resource>
}
