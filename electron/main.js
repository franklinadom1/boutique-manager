const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const { openDatabase } = require('./db');

let db;
let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1024,
    minHeight: 680,
    title: 'Boutique Manager',
    backgroundColor: '#FAF7F4',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (process.env.VITE_DEV_SERVER) {
    win.loadURL(process.env.VITE_DEV_SERVER);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  // Open outside links (if any) in the normal browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

// Every call from the screens goes through here. Errors are sent back as friendly messages.
function handle(channel, fn) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  });
}

function registerHandlers() {
  handle('settings:get', () => db.getSettings());
  handle('settings:set', (key, value) => db.setSetting(key, value));

  handle('products:list', (opts) => db.listProducts(opts));
  handle('products:save', (p) => db.saveProduct(p));
  handle('products:setActive', (id, active) => db.setProductActive(id, active));

  handle('stock:add', (entry) => db.addStock(entry));
  handle('stock:list', (limit) => db.listStockIn(limit));
  handle('stock:update', (id, fields, pin) => db.updateStock(id, fields, pin));
  handle('stock:delete', (id, pin) => db.deleteStock(id, pin));

  handle('sales:record', (sale) => db.recordSale(sale));
  handle('sales:list', (opts) => db.listSales(opts));
  handle('sales:markPaid', (id, payment) => db.markSalePaid(id, payment));
  handle('sales:delete', (id, pin) => db.deleteSale(id, pin));
  handle('returns:record', (entry, pin) => db.recordReturn(entry, pin));
  handle('pin:set', (newPin, currentPin) => db.setPin(newPin, currentPin));

  handle('customers:list', () => db.listCustomers());
  handle('dashboard:get', () => db.dashboard());

  handle('backup:run', async (chooseFolder) => {
    let folder = db.getSettings().backup_folder;
    if (chooseFolder || !folder) {
      const res = await dialog.showOpenDialog(win, {
        title: 'Choose where to save backups (a USB stick or a Google Drive / OneDrive folder is best)',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (res.canceled || !res.filePaths[0]) return null;
      folder = res.filePaths[0];
    }
    return db.backupTo(folder);
  });
  handle('db:location', () => db.filePath);
}

app.whenReady().then(async () => {
  const file = path.join(app.getPath('userData'), 'boutique.db');
  db = await openDatabase(file);
  registerHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// Try a quick backup when the app closes, if a backup folder has been chosen.
app.on('before-quit', () => {
  try {
    const folder = db && db.getSettings().backup_folder;
    if (folder) db.backupTo(folder);
  } catch (_) {
    /* the USB stick may not be plugged in; the main database is still safe */
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
