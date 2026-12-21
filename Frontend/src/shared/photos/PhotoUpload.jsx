import { useId } from 'react'
import './PhotoUpload.css'

export function PhotoUploadList({ photos, onRetry, onRemove }) {
  if (!photos.length) return null

  return <ul className="photo-upload-list" aria-label="Selected photos">
    {photos.map((photo) => <li key={photo.id}>
      {photo.staged && <img src={photo.staged.thumbnail} alt={'Preview of ' + photo.file.name} />}
      <div className="photo-upload-info">
        <span>{photo.file.name}</span>
        <small role={photo.error ? 'alert' : 'status'}>
          {photo.staged ? 'Uploaded' : photo.error || 'Uploading…'}
        </small>
        {onRemove && <div className="photo-upload-actions">
          {photo.error && <button type="button" className="text-button"
            aria-label={'Retry ' + photo.file.name} onClick={() => onRetry(photo)}>Retry</button>}
          <button type="button" className="text-button"
            aria-label={'Remove ' + photo.file.name} onClick={() => onRemove(photo.id)}>Remove</button>
        </div>}
      </div>
    </li>)}
  </ul>
}

export default function PhotoUpload({ uploads, label }) {
  const id = useId()
  const { photos, maxPhotos, selectionError, select, retry, remove } = uploads

  function onChange(event) {
    const files = Array.from(event.currentTarget.files)
    event.currentTarget.value = ''
    select(files)
  }

  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <input id={id} type="file" multiple aria-describedby={id + '-hint'}
      accept=".jpg,.jpeg,.png,.webp,.heic,.heif,image/jpeg,image/png,image/webp,image/heic,image/heif"
      disabled={photos.length >= maxPhotos} onChange={onChange} />
    <small id={id + '-hint'}>Up to {maxPhotos} photos. JPEG, PNG, WebP or HEIC, 8 MB each.</small>
    {selectionError && <p className="form-notice" role="alert">{selectionError}</p>}
    <PhotoUploadList photos={photos} onRetry={retry} onRemove={remove} />
  </div>
}
