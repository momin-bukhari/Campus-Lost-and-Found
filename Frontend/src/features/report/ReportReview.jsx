import { PhotoUploadList } from '../../shared/photos/PhotoUpload.jsx'
import { dispositions, handInMethods } from './reportSubmission.js'
import { steps } from './steps.js'

function formatTime(value, fallback = 'Not provided') {
  if (!value) return fallback

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Invalid date'
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

export default function ReportReview({ type, draft, categoryName, areaName, foundLocationName, deskName, onStepChange, busy, photos }) {
  const details = type === 'found' ? [
    [{ label: 'Report type', value: 'Found item' }],
    [
      { label: 'Category', value: categoryName || 'Classify after submission' },
      { label: 'Description', value: draft.description || 'Not provided' },
    ],
    [
      { label: 'Original found location', value: foundLocationName },
      { label: 'Found date and time', value: formatTime(draft.foundAt, 'Time of submission') },
      ...(draft.locationNote ? [{ label: 'Location note', value: draft.locationNote }] : []),
      { label: 'Disposition', value: dispositions[draft.disposition] },
      ...(draft.disposition === 'DROP_OFF' ? [
        { label: 'Custody desk', value: deskName },
        { label: 'Hand-in method', value: handInMethods[draft.handInMethod] },
      ] : []),
    ],
  ] : [
    [{ label: 'Report type', value: 'Lost item' }],
    [
      { label: 'Category', value: categoryName },
      { label: 'Description', value: draft.description || 'Not provided' },
      { label: 'Ownership proof', value: draft.proofDetail ? 'Provided in private field' : 'Not provided' },
    ],
    [
      { label: 'Area', value: areaName },
      { label: 'Approximate date and time', value: formatTime(draft.approximateLoss) },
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
              {index === 1 && photos.length > 0 && <div>
                <dt className="eyebrow">Private photos</dt>
                <dd><PhotoUploadList photos={photos} /></dd>
              </div>}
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
