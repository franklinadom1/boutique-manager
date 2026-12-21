let currency = '';
export const setCurrency = (c) => { currency = c || ''; };

export const money = (n) =>
  currency + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const qty = (n, unit) => {
  const v = Number(n) || 0;
  const s = Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0+$/, '');
  if (!unit || unit === 'piece') return s;
  if (unit === 'yard') return `${s} yd`;
  if (unit === 'metre') return `${s} m`;
  return `${s} ${unit}${v === 1 ? '' : unit.endsWith('s') ? '' : 's'}`;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const shortDate = (iso) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}${y !== new Date().getFullYear() ? ' ' + y : ''}`;
};
export const longToday = () =>
  new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export const todayIso = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

export const statusClass = (s) =>
  ({ 'Restock soon': 'restock', 'Out of stock': 'out', 'Slow mover': 'slow', OK: 'ok' })[s] || 'none';

export const CATEGORIES = ['Dresses', 'Clothes', 'Shoes', 'Jewelry', 'Trouser materials', 'Hair', 'Bags'];
export const PAYMENTS = ['Cash', 'Transfer', 'POS / Card', 'Owes (credit)'];
export const CHANNELS = ['Shop', 'WhatsApp', 'Instagram', 'TikTok', 'Market'];
export const UNITS = ['piece', 'yard', 'metre', 'pair', 'set', 'bundle'];
