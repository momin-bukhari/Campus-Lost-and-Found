import Icon from '../../shared/ui/Icon.jsx'

const reportChoices = [
  { value: 'lost', icon: 'search', label: 'I lost an item', description: 'Describe a missing item for campus desks.' },
  { value: 'found', icon: 'box', label: 'I found an item', description: 'Report an item left in place or dropped off at a desk.' },
]

export function ReportType({ type, onChange }) {
  return <fieldset className="report-choices">
    <legend className="step-description">Choose what happened.</legend>
    {reportChoices.map(({ value, icon, label, description }) => (
      <label className={'report-choice' + (type === value ? ' selected' : '')} key={value}>
        <span className="icon-tile"><Icon name={icon} /></span>
        <span><strong>{label}</strong><small>{description}</small></span>
        <input type="radio" name="report-type" value={value} checked={type === value}
          onChange={() => onChange(value)} aria-label={label} />
      </label>
    ))}
  </fieldset>
}

export function ItemDescription({ description, onFieldChange }) {
  return <div className="field">
    <label htmlFor="description">Description (optional)</label>
    <textarea id="description" name="description" maxLength={500} rows={3}
      value={description} onChange={onFieldChange} />
  </div>
}

export function ItemDetails({ draft, onFieldChange, categories }) {
  return (
    <>
      <p className="step-description">Include the item name, colour, and details that could help identify it.</p>
      <div className="field">
        <label htmlFor="category">Category (required)</label>
        <select id="category" name="categoryId" value={draft.categoryId} onChange={onFieldChange} required disabled={!categories.length}>
          <option value="" disabled>{categories.length ? 'Choose a category' : 'Categories unavailable'}</option>
          {categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      <ItemDescription description={draft.description} onFieldChange={onFieldChange} />
      <div className="field">
        <label htmlFor="proof-detail">Ownership proof (optional)</label>
        <textarea
          id="proof-detail"
          name="proofDetail"
          maxLength={300}
          rows={2}
          value={draft.proofDetail}
          onChange={onFieldChange}
          aria-describedby="proof-help"
        />
        <small id="proof-help">Use this field for private details such as a serial number.</small>
      </div>
    </>
  )
}

export function WhenAndWhere({ draft, onFieldChange, schools, locations }) {
  const now = new Date()
  const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)

  return (
    <>
      <p className="step-description">A whole school or a specific campus location can be used as an area.</p>
      <div className="report-field-row">
        <div className="field">
          <label htmlFor="area">Area (required)</label>
          <select id="area" name="area" value={draft.area} onChange={onFieldChange} aria-describedby="area-help" required disabled={!schools.length && !locations.length}>
            <option value="" disabled>{schools.length || locations.length ? 'Choose an area' : 'Areas unavailable'}</option>
            {schools.length > 0 && (
              <optgroup label="Whole school">
                {schools.map(({ id, name }) => <option key={id} value={`schoolId:${id}`}>{name}</option>)}
              </optgroup>
            )}
            {locations.length > 0 && (
              <optgroup label="Campus location">
                {locations.map(({ id, name }) => <option key={id} value={`locationId:${id}`}>{name}</option>)}
              </optgroup>
            )}
          </select>
          <small id="area-help">At least one area is required.</small>
        </div>
        <div className="field">
          <label htmlFor="approximate-loss">Approximate date and time (optional)</label>
          <input
            id="approximate-loss"
            name="approximateLoss"
            type="datetime-local"
            max={localNow}
            value={draft.approximateLoss}
            onChange={onFieldChange}
          />
        </div>
      </div>
    </>
  )
}
