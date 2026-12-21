import React, { useEffect, useMemo, useRef, useState } from 'react';
import api from '../api.js';
import { money, qty, longToday, todayIso, PAYMENTS, CHANNELS } from '../format.js';

const emptyForm = { payment: 'Cash', channel: 'Shop', customer_name: '', customer_phone: '', discount: '', date: todayIso() };

export default function RecordSale({ go }) {
  const [products, setProducts] = useState([]);
  const [query, setQuery] = useState('');
  const [cart, setCart] = useState([]); // [{ product_id, qty, unit_price }]
  const [form, setForm] = useState(emptyForm);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const searchRef = useRef(null);

  const load = () => api.listProducts().then(setProducts).catch((e) => setError(e.message));
  useEffect(() => { load(); searchRef.current?.focus(); }, []);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const inCart = (id) => cart.find((c) => c.product_id === id)?.qty || 0;

  const q = query.trim().toLowerCase();
  const visible = products.filter(
    (p) => p.stocked > 0 && (!q || p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q) || p.category.toLowerCase().includes(q))
  );

  const setQty = (id, n) => {
    const p = byId.get(id);
    const value = Math.max(0, Math.min(Number(n) || 0, p.in_stock));
    setSaved('');
    setCart((c) => {
      if (value <= 0) return c.filter((l) => l.product_id !== id);
      if (c.some((l) => l.product_id === id)) return c.map((l) => (l.product_id === id ? { ...l, qty: value } : l));
      return [...c, { product_id: id, qty: value, unit_price: p.sell_price }];
    });
  };
  const setPrice = (id, price) => setCart((c) => c.map((l) => (l.product_id === id ? { ...l, unit_price: price } : l)));

  const subtotal = cart.reduce((t, l) => t + l.qty * (Number(l.unit_price) || 0), 0);
  const discount = Math.min(Math.max(Number(form.discount) || 0, 0), subtotal);
  const total = subtotal - discount;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target ? e.target.value : e }));

  const save = async () => {
    setError('');
    setBusy(true);
    try {
      await api.recordSale({ ...form, discount, items: cart });
      setSaved(`${money(total)} by ${form.payment}${form.customer_name ? ' from ' + form.customer_name : ''}`);
      setCart([]);
      setForm({ ...emptyForm, date: form.date });
      setQuery('');
      await load();
      searchRef.current?.focus();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  // Press Enter in the search box to add the first matching item.
  const onSearchKey = (e) => {
    if (e.key === 'Enter' && visible.length) {
      const p = visible.find((x) => x.in_stock - inCart(x.id) > 0);
      if (p) { setQty(p.id, inCart(p.id) + 1); setQuery(''); }
    }
  };

  return (
    <div className="page">
      <div className="sale-layout">
        <section className="sale-left" aria-label="Choose items">
          <div>
            <div className="eyebrow">{longToday()}</div>
            <h1>Record a sale</h1>
          </div>
          <label className="field">
            Find an item
            <input ref={searchRef} className="input big" type="search" placeholder="Type a name, code or category, e.g. dress"
              value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onSearchKey} />
          </label>
          <div className="sub">Tap an item to add it. Press Enter to add the first match.</div>
          {products.length === 0 ? (
            <div className="empty">
              No items yet. <button className="link" onClick={() => go('products')}>Add your products</button> and then record their stock.
            </div>
          ) : visible.length === 0 ? (
            <div className="empty">No item matches that search. Check the spelling, or add it on the Products page.</div>
          ) : (
            <div className="tiles">
              {visible.map((p) => {
                const n = inCart(p.id);
                const left = p.in_stock - n;
                return (
                  <button key={p.id} className={`tile ${n ? 'in-cart' : ''}`} disabled={left <= 0 && !n}
                    onClick={() => left > 0 && setQty(p.id, n + 1)} aria-label={`Add ${p.name}`}>
                    <span className="tile-cat">{p.category}</span>
                    <span className="tile-name">{p.name}</span>
                    <span className="tile-foot">
                      <span className="tile-price">{money(p.sell_price)}{p.unit !== 'piece' ? ` / ${qty(1, p.unit).replace('1 ', '')}` : ''}</span>
                      <span className={`tile-stock ${left <= 0 ? 'out' : left <= p.reorder_level ? 'low' : ''}`}>
                        {left <= 0 ? 'None left' : `${qty(left, p.unit)} left`}
                      </span>
                    </span>
                    {n > 0 && <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent)' }}>{qty(n, p.unit)} in this sale</span>}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="sale-right panel" aria-label="This sale">
          {saved && <div className="notice success" role="status"><strong>Sale saved.</strong> {saved}. Stock has been updated.</div>}
          {error && <div className="notice error" role="alert">{error}</div>}
          <div className="card-head" style={{ marginBottom: 0 }}>
            <h2>This sale</h2>
            {cart.length > 0 && <button className="link muted" onClick={() => setCart([])}>Clear</button>}
          </div>

          {cart.length === 0 && <div className="empty">No items yet. Tap an item on the left.</div>}
          {cart.map((l) => {
            const p = byId.get(l.product_id);
            if (!p) return null;
            return (
              <div key={l.product_id} className="cart-line">
                <div className="name">
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{p.name}</div>
                  <label className="sub" style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                    Price
                    <input className="input" style={{ height: 30, width: 90, fontSize: 13, padding: '0 8px' }} type="number" min="0" step="0.01"
                      value={l.unit_price} onChange={(e) => setPrice(l.product_id, e.target.value)} aria-label={`Price for ${p.name}`} />
                  </label>
                  {l.qty >= p.in_stock && <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--amber-ink)', marginTop: 2 }}>That's all in stock</div>}
                </div>
                <div className="stepper">
                  <button onClick={() => setQty(p.id, l.qty - 1)} aria-label={`One less ${p.name}`}>−</button>
                  <input type="number" min="0" step={p.unit === 'piece' ? 1 : 0.5} value={l.qty} onChange={(e) => setQty(p.id, e.target.value)} aria-label={`Quantity of ${p.name}`} />
                  <button onClick={() => setQty(p.id, l.qty + 1)} disabled={l.qty >= p.in_stock} aria-label={`One more ${p.name}`}>+</button>
                </div>
                <div className="num" style={{ width: 80, fontSize: 14 }}>{money(l.qty * (Number(l.unit_price) || 0))}</div>
              </div>
            );
          })}

          <div className="field">
            Payment
            <div className="pills">
              {PAYMENTS.map((o) => (
                <button key={o} className={`pill ${form.payment === o ? 'on' : ''}`} aria-pressed={form.payment === o} onClick={() => set('payment')(o)}>{o}</button>
              ))}
            </div>
          </div>
          <div className="field">
            Where did this sale come from?
            <div className="pills">
              {CHANNELS.map((o) => (
                <button key={o} className={`pill green ${form.channel === o ? 'on' : ''}`} aria-pressed={form.channel === o} onClick={() => set('channel')(o)}>{o}</button>
              ))}
            </div>
          </div>
          <div className="form-grid">
            <label className="field">Customer {form.payment === 'Owes (credit)' ? '(needed)' : '(optional)'}
              <input className="input" placeholder="Name" value={form.customer_name} onChange={set('customer_name')} />
            </label>
            <label className="field">Phone (optional)
              <input className="input" type="tel" placeholder="For WhatsApp" value={form.customer_phone} onChange={set('customer_phone')} />
            </label>
          </div>

          <div className="totals">
            <div className="line"><span style={{ color: 'var(--muted-2)' }}>Subtotal</span><span className="num">{money(subtotal)}</span></div>
            <div className="line">
              <label htmlFor="discount" style={{ color: 'var(--muted-2)' }}>Discount</label>
              <input id="discount" className="input" style={{ width: 120, height: 40, textAlign: 'right' }} type="number" min="0" placeholder="0.00" value={form.discount} onChange={set('discount')} />
            </div>
            <div className="line">
              <label htmlFor="sale-date" style={{ color: 'var(--muted-2)' }}>Date</label>
              <input id="sale-date" className="input" style={{ width: 170, height: 40 }} type="date" value={form.date} max={todayIso()} onChange={set('date')} />
            </div>
            <div className="line" style={{ marginTop: 4 }}><span style={{ fontSize: 16, fontWeight: 700 }}>Total</span><span className="grand">{money(total)}</span></div>
          </div>
          <button className="btn primary big" onClick={save} disabled={!cart.length || busy}>{busy ? 'Saving…' : 'Save sale'}</button>
        </section>
      </div>
    </div>
  );
}
