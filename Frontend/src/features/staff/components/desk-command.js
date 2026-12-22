import { useRecordCommand } from '../../activity/useRecordCommand.js'
import { useSession } from '../../../shared/session/session.js'

export function useDeskCommand() {
  const command = useRecordCommand()
  const { user } = useSession()
  return { ...command, writable: user.status === 'ACTIVE' }
}

export function field(data, name) {
  return data.get(name)?.trim() || undefined
}
