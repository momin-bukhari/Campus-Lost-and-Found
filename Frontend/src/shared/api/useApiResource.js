import { useEffect, useState } from 'react'
import { useSession } from '../session/session.js'

export function useApiResource(path) {
  const { api, user } = useSession()
  const key = path && user ? user.id + ':' + path : null
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    api(path, { signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted) setResult({ key, response })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ key, error: error.message, status: error.status })
      })
    return () => controller.abort()
  }, [api, key, path])

  return key && result?.key === key ? result : {}
}
