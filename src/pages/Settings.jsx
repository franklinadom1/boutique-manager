import React, { useEffect, useState } from 'react';
import api from '../api.js';

const FIELDS = [
  ['shop_name', 'Shop name', 'Shown at the top of the menu'],
  ['owner_name', 'Your name', 'Used in the greeting on the dashboard'],
  ['currency', 'Currency symbol', 'For example ₦, $, £ or GH₵. Leave empty for none.'],
  ['slow_days', 'Slow mover after (days)', 'Items with no sale for this many days are flagged'],
];

export default function Settings({ settings, reloadSettings }) {
  const [form, setForm] = useState(settings);
  const [msg, setMsg] = useState(null);
  const [dbPath, setDbPath] = useState('');
  useEffect(() => { api.dbLocation().then(setDbPath).catch(() => {}); }, []);

  const save = async () => {
    for (const [key] of FIELDS) {
      if ((form[key] ?? '') !== (settings[key] ?? '')) await api.setSetting(key, form[key] ?? '');
    }
    await reloadSettings();
    setMsg({ type: 'success', text: 'Settings saved.' });
  };
  const chooseBackup = async () => {
    try {
      const file = await api.runBackup(true);
      if (file) setMsg({ type: 'success', text: `Backup saved to ${file}. The app will also back up there each time it closes.` });
      await reloadSettings();
    } catch (e) {
      setMsg({ type: 'error', text: e.message });
    }
  };

  return (
    <div className="page" style={{ maxWidth: 720 }}>
      <header className="page-head"><h1>Settings</h1></header>
      {msg && <div className={`notice ${msg.type}`} role="status">{msg.text}</div>}
      <section className="panel">
        <h2>Shop details</h2>
        {FIELDS.map(([key, label, hint]) => (
          <label key={key} className="field">{label}
            <input className="input" value={form[key] ?? ''} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
            <span className="sub" style={{ fontWeight: 400 }}>{hint}</span>
          </label>
        ))}
        <button className="btn primary" onClick={save} style={{ alignSelf: 'flex-start' }}>Save settings</button>
      </section>
      <section className="panel">
        <h2>Backups</h2>
        <div className="sub" style={{ lineHeight: 1.6 }}>
          Everything is saved on this computer. A backup copies it somewhere else, so nothing is lost if the computer breaks.
          Pick a USB stick, or a Google Drive or OneDrive folder.
        </div>
        <div><strong>Backup folder:</strong> {settings.backup_folder || 'Not chosen yet'}</div>
        <button className="btn" onClick={chooseBackup} style={{ alignSelf: 'flex-start' }}>Choose folder and back up now</button>
        {dbPath && <div className="sub">Database file: {dbPath}</div>}
      </section>
    </div>
  );
}
