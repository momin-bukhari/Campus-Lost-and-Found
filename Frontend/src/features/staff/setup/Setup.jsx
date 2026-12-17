import AuditPage from '../audit/AuditPage.jsx'
import RecordDetail from '../records/RecordDetail.jsx'
import Records from '../records/Records.jsx'
import { Tabs } from '../components/WorkspaceControls.jsx'
import Accounts from './Accounts.jsx'
import ReferencePage from './ReferencePage.jsx'
import Settings from './Settings.jsx'
import { title } from '../workspace-utils.js'

const referenceKinds = ['desks', 'locations', 'schools', 'categories']

export default function Setup({ parts }) {
  const [, section, id, record] = parts
  return <>
    <h1>Campus setup</h1>
    <Tabs>
      <a href="/setup">Reference data</a><a href="/setup/accounts">Accounts</a><a href="/setup/settings">Settings</a>
      <a href="/setup/records">Campus records</a><a href="/setup/audit">Audit</a>
    </Tabs>
    {(!section || section === 'reference') && <>
      <Tabs>{referenceKinds.map((kind) => <a key={kind} href={'/setup/reference/' + kind}>{title(kind)}</a>)}</Tabs>
      {(!id || referenceKinds.includes(id)) && <ReferencePage key={id ?? 'desks'} kind={id ?? 'desks'} />}
    </>}
    {section === 'accounts' && <Accounts id={id} />}
    {section === 'settings' && <Settings />}
    {section === 'audit' && <AuditPage apiBase="/super" />}
    {section === 'records' && (record ? <RecordDetail apiBase="/super" kind={id} id={record} href="/setup/records" />
      : <Records apiBase="/super" href="/setup/records" kind={id} />)}
  </>
}
