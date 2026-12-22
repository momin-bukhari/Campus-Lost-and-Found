import MatchList from '../personal-reports/MatchList.jsx'
import { recordHref } from '../activity/activityRoutes.js'
import Icon from '../../shared/ui/Icon.jsx'

const statuses = {
  IN_PLACE: 'In place',
  PENDING_DESK: 'Awaiting desk verification',
}

const classification = {
  PENDING: 'Pending',
  CLASSIFIED: 'Classified',
  UNCERTAIN: 'Uncertain',
  CORRECTED: 'Corrected by the desk',
}

export default function ReportReceipt({ type, receipt, heading }) {
  const found = type === 'found'

  return <section className="page-title report-confirmation">
    <span className="icon-tile"><Icon name="check" /></span>
    <h1 ref={heading} tabIndex={-1}>{found ? 'Found report submitted' : 'Lost report submitted'}</h1>
    <p>Your report reference is <strong>{receipt.referenceNumber}</strong>.</p>
    {found ? <>
      <p>Status: <strong>{statuses[receipt.status] ?? receipt.status}</strong></p>
      {receipt.classificationStatus && <p>Photo classification: {classification[receipt.classificationStatus] ?? receipt.classificationStatus}</p>}
      {receipt.nextStep === 'AWAIT_DESK_VERIFICATION' && (
        <p>{receipt.desk?.name ?? 'The selected desk'} still needs to confirm it has the item.</p>
      )}
      {receipt.nextStep === 'MONITOR_REPORT' && (
        <p>Keep this reference. If the item is moved or collected, contact a campus lost and found desk.</p>
      )}
      <a className="btn yellow" href={recordHref('found', receipt.id)}>View found report <Icon name="arrow" size={16} /></a>
    </> : <>
      {receipt.warnings?.includes('SIMILAR_OPEN_REQUEST') && <p>You have another open report covering a similar loss.</p>}
      <a className="btn yellow" href={recordHref('lost', receipt.id)}>View lost report <Icon name="arrow" size={16} /></a>
      <MatchList endpoint={'/lost-requests/' + receipt.id} requestId={receipt.id} />
    </>}
  </section>
}
