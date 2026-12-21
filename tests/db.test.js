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
