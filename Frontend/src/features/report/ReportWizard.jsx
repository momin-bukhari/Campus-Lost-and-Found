import { useEffect, useRef, useState } from 'react'
import PhotoUpload from '../../shared/photos/PhotoUpload.jsx'
import { usePhotoUploads } from '../../shared/photos/usePhotoUploads.js'
import Icon from '../../shared/ui/Icon.jsx'
import { useSession } from '../../shared/session/session.js'
import { steps } from './steps.js'
import ReportSteps from './ReportSteps.jsx'
import { ItemDetails, ReportType, WhenAndWhere } from './ReportFields.jsx'
import ReportReview from './ReportReview.jsx'

export default function ReportWizard() {
  const { api } = useSession()
  const uploads = usePhotoUploads('lost', 3)
  const photosPending = uploads.photos.some((photo) => !photo.staged && !photo.error)
  const photosFailed = uploads.photos.some((photo) => photo.error)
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
    if (!categoryName || !areaName || photosPending || photosFailed || submission.current?.pending) return

    const input = {
      categoryId: draft.categoryId,
      areas: [{ [areaType]: areaId }],
      description: draft.description.trim() || undefined,
      proofDetail: draft.proofDetail.trim() || undefined,
      photos: uploads.photos.length ? uploads.photos.map(({ staged }) => ({ handle: staged.handle })) : undefined,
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
      if (error.code === 'INVALID_UPLOAD') {
        uploads.markUnavailable()
        setSubmitError('A photo upload is unavailable. Edit item details to upload your photos again or remove them.')
      } else {
        setSubmitError(error.message)
      }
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
            {step === 1 && <>
              <ItemDetails draft={draft} onFieldChange={updateField} categories={categories} />
              <PhotoUpload uploads={uploads} label="Photos (optional)" />
            </>}
            {step === 2 && <WhenAndWhere draft={draft} onFieldChange={updateField} schools={schools} locations={locations} />}
            {isReview && <ReportReview draft={draft} categoryName={categoryName} areaName={areaName} onStepChange={changeStep} busy={submitting} photos={uploads.photos} />}
            {isReview && !submitError && photosFailed && (
              <p className="form-notice" role="alert">Edit item details to retry or remove photos that could not be uploaded.</p>
            )}
            {submitError && <p className="form-notice" role="alert">{submitError}</p>}
            <div className="report-actions">
              {step > 0 && (
                <button type="button" className="btn secondary" onClick={() => changeStep(step - 1)} disabled={submitting}>
                  <Icon name="back" size={16} /> Back
                </button>
              )}
              {isReview ? (
                <button type="submit" className="btn" disabled={submitting || !categoryName || !areaName || photosPending || photosFailed}>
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
