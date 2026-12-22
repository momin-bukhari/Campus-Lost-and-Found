import { useState } from 'react'
import SightingControls from './SightingControls.jsx'
import ItemClaim from '../claims/ItemClaim.jsx'
import { useApiResource } from '../../shared/api/useApiResource.js'
import AuthenticatedPhoto from '../../shared/photos/AuthenticatedPhoto.jsx'
import { useSession } from '../../shared/session/session.js'
import Icon from '../../shared/ui/Icon.jsx'
import { cataloguePresentation } from './catalogueCard.js'
import { catalogueItemId, itemBrowseHref, itemDetailHref } from './itemRoutes.js'
import './ItemDetail.css'

const foundDate = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Karachi',
})

function ItemGallery({ photos, title }) {
  const [index, setIndex] = useState(0)
  const [full, setFull] = useState(false)
  const photo = photos[index]

  return <section className="item-gallery" aria-label="Item photos">
    <div className="item-gallery-image">
      <AuthenticatedPhoto src={full ? photo?.url : photo?.thumbnailUrl}
        alt={'Photo ' + (index + 1) + ' of ' + title} />
      {photo && <span className="item-gallery-count">{index + 1} / {photos.length}</span>}
    </div>
    {photo && <div className="item-gallery-controls">
      {photos.length > 1 && photos.map(({ id }, position) => (
        <button key={id} type="button" className="btn secondary" aria-pressed={index === position}
          onClick={() => { setIndex(position); setFull(false) }}>Photo {position + 1}</button>
      ))}
      <button type="button" className="text-button" onClick={() => setFull((previous) => !previous)}>
        {full ? 'Show thumbnail' : 'View full-size photo'}
      </button>
    </div>}
  </section>
}

function ItemFacts({ item, refresh }) {
  const { title, category, status, deskLabel } = cataloguePresentation(item)
  return <div className="item-detail-grid">
    <ItemGallery photos={item.photos} title={title} />
    <section aria-labelledby="item-title" className="item-detail-info">
      <p className="item-detail-meta"><strong>{status}</strong><span>{item.referenceNumber}</span></p>
      <h1 id="item-title">{title}</h1>
      <p>{category} · Found <time dateTime={item.foundAt}>{foundDate.format(new Date(item.foundAt))}</time></p>
      <div className="item-location">
        <Icon name="pin" />
        <div>
          <p className="eyebrow">Originally found at</p>
          <strong>{item.foundLocation.name}</strong>
          {deskLabel && <p>{deskLabel}{item.desk.location?.name ? ' · ' + item.desk.location.name : ''}</p>}
        </div>
      </div>
      {item.status === 'PENDING_DESK' && <p>The desk has yet to physically verify this drop-off.</p>}
      <ItemClaim item={item} />
      <SightingControls item={item} reload={refresh} onSaved={refresh} />
      <p><a className="text-link" href={'/report?type=lost&sourceItem=' + item.id}>File a lost report after viewing this item</a></p>
    </section>
  </div>
}

function ItemUnavailable() {
  return <header className="page-title">
    <h1>Item unavailable</h1>
    <p>This item is no longer listed or cannot be opened.</p>
  </header>
}

function ItemResource({ id, retry }) {
  const [revision, setRevision] = useState(0)
  const [notice, setNotice] = useState('')
  const refresh = (message) => {
    setNotice(message ?? '')
    setRevision((value) => value + 1)
  }
  const { response, error, status } = useApiResource('/items/' + id, revision)
  return <>{notice && <p role="status">{notice}</p>}
    <ItemResponse response={response} error={error} status={status} retry={retry} refresh={refresh} />
  </>
}

function ItemResponse({ response, error, status, retry, refresh }) {
  if (status === 404 || status === 403 || (response && !response.data)) return <ItemUnavailable />
  if (error) return <p className="form-notice" role="alert">Could not load this item.{' '}
    <button type="button" className="text-button" onClick={retry}>Retry item</button></p>
  if (!response) return <p role="status">Loading item details…</p>
  return <ItemFacts item={response.data} refresh={refresh} />
}

export default function ItemDetail({ path, search }) {
  const { user, restoring } = useSession()
  const [attempt, setAttempt] = useState(0)
  const id = catalogueItemId(path)
  const back = itemBrowseHref(search)

  return <>
    <a className="text-link item-detail-back" href={back}><Icon name="back" size={16} /> Back to Browse</a>
    {!id ? <ItemUnavailable />
      : restoring ? <p role="status">Checking your session…</p>
      : user?.role === 'REPORTER' ? <ItemResource key={user.id + ':' + id + ':' + attempt} id={id}
        retry={() => setAttempt((previous) => previous + 1)} />
      : <header className="page-title">
        <h1>Found item</h1>
        <p>{user ? 'Item details are available to reporter accounts.' : 'Sign in with a verified reporter account to view this item.'}</p>
        {!user && <a className="btn" href={'/sign-in?next=' + encodeURIComponent(itemDetailHref(id, search))}>Sign in to view item</a>}
      </header>}
  </>
}
