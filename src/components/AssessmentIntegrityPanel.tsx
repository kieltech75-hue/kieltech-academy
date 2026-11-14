import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { AlertCircle, CheckCircle2, Loader2, MessageSquareWarning, ShieldCheck } from 'lucide-react';
import {
  loadAssessmentIntegrity,
  requestAssessmentIntegrityAppeal,
  requestAssessmentIntegrityReview,
  type AssessmentIntegritySnapshot,
} from '../lib/assessments';
import { getSpokenLanguageName } from '../lib/spokenLanguage';

interface AssessmentIntegrityPanelProps {
  user: User;
  attemptId: string;
}

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}

const EVENT_LABELS: Record<string, string> = {
  attempt_started: 'Assessment attempt started',
  attempt_submitted: 'Assessment submitted',
  proctoring_requested: 'Live proctor requested',
  proctor_confirmed_looking_away: 'Proctor confirmed looking away',
  proctor_confirmed_talking: 'Proctor confirmed talking',
  proctor_confirmed_other: 'Proctor confirmed another concern',
  automated_tab_switch: 'Assessment page was left and returned to',
  automated_looking_away: 'Local camera model estimated sustained looking away',
  automated_speech_detected: 'Local microphone model detected sustained speech',
  language_detected: 'Backend model estimated spoken language',
  tab_hidden: 'Assessment tab became hidden',
  tab_visible: 'Assessment tab became visible',
  window_blur: 'Assessment window lost focus',
  window_focus: 'Assessment window regained focus',
  copy: 'Copy action detected',
  cut: 'Cut action detected',
  paste: 'Paste action detected',
  fullscreen_entered: 'Fullscreen entered',
  fullscreen_exited: 'Fullscreen exited',
  connection_lost: 'Browser reported connection loss',
  connection_restored: 'Browser reported connection restored',
  answer_changed: 'An answer selection changed',
  camera_stopped: 'Camera track stopped',
  microphone_stopped: 'Microphone track stopped',
  screen_share_stopped: 'Screen sharing stopped',
  camera_muted: 'Camera signal interrupted',
  microphone_muted: 'Microphone signal interrupted',
  screen_share_paused: 'Screen sharing paused',
  camera_signal_restored: 'Camera signal restored',
  microphone_signal_restored: 'Microphone signal restored',
  screen_share_resumed: 'Screen sharing resumed',
  face_not_detected: 'No person detected by local camera check',
  multiple_faces_detected: 'Multiple people detected by local camera check',
  face_presence_restored: 'One person detected by local camera check',
  camera_permission_denied: 'Camera permission was revoked',
  camera_permission_restored: 'Camera permission was restored',
  microphone_permission_denied: 'Microphone permission was revoked',
  microphone_permission_restored: 'Microphone permission was restored',
};

export const AssessmentIntegrityPanel: React.FC<AssessmentIntegrityPanelProps> = ({ user, attemptId }) => {
  const [snapshot, setSnapshot] = useState<AssessmentIntegritySnapshot | null>(null);
  const [reason, setReason] = useState('');
  const [appealReason, setAppealReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setSnapshot(await loadAssessmentIntegrity(user, attemptId));
    } catch (loadError) {
      console.error('Could not load assessment integrity details:', loadError);
      setError(loadError instanceof Error ? loadError.message : 'Assessment integrity details could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [attemptId, user]);

  const handleRequestReview = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 20 || trimmedReason.length > 2000) {
      setError('Explain what should be reviewed in at least 20 characters (up to 2,000).');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const review = await requestAssessmentIntegrityReview(user, attemptId, trimmedReason);
      setSnapshot((current) => current ? { ...current, review } : current);
      setReason('');
      setSuccess('Your human review request was sent. It will not automatically change your score.');
    } catch (requestError) {
      console.error('Could not request an assessment integrity review:', requestError);
      setError(requestError instanceof Error ? requestError.message : 'Your review request could not be submitted.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestAppeal = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedReason = appealReason.trim();
    if (trimmedReason.length < 20 || trimmedReason.length > 2000) {
      setError('Explain why you are appealing in at least 20 characters (up to 2,000).');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const appeal = await requestAssessmentIntegrityAppeal(user, attemptId, trimmedReason);
      setSnapshot((current) => current?.review
        ? { ...current, review: { ...current.review, appealStatus: appeal.status, appealReason: appeal.reason, appealRequestedAt: appeal.requestedAt } }
        : current);
      setAppealReason('');
      setSuccess('Your appeal was sent for a different authorized reviewer. It will not automatically change your score.');
    } catch (appealError) {
      console.error('Could not appeal the assessment integrity review:', appealError);
      setError(appealError instanceof Error ? appealError.message : 'Your appeal could not be submitted.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="space-y-4 rounded-xl border border-slate-700 bg-slate-900/60 p-4" aria-labelledby={`integrity-details-${attemptId}`}>
      <div>
        <h2 id={`integrity-details-${attemptId}`} className="flex items-center gap-2 text-sm font-semibold text-white">
          <ShieldCheck className="h-4 w-4 text-sky-300" /> Assessment activity record
        </h2>
        <p className="mt-1 text-xs leading-5 text-slate-400">
          Language estimates are saved as context only and never count as warnings. Automated speech, gaze, and tab warnings are estimates and can be inaccurate; you can request a human review of a tagged attempt.
        </p>
      </div>

      {error && <p className="flex items-start gap-2 text-xs text-rose-200" role="alert"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}
      {success && <p className="flex items-start gap-2 text-xs text-emerald-200" role="status"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />{success}</p>}

      {loading ? (
        <p className="flex items-center gap-2 text-xs text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading activity record…</p>
      ) : snapshot && (
        <>
          <ul className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/50 p-3">
            {snapshot.events.map((record) => (
              <li className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs" key={record.id}>
                <span className="text-slate-200">
                  {EVENT_LABELS[record.type] || 'Assessment event'}
                  {record.warningNumber && ` · warning ${record.warningNumber}`}
                  {record.note && ` · ${record.note}`}
                  {record.type === 'language_detected' && record.languageCode
                    && ` · ${getSpokenLanguageName(record.languageCode)}`}
                  {record.monitoringMode && (
                    <span className="text-slate-400">
                      {' '}· {record.monitoringMode === 'monitored' ? 'local checks selected' : 'standard/accommodation path'}
                    </span>
                  )}
                  {' '}<span className="text-slate-500">({record.source === 'server'
                    ? 'server record'
                    : record.source === 'proctor_confirmation'
                      ? 'confirmed by live proctor'
                      : record.source === 'backend_language_model'
                        ? 'backend language estimate'
                        : 'browser-reported'})</span>
                </span>
                <time className="text-slate-500" dateTime={new Date(record.receivedAt).toISOString()}>{formatTime(record.receivedAt)}</time>
              </li>
            ))}
            {snapshot.events.length === 0 && <li className="text-xs text-slate-400">No activity events are available for this attempt.</li>}
          </ul>

          {snapshot.review ? (
            <div className="rounded-lg border border-sky-500/20 bg-sky-950/20 p-3 text-xs text-sky-100">
              <p className="flex items-center gap-2 font-semibold"><MessageSquareWarning className="h-4 w-4" /> Human review: {snapshot.review.status === 'requested' ? 'Requested' : 'Completed'}</p>
              <p className="mt-1 text-slate-300">{snapshot.review.reason}</p>
              {snapshot.review.decision && (
                <p className="mt-2 font-medium text-sky-200">
                  Finding: {snapshot.review.decision === 'no_concern' ? 'No concern found' : 'Needs follow-up'}
                </p>
              )}
              {snapshot.review.decisionNotes && <p className="mt-2 text-slate-200">Reviewer response: {snapshot.review.decisionNotes}</p>}
              <p className="mt-2 text-slate-400">A review is a human finding only and does not automatically alter the assessment result.</p>
              {snapshot.review.status === 'requested' ? (
                <p className="mt-3 border-t border-sky-500/20 pt-3 text-slate-300">
                  Your request is awaiting a human reviewer. If you disagree with the response, you will be able to appeal within 14 days after it is provided.
                </p>
              ) : snapshot.review.appealStatus ? (
                <div className="mt-3 border-t border-sky-500/20 pt-3">
                  <p className="font-semibold">Appeal: {snapshot.review.appealStatus === 'requested' ? 'Awaiting a different reviewer' : 'Completed by a different reviewer'}</p>
                  {snapshot.review.appealReason && <p className="mt-1 whitespace-pre-wrap text-slate-300">{snapshot.review.appealReason}</p>}
                  {snapshot.review.appealDecision && (
                    <p className="mt-2 text-sky-200">Appeal finding: {snapshot.review.appealDecision === 'no_concern' ? 'No concern found' : 'Needs follow-up'}</p>
                  )}
                  {snapshot.review.appealDecisionNotes && <p className="mt-1 text-slate-200">Appeal response: {snapshot.review.appealDecisionNotes}</p>}
                </div>
              ) : snapshot.appealDeadlineAt && Date.now() <= snapshot.appealDeadlineAt ? (
                <form className="mt-3 space-y-2 border-t border-sky-500/20 pt-3" onSubmit={(event) => void handleRequestAppeal(event)}>
                  <label className="grid gap-1.5 font-medium">
                    Appeal this review (available for 14 days after the reviewer responds)
                    <textarea
                      className="min-h-20 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-normal text-white"
                      maxLength={2000}
                      minLength={20}
                      onChange={(event) => setAppealReason(event.target.value)}
                      placeholder="Explain what you believe the first reviewer should reconsider."
                      required
                      value={appealReason}
                    />
                  </label>
                  <button className="rounded-lg border border-sky-500/40 px-3 py-2 font-semibold text-sky-200 hover:bg-sky-500/10 disabled:opacity-50" disabled={submitting} type="submit">
                    {submitting ? 'Sending appeal…' : 'Request independent appeal'}
                  </button>
                </form>
              ) : (
                <p className="mt-3 text-slate-500">The 14-day period to appeal this human review has ended.</p>
              )}
            </div>
          ) : snapshot.reviewDeadlineAt && Date.now() <= snapshot.reviewDeadlineAt ? (
            <form className="space-y-2 border-t border-slate-800 pt-3" onSubmit={(event) => void handleRequestReview(event)}>
              <label className="grid gap-1.5 text-xs font-medium text-slate-300">
                Request a human review (available for 14 days after submission)
                <textarea
                  className="min-h-20 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-normal text-white"
                  maxLength={2000}
                  minLength={20}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Explain any technical issue or event in the activity record you would like a reviewer to consider."
                  required
                  value={reason}
                />
              </label>
              <button className="rounded-lg border border-sky-500/40 px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/10 disabled:opacity-50" disabled={submitting} type="submit">
                {submitting ? 'Sending…' : 'Request human review'}
              </button>
            </form>
          ) : (
            <p className="text-xs text-slate-500">The 14-day period to request a human review has ended.</p>
          )}
        </>
      )}
    </section>
  );
};
