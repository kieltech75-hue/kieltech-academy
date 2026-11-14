import type { User } from 'firebase/auth';
import type { AssessmentAttempt, AssessmentQuestion, TestResultRecord } from '../types/curriculum';
import { apiUrl } from './api';

interface ApiError {
  error?: string;
}

function getApiErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

async function readApiResponse<T>(response: Response, fallback: string): Promise<T> {
  const result = response.headers.get('content-type')?.includes('application/json')
    ? await response.json() as T & ApiError
    : null;
  if (!response.ok) {
    throw new Error(result?.error || fallback);
  }
  if (!result) {
    throw new Error(fallback);
  }
  return result;
}

export async function startAssessment(
  user: User,
  courseId: string,
  type: 'stage_test' | 'graduation_exam',
  integrityNoticeVersion: string,
  monitoringMode: 'monitored',
  stageId?: number,
): Promise<AssessmentAttempt> {
  const token = await user.getIdToken();
  const response = await fetch(apiUrl('/api/assessments/start'), {
    method: 'POST',
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      courseId,
      type,
      integrityNoticeVersion,
      monitoringMode,
      ...(stageId === undefined ? {} : { stageId }),
    }),
  });
  const attempt = await readApiResponse<AssessmentAttempt>(response, 'The assessment could not be started.');
  if (!attempt.attemptId
    || (attempt.expiresAt !== null && !Number.isFinite(attempt.expiresAt))
    || !Number.isFinite(attempt.serverTime)
    || !Array.isArray(attempt.questions)
    || attempt.questions.some((question: AssessmentQuestion) => (
      typeof question.id !== 'string'
      || typeof question.question !== 'string'
      || !Array.isArray(question.options)
      || question.options.length < 2
    ))) {
    throw new Error('The assessment service returned an invalid attempt.');
  }
  return attempt;
}

export async function submitAssessment(
  user: User,
  attemptId: string,
  answers: { questionId: string; selectedOption: number }[],
): Promise<TestResultRecord> {
  const token = await user.getIdToken();
  const response = await fetch(apiUrl(`/api/assessments/${encodeURIComponent(attemptId)}/submit`), {
    method: 'POST',
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ answers }),
  });
  const result = await readApiResponse<TestResultRecord>(response, 'The assessment could not be submitted.');
  if (result.verificationVersion !== 1
    || !Array.isArray(result.userAnswers)
    || !Number.isFinite(result.percentage)
    || !Number.isFinite(result.totalQuestions)) {
    throw new Error('The assessment service returned an invalid result.');
  }
  return result;
}

export type AssessmentIntegrityEventType =
  | 'tab_hidden'
  | 'tab_visible'
  | 'window_blur'
  | 'window_focus'
  | 'copy'
  | 'cut'
  | 'paste'
  | 'fullscreen_entered'
  | 'fullscreen_exited'
  | 'connection_lost'
  | 'connection_restored'
  | 'answer_changed'
  | 'camera_stopped'
  | 'microphone_stopped'
  | 'screen_share_stopped'
  | 'camera_muted'
  | 'microphone_muted'
  | 'screen_share_paused'
  | 'camera_signal_restored'
  | 'microphone_signal_restored'
  | 'screen_share_resumed'
  | 'face_not_detected'
  | 'multiple_faces_detected'
  | 'face_presence_restored'
  | 'camera_permission_denied'
  | 'camera_permission_restored'
  | 'microphone_permission_denied'
  | 'microphone_permission_restored';

export interface AssessmentIntegrityEvent {
  id: string;
  type: AssessmentIntegrityEventType
    | 'attempt_started'
    | 'attempt_submitted'
    | 'proctoring_requested'
    | 'automated_tab_switch'
    | 'automated_looking_away'
    | 'automated_speech_detected'
    | 'language_detected'
    | 'proctor_confirmed_looking_away'
    | 'proctor_confirmed_talking'
    | 'proctor_confirmed_other';
  source: 'browser_signal' | 'server' | 'proctor_confirmation' | 'automated_assessment_signal' | 'backend_language_model';
  receivedAt: number;
  monitoringMode?: 'monitored' | 'standard';
  warningNumber?: number;
  note?: string;
  languageCode?: string;
}

export interface AssessmentIntegrityReview {
  status: 'requested' | 'reviewed';
  reason: string;
  requestedAt: number;
  studentName: string;
  studentEmail: string;
  decision?: 'no_concern' | 'follow_up';
  decisionNotes?: string;
  reviewedAt?: number;
  reviewedBy?: string;
  appealStatus?: 'requested' | 'reviewed';
  appealReason?: string;
  appealRequestedAt?: number;
  appealDecision?: 'no_concern' | 'follow_up';
  appealDecisionNotes?: string;
  appealReviewedAt?: number;
}

export interface AssessmentIntegritySnapshot {
  events: AssessmentIntegrityEvent[];
  review: AssessmentIntegrityReview | null;
  reviewDeadlineAt: number | null;
  appealDeadlineAt?: number | null;
  confirmedIncidentCount: number;
  malpracticeTagged: boolean;
}

export interface AssessmentIntegrityReviewQueueItem extends AssessmentIntegrityReview {
  attemptId: string;
  uid: string;
  courseName: string;
  type: 'stage_test' | 'graduation_exam';
  stageTitle: string;
  queuePhase: 'review' | 'appeal';
}

async function getAssessmentAuthHeaders(user: User, json = false): Promise<HeadersInit> {
  return {
    Authorization: `Bearer ${await user.getIdToken()}`,
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  };
}

export async function recordAssessmentIntegrityEvents(
  user: User,
  attemptId: string,
  events: Array<{ id: string; type: AssessmentIntegrityEventType }>,
): Promise<void> {
  const response = await fetch(apiUrl(`/api/assessments/${encodeURIComponent(attemptId)}/integrity-events`), {
    method: 'POST',
    cache: 'no-store',
    headers: await getAssessmentAuthHeaders(user, true),
    body: JSON.stringify({ events }),
  });
  await readApiResponse<{ saved: number }>(response, 'Assessment activity could not be recorded.');
}

export async function loadAssessmentIntegrity(
  user: User,
  attemptId: string,
): Promise<AssessmentIntegritySnapshot> {
  const response = await fetch(apiUrl(`/api/assessments/${encodeURIComponent(attemptId)}/integrity`), {
    cache: 'no-store',
    headers: await getAssessmentAuthHeaders(user),
  });
  return readApiResponse<AssessmentIntegritySnapshot>(response, 'Assessment integrity details could not be loaded.');
}

export async function requestAssessmentIntegrityReview(
  user: User,
  attemptId: string,
  reason: string,
): Promise<AssessmentIntegrityReview> {
  const response = await fetch(
    apiUrl(`/api/assessments/${encodeURIComponent(attemptId)}/integrity-review-requests`),
    {
      method: 'POST',
      cache: 'no-store',
      headers: await getAssessmentAuthHeaders(user, true),
      body: JSON.stringify({ reason }),
    },
  );
  const result = await readApiResponse<{ review: AssessmentIntegrityReview }>(
    response,
    'Your review request could not be submitted.',
  );
  return result.review;
}

export async function requestAssessmentIntegrityAppeal(
  user: User,
  attemptId: string,
  reason: string,
): Promise<AssessmentIntegrityReview> {
  const response = await fetch(
    apiUrl(`/api/assessments/${encodeURIComponent(attemptId)}/integrity-review-appeals`),
    {
      method: 'POST',
      cache: 'no-store',
      headers: await getAssessmentAuthHeaders(user, true),
      body: JSON.stringify({ reason }),
    },
  );
  const result = await readApiResponse<{ appeal: AssessmentIntegrityReview }>(
    response,
    'Your appeal could not be submitted.',
  );
  return result.appeal;
}

export async function loadAssessmentIntegrityReviewQueue(user: User): Promise<AssessmentIntegrityReviewQueueItem[]> {
  const response = await fetch(apiUrl('/api/assessment-integrity/reviews'), {
    cache: 'no-store',
    headers: await getAssessmentAuthHeaders(user),
  });
  const result = await readApiResponse<{ reviews: AssessmentIntegrityReviewQueueItem[] }>(
    response,
    'Assessment integrity review requests could not be loaded.',
  );
  if (!Array.isArray(result.reviews)) {
    throw new Error('The assessment integrity service returned an invalid review queue.');
  }
  return result.reviews;
}

export async function loadAssessmentIntegrityReviewDetails(
  user: User,
  attemptId: string,
): Promise<AssessmentIntegritySnapshot> {
  const response = await fetch(
    apiUrl(`/api/assessment-integrity/reviews/${encodeURIComponent(attemptId)}`),
    {
      cache: 'no-store',
      headers: await getAssessmentAuthHeaders(user),
    },
  );
  return readApiResponse<AssessmentIntegritySnapshot>(
    response,
    'Assessment integrity review details could not be loaded.',
  );
}

export async function saveAssessmentIntegrityReview(
  user: User,
  attemptId: string,
  review: { phase: 'review' | 'appeal'; decision: 'no_concern' | 'follow_up'; decisionNotes: string },
): Promise<void> {
  const response = await fetch(
    apiUrl(`/api/assessment-integrity/reviews/${encodeURIComponent(attemptId)}`),
    {
      method: 'PUT',
      cache: 'no-store',
      headers: await getAssessmentAuthHeaders(user, true),
      body: JSON.stringify(review),
    },
  );
  await readApiResponse<{ saved: boolean }>(response, 'The human review could not be saved.');
}

export function assessmentErrorMessage(error: unknown, fallback: string): string {
  return getApiErrorMessage(error, fallback);
}
