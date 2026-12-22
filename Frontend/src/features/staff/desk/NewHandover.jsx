import { useState } from 'react'
import { usePageUrl } from '../../../app/navigation.js'
import { useSession } from '../../../shared/session/session.js'
import { DeskCommandForm } from '../components/DeskCommand.jsx'
import { collectorInput, field, useDeskCommand } from '../components/desk-command.js'
import Resource from '../components/Resource.jsx'
import { QueryForm } from '../components/WorkspaceControls.jsx'
import { CollectorSelector, WalkInFields } from './Collector.jsx'
import { Receipt } from './Receipt.jsx'

function ItemSelection({ apiBase, href }) {
  const [query, setQuery] = useState({})
  const [cursors, setCursors] = useState([])
  const params = new URLSearchParams({ status: 'HELD_AT_DESK', ...query })
  if (cursors.length) params.set('cursor', cursors.at(-1))
  return <>
    <QueryForm fields={[[ 'tag', 'Physical tag' ], [ 'reference', 'Found report reference' ]]}
      onSearch={(value) => { setQuery(value); setCursors([]) }} />
    <Resource path={apiBase + '/items?' + params}>{(items, paging) => <>
      {items.length ? <ul>{items.map((item) => <li key={item.id}>
        <a href={href + '/handovers/new?item=' + item.id}>{item.referenceNumber} · {item.physicalTag}</a>
      </li>)}</ul> : <p>No held items match.</p>}
      <div className="staff-controls">
        <button type="button" disabled={!cursors.length} onClick={() => setCursors(cursors.slice(0, -1))}>Previous</button>
        <button type="button" disabled={!paging.nextCursor}
          onClick={() => setCursors([...cursors, paging.nextCursor])}>Next</button>
      </div>
    </>}</Resource>
  </>
}

function VerifyCollector({ row, apiBase, onPreview }) {
  const { api, user } = useSession()
  const [mode, setMode] = useState('account')
  const [account, setAccount] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function preview(form) {
    setBusy(true)
    setError('')
    try {
      const identity = collectorInput(form, mode, account)
      const input = { itemId: row.id, ...identity }
      const { data } = await api(apiBase + '/handover-preview', { method: 'POST', body: input })
      onPreview({ data, input, note: field(form, 'note') })
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  }

  const writable = user.status === 'ACTIVE'
  return <>
    <CollectorSelector mode={mode} setMode={setMode} account={account} setAccount={setAccount} apiBase={apiBase} disabled={busy || !writable} />
    <DeskCommandForm command={{ busy, writable }} label="Review pickup" onSubmit={preview}>
      {mode === 'walk-in' && <WalkInFields />}
      <label>How did you verify ownership? <textarea name="note" maxLength={1000} required /></label>
    </DeskCommandForm>
    {error && <p role="alert">{error}</p>}
  </>
}

function PickupReview({ review, row, apiBase, onBack, onReceipt }) {
  const command = useDeskCommand()
  const { data, input, note } = review
  return <section>
    <h3>Confirm pickup for {data.collector.name}</h3>
    <p>{row.referenceNumber} · {row.physicalTag}</p>
    <p>{data.hadClaim ? 'Collector has an active claim.' : 'Collector has no prior active claim.'}</p>
    {data.otherActiveClaimCount > 0 && <p>{data.otherActiveClaimCount} other active claims will close.</p>}
    {data.collector.restricted && <p>Collector account is restricted.</p>}
    {data.collector.hasActiveFlag && <p>Collector has an unresolved desk flag.</p>}
    {data.finderIsCollector && <p>Collector originally reported this item.</p>}
    {data.activeClaims.length > 0 && <ul>{data.activeClaims.map((claim) => <li key={claim.id}>
      {claim.claimant.name} · {claim.proof}
    </li>)}</ul>}
    <button type="button" disabled={command.busy} onClick={onBack}>Change collector</button>
    <DeskCommandForm command={command} reload={onBack} label="Complete pickup" onSubmit={(form) => {
      command.send(apiBase + '/handovers', 'POST', {
        ...input, note, expectedVersion: data.item.version, closeLostRequestId: field(form, 'closeLostRequestId'),
      }, onReceipt)
    }}>
      {data.compatibleOpenLostRequests.length > 0 && <label>Close a compatible lost request <select name="closeLostRequestId">
        <option value="">Keep all lost requests open</option>
        {data.compatibleOpenLostRequests.map((loss) => <option key={loss.id} value={loss.id}>
          {typeof loss.referenceNumber === 'number' ? 'LR-' + String(loss.referenceNumber).padStart(5, '0') : loss.referenceNumber}
        </option>)}
      </select></label>}
      {data.compatibleOpenLostRequests.some((loss) => loss.proofDetail) && <ul>
        {data.compatibleOpenLostRequests.filter((loss) => loss.proofDetail).map((loss) => <li key={loss.id}>
          Loss {loss.referenceNumber} proof: {loss.proofDetail}
        </li>)}
      </ul>}
      <label className="staff-check"><input type="checkbox" required /> I verified the collector’s ownership in person</label>
    </DeskCommandForm>
  </section>
}

function CollectItem({ row, apiBase, href }) {
  const [review, setReview] = useState(null)
  const [receipt, setReceipt] = useState(null)
  if (receipt) return <Receipt row={receipt} href={href} />
  if (row.status !== 'HELD_AT_DESK') return <p>Only items held at this desk can be handed over.</p>

  return review
    ? <PickupReview review={review} row={row} apiBase={apiBase} onBack={() => setReview(null)} onReceipt={setReceipt} />
    : <section><h3>{row.referenceNumber} · {row.physicalTag}</h3>
      <VerifyCollector row={row} apiBase={apiBase} onPreview={setReview} />
    </section>
}

export default function NewHandover({ apiBase, href }) {
  const item = usePageUrl().searchParams.get('item')
  return <section>
    <h2>Record a pickup</h2>
    {item ? <>
      <p><a href={href + '/handovers/new'}>Choose another item</a></p>
      <Resource path={apiBase + '/items/' + encodeURIComponent(item)}>
        {(row) => <CollectItem key={row.id} row={row} apiBase={apiBase} href={href} />}
      </Resource>
    </> : <ItemSelection apiBase={apiBase} href={href} />}
  </section>
}
