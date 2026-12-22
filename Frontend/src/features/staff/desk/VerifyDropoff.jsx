import { useState } from 'react'
import { DeskCommandForm } from '../components/DeskCommand.jsx'
import { field, useDeskCommand } from '../components/desk-command.js'

export default function VerifyDropoff({ endpoint, row, reload }) {
  const [outcome, setOutcome] = useState('PRESENT')
  const command = useDeskCommand()
  return <section>
    <h3>Verify drop-off</h3>
    <DeskCommandForm command={command} reload={reload} label="Record verification" onSubmit={(data) => {
      command.send(endpoint + '/verify', 'POST', {
        expectedVersion: row.version, outcome, note: field(data, 'note'),
        ...(outcome === 'PRESENT' ? { shelf: field(data, 'shelf') } : { reason: field(data, 'reason') }),
      }, reload)
    }}>
      <label>Outcome <select value={outcome} onChange={(event) => setOutcome(event.target.value)}>
        <option value="PRESENT">Present</option><option value="NOT_FOUND">Not found at desk</option>
      </select></label>
      {outcome === 'PRESENT'
        ? <label>Shelf <input name="shelf" maxLength={120} /></label>
        : <label>Reason <textarea name="reason" maxLength={500} /></label>}
      <label>Internal note <textarea name="note" maxLength={1000} /></label>
    </DeskCommandForm>
  </section>
}
