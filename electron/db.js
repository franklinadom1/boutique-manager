// Boutique Manager database layer.
// Uses SQLite (via sql.js, so no native build tools are needed on the shop computer).
// The whole database lives in one file; every change is written straight back to disk.

const fs = require('fs');
const crypto = require('crypto');
const path = require('path');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS products (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  code          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  category      TEXT NOT NULL,
  unit          TEXT NOT NULL DEFAULT 'piece',
  cost_price    REAL NOT NULL DEFAULT 0,
  sell_price    REAL NOT NULL DEFAULT 0,
  reorder_level INTEGER NOT NULL DEFAULT 2,
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS stock_in (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  date       TEXT NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty        REAL NOT NULL CHECK (qty > 0),
  unit_cost  REAL NOT NULL DEFAULT 0,
  supplier   TEXT,
  notes      TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS customers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT,
  phone      TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS sales (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  date        TEXT NOT NULL,
  payment     TEXT NOT NULL,
  channel     TEXT NOT NULL,
  customer_id INTEGER REFERENCES customers(id),
  subtotal    REAL NOT NULL,
  discount    REAL NOT NULL DEFAULT 0,
  total       REAL NOT NULL,
  paid        INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS sale_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id    INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty        REAL NOT NULL CHECK (qty > 0),
  unit_price REAL NOT NULL,
  unit_cost  REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS returns (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  date         TEXT NOT NULL,
  sale_id      INTEGER NOT NULL REFERENCES sales(id),
  sale_item_id INTEGER NOT NULL REFERENCES sale_items(id),
  product_id   INTEGER NOT NULL REFERENCES products(id),
  qty          REAL NOT NULL CHECK (qty > 0),
  refund       REAL NOT NULL DEFAULT 0,
  restock      INTEGER NOT NULL DEFAULT 1,
  unit_cost    REAL NOT NULL,
  reason       TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS activity (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  who     TEXT,
  action  TEXT NOT NULL,
  details TEXT
);
CREATE INDEX IF NOT EXISTS idx_returns_product ON returns(product_id);
CREATE INDEX IF NOT EXISTS idx_returns_sale ON returns(sale_id);
CREATE INDEX IF NOT EXISTS idx_stock_in_product ON stock_in(product_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items(product_id);
CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(date);
`;

const CATEGORIES = ['Dresses', 'Clothes', 'Shoes', 'Jewelry', 'Trouser materials', 'Hair', 'Bags'];
const PAYMENTS = ['Cash', 'Transfer', 'POS / Card', 'Owes (credit)'];
const CHANNELS = ['Shop', 'WhatsApp', 'Instagram', 'TikTok', 'Market'];
const DEFAULT_SETTINGS = { shop_name: 'My Boutique', owner_name: 'Auntie', staff_name: 'Staff', slow_days: '45', currency: '' };

// Cancelled sales stay in the database but are left out of every total through these views.
const VIEWS = `
CREATE VIEW IF NOT EXISTS live_sales AS SELECT * FROM sales WHERE voided_at IS NULL;
CREATE VIEW IF NOT EXISTS live_sale_items AS
  SELECT si.* FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE s.voided_at IS NULL;
CREATE VIEW IF NOT EXISTS live_returns AS
  SELECT r.* FROM returns r JOIN sales s ON s.id = r.sale_id WHERE s.voided_at IS NULL;
`;

// Columns added after v0.1/v0.2. Older databases get them when they open.
const NEW_COLUMNS = [
  ['sales', 'created_by', 'TEXT'],
  ['sales', 'voided_at', 'TEXT'],
  ['sales', 'voided_by', 'TEXT'],
  ['sales', 'void_reason', 'TEXT'],
  ['stock_in', 'created_by', 'TEXT'],
  ['returns', 'created_by', 'TEXT'],
];

const MAX_WRONG_PINS = 5;
const LOCKOUT_MS = 60 * 1000;

function today(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

class BoutiqueDB {
  constructor(SQL, filePath) {
    this.filePath = filePath;
    const exists = filePath && fs.existsSync(filePath);
    this.db = exists ? new SQL.Database(fs.readFileSync(filePath)) : new SQL.Database();
    this.db.run('PRAGMA foreign_keys = ON;');
    this.db.exec(SCHEMA);
    for (const [table, col, type] of NEW_COLUMNS) {
      const cols = this.all(`PRAGMA table_info(${table})`).map((c) => c.name);
      if (!cols.includes(col)) this.db.run(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
    }
    this.db.exec(VIEWS);
    this.session = null; // who is using the app right now: { role: 'owner' | 'staff', name }
    this.wrongPins = 0;
    this.pinLockedUntil = 0;
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
      this.db.run('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)', [k, v]);
    }
    this.save();
  }

  // ---------- low-level helpers ----------
  all(sql, params = []) {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      return rows;
    } finally {
      stmt.free();
    }
  }
  get(sql, params = []) {
    return this.all(sql, params)[0];
  }
  run(sql, params = []) {
    this.db.run(sql, params);
    return this.get('SELECT last_insert_rowid() AS id').id;
  }
  transaction(fn) {
    this.db.exec('BEGIN');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      this.save();
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }
  save() {
    if (!this.filePath) return;
    const tmp = this.filePath + '.tmp';
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(tmp, Buffer.from(this.db.export()));
    fs.renameSync(tmp, this.filePath);
  }
  backupTo(folder) {
    this.save();
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const target = path.join(folder, `boutique-backup-${stamp}.db`);
    fs.copyFileSync(this.filePath, target);
    this.setSetting('last_backup', new Date().toISOString());
    this.setSetting('backup_folder', folder);
    return target;
  }

  // ---------- settings ----------
  getSettings() {
    const out = {};
    for (const r of this.all('SELECT key, value FROM settings')) {
      if (!r.key.startsWith('pin_')) out[r.key] = r.value; // never send the PIN, even scrambled, to the screens
    }
    out.has_pin = this.hasPin();
    out.has_staff_pin = this.hasStaffPin();
    return out;
  }
  rawSetting(key) {
    const r = this.get('SELECT value FROM settings WHERE key = ?', [key]);
    return r ? r.value : null;
  }
  writeSetting(key, value) {
    if (value === null) this.db.run('DELETE FROM settings WHERE key = ?', [key]);
    else this.db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, String(value)]);
  }
  setSetting(key, value) {
    if (String(key).startsWith('pin_') || key.startsWith('has_')) throw new Error('Use the PIN section in Settings to change the PIN.');
    this.writeSetting(key, value);
    this.save();
  }

  // ---------- PINs, who is using the app, and the activity diary ----------
  // Two PINs: the owner's (needed to cancel sales, refund, change deliveries and settings)
  // and the staff's (records sales and stock only). Neither is stored as typed: only a salted scrypt hash.
  hasPin() {
    return !!this.rawSetting('pin_hash');
  }
  hasStaffPin() {
    return !!this.rawSetting('pin_staff_hash');
  }
  hashPin(pin, salt) {
    return crypto.scryptSync(String(pin), salt, 32).toString('hex');
  }
  pinMatches(kind, pin) {
    const prefix = kind === 'owner' ? 'pin' : 'pin_staff';
    const hash = this.rawSetting(prefix + '_hash');
    if (!hash || !pin) return false;
    const given = this.hashPin(pin, this.rawSetting(prefix + '_salt'));
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(given, 'hex'));
  }
  storePin(kind, pin) {
    const prefix = kind === 'owner' ? 'pin' : 'pin_staff';
    if (!pin) {
      this.writeSetting(prefix + '_hash', null);
      this.writeSetting(prefix + '_salt', null);
      return;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    this.writeSetting(prefix + '_salt', salt);
    this.writeSetting(prefix + '_hash', this.hashPin(pin, salt));
  }
  ownerName() {
    return this.rawSetting('owner_name') || 'Owner';
  }
  actor() {
    return this.session ? this.session.name : this.ownerName();
  }
  isOwner() {
    return !this.hasPin() || (this.session && this.session.role === 'owner');
  }
  // Slows down guessing: after 5 wrong PINs in a row, nothing is accepted for a minute.
  throttle() {
    const wait = this.pinLockedUntil - Date.now();
    if (wait > 0) throw new Error(`Too many wrong PINs. Wait ${Math.ceil(wait / 1000)} seconds and try again.`);
  }
  wrongPin(what) {
    this.wrongPins += 1;
    // At the lock screen nobody is signed in yet, so we can't say who typed it.
    this.log('Wrong PIN', what, this.session ? this.session.name : 'Unknown (lock screen)');
    if (this.wrongPins >= MAX_WRONG_PINS) {
      this.wrongPins = 0;
      this.pinLockedUntil = Date.now() + LOCKOUT_MS;
    }
  }
  // Every owner-only action calls this with the PIN typed into the confirm box.
  checkPin(pin, what = 'Owner action') {
    if (!this.hasPin()) return;
    this.throttle();
    if (this.pinMatches('owner', pin)) {
      this.wrongPins = 0;
      return;
    }
    const usedStaffPin = this.pinMatches('staff', pin);
    this.wrongPin(`${what}${usedStaffPin ? ' (staff PIN used)' : ''}`);
    this.save();
    throw new Error(usedStaffPin ? "Only the owner's PIN can do this." : 'Wrong PIN. Try again.');
  }
  login(pin) {
    if (!this.hasPin()) {
      this.session = { role: 'owner', name: this.ownerName() };
      return this.session;
    }
    this.throttle();
    if (this.pinMatches('owner', pin)) this.session = { role: 'owner', name: this.ownerName() };
    else if (this.pinMatches('staff', pin)) this.session = { role: 'staff', name: this.rawSetting('staff_name') || 'Staff' };
    else {
      this.wrongPin('Unlocking the app');
      this.save();
      throw new Error('Wrong PIN. Try again.');
    }
    this.wrongPins = 0;
    return this.session;
  }
  logout() {
    this.session = null;
  }
  authStatus() {
    const locked = this.hasPin() && !this.session;
    return {
      locked,
      hasPin: this.hasPin(),
      hasStaffPin: this.hasStaffPin(),
      session: locked ? null : this.session || { role: 'owner', name: this.ownerName() },
    };
  }
  setPin(newPin, currentPin) {
    this.checkPin(currentPin, 'Changing the owner PIN');
    newPin = String(newPin || '').trim();
    if (newPin) {
      if (!/^\d{4,6}$/.test(newPin)) throw new Error('The PIN must be 4 to 6 digits.');
      if (this.pinMatches('staff', newPin)) throw new Error("The owner PIN must be different from the staff PIN.");
    }
    const had = this.hasPin();
    this.storePin('owner', newPin);
    if (!newPin) {
      this.storePin('staff', ''); // no staff PIN without an owner PIN
      this.session = null;
    } else if (!had) {
      this.session = { role: 'owner', name: this.ownerName() };
    }
    this.log(newPin ? (had ? 'Owner PIN changed' : 'Owner PIN turned on') : 'PINs turned off', '', this.ownerName());
    this.save();
    return this.hasPin();
  }
  setStaffPin(newPin, ownerPin) {
    if (!this.hasPin()) throw new Error('Set the owner PIN first.');
    this.checkPin(ownerPin, 'Changing the staff PIN');
    newPin = String(newPin || '').trim();
    if (newPin) {
      if (!/^\d{4,6}$/.test(newPin)) throw new Error('The PIN must be 4 to 6 digits.');
      if (this.pinMatches('owner', newPin)) throw new Error("The staff PIN must be different from the owner's PIN.");
    }
    const had = this.hasStaffPin();
    this.storePin('staff', newPin);
    this.log(newPin ? (had ? 'Staff PIN changed' : 'Staff PIN turned on') : 'Staff PIN turned off', '', this.ownerName());
    this.save();
    return this.hasStaffPin();
  }
  log(action, details = '', who = this.actor()) {
    this.db.run('INSERT INTO activity (who, action, details) VALUES (?, ?, ?)', [who, action, details || null]);
  }
  listActivity(limit = 300) {
    return this.all('SELECT * FROM activity ORDER BY id DESC LIMIT ?', [limit]);
  }

  // ---------- products ----------
  listProducts({ includeInactive = false } = {}) {
    const slowDays = Number(this.getSettings().slow_days) || 45;
    const rows = this.all(
      `SELECT p.*,
         COALESCE((SELECT SUM(qty) FROM stock_in WHERE product_id = p.id), 0) AS stocked,
         COALESCE((SELECT SUM(qty) FROM live_sale_items WHERE product_id = p.id), 0) AS sold_gross,
         COALESCE((SELECT SUM(qty) FROM live_returns WHERE product_id = p.id), 0) AS returned,
         COALESCE((SELECT SUM(qty) FROM live_returns WHERE product_id = p.id AND restock = 1), 0) AS returned_restocked,
         (SELECT MAX(s.date) FROM live_sale_items si JOIN sales s ON s.id = si.sale_id WHERE si.product_id = p.id) AS last_sold,
         (SELECT MIN(date) FROM stock_in WHERE product_id = p.id) AS first_stocked
       FROM products p
       ${includeInactive ? '' : 'WHERE p.active = 1'}
       ORDER BY p.category, p.name`
    );
    const now = new Date(today() + 'T00:00:00');
    return rows.map((p) => {
      const in_stock = round2(p.stocked - p.sold_gross + p.returned_restocked);
      const sold = round2(p.sold_gross - p.returned);
      const since = p.last_sold || p.first_stocked;
      const days_idle = since ? Math.round((now - new Date(since + 'T00:00:00')) / 86400000) : null;
      let status = 'OK';
      if (p.stocked === 0) status = 'Not stocked yet';
      else if (in_stock <= 0) status = 'Out of stock';
      else if (in_stock <= p.reorder_level) status = 'Restock soon';
      else if (days_idle !== null && days_idle > slowDays) status = 'Slow mover';
      return {
        ...p,
        sold,
        in_stock,
        days_idle,
        status,
        margin: p.sell_price > 0 ? (p.sell_price - p.cost_price) / p.sell_price : null,
        stock_value: round2(Math.max(in_stock, 0) * p.cost_price),
      };
    });
  }
  getProduct(id) {
    return this.listProducts({ includeInactive: true }).find((p) => p.id === id);
  }
  nextCode(category) {
    const prefix = ({ Dresses: 'DR', Clothes: 'CL', Shoes: 'SH', Jewelry: 'JW', 'Trouser materials': 'TM', Hair: 'HR', Bags: 'BG' })[category] || 'IT';
    const rows = this.all('SELECT code FROM products WHERE code LIKE ?', [prefix + '-%']);
    const max = rows.reduce((m, r) => Math.max(m, parseInt(r.code.split('-')[1], 10) || 0), 0);
    return `${prefix}-${String(max + 1).padStart(3, '0')}`;
  }
  saveProduct(p) {
    const name = String(p.name || '').trim();
    if (!name) throw new Error('Please give the item a name.');
    if (!CATEGORIES.includes(p.category)) throw new Error('Please choose a category.');
    const sell = Number(p.sell_price);
    const cost = Number(p.cost_price);
    if (!(sell >= 0) || !(cost >= 0)) throw new Error('Prices must be numbers of 0 or more.');
    const fields = [name, p.category, p.unit || 'piece', cost, sell, Math.max(0, parseInt(p.reorder_level, 10) || 0)];
    if (p.id) {
      if (!this.isOwner()) throw new Error('Only the owner can change an existing item.');
      const old = this.get('SELECT * FROM products WHERE id = ?', [p.id]);
      this.db.run('UPDATE products SET name=?, category=?, unit=?, cost_price=?, sell_price=?, reorder_level=? WHERE id=?', [...fields, p.id]);
      const changes = [];
      if (old.name !== name) changes.push(`name "${old.name}" → "${name}"`);
      if (old.sell_price !== sell) changes.push(`price ${old.sell_price} → ${sell}`);
      if (old.cost_price !== cost) changes.push(`cost ${old.cost_price} → ${cost}`);
      if (changes.length) this.log('Item changed', `${old.name}: ${changes.join(', ')}`);
      this.save();
      return p.id;
    }
    const code = (p.code && String(p.code).trim().toUpperCase()) || this.nextCode(p.category);
    if (this.get('SELECT id FROM products WHERE code = ?', [code])) throw new Error(`The code ${code} is already used.`);
    const id = this.run('INSERT INTO products (code, name, category, unit, cost_price, sell_price, reorder_level) VALUES (?,?,?,?,?,?,?)', [code, ...fields]);
    this.save();
    return id;
  }
  setProductActive(id, active) {
    if (!this.isOwner()) throw new Error('Only the owner can hide items.');
    const p = this.get('SELECT name FROM products WHERE id = ?', [id]);
    this.db.run('UPDATE products SET active = ? WHERE id = ?', [active ? 1 : 0, id]);
    this.log(active ? 'Item shown again' : 'Item hidden', p ? p.name : '');
    this.save();
  }

  // ---------- stock in ----------
  addStock({ product_id, qty, unit_cost, supplier, notes, date, update_cost = true }) {
    const product = this.get('SELECT * FROM products WHERE id = ?', [product_id]);
    if (!product) throw new Error('Choose an item first.');
    const q = Number(qty);
    if (!(q > 0)) throw new Error('Quantity must be more than 0.');
    const cost = unit_cost === '' || unit_cost == null ? product.cost_price : Number(unit_cost);
    return this.transaction(() => {
      const id = this.run('INSERT INTO stock_in (date, product_id, qty, unit_cost, supplier, notes, created_by) VALUES (?,?,?,?,?,?,?)', [date || today(), product_id, q, cost, supplier || null, notes || null, this.actor()]);
      if (update_cost && cost !== product.cost_price) {
        this.db.run('UPDATE products SET cost_price = ? WHERE id = ?', [cost, product_id]);
      }
      return id;
    });
  }
  updateStock(id, { qty, unit_cost, supplier, notes, date }, pin) {
    this.checkPin(pin, 'Correcting a delivery');
    const row = this.get('SELECT * FROM stock_in WHERE id = ?', [id]);
    if (!row) throw new Error('That delivery no longer exists.');
    const q = Number(qty);
    if (!(q > 0)) throw new Error('Quantity must be more than 0. To remove the delivery, delete it instead.');
    const cost = Number(unit_cost);
    if (!(cost >= 0)) throw new Error('Cost must be a number of 0 or more.');
    const p = this.getProduct(row.product_id);
    if (p.in_stock - row.qty + q < 0) {
      throw new Error(`That would leave ${p.name} below zero: ${round2(p.stocked - p.in_stock)} have already been sold. The quantity must be at least ${round2(row.qty - p.in_stock)}.`);
    }
    this.db.run('UPDATE stock_in SET qty = ?, unit_cost = ?, supplier = ?, notes = ?, date = ? WHERE id = ?', [q, cost, supplier || null, notes || null, date || row.date, id]);
    this.log('Delivery corrected', `${p.name} on ${row.date}: ${row.qty} at ${row.unit_cost} → ${q} at ${cost}`, this.ownerName());
    this.save();
  }
  deleteStock(id, pin) {
    this.checkPin(pin, 'Deleting a delivery');
    const row = this.get('SELECT * FROM stock_in WHERE id = ?', [id]);
    if (!row) throw new Error('That delivery no longer exists.');
    const p = this.getProduct(row.product_id);
    if (p.in_stock - row.qty < 0) {
      throw new Error(`Can't delete this delivery: some of these ${p.name} have already been sold. Change its quantity instead.`);
    }
    this.db.run('DELETE FROM stock_in WHERE id = ?', [id]);
    this.log('Delivery deleted', `${row.qty} × ${p.name} on ${row.date} at ${row.unit_cost} each${row.created_by ? ', recorded by ' + row.created_by : ''}`, this.ownerName());
    this.save();
  }
  listStockIn(limit = 50) {
    return this.all(
      `SELECT si.*, p.name, p.code, p.unit, ROUND(si.qty * si.unit_cost, 2) AS total_cost
       FROM stock_in si JOIN products p ON p.id = si.product_id
       ORDER BY si.date DESC, si.id DESC LIMIT ?`,
      [limit]
    );
  }

  // ---------- customers ----------
  findOrCreateCustomer(name, phone) {
    name = (name || '').trim();
    phone = (phone || '').replace(/[^\d+]/g, '');
    if (!name && !phone) return null;
    if (phone) {
      const existing = this.get('SELECT * FROM customers WHERE phone = ?', [phone]);
      if (existing) {
        if (name && name !== existing.name) this.db.run('UPDATE customers SET name = ? WHERE id = ?', [name, existing.id]);
        return existing.id;
      }
      return this.run('INSERT INTO customers (name, phone) VALUES (?, ?)', [name || null, phone]);
    }
    const byName = this.get('SELECT id FROM customers WHERE name = ? AND phone IS NULL', [name]);
    return byName ? byName.id : this.run('INSERT INTO customers (name) VALUES (?)', [name]);
  }
  listCustomers() {
    const refunds = (extra) =>
      `(SELECT COALESCE(SUM(r.refund), 0) FROM live_returns r JOIN sales s ON s.id = r.sale_id WHERE s.customer_id = c.id ${extra})`;
    return this.all(
      `SELECT c.*,
         (SELECT COUNT(*) FROM live_sales WHERE customer_id = c.id) AS visits,
         (SELECT COALESCE(SUM(total), 0) FROM live_sales WHERE customer_id = c.id) - ${refunds('')} AS spent,
         (SELECT MAX(date) FROM live_sales WHERE customer_id = c.id) AS last_visit,
         (SELECT COALESCE(SUM(total), 0) FROM live_sales WHERE customer_id = c.id AND paid = 0) - ${refunds('AND s.paid = 0')} AS owes
       FROM customers c ORDER BY last_visit DESC`
    );
  }

  // ---------- sales ----------
  recordSale({ items, payment, channel, customer_name, customer_phone, discount = 0, date }) {
    if (!Array.isArray(items) || items.length === 0) throw new Error('Add at least one item to the sale.');
    if (!PAYMENTS.includes(payment)) throw new Error('Choose how the customer paid.');
    if (!CHANNELS.includes(channel)) throw new Error('Choose where the sale came from.');
    const stock = new Map(this.listProducts({ includeInactive: true }).map((p) => [p.id, p]));
    const lines = items.map((it) => {
      const p = stock.get(it.product_id);
      if (!p) throw new Error('One of the items no longer exists.');
      const qty = Number(it.qty);
      if (!(qty > 0)) throw new Error(`Check the quantity for ${p.name}.`);
      if (qty > p.in_stock) throw new Error(`Only ${p.in_stock} ${p.name} left in stock.`);
      const unit_price = it.unit_price == null || it.unit_price === '' ? p.sell_price : Number(it.unit_price);
      return { product_id: p.id, qty, unit_price, unit_cost: p.cost_price };
    });
    const subtotal = round2(lines.reduce((t, l) => t + l.qty * l.unit_price, 0));
    const disc = Math.min(Math.max(round2(discount), 0), subtotal);
    const total = round2(subtotal - disc);
    return this.transaction(() => {
      const customer_id = this.findOrCreateCustomer(customer_name, customer_phone);
      if (payment === 'Owes (credit)' && !customer_id) throw new Error('For a credit sale, add the customer’s name or phone so you know who owes.');
      const sale_id = this.run(
        'INSERT INTO sales (date, payment, channel, customer_id, subtotal, discount, total, paid, created_by) VALUES (?,?,?,?,?,?,?,?,?)',
        [date || today(), payment, channel, customer_id, subtotal, disc, total, payment === 'Owes (credit)' ? 0 : 1, this.actor()]
      );
      for (const l of lines) {
        this.db.run('INSERT INTO sale_items (sale_id, product_id, qty, unit_price, unit_cost) VALUES (?,?,?,?,?)', [sale_id, l.product_id, l.qty, l.unit_price, l.unit_cost]);
      }
      return { sale_id, total };
    });
  }
  markSalePaid(sale_id, payment) {
    if (!PAYMENTS.includes(payment) || payment === 'Owes (credit)') throw new Error('Choose how it was paid.');
    const sale = this.get('SELECT voided_at FROM sales WHERE id = ?', [sale_id]);
    if (!sale || sale.voided_at) throw new Error('That sale was cancelled.');
    this.db.run('UPDATE sales SET paid = 1, payment = ? WHERE id = ?', [payment, sale_id]);
    this.save();
  }
  // Sales are never deleted. Cancelling marks the sale, keeps it visible, and leaves it out of every total.
  voidSale(sale_id, reason, pin) {
    this.checkPin(pin, 'Cancelling a sale');
    reason = String(reason || '').trim();
    if (!reason) throw new Error('Say why the sale is being cancelled.');
    const sale = this.listSales({ ids: [sale_id] })[0];
    if (!sale) throw new Error('That sale no longer exists.');
    if (sale.voided_at) throw new Error('That sale is already cancelled.');
    const who = this.hasPin() ? this.ownerName() : this.actor();
    this.db.run("UPDATE sales SET voided_at = datetime('now','localtime'), voided_by = ?, void_reason = ? WHERE id = ?", [who, reason, sale_id]);
    const items = sale.items.map((i) => `${i.name} × ${i.qty}`).join(', ');
    this.log('Sale cancelled', `${sale.date}, ${items}, total ${sale.total}${sale.created_by ? ', recorded by ' + sale.created_by : ''}. Reason: ${reason}`, who);
    this.save();
  }
  // A return gives back part of a sale. Restocked items go back on the shelf;
  // damaged ones (restock = false) don't, so their cost stays a loss.
  recordReturn({ sale_item_id, qty, refund, restock = true, reason, date }, pin) {
    this.checkPin(pin, 'Giving a refund');
    const item = this.get(
      `SELECT si.*, s.subtotal, s.total, s.voided_at, p.name FROM sale_items si
       JOIN sales s ON s.id = si.sale_id JOIN products p ON p.id = si.product_id WHERE si.id = ?`,
      [sale_item_id]
    );
    if (!item) throw new Error('That sale item no longer exists.');
    if (item.voided_at) throw new Error('That sale was cancelled, so nothing can be returned from it.');
    const already = this.get('SELECT COALESCE(SUM(qty), 0) AS q FROM returns WHERE sale_item_id = ?', [sale_item_id]).q;
    const left = round2(item.qty - already);
    const q = Number(qty);
    if (!(q > 0)) throw new Error('Enter how many are being returned.');
    if (q > left) throw new Error(left > 0 ? `Only ${left} ${item.name} from this sale can still be returned.` : `All the ${item.name} from this sale have already been returned.`);
    const factor = item.subtotal > 0 ? item.total / item.subtotal : 1;
    const amount = refund === '' || refund == null ? round2(q * item.unit_price * factor) : round2(refund);
    if (!(amount >= 0)) throw new Error('The refund must be 0 or more.');
    return this.transaction(() => {
      const id = this.run(
        'INSERT INTO returns (date, sale_id, sale_item_id, product_id, qty, refund, restock, unit_cost, reason, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [date || today(), item.sale_id, sale_item_id, item.product_id, q, amount, restock ? 1 : 0, item.unit_cost, reason || null, this.hasPin() ? this.ownerName() : this.actor()]
      );
      this.log('Refund', `${q} × ${item.name}, refund ${amount}${restock ? '' : ' (damaged)'}${reason ? '. Reason: ' + reason : ''}`, this.hasPin() ? this.ownerName() : this.actor());
      return { return_id: id, refund: amount };
    });
  }
  listSales({ limit = 50, from, to, includeVoided = true, ids } = {}) {
    const where = [];
    const params = [];
    if (!includeVoided) where.push('s.voided_at IS NULL');
    if (ids) { where.push(`s.id IN (${ids.map(() => '?').join(',')})`); params.push(...ids); }
    if (from) { where.push('s.date >= ?'); params.push(from); }
    if (to) { where.push('s.date <= ?'); params.push(to); }
    const sales = this.all(
      `SELECT s.*, c.name AS customer_name, c.phone AS customer_phone,
         ROUND(s.total - COALESCE((SELECT SUM(qty * unit_cost) FROM sale_items WHERE sale_id = s.id), 0), 2) AS profit
       FROM sales s LEFT JOIN customers c ON c.id = s.customer_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY s.date DESC, s.id DESC LIMIT ?`,
      [...params, limit]
    );
    for (const s of sales) {
      const factor = s.subtotal > 0 ? s.total / s.subtotal : 1;
      s.returns = this.all(
        `SELECT r.*, p.name, p.unit FROM returns r JOIN products p ON p.id = r.product_id WHERE r.sale_id = ? ORDER BY r.id`,
        [s.id]
      );
      s.items = this.all(
        `SELECT si.*, p.name, p.code, p.unit FROM sale_items si JOIN products p ON p.id = si.product_id WHERE si.sale_id = ?`,
        [s.id]
      ).map((it) => {
        const returned = round2(s.returns.filter((r) => r.sale_item_id === it.id).reduce((t, r) => t + r.qty, 0));
        return { ...it, returned, returnable: round2(it.qty - returned), refund_each: round2(it.unit_price * factor) };
      });
      s.refunded = round2(s.returns.reduce((t, r) => t + r.refund, 0));
      s.net_total = round2(s.total - s.refunded);
      const cost = s.items.reduce((t, i) => t + i.qty * i.unit_cost, 0);
      const costBack = s.returns.filter((r) => r.restock).reduce((t, r) => t + r.qty * r.unit_cost, 0);
      s.profit = round2(s.net_total - cost + costBack);
      if (s.voided_at) { s.net_total = 0; s.profit = 0; }
    }
    return sales;
  }

  // ---------- dashboard ----------
  dashboard(refDate = today()) {
    const monthStart = refDate.slice(0, 8) + '01';
    const month = this.get(
      `SELECT COUNT(*) AS count, COALESCE(SUM(total), 0) AS sales FROM live_sales WHERE date >= ? AND date <= ?`,
      [monthStart, refDate]
    );
    const monthCost = this.get(
      `SELECT COALESCE(SUM(si.qty * si.unit_cost), 0) AS cost FROM live_sale_items si JOIN sales s ON s.id = si.sale_id WHERE s.date >= ? AND s.date <= ?`,
      [monthStart, refDate]
    );
    const todayRow = this.get(`SELECT COUNT(*) AS count, COALESCE(SUM(total), 0) AS sales FROM live_sales WHERE date = ?`, [refDate]);
    const voided = this.get(`SELECT COUNT(*) AS count FROM sales WHERE voided_at IS NOT NULL AND substr(voided_at, 1, 10) >= ? AND substr(voided_at, 1, 10) <= ?`, [monthStart, refDate]);
    // Refunds count on the day the item comes back. Restocked items return their cost to the shelf.
    const refundsBetween = (from, to) =>
      this.get(
        `SELECT COALESCE(SUM(refund), 0) AS refund, COALESCE(SUM(CASE WHEN restock = 1 THEN qty * unit_cost ELSE 0 END), 0) AS cost_back
         FROM live_returns WHERE date >= ? AND date <= ?`,
        [from, to]
      );
    const monthReturns = refundsBetween(monthStart, refDate);
    const todayReturns = refundsBetween(refDate, refDate);
    const owed = this.get(
      `SELECT COUNT(*) AS count,
         COALESCE(SUM(total), 0) - COALESCE((SELECT SUM(r.refund) FROM live_returns r JOIN sales s2 ON s2.id = r.sale_id WHERE s2.paid = 0), 0) AS amount
       FROM live_sales WHERE paid = 0`
    );
    const products = this.listProducts();
    const stockValue = round2(products.reduce((t, p) => t + p.stock_value, 0));
    const itemsInStock = round2(products.reduce((t, p) => t + Math.max(p.in_stock, 0), 0));
    const attention = products
      .filter((p) => ['Out of stock', 'Restock soon', 'Slow mover'].includes(p.status))
      .sort((a, b) => ['Out of stock', 'Restock soon', 'Slow mover'].indexOf(a.status) - ['Out of stock', 'Restock soon', 'Slow mover'].indexOf(b.status));

    // Sales by category and channel for the current month; each line's share of any discount is taken off.
    const lines = this.all(
      `SELECT p.category, s.channel, si.qty, si.unit_price, si.unit_cost, s.subtotal, s.total
       FROM live_sale_items si JOIN sales s ON s.id = si.sale_id JOIN products p ON p.id = si.product_id
       WHERE s.date >= ? AND s.date <= ?`,
      [monthStart, refDate]
    );
    const byCategory = Object.fromEntries(CATEGORIES.map((c) => [c, { category: c, units: 0, sales: 0, profit: 0 }]));
    const byChannel = Object.fromEntries(CHANNELS.map((c) => [c, { channel: c, sales: 0, profit: 0 }]));
    for (const l of lines) {
      const factor = l.subtotal > 0 ? l.total / l.subtotal : 0;
      const value = l.qty * l.unit_price * factor;
      const profit = value - l.qty * l.unit_cost;
      const cat = byCategory[l.category] || (byCategory[l.category] = { category: l.category, units: 0, sales: 0, profit: 0 });
      cat.units += l.qty; cat.sales += value; cat.profit += profit;
      const ch = byChannel[l.channel] || (byChannel[l.channel] = { channel: l.channel, sales: 0, profit: 0 });
      ch.sales += value; ch.profit += profit;
    }
    const monthReturnLines = this.all(
      `SELECT p.category, s.channel, r.qty, r.refund, r.restock, r.unit_cost
       FROM live_returns r JOIN sales s ON s.id = r.sale_id JOIN products p ON p.id = r.product_id
       WHERE r.date >= ? AND r.date <= ?`,
      [monthStart, refDate]
    );
    for (const r of monthReturnLines) {
      const loss = r.refund - (r.restock ? r.qty * r.unit_cost : 0);
      const cat = byCategory[r.category] || (byCategory[r.category] = { category: r.category, units: 0, sales: 0, profit: 0 });
      cat.units -= r.qty; cat.sales -= r.refund; cat.profit -= loss;
      const ch = byChannel[r.channel] || (byChannel[r.channel] = { channel: r.channel, sales: 0, profit: 0 });
      ch.sales -= r.refund; ch.profit -= loss;
    }
    const tidy = (o) => Object.values(o).map((r) => ({ ...r, sales: round2(r.sales), profit: round2(r.profit) })).sort((a, b) => b.sales - a.sales);

    return {
      date: refDate,
      today: { count: todayRow.count, sales: round2(todayRow.sales - todayReturns.refund) },
      month: {
        count: month.count,
        sales: round2(month.sales - monthReturns.refund),
        profit: round2(month.sales - monthReturns.refund - monthCost.cost + monthReturns.cost_back),
        refunds: round2(monthReturns.refund),
        cancelled: voided.count,
      },
      stock: { value: stockValue, items: itemsInStock },
      owed: { count: owed.count, amount: round2(owed.amount) },
      attention,
      byCategory: tidy(byCategory),
      byChannel: tidy(byChannel),
      recentSales: this.listSales({ limit: 6, includeVoided: false }),
      settings: this.getSettings(),
    };
  }

  // ---------- the one door the screens come through ----------
  // Checks the app is unlocked and that owner-only actions come from the owner.
  api(method, args = []) {
    const spec = API[method];
    if (!spec) throw new Error('Unknown action: ' + method);
    if (spec.access !== 'public' && this.authStatus().locked) throw new Error('The app is locked. Enter your PIN.');
    if (spec.access === 'owner' && !this.isOwner()) throw new Error('Only the owner can do this.');
    return this[spec.fn || method](...args);
  }
}

// What the screens may call. 'public' works while locked; 'owner' needs the owner to be logged in.
// Cancelling, refunds and delivery changes are 'open' but check the owner's PIN themselves.
const API = {
  getSettings: { access: 'public' },
  authStatus: { access: 'public' },
  login: { access: 'public' },
  logout: { access: 'public' },
  setSetting: { access: 'owner' },
  setPin: { access: 'owner' },
  setStaffPin: { access: 'owner' },
  listActivity: { access: 'owner' },
  setProductActive: { access: 'owner' },
  listProducts: {},
  saveProduct: {},
  addStock: {},
  listStockIn: {},
  updateStock: {},
  deleteStock: {},
  recordSale: {},
  listSales: {},
  markSalePaid: {},
  voidSale: {},
  recordReturn: {},
  listCustomers: {},
  getDashboard: { fn: 'dashboard' },
};

async function openDatabase(filePath, initSqlJs = require('sql.js')) {
  const wasmBinary = fs.readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'));
  const SQL = await initSqlJs({ wasmBinary });
  return new BoutiqueDB(SQL, filePath);
}

module.exports = { openDatabase, BoutiqueDB, API, CATEGORIES, PAYMENTS, CHANNELS, today };
