import type { User } from 'firebase/auth';
import type {
  ProjectRubricScores,
  ProjectSubmission,
  ProjectSubmissionStatus,
} from '../types/projectSubmissions';
import { apiUrl } from './api';

interface ApiError {
  error?: string;
}

async function requestJson<T>(response: Response, fallback: string): Promise<T> {
  const result = response.headers.get('content-type')?.includes('application/json')
    ? await response.json() as T & ApiError
    : null;
  if (!response.ok) throw new Error(result?.error || fallback);
  if (!result) throw new Error(fallback);
  return result;
}

async function getAuthHeaders(user: User, json = false): Promise<HeadersInit> {
  return {
    Authorization: `Bearer ${await user.getIdToken()}`,
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  };
}

export async function loadProjectSubmissions(user: User): Promise<ProjectSubmission[]> {
  const response = await fetch(apiUrl('/api/projects/submissions'), {
    cache: 'no-store',
    headers: await getAuthHeaders(user),
  });
  const result = await requestJson<{ submissions: ProjectSubmission[] }>(
    response,
    'Project submissions could not be loaded.',
  );
  if (!Array.isArray(result.submissions)) {
    throw new Error('The project submission service returned an invalid response.');
  }
  return result.submissions;
}

export async function loadProjectReviews(user: User): Promise<ProjectSubmission[]> {
  const response = await fetch(apiUrl('/api/projects/reviews'), {
    cache: 'no-store',
    headers: await getAuthHeaders(user),
  });
  const result = await requestJson<{ submissions: ProjectSubmission[] }>(
    response,
    'Project submissions could not be loaded for review.',
  );
  if (!Array.isArray(result.submissions)) {
    throw new Error('The project review service returned an invalid response.');
  }
  return result.submissions;
}

export async function createProjectSubmission(
  user: User,
  submission: {
    id: string;
    courseId: string;
    stageId: number;
    projectUrl: string;
    notes: string;
  },
): Promise<ProjectSubmission> {
  const response = await fetch(apiUrl('/api/projects/submissions'), {
    method: 'POST',
    cache: 'no-store',
    headers: await getAuthHeaders(user, true),
    body: JSON.stringify(submission),
  });
  const result = await requestJson<{ submission: ProjectSubmission }>(
    response,
    'The project submission could not be saved.',
  );
  if (!result.submission?.id) {
    throw new Error('The project submission service returned an invalid response.');
  }
  return result.submission;
}

export async function reviewProjectSubmission(
  user: User,
  submissionId: string,
  review: {
    scores: ProjectRubricScores;
    feedback: string;
    status: Exclude<ProjectSubmissionStatus, 'submitted'>;
  },
): Promise<ProjectSubmission> {
  const response = await fetch(
    apiUrl(`/api/projects/submissions/${encodeURIComponent(submissionId)}/review`),
    {
      method: 'PUT',
      cache: 'no-store',
      headers: await getAuthHeaders(user, true),
      body: JSON.stringify(review),
    },
  );
  const result = await requestJson<{ submission: ProjectSubmission }>(
    response,
    'The project review could not be saved.',
  );
  if (!result.submission?.id) {
    throw new Error('The project review service returned an invalid response.');
  }
  return result.submission;
}
