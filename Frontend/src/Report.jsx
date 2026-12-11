import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import './Report.css'

const steps = [
  { label: 'Report type', caption: 'Lost or found', heading: 'What happened?' },
  { label: 'Item details', caption: 'Describe the item', heading: 'Describe the item' },
  { label: 'When & where', caption: 'Add context', heading: 'When and where?' },
  { label: 'Review', caption: 'Check and submit', heading: 'Review your report' },
]

function ReportSteps({ step, furthestStep, onStepChange }) {
  return (
    <ol className="report-steps" aria-label="Report progress">
      {steps.map(({ label, caption }, index) => (
        <li key={label}>
          <button
            type="button"
            className={index < step ? 'done' : undefined}
            aria-current={index === step ? 'step' : undefined}
            disabled={index === step || index > furthestStep}
            onClick={() => onStepChange(index)}
          >
            <span className="step-number" aria-hidden="true">
              {index < step ? <Icon name="check" size={15} /> : index + 1}
            </span>
            <span><strong>{label}</strong><small>{caption}</small></span>
          </button>
        </li>
      ))}
    </ol>
  )
}

function ReportType() {
  return (
    <>
      <p className="step-description">Start a report for something you lost on campus.</p>
      <ul className="report-choices">
        <li className="report-choice selected">
          <span className="icon-tile"><Icon name="search" /></span>
          <div><strong>I lost an item</strong><small>Describe a missing item for campus desks.</small></div>
          <span className="selected-mark" aria-label="Selected"><Icon name="check" size={16} /></span>
        </li>
        <li className="report-choice">
          <span className="icon-tile"><Icon name="box" /></span>
          <div><strong>I found an item</strong><small>Found-item reporting is unavailable here.</small></div>
        </li>
      </ul>
    </>
  )
}

function ItemDetails({ draft, onFieldChange }) {
  return (
    <>
      <p className="step-description">Include the item name, colour, and details that could help identify it.</p>
      <p className="form-notice" id="category-notice">Category choices are unavailable. You can enter details and continue to review.</p>
      <div className="field">
        <label htmlFor="category">Category (required)</label>
        <select id="category" name="categoryId" aria-describedby="category-notice" required disabled>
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
          value={draft.description}
          onChange={onFieldChange}
        />
      </div>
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

function WhenAndWhere({ draft, onFieldChange }) {
  const now = new Date()
  const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)

  return (
    <>
      <p className="step-description">A whole school or a specific campus location can be used as an area.</p>
      <p className="form-notice" id="area-notice">Campus area choices are unavailable. You can still enter an approximate time.</p>
      <div className="report-field-row">
        <div className="field">
          <label htmlFor="area">Area (required)</label>
          <select id="area" name="areas" aria-describedby="area-notice area-help" required disabled>
            <option value="">Areas unavailable</option>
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

function formatLossTime(value) {
  if (!value) return 'Not provided'

  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

function ReportReview({ draft, onStepChange }) {
  const details = [
    [{ label: 'Report type', value: 'Lost item' }],
    [
      { label: 'Category', value: 'Unavailable · required' },
      { label: 'Description', value: draft.description || 'Not provided' },
      { label: 'Ownership proof', value: draft.proofDetail ? 'Provided in private field' : 'Not provided' },
    ],
    [
      { label: 'Area', value: 'Unavailable · required' },
      { label: 'Approximate date and time', value: formatLossTime(draft.approximateLoss) },
    ],
  ]

  return (
    <>
      <p className="step-description">Check your draft or go back to update any section.</p>
      <div className="report-review">
        {details.map((group, index) => (
          <div className="review-section" key={steps[index].label}>
            <dl>
              {group.map(({ label, value }) => (
                <div key={label}>
                  <dt className="eyebrow">{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <button
              type="button"
              className="text-button"
              aria-label={`Edit ${steps[index].label.toLowerCase()}`}
              onClick={() => onStepChange(index)}
            >
              Edit
            </button>
          </div>
        ))}
      </div>
      <p className="form-notice" id="submission-notice">Submission is unavailable until category and area choices are connected.</p>
    </>
  )
}

export default function Report() {
  const [step, setStep] = useState(0)
  const [furthestStep, setFurthestStep] = useState(0)
  const [draft, setDraft] = useState({ description: '', proofDetail: '', approximateLoss: '' })
  const heading = useRef(null)
  const form = useRef(null)
  const focusHeading = useRef(false)
  const isReview = step === steps.length - 1

  useEffect(() => {
    if (focusHeading.current) {
      heading.current.focus()
      focusHeading.current = false
    }
  }, [step])

  function changeStep(index) {
    if (index > step && !form.current.reportValidity()) return

    focusHeading.current = true
    setStep(index)
    setFurthestStep(Math.max(furthestStep, index))
  }

  function updateField(event) {
    const { name, value } = event.target
    setDraft((previous) => ({ ...previous, [name]: value }))
  }

  return (
    <>
      <header className="page-title page-heading-actions">
        <div>
          <span className="eyebrow">Create a report</span>
          <h1>Report a lost item</h1>
          <p>Tell us what went missing and where you last remember having it.</p>
        </div>
        <a className="text-link report-exit" href="/home"><Icon name="close" size={17} /> Exit report</a>
      </header>
      <div className="report-layout">
        <div className="report-sidebar">
          <ReportSteps step={step} furthestStep={furthestStep} onStepChange={changeStep} />
          <div className="report-privacy">
            <Icon name="shield" />
            <p><strong>Privacy tip</strong> Keep serial numbers and unique proof in the ownership proof field.</p>
          </div>
        </div>
        <section className="report-step" aria-labelledby="report-step-title">
          <span className="eyebrow">Step {step + 1} of {steps.length}</span>
          <h2 id="report-step-title" ref={heading} tabIndex={-1}>{steps[step].heading}</h2>
          <form ref={form} onSubmit={(event) => {
            event.preventDefault()
            if (!isReview) changeStep(step + 1)
          }}>
            {step === 0 && <ReportType />}
            {step === 1 && <ItemDetails draft={draft} onFieldChange={updateField} />}
            {step === 2 && <WhenAndWhere draft={draft} onFieldChange={updateField} />}
            {isReview && <ReportReview draft={draft} onStepChange={changeStep} />}
            <div className="report-actions">
              {step > 0 && (
                <button type="button" className="btn secondary" onClick={() => changeStep(step - 1)}>
                  <Icon name="back" size={16} /> Back
                </button>
              )}
              {isReview ? (
                <button type="submit" className="btn" aria-describedby="submission-notice" disabled>Submit report</button>
              ) : (
                <button type="submit" className="btn">
                  Continue <Icon name="arrow" size={16} />
                </button>
              )}
            </div>
          </form>
        </section>
      </div>
    </>
  )
}
