import { useState } from 'react'
import { useSession } from '../../../shared/session/session.js'

export function Form({ onSave, children, label = 'Save' }) {
  const { user } = useSession()
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState(null)

  async function submit(event) {
    event.preventDefault()
    const form = event.currentTarget
    setBusy(true)
    setFeedback(null)
    try {
      await onSave(new FormData(form), form)
      setFeedback({ message: 'Saved.' })
    } catch (error) {
      setFeedback({ message: error.message, error: true })
    } finally {
      setBusy(false)
    }
  }

  return <form className="staff-form" onSubmit={submit}>
    <fieldset disabled={busy || user.status !== 'ACTIVE'}>
      {children}
      <button type="submit">{busy ? 'Saving…' : label}</button>
    </fieldset>
    {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
  </form>
}

export function Options({ rows, empty, multiple = false, name, value }) {
  return <select name={name} multiple={multiple} defaultValue={value ?? (multiple ? [] : '')} required={!multiple && !empty}>
    {empty && <option value="">{empty}</option>}
    {rows.map((row) => <option key={row.id} value={row.id}>{row.name}{row.isActive === false ? ' (inactive)' : ''}</option>)}
  </select>
}
