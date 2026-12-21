import React, { useEffect, useState } from 'react';
import api from '../api.js';
import { money, qty, shortDate, todayIso } from '../format.js';

const blank = { product_id: '', qty: '', unit_cost: '', supplier: '', notes: '', date: todayIso() };

export default function StockIn({ go }) {
  const [products, setProducts] = useState([]);
  const [history, setHistory] = useState([]);
  const [form, setForm] = useState(blank);
  const [msg, setMsg] = useState(null);

  const load = async () => {
    setProducts(await api.listProducts());
    setHistory(await api.listStockIn(30));
  };
  useEffect(() => { load().catch((e) => setMsg({ type: 'error', text: e.message })); }, []);

  const product = products.find((p) => String(p.id) === String(form.product_id));
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const pick = (e) => {
    const p = products.find((x) => String(x.id) === e.target.value);
    setForm((f) => ({ ...f, product_id: e.target.value, unit_cost: p ? p.cost_price : '' }));
  };

  const save = async () => {
    setMsg(null);
    try {
      await api.addStock({ ...form, product_id: Number(form.product_id) });
      setMsg({ type: 'success', text: `Added ${qty(form.qty, product.unit)} × ${product.name}. It now has ${qty(product.in_stock + Number(form.qty), product.unit)} in stock.` });
      setForm({ ...blank, date: form.date, supplier: form.supplier });
      await load();
    } catch (e) {
      setMsg({ type: 'error', text: e.message });
    }
  };

  const total = (Number(form.qty) || 0) * (Number(form.unit_cost) || 0);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">New deliveries</div>
          <h1>Stock in</h1>
        </div>
      </header>

      <div className="split">
        <section className="panel side" aria-label="Add stock">
          <h2>Add a delivery</h2>
          {msg && <div className={`notice ${msg.type}`} role="status">{msg.text}</div>}
          <label className="field">Item
            <select className="select" value={form.product_id} onChange={pick}>
              <option value="">Choose an item…</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.code}) – {qty(p.in_stock, p.unit)} in stock</option>
              ))}
            </select>
          </label>
          <div className="sub">
            New item? <button className="link" onClick={() => go('products')}>Add it on the Products page</button> first.
          </div>
          <div className="form-grid">
            <label className="field">Quantity{product && product.unit !== 'piece' ? ` (${product.unit}s)` : ''}
              <input className="input" type="number" min="0" step="any" value={form.qty} onChange={set('qty')} />
            </label>
            <label className="field">Cost each
              <input className="input" type="number" min="0" step="0.01" value={form.unit_cost} onChange={set('unit_cost')} />
            </label>
            <label className="field">Supplier
              <input className="input" placeholder="Optional" value={form.supplier} onChange={set('supplier')} />
            </label>
            <label className="field">Date
              <input className="input" type="date" value={form.date} max={todayIso()} onChange={set('date')} />
            </label>
          </div>
          <label className="field">Notes
            <input className="input" placeholder="Optional, e.g. colours or sizes" value={form.notes} onChange={set('notes')} />
          </label>
          <div className="totals">
            <div className="line"><span style={{ color: 'var(--muted-2)' }}>Total cost</span><span className="num" style={{ fontSize: 20 }}>{money(total)}</span></div>
          </div>
          <button className="btn primary big" onClick={save} disabled={!form.product_id || !(Number(form.qty) > 0)}>Save delivery</button>
        </section>

        <section className="card grow" style={{ padding: '22px 8px 8px' }}>
          <div className="card-head" style={{ padding: '0 14px' }}><h2>Recent deliveries</h2></div>
          {history.length === 0 ? (
            <div className="empty" style={{ margin: '0 14px 14px' }}>No deliveries recorded yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="t">
                <thead><tr><th>Date</th><th>Item</th><th className="r">Qty</th><th className="r">Cost each</th><th className="r">Total</th><th>Supplier</th></tr></thead>
                <tbody>
                  {history.map((h) => (
                    <tr key={h.id}>
                      <td className="date">{shortDate(h.date)}</td>
                      <td className="item" style={{ fontWeight: 600 }}>{h.name}{h.notes ? <div className="sub" style={{ fontWeight: 400 }}>{h.notes}</div> : null}</td>
                      <td className="r">{qty(h.qty, h.unit)}</td>
                      <td className="r">{money(h.unit_cost)}</td>
                      <td className="r" style={{ fontWeight: 600 }}>{money(h.total_cost)}</td>
                      <td>{h.supplier || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
