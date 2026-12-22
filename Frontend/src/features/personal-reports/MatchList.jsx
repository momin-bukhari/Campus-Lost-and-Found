import { useState } from 'react'
import { browseHref } from '../catalogue/catalogueQuery.js'
import { itemDetailHref } from '../catalogue/itemRoutes.js'
import { useApiResource } from '../../shared/api/useApiResource.js'
import AuthenticatedPhoto from '../../shared/photos/AuthenticatedPhoto.jsx'
import { useSession } from '../../shared/session/session.js'

export default function MatchList({ endpoint, requestId, staffHref }) {
  const { api, user } = useSession()
  const [revision, setRevision] = useState(0)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState('')
  const { response, error } = useApiResource(endpoint + '/matches', revision)
  const { items, generalLink } = response?.data ?? {}
  const retry = () => setRevision((current) => current + 1)

  async function dismiss(itemId) {
    if (pending) return
    setPending(true)
    setFailure('')
    try {
      await api(endpoint + '/dismiss-match', { method: 'POST', body: { itemId } })
      retry()
    } catch (issue) {
      setFailure(issue.message)
    } finally {
      setPending(false)
    }
  }

  return <section id="matches" aria-label="Possible matches">
    <h2>Possible matches</h2>
    {error && <p role="alert">{error} <button type="button" className="text-button" onClick={retry}>Retry</button></p>}
    {failure && <p role="alert">{failure}</p>}
    {!items && !error && <p role="status">Loading matches…</p>}
    {items?.length === 0 && <p>No current matches for this report.</p>}
    {items?.length > 0 && <div className="catalogue-grid">
      {items.map((item) => <article key={item.id} className="catalogue-card">
        <div className="catalogue-photo">
          <AuthenticatedPhoto src={item.photos[0]?.thumbnailUrl} alt={'Photo of ' + item.title} />
        </div>
        <div className="catalogue-card-text">
          <h3><a href={staffHref ? staffHref + '/items/' + item.id : itemDetailHref(item.id)}>{item.title}</a></h3>
          <p>{item.reasons.category} · {item.reasons.locationName}</p>
          <p>{item.reasons.location === 'EXACT_LOCATION' ? 'Exact location' : 'Within the selected school'}
            {item.reasons.timeDifferenceHours != null && ' · ' + Math.round(item.reasons.timeDifferenceHours) + ' h from loss time'}</p>
          {!staffHref && user.status === 'ACTIVE' && <button type="button" className="text-button"
            aria-label={'Dismiss match ' + item.referenceNumber} disabled={pending} onClick={() => dismiss(item.id)}>Not mine</button>}
        </div>
      </article>)}
    </div>}
    {generalLink && <p><a className="text-link" href={browseHref({ categoryId: 'general', areaRequestId: requestId })}>Also check General for these areas</a></p>}
  </section>
}
