import { useState } from 'react'
import { useSession } from '../../../shared/session/session.js'
import Counters from './Counters.jsx'
import Resource from '../components/Resource.jsx'
import { Form } from '../components/WorkspaceForm.jsx'
import Flags from '../components/Flags.jsx'
import { Pager, Table } from '../components/WorkspaceControls.jsx'
import RecordTable from '../records/RecordTable.jsx'
import { formatDate, recordKinds, title } from '../workspace-utils.js'

export default function DeskPerson({ id, apiBase, href }) {
  const { api } = useSession()
  const [revision, setRevision] = useState(0)
  const [offset, setOffset] = useState(0)
  const endpoint = apiBase + '/people/' + id
  return <Resource path={endpoint + '?offset=' + offset} revision={revision}>{(profile) => <>
    <h2>{profile.name}</h2>
    <Counters counts={profile.counts} />
    <Form label="File participant flag" onSave={async (data, form) => {
      await api(endpoint + '/flags', { method: 'POST', body: { reason: data.get('reason') } })
      form.reset()
      setRevision((value) => value + 1)
    }}>
      <label>Reason <input name="reason" required maxLength={500} /></label>
    </Form>
    <h3>Flags at this desk</h3>
    <Flags flags={profile.flags} />
    {recordKinds.map((kind) => <section key={kind}><h3>{title(kind)}</h3>
      <RecordTable kind={kind} rows={profile[kind]} href={href} />
    </section>)}
    <h3>Claims</h3>
    <Table headers={['Item', 'Status', 'Date']} rows={profile.claims.map((row) => [
      row.id, <a href={href + '/items/' + row.foundItem.id}>{row.foundItem.referenceNumber}</a>,
      title(row.status), formatDate(row.createdAt),
    ])} />
    <Pager offset={offset} setOffset={setOffset} full={[...recordKinds, 'flags', 'claims'].some((kind) => profile[kind].length === 25)} />
  </>}</Resource>
}
