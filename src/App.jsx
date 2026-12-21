import React, { useCallback, useEffect, useState } from 'react';
import api from './api.js';
import { setCurrency } from './format.js';
import Dashboard from './pages/Dashboard.jsx';
import RecordSale from './pages/RecordSale.jsx';
import StockIn from './pages/StockIn.jsx';
import Products from './pages/Products.jsx';
import Sales from './pages/Sales.jsx';
import Customers from './pages/Customers.jsx';
import Settings from './pages/Settings.jsx';
import { ConfirmProvider } from './confirm.jsx';

const PAGES = [
  ['dashboard', 'Dashboard', Dashboard],
  ['sale', 'Record sale', RecordSale],
  ['stock', 'Stock in', StockIn],
  ['products', 'Products', Products],
  ['sales', 'Sales', Sales],
  ['customers', 'Customers', Customers],
  ['settings', 'Settings', Settings],
];

function backupStatus(settings) {
  if (!settings.last_backup) return { ok: false, text: 'Not backed up yet' };
  const when = new Date(settings.last_backup);
  const hours = (Date.now() - when.getTime()) / 3600000;
  const label = when.toLocaleString('en-GB', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  return { ok: hours < 48, text: `Last backup: ${label}` };
}

export default function App() {
  const [page, setPage] = useState('dashboard');
  const [settings, setSettings] = useState(null);
  const [backupMsg, setBackupMsg] = useState('');

  const loadSettings = useCallback(async () => {
    const s = await api.getSettings();
    setCurrency(s.currency);
    setSettings(s);
  }, []);
  useEffect(() => { loadSettings(); }, [loadSettings]);

  const backup = async () => {
    setBackupMsg('');
    try {
      const file = await api.runBackup(false);
      if (file) setBackupMsg('Backup saved.');
      await loadSettings();
    } catch (e) {
      setBackupMsg('Backup failed: ' + e.message + ' Is the USB stick plugged in?');
    }
  };

  if (!settings) return null;
  const Current = PAGES.find((p) => p[0] === page)[2];
  const b = backupStatus(settings);

  return (
    <ConfirmProvider hasPin={settings.has_pin}>
    <div className="app" style={{ '--accent': settings.accent || '#7a2e5c' }}>
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">{(settings.shop_name || 'B').trim().charAt(0).toUpperCase()}</div>
          <div>
            <div className="brand-name">{settings.shop_name}</div>
            <div className="brand-sub">Boutique manager</div>
          </div>
        </div>
        <nav className="nav" aria-label="Main">
          {PAGES.map(([id, label]) => (
            <button key={id} className={page === id ? 'active' : ''} aria-current={page === id ? 'page' : undefined} onClick={() => setPage(id)}>
              {label}
            </button>
          ))}
        </nav>
        <div className={`backup-box ${b.ok ? 'ok' : 'warn'}`}>
          <div style={{ fontWeight: 600 }}>{b.ok ? 'Backed up' : 'Backup needed'}</div>
          <div>{b.text}</div>
          {backupMsg && <div style={{ marginTop: 6 }}>{backupMsg}</div>}
          <button className="btn small" onClick={backup}>Back up now</button>
        </div>
      </aside>
      <main className="main">
        <Current key={page} go={setPage} settings={settings} reloadSettings={loadSettings} />
      </main>
    </div>
    </ConfirmProvider>
  );
}
