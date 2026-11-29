// The phone's side of a live workout: keep the screen on, beep at the end of
// a rest, buzz where the browser allows it.
//
// iPhone notes (verify on your iOS version):
//   - Screen Wake Lock works in Safari and, from iOS 18.4, in an app added to
//     the Home Screen. Without it the screen dims; the session's clocks still
//     add up (they use timestamps), but the beeps can't play while locked.
//   - Web Audio only starts after a tap, so unlock() runs on the first one.
//     Beeps follow the ringer switch: silent mode means no beeps.
//   - Safari has no vibration, so buzz() does nothing on an iPhone.

/** Keep the screen awake while mounted. Returns a release function. */
export function keepAwake() {
  let lock = null
  let released = false
  const request = async () => {
    if (released || document.visibilityState !== 'visible' || !navigator.wakeLock?.request) return
    try {
      lock = await navigator.wakeLock.request('screen')
    } catch {
      lock = null // low battery mode, or not allowed: the screen just dims as usual
    }
  }
  // The lock is dropped whenever the app goes to the background: take it again on return.
  const onVisible = () => document.visibilityState === 'visible' && request()
  document.addEventListener('visibilitychange', onVisible)
  request()
  return () => {
    released = true
    document.removeEventListener('visibilitychange', onVisible)
    lock?.release?.().catch(() => {})
  }
}

/** Short tones from Web Audio (no sound files to download). */
export function createBeeper() {
  let ctx = null
  let enabled = true
  const unlock = () => {
    if (ctx || typeof window === 'undefined') return
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return
    try {
      ctx = new AC()
    } catch {
      ctx = null
    }
  }
  const tone = (freq, at, dur, gain = 0.18) => {
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = 'sine'
    o.frequency.value = freq
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(gain, at + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
    o.connect(g).connect(ctx.destination)
    o.start(at)
    o.stop(at + dur + 0.02)
  }
  /** kind: 'tick' (3-2-1), 'go' (start), 'done' (rest over or set done), 'switch' (other side). */
  const beep = (kind) => {
    if (!enabled || !ctx) return
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    const t = ctx.currentTime + 0.01
    if (kind === 'tick') tone(660, t, 0.12)
    else if (kind === 'switch') {
      tone(880, t, 0.12)
      tone(880, t + 0.18, 0.12)
    } else tone(988, t, 0.35, 0.22)
  }
  return {
    unlock,
    beep,
    get enabled() {
      return enabled
    },
    set enabled(v) {
      enabled = !!v
    },
    close: () => ctx?.close?.().catch(() => {}),
  }
}

/** A short buzz where supported (not iPhone Safari). */
export function buzz(pattern = 120) {
  try {
    navigator.vibrate?.(pattern)
  } catch {
    /* not supported */
  }
}
