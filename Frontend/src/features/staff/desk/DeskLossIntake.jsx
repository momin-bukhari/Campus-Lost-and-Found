import { useState } from 'react'
import PhotoUpload from '../../../shared/photos/PhotoUpload.jsx'
import { usePhotoUploads } from '../../../shared/photos/usePhotoUploads.js'
import AccountLookup from '../components/AccountLookup.jsx'
import { DeskCommandForm } from '../components/DeskCommand.jsx'
import { field, useDeskCommand } from '../components/desk-command.js'
import Resource from '../components/Resource.jsx'
import { Options } from '../components/WorkspaceForm.jsx'

export default function DeskLossIntake({ apiBase, href }) {
  const [linked, setLinked] = useState(false)
  const [account, setAccount] = useState(null)
  const [report, setReport] = useState(null)
  const uploads = usePhotoUploads('lost', 3)
  const command = useDeskCommand()

  function submit(data) {
    if (linked && !account) throw new Error('Find a verified requester account first.')
    if (uploads.photos.some((photo) => !photo.staged)) throw new Error('Finish or remove pending uploads.')
    const date = field(data, 'approximateLoss')
    const areas = data.getAll('areas').map((area) => {
      const [kind, id] = area.split(':')
      return { [kind]: id }
    })
    if (!areas.length || areas.length > 20) throw new Error('Select one to twenty loss areas.')
    command.send(apiBase + '/lost-requests', 'POST', {
      ...(linked ? { requesterId: account.id } : {
        contactName: field(data, 'contactName'), contactEmail: field(data, 'contactEmail'), contactPhone: field(data, 'contactPhone'),
      }),
      participantType: field(data, 'participantType'),
      categoryId: field(data, 'categoryId'),
      areas, description: field(data, 'description'), proofDetail: field(data, 'proofDetail'),
      approximateLoss: date ? new Date(date).toISOString() : undefined,
      photos: uploads.photos.map(({ staged }) => ({ handle: staged.handle })),
    }, setReport, (error) => {
      if (error.code === 'INVALID_UPLOAD') uploads.markUnavailable()
    })
  }

  if (report) return <section>
    <h2>Lost report filed</h2>
    <p><a href={href + '/losses/' + report.id}>{report.referenceNumber}</a></p>
  </section>
  return <section>
    <h2>File a lost report on behalf of a requester</h2>
    <label className="staff-check"><input type="checkbox" checked={linked}
      disabled={command.busy || !command.writable} onChange={(event) => {
        setAccount(null)
        setLinked(event.target.checked)
      }} /> Link an existing verified account</label>
    {linked && <AccountLookup apiBase={apiBase} purpose="FILING" account={account} onAccount={setAccount} />}
    <Resource path="/reference">{({ categories, schools, locations }) =>
      <DeskCommandForm command={command} label="File lost report" onSubmit={submit}>
        {!linked && <>
          <label>Walk-in name <input name="contactName" minLength={2} maxLength={120} required /></label>
          <label>Email <input name="contactEmail" type="email" maxLength={254} /></label>
          <label>Phone <input name="contactPhone" minLength={5} maxLength={40} /></label>
        </>}
        <label>Participant type <select name="participantType">
          <option value="">Unspecified</option><option value="STUDENT">Student</option>
          <option value="FACULTY_OR_STAFF">Faculty or staff</option><option value="VISITOR">Visitor</option>
        </select></label>
        <label>Category <Options name="categoryId" rows={categories} /></label>
        <label>Loss areas <select name="areas" multiple required>
          <optgroup label="Entire schools">{schools.map(({ id, name }) => <option key={id} value={'schoolId:' + id}>{name}</option>)}</optgroup>
          <optgroup label="Listed locations">{locations.map(({ id, name }) => <option key={id} value={'locationId:' + id}>{name}</option>)}</optgroup>
        </select></label>
        <label>Approximate loss time <input type="datetime-local" name="approximateLoss" /></label>
        <label>Description <textarea name="description" maxLength={500} /></label>
        <label>Private ownership proof <textarea name="proofDetail" maxLength={300} /></label>
        <PhotoUpload uploads={uploads} label="Photos (optional)" />
      </DeskCommandForm>
    }</Resource>
  </section>
}
