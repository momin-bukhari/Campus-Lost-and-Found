import { Table } from '../components/WorkspaceControls.jsx'
import { formatDate, itemLink, title } from '../workspace-utils.js'

export default function RecordTable({ kind, rows, href }) {
  const receipt = kind === 'handovers'
  return <Table headers={['Record', 'Category', receipt ? 'Recipient' : 'Status', 'Date']}
    rows={rows.map((row) => [
      row.id,
      <a href={itemLink(href, kind, row.id)}>{row.referenceNumber ?? row.foundItem?.referenceNumber ?? row.id}</a>,
      (row.category ?? row.foundItem?.category)?.name ?? 'General',
      receipt ? row.recipientName : title(row.status),
      formatDate(row.createdAt ?? row.handedOverAt),
    ])} />
}
