export function staleRecord(error) {
  return ['STALE_REQUEST', 'STALE_VERSION', 'STALE_CLAIM', 'INVALID_STATUS_TRANSITION', 'INVALID_TRANSITION'].includes(error.code)
}

export function createRecordCommand() {
  let previous
  let controller

  return {
    send(api, path, method, body) {
      if (controller) return null
      const signature = JSON.stringify([path, method, body])
      const key = previous?.signature === signature ? previous.key : crypto.randomUUID()
      previous = { signature, key }
      controller = new AbortController()
      const { signal } = controller

      return (async () => {
        try {
          const { data } = await api(path, {
            method, body, signal, headers: { 'Idempotency-Key': key, 'X-Human-Activity': 'true' },
          })
          signal.throwIfAborted()
          if (!data?.id && !data?.primary?.id && !Array.isArray(data)) throw new Error('The update could not be confirmed. Retry the same change.')
          previous = null
          return data
        } finally {
          controller = null
        }
      })()
    },
    cancel() {
      previous = null
      controller?.abort()
    },
  }
}
