import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { useSession } from './session.js'
import './Report.css'

const steps = [
  { label: 'Report type', caption: 'Lost or found', heading: 'What happened?' },
  { label: 'Item details', caption: 'Describe the item', heading: 'Describe the item' },
  { label: 'When & where', caption: 'Add context', heading: 'When and where?' },
  { label: 'Review', caption: 'Check and submit', heading: 'Review your report' },
]

function ReportSteps({ step, furthestStep, onStepChange, busy }) {
  return (
    <ol className="report-steps" aria-label="Report progress">
      {steps.map(({ label, caption }, index) => (
        <li key={label}>
          <button
            type="button"
            className={index < step ? 'done' : undefined}
            aria-current={index === step ? 'step' : undefined}
            disabled={busy || index === step || index > furthestStep}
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

function ItemDetails({ draft, onFieldChange, categories }) {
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

function WhenAndWhere({ draft, onFieldChange, schools, locations }) {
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

function formatLossTime(value) {
  if (!value) return 'Not provided'

  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

function ReportReview({ draft, categoryName, areaName, onStepChange, busy }) {
  const details = [
    [{ label: 'Report type', value: 'Lost item' }],
    [
      { label: 'Category', value: categoryName },
      { label: 'Description', value: draft.description || 'Not provided' },
      { label: 'Ownership proof', value: draft.proofDetail ? 'Provided in private field' : 'Not provided' },
    ],
    [
      { label: 'Area', value: areaName },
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
              disabled={busy}
            >
              Edit
            </button>
          </div>
        ))}
      </div>
    </>
  )
}

function ReportWizard() {
  const { api } = useSession()
  const [reference, setReference] = useState(null)
  const [referenceError, setReferenceError] = useState('')
  const [referenceAttempt, setReferenceAttempt] = useState(0)
  const [submitError, setSubmitError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [receipt, setReceipt] = useState(null)
  const submission = useRef(null)
  const [step, setStep] = useState(0)
  const [furthestStep, setFurthestStep] = useState(0)
  const [draft, setDraft] = useState({ categoryId: '', area: '', description: '', proofDetail: '', approximateLoss: '' })
  const heading = useRef(null)
  const form = useRef(null)
  const focusHeading = useRef(false)
  const isReview = step === steps.length - 1
  const { categories = [], schools = [], locations = [] } = reference ?? {}
  const noOptions = (step === 1 && !categories.length)
    || (step === 2 && !schools.length && !locations.length)
  const [areaType, areaId] = draft.area.split(':')
  const categoryName = categories.find(({ id }) => id === draft.categoryId)?.name
  const areaName = (areaType === 'schoolId' ? schools : locations).find(({ id }) => id === areaId)?.name

  useEffect(() => {
    const controller = new AbortController()
    api('/reference', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setReference(data) })
      .catch((error) => { if (!controller.signal.aborted) setReferenceError(error.message) })
    return () => controller.abort()
  }, [api, referenceAttempt])

  useEffect(() => {
    if (focusHeading.current && heading.current) {
      heading.current.focus()
      focusHeading.current = false
    }
  }, [step, receipt])

  function changeStep(index) {
    if (index > step && (noOptions || !form.current.reportValidity())) return

    setSubmitError('')
    focusHeading.current = true
    setStep(index)
    setFurthestStep(Math.max(furthestStep, index))
  }

  function updateField(event) {
    const { name, value } = event.target
    setDraft((previous) => ({ ...previous, [name]: value }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (!isReview) {
      changeStep(step + 1)
      return
    }
    if (!categoryName || !areaName || submission.current?.pending) return

    const input = {
      categoryId: draft.categoryId,
      areas: [{ [areaType]: areaId }],
      description: draft.description.trim() || undefined,
      proofDetail: draft.proofDetail.trim() || undefined,
      approximateLoss: draft.approximateLoss ? new Date(draft.approximateLoss).toISOString() : undefined,
    }
    const signature = JSON.stringify(input)
    // Preserve the key when retrying the same draft after an uncertain response.
    const key = submission.current?.signature === signature ? submission.current.key : crypto.randomUUID()
    submission.current = { signature, key, pending: true }
    setSubmitting(true)
    setSubmitError('')
    try {
      const { data } = await api('/lost-requests', {
        method: 'POST',
        body: input,
        headers: { 'Idempotency-Key': key, 'X-Human-Activity': 'true' },
      })
      focusHeading.current = true
      setReceipt(data.referenceNumber)
    } catch (error) {
      setSubmitError(error.message)
    } finally {
      submission.current.pending = false
      setSubmitting(false)
    }
  }

  if (receipt) {
    return (
      <section className="page-title report-confirmation">
        <span className="icon-tile"><Icon name="check" /></span>
        <h1 ref={heading} tabIndex={-1}>Lost report submitted</h1>
        <p>Your report reference is <strong>{receipt}</strong>.</p>
        <a className="btn yellow" href="/activity?tab=reports">My activity <Icon name="arrow" size={16} /></a>
      </section>
    )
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
          <ReportSteps step={step} furthestStep={furthestStep} onStepChange={changeStep} busy={submitting} />
          <div className="report-privacy">
            <Icon name="shield" />
            <p><strong>Privacy tip</strong> Keep serial numbers and unique proof in the ownership proof field.</p>
          </div>
        </div>
        <section className="report-step" aria-labelledby="report-step-title">
          <span className="eyebrow">Step {step + 1} of {steps.length}</span>
          <h2 id="report-step-title" ref={heading} tabIndex={-1}>{steps[step].heading}</h2>
          <form ref={form} onSubmit={handleSubmit}>
            {!reference && (
              <p className="form-notice" role="status">
                {referenceError || 'Loading report options…'}
                {referenceError && (
                  <> <button type="button" className="text-button" onClick={() => {
                    setReferenceError('')
                    setReferenceAttempt((attempt) => attempt + 1)
                  }}>Try again</button></>
                )}
              </p>
            )}
            {reference && (!categories.length || (!schools.length && !locations.length)) && (
              <p className="form-notice">A category and an area must be available before you can submit a report.</p>
            )}
            {step === 0 && <ReportType />}
            {step === 1 && <ItemDetails draft={draft} onFieldChange={updateField} categories={categories} />}
            {step === 2 && <WhenAndWhere draft={draft} onFieldChange={updateField} schools={schools} locations={locations} />}
            {isReview && <ReportReview draft={draft} categoryName={categoryName} areaName={areaName} onStepChange={changeStep} busy={submitting} />}
            {submitError && <p className="form-notice" role="alert">{submitError}</p>}
            <div className="report-actions">
              {step > 0 && (
                <button type="button" className="btn secondary" onClick={() => changeStep(step - 1)} disabled={submitting}>
                  <Icon name="back" size={16} /> Back
                </button>
              )}
              {isReview ? (
                <button type="submit" className="btn" disabled={submitting || !categoryName || !areaName}>
                  {submitting ? 'Submitting…' : 'Submit report'}
                </button>
              ) : (
                <button type="submit" className="btn" disabled={noOptions}>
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


export default function Report() {
  const { user, restoring } = useSession()

  if (user?.role === 'REPORTER' && user.status === 'ACTIVE') {
    return <ReportWizard key={user.id} />
  }

  return (
    <header className="page-title report-confirmation">
      <span className="eyebrow">Create a report</span>
      <h1>Report a lost item</h1>
      {restoring ? (
        <p role="status">Checking your session…</p>
      ) : user ? (
        <p>An active reporter account is required to submit lost reports.</p>
      ) : (
        <>
          <p>Sign in with your Foundry account to submit a lost report.</p>
          <a className="btn yellow" href="/sign-in?next=%2Freport%3Ftype%3Dlost">Sign in <Icon name="arrow" size={16} /></a>
        </>
      )}
    </header>
  )
}
