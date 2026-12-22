export function Tabs({ children }) {
  return <nav className="staff-tabs" aria-label="Workspace sections">{children}</nav>
}

export function PrintButton({ children = 'Print' }) {
  return <button type="button" className="staff-print-control" onClick={() => window.print()}>{children}</button>
}

export function QueryForm({ fields, onSearch, initial = {} }) {
  return <form className="staff-controls" onSubmit={(event) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const query = Object.fromEntries(fields.flatMap(([name, , type]) => {
      const value = data.get(name).trim()
      return value ? [[name, type === 'datetime-local' ? new Date(value).toISOString() : value]] : []
    }))
    onSearch(query)
  }}>
    {fields.map(([name, label, type]) => <label key={name}>{label}
      {Array.isArray(type) ? <select name={name} defaultValue={initial[name] ?? ''}><option value="">Any</option>{type.map((value) => <option key={value}>{value}</option>)}</select>
        : <input name={name} type={type ?? 'search'} defaultValue={initial[name]} maxLength={254} />}
    </label>)}
    <button>Apply filters</button>
  </form>
}

export function Pager({ offset, setOffset, full }) {
  return <div className="staff-controls">
    <button type="button" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 25))}>Previous</button>
    <button type="button" disabled={!full} onClick={() => setOffset(offset + 25)}>Next</button>
  </div>
}

export function Table({ headers, rows }) {
  if (!rows.length) return <p>No records found.</p>
  return <div className="staff-table"><table>
    <thead><tr>{headers.map((heading) => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
    <tbody>{rows.map(([id, ...cells]) => <tr key={id}>{cells.map((cell, index) => <td key={headers[index]} data-label={headers[index]}>{cell ?? '—'}</td>)}</tr>)}</tbody>
  </table></div>
}
