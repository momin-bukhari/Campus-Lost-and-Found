import { useState } from 'react'
import { RecordPhotos } from '../../activity/RecordSummary.jsx'
import Resource from '../components/Resource.jsx'
import { formatDate, title } from '../workspace-utils.js'

export default function ClaimQueue({ apiBase, href, schedule = false }) {
  const [view, setView] = useState({ page: 1, expanded: false })
  const param = schedule ? 'includeUnclaimed' : 'includeClosed'
  const path = apiBase + (schedule ? '/schedule?' : '/claims?groupBy=item&') + param + '=' + view.expanded + '&page=' + view.page

  return <section>
    <h2>{schedule ? 'Awaiting collection' : 'Grouped claim review'}</h2>
    <label className="staff-check"><input type="checkbox" checked={view.expanded}
      onChange={(event) => setView({ page: 1, expanded: event.target.checked })} />
      {schedule ? 'Include held items without claims' : 'Include closed claims'}
    </label>
    <Resource path={path}>{(items, paging) => <>
      {!items.length && <p>No items in this queue.</p>}
      {items.map((item) => <details key={item.id}>
        <summary>{item.referenceNumber} · {item.activeClaimCount} active {item.activeClaimCount === 1 ? 'claim' : 'claims'}
          {item.contested && ' · Contested'}</summary>
        <p>{item.category?.name ?? 'General'} · {title(item.status)}{item.physicalTag && ' · Tag ' + item.physicalTag}
          {item.shelf && ' · Shelf ' + item.shelf}</p>
        <p><a href={href + '/items/' + item.id}>Open item record</a></p>
        {item.status === 'HELD_AT_DESK' && <p><a href={href + '/handovers/new?item=' + item.id}>Start pickup</a></p>}
        <RecordPhotos photos={item.photos} />
        {item.claims.length > 0 && <div className="staff-claims">
          {item.claims.map((claim) => <section key={claim.id}>
            <h3><a href={href + '/people/' + claim.claimant.id}>{claim.claimant.name}</a></h3>
            <p>{title(claim.status)} · {formatDate(claim.createdAt)}</p>
            <p>Private ownership proof: {claim.proof}</p>
            {claim.lostRequests?.map((loss) => <div key={loss.id}>
              <a href={href + '/losses/' + loss.id}>{loss.referenceNumber}</a>
              {loss.proofDetail && <p>Private loss proof: {loss.proofDetail}</p>}
            </div>)}
          </section>)}
        </div>}
      </details>)}
      <div className="staff-controls">
        <button type="button" disabled={view.page === 1}
          onClick={() => setView({ ...view, page: view.page - 1 })}>Previous</button>
        <button type="button" disabled={!paging.nextPage}
          onClick={() => setView({ ...view, page: paging.nextPage })}>Next</button>
      </div>
    </>}</Resource>
  </section>
}
