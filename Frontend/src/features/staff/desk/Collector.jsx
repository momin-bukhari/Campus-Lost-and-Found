import AccountLookup from '../components/AccountLookup.jsx'

export function CollectorSelector({ mode, setMode, account, setAccount, apiBase, disabled }) {
  return <>
    <label>Collector <select value={mode} disabled={disabled} onChange={(event) => {
      setAccount(null)
      setMode(event.target.value)
    }}>
      <option value="account">Verified account</option><option value="walk-in">Walk-in</option>
    </select></label>
    {mode === 'account' && <AccountLookup apiBase={apiBase} purpose="PICKUP" account={account} onAccount={setAccount} />}
  </>
}

export function WalkInFields() {
  return <>
    <label>Collector name <input name="recipientName" maxLength={120} required /></label>
    <label>Participant type <select name="participantType" required>
      <option value="">Choose type</option><option value="STUDENT">Student</option>
      <option value="FACULTY_OR_STAFF">Faculty or staff</option><option value="VISITOR">Visitor</option>
    </select></label>
    <label>ID type <input name="recipientIdType" maxLength={40} required /></label>
    <label>ID number <input name="recipientIdNumber" maxLength={100} required /></label>
  </>
}
