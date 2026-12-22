export const dispositions = {
  IN_PLACE: 'Left in place',
  DROP_OFF: 'Dropped off at a desk',
}

export const handInMethods = {
  HAND_TO_ADMIN: 'Handed to desk staff',
  LEFT_UNATTENDED: 'Left unattended at the desk',
}

export function reportType(search) {
  return new URLSearchParams(search).get('type') === 'found' ? 'found' : 'lost'
}

export function reportTitle(type) {
  return type === 'found' ? 'Report a found item' : 'Report a lost item'
}

export function validFoundTime(value, now = Date.now()) {
  return !value || new Date(value).getTime() <= now
}

export function foundItemInput(draft, photoHandles) {
  return {
    ...(draft.categoryId ? { categoryId: draft.categoryId } : {}),
    foundLocationId: draft.foundLocationId,
    foundAt: draft.foundAt ? new Date(draft.foundAt).toISOString() : undefined,
    description: draft.description.trim() || undefined,
    locationNote: draft.locationNote.trim() || undefined,
    disposition: draft.disposition,
    photoHandles,
    ...(draft.disposition === 'DROP_OFF' ? { deskId: draft.deskId, handInMethod: draft.handInMethod } : {}),
  }
}

export function withPhotoSuggestion(draft, suggestion, categories, accepted = false) {
  const apply = suggestion?.status === 'ready' || (accepted && suggestion?.status === 'uncertain')
  if (!apply || !categories.some(({ id }) => id === suggestion.categoryId)) return draft
  return {
    ...draft,
    categoryId: draft.categoryId ?? suggestion.categoryId,
    description: draft.description ?? (draft.categoryId !== undefined && draft.categoryId !== suggestion.categoryId ? '' : suggestion.description),
  }
}
