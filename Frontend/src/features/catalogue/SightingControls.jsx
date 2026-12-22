import { activityDate } from '../activity/activityRoutes.js'
import { RecordError } from '../activity/RecordControls.jsx'
import { useRecordCommand } from '../activity/useRecordCommand.js'
import { useSession } from '../../shared/session/session.js'

export default function SightingControls({ item, reload, onSaved, endpoint }) {
  const { user } = useSession()
  const command = useRecordCommand()
  const allowed = item.status === 'IN_PLACE' || (endpoint && item.status === 'GONE')

  function report(result) {
    command.send((endpoint ?? '/items/' + item.id) + '/sightings', 'POST', {
      expectedVersion: item.version, result,
    }, (saved) => {
      const text = saved.status === 'GONE' ? 'Sighting recorded. The item is no longer listed.' : 'Sighting recorded.'
      onSaved(text)
    })
  }

  if (!allowed) return null
  return <section aria-label="Item sightings">
    <h3>In-place updates</h3>
    {(item.locationNote || item.latestSighting) && <p>{item.locationNote}
      {item.latestSighting && <> Latest update: {item.latestSighting.result === 'GONE' ? 'Reported gone' : 'Still there'} · {activityDate(item.latestSighting.createdAt)}</>}
    </p>}
    <RecordError command={command} reload={reload} />
    {user.status === 'ACTIVE' && !item.listingExpired && <div className="activity-actions">
      <button type="button" className="btn secondary" disabled={command.busy || command.stale} onClick={() => report('STILL_THERE')}>Still there</button>
      <button type="button" className="btn secondary" disabled={command.busy || command.stale} onClick={() => report('GONE')}>Gone</button>
    </div>}
  </section>
}
