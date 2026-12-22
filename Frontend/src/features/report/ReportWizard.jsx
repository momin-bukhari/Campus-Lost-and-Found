import { useEffect, useRef, useState } from 'react'
import { navigate } from '../../app/navigation.js'
import FoundReportFields from './FoundReportFields.jsx'
import ReportReceipt from './ReportReceipt.jsx'
import { dispositions, foundItemInput, handInMethods, reportTitle, validFoundTime, withPhotoSuggestion } from './reportSubmission.js'
import PhotoUpload from '../../shared/photos/PhotoUpload.jsx'
import { useApiResource } from '../../shared/api/useApiResource.js'
import { usePhotoUploads } from '../../shared/photos/usePhotoUploads.js'
import Icon from '../../shared/ui/Icon.jsx'
import { useSession } from '../../shared/session/session.js'
import { steps } from './steps.js'
import ReportSteps from './ReportSteps.jsx'
import { ItemDescription, ItemDetails, ReportType, WhenAndWhere } from './ReportFields.jsx'
import { usePhotoSuggestion } from './usePhotoSuggestion.js'
import ReportReview from './ReportReview.jsx'

const initialDrafts = {
  lost: { area: '', proofDetail: '', approximateLoss: '' },
  found: { foundLocationId: '', foundAt: '', locationNote: '', disposition: '', deskId: '', handInMethod: '' },
}
const firstStep = { step: 0, furthest: 0 }

export default function ReportWizard({ type, sourceItem }) {
  const { api } = useSession()
  const lostUploads = usePhotoUploads('lost', 3)
  const foundUploads = usePhotoUploads('found', 5)
  const found = type === 'found'
  const uploads = found ? foundUploads : lostUploads
  const photosPending = uploads.photos.some((photo) => !photo.staged && !photo.error)
  const photosFailed = uploads.photos.some((photo) => photo.error)
  const photoRequired = found && !uploads.photos.length
  const [skipSeenItem, setSkipSeenItem] = useState(false)
  const [reference, setReference] = useState(null)
  const [referenceError, setReferenceError] = useState('')
  const [referenceAttempt, setReferenceAttempt] = useState(0)
  const [submitErrors, setSubmitErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [receipts, setReceipts] = useState({})
  const submission = useRef({})
  const [progress, setProgress] = useState({})
  const [drafts, setDrafts] = useState(initialDrafts)
  const receipt = receipts[type]
  const submitError = submitErrors[type]
  const { step, furthest } = progress[type] ?? firstStep
  const heading = useRef(null)
  const form = useRef(null)
  const focusHeading = useRef(false)
  const isReview = step === steps.length - 1
  const { categories = [], schools = [], locations = [], desks = [] } = reference ?? {}
  const photoHandle = uploads.photos[0]?.staged?.handle
  const suggestion = usePhotoSuggestion(photoHandle, step === 1 && !receipt)
  const accepted = Boolean(photoHandle && drafts[type].acceptedPhoto === photoHandle)
  const suggestedName = categories.find(({ id }) => id === suggestion?.categoryId)?.name
  const draft = { categoryId: '', description: '', ...withPhotoSuggestion(drafts[type], suggestion, categories, accepted) }
  const missingOptions = found ? !locations.length : !categories.length || (!schools.length && !locations.length)
  const noOptions = found ? step === 2 && !locations.length
    : (step === 1 && !categories.length) || (step === 2 && !schools.length && !locations.length)
  const [areaType, areaId] = (draft.area ?? '').split(':')
  const categoryName = categories.find(({ id }) => id === draft.categoryId)?.name
  const areaName = (areaType === 'schoolId' ? schools : locations).find(({ id }) => id === areaId)?.name
  const foundLocationName = locations.find(({ id }) => id === draft.foundLocationId)?.name
  const deskName = desks.find(({ id }) => id === draft.deskId)?.name
  const ready = found
    ? foundLocationName && validFoundTime(draft.foundAt) && Object.hasOwn(dispositions, draft.disposition)
      && (draft.disposition !== 'DROP_OFF' || (deskName && Object.hasOwn(handInMethods, draft.handInMethod)))
    : categoryName && areaName

  const [similarity, setSimilarity] = useState(null)
  const seenItem = useApiResource(!found && isReview && sourceItem && !skipSeenItem ? '/items/' + sourceItem : null)
  const checkingSource = !found && isReview && sourceItem && !skipSeenItem && !seenItem.response && !seenItem.error
  const similarKey = !found && isReview && categoryName && areaName ? categoryName + ':' + draft.area : null

  useEffect(() => {
    if (!similarKey) return
    const controller = new AbortController()
    api('/lost-requests/check-similar', {
      method: 'POST', signal: controller.signal, body: { categoryId: draft.categoryId, areas: [{ [areaType]: areaId }] },
    }).then(({ data }) => {
      if (!controller.signal.aborted) setSimilarity({ key: similarKey, warning: data.similarOpenRequest })
    }).catch(() => {})
    return () => controller.abort()
  }, [api, similarKey, draft.categoryId, areaType, areaId])

  function setSubmitError(message) {
    setSubmitErrors((previous) => ({ ...previous, [type]: message }))
  }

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
  }, [type, step, receipt])

  function changeStep(index) {
    if (index > step && (noOptions || !form.current.reportValidity())) return

    setSubmitError('')
    focusHeading.current = true
    setProgress((previous) => ({ ...previous, [type]: { step: index, furthest: Math.max(furthest, index) } }))
  }

  function changeType(nextType) {
    setProgress((previous) => ({ ...previous, [nextType]: firstStep }))
    navigate('/report?type=' + nextType, { replace: true })
  }

  function updateField(event) {
    const { name, value } = event.target
    setDrafts((previous) => ({ ...previous, [type]: { ...previous[type], [name]: value } }))
  }

  function acceptSuggestion() {
    setDrafts((previous) => {
      const next = { ...previous[type], acceptedPhoto: photoHandle }
      delete next.categoryId
      return { ...previous, [type]: next }
    })
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (!isReview) {
      changeStep(step + 1)
      return
    }
    if (!ready || checkingSource || photoRequired || photosPending || photosFailed || submitting || submission.current[type]?.pending) return

    const handles = uploads.photos.map(({ staged }) => staged.handle)
    const input = found ? foundItemInput(draft, handles) : {
      categoryId: draft.categoryId,
      areas: [{ [areaType]: areaId }],
      description: draft.description.trim() || undefined,
      proofDetail: draft.proofDetail.trim() || undefined,
      photos: handles.length ? handles.map((handle) => ({ handle })) : undefined,
      seenItemToken: seenItem.response?.data.seenItemToken,
      approximateLoss: draft.approximateLoss ? new Date(draft.approximateLoss).toISOString() : undefined,
    }
    const signature = JSON.stringify(input)
    // Preserve the key when retrying the same draft after an uncertain response.
    const previous = submission.current[type]
    const key = previous?.signature === signature ? previous.key : crypto.randomUUID()
    submission.current[type] = { signature, key, pending: true }
    setSubmitting(true)
    setSubmitError('')
    try {
      const { data } = await api(found ? '/found-items' : '/lost-requests', {
        method: 'POST',
        body: input,
        headers: { 'Idempotency-Key': key, 'X-Human-Activity': 'true' },
      })
      focusHeading.current = true
      setReceipts((previousReceipts) => ({ ...previousReceipts, [type]: data }))
    } catch (error) {
      if (error.code === 'INVALID_UPLOAD') {
        uploads.markUnavailable()
        setSubmitError('A photo upload is unavailable. Edit item details to upload your photos again or remove them.')
      } else if (error.code === 'INVALID_SEEN_ITEM') {
        setSkipSeenItem(true)
        setSubmitError('The catalogue view expired. Submit again to file the report.')
      } else {
        setSubmitError(error.message)
      }
    } finally {
      submission.current[type].pending = false
      setSubmitting(false)
    }
  }

  if (receipt) return <ReportReceipt type={type} receipt={receipt} heading={heading} />

  return (
    <>
      <header className="page-title page-heading-actions">
        <div>
          <span className="eyebrow">Create a report</span>
          <h1>{reportTitle(type)}</h1>
          <p>{found ? 'Tell us what you found and where you left it.' : 'Tell us what went missing and where you last remember having it.'}</p>
        </div>
        <a className="text-link report-exit" href="/home"><Icon name="close" size={17} /> Exit report</a>
      </header>
      <div className="report-layout">
        <div className="report-sidebar">
          <ReportSteps step={step} furthestStep={furthest} onStepChange={changeStep} busy={submitting} />
          <div className="report-privacy">
            <Icon name="shield" />
            <p><strong>Privacy tip</strong> {found ? 'Avoid including names or contact details in photos or notes.' : 'Keep serial numbers and unique proof in the ownership proof field.'}</p>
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
            {reference && missingOptions && (
              <p className="form-notice">{found ? 'A listed location is required to submit a found report.' : 'A category and an area must be available before you can submit a report.'}</p>
            )}
            {step === 0 && <ReportType type={type} onChange={changeType} />}
            {step === 1 && <>
              <PhotoUpload uploads={uploads} label={found ? 'Photos (required)' : 'Photos (optional)'} />
              <p className="form-notice" role="status">
                {!suggestion ? 'Add a photo for category and description suggestions.'
                  : suggestion.status === 'pending' ? 'Checking the first photo… You can also enter details manually.'
                  : suggestion.status === 'unavailable' || !suggestedName ? 'Photo suggestions are unavailable. Enter details manually.'
                  : !suggestion.description && suggestedName.trim().toLowerCase() === 'other'
                    ? 'No specific category matched. Choose a category below.'
                  : <>
                    First photo suggests <strong>{suggestedName}</strong>
                    {suggestion.description && suggestion.description !== suggestedName && <> ({suggestion.description})</>}
                    {' '}with a category score of {Math.round(suggestion.score * 100)}%.{' '}
                    {suggestion.status === 'uncertain' && !accepted
                      ? <>Low confidence. Choose a category below or{' '}
                        <button type="button" className="text-button" onClick={acceptSuggestion}>Use suggestion</button>
                      </>
                      : 'Review the category and description before continuing.'}
                  </>}
              </p>
              {found ? <>
                <div className="field">
                  <label htmlFor="category">Category (optional)</label>
                  <select id="category" name="categoryId" value={draft.categoryId} onChange={updateField}>
                    <option value="">Classify after submission</option>
                    {categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </select>
                </div>
                <ItemDescription description={draft.description} onFieldChange={updateField} />
              </> : <ItemDetails draft={draft} onFieldChange={updateField} categories={categories} />}
            </>}
            {step === 2 && (found
              ? <FoundReportFields draft={draft} onFieldChange={updateField} locations={locations} desks={desks} />
              : <WhenAndWhere draft={draft} onFieldChange={updateField} schools={schools} locations={locations} />)}
            {isReview && <ReportReview type={type} draft={draft} categoryName={categoryName} areaName={areaName}
              foundLocationName={foundLocationName} deskName={deskName}
              onStepChange={changeStep} busy={submitting} photos={uploads.photos} />}
            {isReview && !found && similarity?.key === similarKey && similarity.warning &&
              <p className="form-notice" role="status">You already have a similar open report. You can still submit this report.</p>}
            {checkingSource && <p role="status">Checking the viewed item…</p>}
            {isReview && photoRequired && <p className="form-notice" role="alert">Add at least one photo in item details.</p>}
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
                <button type="submit" className="btn" disabled={submitting || !ready || checkingSource || photoRequired || photosPending || photosFailed}>
                  {submitting ? 'Submitting…' : 'Submit report'}
                </button>
              ) : (
                <button type="submit" className="btn" disabled={noOptions}>
                  {step === 1 && (photosPending || suggestion?.status === 'pending') ? 'Continue without suggestions' : 'Continue'} <Icon name="arrow" size={16} />
                </button>
              )}
            </div>
          </form>
        </section>
      </div>
    </>
  )
}
