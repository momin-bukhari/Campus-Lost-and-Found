import { useState } from 'react'
import { useSession } from '../../../shared/session/session.js'

export default function Csv({ path, filename }) {
  const { api } = useSession()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function download() {
    setBusy(true)
    setError('')
    try {
      const blob = await api(path, { format: 'blob' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename + '.csv'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
      setError(error.message)
    } finally {
      setBusy(false)
    }
  }

  return <><button type="button" disabled={busy} onClick={download}>{busy ? 'Preparing…' : 'Download CSV'}</button>
    {error && <p role="alert">{error}</p>}</>
}
