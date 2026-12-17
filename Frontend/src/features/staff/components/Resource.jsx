import { useApiResource } from '../../../shared/api/useApiResource.js'

export default function Resource({ path, children, revision = 0 }) {
  const separator = path.includes('?') ? '&' : '?'
  const { response, error } = useApiResource(path + (revision ? separator + '_refresh=' + revision : ''))
  if (error) return <p role="alert" className="form-notice">{error}</p>
  return response ? children(response.data, response.pageInfo) : <p role="status">Loading…</p>
}
