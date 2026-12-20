export function canWithdrawClaim(user, record) {
  return user?.role === 'REPORTER' && user.status === 'ACTIVE' && record.status === 'ACTIVE'
}

export function claimWithdrawal(record) {
  return { expectedUpdatedAt: record.createdAt }
}
