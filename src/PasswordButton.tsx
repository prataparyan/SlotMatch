import type { PasswordChange, Submit } from './workspaceTypes.ts';
import { errorMessage } from '../shared.ts';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Eye, EyeOff, KeyRound, X } from 'lucide-react';
import { useDialog } from './utils.ts';

function PasswordField({
  label,
  name,
  busy,
}: {
  label: string;
  name: 'currentPassword' | 'newPassword' | 'confirmPassword';
  busy: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const current = name === 'currentPassword';
  return (
    <div className="passwordField">
      <label htmlFor={name}>{label}</label>
      <div>
        <input
          required
          name={name}
          id={name}
          type={visible ? 'text' : 'password'}
          autoComplete={current ? 'current-password' : 'new-password'}
          minLength={current ? 1 : 10}
          maxLength={128}
          readOnly={busy}
          aria-describedby={name === 'newPassword' ? 'passwordHint' : undefined}
        />
        <button
          type="button"
          className="icon"
          aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </div>
  );
}

function PasswordDialog({
  close,
  changePassword,
}: {
  close: () => void;
  changePassword: PasswordChange;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const dialog = useDialog(() => {
    if (!busy) close();
  });
  async function submit(e: Submit) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const current = String(form.get('currentPassword') ?? '');
    const next = String(form.get('newPassword') ?? '');
    if (next !== form.get('confirmPassword')) return setError('The new passwords do not match.');
    if (current === next) return setError('Choose a password different from your current one.');
    setError('');
    setBusy(true);
    try {
      await changePassword(current, next);
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog {...dialog} aria-labelledby="passwordTitle">
      <div className="dialog passwordDialog">
        <header>
          <h2 id="passwordTitle">{done ? 'Password changed' : 'Change password'}</h2>
          <button className="icon" type="button" disabled={busy} aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        {done ? (
          <>
            <p role="status">
              <CheckCircle2 /> You’re signed in here. All other sessions have been signed out.
            </p>
            <div className="foot">
              <button className="primary" autoFocus onClick={close}>
                Done
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={submit} onChange={() => setError('')}>
            <PasswordField name="currentPassword" label="Current password" busy={busy} />
            <PasswordField name="newPassword" label="New password" busy={busy} />
            <small id="passwordHint">Use 10–128 characters.</small>
            <PasswordField name="confirmPassword" label="Confirm new password" busy={busy} />
            <p>Changing your password signs you out on other devices.</p>
            {error && (
              <p role="alert" className="alert">
                {error}
              </p>
            )}
            <div className="foot">
              <button type="button" onClick={close} disabled={busy}>
                Cancel
              </button>
              <button className="primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save password'}
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}

export function PasswordButton({
  changePassword,
  disabled,
}: {
  changePassword: PasswordChange;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="passwordButton"
        aria-label="Change password"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <KeyRound />
        <span>Change password</span>
      </button>
      {open &&
        createPortal(
          <PasswordDialog close={() => setOpen(false)} changePassword={changePassword} />,
          document.body,
        )}
    </>
  );
}
