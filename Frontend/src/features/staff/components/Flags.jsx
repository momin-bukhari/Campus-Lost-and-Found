import { Form } from './WorkspaceForm.jsx'
import { formatDate } from '../workspace-utils.js'

export default function Flags({ flags, resolve }) {
  return flags.length ? <ul>{flags.map((flag) => <li key={flag.id}>
    {flag.reason} · {formatDate(flag.createdAt)}
    {flag.resolvedAt ? <p>Resolved {formatDate(flag.resolvedAt)} · {flag.resolution}</p> : resolve &&
      <Form label="Resolve flag" onSave={(data) => resolve(flag, data)}>
        <label>Resolution <input name="reason" maxLength={500} required /></label>
      </Form>}
  </li>)}</ul> : <p>No flags.</p>
}
