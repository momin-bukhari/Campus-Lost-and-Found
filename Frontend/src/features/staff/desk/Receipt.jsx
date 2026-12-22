import { useState } from 'react'
import { navigate } from '../../../app/navigation.js'
import { DeskCommandForm } from '../components/DeskCommand.jsx'
import { collectorInput, field, useDeskCommand } from '../components/desk-command.js'
import Resource from '../components/Resource.jsx'
import { PrintButton } from '../components/WorkspaceControls.jsx'
import { formatDate } from '../workspace-utils.js'
import { CollectorSelector, WalkInFields } from './Collector.jsx'

export function Receipt({ row, href }) {
  const reference = row.item?.referenceNumber
  const itemReference = typeof reference === 'number'
    ? 'FR-' + String(reference).padStart(5, '0')
    : reference

  return <>
    <section className="staff-print-receipt">
      <h2>Pickup receipt</h2>
      <p>Receipt {row.id}</p>
      <p>Item {itemReference}</p>
      <p>Collector {row.recipient?.name}</p>
      <p>Desk {row.item?.desk?.name}</p>
      <p>Recorded by {row.operator?.name} · {formatDate(row.handedOverAt)}</p>
      <p>{row.reversedAt ? 'Reversed ' + formatDate(row.reversedAt) : 'Collected'}</p>
    </section>
    <div className="staff-controls">
      <PrintButton>Print receipt</PrintButton>
      <a href={href + '/handovers'}>Handover history</a>
      {row.replacesHandoverId && <a href={href + '/handovers/' + row.replacesHandoverId}>Original receipt</a>}
    </div>
  </>
}

function ReceiptActions({ row, endpoint, apiBase, href, reload }) {
  const [action, setAction] = useState('')
  const [mode, setMode] = useState('account')
  const [account, setAccount] = useState(null)
  const command = useDeskCommand()
  if (row.reversedAt || row.item?.status !== 'COLLECTED' || !command.writable) return null

  function submit(form) {
    const body = { expectedVersion: row.item.version, reason: field(form, 'reason') }
    if (action === 'reverse') {
      command.send(endpoint + '/reverse', 'POST', body, reload)
    } else {
      command.send(endpoint, 'PATCH', { ...body, ...collectorInput(form, mode, account) },
        (replacement) => navigate(href + '/handovers/' + replacement.id))
    }
  }

  return <section className="staff-receipt-actions">
    <h3>Manage collection</h3>
    <div className="staff-controls">
      <button type="button" disabled={command.busy} onClick={() => setAction('correct')}>Correct collector</button>
      <button type="button" disabled={command.busy} onClick={() => setAction('reverse')}>Reverse pickup</button>
    </div>
    {action === 'correct' && <CollectorSelector mode={mode} setMode={setMode} account={account} setAccount={setAccount}
      apiBase={apiBase} disabled={command.busy} />}
    {action && <DeskCommandForm key={action} command={command} reload={reload} label={action === 'reverse' ? 'Reverse pickup' : 'Replace receipt'}
      onSubmit={submit}>
      {action === 'correct' && mode === 'walk-in' && <WalkInFields />}
      <label>Reason <textarea name="reason" maxLength={500} required /></label>
      <label className="staff-check"><input type="checkbox" required /> Confirm {action === 'reverse' ? 'reversal' : 'correction'}</label>
    </DeskCommandForm>}
  </section>
}

export default function ReceiptDetail({ apiBase, id, href }) {
  const [revision, setRevision] = useState(0)
  const endpoint = apiBase + '/handovers/' + id
  return <Resource path={endpoint} revision={revision}>{(row) => <>
    <Receipt row={row} href={href} />
    <ReceiptActions row={row} endpoint={endpoint} apiBase={apiBase} href={href} reload={() => setRevision((value) => value + 1)} />
  </>}</Resource>
}
