import { useState } from 'react'
import { useSession } from '../../../shared/session/session.js'
import { Form } from './WorkspaceForm.jsx'

export default function AccountLookup({ apiBase, purpose, account, onAccount }) {
  const { api } = useSession()
  const [searched, setSearched] = useState(false)
  return <div>
    <Form label="Find account" onSave={async (form) => {
      onAccount(null)
      setSearched(false)
      const { data } = await api(apiBase + '/account-lookup', { method: 'POST', body: { email: form.get('email'), purpose } })
      onAccount(data?.status === 'DISABLED' ? null : data)
      setSearched(true)
    }}>
      <label>Reporter email <input name="email" type="email" maxLength={254} required /></label>
    </Form>
    {searched && <p role="status">{account ? 'Selected account: ' + account.name : 'No available verified account found.'}</p>}
  </div>
}
