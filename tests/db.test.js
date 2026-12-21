const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../electron/db');

function tmpFile() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'boutique-')), 'test.db');
}

async function setup() {
  const file = tmpFile();
  const db = await openDatabase(file);
  const dress = db.saveProduct({ name: 'Ankara maxi dress', category: 'Dresses', cost_price: 35, sell_price: 60, reorder_level: 3 });
  const bag = db.saveProduct({ name: 'Leather handbag', category: 'Bags', cost_price: 30, sell_price: 50, reorder_level: 2 });
  const fabric = db.saveProduct({ name: 'Wool trouser material', category: 'Trouser materials', unit: 'yard', cost_price: 9, sell_price: 15, reorder_level: 10 });
  return { db, file, dress, bag, fabric };
}

test('products get codes from their category', async () => {
  const { db, dress, bag } = await setup();
  assert.strictEqual(db.getProduct(dress).code, 'DR-001');
  assert.strictEqual(db.getProduct(bag).code, 'BG-001');
  const dress2 = db.saveProduct({ name: 'Bodycon dress', category: 'Dresses', cost_price: 25, sell_price: 45 });
  assert.strictEqual(db.getProduct(dress2).code, 'DR-002');
});

test('stock in and sales update what is left', async () => {
  const { db, dress } = await setup();
  db.addStock({ product_id: dress, qty: 6, unit_cost: 35, date: '2026-11-02' });
  db.recordSale({ items: [{ product_id: dress, qty: 4 }], payment: 'Cash', channel: 'Shop', date: '2026-12-10' });
  const p = db.getProduct(dress);
  assert.strictEqual(p.in_stock, 2);
  assert.strictEqual(p.status, 'Restock soon');
});

test('cannot sell more than is in stock', async () => {
  const { db, dress } = await setup();
  db.addStock({ product_id: dress, qty: 1, date: '2026-12-01' });
  assert.throws(() => db.recordSale({ items: [{ product_id: dress, qty: 2 }], payment: 'Cash', channel: 'Shop' }), /Only 1/);
  assert.strictEqual(db.listSales().length, 0, 'failed sale must not be saved');
});

test('a failed sale leaves no half-saved data', async () => {
  const { db, dress } = await setup();
  db.addStock({ product_id: dress, qty: 3, date: '2026-12-01' });
  assert.throws(() => db.recordSale({ items: [{ product_id: dress, qty: 1 }], payment: 'Owes (credit)', channel: 'Shop' }), /credit sale/);
  assert.strictEqual(db.listSales().length, 0);
  assert.strictEqual(db.getProduct(dress).in_stock, 3);
});

test('slow movers are flagged after 45 days without a sale', async () => {
  const { db, bag } = await setup();
  db.addStock({ product_id: bag, qty: 5, date: '2020-01-01' });
  assert.strictEqual(db.getProduct(bag).status, 'Slow mover');
});

test('discount comes off total and profit', async () => {
  const { db, dress, fabric } = await setup();
  db.addStock({ product_id: dress, qty: 5, date: '2026-12-01' });
  db.addStock({ product_id: fabric, qty: 40, date: '2026-12-01' });
  const { total } = db.recordSale({
    items: [{ product_id: dress, qty: 1 }, { product_id: fabric, qty: 4 }],
    payment: 'Transfer', channel: 'WhatsApp', discount: 10, date: '2026-12-15',
    customer_name: 'Grace', customer_phone: '0801 234 5678',
  });
  assert.strictEqual(total, 110); // 60 + 4*15 = 120, minus 10
  const d = db.dashboard('2026-12-17');
  assert.strictEqual(d.month.sales, 110);
  assert.strictEqual(d.month.profit, 110 - (35 + 4 * 9));
  const sumCat = d.byCategory.reduce((t, c) => t + c.sales, 0);
  assert.ok(Math.abs(sumCat - 110) < 0.01, 'category totals add up to the month total');
  assert.strictEqual(d.byChannel[0].channel, 'WhatsApp');
  assert.strictEqual(db.listCustomers()[0].phone, '08012345678');
});

test('credit sales show as owed until paid', async () => {
  const { db, dress } = await setup();
  db.addStock({ product_id: dress, qty: 2, date: '2026-12-01' });
  const { sale_id } = db.recordSale({ items: [{ product_id: dress, qty: 1 }], payment: 'Owes (credit)', channel: 'Shop', customer_name: 'Tolu', date: '2026-12-16' });
  assert.strictEqual(db.dashboard('2026-12-17').owed.amount, 60);
  db.markSalePaid(sale_id, 'Cash');
  assert.strictEqual(db.dashboard('2026-12-17').owed.amount, 0);
});

test('data survives closing and reopening the app', async () => {
  const { db, file, dress } = await setup();
  db.addStock({ product_id: dress, qty: 4, date: '2026-12-01' });
  db.recordSale({ items: [{ product_id: dress, qty: 1 }], payment: 'Cash', channel: 'Shop' });
  const reopened = await openDatabase(file);
  assert.strictEqual(reopened.getProduct(dress).in_stock, 3);
  assert.strictEqual(reopened.listSales().length, 1);
});

test('backup writes a copy of the database', async () => {
  const { db } = await setup();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-'));
  const target = db.backupTo(folder);
  assert.ok(fs.existsSync(target));
  const copy = await openDatabase(target);
  assert.strictEqual(copy.listProducts().length, 3);
});

// ---------------- v0.2: returns, delivery edits, PIN ----------------

test('a restocked return puts the item back and takes the refund off sales and profit', async () => {
  const { db, dress } = await setup();
  db.addStock({ product_id: dress, qty: 5, date: '2026-12-01' });
  db.recordSale({ items: [{ product_id: dress, qty: 2 }], payment: 'Cash', channel: 'Shop', date: '2026-12-10' });
  const sale = db.listSales()[0];
  const { refund } = db.recordReturn({ sale_item_id: sale.items[0].id, qty: 1, restock: true, reason: 'Wrong size', date: '2026-12-12' });
  assert.strictEqual(refund, 60);
  const p = db.getProduct(dress);
  assert.strictEqual(p.in_stock, 4);
  assert.strictEqual(p.sold, 1);
  const d = db.dashboard('2026-12-17');
  assert.strictEqual(d.month.sales, 60);
  assert.strictEqual(d.month.profit, 60 - 35); // one dress really sold
  const after = db.listSales()[0];
  assert.strictEqual(after.net_total, 60);
  assert.strictEqual(after.profit, 25);
  assert.strictEqual(after.items[0].returnable, 1);
});

test('a damaged return is refunded but does not go back on the shelf', async () => {
  const { db, dress } = await setup();
  db.addStock({ product_id: dress, qty: 5, date: '2026-12-01' });
  db.recordSale({ items: [{ product_id: dress, qty: 1 }], payment: 'Cash', channel: 'Shop', date: '2026-12-10' });
  const item = db.listSales()[0].items[0];
  db.recordReturn({ sale_item_id: item.id, qty: 1, restock: false, reason: 'Torn', date: '2026-12-11' });
  assert.strictEqual(db.getProduct(dress).in_stock, 4);
  const d = db.dashboard('2026-12-17');
  assert.strictEqual(d.month.sales, 0);
  assert.strictEqual(d.month.profit, -35); // the dress's cost is lost
});

test('cannot return more than was bought', async () => {
  const { db, dress } = await setup();
  db.addStock({ product_id: dress, qty: 5, date: '2026-12-01' });
  db.recordSale({ items: [{ product_id: dress, qty: 1 }], payment: 'Cash', channel: 'Shop' });
  const item = db.listSales()[0].items[0];
  db.recordReturn({ sale_item_id: item.id, qty: 1 });
  assert.throws(() => db.recordReturn({ sale_item_id: item.id, qty: 1 }), /already been returned/);
});

test('refund follows the discount given on the sale', async () => {
  const { db, dress, fabric } = await setup();
  db.addStock({ product_id: dress, qty: 5, date: '2026-12-01' });
  db.addStock({ product_id: fabric, qty: 20, date: '2026-12-01' });
  db.recordSale({ items: [{ product_id: dress, qty: 1 }, { product_id: fabric, qty: 4 }], payment: 'Cash', channel: 'Shop', discount: 12 });
  const dressItem = db.listSales()[0].items.find((i) => i.product_id === dress);
  // 120 subtotal, 108 total: each item is 90% of its price
  assert.strictEqual(db.recordReturn({ sale_item_id: dressItem.id, qty: 1 }).refund, 54);
});

test('a return on a credit sale reduces what the customer owes', async () => {
  const { db, dress } = await setup();
  db.addStock({ product_id: dress, qty: 5, date: '2026-12-01' });
  db.recordSale({ items: [{ product_id: dress, qty: 2 }], payment: 'Owes (credit)', channel: 'Shop', customer_name: 'Tolu', date: '2026-12-10' });
  db.recordReturn({ sale_item_id: db.listSales()[0].items[0].id, qty: 1, date: '2026-12-11' });
  assert.strictEqual(db.dashboard('2026-12-17').owed.amount, 60);
  assert.strictEqual(db.listCustomers()[0].owes, 60);
});

test('a delivery can be corrected, but never below what was sold', async () => {
  const { db, dress } = await setup();
  const id = db.addStock({ product_id: dress, qty: 10, unit_cost: 35, date: '2026-12-01' });
  db.recordSale({ items: [{ product_id: dress, qty: 3 }], payment: 'Cash', channel: 'Shop' });
  db.updateStock(id, { qty: 6, unit_cost: 34, date: '2026-12-01' });
  assert.strictEqual(db.getProduct(dress).in_stock, 3);
  assert.throws(() => db.updateStock(id, { qty: 2, unit_cost: 34 }), /at least 3/);
  assert.throws(() => db.deleteStock(id), /already been sold/);
  assert.strictEqual(db.getProduct(dress).in_stock, 3, 'refused changes leave stock alone');
});

test('a delivery with nothing sold can be deleted', async () => {
  const { db, bag } = await setup();
  const id = db.addStock({ product_id: bag, qty: 50, date: '2026-12-01' }); // typo: meant 5
  db.deleteStock(id);
  assert.strictEqual(db.getProduct(bag).stocked, 0);
});

test('with a PIN set, protected actions need the right PIN', async () => {
  const { db, dress } = await setup();
  const id = db.addStock({ product_id: dress, qty: 4, date: '2026-12-01' });
  db.recordSale({ items: [{ product_id: dress, qty: 1 }], payment: 'Cash', channel: 'Shop' });
  const sale = db.listSales()[0];
  db.setPin('2580');
  assert.strictEqual(db.getSettings().has_pin, true);
  assert.ok(!('pin_hash' in db.getSettings()), 'the PIN hash is never sent to the screens');
  assert.throws(() => db.voidSale(sale.id, 'Mistake', '1111'), /Wrong PIN/);
  assert.throws(() => db.deleteStock(id), /Wrong PIN/);
  assert.throws(() => db.recordReturn({ sale_item_id: sale.items[0].id, qty: 1 }, '0000'), /Wrong PIN/);
  assert.throws(() => db.setPin('', '9999'), /Wrong PIN/);
  assert.throws(() => db.setSetting('pin_hash', 'x'), /PIN section/);
  db.voidSale(sale.id, 'Mistake', '2580');
  assert.strictEqual(db.listSales({ includeVoided: false }).length, 0);
  assert.strictEqual(db.getProduct(dress).in_stock, 4);
  db.setPin('', '2580');
  assert.strictEqual(db.getSettings().has_pin, false);
});

test('a PIN must be 4 to 6 digits', async () => {
  const { db } = await setup();
  assert.throws(() => db.setPin('12'), /4 to 6 digits/);
  assert.throws(() => db.setPin('abcd'), /4 to 6 digits/);
});

test('a v0.1 database opens and gains the returns table', async () => {
  const { file } = await setup();
  const SQLinit = require('sql.js');
  const SQL = await SQLinit({ wasmBinary: fs.readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm')) });
  const raw = new SQL.Database(fs.readFileSync(file));
  raw.run('DROP TABLE returns');
  fs.writeFileSync(file, Buffer.from(raw.export()));
  const reopened = await openDatabase(file);
  assert.strictEqual(reopened.listProducts().length, 3);
  assert.strictEqual(reopened.listSales().length, 0);
});

// ---------------- v0.3: owner and staff PINs, cancelling, activity diary ----------------

async function shopWithStaff() {
  const t = await setup();
  t.db.setSetting('staff_name', 'Blessing');
  t.db.setPin('2580');
  t.db.setStaffPin('1111', '2580');
  t.db.logout();
  return t;
}

test('the app is locked until a PIN is entered, and the PIN decides who you are', async () => {
  const { db } = await shopWithStaff();
  assert.strictEqual(db.authStatus().locked, true);
  assert.throws(() => db.api('listProducts'), /locked/);
  assert.throws(() => db.api('login', ['9999']), /Wrong PIN/);
  assert.deepStrictEqual(db.api('login', ['1111']), { role: 'staff', name: 'Blessing' });
  assert.strictEqual(db.api('listProducts').length, 3);
  db.api('logout');
  assert.strictEqual(db.api('login', ['2580']).role, 'owner');
});

test('staff can sell and receive stock, and everything is stamped with their name', async () => {
  const { db, dress } = await shopWithStaff();
  db.api('login', ['1111']);
  db.api('addStock', [{ product_id: dress, qty: 5, date: '2026-12-01' }]);
  db.api('recordSale', [{ items: [{ product_id: dress, qty: 1 }], payment: 'Cash', channel: 'Shop' }]);
  assert.strictEqual(db.listSales()[0].created_by, 'Blessing');
  assert.strictEqual(db.listStockIn()[0].created_by, 'Blessing');
});

test('staff cannot cancel, refund, change deliveries, prices or settings, even with their own PIN', async () => {
  const { db, dress } = await shopWithStaff();
  db.api('login', ['1111']);
  const stockId = db.api('addStock', [{ product_id: dress, qty: 5, date: '2026-12-01' }]);
  db.api('recordSale', [{ items: [{ product_id: dress, qty: 1 }], payment: 'Cash', channel: 'Shop' }]);
  const sale = db.listSales()[0];
  assert.throws(() => db.api('voidSale', [sale.id, 'oops', '1111']), /Only the owner's PIN/);
  assert.throws(() => db.api('recordReturn', [{ sale_item_id: sale.items[0].id, qty: 1 }, '1111']), /Only the owner's PIN/);
  assert.throws(() => db.api('deleteStock', [stockId, '1111']), /Only the owner's PIN/);
  assert.throws(() => db.api('saveProduct', [{ ...db.getProduct(dress), sell_price: 1 }]), /Only the owner/);
  assert.throws(() => db.api('setSetting', ['currency', '$']), /Only the owner/);
  assert.throws(() => db.api('listActivity'), /Only the owner/);
  assert.throws(() => db.api('setStaffPin', ['2222', '1111']), /Only the owner/);
  // staff may still add a brand-new item
  db.api('saveProduct', [{ name: 'Silk scarf', category: 'Clothes', cost_price: 5, sell_price: 12 }]);
  // nothing changed
  assert.strictEqual(db.getProduct(dress).in_stock, 4);
  assert.strictEqual(db.listSales({ includeVoided: false }).length, 1);
});

test('the owner can cancel from a staff session with the owner PIN, and it is all in the diary', async () => {
  const { db, dress } = await shopWithStaff();
  db.api('login', ['1111']);
  db.api('addStock', [{ product_id: dress, qty: 5, date: '2026-12-01' }]);
  db.api('recordSale', [{ items: [{ product_id: dress, qty: 2 }], payment: 'Cash', channel: 'Shop' }]);
  const sale = db.listSales()[0];
  assert.throws(() => db.api('voidSale', [sale.id, '', '2580']), /Say why/);
  db.api('voidSale', [sale.id, 'Customer changed her mind before paying', '2580']);
  const after = db.listSales()[0];
  assert.ok(after.voided_at, 'cancelled sale is still listed');
  assert.strictEqual(after.voided_by, 'Auntie');
  assert.strictEqual(after.net_total, 0);
  assert.strictEqual(db.getProduct(dress).in_stock, 5, 'stock comes back');
  const d = db.dashboard(); // today: the sale and its cancellation both happened today
  assert.strictEqual(d.month.sales, 0);
  assert.strictEqual(d.month.cancelled, 1);
  assert.strictEqual(d.recentSales.length, 0);
  assert.throws(() => db.api('voidSale', [sale.id, 'again', '2580']), /already cancelled/);
  assert.throws(() => db.api('recordReturn', [{ sale_item_id: sale.items[0].id, qty: 1 }, '2580']), /cancelled/);
  db.logout();
  db.api('login', ['2580']);
  const log = db.api('listActivity');
  const cancelled = log.find((l) => l.action === 'Sale cancelled');
  assert.match(cancelled.details, /recorded by Blessing/);
  assert.match(cancelled.details, /changed her mind/);
});

test('wrong PINs and staff PIN misuse are written in the diary', async () => {
  const { db, dress } = await shopWithStaff();
  db.api('login', ['1111']);
  const stockId = db.api('addStock', [{ product_id: dress, qty: 5, date: '2026-12-01' }]);
  assert.throws(() => db.api('deleteStock', [stockId, '1111']));
  assert.throws(() => db.api('deleteStock', [stockId, '4321']));
  const log = db.listActivity();
  assert.strictEqual(log.filter((l) => l.action === 'Wrong PIN').length, 2);
  assert.ok(log.some((l) => /staff PIN used/.test(l.details) && l.who === 'Blessing'));
});

test('a wrong PIN at the lock screen is not blamed on anyone', async () => {
  const { db } = await shopWithStaff();
  assert.throws(() => db.login('0000'));
  assert.strictEqual(db.listActivity()[0].who, 'Unknown (lock screen)');
});

test('five wrong PINs in a row lock PIN entry for a minute', async () => {
  const { db } = await shopWithStaff();
  for (let i = 0; i < 5; i++) assert.throws(() => db.login('0000'), /Wrong PIN/);
  assert.throws(() => db.login('2580'), /Too many wrong PINs/);
  db.pinLockedUntil = 0; // a minute later
  assert.strictEqual(db.login('2580').role, 'owner');
});

test('owner and staff PINs must be different, and turning off the owner PIN removes both', async () => {
  const { db } = await shopWithStaff();
  db.login('2580');
  assert.throws(() => db.setStaffPin('2580', '2580'), /different/);
  assert.throws(() => db.setPin('1111', '2580'), /different/);
  db.setPin('', '2580');
  assert.strictEqual(db.hasStaffPin(), false);
  assert.strictEqual(db.authStatus().locked, false);
});

test('price changes by the owner are written in the diary', async () => {
  const { db, dress } = await setup();
  db.saveProduct({ ...db.getProduct(dress), sell_price: 55 });
  assert.match(db.listActivity()[0].details, /price 60 → 55/);
});

test('a v0.2 database gains the new columns and keeps its data', async () => {
  const { db, file, dress } = await setup();
  db.addStock({ product_id: dress, qty: 3, date: '2026-12-01' });
  db.recordSale({ items: [{ product_id: dress, qty: 1 }], payment: 'Cash', channel: 'Shop' });
  const SQLinit = require('sql.js');
  const SQL = await SQLinit({ wasmBinary: fs.readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm')) });
  const raw = new SQL.Database(fs.readFileSync(file));
  raw.exec('DROP VIEW live_returns; DROP VIEW live_sale_items; DROP VIEW live_sales; DROP TABLE activity;');
  raw.exec('ALTER TABLE sales DROP COLUMN voided_at; ALTER TABLE sales DROP COLUMN voided_by; ALTER TABLE sales DROP COLUMN void_reason; ALTER TABLE sales DROP COLUMN created_by;');
  fs.writeFileSync(file, Buffer.from(raw.export()));
  const reopened = await openDatabase(file);
  assert.strictEqual(reopened.getProduct(dress).in_stock, 2);
  assert.strictEqual(reopened.dashboard().month.cancelled, 0);
});
