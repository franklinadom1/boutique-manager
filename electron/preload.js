// Exposes a small, safe set of functions to the screens as window.api.
// Each call goes to the main process, where db.api checks who is allowed to do what.
const { contextBridge, ipcRenderer } = require('electron');

const unwrap = (res) => {
  if (!res.ok) throw new Error(res.error);
  return res.data;
};
const viaApi = (method) => async (...args) => unwrap(await ipcRenderer.invoke('api', method, args));

const METHODS = [
  'getSettings', 'authStatus', 'login', 'logout', 'setSetting', 'setPin', 'setStaffPin', 'listActivity',
  'listProducts', 'saveProduct', 'setProductActive', 'addStock', 'listStockIn', 'updateStock', 'deleteStock',
  'recordSale', 'listSales', 'markSalePaid', 'voidSale', 'recordReturn', 'listCustomers', 'getDashboard',
];

const api = Object.fromEntries(METHODS.map((m) => [m, viaApi(m)]));
api.runBackup = async (chooseFolder) => unwrap(await ipcRenderer.invoke('backup:run', chooseFolder));
api.dbLocation = async () => unwrap(await ipcRenderer.invoke('db:location'));

contextBridge.exposeInMainWorld('api', api);
