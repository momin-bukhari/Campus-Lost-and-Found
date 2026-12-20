import { useEffect, useState } from 'react'
import { useSession } from '../session/session.js'
import { photoRequestPath, requestPhoto } from './photoRequest.js'

function PhotoPlaceholder({ children }) {
  return <span role="status">{children}</span>
}

function PhotoImage({ api, path, alt }) {
  const [url, setUrl] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    let source
    requestPhoto(api, path, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return
        source = URL.createObjectURL(blob)
        setUrl(source)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => {
      controller.abort()
      if (source) URL.revokeObjectURL(source)
    }
  }, [api, path])

  if (failed) return <PhotoPlaceholder>Photo unavailable</PhotoPlaceholder>
  if (!url) return <PhotoPlaceholder>Loading photo…</PhotoPlaceholder>
  return <img src={url} alt={alt} onError={() => {
    URL.revokeObjectURL(url)
    setFailed(true)
  }} />
}

export default function AuthenticatedPhoto({ src, alt }) {
  const { user, api } = useSession()
  const path = photoRequestPath(src)

  if (!user || !path) return <PhotoPlaceholder>No photo available</PhotoPlaceholder>
  return <PhotoImage key={user.id + ':' + path} api={api} path={path} alt={alt} />
}
