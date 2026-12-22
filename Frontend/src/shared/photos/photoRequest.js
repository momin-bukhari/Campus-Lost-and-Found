const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'
const privatePhoto = new RegExp('^/api/v1/photos/' + uuid + '\\?size=(?:thumb|full)(?:&deskId=' + uuid + ')?$', 'i')
const cataloguePhoto = new RegExp('^/api/v1/items/' + uuid + '/photos/' + uuid + '\\?size=(?:thumb|full)$', 'i')

export function photoRequestPath(url) {
  return typeof url === 'string' && (privatePhoto.test(url) || cataloguePhoto.test(url)) ? url.slice('/api/v1'.length) : null
}

export async function requestPhoto(api, path, signal) {
  signal.throwIfAborted()
  const blob = await api(path, { format: 'blob', signal })
  signal.throwIfAborted()
  if (blob?.type !== 'image/jpeg' || !blob.size) throw new Error('Photo unavailable.')
  return blob
}
