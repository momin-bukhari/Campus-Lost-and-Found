import assert from 'node:assert/strict'
import { test } from 'node:test'
import { catalogueItemId, isItemDetailPath, itemBrowseHref, itemDetailHref, itemSignInReturn } from '../src/features/catalogue/itemRoutes.js'

const id = '10000000-0000-4000-8000-000000000001'
const filters = '?q=Blue+keys&categoryId=general&cursor=page_2'

test('recognizes an invalid item route without producing an API item ID', () => {
  assert.equal(isItemDetailPath('/items/not-an-id'), true)
  assert.equal(catalogueItemId('/items/not-an-id'), null)
  assert.equal(catalogueItemId('/items/' + id), id)
  assert.equal(isItemDetailPath('/items/' + id + '/claims'), false)
})

test('keeps Browse filter and pagination state on details, return and sign-in', () => {
  assert.equal(itemDetailHref(id, filters + '&proof=private'), '/items/' + id + filters)
  assert.equal(itemBrowseHref(filters), '/browse' + filters)
  assert.equal(itemSignInReturn('/items/' + id + filters), '/items/' + id + filters)
  assert.equal(itemSignInReturn('https://example.test/items/' + id), null)
  assert.equal(itemSignInReturn('//example.test/items/' + id), null)
  assert.equal(itemDetailHref('invalid', filters), null)
})
