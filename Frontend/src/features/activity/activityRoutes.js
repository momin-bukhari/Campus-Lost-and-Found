const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const cursorFormat = /^[A-Za-z0-9_-]{1,256}$/
export const tabs = { all: 'All activity', lost: 'Lost reports', found: 'Found reports', claims: 'My claims' }
export const activityTypes = { lost: 'LOSS', found: 'FIND', claims: 'CLAIM' }
export const typeTabs = { LOSS: 'lost', FIND: 'found', CLAIM: 'claims' }
export const typeLabels = { LOSS: 'Lost report', FIND: 'Found report', CLAIM: 'Claim' }
export const statuses = {
  lost: { OPEN: 'Open', CLOSED_FOUND: 'Closed · found', CLOSED_COLLECTED: 'Closed · collected', CLOSED_NOT_NEEDED: 'Closed · no longer needed', EXPIRED: 'Expired' },
  found: { IN_PLACE: 'Left in place', GONE: 'Gone', PENDING_DESK: 'Awaiting desk verification', HELD_AT_DESK: 'Verified at desk', NOT_FOUND_AT_DESK: 'Not found at desk', COLLECTED: 'Collected', WITHDRAWN: 'Withdrawn' },
  claims: { ACTIVE: 'Active', WITHDRAWN: 'Withdrawn', FULFILLED: 'Fulfilled', CLOSED: 'Closed' },
}
const endpoints = { lost: '/lost-requests/', found: '/me/found-items/', claims: '/claims/' }

export function statusLabel(tab, status) {
  return statuses[tab]?.[status] ?? 'Status unavailable'
}

function validDay(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value)
}

export function activityFilters(search) {
  const input = new URLSearchParams(search)
  const selected = input.get('tab')
  const tab = selected === 'reports' ? 'lost' : Object.hasOwn(tabs, selected) ? selected : 'all'
  const filters = new URLSearchParams()
  if (tab !== 'all') filters.set('tab', tab)
  const status = input.get('status')
  if (Object.hasOwn(statuses[tab] ?? {}, status)) filters.set('status', status)
  const reference = input.get('reference')?.trim().toUpperCase()
  if (/^(LR|FR)-?\d{1,10}$/.test(reference ?? '')) filters.set('reference', reference)
  for (const field of ['from', 'to']) {
    const value = input.get(field)
    if (validDay(value ?? '')) filters.set(field, value)
  }
  const cursor = input.get('cursor')
  if (cursorFormat.test(cursor ?? '')) filters.set('cursor', cursor)
  return filters
}

export function activityQuery(filters) {
  const query = new URLSearchParams(filters)
  const tab = query.get('tab')
  query.delete('tab')
  if (activityTypes[tab]) query.set('type', activityTypes[tab])
  const from = query.get('from')
  const to = query.get('to')
  // Report dates are interpreted in the campus time zone (UTC+05:00).
  if (from) query.set('from', from + 'T00:00:00.000+05:00')
  if (to) query.set('to', to + 'T23:59:59.999+05:00')
  return query
}

export function activityHref(search, cursor = null) {
  const filters = activityFilters(search)
  filters.delete('cursor')
  if (cursorFormat.test(cursor ?? '')) filters.set('cursor', cursor)
  return filters.size ? '/activity?' + filters : '/activity'
}

export function recordHref(tab, id, search) {
  if (!Object.hasOwn(endpoints, tab) || !uuid.test(id ?? '')) return null
  const filters = activityFilters(search)
  return '/activity/' + tab + '/' + id + (filters.size ? '?' + filters : '')
}

export function isRecordPath(path) {
  return /^\/activity\/(lost|found|claims)\/[^/]+$/.test(path)
}

export function ownerRecordRoute(path) {
  if (!isRecordPath(path)) return null
  const [, , tab, id] = path.split('/')
  return uuid.test(id) ? { tab, id, endpoint: endpoints[tab] + id } : null
}

export function activitySignInReturn(next) {
  const [path, search] = (next ?? '').split('?', 2)
  const filters = activityFilters(search)
  if (path === '/activity') return activityHref(filters, filters.get('cursor'))
  const record = ownerRecordRoute(path)
  return record ? recordHref(record.tab, record.id, filters) : null
}

const campusDateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Karachi',
})

export function activityDate(value) {
  return value ? campusDateTime.format(new Date(value)) : 'Not provided'
}
