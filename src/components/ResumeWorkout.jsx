import { useEffect, useState } from 'react'
import { useApp } from '../appContext.js'
import { onDraftChange, readDraft, uidOf } from '../lib/sessionDraft.js'
import { Icon } from './ui.jsx'

/**
 * A pill above the tab bar while a workout is unfinished (the app was closed
 * or left mid-session). Small on purpose: the session screen itself loads
 * only when it's opened.
 */
export function ResumeWorkout() {
  const { session, openScreen } = useApp()
  const uid = uidOf(session)
  const [d, setD] = useState(() => readDraft(uid))
  useEffect(() => {
    setD(readDraft(uid))
    return onDraftChange(() => setD(readDraft(uid)))
  }, [uid])
  if (!d) return null
  return (
    <button type="button" className="resume-pill" onClick={() => openScreen('session', {})}>
      <Icon name="timer" size={17} />
      <span className="ellipsis">{d.status === 'done' ? 'Workout not saved yet' : `${d.title} in progress`}</span>
      <strong>{d.status === 'done' ? 'Save' : 'Resume'}</strong>
    </button>
  )
}
