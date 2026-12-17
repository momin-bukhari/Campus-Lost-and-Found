import { useState } from 'react'
import { useSession } from '../../../shared/session/session.js'
import Resource from '../components/Resource.jsx'
import { Form } from '../components/WorkspaceForm.jsx'

const labels = {
  visibilityDays: 'Listing lifetime (days)', requestDays: 'Lost request lifetime (days)',
  reminderDays: 'Reminder lead (days)', pendingWarningHours: 'Pending warning (hours)',
  pendingUrgentHours: 'Pending urgent alert (hours)', maxOpenLosses: 'Open requests per reporter',
  maxDailyFinds: 'Daily finds per reporter', maxActiveClaims: 'Active claims per reporter',
  confidenceThreshold: 'Classification confidence threshold',
}

export default function Settings() {
  const { api } = useSession()
  const [revision, setRevision] = useState(0)
  return <Resource path="/super/settings" revision={revision}>{(settings) =>
    <Form onSave={async (data) => {
      const body = Object.fromEntries(Object.keys(labels).map((key) => [key, Number(data.get(key))]))
      await api('/super/settings', { method: 'PATCH', body: { ...body, version: settings.version } })
      setRevision((value) => value + 1)
    }}>
      {Object.entries(labels).map(([key, label]) => <label key={key}>{label}
        <input type="number" name={key} required defaultValue={settings[key]} min={key === 'confidenceThreshold' ? 0 : 1}
          max={key === 'confidenceThreshold' ? 1 : undefined} step={key === 'confidenceThreshold' ? 'any' : 1} />
      </label>)}
    </Form>
  }</Resource>
}
