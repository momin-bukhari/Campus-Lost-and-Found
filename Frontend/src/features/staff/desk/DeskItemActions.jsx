import SightingControls from '../../catalogue/SightingControls.jsx'
import { DeskCommandForm } from '../components/DeskCommand.jsx'
import { field, useDeskCommand } from '../components/desk-command.js'
import { formatDate, title } from '../workspace-utils.js'
import DeskItemEdit from './DeskItemEdit.jsx'
import MergeItems from './MergeItems.jsx'

function ItemAction({ label, endpoint, version, reload, receive, children, values }) {
  const command = useDeskCommand()
  return <details>
    <summary>{label}</summary>
    <DeskCommandForm command={command} reload={reload} label={label} onSubmit={(data) => {
      command.send(endpoint, 'POST', { expectedVersion: version, ...values(data) }, () => receive(label))
    }}>{children}</DeskCommandForm>
  </details>
}

export default function DeskItemActions({ row, apiBase, endpoint, href, onSaved, reload }) {
  const inPlace = ['IN_PLACE', 'GONE'].includes(row.status)
  const available = !row.mergedIntoId && row.status !== 'WITHDRAWN'
  const missing = row.status === 'NOT_FOUND_AT_DESK' && row.physicalTag
  const expired = ['HELD_AT_DESK', 'IN_PLACE'].includes(row.status) && new Date(row.visibleUntil) <= new Date()
  const actionProps = { version: row.version, reload, receive: () => onSaved('Item record updated.') }

  return <section>
    {row.mergedIntoId && <p>Merged into <a href={href + '/items/' + row.mergedIntoId}>the primary item</a>.</p>}
    <p>Photo classification: {title(row.classificationStatus)}
      {row.prediction?.category && ' · Suggested category ' + row.prediction.category.name}</p>
    {row.finder && <p>Finder <a href={href + '/people/' + row.finder.id}>{row.finder.name}</a></p>}
    {row.contact?.name && <p>Walk-in finder {row.contact.name}</p>}
    {row.locationNote && <p>Find location note: {row.locationNote}</p>}
    {row.handInMethod && <p>Hand-in method: {title(row.handInMethod)}</p>}
    {row.status === 'HELD_AT_DESK' && <p><a href={href + '/handovers/new?item=' + row.id}>Start pickup</a></p>}
    <h3>Internal notes</h3>
    {row.notes.length ? <ul>{row.notes.map((note) => <li key={note.id}>
      <p>{note.body}</p><p>{note.author?.name} · {formatDate(note.createdAt)}</p>
    </li>)}</ul> : <p>No internal notes.</p>}
    <ItemAction {...actionProps} endpoint={endpoint + '/notes'} label="Add internal note"
      values={(data) => ({ text: field(data, 'text') })}>
      <label>Note <textarea name="text" maxLength={1000} required /></label>
    </ItemAction>
    {available && <>
      <details><summary>Edit item details or photos</summary>
        <DeskItemEdit row={row} endpoint={endpoint} onSaved={onSaved} reload={reload} />
      </details>
      <ItemAction {...actionProps} endpoint={endpoint + '/reclassify'} label="Request reclassification" values={() => ({})}>
        <p>A new classification will replace the current category while the photos are processed.</p>
        <label className="staff-check"><input type="checkbox" required /> Confirm reclassification</label>
      </ItemAction>
      {inPlace && !row.desk && <>
        <SightingControls item={row} endpoint={endpoint} reload={reload} onSaved={onSaved} />
        <ItemAction {...actionProps} endpoint={endpoint + '/move-to-desk'} label="Receive at this desk"
          values={(data) => ({ shelf: field(data, 'shelf') })}>
          <label>Shelf <input name="shelf" maxLength={120} /></label>
          <label className="staff-check"><input type="checkbox" required /> Confirm physical receipt</label>
        </ItemAction>
      </>}
      {expired && <ItemAction {...actionProps} endpoint={endpoint + '/relist'} label="Relist item"
        values={(data) => ({ reason: field(data, 'reason') })}>
        <label>Reason <textarea name="reason" maxLength={500} required /></label>
      </ItemAction>}
      {(row.status === 'HELD_AT_DESK' || missing) && <ItemAction {...actionProps} endpoint={endpoint + '/custody'}
        label={missing ? 'Return recovered item to stock' : 'Mark held item missing'}
        values={(data) => ({ action: missing ? 'FOUND_AGAIN' : 'MARK_MISSING', note: field(data, 'note') })}>
        <label>Verification note <textarea name="note" maxLength={1000} required /></label>
      </ItemAction>}
      {row.status !== 'COLLECTED' && <details><summary>Merge duplicate report</summary>
        <MergeItems apiBase={apiBase} row={row} endpoint={endpoint} onSaved={onSaved} reload={reload} />
      </details>}
    </>}
  </section>
}
