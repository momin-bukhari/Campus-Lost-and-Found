export function foundActions(user, record) {
  if (user?.role !== 'REPORTER' || user.status !== 'ACTIVE' || record.verifiedAt ||
      !['IN_PLACE', 'PENDING_DESK'].includes(record.status)) return []
  return (record.allowedActions ?? []).filter((action) => action === 'EDIT' || action === 'WITHDRAW')
}

export function foundPatch(record, description) {
  const value = description.trim() || null
  return value === (record.description || null) ? null : { description: value, expectedVersion: record.version }
}

export function foundWithdrawal(record) {
  return { expectedVersion: record.version }
}
