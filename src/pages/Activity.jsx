import React, { useEffect, useState } from 'react';
import api from '../api.js';

const TONE = {
  'Sale cancelled': 'out',
  'Wrong PIN': 'restock',
  Refund: 'slow',
  'Delivery corrected': 'slow',
  'Delivery deleted': 'out',
  'Item changed': 'none',
  'Item hidden': 'none',
};

function when(at) {
  const d = new Date(at.replace(' ', 'T'));
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

export default function Activity() {
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { api.listActivity(500).then(setRows).catch((e) => setError(e.message)); }, []);

  const actions = [...new Set(rows.map((r) => r.action))];
  const shown = filter ? rows.filter((r) => r.action === filter) : rows;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">Only the owner can see this page</div>
          <h1>Diary</h1>
        </div>
        <select className="select" style={{ width: 'auto', minWidth: 200 }} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Show">
          <option value="">Everything</option>
          {actions.map((a) => <option key={a}>{a}</option>)}
        </select>
      </header>
      <div className="sub" style={{ marginTop: -12, lineHeight: 1.6 }}>
        Every cancelled sale, refund, delivery correction, price change and wrong PIN is written here. Nothing can be removed from this list.
      </div>
      {error && <div className="notice error">{error}</div>}
      <section className="card" style={{ padding: '14px 8px 8px' }}>
        {shown.length === 0 ? (
          <div className="empty" style={{ margin: 14 }}>Nothing yet. That's a good sign.</div>
        ) : (
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th></tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td className="date">{when(r.at)}</td>
                    <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{r.who}</td>
                    <td><span className={`chip ${TONE[r.action] || 'none'}`}>{r.action}</span></td>
                    <td style={{ color: 'var(--muted-2)' }}>{r.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
