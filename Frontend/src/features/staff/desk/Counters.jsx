import { title } from '../workspace-utils.js'

export default function Counters({ counts }) {
  return <dl className="staff-counters">{Object.entries(counts).map(([name, value]) =>
    <div key={name}><dt>{title(name)}</dt><dd>{value}</dd></div>)}</dl>
}
