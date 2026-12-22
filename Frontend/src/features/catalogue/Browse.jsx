import { useState } from 'react'
import { navigate } from '../../app/navigation.js'
import { useApiResource } from '../../shared/api/useApiResource.js'
import AuthenticatedPhoto from '../../shared/photos/AuthenticatedPhoto.jsx'
import { useSession } from '../../shared/session/session.js'
import Icon from '../../shared/ui/Icon.jsx'
import { cataloguePresentation } from './catalogueCard.js'
import { browseHref, catalogueQuery, dates, dispositions, selectedPlace, setPlace } from './catalogueQuery.js'
import { itemDetailHref } from './itemRoutes.js'
import './Browse.css'

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'Asia/Karachi' })

function Filter({ name, label, query, children }) {
  return <label className="field">
    <span>{label}</span>
    <select name={name} defaultValue={query.get(name) ?? ''}>{children}</select>
  </label>
}

function SearchFilters({ query, reference, counts }) {
  const selected = query.get('categoryId') ?? ''
  const countById = new Map(counts?.map(({ categoryId, count }) => [categoryId ?? 'general', count]))
  const all = counts?.reduce((total, { count }) => total + count, 0)
  const categories = [
    { id: '', name: 'All categories' },
    { id: 'general', name: 'General' },
    ...reference.categories,
  ]

  function search(event) {
    event.preventDefault()
    const values = new URLSearchParams(new FormData(event.currentTarget))
    setPlace(values, values.get('place'))
    values.delete('place')
    if (query.has('areaRequestId')) values.set('areaRequestId', query.get('areaRequestId'))
    if (selected) values.set('categoryId', selected)
    navigate(browseHref(values))
  }

  return <>
    <form className="catalogue-filters" onSubmit={search}>
      <div className="catalogue-search">
        <label className="field">
          <span>Search found items</span>
          <input name="q" type="search" placeholder="Search by item or keyword" maxLength={100}
            defaultValue={query.get('q') ?? ''} />
        </label>
        <button type="submit" className="btn"><Icon name="search" size={17} /> Search</button>
      </div>
      <div className="catalogue-filter-grid">
        <label className="field">
          <span>School or location</span>
          <select name="place" defaultValue={selectedPlace(query)}>
            <option value="">Anywhere on campus</option>
            <optgroup label="Entire schools">
              {reference.schools.map(({ id, name }) =>
                <option key={id} value={'schoolId:' + id}>{name} (all locations)</option>)}
            </optgroup>
            <optgroup label="Specific locations">
              {reference.locations.map(({ id, name }) =>
                <option key={id} value={'locationId:' + id}>{name}</option>)}
            </optgroup>
          </select>
        </label>
        <Filter name="type" label="Find disposition" query={query}>
          <option value="">All dispositions</option>
          {Object.entries(dispositions).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </Filter>
        <Filter name="since" label="Found date" query={query}>
          <option value="">Any date</option>
          {Object.entries(dates).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </Filter>
        <Filter name="sort" label="Sort by" query={query}>
          <option value="">Newest first</option>
          <option value="oldest">Oldest first</option>
        </Filter>
      </div>
      {query.size > 0 && <a className="text-link catalogue-reset" href="/browse">Reset filters</a>}
    </form>
    <nav className="catalogue-categories" aria-label="Catalogue categories">
      {categories.map(({ id, name }) => {
        const filter = new URLSearchParams(query)
        if (id) filter.set('categoryId', id)
        else filter.delete('categoryId')
        const count = id ? (counts ? countById.get(id) ?? 0 : undefined) : all
        return <a key={id} aria-current={selected === id ? 'true' : undefined} href={browseHref(filter)}>
          {name}{count !== undefined && ' (' + count + ')'}
        </a>
      })}
    </nav>
  </>
}

function CatalogueCard({ item, query }) {
  const { title, category, status, deskLabel } = cataloguePresentation(item)
  return <article className="catalogue-card">
    <div className="catalogue-photo">
      <AuthenticatedPhoto src={item.photos[0]?.thumbnailUrl} alt={'Photo of ' + title} />
      <span className="catalogue-badge">{status}</span>
    </div>
    <div className="catalogue-card-text">
      <p className="eyebrow">{category}</p>
      <h2><a href={itemDetailHref(item.id, query)}>{title}<Icon name="arrow" size={16} /></a></h2>
      <p><Icon name="pin" size={16} /> {item.foundLocation.name}</p>
      {deskLabel && <p>{deskLabel}</p>}
      <p><Icon name="clock" size={16} /> <time dateTime={item.foundAt}>{dateFormat.format(new Date(item.foundAt))}</time></p>
    </div>
  </article>
}

function CatalogueResults({ query, reference, retry }) {
  const suffix = query.toString()
  const { response, error } = useApiResource('/items' + (suffix ? '?' + suffix : ''))
  const items = response?.data ?? []
  const filtered = ['q', 'categoryId', 'schoolId', 'locationId', 'areaRequestId', 'type', 'since'].some((name) => query.has(name))
  const cursor = query.get('cursor')
  const next = response?.pageInfo.nextCursor

  return <>
    {reference.response && <SearchFilters query={query} reference={reference.response.data} counts={response?.categoryCounts} />}
    {reference.error && <p className="form-notice" role="alert">Filters could not load.{' '}
      <button type="button" className="text-button" onClick={retry}>Retry filters</button></p>}
    {!response && !error && <p className="catalogue-state" role="status">Loading found items…</p>}
    {error && <p className="form-notice" role="alert">Could not load the catalogue.{' '}
      <button type="button" className="text-button" onClick={retry}>Retry catalogue</button>{' '}
      {cursor && <a className="text-link" href={browseHref(query)}>First page</a>}</p>}
    {response && <>
      <p className="catalogue-total" role="status">
        <strong>{response.pageInfo.total}</strong> {response.pageInfo.total === 1 ? 'item' : 'items'} · {items.length} on this page
      </p>
      {items.length ? <div className="catalogue-grid" aria-label="Found items">
        {items.map((item) => <CatalogueCard key={item.id} item={item} query={query} />)}
      </div> : <div className="catalogue-state">
        <span className="icon-tile"><Icon name="search" /></span>
        <h2>{filtered ? 'No items match these filters' : cursor ? 'No more found items' : 'No found items are currently listed'}</h2>
        {filtered && <a className="text-link" href="/browse">Clear filters</a>}
        <a className="btn secondary" href="/report?type=lost">Report a lost item</a>
      </div>}
      {(cursor || next) && <nav className="catalogue-pages" aria-label="Catalogue pages">
        {cursor && <a className="btn secondary" href={browseHref(query)}>First page</a>}
        {next && <a className="btn" href={browseHref(query, next)}>Next page <Icon name="arrow" size={16} /></a>}
      </nav>}
    </>}
  </>
}

function Catalogue({ search, retry }) {
  const query = catalogueQuery(search)
  const reference = useApiResource('/reference')
  return <CatalogueResults key={query.toString()} query={query} reference={reference} retry={retry} />
}

export default function Browse({ search }) {
  const { user, restoring } = useSession()
  const [attempt, setAttempt] = useState(0)
  const query = catalogueQuery(search)
  const returnPath = browseHref(query, query.get('cursor'))

  return <>
    <header className="page-title">
      <h1>Browse found items</h1>
      <p>Search campus finds by location, category, or when they were found.</p>
    </header>
    {restoring ? <p className="catalogue-state" role="status">Checking your session…</p>
      : user?.role === 'REPORTER' ? <Catalogue key={user.id + ':' + attempt} search={search}
        retry={() => setAttempt((previous) => previous + 1)} />
      : <div className="catalogue-state">
        <p>{user ? 'The catalogue is available to reporter accounts.' : 'Sign in with a verified reporter account to browse found items.'}</p>
        {!user && <a className="btn" href={'/sign-in?next=' + encodeURIComponent(returnPath)}>Sign in to browse</a>}
      </div>}
  </>
}
