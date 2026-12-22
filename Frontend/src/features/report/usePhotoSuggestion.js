import { useEffect, useState } from 'react'
import { useSession } from '../../shared/session/session.js'

export function usePhotoSuggestion(handle, active) {
  const { api } = useSession()
  const [results, setResults] = useState({})
  const result = results[handle]
  useEffect(() => {
    if (!active || !handle || result) return
    const controller = new AbortController()
    let timer
    function finish(data) {
      if (!controller.signal.aborted) setResults((previous) => ({ ...previous, [handle]: data }))
    }
    async function check() {
      try {
        const { data } = await api('/uploads/' + handle + '/suggestion', {
          method: 'POST', signal: controller.signal,
        })
        if (controller.signal.aborted) return
        if (data.status === 'pending') timer = setTimeout(check, 1500)
        else finish(data)
      } catch {
        finish({ status: 'unavailable' })
      }
    }
    const deadline = setTimeout(() => {
      finish({ status: 'unavailable' })
      controller.abort()
      clearTimeout(timer)
    }, 30000)
    check()
    return () => {
      controller.abort()
      clearTimeout(timer)
      clearTimeout(deadline)
    }
  }, [api, active, handle, result])
  return handle ? result ?? { status: 'pending' } : null
}
