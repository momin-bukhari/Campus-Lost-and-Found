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

export function collectorInput(data, mode, account) {
  if (mode === 'account') {
    if (!account) throw new Error('Find a verified collector account first.')
    return { recipientId: account.id }
  }
  return {
    recipientName: field(data, 'recipientName'),
    participantType: field(data, 'participantType'),
    recipientIdType: field(data, 'recipientIdType'),
    recipientIdNumber: field(data, 'recipientIdNumber'),
  }
}
