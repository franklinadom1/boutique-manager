import React, { useEffect, useState } from 'react';
import api from '../api.js';
import { money, qty, shortDate, todayIso, PAYMENTS } from '../format.js';
import { useConfirm } from '../confirm.jsx';

function ReturnPanel({ sale, onDone, onCancel }) {
  const ask = useConfirm();
  const [lines, setLines] = useState(() =>
    Object.fromEntries(sale.items.filter((i) => i.returnable > 0).map((i) => [i.id, { qty: '', refund: '', restock: true }]))
  );
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(todayIso());
  const [error, setError] = useState('');

  const items = sale.items.filter((i) => i.returnable > 0);
  const set = (id, k, v) => setLines((l) => ({ ...l, [id]: { ...l[id], [k]: v } }));
  const refundFor = (i) => {
    const l = lines[i.id];
    if (l.refund !== '') return Number(l.refund) || 0;
    return (Number(l.qty) || 0) * i.refund_each;
  };
  const chosen = items.filter((i) => Number(lines[i.id].qty) > 0);
  const totalRefund = chosen.reduce((t, i) => t + refundFor(i), 0);

  const submit = async () => {
    setError('');
    for (const i of chosen) {
      if (Number(lines[i.id].qty) > i.returnable) return setError(`Only ${qty(i.returnable, i.unit)} ${i.name} can be returned.`);
    }
    const done = await ask({
      title: `Refund ${money(totalRefund)}?`,
      message: `${chosen.map((i) => `${qty(lines[i.id].qty, i.unit)} × ${i.name}`).join(', ')}${sale.customer_name ? ' from ' + sale.customer_name : ''}. Give the customer the money before you confirm.`,
      confirmLabel: 'Record return',
      action: async (pin) => {
        for (const i of chosen) {
          const l = lines[i.id];
          await api.recordReturn({ sale_item_id: i.id, qty: Number(l.qty), refund: l.refund === '' ? null : Number(l.refund), restock: l.restock, reason, date }, pin);
        }
        return true;
      },
    });
    if (done) onDone(`Return recorded: ${money(totalRefund)} refunded.`);
  };

  return (
    <div className="return-panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: 15 }}>Return items from this sale</h2>
        <span className="sub">For an exchange, record the return here, then record a new sale.</span>
      </div>
      {items.map((i) => (
        <div key={i.id} className="return-line">
          <div>
            <div style={{ fontWeight: 600 }}>{i.name}</div>
            <div className="sub">Bought {qty(i.qty, i.unit)} at {money(i.unit_price)}{i.returned ? `, ${qty(i.returned, i.unit)} already returned` : ''}</div>
          </div>
          <label className="field">How many
            <input className="input" type="number" min="0" max={i.returnable} step="any" placeholder={`up to ${i.returnable}`}
              value={lines[i.id].qty} onChange={(e) => set(i.id, 'qty', e.target.value)} />
          </label>
          <label className="field">Refund
            <input className="input" type="number" min="0" step="0.01" placeholder={((Number(lines[i.id].qty) || 0) * i.refund_each).toFixed(2)}
              value={lines[i.id].refund} onChange={(e) => set(i.id, 'refund', e.target.value)} />
          </label>
          <label className="check">
            <input type="checkbox" checked={lines[i.id].restock} onChange={(e) => set(i.id, 'restock', e.target.checked)} />
            Put back on the shelf
          </label>
        </div>
      ))}
      <div className="sub">Untick "Put back on the shelf" if the item is damaged and can't be sold again.</div>
      <div className="form-grid">
        <label className="field">Reason (optional)
          <input className="input" placeholder="e.g. Wrong size" value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <label className="field">Date
          <input className="input" type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      {error && <div className="notice error">{error}</div>}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <span>Total refund <strong style={{ fontSize: 20, marginLeft: 6 }}>{money(totalRefund)}</strong></span>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn primary" onClick={submit} disabled={!chosen.length}>Record return</button>
        </div>
      </div>
    </div>
  );
}

export default function Sales() {
  const [sales, setSales] = useState([]);
  const [view, setView] = useState('all'); // all | owed | cancelled
  const [returning, setReturning] = useState(null);
  const [msg, setMsg] = useState(null);
  const ask = useConfirm();

  const load = () => api.listSales({ limit: 500 }).then(setSales).catch((e) => setMsg({ type: 'error', text: e.message }));
  useEffect(() => { load(); }, []);

  const markPaid = async (s, payment) => {
    await api.markSalePaid(s.id, payment);
    setMsg({ type: 'success', text: `${s.customer_name || 'Customer'} has paid ${money(s.net_total)} by ${payment}.` });
    load();
  };
  const cancel = async (s) => {
    const ok = await ask({
      title: 'Cancel this sale?',
      message: `${money(s.total)} on ${shortDate(s.date)}${s.customer_name ? ' to ' + s.customer_name : ''}. The items go back into stock and it stops counting in your totals, but it stays in the list marked as cancelled. If a customer brought something back, use Return instead.`,
      textLabel: 'Why is it being cancelled?',
      textPlaceholder: 'e.g. Recorded twice by mistake',
      confirmLabel: 'Cancel sale',
      danger: true,
      action: (pin, reason) => api.voidSale(s.id, reason, pin),
    });
    if (!ok) return;
    setMsg({ type: 'success', text: 'Sale cancelled and stock put back. It stays in the list, marked as cancelled.' });
    load();
  };

  const live = sales.filter((s) => !s.voided_at);
  const unpaid = live.filter((s) => !s.paid);
  const cancelled = sales.filter((s) => s.voided_at);
  const rows = view === 'owed' ? unpaid : view === 'cancelled' ? cancelled : sales;
  const owed = unpaid.reduce((t, s) => t + s.net_total, 0);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">{live.length} sales recorded</div>
          <h1>Sales</h1>
        </div>
        <div className="pills">
          <button className={`pill ${view === 'all' ? 'on' : ''}`} aria-pressed={view === 'all'} onClick={() => setView('all')}>All sales</button>
          <button className={`pill ${view === 'owed' ? 'on' : ''}`} aria-pressed={view === 'owed'} onClick={() => setView('owed')}>Unpaid ({money(owed)})</button>
          <button className={`pill ${view === 'cancelled' ? 'on' : ''}`} aria-pressed={view === 'cancelled'} onClick={() => setView('cancelled')}>Cancelled ({cancelled.length})</button>
        </div>
      </header>
      {msg && <div className={`notice ${msg.type}`} role="status">{msg.text}</div>}
      <section className="card" style={{ padding: '14px 8px 8px' }}>
        {rows.length === 0 ? (
          <div className="empty" style={{ margin: 14 }}>{view === 'owed' ? 'Nobody owes anything.' : view === 'cancelled' ? 'No cancelled sales.' : 'No sales yet.'}</div>
        ) : (
          <div className="table-wrap">
            <table className="t">
              <thead>
                <tr><th>Date</th><th>Items</th><th className="r">Total</th><th className="r">Profit</th><th>Payment</th><th>Channel</th><th>Customer</th><th></th></tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <React.Fragment key={s.id}>
                    <tr className={s.voided_at ? 'voided' : returning === s.id ? 'editing' : ''}>
                      <td className="date">{shortDate(s.date)}</td>
                      <td className="item">
                        {s.items.map((i) => (
                          <div key={i.id}>
                            <span style={{ fontWeight: 600 }}>{i.name}</span> <span className="sub">× {qty(i.qty, i.unit)} at {money(i.unit_price)}</span>
                          </div>
                        ))}
                        {s.discount > 0 && <div className="sub">Discount {money(s.discount)}</div>}
                        {s.voided_at && (
                          <div className="void-note">Cancelled by {s.voided_by} on {shortDate(s.voided_at.slice(0, 10))}: {s.void_reason}</div>
                        )}
                        {s.returns.map((r) => (
                          <div key={r.id} className="returned-note">
                            Returned {qty(r.qty, r.unit)} {r.name}, refund {money(r.refund)} on {shortDate(r.date)}{r.restock ? '' : ' (damaged)'}{r.reason ? `: ${r.reason}` : ''}
                          </div>
                        ))}
                      </td>
                      <td className="r" style={{ fontWeight: 600 }}>
                        {s.voided_at ? <span className="strike">{money(s.total)}</span> : (
                          <>
                            {s.refunded > 0 && <div className="strike">{money(s.total)}</div>}
                            {money(s.net_total)}
                          </>
                        )}
                      </td>
                      <td className="r" style={{ color: s.voided_at ? undefined : s.profit < 0 ? 'var(--red-ink)' : 'var(--green-ink)' }}>{s.voided_at ? '' : money(s.profit)}</td>
                      <td>
                        {s.paid || s.voided_at ? s.payment : (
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
                      <td>
                        {s.customer_name || ''}{s.customer_phone ? <div className="sub">{s.customer_phone}</div> : null}
                        {s.created_by && <div className="by">Recorded by {s.created_by}</div>}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {!s.voided_at && s.items.some((i) => i.returnable > 0) && (
                          <button className="link" style={{ marginRight: 14 }} onClick={() => { setMsg(null); setReturning(returning === s.id ? null : s.id); }}>Return</button>
                        )}
                        {!s.voided_at && <button className="link danger" onClick={() => cancel(s)}>Cancel sale</button>}
                      </td>
                    </tr>
                    {returning === s.id && (
                      <tr>
                        <td colSpan={8} style={{ background: '#fcfaf8' }}>
                          <ReturnPanel sale={s} onCancel={() => setReturning(null)}
                            onDone={(text) => { setReturning(null); setMsg({ type: 'success', text }); load(); }} />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
