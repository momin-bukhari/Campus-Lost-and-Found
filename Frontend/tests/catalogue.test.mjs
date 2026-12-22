import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cataloguePresentation } from '../src/features/catalogue/catalogueCard.js'
import { browseHref, catalogueQuery } from '../src/features/catalogue/catalogueQuery.js'

const location = '10000000-0000-4000-8000-000000000001'
const school = '10000000-0000-4000-8000-000000000002'

test('constructs the catalogue query from supported parameters only', () => {
  const input = new URLSearchParams({
    q: '  water & keys  ', categoryId: 'general', locationId: location, schoolId: school,
    type: 'at_desk', since: '7d', sort: 'oldest', cursor: 'An_opaque-cursor',
    areaRequestId: location, pageSize: '100', other: 'ignored',
  })
  assert.deepEqual(Object.fromEntries(catalogueQuery(input)), {
    q: 'water & keys', categoryId: 'general', schoolId: school, locationId: location, areaRequestId: location,
    type: 'at_desk', since: '7d', sort: 'oldest', cursor: 'An_opaque-cursor',
  })
})

test('omits invalid selections and keeps the server default sort', () => {
  assert.equal(catalogueQuery('?categoryId=all&schoolId=123&areaRequestId=invalid&sort=nearest&type=pending&since=year&cursor=a/b&q=+').toString(), '')
  assert.equal(catalogueQuery('?sort=newest&q=' + 'a'.repeat(101)).get('q').length, 100)
})

test('filter and sort changes return to the first page and explicit cursors preserve the filters', () => {
  const lastPage = catalogueQuery('?q=blue+keys&categoryId=general&cursor=old_cursor')
  lastPage.set('sort', 'oldest')
  assert.equal(browseHref(lastPage), '/browse?q=blue+keys&categoryId=general&sort=oldest')
  assert.equal(browseHref(lastPage, 'next_cursor'), '/browse?q=blue+keys&categoryId=general&sort=oldest&cursor=next_cursor')
  assert.equal(browseHref(''), '/browse')
})

test('presents safe titles, General fallback, and distinct custody messages', () => {
  const desk = { name: 'Library Desk' }
  assert.deepEqual(cataloguePresentation({ status: 'IN_PLACE', description: 'Private proof', desk }), {
    title: 'General', category: 'General', status: 'Left in place', deskLabel: null,
  })
  assert.deepEqual(cataloguePresentation({ status: 'PENDING_DESK', desk, title: 'Safe keys label' }), {
    title: 'Safe keys label', category: 'General', status: 'Awaiting desk confirmation', deskLabel: 'Reported desk: Library Desk',
  })
  assert.deepEqual(cataloguePresentation({ status: 'HELD_AT_DESK', desk, category: { name: 'Keys' } }), {
    title: 'Keys', category: 'Keys', status: 'Verified at desk', deskLabel: 'Pickup desk: Library Desk',
  })
})
