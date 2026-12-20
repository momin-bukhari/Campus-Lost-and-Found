const statuses = {
  IN_PLACE: 'Left in place',
  PENDING_DESK: 'Awaiting desk confirmation',
  HELD_AT_DESK: 'Verified at desk',
}

export function cataloguePresentation(item) {
  const category = item.category?.name || 'General'
  const desk = item.desk?.name
  return {
    title: item.title || category,
    category,
    status: statuses[item.status] ?? 'Status unavailable',
    deskLabel: desk && item.status === 'HELD_AT_DESK' ? 'Pickup desk: ' + desk
      : desk && item.status === 'PENDING_DESK' ? 'Reported desk: ' + desk : null,
  }
}
