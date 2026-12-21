import { browseHref, catalogueQuery } from './catalogueQuery.js'

const itemPath = /^\/items\/[^/]+$/
const itemId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function isItemDetailPath(path) {
  return itemPath.test(path)
}

export function catalogueItemId(path) {
  if (!isItemDetailPath(path)) return null
  const id = path.slice('/items/'.length)
  return itemId.test(id) ? id : null
}

export function itemDetailHref(id, search) {
  if (!itemId.test(id)) return null
  const query = catalogueQuery(search).toString()
  return '/items/' + id + (query ? '?' + query : '')
}

export function itemBrowseHref(search) {
  const query = catalogueQuery(search)
  return browseHref(query, query.get('cursor'))
}

export function itemSignInReturn(next) {
  const [path, search] = (next ?? '').split('?', 2)
  const id = catalogueItemId(path)
  return id ? itemDetailHref(id, search) : null
}
