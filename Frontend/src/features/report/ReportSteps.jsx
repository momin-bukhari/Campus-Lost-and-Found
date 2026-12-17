import Icon from '../../shared/ui/Icon.jsx'
import { steps } from './steps.js'

export default function ReportSteps({ step, furthestStep, onStepChange, busy }) {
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
