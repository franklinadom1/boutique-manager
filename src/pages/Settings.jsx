import React, { useEffect, useState } from 'react';
import api from '../api.js';

const FIELDS = [
  ['shop_name', 'Shop name', 'Shown at the top of the menu'],
  ['owner_name', 'Your name', 'Used in the greeting on the dashboard and in the diary'],
  ['staff_name', 'Staff member’s name', 'Shown on the sales and deliveries she records'],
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
      <PinSection hasPin={settings.has_pin} onChanged={reloadSettings} />
      {settings.has_pin && <StaffPinSection hasStaffPin={settings.has_staff_pin} staffName={settings.staff_name} onChanged={reloadSettings} />}
    </div>
  );
}

function PinSection({ hasPin, onChanged }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [msg, setMsg] = useState(null);
  const digits = (fn) => (e) => fn(e.target.value.replace(/\D/g, '').slice(0, 6));

  const submit = async (turnOff) => {
    setMsg(null);
    if (!turnOff) {
      if (!/^\d{4,6}$/.test(next)) return setMsg({ type: 'error', text: 'The new PIN must be 4 to 6 digits.' });
      if (next !== again) return setMsg({ type: 'error', text: 'The two new PINs don’t match.' });
    }
    try {
      await api.setPin(turnOff ? '' : next, current);
      setCurrent(''); setNext(''); setAgain('');
      setMsg({ type: 'success', text: turnOff ? 'PINs turned off. The app no longer asks for a PIN.' : hasPin ? 'Owner PIN changed.' : 'Owner PIN turned on. Keep it to yourself and write it down somewhere safe. Now set a staff PIN below.' });
      await onChanged();
    } catch (e) {
      setMsg({ type: 'error', text: e.message });
      setCurrent('');
    }
  };

  const pinInput = (label, value, onChange) => (
    <label className="field">{label}
      <input className="input" type="password" inputMode="numeric" autoComplete="off" value={value} onChange={digits(onChange)} style={{ letterSpacing: '0.3em' }} />
    </label>
  );

  return (
    <section className="panel">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2>Owner PIN</h2>
        <span className={`chip ${hasPin ? 'ok' : 'none'}`}>{hasPin ? 'On' : 'Off'}</span>
      </div>
      <div className="sub" style={{ lineHeight: 1.6 }}>
        Only you should know this PIN. It is needed to cancel a sale, give a refund, change a delivery,
        change prices, see the diary and open Settings. Turning it off also turns off the staff PIN.
      </div>
      {msg && <div className={`notice ${msg.type}`} role="status">{msg.text}</div>}
      <div className="form-grid">
        {hasPin && pinInput('Current PIN', current, setCurrent)}
        {hasPin && <div />}
        {pinInput(hasPin ? 'New PIN' : 'Choose a PIN (4 to 6 digits)', next, setNext)}
        {pinInput('Type it again', again, setAgain)}
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button className="btn primary" onClick={() => submit(false)}>{hasPin ? 'Change PIN' : 'Turn on PIN'}</button>
        {hasPin && <button className="btn" onClick={() => submit(true)} disabled={!current}>Turn off PIN</button>}
      </div>
    </section>
  );
}

function StaffPinSection({ hasStaffPin, staffName, onChanged }) {
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [owner, setOwner] = useState('');
  const [msg, setMsg] = useState(null);
  const digits = (fn) => (e) => fn(e.target.value.replace(/\D/g, '').slice(0, 6));

  const submit = async (turnOff) => {
    setMsg(null);
    if (!turnOff) {
      if (!/^\d{4,6}$/.test(next)) return setMsg({ type: 'error', text: 'The staff PIN must be 4 to 6 digits.' });
      if (next !== again) return setMsg({ type: 'error', text: 'The two staff PINs don’t match.' });
    }
    if (!owner) return setMsg({ type: 'error', text: 'Enter your owner PIN to confirm.' });
    try {
      await api.setStaffPin(turnOff ? '' : next, owner);
      setNext(''); setAgain(''); setOwner('');
      setMsg({ type: 'success', text: turnOff ? 'Staff PIN turned off.' : `Staff PIN ${hasStaffPin ? 'changed' : 'turned on'}. Give it to ${staffName || 'your staff'}.` });
      await onChanged();
    } catch (e) {
      setMsg({ type: 'error', text: e.message });
      setOwner('');
    }
  };

  const pinInput = (label, value, onChange) => (
    <label className="field">{label}
      <input className="input" type="password" inputMode="numeric" autoComplete="off" value={value} onChange={digits(onChange)} style={{ letterSpacing: '0.3em' }} />
    </label>
  );

  return (
    <section className="panel">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2>Staff PIN</h2>
        <span className={`chip ${hasStaffPin ? 'ok' : 'none'}`}>{hasStaffPin ? 'On' : 'Off'}</span>
      </div>
      <div className="sub" style={{ lineHeight: 1.6 }}>
        Give this PIN to {staffName || 'your staff'}. It opens the app to record sales and deliveries, and every sale she records shows her name.
        It cannot cancel sales, give refunds, change deliveries or prices, or open Settings and the diary.
      </div>
      {msg && <div className={`notice ${msg.type}`} role="status">{msg.text}</div>}
      <div className="form-grid">
        {pinInput(hasStaffPin ? 'New staff PIN' : 'Staff PIN (4 to 6 digits)', next, setNext)}
        {pinInput('Type it again', again, setAgain)}
        {pinInput('Your owner PIN, to confirm', owner, setOwner)}
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button className="btn primary" onClick={() => submit(false)}>{hasStaffPin ? 'Change staff PIN' : 'Turn on staff PIN'}</button>
        {hasStaffPin && <button className="btn" onClick={() => submit(true)}>Turn off staff PIN</button>}
      </div>
    </section>
  );
}
