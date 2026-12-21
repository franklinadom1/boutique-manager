import React, { useEffect, useState } from 'react';
import api from '../api.js';
import { money, qty, shortDate, PAYMENTS } from '../format.js';

export default function Sales() {
  const [sales, setSales] = useState([]);
  const [onlyOwed, setOnlyOwed] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = () => api.listSales({ limit: 500 }).then(setSales).catch((e) => setMsg({ type: 'error', text: e.message }));
  useEffect(() => { load(); }, []);

  const markPaid = async (s, payment) => {
    await api.markSalePaid(s.id, payment);
    setMsg({ type: 'success', text: `${s.customer_name || 'Customer'} has paid ${money(s.total)} by ${payment}.` });
    load();
  };
  const remove = async (s) => {
    if (!window.confirm(`Delete this sale of ${money(s.total)} on ${shortDate(s.date)}? The items go back into stock. Only do this for a mistake.`)) return;
    await api.deleteSale(s.id);
    setMsg({ type: 'success', text: 'Sale deleted and stock put back.' });
    load();
  };

  const rows = onlyOwed ? sales.filter((s) => !s.paid) : sales;
  const owed = sales.filter((s) => !s.paid).reduce((t, s) => t + s.total, 0);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">{sales.length} sales recorded</div>
          <h1>Sales</h1>
        </div>
        <div className="pills">
          <button className={`pill ${!onlyOwed ? 'on' : ''}`} aria-pressed={!onlyOwed} onClick={() => setOnlyOwed(false)}>All sales</button>
          <button className={`pill ${onlyOwed ? 'on' : ''}`} aria-pressed={onlyOwed} onClick={() => setOnlyOwed(true)}>Unpaid ({money(owed)})</button>
        </div>
      </header>
      {msg && <div className={`notice ${msg.type}`} role="status">{msg.text}</div>}
      <section className="card" style={{ padding: '14px 8px 8px' }}>
        {rows.length === 0 ? (
          <div className="empty" style={{ margin: 14 }}>{onlyOwed ? 'Nobody owes anything. ' : 'No sales yet.'}</div>
        ) : (
          <div className="table-wrap">
            <table className="t">
              <thead>
                <tr><th>Date</th><th>Items</th><th className="r">Total</th><th className="r">Profit</th><th>Payment</th><th>Channel</th><th>Customer</th><th></th></tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.id}>
                    <td className="date">{shortDate(s.date)}</td>
                    <td>
                      {s.items.map((i) => (
                        <div key={i.id}><span style={{ fontWeight: 600 }}>{i.name}</span> <span className="sub">× {qty(i.qty, i.unit)} at {money(i.unit_price)}</span></div>
                      ))}
                      {s.discount > 0 && <div className="sub">Discount {money(s.discount)}</div>}
                    </td>
                    <td className="r" style={{ fontWeight: 600 }}>{money(s.total)}</td>
                    <td className="r" style={{ color: 'var(--green-ink)' }}>{money(s.profit)}</td>
                    <td>
                      {s.paid ? s.payment : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
                          <span className="chip out">Owes</span>
                          <select className="select" style={{ height: 34, fontSize: 13, width: 140 }} defaultValue="" onChange={(e) => e.target.value && markPaid(s, e.target.value)} aria-label="Mark as paid">
                            <option value="">Mark paid…</option>
                            {PAYMENTS.filter((p) => p !== 'Owes (credit)').map((p) => <option key={p}>{p}</option>)}
                          </select>
                        </div>
                      )}
                    </td>
                    <td>{s.channel}</td>
                    <td>{s.customer_name || ''}{s.customer_phone ? <div className="sub">{s.customer_phone}</div> : null}</td>
                    <td><button className="link danger" onClick={() => remove(s)}>Delete</button></td>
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
