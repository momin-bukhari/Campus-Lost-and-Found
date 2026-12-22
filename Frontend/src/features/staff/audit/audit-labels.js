const actions = {
  'found_item.create': 'Found item registered',
  'found_item.edit': 'Found item updated',
  'found_item.withdraw': 'Found item withdrawn',
  'found_item.dropoff_confirmed': 'Drop-off confirmed',
  'lost_request.create': 'Lost report filed',
  'desk.participant.flag': 'Participant flagged',
}

export function label(value) {
  const words = String(value).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[._-]+/g, ' ').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function actionLabel(action) {
  return Object.hasOwn(actions, action) ? actions[action] : label(action)
}

function statusLabel(status) {
  return status === 'PENDING_DESK' ? 'Awaiting desk verification' : label(status)
}

export function changeLabel(details) {
  if (typeof details?.to === 'string') {
    const before = typeof details.from === 'string' ? statusLabel(details.from) + ' → ' : ''
    return before + statusLabel(details.to)
  }
  if (typeof details?.status === 'string') return statusLabel(details.status)
  return null
}
