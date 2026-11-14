export type ProjectSubmissionStatus = 'submitted' | 'reviewed' | 'revision_requested';

export interface ProjectSubmission {
  id: string;
  uid: string;
  studentName: string;
  studentEmail: string;
  courseId: string;
  courseName: string;
  stageId: number;
  projectTitle: string;
  projectUrl: string;
  notes: string;
  status: ProjectSubmissionStatus;
  createdAt: number;
  scores?: Record<string, number>;
  weightedScore?: number;
  feedback?: string;
  reviewedAt?: number;
}

export type ProjectRubricScores = Record<string, number>;
