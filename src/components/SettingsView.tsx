import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  Moon,
  Sun,
  UserRound,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface SettingsViewProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}

function passwordErrorMessage(error: unknown): string {
  const firebaseError = error as { code?: unknown; message?: unknown };
  const code = typeof firebaseError.code === 'string' ? firebaseError.code : '';

  if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
    return 'The current password is incorrect.';
  }
  if (code === 'auth/weak-password') {
    return 'Choose a password with at least 6 characters.';
  }
  if (code === 'auth/email-already-in-use' || code === 'auth/credential-already-in-use') {
    return 'That email/password credential is already linked to another account. Sign in to that account instead; accounts cannot be merged here.';
  }
  if (code === 'auth/requires-recent-login') {
    return 'For your security, sign out and sign back in with Google, then try setting your password again.';
  }
  if (code === 'auth/provider-already-linked') {
    return 'This account already has password sign-in enabled. Refresh the page and use the change-password form.';
  }

  return error instanceof Error ? error.message : 'The password could not be updated. Please try again.';
}

export const SettingsView: React.FC<SettingsViewProps> = ({ theme, onToggleTheme }) => {
  const { user, profile, setAccountPassword, setAuthModalOpen } = useAuth();
  const hasPasswordProvider = Boolean(user?.providerData.some(
    (provider) => provider.providerId === 'password',
  ));
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handlePasswordSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword.length < 6) {
      setError('Your password must contain at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('The new password and confirmation do not match.');
      return;
    }

    setSavingPassword(true);
    try {
      await setAccountPassword(newPassword, hasPasswordProvider ? currentPassword : undefined);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess(hasPasswordProvider
        ? 'Your account password has been changed.'
        : 'Password sign-in is now enabled. You can sign in with this email and password, or continue using Google.');
    } catch (passwordError) {
      console.error('Could not update account password:', passwordError);
      setError(passwordErrorMessage(passwordError));
    } finally {
      setSavingPassword(false);
    }
  };

  if (!user) {
    return (
      <section className="mx-auto max-w-3xl space-y-5 pb-16">
        <header>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-300">Student preferences</p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-white">Settings</h1>
        </header>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <p className="text-sm leading-6 text-slate-300">Sign in to manage your account settings and password.</p>
          <button
            className="mt-4 rounded-xl bg-cyan-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-cyan-300"
            onClick={() => setAuthModalOpen(true)}
            type="button"
          >
            Sign in
          </button>
        </div>
      </section>
    );
  }

  const providers = user.providerData.map((provider) => (
    provider.providerId === 'google.com'
      ? 'Google'
      : provider.providerId === 'password'
        ? 'Email and password'
        : provider.providerId
  ));

  return (
    <section className="mx-auto max-w-3xl space-y-6 pb-16">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-300">Student preferences</p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-white">Settings</h1>
        <p className="mt-2 text-sm leading-6 text-slate-400">
          Manage your account details, sign-in options, and appearance.
        </p>
      </header>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-950/30 p-4 text-sm text-rose-200" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/30 p-4 text-sm text-emerald-200" role="status">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/10 text-cyan-300">
            <UserRound className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg font-bold text-white">Account information</h2>
            <p className="text-xs text-slate-400">Your signed-in KielTech account</p>
          </div>
        </div>
        <dl className="mt-5 grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Name</dt>
            <dd className="mt-1 break-words text-sm text-slate-200">{profile?.displayName || user.displayName || 'Student'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Email</dt>
            <dd className="mt-1 break-words text-sm text-slate-200">{user.email || 'No email address on this account'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Student ID</dt>
            <dd className="mt-1 text-sm text-slate-200">{profile?.studentId || 'Not available'}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Sign-in methods</dt>
            <dd className="mt-1 text-sm text-slate-200">{providers.join(' and ') || 'Not available'}</dd>
          </div>
        </dl>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/10 text-amber-300">
            <KeyRound className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg font-bold text-white">Password and sign-in</h2>
            <p className="text-xs text-slate-400">
              {hasPasswordProvider
                ? 'Change the password used with your email address.'
                : 'Add a password so you can sign in with your email instead of Google.'}
            </p>
          </div>
        </div>

        {!user.email ? (
          <p className="mt-5 rounded-xl border border-amber-500/30 bg-amber-950/20 p-4 text-sm text-amber-200">
            A password cannot be added because this account does not have an email address.
          </p>
        ) : (
          <form className="mt-5 space-y-4" onSubmit={(event) => void handlePasswordSubmit(event)}>
            {hasPasswordProvider && (
              <label className="block text-sm font-medium text-slate-300">
                Current password
                <input
                  autoComplete="current-password"
                  className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-cyan-400"
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  required
                  type="password"
                  value={currentPassword}
                />
              </label>
            )}
            <label className="block text-sm font-medium text-slate-300">
              {hasPasswordProvider ? 'New password' : 'Create password'}
              <input
                autoComplete="new-password"
                className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-cyan-400"
                minLength={6}
                onChange={(event) => setNewPassword(event.target.value)}
                required
                type="password"
                value={newPassword}
              />
            </label>
            <label className="block text-sm font-medium text-slate-300">
              Confirm password
              <input
                autoComplete="new-password"
                className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-cyan-400"
                minLength={6}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
                type="password"
                value={confirmPassword}
              />
            </label>
            <p className="text-xs leading-5 text-slate-500">
              Use at least 6 characters. Google sign-in will continue to work after you add a password.
            </p>
            <button
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 py-3 text-sm font-bold text-slate-950 transition-colors hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={savingPassword}
              type="submit"
            >
              {savingPassword && <Loader2 className="h-4 w-4 animate-spin" />}
              {hasPasswordProvider ? 'Change password' : 'Create password'}
            </button>
          </form>
        )}
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-300">
            {theme === 'dark' ? <Moon className="h-5 w-5" /> : <Sun className="h-5 w-5" />}
          </span>
          <div>
            <h2 className="text-lg font-bold text-white">Appearance</h2>
            <p className="text-xs text-slate-400">Choose the theme used across the academy.</p>
          </div>
        </div>
        <button
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          className="mt-5 inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm font-semibold text-slate-200 transition-colors hover:border-cyan-400/50 hover:bg-slate-800"
          onClick={onToggleTheme}
          type="button"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-300" /> : <Moon className="h-4 w-4 text-indigo-300" />}
          Switch to {theme === 'dark' ? 'light' : 'dark'} theme
        </button>
      </section>
    </section>
  );
};
