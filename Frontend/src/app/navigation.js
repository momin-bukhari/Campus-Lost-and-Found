import { useSyncExternalStore } from 'react'

function subscribe(listener) {
  window.addEventListener('popstate', listener)
  window.addEventListener('foundry:navigate', listener)
  return () => {
    window.removeEventListener('popstate', listener)
    window.removeEventListener('foundry:navigate', listener)
  }
}

export function usePageUrl() {
  const href = useSyncExternalStore(subscribe, () => window.location.href)
  return new URL(href)
}

export function navigate(href, { replace = false } = {}) {
  if (replace) window.history.replaceState(null, '', href)
  else window.history.pushState(null, '', href)
  window.dispatchEvent(new Event('foundry:navigate'))
}
