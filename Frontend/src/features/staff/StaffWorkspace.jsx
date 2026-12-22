import { useSession } from '../../shared/session/session.js'
import Desk from './desk/Desk.jsx'
import Setup from './setup/Setup.jsx'
import './StaffWorkspace.css'
import './desk/Desk.css'

export default function StaffWorkspace({ path }) {
  const { user, restoring } = useSession()
  const parts = path.split('/').slice(1)
  const setup = parts[0] === 'setup'
  if (restoring) return <p role="status">Checking session…</p>
  if (!user) return <p><a href="/sign-in">Sign in to continue</a></p>
  if (user.role === 'REPORTER' || (setup && user.role !== 'SUPER_ADMIN')) return <p>Access denied.</p>
  return <div className={setup ? 'staff-workspace' : 'staff-workspace desk-page'}>
    {user.status !== 'ACTIVE' && <p role="status">Your account has read-only access.</p>}
    {setup ? <Setup parts={parts} /> : <Desk parts={parts} />}
  </div>
}
