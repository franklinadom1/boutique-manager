// An in-app "Are you sure?" box that also asks for the PIN when one is set.
// Usage:  const ask = useConfirm();
//         const result = await ask({ title, message, confirmLabel, danger, usePin, textLabel, action: (pin, text) => api.something(pin) });
// textLabel adds a box for a short note (for example why a sale is being cancelled), which is required.
// `action` runs when the person confirms. If it fails (for example a wrong PIN), the box stays open
// and shows the message, so they can try again. Resolves to the action's result, or null if cancelled.
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

const ConfirmContext = createContext(null);
export const useConfirm = () => useContext(ConfirmContext);

export function ConfirmProvider({ hasPin, children }) {
  const [req, setReq] = useState(null);
  const [pin, setPin] = useState('');
  const [text, setText] = useState('');
  const textRef = useRef(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);
  const confirmRef = useRef(null);

  const ask = useCallback(
    (opts) =>
      new Promise((resolve) => {
        setPin('');
        setText('');
        setError('');
        setReq({ usePin: true, confirmLabel: 'Confirm', ...opts, resolve });
      }),
    []
  );

  const needsPin = req && req.usePin && hasPin;

  useEffect(() => {
    if (!req) return;
    (req.textLabel ? textRef.current : needsPin ? inputRef.current : confirmRef.current)?.focus();
  }, [req, needsPin]);

  const close = (value) => {
    req.resolve(value);
    setReq(null);
  };
  const confirm = async () => {
    if (req.textLabel && !text.trim()) return setError(`Fill in: ${req.textLabel}.`);
    if (needsPin && !pin) return setError('Enter the owner’s PIN.');
    setBusy(true);
    setError('');
    try {
      const result = req.action ? await req.action(needsPin ? pin : '', text.trim()) : true;
      close(result == null ? true : result); // an action with nothing to return still counts as done
    } catch (e) {
      setError(e.message);
      setPin('');
      inputRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      {req && (
        <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && !busy && close(null)}>
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title"
            onKeyDown={(e) => { if (e.key === 'Escape' && !busy) close(null); }}>
            <h2 id="dialog-title">{req.title}</h2>
            {req.message && <p className="sub" style={{ margin: 0, lineHeight: 1.6, color: 'var(--muted-2)' }}>{req.message}</p>}
            {req.textLabel && (
              <label className="field">{req.textLabel}
                <input ref={textRef} className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder={req.textPlaceholder || ''}
                  onKeyDown={(e) => e.key === 'Enter' && (needsPin ? inputRef.current?.focus() : confirm())} />
              </label>
            )}
            {needsPin && (
              <label className="field">Owner’s PIN
                <input ref={inputRef} className="input big" type="password" inputMode="numeric" autoComplete="off" maxLength={6}
                  value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                  onKeyDown={(e) => e.key === 'Enter' && confirm()} style={{ letterSpacing: '0.3em' }} />
              </label>
            )}
            {error && <div className="notice error" role="alert">{error}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button className="btn" onClick={() => close(null)} disabled={busy}>Go back</button>
              <button ref={confirmRef} className={`btn ${req.danger ? 'danger' : 'primary'}`} onClick={confirm} disabled={busy}>
                {busy ? 'Working…' : req.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
