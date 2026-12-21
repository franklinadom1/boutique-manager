// Talks to the database. Inside the desktop app this is window.api (from electron/preload.js).
// In a normal browser (npm run preview:browser) it talks to the small test server in tools/ instead.

const METHODS = [
  'getSettings', 'authStatus', 'login', 'logout', 'setSetting', 'setPin', 'setStaffPin', 'listActivity',
  'listProducts', 'saveProduct', 'setProductActive', 'addStock', 'listStockIn', 'updateStock', 'deleteStock',
  'recordSale', 'listSales', 'markSalePaid', 'voidSale', 'recordReturn', 'listCustomers', 'getDashboard',
  'runBackup', 'dbLocation',
];

function browserApi() {
  const api = {};
  for (const m of METHODS) {
    api[m] = async (...args) => {
      const res = await fetch(`/api/${m}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error);
      return json.data;
    };
  }
  return api;
}

const api = typeof window !== 'undefined' && window.api ? window.api : browserApi();
export default api;
