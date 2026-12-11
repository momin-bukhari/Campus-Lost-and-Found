import Icon from './Icon.jsx'
import './Report.css'

export default function Report() {
  return (
    <>
      <header className="page-title">
        <h1>Report a lost item</h1>
        <p>Tell us what went missing and where you last remember having it.</p>
      </header>
      <div className="report-layout">
        <div className="report-type">
          <span className="icon-tile"><Icon name="search" /></span>
          <h2>I lost an item</h2>
        </div>
        <form className="report-form" onSubmit={(event) => event.preventDefault()}>
          <p className="report-notice" id="report-notice">
            Category and area options need a server connection. Submission is unavailable until they’re connected.
          </p>
          <fieldset>
            <legend>Item details</legend>
            <div className="field">
              <label htmlFor="category">Category (required)</label>
              <select id="category" name="categoryId" aria-describedby="report-notice" required disabled>
                <option value="">Categories unavailable</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="description">Description (optional)</label>
              <textarea
                id="description"
                name="description"
                maxLength={500}
                rows={3}
                aria-describedby="description-help"
              />
              <small id="description-help">Include the item name, colour, or other identifying details.</small>
            </div>
            <div className="field">
              <label htmlFor="proof-detail">Ownership proof (optional)</label>
              <textarea
                id="proof-detail"
                name="proofDetail"
                maxLength={300}
                rows={2}
                aria-describedby="proof-help"
              />
              <small id="proof-help">Use this field for private details such as a serial number.</small>
            </div>
          </fieldset>
          <fieldset>
            <legend>When and where?</legend>
            <div className="report-field-row">
              <div className="field">
                <label htmlFor="area">Area (required)</label>
                <select id="area" name="areas" aria-describedby="report-notice area-help" required disabled>
                  <option value="">Areas unavailable</option>
                </select>
                <small id="area-help">Choose at least one school or campus location.</small>
              </div>
              <div className="field">
                <label htmlFor="approximate-loss">Approximate date and time (optional)</label>
                <input id="approximate-loss" name="approximateLoss" type="datetime-local" />
              </div>
            </div>
          </fieldset>
          <div className="report-actions">
            <button type="submit" className="btn" disabled>Submit report</button>
          </div>
        </form>
      </div>
    </>
  )
}
