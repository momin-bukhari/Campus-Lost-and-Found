export const closeReasons = { FOUND: 'I found the item', NOT_NEEDED: 'I no longer need this report' }

export function lostActions(user, record, now = Date.now()) {
  if (user?.role !== 'REPORTER' || user.status !== 'ACTIVE') return []
  if (record.status === 'OPEN' && Date.parse(record.expiresAt) > now) return ['edit', 'close', 'extend']
  if (record.status === 'EXPIRED' || record.status === 'CLOSED_NOT_NEEDED' ||
      (record.status === 'OPEN' && Date.parse(record.expiresAt) <= now)) return ['reopen']
  return []
}

export function localMinute(value) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

export function areaKey(area) {
  return area.schoolId ? 'school:' + area.schoolId : 'location:' + area.locationId
}

export function areaLabel(area) {
  return area.school ? 'Whole school · ' + area.school.name : area.location?.name ?? 'Location unavailable'
}

function areaInput(area) {
  return {
    ...(area.schoolId ? { schoolId: area.schoolId } : { locationId: area.locationId }),
    ...(area.note?.trim() ? { note: area.note.trim() } : {}),
  }
}

export function lostDraft(record) {
  return {
    description: record.description ?? '',
    proofDetail: record.proofDetail ?? '',
    approximateLoss: localMinute(record.approximateLoss),
    categoryId: record.category?.id ?? '',
    areas: record.areas,
    retained: record.photos,
  }
}

export function lostPatch(record, draft, staged) {
  const initial = lostDraft(record)
  const changes = {}
  for (const name of ['description', 'proofDetail']) {
    if (draft[name].trim() !== initial[name].trim()) changes[name] = draft[name].trim() || null
  }
  if (draft.categoryId !== initial.categoryId) changes.categoryId = draft.categoryId
  if (draft.approximateLoss !== initial.approximateLoss) {
    const date = draft.approximateLoss ? new Date(draft.approximateLoss) : null
    if (date && Number.isNaN(date.getTime())) return null
    changes.approximateLoss = date?.toISOString() ?? null
  }
  const areas = draft.areas.map(areaInput)
  if (JSON.stringify(areas) !== JSON.stringify(initial.areas.map(areaInput))) changes.areas = areas
  const photos = [...draft.retained.map(({ id }) => ({ id })), ...staged.map(({ handle }) => ({ handle }))]
  if (JSON.stringify(photos) !== JSON.stringify(initial.retained.map(({ id }) => ({ id })))) changes.photos = photos
  return Object.keys(changes).length ? { ...changes, expectedUpdatedAt: record.updatedAt } : null
}

export function lostTransition(record, action, reason) {
  if (!['close', 'extend', 'reopen'].includes(action) || (action === 'close' && !Object.hasOwn(closeReasons, reason))) return null
  return { expectedUpdatedAt: record.updatedAt, ...(action === 'close' ? { reason } : {}) }
}
