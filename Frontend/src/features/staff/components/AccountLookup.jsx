import { useEffect, useRef, useState } from 'react'
import { useSession } from '../../../shared/session/session.js'
import { Form } from './WorkspaceForm.jsx'

export default function AccountLookup({ apiBase, purpose, account, onAccount }) {
  const { api } = useSession()
  const lookup = useRef(null)
  useEffect(() => () => lookup.current?.abort(), [])
  const [searched, setSearched] = useState(false)
  return <div>
    <Form label="Find account" onSave={async (form) => {
      onAccount(null)
      setSearched(false)
      lookup.current?.abort()
      const controller = new AbortController()
      lookup.current = controller
      const { data } = await api(apiBase + '/account-lookup', {
        method: 'POST', signal: controller.signal, body: { email: form.get('email'), purpose },
      })
      if (!controller.signal.aborted) {
        onAccount(data?.status === 'DISABLED' ? null : data)
        setSearched(true)
      }
    }}>
      <label>Reporter email <input name="email" type="email" maxLength={254} required /></label>
    </Form>
    {searched && <p role="status">{account ? 'Selected account: ' + account.name : 'No available verified account found.'}</p>}
  </div>
}
