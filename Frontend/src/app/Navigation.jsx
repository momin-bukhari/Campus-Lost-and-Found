import Icon from '../shared/ui/Icon.jsx'
import { useSession } from '../shared/session/session.js'
import { deskSections } from '../features/staff/desk/sections.js'

const navigation = [
  { path: '/home', label: 'Home', icon: 'home' },
  { path: '/browse', label: 'Browse', icon: 'search' },
  { path: '/report?type=lost', label: 'Report', icon: 'plus' },
  { path: '/activity', label: 'Activity', icon: 'activity' },
]

export default function Navigation({ path, className, onNavigate }) {
  const { user } = useSession()
  const [, root, deskId, segment = ''] = path.split('/')
  const current = segment === 'lost-requests' ? 'losses' : segment
  if (root === 'desk' && deskId && user && user.role !== 'REPORTER') {
    const desk = user.deskAssignments?.find((row) => row.id === deskId)
    const mobile = className === 'mobile-nav'
    const sections = mobile ? deskSections.filter(([slug]) => ['', 'dropoffs', 'claims', 'handovers'].includes(slug)) : deskSections
    return <nav className={className + ' desk-nav'} aria-label="Desk navigation">
      {!mobile && (desk && user.deskAssignments.length === 1 && user.role === 'DESK_OPERATOR'
        ? <div className="desk-switch"><Icon name="pin" />{desk.name}</div>
        : <a className="desk-switch" href="/desk" onClick={onNavigate}><Icon name="pin" />Switch desk</a>)}
      {sections.map(([slug, label, icon]) => <a key={slug} onClick={onNavigate}
        href={'/desk/' + deskId + (slug ? '/' + slug : '')} aria-current={slug === current ? 'page' : undefined}>
        <Icon name={icon} /><span>{label}</span>
      </a>)}
      {!mobile && user.role === 'SUPER_ADMIN' && <a href="/setup" onClick={onNavigate}><Icon name="home" />Campus setup</a>}
    </nav>
  }
  const links = user?.role === 'SUPER_ADMIN'
    ? [{ path: '/setup', label: 'Campus setup', icon: 'home' }, { path: '/desk', label: 'Desk workspace', icon: 'activity' }]
    : user?.role === 'DESK_OPERATOR' ? [{ path: '/desk', label: 'Desk workspace', icon: 'home' }] : navigation
  return (
    <nav className={className} aria-label="Main navigation">
      {links.map((item) => (
        <a
          key={item.path}
          href={item.path}
          onClick={onNavigate}
          aria-current={item.path.split('?')[0] === path ? 'page' : undefined}
        >
          <Icon name={item.icon} />
          <span>{item.label}</span>
        </a>
      ))}
    </nav>
  )
}
