import { PhotoUploadList } from '../../shared/photos/PhotoUpload.jsx'
import { steps } from './steps.js'

function formatLossTime(value) {
  if (!value) return 'Not provided'

  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

export default function ReportReview({ draft, categoryName, areaName, onStepChange, busy, photos }) {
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
