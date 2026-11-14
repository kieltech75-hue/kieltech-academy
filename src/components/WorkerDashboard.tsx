import React, { useEffect, useState } from 'react';
import { AlertCircle, BriefcaseBusiness, Loader2, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiUrl } from '../lib/api';

interface WorkVacancy {
  id: string;
  title: string;
  description: string;
}

interface WorkDashboardResponse {
  role: string;
  vacancy?: WorkVacancy;
  vacancies?: WorkVacancy[];
  error?: string;
}

export const WorkerDashboard: React.FC = () => {
  const { user, profile } = useAuth();
  const [vacancy, setVacancy] = useState<WorkVacancy | null>(null);
  const [vacancies, setVacancies] = useState<WorkVacancy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = async () => {
    if (!user) {
      setError('Sign in to view your work dashboard.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const token = await user.getIdToken();
      const response = await fetch(apiUrl('/api/work/dashboard'), {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = response.headers.get('content-type')?.includes('application/json')
        ? await response.json() as WorkDashboardResponse
        : null;

      if (!response.ok) {
        throw new Error(result?.error || 'The work dashboard could not be loaded.');
      }
      if (!result) {
        throw new Error('The work dashboard returned an invalid response.');
      }

      setVacancy(result.vacancy || null);
      setVacancies(result.vacancies || []);
    } catch (loadError) {
      console.error('Could not load worker dashboard:', loadError);
      setError(loadError instanceof Error ? loadError.message : 'The work dashboard could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, [user]);

  const isOwner = profile?.role === 'owner';

  return (
    <section className="mx-auto max-w-5xl space-y-6 pb-16">
      <header className="rounded-2xl border border-cyan-500/30 bg-gradient-to-br from-cyan-500/10 via-slate-900 to-slate-900 p-6 sm:p-8">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-cyan-300">
          {isOwner ? 'CEO & Founder work access' : 'Staff workspace'}
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-white">Work dashboard</h1>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300">
          {isOwner
            ? 'You can view every active vacancy. Individual job pages have not been created yet.'
            : 'This dashboard shows only the vacancy assigned to your account.'}
        </p>
      </header>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-950/30 p-4 text-sm text-rose-200" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex justify-end">
        <button
          className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-200 transition-colors hover:bg-slate-800 disabled:opacity-50"
          disabled={loading}
          onClick={() => void loadDashboard()}
          type="button"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Refresh
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/60 p-12 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading your work access…
        </div>
      ) : isOwner ? (
        vacancies.length > 0 ? (
          <ul className="grid gap-4 sm:grid-cols-2">
            {vacancies.map((item) => (
              <li key={item.id} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/10 text-cyan-300">
                    <BriefcaseBusiness className="h-5 w-5" />
                  </span>
                  <h2 className="text-lg font-bold text-white">{item.title}</h2>
                </div>
                {item.description && <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-300">{item.description}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-2xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">
            No active vacancies are available.
          </p>
        )
      ) : vacancy ? (
        <article className="rounded-2xl border border-emerald-500/30 bg-slate-900/70 p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-300">
              <BriefcaseBusiness className="h-5 w-5" />
            </span>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300">Your assigned job</p>
              <h2 className="mt-1 text-2xl font-black text-white">{vacancy.title}</h2>
            </div>
          </div>
          {vacancy.description ? (
            <p className="mt-5 whitespace-pre-wrap text-sm leading-7 text-slate-300">{vacancy.description}</p>
          ) : (
            <p className="mt-5 text-sm text-slate-400">No additional job details have been added yet.</p>
          )}
        </article>
      ) : !error ? (
        <p className="rounded-2xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">
          No active job is assigned to this account.
        </p>
      ) : null}
    </section>
  );
};
