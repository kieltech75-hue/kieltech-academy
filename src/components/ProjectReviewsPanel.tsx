import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ExternalLink, Loader2, MessageSquareText } from 'lucide-react';
import { COURSE_PROJECT_RUBRIC } from '../data/courseProjects';
import { useAuth } from '../context/AuthContext';
import { loadProjectReviews, reviewProjectSubmission } from '../lib/projectSubmissions';
import type { ProjectRubricScores, ProjectSubmission } from '../types/projectSubmissions';

const INITIAL_SCORES = Object.fromEntries(
  COURSE_PROJECT_RUBRIC.map((criterion) => [criterion.id, 0]),
) as ProjectRubricScores;

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}

export const ProjectReviewsPanel: React.FC = () => {
  const { user } = useAuth();
  const [submissions, setSubmissions] = useState<ProjectSubmission[]>([]);
  const [scoresById, setScoresById] = useState<Record<string, ProjectRubricScores>>({});
  const [feedbackById, setFeedbackById] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadSubmissions = async () => {
    if (!user) {
      setLoading(false);
      setError('Sign in to load project submissions for review.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const records = await loadProjectReviews(user);
      setSubmissions(records);
      setScoresById(Object.fromEntries(records.map((record) => [
        record.id,
        { ...INITIAL_SCORES, ...record.scores },
      ])));
      setFeedbackById(Object.fromEntries(records.map((record) => [record.id, record.feedback || ''])));
    } catch (loadError) {
      console.error('Could not load projects for review:', loadError);
      setError(loadError instanceof Error ? loadError.message : 'Project submissions could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSubmissions();
  }, [user]);

  const handleReview = async (
    submission: ProjectSubmission,
    status: 'reviewed' | 'revision_requested',
  ) => {
    if (!user) return;
    const scores = scoresById[submission.id] || INITIAL_SCORES;
    const feedback = feedbackById[submission.id]?.trim() || '';
    if (feedback.length === 0 || feedback.length > 3000) {
      setError('Add reviewer feedback (up to 3,000 characters) before saving the review.');
      return;
    }
    if (COURSE_PROJECT_RUBRIC.some((criterion) => (
      !Number.isInteger(scores[criterion.id])
      || scores[criterion.id] < 0
      || scores[criterion.id] > 100
    ))) {
      setError('Enter whole-number scores between 0 and 100 for every rubric criterion.');
      return;
    }

    setSavingId(submission.id);
    setError(null);
    setSuccess(null);
    try {
      const updated = await reviewProjectSubmission(user, submission.id, { scores, feedback, status });
      setSubmissions((current) => current.map((item) => item.id === updated.id ? updated : item));
      setSuccess(`Review saved for ${submission.studentName}.`);
    } catch (reviewError) {
      console.error('Could not save project feedback:', reviewError);
      setError(reviewError instanceof Error ? reviewError.message : 'The project review could not be saved.');
    } finally {
      setSavingId(null);
    }
  };

  const pendingCount = submissions.filter((submission) => submission.status === 'submitted').length;

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-white">Practical project submissions</h2>
          <p className="mt-1 text-xs leading-5 text-slate-400">
            Review evidence using the published 40/25/20/15 rubric. This formative review does not change exam progress or certificate eligibility.
          </p>
        </div>
        <button
          className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          disabled={loading}
          onClick={() => void loadSubmissions()}
          type="button"
        >
          Refresh
        </button>
      </header>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-950/20 p-3 text-xs text-rose-200" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <p className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3 text-xs text-emerald-200" role="status">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {success}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { label: 'Submissions loaded', value: submissions.length },
          { label: 'Awaiting review', value: pendingCount },
          { label: 'Reviewed or revision requested', value: submissions.length - pendingCount },
        ].map((metric) => (
          <article className="rounded-lg border border-slate-800 bg-slate-900/60 p-4" key={metric.label}>
            <p className="text-xs text-slate-400">{metric.label}</p>
            <p className="mt-1 text-2xl font-bold text-white">{loading ? '…' : metric.value}</p>
          </article>
        ))}
      </div>

      {loading ? (
        <p className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading submissions…
        </p>
      ) : submissions.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">
          No practical project submissions have been received yet.
        </p>
      ) : (
        <div className="space-y-4">
          {submissions.map((submission) => {
            const scores = scoresById[submission.id] || INITIAL_SCORES;
            const weightedScore = COURSE_PROJECT_RUBRIC.reduce(
              (total, criterion) => total + (scores[criterion.id] || 0) * criterion.weight / 100,
              0,
            );
            return (
              <article className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/50 p-4 sm:p-5" key={submission.id}>
                <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-cyan-300">{submission.courseName}</p>
                    <h3 className="mt-1 text-lg font-bold text-white">{submission.projectTitle}</h3>
                    <p className="mt-1 text-xs text-slate-400">
                      {submission.studentName} · {submission.studentEmail || submission.uid} · {formatDate(submission.createdAt)}
                    </p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                    submission.status === 'reviewed'
                      ? 'bg-emerald-500/10 text-emerald-300'
                      : submission.status === 'revision_requested'
                        ? 'bg-amber-500/10 text-amber-300'
                        : 'bg-slate-800 text-slate-300'
                  }`}>
                    {submission.status === 'reviewed' ? 'Reviewed' : submission.status === 'revision_requested' ? 'Revision requested' : 'Awaiting review'}
                  </span>
                </header>

                <div className="space-y-2 text-sm">
                  {submission.projectUrl && (
                    <a className="inline-flex items-center gap-2 text-cyan-300 underline underline-offset-2" href={submission.projectUrl} rel="noopener noreferrer" target="_blank">
                      Open project link <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                  {submission.notes && <p className="whitespace-pre-wrap text-xs leading-5 text-slate-300">{submission.notes}</p>}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  {COURSE_PROJECT_RUBRIC.map((criterion) => (
                    <label className="grid gap-1.5 rounded-lg border border-slate-800 bg-slate-950/50 p-3" key={criterion.id}>
                      <span className="text-xs font-semibold text-white">{criterion.criterion} <span className="text-cyan-300">· {criterion.weight}%</span></span>
                      <span className="text-[11px] leading-5 text-slate-400">{criterion.description}</span>
                      <span className="flex items-center gap-2 text-xs text-slate-300">
                        Score
                        <input
                          aria-label={`${criterion.criterion} score for ${submission.studentName}`}
                          className="w-20 rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-white"
                          max={100}
                          min={0}
                          onChange={(event) => {
                            const value = Number(event.target.value);
                            setScoresById((current) => ({
                              ...current,
                              [submission.id]: { ...(current[submission.id] || INITIAL_SCORES), [criterion.id]: value },
                            }));
                          }}
                          type="number"
                          value={scores[criterion.id] ?? 0}
                        />
                        /100
                      </span>
                    </label>
                  ))}
                </div>

                <p className="text-right text-sm font-bold text-cyan-200">Weighted rubric score: {Math.round(weightedScore * 10) / 10}/100</p>
                <label className="grid gap-1.5 text-xs font-semibold text-slate-300">
                  Feedback for learner
                  <textarea
                    className="min-h-24 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm font-normal text-white outline-none focus:border-cyan-400"
                    maxLength={3000}
                    onChange={(event) => setFeedbackById((current) => ({ ...current, [submission.id]: event.target.value }))}
                    placeholder="Explain what worked well, what needs improvement, and concrete next steps."
                    value={feedbackById[submission.id] || ''}
                  />
                </label>
                <footer className="flex flex-wrap items-center justify-between gap-3">
                  <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <MessageSquareText className="h-3.5 w-3.5" /> Feedback is visible to the submitting learner.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      className="rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/10 disabled:opacity-50"
                      disabled={savingId === submission.id}
                      onClick={() => void handleReview(submission, 'revision_requested')}
                      type="button"
                    >
                      Request revision
                    </button>
                    <button
                      className="rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                      disabled={savingId === submission.id}
                      onClick={() => void handleReview(submission, 'reviewed')}
                      type="button"
                    >
                      {savingId === submission.id ? 'Saving…' : 'Save review'}
                    </button>
                  </div>
                </footer>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
