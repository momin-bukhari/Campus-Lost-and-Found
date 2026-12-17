import Icon from '../shared/ui/Icon.jsx'
import { useSession } from '../shared/session/session.js'

const navigation = [
  { path: '/home', label: 'Home', icon: 'home' },
  { path: '/home#campus-search', label: 'Browse', icon: 'search' },
  { path: '/report?type=lost', label: 'Report', icon: 'plus' },
  { path: '/activity', label: 'Activity', icon: 'activity' },
]

export default function Navigation({ path, className, onNavigate }) {
  const { user } = useSession()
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
