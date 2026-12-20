import { useEffect, useState } from 'react'
import { useSession } from '../../shared/session/session.js'
import { createRecordCommand, staleRecord } from './recordCommand.js'

export function useRecordCommand() {
  const { api } = useSession()
  const [command] = useState(createRecordCommand)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  useEffect(() => () => command.cancel(), [command])

  async function send(path, method, body, onSaved, onError) {
    const request = command.send(api, path, method, body)
    if (!request) return
    setBusy(true)
    setError(null)
    try {
      const saved = await request
      setBusy(false)
      onSaved(saved)
    } catch (failure) {
      if (failure.name === 'AbortError') return
      setError(failure)
      setBusy(false)
      onError?.(failure)
    }
  }

  return { send, busy, error, stale: error && staleRecord(error) }
}
