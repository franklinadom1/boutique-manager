import React, { useCallback, useEffect, useRef, useState } from 'react';
import api from './api.js';
import { setCurrency } from './format.js';
import Dashboard from './pages/Dashboard.jsx';
import RecordSale from './pages/RecordSale.jsx';
import StockIn from './pages/StockIn.jsx';
import Products from './pages/Products.jsx';
import Sales from './pages/Sales.jsx';
import Customers from './pages/Customers.jsx';
import Activity from './pages/Activity.jsx';
import Settings from './pages/Settings.jsx';
import LockScreen from './pages/LockScreen.jsx';
import { ConfirmProvider } from './confirm.jsx';

// [id, label, component, owner only?]
const PAGES = [
  ['dashboard', 'Dashboard', Dashboard],
  ['sale', 'Record sale', RecordSale],
  ['stock', 'Stock in', StockIn],
  ['products', 'Products', Products],
  ['sales', 'Sales', Sales],
  ['customers', 'Customers', Customers],
  ['activity', 'Diary', Activity, true],
  ['settings', 'Settings', Settings, true],
];

// When the owner is logged in and walks away, the app locks itself after this long without use.
const OWNER_IDLE_MINUTES = 10;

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
  const [auth, setAuth] = useState(null);
  const [backupMsg, setBackupMsg] = useState('');
  const idleTimer = useRef(null);

  const reload = useCallback(async () => {
    const [s, a] = await Promise.all([api.getSettings(), api.authStatus()]);
    setCurrency(s.currency);
    setSettings(s);
    setAuth(a);
  }, []);
  useEffect(() => { reload(); }, [reload]);

  const lock = useCallback(async () => {
    await api.logout();
    setPage('dashboard');
    await reload();
  }, [reload]);

  const isOwner = auth?.session?.role === 'owner';

  // Auto-lock for the owner only: staff stay signed in so selling isn't interrupted.
  useEffect(() => {
    if (!auth || auth.locked || !auth.hasPin || !isOwner) return undefined;
    const restart = () => {
      clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(lock, OWNER_IDLE_MINUTES * 60 * 1000);
    };
    const events = ['mousedown', 'keydown', 'wheel'];
    events.forEach((e) => window.addEventListener(e, restart));
    restart();
    return () => {
      clearTimeout(idleTimer.current);
      events.forEach((e) => window.removeEventListener(e, restart));
    };
  }, [auth, isOwner, lock]);

  const backup = async () => {
    setBackupMsg('');
    try {
      const file = await api.runBackup(false);
      if (file) setBackupMsg('Backup saved.');
      await reload();
    } catch (e) {
      setBackupMsg('Backup failed: ' + e.message);
    }
  };

  if (!settings || !auth) return null;
  if (auth.locked) return <LockScreen settings={settings} onUnlocked={reload} />;

  const visible = PAGES.filter((p) => !p[3] || isOwner);
  const current = visible.find((p) => p[0] === page) || visible[0];
  const Current = current[2];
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
            {visible.map(([id, label]) => (
              <button key={id} className={current[0] === id ? 'active' : ''} aria-current={current[0] === id ? 'page' : undefined} onClick={() => setPage(id)}>
                {label}
              </button>
            ))}
          </nav>
          <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {auth.hasPin && (
              <div className="who-box">
                <div>
                  <div style={{ fontWeight: 600 }}>{auth.session.name}</div>
                  <div className="sub">{isOwner ? 'Owner' : 'Staff'}</div>
                </div>
                <button className="btn small" onClick={lock}>Lock</button>
              </div>
            )}
            <div className={`backup-box ${b.ok ? 'ok' : 'warn'}`} style={{ marginTop: 0 }}>
              <div style={{ fontWeight: 600 }}>{b.ok ? 'Backed up' : 'Backup needed'}</div>
              <div>{b.text}</div>
              {backupMsg && <div style={{ marginTop: 6 }}>{backupMsg}</div>}
              <button className="btn small" onClick={backup}>Back up now</button>
            </div>
          </div>
        </aside>
        <main className="main">
          <Current key={current[0]} go={setPage} settings={settings} session={auth.session} isOwner={isOwner} reloadSettings={reload} />
        </main>
      </div>
    </ConfirmProvider>
  );
}
