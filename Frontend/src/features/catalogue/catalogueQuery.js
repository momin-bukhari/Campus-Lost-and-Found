const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const opaqueCursor = /^[A-Za-z0-9_-]{1,256}$/

export const dispositions = { in_place: 'Left in place', at_desk: 'Reported at a desk' }
export const dates = { '24h': 'Past 24 hours', '7d': 'Past 7 days', '30d': 'Past 30 days' }

export function catalogueQuery(search) {
  const source = new URLSearchParams(search)
  const query = new URLSearchParams()
  const keyword = source.get('q')?.trim().slice(0, 100).trimEnd()
  if (keyword) query.set('q', keyword)
  const category = source.get('categoryId')
  if (category === 'general' || uuid.test(category ?? '')) query.set('categoryId', category)
  for (const name of ['schoolId', 'locationId', 'areaRequestId']) {
    const id = source.get(name)
    if (uuid.test(id ?? '')) query.set(name, id)
  }
  const type = source.get('type')
  if (Object.hasOwn(dispositions, type)) query.set('type', type)
  const date = source.get('since')
  if (Object.hasOwn(dates, date)) query.set('since', date)
  if (source.get('sort') === 'oldest') query.set('sort', 'oldest')
  const cursor = source.get('cursor')
  if (opaqueCursor.test(cursor ?? '')) query.set('cursor', cursor)
  return query
}

export function browseHref(search, cursor = null) {
  const query = catalogueQuery(search)
  query.delete('cursor')
  if (opaqueCursor.test(cursor ?? '')) query.set('cursor', cursor)
  const suffix = query.toString()
  return suffix ? '/browse?' + suffix : '/browse'
}

export function selectedPlace(query) {
  // Older links may specify both. Display the more specific selection.
  if (query.has('locationId')) return 'locationId:' + query.get('locationId')
  if (query.has('schoolId')) return 'schoolId:' + query.get('schoolId')
  return ''
}

export function setPlace(query, place) {
  query.delete('schoolId')
  query.delete('locationId')
  const [key, id] = place.split(':')
  if (['schoolId', 'locationId'].includes(key) && uuid.test(id)) query.set(key, id)
}
