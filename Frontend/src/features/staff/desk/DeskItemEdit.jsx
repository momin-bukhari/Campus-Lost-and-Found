import { useState } from 'react'
import AuthenticatedPhoto from '../../../shared/photos/AuthenticatedPhoto.jsx'
import PhotoUpload from '../../../shared/photos/PhotoUpload.jsx'
import { usePhotoUploads } from '../../../shared/photos/usePhotoUploads.js'
import { DeskCommandForm } from '../components/DeskCommand.jsx'
import { field, useDeskCommand } from '../components/desk-command.js'
import Resource from '../components/Resource.jsx'

export default function DeskItemEdit({ row, endpoint, onSaved, reload }) {
  const [retained, setRetained] = useState(row.photos)
  const uploads = usePhotoUploads('found', 5 - retained.length)
  const command = useDeskCommand()

  function submit(form) {
    if (uploads.photos.some((photo) => !photo.staged)) throw new Error('Finish or remove pending uploads.')
    const values = {
      description: field(form, 'description') ?? null,
      safeDisplayText: field(form, 'safeDisplayText') ?? null,
      shelf: field(form, 'shelf') ?? null,
      foundLocationId: field(form, 'foundLocationId'),
      categoryId: field(form, 'categoryId'),
    }
    const unchanged = { ...row, foundLocationId: row.foundLocation?.id, categoryId: row.category?.id }
    const updates = Object.fromEntries(Object.entries(values).filter(([name, value]) => value !== undefined && value !== unchanged[name]))
    if (retained.length !== row.photos.length || uploads.photos.length) {
      updates.photos = [...retained.map(({ id }) => ({ id })), ...uploads.photos.map(({ staged }) => ({ handle: staged.handle }))]
      if (!updates.photos.length) throw new Error('Keep or upload at least one photo.')
    }
    if (!Object.keys(updates).length) throw new Error('Change at least one field.')
    command.send(endpoint, 'PATCH', { expectedVersion: row.version, ...updates }, () => onSaved('Item updated.'), (error) => {
      if (error.code === 'INVALID_UPLOAD') uploads.markUnavailable()
    })
  }

  return <Resource path="/reference">{({ categories, locations }) =>
    <DeskCommandForm command={command} reload={reload} onSubmit={submit} label="Save item">
      <label>Internal description <textarea name="description" maxLength={500} defaultValue={row.description ?? ''} /></label>
      <label>Catalogue description <textarea name="safeDisplayText" maxLength={500} defaultValue={row.safeDisplayText ?? ''} /></label>
      <label>Shelf <input name="shelf" maxLength={120} defaultValue={row.shelf ?? ''} /></label>
      <label>Correct original find location <select name="foundLocationId" defaultValue="">
        <option value="">Keep {row.foundLocation?.name}</option>
        {locations.filter((item) => item.id !== row.foundLocation?.id).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Correct category <select name="categoryId" defaultValue="">
        <option value="">Keep {row.category?.name ?? 'General'}</option>
        {categories.filter((item) => item.id !== row.category?.id).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      {retained.length > 0 && <ul className="record-photos">{retained.map(({ id, slot, thumbnailUrl }) => <li key={id}>
        <AuthenticatedPhoto src={thumbnailUrl} alt={'Item photo ' + slot} />
        <button type="button" aria-label={'Remove item photo ' + slot}
          onClick={() => setRetained(retained.filter((photo) => photo.id !== id))}>Remove</button>
      </li>)}</ul>}
      {uploads.maxPhotos > 0 && <PhotoUpload uploads={uploads} label="Add photos" />}
    </DeskCommandForm>}
  </Resource>
}
