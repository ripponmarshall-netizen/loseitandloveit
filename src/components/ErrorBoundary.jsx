import { Component } from 'react'

const RELOADED = 'lili:reloaded'

/**
 * A deploy replaces the hashed files, so a page opened before it can ask for
 * a part that's no longer there. One reload fetches the new version; if that
 * was tried in the last minute, let the error show instead of looping.
 */
export function reloadForUpdate(error) {
  let last = 0
  try {
    last = Number(sessionStorage.getItem(RELOADED)) || 0
    if (Date.now() - last > 60e3) sessionStorage.setItem(RELOADED, String(Date.now()))
  } catch {
    throw error // no storage: can't tell a loop from a first try
  }
  if (navigator.onLine === false || Date.now() - last <= 60e3) throw error
  window.location.reload()
  return new Promise(() => {}) // the page is on its way out
}

/**
 * The last line of defence: without it, one failed render unmounts the whole
 * app and leaves a blank screen. The log is on the device and in the account,
 * so starting again loses nothing.
 */
export default class ErrorBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('[mimi] screen failed:', error, info?.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <main className="app bare">
        <div className="load-error" role="alert">
          <h2>Something went wrong</h2>
          <p>Your log is safe. Open the app again to carry on.</p>
          <button type="button" className="btn" onClick={() => window.location.reload()}>Reopen Mimi</button>
          <p className="tiny muted">{String(this.state.error?.message || this.state.error)}</p>
        </div>
      </main>
    )
  }
}
