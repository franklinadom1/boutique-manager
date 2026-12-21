// Runs the app's screens in a normal web browser, with example data, without Electron.
// Useful for trying the app out or testing changes:  npm run preview:browser
// Then open http://localhost:4173
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase, today } = require('../electron/db');

const PORT = Number(process.env.PORT) || 4173;
const DIST = path.join(__dirname, '..', 'dist');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml' };

function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return today(d);
}

function seed(db) {
  const add = (name, category, cost, sell, reorder, unit) => db.saveProduct({ name, category, cost_price: cost, sell_price: sell, reorder_level: reorder, unit });
  const dress = add('Ankara maxi dress', 'Dresses', 35, 60, 3);
  const bodycon = add('Bodycon midi dress', 'Dresses', 25, 45, 3);
  const linen = add('Linen two-piece set', 'Clothes', 32, 55, 2);
  const sandals = add('Block heel sandals', 'Shoes', 22, 40, 2, 'pair');
  const necklace = add('Gold-plated necklace set', 'Jewelry', 8, 20, 5, 'set');
  const wool = add('Wool trouser material', 'Trouser materials', 9, 15, 10, 'yard');
  const hair = add('Bone straight hair 16 inch', 'Hair', 120, 180, 2, 'bundle');
  const bag = add('Leather handbag', 'Bags', 30, 50, 2);
  db.addStock({ product_id: bag, qty: 5, unit_cost: 30, supplier: 'Supplier A', date: daysAgo(58) });
  db.addStock({ product_id: dress, qty: 6, unit_cost: 35, supplier: 'Supplier B', date: daysAgo(45) });
  db.addStock({ product_id: bodycon, qty: 8, unit_cost: 25, supplier: 'Supplier B', date: daysAgo(45) });
  db.addStock({ product_id: linen, qty: 4, unit_cost: 32, supplier: 'Supplier B', date: daysAgo(42) });
  db.addStock({ product_id: sandals, qty: 6, unit_cost: 22, supplier: 'Supplier A', date: daysAgo(42) });
  db.addStock({ product_id: necklace, qty: 15, unit_cost: 8, supplier: 'Supplier C', date: daysAgo(37) });
  db.addStock({ product_id: wool, qty: 40, unit_cost: 9, supplier: 'Supplier C', date: daysAgo(37) });
  db.addStock({ product_id: hair, qty: 4, unit_cost: 120, supplier: 'Supplier D', date: daysAgo(35) });
  const sale = (days, items, payment, channel, name, phone, discount = 0) =>
    db.recordSale({ date: daysAgo(days), items: items.map(([product_id, qty, unit_price]) => ({ product_id, qty, unit_price })), payment, channel, customer_name: name, customer_phone: phone, discount });
  sale(39, [[dress, 1]], 'Transfer', 'WhatsApp', 'Grace', '08031110001');
  sale(38, [[necklace, 2]], 'Cash', 'Shop', 'Linda');
  sale(33, [[dress, 2, 55]], 'Transfer', 'Instagram', 'Amaka', '08031110002');
  sale(32, [[wool, 6]], 'Cash', 'Shop', 'Mr. Bello', '08031110003');
  sale(26, [[sandals, 1]], 'POS / Card', 'Shop', 'Grace', '08031110001');
  sale(19, [[bodycon, 2]], 'Transfer', 'WhatsApp', 'Tolu', '08031110004');
  sale(14, [[wool, 10]], 'Transfer', 'WhatsApp', 'Mr. Bello', '08031110003');
  sale(11, [[necklace, 4]], 'Cash', 'Market', 'Linda');
  sale(7, [[dress, 1]], 'POS / Card', 'Shop', 'Joy');
  sale(5, [[linen, 1], [necklace, 1]], 'Transfer', 'Instagram', 'Amaka', '08031110002', 5);
  sale(3, [[sandals, 1]], 'Cash', 'Shop', 'Ruth');
  sale(2, [[wool, 8]], 'Transfer', 'WhatsApp', 'Grace', '08031110001');
  sale(0, [[bodycon, 1]], 'Owes (credit)', 'Shop', 'Tolu', '08031110004');
  db.setSetting('shop_name', "Auntie's Boutique");
}

(async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'boutique-preview-')), 'preview.db');
  const db = await openDatabase(file);
  if (!process.argv.includes('--empty')) seed(db);
  const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'boutique-backups-'));

  const methods = {
    getSettings: () => db.getSettings(),
    setSetting: (k, v) => db.setSetting(k, v),
    listProducts: (o) => db.listProducts(o),
    saveProduct: (p) => db.saveProduct(p),
    setProductActive: (id, a) => db.setProductActive(id, a),
    addStock: (e) => db.addStock(e),
    listStockIn: (l) => db.listStockIn(l),
    updateStock: (id, f, pin) => db.updateStock(id, f, pin),
    deleteStock: (id, pin) => db.deleteStock(id, pin),
    recordReturn: (e, pin) => db.recordReturn(e, pin),
    setPin: (n, c) => db.setPin(n, c),
    recordSale: (s) => db.recordSale(s),
    listSales: (o) => db.listSales(o),
    markSalePaid: (id, p) => db.markSalePaid(id, p),
    deleteSale: (id, pin) => db.deleteSale(id, pin),
    listCustomers: () => db.listCustomers(),
    getDashboard: () => db.dashboard(),
    runBackup: () => db.backupTo(backupDir),
    dbLocation: () => db.filePath,
  };

  http
    .createServer((req, res) => {
      if (req.method === 'POST' && req.url.startsWith('/api/')) {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          const fn = methods[req.url.slice(5)];
          let out;
          try {
            if (!fn) throw new Error('Unknown action');
            out = { ok: true, data: fn(...JSON.parse(body || '[]')) ?? null };
          } catch (e) {
            out = { ok: false, error: e.message };
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(out));
        });
        return;
      }
      const rel = decodeURIComponent(req.url.split('?')[0]);
      const target = path.join(DIST, rel === '/' ? 'index.html' : rel);
      if (!target.startsWith(DIST) || !fs.existsSync(target)) {
        res.writeHead(404);
        return res.end('Not found');
      }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(target)] || 'application/octet-stream' });
      fs.createReadStream(target).pipe(res);
    })
    .listen(PORT, () => console.log(`Preview running at http://localhost:${PORT} (example data, nothing is kept)`));
})();
