import { recordHref } from '../activity/activityRoutes.js'
import { itemDetailHref } from '../catalogue/itemRoutes.js'

const labels = {
  MATCH: 'A found item may match your lost report',
  DROPOFF_CONFIRMED: 'The desk verified your drop-off',
  DROPOFF_NOT_FOUND: 'The desk could not locate your drop-off',
  REQUEST_EXPIRING: 'Your lost report expires soon',
  REQUEST_EXPIRED: 'Your lost report expired',
  CLAIM_FULFILLED: 'Your claim was fulfilled',
  CLAIM_CLOSED: 'Your claim was closed',
  HANDOVER_CORRECTED: 'The desk updated a pickup record',
}

export function noticeLabel(notice) {
  return labels[notice.type] ?? 'Campus lost and found update'
}

export function noticeHref({ type, target = {} }) {
  const { foundItemId, lostRequestId, claimId } = target ?? {}
  if (type === 'MATCH') return itemDetailHref(foundItemId) ?? recordHref('lost', lostRequestId) ?? '/activity'
  if (type.startsWith('DROPOFF_')) return recordHref('found', foundItemId) ?? '/activity'
  if (type.startsWith('REQUEST_')) return recordHref('lost', lostRequestId) ?? '/activity'
  if (type.startsWith('CLAIM_')) return recordHref('claims', claimId) ?? '/activity?tab=claims'
  return '/activity?tab=claims'
}
