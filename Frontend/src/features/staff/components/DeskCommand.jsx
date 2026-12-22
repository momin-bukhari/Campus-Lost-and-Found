import { useState } from 'react'
export function DeskCommandForm({ command, label, onSubmit, reload, children }) {
  const [invalid, setInvalid] = useState('')
  return <form className="staff-form" onSubmit={(event) => {
    event.preventDefault()
    setInvalid('')
    try {
      onSubmit(new FormData(event.currentTarget))
    } catch (error) {
      setInvalid(error.message)
    }
  }}>
    <fieldset disabled={command.busy || command.stale || !command.writable}>
      {children}
      <button type="submit">{command.busy ? 'Saving…' : label}</button>
    </fieldset>
    {(invalid || command.error) && <p role="alert">{invalid || command.error.message}</p>}
    {command.stale && reload && <button type="button" onClick={reload}>Reload current record</button>}
  </form>
}
