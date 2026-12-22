import { useState } from 'react'
import { usePhotoUploads } from '../../../shared/photos/usePhotoUploads.js'
import PhotoUpload from '../../../shared/photos/PhotoUpload.jsx'
import AccountLookup from '../components/AccountLookup.jsx'
import { DeskCommandForm } from '../components/DeskCommand.jsx'
import { field, useDeskCommand } from '../components/desk-command.js'
import Resource from '../components/Resource.jsx'
import { Options } from '../components/WorkspaceForm.jsx'

export default function DeskIntake({ apiBase, href }) {
  const [mode, setMode] = useState('DIRECT_RECEIPT')
  const [finder, setFinder] = useState('unknown')
  const [account, setAccount] = useState(null)
  const [saved, setSaved] = useState(null)
  const uploads = usePhotoUploads('found', 5)
  const command = useDeskCommand()

  function submit(data) {
    if (!uploads.photos.length || uploads.photos.some((photo) => !photo.staged)) {
      throw new Error('Upload at least one photo and wait for all uploads to finish.')
    }
    if (finder === 'account' && !account) throw new Error('Find and select a verified reporter account.')
    const dropoff = mode === 'DROP_OFF'
    const direct = mode === 'DIRECT_RECEIPT'
    const date = field(data, 'foundAt')
    command.send(apiBase + '/items', 'POST', {
      mode: direct ? mode : 'ON_BEHALF',
      ...(direct ? { shelf: field(data, 'shelf') } : { disposition: mode }),
      ...(dropoff && { handInMethod: field(data, 'handInMethod') }),
      ...(finder === 'account' && { finderId: account.id }),
      ...(finder === 'walk-in' && {
        contactName: field(data, 'contactName'), contactEmail: field(data, 'contactEmail'),
        contactPhone: field(data, 'contactPhone'), participantType: field(data, 'participantType'),
      }),
      foundLocationId: field(data, 'foundLocationId'),
      foundAt: date ? new Date(date).toISOString() : undefined,
      description: field(data, 'description'),
      locationNote: field(data, 'locationNote'),
      photoHandles: uploads.photos.map(({ staged }) => staged.handle),
    }, setSaved, (error) => {
      if (error.code === 'INVALID_UPLOAD') uploads.markUnavailable()
    })
  }

  if (saved) return <section>
    <h2>Report registered</h2>
    <p>{saved.referenceNumber}{saved.physicalTag && ' · Physical tag ' + saved.physicalTag}</p>
    <p><a href={href + '/items/' + saved.id}>Open item record</a></p>
  </section>

  return <section>
    <h2>Register a found item</h2>
    <p><a href={href + '/items'}>Check the item register for an existing report</a></p>
    <div className="staff-controls">
      <label>Intake type <select value={mode} disabled={command.busy || !command.writable} onChange={(event) => {
        setMode(event.target.value)
        if (event.target.value !== 'DIRECT_RECEIPT' && finder === 'unknown') setFinder('walk-in')
      }}>
        <option value="DIRECT_RECEIPT">Physically received at this desk</option>
        <option value="DROP_OFF">Report a previous drop-off</option>
        <option value="IN_PLACE">Report an item left in place</option>
      </select></label>
      <label>Finder <select value={finder} disabled={command.busy || !command.writable} onChange={(event) => {
        setFinder(event.target.value)
        setAccount(null)
      }}>
        {mode === 'DIRECT_RECEIPT' && <option value="unknown">Unknown finder</option>}
        <option value="walk-in">Walk-in</option><option value="account">Verified account</option>
      </select></label>
    </div>
    {finder === 'account' && <AccountLookup apiBase={apiBase} purpose="FILING" account={account} onAccount={setAccount} />}
    <Resource path="/reference">{({ locations }) => <DeskCommandForm command={command} onSubmit={submit} label="Register item">
      {finder === 'walk-in' && <>
        <label>Finder name <input name="contactName" maxLength={120} required /></label>
        <label>Email <input name="contactEmail" type="email" maxLength={254} /></label>
        <label>Phone <input name="contactPhone" minLength={5} maxLength={40} /></label>
        <label>Participant <select name="participantType">
          <option value="">Unspecified</option><option value="STUDENT">Student</option>
          <option value="FACULTY_OR_STAFF">Faculty or staff</option><option value="VISITOR">Visitor</option>
        </select></label>
      </>}
      <label>Original find location <Options name="foundLocationId" rows={locations} /></label>
      <label>Found at <input name="foundAt" type="datetime-local" /></label>
      <label>Description <textarea name="description" maxLength={500} /></label>
      <label>Location note <textarea name="locationNote" maxLength={500} /></label>
      {mode === 'DIRECT_RECEIPT' && <label>Shelf <input name="shelf" maxLength={120} /></label>}
      {mode === 'DROP_OFF' && <label>Hand-in method <select name="handInMethod">
        <option value="HAND_TO_ADMIN">Handed to staff</option><option value="LEFT_UNATTENDED">Left unattended</option>
      </select></label>}
      <PhotoUpload uploads={uploads} label="Item photos" />
    </DeskCommandForm>}</Resource>
  </section>
}
