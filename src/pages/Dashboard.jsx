import React, { useEffect, useState } from 'react';
import api from '../api.js';
import { money, qty, shortDate, longToday, greeting, statusClass } from '../format.js';

function Bars({ rows, labelKey, green, labelWidth }) {
  const max = Math.max(...rows.map((r) => r.sales), 0);
  return (
    <div className="bars" style={{ gridTemplateColumns: `${labelWidth}px 1fr 90px` }}>
      {rows.map((r) => (
        <React.Fragment key={r[labelKey]}>
          <span>{r[labelKey]}</span>
          <div className="bar-track">
            {r.sales > 0 && <div className={`bar-fill ${green ? 'green' : ''}`} style={{ width: `${(r.sales / max) * 100}%` }} />}
          </div>
          <span className="num" style={r.sales ? undefined : { color: 'var(--muted)' }}>{money(r.sales)}</span>
        </React.Fragment>
      ))}
    </div>
  );
}

function attentionText(p) {
  if (p.status === 'Out of stock') return `None left. Sold ${qty(p.sold, p.unit)} so far.`;
  if (p.status === 'Restock soon') return `Only ${qty(p.in_stock, p.unit)} left (reorder at ${p.reorder_level}).`;
  return `${qty(p.in_stock, p.unit)} in stock, no sale in ${p.days_idle} days. Try a discount or pair it with another item.`;
}

export default function Dashboard({ go, settings }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.getDashboard().then(setD).catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="notice error">{error}</div>;
  if (!d) return null;

  const bestChannel = d.byChannel.find((c) => c.sales > 0);
  const margin = d.month.sales > 0 ? Math.round((d.month.profit / d.month.sales) * 100) : 0;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">{longToday()}</div>
          <h1>{greeting()}, {settings.owner_name}</h1>
        </div>
        <div className="row" style={{ gap: 12 }}>
          <button className="btn" onClick={() => go('stock')}>+ Stock in</button>
          <button className="btn primary" onClick={() => go('sale')}>+ Record a sale</button>
        </div>
      </header>

      <section className="grid-4" aria-label="At a glance">
        <div className="card">
          <div className="kpi-label">Sales today</div>
          <div className="kpi-value">{money(d.today.sales)}</div>
          <div className="kpi-note">{d.today.count} {d.today.count === 1 ? 'sale' : 'sales'} so far</div>
        </div>
        <div className="card">
          <div className="kpi-label">Sales this month</div>
          <div className="kpi-value">{money(d.month.sales)}</div>
          <div className="kpi-note">Profit {money(d.month.profit)} ({margin}%){d.month.refunds > 0 ? ` · ${money(d.month.refunds)} refunded` : ''}{d.month.cancelled > 0 ? ` · ${d.month.cancelled} cancelled` : ''}</div>
        </div>
        <div className="card">
          <div className="kpi-label">Stock on the shelf</div>
          <div className="kpi-value">{money(d.stock.value)}</div>
          <div className="kpi-note">{qty(d.stock.items)} items, at cost</div>
        </div>
        <div className="card">
          <div className="kpi-label">Owed by customers</div>
          <div className="kpi-value">{money(d.owed.amount)}</div>
          <div className="kpi-note">
            {d.owed.count ? <button className="link" onClick={() => go('sales')}>{d.owed.count} unpaid {d.owed.count === 1 ? 'sale' : 'sales'}</button> : 'No unpaid sales'}
          </div>
        </div>
      </section>

      <div className="row">
        <section className="card" style={{ flex: '1 1 320px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="card-head" style={{ marginBottom: 0 }}>
            <h2>Needs attention</h2>
            <span className="sub">{d.attention.length} {d.attention.length === 1 ? 'item' : 'items'}</span>
          </div>
          {d.attention.length === 0 && <div className="empty">Nothing to worry about. Stock levels look good.</div>}
          {d.attention.slice(0, 5).map((p) => (
            <div key={p.id} className={`alert ${statusClass(p.status)}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
                <span style={{ fontWeight: 600 }}>{p.name}</span>
                <span className={`chip ${statusClass(p.status)}`}>{p.status}</span>
              </div>
              <div className="sub" style={{ color: 'var(--muted-2)' }}>{attentionText(p)}</div>
            </div>
          ))}
          <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => go('products')}>See all products</button>
        </section>

        <section className="card" style={{ flex: '1 1 320px' }}>
          <div className="card-head"><h2>Sales by category</h2><span className="sub">This month</span></div>
          <Bars rows={d.byCategory} labelKey="category" labelWidth={130} />
        </section>
      </div>

      <section className="card">
        <div className="card-head"><h2>Where sales come from</h2><span className="sub">This month</span></div>
        <Bars rows={d.byChannel} labelKey="channel" labelWidth={90} green />
        {bestChannel && (
          <div className="notice success" style={{ marginTop: 14 }}>
            {bestChannel.channel} brings in the most this month ({money(bestChannel.sales)}).
          </div>
        )}
      </section>

      <section className="card" style={{ padding: '22px 8px 8px' }}>
        <div className="card-head" style={{ padding: '0 14px' }}>
          <h2>Recent sales</h2>
          <button className="link" onClick={() => go('sales')}>View all sales</button>
        </div>
        {d.recentSales.length === 0 ? (
          <div className="empty" style={{ margin: '0 14px 14px' }}>No sales yet. Record your first one.</div>
        ) : (
          <div className="table-wrap">
            <table className="t">
              <thead>
                <tr><th>Date</th><th>Items</th><th className="r">Total</th><th>Payment</th><th>Channel</th><th>Customer</th></tr>
              </thead>
              <tbody>
                {d.recentSales.map((s) => (
                  <tr key={s.id}>
                    <td className="date">{shortDate(s.date)}</td>
                    <td style={{ fontWeight: 600 }}>{s.items.map((i) => `${i.name}${i.qty !== 1 ? ' × ' + qty(i.qty, i.unit) : ''}`).join(', ')}</td>
                    <td className="r" style={{ fontWeight: 600 }}>{money(s.total)}</td>
                    <td>{s.paid ? s.payment : <span className="chip out">Owes</span>}</td>
                    <td>{s.channel}</td>
                    <td>{s.customer_name || ''}</td>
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
