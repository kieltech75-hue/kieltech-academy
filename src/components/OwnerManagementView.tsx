import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BriefcaseBusiness,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  UserRoundX,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiUrl } from '../lib/api';

type ManagedRole = 'student' | 'faculty' | 'admin' | 'owner' | 'proctor';

interface Vacancy {
  id: string;
  title: string;
  description: string;
}

interface ManagedUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: ManagedRole;
  vacancy?: { id: string; title: string } | null;
}

interface UsersResponse {
  users?: ManagedUser[];
  nextPageToken?: string | null;
  error?: string;
}

interface VacanciesResponse {
  vacancies?: Vacancy[];
  error?: string;
}

async function ownerRequest<T>(idToken: string, path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers ?? {});
  headers.set('Content-Type', 'application/json');
  headers.set('Authorization', `Bearer ${idToken}`);

  const response = await fetch(apiUrl(path), {
    ...init,
    headers,
  });

  const result = response.headers.get('content-type')?.includes('application/json')
    ? (await response.json()) as T & { error?: string }
    : null;

  if (!response.ok) {
    throw new Error(result?.error || 'Owner management is unavailable. Deploy the Node backend and try again.');
  }

  if (!result) {
    throw new Error('The owner-management service returned an invalid response.');
  }

  return result;
}

export const OwnerManagementView: React.FC = () => {
  const { user, profile } = useAuth();
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [vacancies, setVacancies] = useState<Vacancy[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [pageTokens, setPageTokens] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [vacancyBusyId, setVacancyBusyId] = useState<string | null>(null);
  const [selectedUser, setSelectedUser] = useState<ManagedUser | null>(null);
  const [removalTarget, setRemovalTarget] = useState<ManagedUser | null>(null);
  const [dismissalReason, setDismissalReason] = useState('');
  const [vacancyRemovalTarget, setVacancyRemovalTarget] = useState<Vacancy | null>(null);
  const [showVacancyForm, setShowVacancyForm] = useState(false);
  const [vacancyDraft, setVacancyDraft] = useState({ title: '', description: '' });
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadUsers = useCallback(async (pageToken?: string) => {
    if (!user) {
      setError('Sign in with the owner account to manage workers.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const token = await user.getIdToken();
      const query = pageToken ? `?pageToken=${encodeURIComponent(pageToken)}` : '';
      const response = await ownerRequest<UsersResponse>(token, `/api/owner/users${query}`);
      setUsers(response.users || []);
      setNextPageToken(response.nextPageToken || null);
    } catch (loadError) {
      console.error('Could not load owner-managed users:', loadError);
      setError(loadError instanceof Error ? loadError.message : 'Users could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  const loadVacancies = useCallback(async () => {
    if (!user) return;

    try {
      const token = await user.getIdToken();
      const response = await ownerRequest<VacanciesResponse>(token, '/api/owner/vacancies');
      setVacancies(response.vacancies || []);
    } catch (loadError) {
      console.error('Could not load vacancies:', loadError);
      setError(loadError instanceof Error ? loadError.message : 'Vacancies could not be loaded.');
    }
  }, [user]);

  useEffect(() => {
    void loadUsers();
    void loadVacancies();
  }, [loadUsers, loadVacancies]);

  const createVacancy = async () => {
    if (!user) return;
    const title = vacancyDraft.title.trim();
    const description = vacancyDraft.description.trim();

    if (title.length < 2 || title.length > 100) {
      setError('Vacancy titles must be between 2 and 100 characters.');
      return;
    }

    if (description.length > 500) {
      setError('Vacancy descriptions must be 500 characters or fewer.');
      return;
    }

    setError(null);
    setVacancyBusyId('create');

    try {
      const token = await user.getIdToken();
      const response = await ownerRequest<{ vacancy: Vacancy }>(token, '/api/owner/vacancies', {
        method: 'POST',
        body: JSON.stringify({ title, description }),
      });

      const nextVacancy = response.vacancy;
      setVacancies((current) => [...current, nextVacancy].sort((first, second) => first.title.localeCompare(second.title)));
      setVacancyDraft({ title: '', description: '' });
      setShowVacancyForm(false);
    } catch (createError) {
      console.error('Could not create vacancy:', createError);
      setError(createError instanceof Error ? createError.message : 'The vacancy could not be created.');
    } finally {
      setVacancyBusyId(null);
    }
  };

  const removeVacancy = async (vacancy: Vacancy) => {
    if (!user) return;

    setVacancyBusyId(vacancy.id);
    setError(null);

    try {
      const token = await user.getIdToken();
      await ownerRequest<{ id: string; removed: boolean }>(token, `/api/owner/vacancies/${encodeURIComponent(vacancy.id)}`, {
        method: 'DELETE',
      });

      setVacancies((current) => current.filter((entry) => entry.id !== vacancy.id));
      setUsers((current) => current.map((entry) => (
        entry.vacancy?.id === vacancy.id ? { ...entry, vacancy: null } : entry
      )));
      if (selectedUser?.vacancy?.id === vacancy.id) {
        setSelectedUser(null);
      }
      setVacancyRemovalTarget(null);
    } catch (deleteError) {
      console.error('Could not delete vacancy:', deleteError);
      setError(deleteError instanceof Error ? deleteError.message : 'The vacancy could not be removed.');
    } finally {
      setVacancyBusyId(null);
    }
  };

  const assignVacancy = async (account: ManagedUser, vacancyId: string) => {
    if (!user || !vacancyId) return;

    setBusyUid(account.uid);
    setError(null);

    try {
      const token = await user.getIdToken();
      const response = await ownerRequest<{ uid: string; vacancy: { id: string; title: string } }>(
        token,
        `/api/owner/users/${encodeURIComponent(account.uid)}/vacancy`,
        {
          method: 'PUT',
          body: JSON.stringify({ vacancyId }),
        },
      );

      const assignedVacancy = response.vacancy;
      setUsers((current) => current.map((entry) => (
        entry.uid === account.uid ? { ...entry, vacancy: assignedVacancy } : entry
      )));
      setSelectedUser(null);
    } catch (changeError) {
      console.error(`Could not assign job to ${account.uid}:`, changeError);
      setError(changeError instanceof Error ? changeError.message : 'The vacancy assignment could not be saved.');
    } finally {
      setBusyUid(null);
    }
  };

  const setManagedRole = async (account: ManagedUser, role: 'student' | 'proctor') => {
    if (!user || account.role === 'owner' || account.uid === user.uid) return;

    setBusyUid(account.uid);
    setError(null);
    try {
      const token = await user.getIdToken();
      await ownerRequest<{ uid: string; role: ManagedRole }>(
        token,
        `/api/owner/users/${encodeURIComponent(account.uid)}/role`,
        {
          method: 'PUT',
          body: JSON.stringify({ role }),
        },
      );
      setUsers((current) => current.map((entry) => (
        entry.uid === account.uid ? { ...entry, role } : entry
      )));
      setSelectedUser(null);
    } catch (changeError) {
      console.error(`Could not update role for ${account.uid}:`, changeError);
      setError(changeError instanceof Error ? changeError.message : 'The account role could not be saved.');
    } finally {
      setBusyUid(null);
    }
  };

  const removeAssignment = async (account: ManagedUser, reason: string) => {
    if (!user || !account.vacancy) return;
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 3 || trimmedReason.length > 2000) {
      setError('Enter a reason between 3 and 2,000 characters.');
      return;
    }

    setBusyUid(account.uid);
    setError(null);

    try {
      const token = await user.getIdToken();
      await ownerRequest<{ uid: string; removed: boolean }>(
        token,
        `/api/owner/users/${encodeURIComponent(account.uid)}/vacancy`,
        {
          method: 'DELETE',
          body: JSON.stringify({ reason: trimmedReason }),
        },
      );
      setUsers((current) => current.map((entry) => (
        entry.uid === account.uid ? { ...entry, vacancy: null } : entry
      )));
      setSelectedUser(null);
      setRemovalTarget(null);
      setDismissalReason('');
    } catch (removeError) {
      console.error(`Could not remove job assignment for ${account.uid}:`, removeError);
      setError(removeError instanceof Error ? removeError.message : 'The worker assignment could not be removed.');
    } finally {
      setBusyUid(null);
    }
  };

  if (!user || profile?.role !== 'owner') {
    return (
      <section className="mx-auto max-w-2xl rounded-2xl border border-rose-500/30 bg-rose-950/20 p-6 text-center">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-rose-300">Restricted access</p>
        <h2 className="mt-2 text-2xl font-black text-white">CEO &amp; Founder only</h2>
        <p className="mt-3 text-sm leading-6 text-slate-300">
          This worker-management area is only available to the account that holds the CEO &amp; Founder role.
        </p>
      </section>
    );
  }

  const filteredUsers = users.filter((account) => (
    `${account.displayName} ${account.email} ${account.uid} ${account.vacancy?.title || ''}`.toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase())
  ));
  const pageNumber = pageTokens.length + 1;
  const assignedCount = users.filter((account) => account.vacancy?.id).length;

  return (
    <section className="mx-auto max-w-6xl space-y-6 pb-16">
      <header className="rounded-2xl border border-cyan-500/30 bg-gradient-to-br from-cyan-500/10 via-slate-900 to-slate-900 p-6 sm:p-8">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-300">CEO &amp; Founder controls</p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-white">Manage workers</h1>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300">
          Review every Google-linked user, assign each person a vacancy, and manage the active job list.
          Vacancy assignments are kept in Firestore and controlled by the CEO &amp; Founder account only.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-slate-300">
          <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-cyan-200">
            {users.length} users
          </span>
          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-200">
            {assignedCount} assigned
          </span>
          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-amber-200">
            {vacancies.length} vacancies
          </span>
        </div>
      </header>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-950/30 p-4 text-sm text-rose-200" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-slate-400">Workers</p>
              <h2 className="mt-1 text-xl font-bold text-white">Google-linked accounts</h2>
            </div>
            <button
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-semibold text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50"
              disabled={loading}
              onClick={() => void loadUsers(pageTokens[pageTokens.length - 1])}
              type="button"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              Refresh
            </button>
          </div>

          <input
            aria-label="Search workers"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by name, email, UID, or assigned vacancy"
            value={search}
          />

          <div className="max-h-[65vh] overflow-y-auto overscroll-contain rounded-2xl border border-slate-800">
            {loading ? (
              <div className="flex items-center justify-center gap-2 p-10 text-sm text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading workers…
              </div>
            ) : filteredUsers.length === 0 ? (
              <p className="p-10 text-center text-sm text-slate-400">
                {users.length ? 'No workers match your search.' : 'No Google-linked workers were found.'}
              </p>
            ) : (
              <ul className="divide-y divide-slate-800">
                {filteredUsers.map((account) => {
                  const isOwner = account.role === 'owner';
                  const isSelf = account.uid === user?.uid;
                  const busy = busyUid === account.uid;
                  const vacancyTitle = account.vacancy?.title || 'Unassigned';

                  return (
                    <li key={account.uid} className="space-y-3 p-4">
                      <div className="flex min-w-0 items-center gap-3">
                        {account.photoURL ? (
                          <img alt="" className="h-10 w-10 rounded-xl object-cover" src={account.photoURL} />
                        ) : (
                          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-slate-300">
                            <Shield className="h-5 w-5" />
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-white">
                            {account.displayName || 'Google account'}{isSelf ? ' (you)' : ''}
                          </p>
                          <p className="truncate text-xs text-slate-400">{account.email || account.uid}</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${
                          isOwner
                            ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                            : account.role === 'admin'
                              ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-200'
                              : account.role === 'proctor'
                                ? 'border-violet-500/40 bg-violet-500/10 text-violet-200'
                              : 'border-slate-700 bg-slate-950 text-slate-400'
                        }`}>
                          {isOwner ? 'CEO & Founder' : account.role}
                        </span>
                        <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${
                          vacancyTitle === 'Unassigned'
                            ? 'border-slate-700 bg-slate-950 text-slate-400'
                            : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                        }`}>
                          {vacancyTitle}
                        </span>
                      </div>

                      {!isOwner && !isSelf && (
                        <div className="flex flex-wrap items-center gap-2">
                          {(account.role === 'student' || account.role === 'proctor') && (
                            <button
                              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/40 px-3 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/10 disabled:opacity-50"
                              disabled={busy || loading}
                              onClick={() => void setManagedRole(account, account.role === 'proctor' ? 'student' : 'proctor')}
                              type="button"
                            >
                              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                              {account.role === 'proctor' ? 'Remove proctor role' : 'Make proctor'}
                            </button>
                          )}
                          <button
                            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/10 disabled:opacity-50"
                            disabled={busy || loading}
                            onClick={() => setSelectedUser(selectedUser?.uid === account.uid ? null : account)}
                            type="button"
                          >
                            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BriefcaseBusiness className="h-3.5 w-3.5" />}
                            {selectedUser?.uid === account.uid ? 'Close job list' : 'Assign job'}
                          </button>
                          {account.vacancy && (
                            <button
                              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/10 disabled:opacity-50"
                              disabled={busy}
                              onClick={() => {
                                setDismissalReason('');
                                setRemovalTarget(account);
                              }}
                              type="button"
                            >
                              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserRoundX className="h-3.5 w-3.5" />}
                              Remove job
                            </button>
                          )}
                        </div>
                      )}

                      {selectedUser?.uid === account.uid && (
                        <div className="rounded-xl border border-slate-700 bg-slate-950/70 p-3">
                          <p className="mb-2 text-xs font-bold uppercase tracking-[0.2em] text-slate-400">Choose a vacancy</p>
                          {vacancies.length === 0 ? (
                            <p className="text-sm text-slate-400">No vacancies exist yet. Add one from the vacancy panel.</p>
                          ) : (
                            <div className="space-y-2">
                              {vacancies.map((vacancy) => (
                                <button
                                  key={vacancy.id}
                                  className="flex w-full items-start justify-between gap-3 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-left transition-colors hover:border-cyan-500/60 hover:bg-slate-800"
                                  disabled={busy}
                                  onClick={() => void assignVacancy(account, vacancy.id)}
                                  type="button"
                                >
                                  <div>
                                    <p className="text-sm font-semibold text-white">{vacancy.title}</p>
                                    {vacancy.description && (
                                      <p className="mt-1 text-xs text-slate-400">{vacancy.description}</p>
                                    )}
                                  </div>
                                  {account.vacancy?.id === vacancy.id && (
                                    <ShieldCheck className="mt-0.5 h-4 w-4 text-emerald-300" />
                                  )}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <nav aria-label="Worker pages" className="flex items-center justify-between pt-2">
            <button
              className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900 disabled:opacity-40"
              disabled={pageTokens.length === 0 || loading}
              onClick={() => {
                const previous = pageTokens.slice(0, -1);
                setPageTokens(previous);
                void loadUsers(previous[previous.length - 1]);
              }}
              type="button"
            >
              Previous
            </button>
            <span className="text-xs text-slate-500">Page {pageNumber}</span>
            <button
              className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-900 disabled:opacity-40"
              disabled={!nextPageToken || loading}
              onClick={() => {
                if (!nextPageToken) return;
                setPageTokens((current) => [...current, nextPageToken]);
                void loadUsers(nextPageToken);
              }}
              type="button"
            >
              Next
            </button>
          </nav>
        </div>

        <aside className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-slate-400">Vacancies</p>
              <h2 className="mt-1 text-xl font-bold text-white">Job board</h2>
            </div>
            <button
              className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
              onClick={() => setShowVacancyForm((current) => !current)}
              type="button"
            >
              <Plus className="h-3.5 w-3.5" />
              {showVacancyForm ? 'Close' : 'Add vacancy'}
            </button>
          </div>

          {showVacancyForm && (
            <div className="space-y-3 rounded-xl border border-slate-700 bg-slate-950/70 p-3">
              <label className="block text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">
                Vacancy title
                <input
                  className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                  onChange={(event) => setVacancyDraft((current) => ({ ...current, title: event.target.value }))}
                  placeholder="Example: Frontend Developer"
                  value={vacancyDraft.title}
                />
              </label>
              <label className="block text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">
                Description
                <textarea
                  className="mt-2 min-h-[100px] w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                  onChange={(event) => setVacancyDraft((current) => ({ ...current, description: event.target.value }))}
                  placeholder="Describe the role and responsibilities"
                  value={vacancyDraft.description}
                />
              </label>
              <button
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-500 px-3 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-cyan-400 disabled:opacity-50"
                disabled={vacancyBusyId === 'create'}
                onClick={() => void createVacancy()}
                type="button"
              >
                {vacancyBusyId === 'create' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                Save vacancy
              </button>
            </div>
          )}

          {vacancies.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-700 p-5 text-center text-sm text-slate-400">
              No vacancies created yet. Add the first job to begin assigning workers.
            </div>
          ) : (
            <ul className="max-h-[65vh] space-y-3 overflow-y-auto overscroll-contain pr-1">
              {vacancies.map((vacancy) => (
                <li key={vacancy.id} className="rounded-xl border border-slate-700 bg-slate-950/70 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white">{vacancy.title}</p>
                      {vacancy.description && (
                        <p className="mt-1 text-xs leading-5 text-slate-400">{vacancy.description}</p>
                      )}
                    </div>
                    <button
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-2 py-1.5 text-[10px] font-bold uppercase tracking-wide text-rose-200 hover:bg-rose-500/10 disabled:opacity-50"
                      disabled={vacancyBusyId === vacancy.id}
                      onClick={() => setVacancyRemovalTarget(vacancy)}
                      type="button"
                    >
                      {vacancyBusyId === vacancy.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>

      {removalTarget?.vacancy && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
          onClick={() => {
            if (busyUid !== removalTarget.uid) setRemovalTarget(null);
          }}
        >
          <section
            aria-labelledby="remove-job-title"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
            role="alertdialog"
          >
            <div className="flex items-start gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-500/10 text-rose-300">
                <AlertTriangle className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 id="remove-job-title" className="text-lg font-bold text-white">Remove worker assignment?</h2>
                <p className="mt-2 text-sm leading-6 text-slate-300">
                  This will remove <strong className="text-white">{removalTarget.vacancy.title}</strong> from{' '}
                  <strong className="text-white">
                    {removalTarget.displayName || removalTarget.email || 'this worker'}
                  </strong>. They will become unassigned, and the reason below will be sent to their account email.
                </p>
              </div>
              <button
                aria-label="Cancel remove job"
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-50"
                disabled={busyUid === removalTarget.uid}
                onClick={() => setRemovalTarget(null)}
                type="button"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <label className="mt-5 block text-sm font-semibold text-slate-200">
              Dismissal reason
              <textarea
                className="mt-2 min-h-32 w-full resize-y rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm font-normal leading-6 text-white placeholder:text-slate-500 outline-none transition-colors focus:border-cyan-400"
                disabled={busyUid === removalTarget.uid}
                maxLength={2000}
                onChange={(event) => setDismissalReason(event.target.value)}
                placeholder="Explain why this job assignment is ending. This message will be emailed to the worker."
                value={dismissalReason}
              />
              <span className="mt-1 block text-right text-xs font-normal text-slate-500">
                {dismissalReason.length}/2000
              </span>
            </label>
            <div className="mt-6 flex justify-end gap-3">
              <button
                className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50"
                disabled={busyUid === removalTarget.uid}
                onClick={() => setRemovalTarget(null)}
                type="button"
              >
                Cancel
              </button>
              <button
                className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={busyUid === removalTarget.uid || dismissalReason.trim().length < 3}
                onClick={() => void removeAssignment(removalTarget, dismissalReason)}
                type="button"
              >
                {busyUid === removalTarget.uid && <Loader2 className="h-4 w-4 animate-spin" />}
                Remove job
              </button>
            </div>
          </section>
        </div>
      )}
      {vacancyRemovalTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
          onClick={() => {
            if (vacancyBusyId !== vacancyRemovalTarget.id) setVacancyRemovalTarget(null);
          }}
        >
          <section
            aria-labelledby="delete-vacancy-title"
            aria-modal="true"
            className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
            role="alertdialog"
          >
            <div className="flex items-start gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-500/10 text-rose-300">
                <AlertTriangle className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 id="delete-vacancy-title" className="text-lg font-bold text-white">Delete this vacancy?</h2>
                <p className="mt-2 text-sm leading-6 text-slate-300">
                  <strong className="text-white">{vacancyRemovalTarget.title}</strong> will be permanently deleted.
                  Any worker assignment for this vacancy will also be removed.
                </p>
              </div>
              <button
                aria-label="Cancel vacancy deletion"
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white disabled:opacity-50"
                disabled={vacancyBusyId === vacancyRemovalTarget.id}
                onClick={() => setVacancyRemovalTarget(null)}
                type="button"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50"
                disabled={vacancyBusyId === vacancyRemovalTarget.id}
                onClick={() => setVacancyRemovalTarget(null)}
                type="button"
              >
                Cancel
              </button>
              <button
                className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={vacancyBusyId === vacancyRemovalTarget.id}
                onClick={() => void removeVacancy(vacancyRemovalTarget)}
                type="button"
              >
                {vacancyBusyId === vacancyRemovalTarget.id && <Loader2 className="h-4 w-4 animate-spin" />}
                Delete vacancy
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
};
