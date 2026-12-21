import { useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { Modal } from './Dialogs';

function PasswordField({ label, value, onChange, show, autoFocus }: { label: string; value: string; onChange: (v: string) => void; show: boolean; autoFocus?: boolean }) {
  return (
    <label>
      {label}
      <input
        type={show ? 'text' : 'password'}
        value={value}
        autoFocus={autoFocus}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

// Asks for the password of an encrypted PDF. It is only used on this device.
export function PasswordDialog({
  name,
  wrong,
  onSubmit,
  onCancel,
}: {
  name: string;
  wrong: boolean;
  onSubmit: (password: string) => void;
  onCancel: () => void;
}) {
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  return (
    <Modal title="Password required" onClose={onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (pw) onSubmit(pw);
        }}
      >
        <p className="hint" style={{ padding: 0, margin: '0 0 12px' }}>
          <Lock size={13} style={{ verticalAlign: '-2px' }} /> <strong>{name}</strong> is password-protected. The password is used only on this device to open the file.
        </p>
        <div className="password-row">
          <PasswordField label="Password" value={pw} onChange={setPw} show={show} autoFocus />
          <button type="button" className="btn" title={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
        {wrong && <p className="error-text">That password is incorrect. Try again.</p>}
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>Cancel</button>
          <button type="submit" className="primary" disabled={!pw}>Open</button>
        </div>
      </form>
    </Modal>
  );
}

// Sets, changes or removes the password applied to downloaded copies.
export function SecurityDialog({
  active,
  onApply,
  onClose,
}: {
  active: boolean;
  onApply: (password: string | null) => void;
  onClose: () => void;
}) {
  const [pw, setPw] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const mismatch = confirm.length > 0 && pw !== confirm;
  return (
    <Modal title="Password protection" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (pw && pw === confirm) onApply(pw);
        }}
      >
        <p className="hint" style={{ padding: 0, margin: '0 0 12px' }}>
          {active
            ? 'Saved and extracted files are encrypted with a password (AES-256). Enter a new password to change it, or remove protection below.'
            : 'Encrypt saved and extracted files with a password (AES-256). Anyone with the password can open and edit the file; there is no way to recover a lost password.'}
        </p>
        <div className="password-row">
          <PasswordField label={active ? 'New password' : 'Password'} value={pw} onChange={setPw} show={show} autoFocus />
          <button type="button" className="btn" title={show ? 'Hide passwords' : 'Show passwords'} onClick={() => setShow(!show)}>
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
        <div className="password-row">
          <PasswordField label="Confirm password" value={confirm} onChange={setConfirm} show={show} />
        </div>
        {mismatch && <p className="error-text">The passwords don't match.</p>}
        <div className="modal-actions">
          {active && (
            <button type="button" className="danger" onClick={() => onApply(null)}>
              Remove protection
            </button>
          )}
          <div className="grow" />
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={!pw || pw !== confirm}>
            {active ? 'Change password' : 'Set password'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
