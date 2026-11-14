import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { AlertCircle, CheckCircle2, ChevronDown, Loader2, ShieldCheck } from 'lucide-react';
import {
  loadAssessmentIntegrityReviewDetails,
  loadAssessmentIntegrityReviewQueue,
  saveAssessmentIntegrityReview,
  type AssessmentIntegrityReviewQueueItem,
  type AssessmentIntegritySnapshot,
} from '../lib/assessments';
import { getSpokenLanguageName } from '../lib/spokenLanguage';

const EVENT_LABELS: Record<string, string> = {
  attempt_started: 'Assessment attempt started',
  attempt_submitted: 'Assessment submitted',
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

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}

export const AssessmentIntegrityReviewsPanel: React.FC = () => {
  const { user } = useAuth();
  const [reviews, setReviews] = useState<AssessmentIntegrityReviewQueueItem[]>([]);
  const [detailsById, setDetailsById] = useState<Record<string, AssessmentIntegritySnapshot>>({});
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadQueue = async () => {
    if (!user) {
      setLoading(false);
      setError('Sign in with an authorized reviewer account.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setReviews(await loadAssessmentIntegrityReviewQueue(user));
    } catch (loadError) {
      console.error('Could not load human assessment review requests:', loadError);
      setError(loadError instanceof Error ? loadError.message : 'The human review queue could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadQueue();
  }, [user]);

  const openReview = async (review: AssessmentIntegrityReviewQueueItem) => {
    if (openId === review.attemptId) {
      setOpenId(null);
      return;
    }
    setOpenId(review.attemptId);
    if (!user) return;
    setError(null);
    try {
      const snapshot = await loadAssessmentIntegrityReviewDetails(user, review.attemptId);
      setDetailsById((current) => ({ ...current, [review.attemptId]: snapshot }));
      setNotesById((current) => ({ ...current, [review.attemptId]: '' }));
    } catch (loadError) {
      console.error('Could not load assessment review details:', loadError);
      setError(loadError instanceof Error ? loadError.message : 'Review details could not be loaded.');
    }
  };

  const saveReview = async (
    review: AssessmentIntegrityReviewQueueItem,
    decision: 'no_concern' | 'follow_up',
  ) => {
    if (!user) return;
    const details = detailsById[review.attemptId];
    if (review.queuePhase === 'appeal' && details?.review?.reviewedBy === user.uid) {
      setError('A different authorized reviewer must handle this appeal.');
      return;
    }
    const decisionNotes = notesById[review.attemptId]?.trim() || '';
    if (decisionNotes.length < 10 || decisionNotes.length > 2000) {
      setError('Write a reasoned reviewer note of 10–2,000 characters before completing the review.');
      return;
    }
    setSavingId(review.attemptId);
    setError(null);
    setSuccess(null);
    try {
      await saveAssessmentIntegrityReview(user, review.attemptId, {
        phase: review.queuePhase,
        decision,
        decisionNotes,
      });
      setReviews((current) => current.filter((item) => item.attemptId !== review.attemptId));
      setSuccess(`${review.queuePhase === 'appeal' ? 'Independent appeal' : 'Human review'} recorded for ${review.studentName || 'the learner'}. No assessment score was changed.`);
      setOpenId(null);
    } catch (saveError) {
      console.error('Could not save human assessment review:', saveError);
      setError(saveError instanceof Error ? saveError.message : 'The human review could not be saved.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-white">Assessment integrity reviews and appeals</h2>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-400">
            Review learner-reported context, browser signals, and incidents confirmed by the live proctor. Browser signals alone are not proof of misconduct. Appeals must be handled by a different authorized reviewer. Record a human finding only; this workflow does not change scores or progression.
          </p>
        </div>
        <button className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50" disabled={loading} onClick={() => void loadQueue()} type="button">Refresh</button>
      </header>

      {error && <p className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-950/20 p-3 text-xs text-rose-200" role="alert"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}
      {success && <p className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3 text-xs text-emerald-200" role="status"><CheckCircle2 className="h-4 w-4 shrink-0" />{success}</p>}

      {loading ? (
        <p className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Loading review requests…</p>
      ) : reviews.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">There are no pending learner review requests.</p>
      ) : (
        <div className="space-y-3">
          {reviews.map((review) => {
            const details = detailsById[review.attemptId];
            return (
              <article className="rounded-xl border border-slate-800 bg-slate-900/50 p-4" key={review.attemptId}>
                <button className="flex w-full items-start justify-between gap-4 text-left" onClick={() => void openReview(review)} type="button">
                  <span>
                    <span className="block text-xs font-semibold uppercase tracking-wider text-sky-300">
                      {review.queuePhase === 'appeal' ? 'Appeal · ' : 'Human review · '}{review.courseName} · {review.stageTitle}
                    </span>
                    <span className="mt-1 block text-sm font-semibold text-white">{review.studentName || 'Student'} {review.studentEmail ? `· ${review.studentEmail}` : ''}</span>
                    <span className="mt-1 block text-xs text-slate-400">{review.type === 'stage_test' ? 'Stage assessment' : 'Course final assessment'} · requested {formatTime(review.requestedAt)}</span>
                  </span>
                  <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${openId === review.attemptId ? 'rotate-180' : ''}`} />
                </button>
                {openId === review.attemptId && (
                  <div className="mt-4 space-y-4 border-t border-slate-800 pt-4">
                    {review.queuePhase === 'appeal' && details?.review && (
                      <div className="rounded-lg border border-sky-500/20 bg-sky-950/10 p-3 text-xs">
                        <p className="font-semibold text-sky-200">Original review</p>
                        <p className="mt-1 whitespace-pre-wrap text-slate-300">{details.review.reason}</p>
                        {details.review.decision && (
                          <p className="mt-2 text-slate-200">
                            Finding: {details.review.decision === 'no_concern' ? 'No concern found' : 'Needs follow-up'}
                            {details.review.decisionNotes ? ` — ${details.review.decisionNotes}` : ''}
                          </p>
                        )}
                        {details.review.reviewedBy === user?.uid && (
                          <p className="mt-2 text-amber-200">You completed the original review and cannot decide this appeal.</p>
                        )}
                      </div>
                    )}
                    <p className="whitespace-pre-wrap rounded-lg bg-slate-950/70 p-3 text-sm leading-6 text-slate-200">{review.reason}</p>
                    <div className="rounded-lg border border-amber-500/20 bg-amber-950/10 p-3">
                      <p className="flex items-center gap-2 text-xs font-semibold text-amber-200"><ShieldCheck className="h-4 w-4" />Automated tab, gaze, speech, and language estimates can be inaccurate. Language labels are context only and never count as warnings; review event times and the learner's explanation alongside any proctor-confirmed incidents.</p>
                      {details ? (
                        <ul className="mt-3 max-h-56 space-y-2 overflow-y-auto">
                          {details.events.map((event) => (
                            <li className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs" key={event.id}>
                              <span className="text-slate-200">
                                {EVENT_LABELS[event.type] || 'Assessment event'}
                                {event.warningNumber && ` · warning ${event.warningNumber}`}
                                {event.note && ` · ${event.note}`}
                                {event.type === 'language_detected' && event.languageCode
                                  && ` · ${getSpokenLanguageName(event.languageCode)}`}
                                {event.monitoringMode && (
                                  <span className="text-slate-400">
                                    {' '}· {event.monitoringMode === 'monitored' ? 'local checks selected' : 'standard/accommodation path'}
                                  </span>
                                )}
                                {' '}<span className="text-slate-500">({event.source === 'server'
                                  ? 'server record'
                                  : event.source === 'proctor_confirmation'
                                    ? 'confirmed by live proctor'
                                    : event.source === 'backend_language_model'
                                      ? 'backend language estimate'
                                    : 'browser-reported'})</span>
                              </span>
                              <time className="text-slate-500">{formatTime(event.receivedAt)}</time>
                            </li>
                          ))}
                          {details.events.length === 0 && <li className="text-xs text-slate-400">No activity events are available.</li>}
                        </ul>
                      ) : <p className="mt-2 text-xs text-slate-400">Loading event context…</p>}
                    </div>
                    <label className="grid gap-1.5 text-xs font-semibold text-slate-300">
                      {review.queuePhase === 'appeal' ? 'Appeal reviewer notes (required)' : 'Reviewer notes (required)'}
                      <textarea className="min-h-20 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-normal text-white" maxLength={2000} minLength={10} onChange={(event) => setNotesById((current) => ({ ...current, [review.attemptId]: event.target.value }))} value={notesById[review.attemptId] || ''} />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button className="rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/10 disabled:opacity-50" disabled={savingId === review.attemptId || !details || (review.queuePhase === 'appeal' && details.review?.reviewedBy === user?.uid)} onClick={() => void saveReview(review, 'no_concern')} type="button">No concern found</button>
                      <button className="rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/10 disabled:opacity-50" disabled={savingId === review.attemptId || !details || (review.queuePhase === 'appeal' && details.review?.reviewedBy === user?.uid)} onClick={() => void saveReview(review, 'follow_up')} type="button">Needs follow-up</button>
                      {savingId === review.attemptId && <span className="flex items-center gap-2 text-xs text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Saving review…</span>}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
