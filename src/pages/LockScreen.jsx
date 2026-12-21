import React, { useEffect, useRef, useState } from 'react';
import api from '../api.js';

export default function LockScreen({ settings, onUnlocked }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);
  useEffect(() => { inputRef.current?.focus(); }, []);

  const unlock = async (e) => {
    e?.preventDefault();
    if (!pin) return setError('Enter your PIN.');
    setBusy(true);
    setError('');
    try {
      await api.login(pin);
      await onUnlocked();
    } catch (err) {
      setError(err.message);
      setPin('');
      inputRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="lock-screen">
      <form className="lock-card" onSubmit={unlock}>
        <div className="brand-mark" aria-hidden="true" style={{ width: 56, height: 56, fontSize: 24, borderRadius: 14 }}>
          {(settings.shop_name || 'B').trim().charAt(0).toUpperCase()}
        </div>
        <div style={{ textAlign: 'center' }}>
          <h1 style={{ fontSize: 24 }}>{settings.shop_name}</h1>
          <div className="sub" style={{ marginTop: 6 }}>Enter your PIN to start</div>
        </div>
        <label className="field" style={{ width: '100%' }}>
          <span className="sr-only">PIN</span>
          <input ref={inputRef} className="input big" type="password" inputMode="numeric" autoComplete="off" maxLength={6}
            aria-label="PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            style={{ textAlign: 'center', fontSize: 24, letterSpacing: '0.5em' }} />
        </label>
        {error && <div className="notice error" role="alert" style={{ width: '100%' }}>{error}</div>}
        <button className="btn primary big" type="submit" disabled={busy} style={{ width: '100%' }}>{busy ? 'Checking…' : 'Unlock'}</button>
      </form>
    </div>
  );
}
