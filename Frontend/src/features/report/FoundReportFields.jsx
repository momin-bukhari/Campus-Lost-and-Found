import { dispositions, handInMethods } from './reportSubmission.js'

export default function FoundReportFields({ draft, onFieldChange, locations, desks }) {
  const now = new Date()
  const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)

  return <>
    <div className="report-field-row">
      <div className="field">
        <label htmlFor="found-location">Original found location (required)</label>
        <select id="found-location" name="foundLocationId" value={draft.foundLocationId} onChange={onFieldChange} required>
          <option value="" disabled>Choose where you found the item</option>
          {locations.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="found-at">Found date and time (optional)</label>
        <input id="found-at" name="foundAt" type="datetime-local" max={localNow}
          value={draft.foundAt} onChange={onFieldChange} />
      </div>
    </div>
    <div className="field">
      <label htmlFor="location-note">Location note (optional)</label>
      <textarea id="location-note" name="locationNote" rows={2} maxLength={500}
        value={draft.locationNote} onChange={onFieldChange} />
    </div>
    <div className="field">
      <label htmlFor="disposition">What did you do with the item? (required)</label>
      <select id="disposition" name="disposition" value={draft.disposition} onChange={onFieldChange} required>
        <option value="" disabled>Choose what happened</option>
        {Object.entries(dispositions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>
    {draft.disposition === 'DROP_OFF' && <div className="report-field-row">
      <div className="field">
        <label htmlFor="custody-desk">Custody desk (required)</label>
        <select id="custody-desk" name="deskId" value={draft.deskId} onChange={onFieldChange} required>
          <option value="" disabled>{desks.length ? 'Choose the desk' : 'No desks available'}</option>
          {desks.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="hand-in-method">Hand-in method (required)</label>
        <select id="hand-in-method" name="handInMethod" value={draft.handInMethod} onChange={onFieldChange} required>
          <option value="" disabled>Choose how you handed it in</option>
          {Object.entries(handInMethods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
    </div>}
  </>
}
