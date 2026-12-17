export const recordKinds = ['items', 'lost-requests', 'handovers']
export const title = (value) => String(value).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ').replace(/^./, (char) => char.toUpperCase())
export const formatDate = (value) => value ? new Date(value).toLocaleString() : '—'
export const selected = (field) => Array.from(field.selectedOptions, (option) => option.value)
export const itemLink = (base, kind, id) => base + '/' + kind + '/' + id
