import { RecordFacts, RecordPhotos } from '../../activity/RecordSummary.jsx'
import MatchList from '../../personal-reports/MatchList.jsx'
import { DeskCommandForm } from '../components/DeskCommand.jsx'
import { field, useDeskCommand } from '../components/desk-command.js'
import { formatDate, title } from '../workspace-utils.js'

export default function DeskLossActions({ row, endpoint, href, onSaved, reload, campus }) {
  const note = useDeskCommand()
  const close = useDeskCommand()
  const version = { expectedUpdatedAt: row.updatedAt }
  return <section>
    <RecordFacts entries={[
      ['Requester', row.requester?.name ?? row.contact?.name], ['Email', row.requester?.email ?? row.contact?.email],
      ['Phone', row.contact?.phone], ['Private proof', row.proofDetail], ['Expires', formatDate(row.expiresAt)],
    ]} />
    <h3>Report photos</h3><RecordPhotos photos={row.photos} />
    {row.history?.length > 0 && <><h3>Report history</h3><ul>
      {row.history.map(({ action, createdAt }) => <li key={action + createdAt}>
        {title(action.split('.').at(-1))} · {formatDate(createdAt)}
      </li>)}
    </ul></>}
    <h3>Internal notes</h3>
    {row.notes?.length ? <ul>{row.notes.map((entry) => <li key={entry.id}>
      <p>{entry.body}</p><p>{entry.author?.name} · {formatDate(entry.createdAt)}</p>
    </li>)}</ul> : <p>No internal notes.</p>}
    {!campus && <>
      <DeskCommandForm command={note} reload={reload} label="Add internal note" onSubmit={(data) => {
        note.send(endpoint + '/notes', 'POST', { ...version, text: field(data, 'text') }, () => onSaved('Note added.'))
      }}>
        <label>Note <textarea name="text" maxLength={1000} required /></label>
      </DeskCommandForm>
      {row.status === 'OPEN' && <>
        <MatchList endpoint={endpoint} requestId={row.id} staffHref={href} />
        <details><summary>Close lost report on behalf of requester</summary>
          <DeskCommandForm command={close} reload={reload} label="Close lost report" onSubmit={(data) => {
            close.send(endpoint + '/close', 'POST', { ...version, reason: field(data, 'reason') }, () => onSaved('Lost report closed.'))
          }}>
            <label>Reason <select name="reason" required>
              <option value="">Choose reason</option><option value="FOUND">Found</option><option value="NOT_NEEDED">No longer needed</option>
            </select></label>
          </DeskCommandForm>
        </details>
      </>}
    </>}
  </section>
}
