const claimStatuses = {
  ACTIVE: 'Active',
  WITHDRAWN: 'Withdrawn',
  FULFILLED: 'Fulfilled',
  CLOSED: 'Closed',
}

export function claimStatusLabel(status) {
  return claimStatuses[status] ?? 'Unknown status'
}

export function claimUnavailable(user, item, claim = item.claim) {
  if (user?.role !== 'REPORTER') return 'Only reporter accounts can submit a claim.'
  if (user.status !== 'ACTIVE') return 'Your account is read-only. You can view this item but cannot submit a claim.'
  if (claim?.status === 'ACTIVE') return 'You already have an active claim on this item.'
  if (item.status === 'PENDING_DESK') return 'You can submit a claim once the desk confirms custody.'
  if (item.status !== 'HELD_AT_DESK' || !item.desk?.id) return 'Claims are available for items held at a verified desk.'
  return ''
}

export function claimInput(value) {
  const proof = value.trim()
  return proof.length >= 10 && proof.length <= 300 ? { proof } : null
}

export function claimFailure(error) {
  if (error.code === 'DUPLICATE_ACTIVE_CLAIM') return { message: 'You already have an active claim on this item.', blocked: true }
  if (error.code === 'ACTIVE_CLAIM_LIMIT') return { message: error.message || 'Your active-claim limit has been reached.' }
  if (error.status === 404) return { message: 'This item is no longer available to claim.', blocked: true }
  if (error.status === 403) return { message: 'Your account cannot submit claims.', blocked: true }
  if (error.status === 401) return { message: 'Sign in again to submit a claim.', blocked: true }
  if (error.code === 'VALIDATION_ERROR') return { message: 'Enter between 10 and 300 characters of private ownership proof.' }
  return { message: 'Could not confirm the claim. You can retry with the same proof.' }
}

export function createClaimSubmission(itemId) {
  let attempt
  let controller

  return {
    submit(api, value) {
      const input = claimInput(value)
      if (controller || !input) return null

      const key = input.proof === attempt?.proof ? attempt.key : crypto.randomUUID()
      attempt = { ...input, key }
      controller = new AbortController()
      const { signal } = controller

      return (async () => {
        try {
          const { data } = await api('/items/' + itemId + '/claims', {
            method: 'POST',
            body: input,
            headers: { 'Idempotency-Key': key, 'X-Human-Activity': 'true' },
            signal,
          })
          signal.throwIfAborted()
          if (!data?.id || !Object.hasOwn(claimStatuses, data.status)) throw new Error('Claim confirmation is unavailable.')
          attempt = null
          return { id: data.id, status: data.status }
        } finally {
          controller = null
        }
      })()
    },
    cancel() {
      controller?.abort()
    },
  }
}
