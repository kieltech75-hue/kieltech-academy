import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { AlertCircle, CheckCircle2, Clock3, ExternalLink, Link2, Loader2 } from 'lucide-react';
import { COURSE_PROJECT_RUBRIC } from '../data/courseProjects';
import {
  createProjectSubmission,
  loadProjectSubmissions,
} from '../lib/projectSubmissions';
import type { ProjectSubmission } from '../types/projectSubmissions';

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}

function statusLabel(status: ProjectSubmission['status']): string {
  if (status === 'reviewed') return 'Reviewed';
  if (status === 'revision_requested') return 'Revision requested';
  return 'Awaiting review';
}

interface ProjectSubmissionPanelProps {
  courseId: string;
  courseName: string;
  stageId: number;
  projectTitle: string;
  user: User | null;
  onRequestSignIn: () => void;
}

export const ProjectSubmissionPanel: React.FC<ProjectSubmissionPanelProps> = ({
  courseId,
  courseName,
  stageId,
  projectTitle,
  user,
  onRequestSignIn,
}) => {
  const [submissions, setSubmissions] = useState<ProjectSubmission[]>([]);
  const [projectUrl, setProjectUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setSubmissions([]);
      return undefined;
    }

    let active = true;
    setLoading(true);
    loadProjectSubmissions(user)
      .then((records) => {
        if (active) setSubmissions(records.filter((record) => record.courseId === courseId));
      })
      .catch((loadError: unknown) => {
        if (!active) return;
        console.error('Could not load project submissions:', loadError);
        setError(loadError instanceof Error ? loadError.message : 'Project submissions could not be loaded.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [courseId, user]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user) {
      onRequestSignIn();
      return;
    }

    const trimmedUrl = projectUrl.trim();
    try {
      const parsedUrl = new URL(trimmedUrl);
      if (parsedUrl.protocol !== 'https:' || parsedUrl.username || parsedUrl.password) {
        throw new Error('invalid project link');
      }
    } catch {
      setError('Enter a valid public HTTPS link to your GitHub/GitLab repository or live demo.');
      return;
    }
    if (notes.trim().length > 2000) {
      setError('Project notes must be 2,000 characters or fewer.');
      return;
    }
    const submissionId = crypto.randomUUID();
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const saved = await createProjectSubmission(user, {
        id: submissionId,
        courseId,
        stageId,
        projectUrl: trimmedUrl,
        notes: notes.trim(),
      });
      setSubmissions((current) => [saved, ...current]);
      setProjectUrl('');
      setNotes('');
      setSuccess('Your project was submitted for review.');
    } catch (submitError) {
      console.error('Could not submit the project:', submitError);
      setError(submitError instanceof Error ? submitError.message : 'Your project could not be submitted.');
      setSuccess(null);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="space-y-5 border-t border-cyan-500/20 pt-5">
      <div>
        <h3 className="text-sm font-bold text-white">Submit your project for review</h3>
        <p className="mt-1 text-xs leading-5 text-slate-400">
          Share a public GitHub/GitLab repository or live demo link for {courseName}. Reviewers must be able to open the link.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-950/30 p-3 text-xs text-rose-200" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <p className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3 text-xs text-emerald-200" role="status">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {success}
        </p>
      )}

      {user ? (
        <form className="grid gap-3" onSubmit={(event) => void handleSubmit(event)}>
          <label className="grid gap-1.5 text-xs font-medium text-slate-300">
            Public project link (GitHub/GitLab or live demo)
            <input
              autoComplete="url"
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-cyan-400"
              maxLength={2048}
              onChange={(event) => setProjectUrl(event.target.value)}
              placeholder="https://github.com/you/your-project"
              required
              type="url"
              value={projectUrl}
            />
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-slate-300">
            Notes for your reviewer
            <textarea
              className="min-h-20 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-cyan-400"
              maxLength={2000}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Describe what you built, how to run it, or anything you want the reviewer to focus on."
              value={notes}
            />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11px] leading-5 text-slate-500">
              Reviews use the published rubric. They are separate from course assessments and certificates.
            </p>
            <button
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={submitting}
              type="submit"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />}
              {submitting ? 'Submitting…' : 'Submit project'}
            </button>
          </div>
        </form>
      ) : (
        <button
          className="rounded-lg border border-cyan-500/40 px-4 py-2.5 text-sm font-semibold text-cyan-200 hover:bg-cyan-500/10"
          onClick={onRequestSignIn}
          type="button"
        >
          Sign in to submit a project
        </button>
      )}

      {(loading || submissions.length > 0) && (
        <div className="space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">Your submissions for {projectTitle}</h4>
          {loading && <p className="flex items-center gap-2 text-xs text-slate-400"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading submissions…</p>}
          {submissions.map((submission) => (
            <article key={submission.id} className="rounded-lg border border-slate-700 bg-slate-950/50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Clock3 className="h-3.5 w-3.5 text-cyan-300" /> Submitted {formatDate(submission.createdAt)}
                </p>
                <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                  submission.status === 'reviewed'
                    ? 'bg-emerald-500/10 text-emerald-300'
                    : submission.status === 'revision_requested'
                      ? 'bg-amber-500/10 text-amber-300'
                      : 'bg-slate-800 text-slate-300'
                }`}>
                  {statusLabel(submission.status)}
                </span>
              </div>
              {submission.projectUrl && (
                <a className="mt-2 inline-flex items-center gap-1.5 text-xs text-cyan-300 underline underline-offset-2" href={submission.projectUrl} rel="noopener noreferrer" target="_blank">
                  Open submitted project <ExternalLink className="h-3 w-3" />
                </a>
              )}
              {submission.notes && <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-400">{submission.notes}</p>}
              {submission.weightedScore !== undefined && (
                <p className="mt-3 border-t border-slate-800 pt-3 text-xs font-semibold text-emerald-200">
                  Rubric score: {submission.weightedScore}/100
                </p>
              )}
              {submission.feedback && (
                <div className="mt-2 rounded-md bg-slate-900 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Reviewer feedback</p>
                  <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-slate-200">{submission.feedback}</p>
                </div>
              )}
              {submission.scores && (
                <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                  {COURSE_PROJECT_RUBRIC.map((criterion) => (
                    <li key={criterion.id} className="text-[11px] text-slate-400">
                      {criterion.criterion}: {submission.scores?.[criterion.id] ?? 0}/100
                    </li>
                  ))}
                </ul>
              )}
              {submission.status === 'revision_requested' && (
                <p className="mt-2 text-[11px] text-amber-200">Review the feedback above and submit a new version when ready.</p>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
