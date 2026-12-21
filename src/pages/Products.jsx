import React, { useEffect, useState } from 'react';
import api from '../api.js';
import { money, qty, statusClass, CATEGORIES, UNITS } from '../format.js';
import { useConfirm } from '../confirm.jsx';

const blank = { id: null, name: '', category: 'Dresses', unit: 'piece', cost_price: '', sell_price: '', reorder_level: 2 };

export default function Products({ go, isOwner }) {
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState('');
  const [status, setStatus] = useState('');
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState(null);
  const ask = useConfirm();

  const load = () => api.listProducts().then(setProducts).catch((e) => setMsg({ type: 'error', text: e.message }));
  useEffect(() => { load(); }, []);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async () => {
    setMsg(null);
    try {
      await api.saveProduct(form);
      setMsg({ type: 'success', text: form.id ? `Saved changes to ${form.name}.` : `Added ${form.name}. Record its stock on the Stock in page.` });
      setForm(null);
      load();
    } catch (e) {
      setMsg({ type: 'error', text: e.message });
    }
  };
  const hide = async (p) => {
    const ok = await ask({
      title: `Hide ${p.name}?`,
      message: 'It will no longer show when recording sales or stock. Its past sales stay in your records.',
      confirmLabel: 'Hide item',
      usePin: false,
      action: () => api.setProductActive(p.id, false),
    });
    if (!ok) return;
    setForm(null);
    load();
  };

  const q = search.trim().toLowerCase();
  const rows = products.filter(
    (p) => (!cat || p.category === cat) && (!status || p.status === status) && (!q || p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q))
  );
  const margin = form && Number(form.sell_price) > 0 ? Math.round(((form.sell_price - form.cost_price) / form.sell_price) * 100) : null;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">{products.length} items</div>
          <h1>Products</h1>
        </div>
        <button className="btn primary" onClick={() => { setMsg(null); setForm({ ...blank }); }}>+ Add item</button>
      </header>
      {msg && <div className={`notice ${msg.type}`} role="status">{msg.text}</div>}

      <div className="split">
        <section className="card grow" style={{ padding: '18px 8px 8px' }}>
          <div className="toolbar" style={{ padding: '0 14px 12px' }}>
            <input className="input" type="search" placeholder="Search name or code" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search products" />
            <select className="select" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">
              <option value="">All categories</option>
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
            <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
              <option value="">Any status</option>
              {['Restock soon', 'Out of stock', 'Slow mover', 'OK', 'Not stocked yet'].map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          {products.length === 0 ? (
            <div className="empty" style={{ margin: '0 14px 14px' }}>No items yet. Click “+ Add item” to add your first product.</div>
          ) : (
            <div className="table-wrap">
              <table className="t">
                <thead>
                  <tr><th>Item</th><th className="r">In stock</th><th>Status</th><th className="r">Price</th><th className="r">Cost</th><th className="r">Margin</th><th className="r">Sold</th></tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.id} className="clickable" onClick={() => { setMsg(null); setForm({ ...p }); }}>
                      <td className="item">
                        <div style={{ fontWeight: 600 }}>{p.name}</div>
                        <div className="sub">{p.code} · {p.category}</div>
                      </td>
                      <td className="r" style={{ fontWeight: 600 }}>{qty(p.in_stock, p.unit)}</td>
                      <td><span className={`chip ${statusClass(p.status)}`}>{p.status}</span></td>
                      <td className="r">{money(p.sell_price)}</td>
                      <td className="r">{money(p.cost_price)}</td>
                      <td className="r">{p.margin == null ? '' : Math.round(p.margin * 100) + '%'}</td>
                      <td className="r">{qty(p.sold, p.unit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {form && (
          <section className="panel side" aria-label={form.id ? 'Edit item' : 'New item'}>
            <div className="card-head" style={{ marginBottom: 0 }}>
              <h2>{form.id ? 'Edit item' : 'New item'}</h2>
              <button className="link muted" onClick={() => setForm(null)}>Close</button>
            </div>
            {form.code && <div className="sub">Code {form.code}</div>}
            {form.id && !isOwner && <div className="notice error">Only the owner can change an existing item. You can still add new items.</div>}
            <label className="field">Name
              <input className="input" value={form.name} onChange={set('name')} placeholder="e.g. Ankara maxi dress" autoFocus />
            </label>
            <div className="form-grid">
              <label className="field">Category
                <select className="select" value={form.category} onChange={set('category')}>
                  {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
              <label className="field">Sold by
                <select className="select" value={form.unit} onChange={set('unit')}>
                  {UNITS.map((u) => <option key={u}>{u}</option>)}
                </select>
              </label>
              <label className="field">Selling price
                <input className="input" type="number" min="0" step="0.01" value={form.sell_price} onChange={set('sell_price')} />
              </label>
              <label className="field">Cost price
                <input className="input" type="number" min="0" step="0.01" value={form.cost_price} onChange={set('cost_price')} />
              </label>
              <label className="field">Reorder when down to
                <input className="input" type="number" min="0" value={form.reorder_level} onChange={set('reorder_level')} />
              </label>
              <div className="field">Profit per item
                <div style={{ height: 46, display: 'flex', alignItems: 'center', fontSize: 15, fontWeight: 700, color: 'var(--green-ink)' }}>
                  {money((Number(form.sell_price) || 0) - (Number(form.cost_price) || 0))}{margin != null ? ` (${margin}%)` : ''}
                </div>
              </div>
            </div>
            <button className="btn primary big" onClick={save} disabled={!!form.id && !isOwner}>{form.id ? 'Save changes' : 'Add item'}</button>
            {form.id && isOwner && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <button className="link" onClick={() => go('stock')}>Record new stock</button>
                <button className="link danger" onClick={() => hide(form)}>Hide this item</button>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
