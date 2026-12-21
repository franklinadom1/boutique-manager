// Exposes a small, safe set of functions to the screens as window.api.
const { contextBridge, ipcRenderer } = require('electron');

const call = (channel) => async (...args) => {
  const res = await ipcRenderer.invoke(channel, ...args);
  if (!res.ok) throw new Error(res.error);
  return res.data;
};

contextBridge.exposeInMainWorld('api', {
  getSettings: call('settings:get'),
  setSetting: call('settings:set'),
  listProducts: call('products:list'),
  saveProduct: call('products:save'),
  setProductActive: call('products:setActive'),
  addStock: call('stock:add'),
  listStockIn: call('stock:list'),
  updateStock: call('stock:update'),
  deleteStock: call('stock:delete'),
  recordSale: call('sales:record'),
  listSales: call('sales:list'),
  markSalePaid: call('sales:markPaid'),
  deleteSale: call('sales:delete'),
  recordReturn: call('returns:record'),
  setPin: call('pin:set'),
  listCustomers: call('customers:list'),
  getDashboard: call('dashboard:get'),
  runBackup: call('backup:run'),
  dbLocation: call('db:location'),
});
