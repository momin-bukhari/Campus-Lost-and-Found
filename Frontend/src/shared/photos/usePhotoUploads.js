import { useEffect, useRef, useState } from 'react'
import { useSession } from '../session/session.js'

const maxBytes = 8 * 1024 * 1024
const imageType = /^image\/(jpeg|png|webp|heic|heif)$/
const imageExtension = /\.(jpe?g|png|webp|hei[cf])$/i

function supported(file) {
  if (!file.type || file.type === 'application/octet-stream') return imageExtension.test(file.name)
  return imageType.test(file.type)
}

// Keep this hook at the form level so a step can unmount while an upload is in flight.
export function usePhotoUploads(purpose, maxPhotos) {
  const { api } = useSession()
  const [photos, setPhotos] = useState([])
  const [selectionError, setSelectionError] = useState('')
  const pending = useRef(new Map())
  const queue = useRef(Promise.resolve())

  useEffect(() => {
    const uploads = pending.current
    return () => {
      for (const controller of uploads.values()) controller.abort()
      uploads.clear()
    }
  }, [])

  function upload(photo) {
    if (pending.current.has(photo.id)) return
    const controller = new AbortController()
    pending.current.set(photo.id, controller)
    setPhotos((current) => current.map((entry) => entry.id === photo.id
      ? { ...entry, staged: null, error: '' }
      : entry))

    // A single form can stage five photos, but the API only accepts four concurrent uploads.
    queue.current = queue.current.then(async () => {
      if (controller.signal.aborted) return
      const form = new FormData()
      form.set('file', photo.file)
      form.set('purpose', purpose)
      try {
        const { data } = await api('/uploads', { method: 'POST', body: form, signal: controller.signal })
        if (!controller.signal.aborted) {
          setPhotos((current) => current.map((entry) => entry.id === photo.id ? { ...entry, staged: data } : entry))
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          const message = error.code === 'UPLOADS_BUSY' ? 'Photo uploads are busy. Try again.' : error.message
          setPhotos((current) => current.map((entry) => entry.id === photo.id ? { ...entry, error: message } : entry))
        }
      }
    }).finally(() => pending.current.delete(photo.id))
  }

  function select(files) {
    if (!files.length) return
    if (photos.length + files.length > maxPhotos) {
      setSelectionError('You can select up to ' + maxPhotos + ' photos. Choose fewer photos.')
      return
    }
    const invalid = files.find((file) => !supported(file) || file.size > maxBytes)
    if (invalid) {
      setSelectionError(invalid.name + ': choose a JPEG, PNG, WebP or HEIC photo up to 8 MB.')
      return
    }
    setSelectionError('')
    const added = files.map((file) => ({ id: crypto.randomUUID(), file, staged: null, error: '' }))
    setPhotos((current) => [...current, ...added])
    for (const photo of added) upload(photo)
  }

  function remove(id) {
    pending.current.get(id)?.abort()
    setPhotos((current) => current.filter((photo) => photo.id !== id))
    setSelectionError('')
  }

  function markUnavailable() {
    // The API rejects the report atomically and does not identify the failed handle.
    setPhotos((current) => current.map((photo) => photo.staged
      ? { ...photo, staged: null, error: 'Upload this photo again or remove it.' }
      : photo))
  }

  return { photos, selectionError, maxPhotos, select, remove, retry: upload, markUnavailable }
}
