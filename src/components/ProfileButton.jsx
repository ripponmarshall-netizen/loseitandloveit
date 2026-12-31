import { useApp } from '../appContext.js'
import { useBlossom } from './Blossom.jsx'
import { Avatar, Icon } from './ui.jsx'

/** The profile picture at the top right of every page, with a small gear on it: the way into Settings. */
export function ProfileButton() {
  const { profile, session, mode, setTab } = useApp()
  const blossom = useBlossom()
  const name = profile.display_name || (mode === 'cloud' ? session?.user?.email : 'You')
  return (
    <button type="button" className="head-avatar" aria-label="Your profile and settings" onClick={() => setTab('settings')}>
      <Avatar profile={profile} name={name} size={blossom ? 44 : 38} />
      <span className="head-gear" aria-hidden="true"><Icon name="gear" strokeWidth={2} /></span>
    </button>
  )
}
