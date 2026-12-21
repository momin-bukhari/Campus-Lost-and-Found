export function RecordError({ command, reload }) {
  if (!command.error) return null

  return <p className="form-notice" role="alert">
    {command.stale ? 'This record changed. Reload it before making another change.'
      : command.error.status === 404 ? 'This record is no longer available for this action.'
      : command.error.message}
    {command.stale && <> <button type="button" className="text-button" onClick={reload}>Reload record</button></>}
  </p>
}

export function ConfirmRecordAction({ children, label, busy, disabled, onConfirm, onCancel }) {
  return <div className="record-confirm">
    {children}
    <div className="activity-actions">
      <button type="button" className="btn" disabled={busy || disabled} onClick={onConfirm}>{label}</button>
      <button type="button" className="btn secondary" disabled={busy} onClick={onCancel}>Cancel</button>
    </div>
  </div>
}
