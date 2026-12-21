import React, { useEffect, useState } from 'react';
import api from '../api.js';
import { money, shortDate } from '../format.js';

export default function Customers() {
  const [customers, setCustomers] = useState([]);
  const [copied, setCopied] = useState('');
  useEffect(() => { api.listCustomers().then(setCustomers); }, []);

  const withPhone = customers.filter((c) => c.phone);
  const copyNumbers = async () => {
    await navigator.clipboard.writeText(withPhone.map((c) => c.phone).join('\n'));
    setCopied(`Copied ${withPhone.length} numbers. Paste them into a WhatsApp broadcast list.`);
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">{customers.length} customers · {withPhone.length} with a phone number</div>
          <h1>Customers</h1>
        </div>
        <button className="btn" onClick={copyNumbers} disabled={!withPhone.length}>Copy phone numbers</button>
      </header>
      {copied && <div className="notice success" role="status">{copied}</div>}
      <section className="card" style={{ padding: '14px 8px 8px' }}>
        {customers.length === 0 ? (
          <div className="empty" style={{ margin: 14 }}>Customers appear here when you add a name or phone number to a sale.</div>
        ) : (
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Name</th><th>Phone</th><th className="r">Visits</th><th className="r">Spent</th><th className="r">Owes</th><th>Last visit</th></tr></thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td style={{ fontWeight: 600 }}>{c.name || 'No name'}</td>
                    <td>{c.phone || ''}</td>
                    <td className="r">{c.visits}</td>
                    <td className="r">{money(c.spent)}</td>
                    <td className="r">{c.owes > 0 ? <span className="chip out">{money(c.owes)}</span> : ''}</td>
                    <td style={{ color: 'var(--muted)' }}>{shortDate(c.last_visit)}</td>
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
