// The workout in progress, saved on this device after every tap so a killed
// app, a flat battery or a phone call never loses a session. It reaches the
// account only when the session is finished and saved as a workout.

const key = (uid) => `lili:session:${uid || 'local'}:v1`

/** Whose draft: the signed-in user, or 'local' on a this-phone-only account. */
export const uidOf = (session) => session?.user?.id || 'local'
const EVENT = 'lili-session-draft'

export function readDraft(uid) {
  try {
    const raw = localStorage.getItem(key(uid))
    const s = raw ? JSON.parse(raw) : null
    return s?.v === 1 && Array.isArray(s.steps) ? s : null
  } catch {
    return null
  }
}

export function writeDraft(uid, state) {
  try {
    localStorage.setItem(key(uid), JSON.stringify(state))
  } catch {
    /* storage full or blocked: the session still runs, it just can't be resumed */
  }
  window.dispatchEvent(new Event(EVENT))
}

export function clearDraft(uid) {
  try {
    localStorage.removeItem(key(uid))
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(EVENT))
}

/** Call fn whenever the draft changes (in this tab). Returns an unsubscribe. */
export function onDraftChange(fn) {
  window.addEventListener(EVENT, fn)
  return () => window.removeEventListener(EVENT, fn)
}
