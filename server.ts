import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import nodemailer from 'nodemailer';
import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COURSES, getStagesForCourse } from './src/data/coursesCurriculum';
import { COURSE_PROJECT_RUBRIC, getCourseProject } from './src/data/courseProjects';
import { generateGraduationAssessment, generateStageAssessment } from './src/data/curriculumAssessment';
import { identifySpokenLanguage } from './src/server/spokenLanguageIdentifier';
import type { ExamQuestion } from './src/types/curriculum';

dotenv.config();

const app = express();
const port = Number(process.env.PORT) || 3000;

const allowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
);

app.use((req, res, next) => {
  const origin = req.get('origin');
  if (!origin) {
    next();
    return;
  }
  if (!allowedOrigins.has(origin)) {
    res.status(403).json({ error: 'This website origin is not allowed.' });
    return;
  }

  res.set('Access-Control-Allow-Origin', origin);
  res.set('Access-Control-Allow-Methods', 'DELETE, GET, POST, PUT, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Assessment-Event-ID');
  res.set('Vary', 'Origin');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json({ limit: '160kb' }));

const emailActionRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many email requests. Please try again later.' },
});

const emailActionResponse = 'If the account is eligible, an email with the requested link will be sent.';
const ownerActionRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many owner-management requests. Please try again later.' },
});
const certificateIssueRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many certificate requests. Please try again later.' },
});
const assessmentStartRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many assessment attempts. Please try again later.' },
});
const assessmentSubmitRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many assessment submissions. Please try again later.' },
});
const assessmentIntegrityEventRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many activity updates. Please continue your assessment; this will not affect your score.' },
});
const assessmentIntegrityReviewRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many human review requests. Please try again later.' },
});
const liveProctoringActionRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many live-proctoring requests. Please try again later.' },
});
const liveProctoringPollRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20000,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many live-proctoring updates. Please reconnect later.' },
});
const PROCTOR_AVAILABILITY_LEASE_MS = 45 * 1000;
const PROCTOR_HEARTBEAT_WRITE_INTERVAL_MS = 15 * 1000;
const projectSubmissionRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many project submissions. Please try again later.' },
});
const projectReviewRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many project reviews. Please try again later.' },
});
const certificateVerifyRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many certificate verification requests. Please try again later.' },
});
const INTEGRITY_EVENT_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const INTEGRITY_REVIEW_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_INTEGRITY_EVENTS_PER_ATTEMPT = 500;
const MAX_SIGNAL_PAYLOAD_BYTES = 64 * 1024;
const PROCTOR_REQUEST_TIMEOUT_MS = 15 * 60 * 1000;
const ACCOUNT_SUSPENSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
const ASSESSMENT_NOTICE_VERSION = 'privacy-integrity-v12';

function getFirebaseAdminAuth() {
  if (getApps().length === 0) {
    const projectId = process.env.FIREBASE_PROJECT_ID || 'kieltech';
    initializeApp({
      credential: applicationDefault(),
      projectId,
    });
  }
  return getAuth();
}

function getFirebaseAdminFirestore() {
  getFirebaseAdminAuth();
  return getFirestore();
}

function isProjectReviewer(role: AccountRole): boolean {
  return role === 'admin' || role === 'owner';
}

function canManageLiveProctoring(role: AccountRole): boolean {
  return role === 'proctor' || role === 'owner';
}

function isProctorAvailable(
  availability: FirebaseFirestore.DocumentData | undefined,
  now = Date.now(),
): boolean {
  return availability?.available === true
    && typeof availability.lastSeenAt === 'number'
    && now - availability.lastSeenAt <= PROCTOR_AVAILABILITY_LEASE_MS;
}

function serializeProjectSubmission(
  id: string,
  data: FirebaseFirestore.DocumentData,
): Record<string, unknown> {
  return {
    id,
    uid: data.uid,
    studentName: data.studentName,
    studentEmail: data.studentEmail,
    courseId: data.courseId,
    courseName: data.courseName,
    stageId: data.stageId,
    projectTitle: data.projectTitle,
    projectUrl: data.projectUrl,
    notes: data.notes,
    status: data.status,
    createdAt: data.createdAt,
    ...(data.scores ? { scores: data.scores } : {}),
    ...(typeof data.weightedScore === 'number' ? { weightedScore: data.weightedScore } : {}),
    ...(typeof data.feedback === 'string' ? { feedback: data.feedback } : {}),
    ...(typeof data.reviewedAt === 'number' ? { reviewedAt: data.reviewedAt } : {}),
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

type AccountRole = 'student' | 'faculty' | 'admin' | 'owner' | 'proctor';

function normalizeRole(role: unknown): AccountRole {
  if (role === 'CEO & Founder') return 'owner';
  return role === 'admin' || role === 'faculty' || role === 'proctor' ? role : 'student';
}

function normalizeLegacyRole(role: unknown): AccountRole {
  return role === 'admin' || role === 'faculty' || role === 'proctor' ? role : 'student';
}

async function getAccountRole(uid: string): Promise<AccountRole> {
  const db = getFirebaseAdminFirestore();
  const roleSnapshot = await db.collection('user_roles').doc(uid).get();
  if (roleSnapshot.exists) return normalizeRole(roleSnapshot.data()?.role);

  const legacyProfile = await db.collection('users').doc(uid).get();
  return normalizeLegacyRole(legacyProfile.data()?.role);
}

async function getAccountSuspension(uid: string): Promise<number | null> {
  const profile = await getFirebaseAdminFirestore().collection('users').doc(uid).get();
  const suspendedUntil = profile.data()?.suspendedUntil;
  return typeof suspendedUntil === 'number' && suspendedUntil > Date.now()
    ? suspendedUntil
    : null;
}

app.use('/api', async (req, res, next) => {
  if (req.path === '/health' || req.path === '/account/role' || req.path === '/auth/email-action') {
    next();
    return;
  }
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      next();
      return;
    }
    const suspendedUntil = await getAccountSuspension(decoded.uid);
    if (suspendedUntil !== null) {
      res.status(423).json({
        error: `This account is suspended until ${new Date(suspendedUntil).toLocaleString()}.`,
        suspendedUntil,
      });
      return;
    }
    next();
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      next();
      return;
    }
    console.error('Could not verify account access:', error);
    res.status(500).json({ error: 'Account access could not be verified.' });
  }
});

async function verifyBearerToken(authorization: string | undefined) {
  if (!authorization?.startsWith('Bearer ')) return null;
  return getFirebaseAdminAuth().verifyIdToken(authorization.slice(7), true);
}

function isInvalidAuthToken(error: unknown): boolean {
  const code = (error as { code?: unknown })?.code;
  return typeof code === 'string' && [
    'auth/argument-error',
    'auth/id-token-expired',
    'auth/id-token-revoked',
    'auth/invalid-id-token',
    'auth/user-disabled',
    'auth/user-not-found',
  ].includes(code);
}

async function getOwnerRequest(req: express.Request) {
  const decoded = await verifyBearerToken(req.get('authorization'));
  if (!decoded) return null;

  const authAdmin = getFirebaseAdminAuth();
  const account = await authAdmin.getUser(decoded.uid);
  if (!account.providerData.some((provider) => provider.providerId === 'google.com')) return null;
  if (await getAccountRole(decoded.uid) !== 'owner') return null;
  return { uid: decoded.uid, authAdmin, db: getFirebaseAdminFirestore() };
}

async function getDocumentsInBatches(
  db: FirebaseFirestore.Firestore,
  references: FirebaseFirestore.DocumentReference[],
): Promise<FirebaseFirestore.DocumentSnapshot[]> {
  const snapshots: FirebaseFirestore.DocumentSnapshot[] = [];
  for (let start = 0; start < references.length; start += 500) {
    snapshots.push(...await db.getAll(...references.slice(start, start + 500)));
  }
  return snapshots;
}

app.get('/api/account/role', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in to load your account role.' });
      return;
    }
    const db = getFirebaseAdminFirestore();
    const [role, assignmentSnapshot, profileSnapshot] = await Promise.all([
      getAccountRole(decoded.uid),
      db.collection('worker_assignments').doc(decoded.uid).get(),
      db.collection('users').doc(decoded.uid).get(),
    ]);
    const accountProfile = profileSnapshot.data() || {};
    const suspendedUntil = typeof accountProfile.suspendedUntil === 'number'
      && accountProfile.suspendedUntil > Date.now()
      ? accountProfile.suspendedUntil
      : null;
    const pendingRewrite = accountProfile.pendingMalpracticeRewrite;
    const vacancyId = assignmentSnapshot.data()?.vacancyId;
    let assignedVacancy: { id: string; title: string } | null = null;
    if (typeof vacancyId === 'string') {
      const vacancySnapshot = await db.collection('vacancies').doc(vacancyId).get();
      if (vacancySnapshot.exists && vacancySnapshot.data()?.deleting !== true) {
        assignedVacancy = {
          id: vacancySnapshot.id,
          title: String(vacancySnapshot.data()?.title || ''),
        };
      }
    }
    res.json({
      role,
      assignedVacancy,
      suspendedUntil,
      ...(pendingRewrite
        && typeof pendingRewrite.courseId === 'string'
        && (pendingRewrite.type === 'stage_test' || pendingRewrite.type === 'graduation_exam')
        ? {
          pendingMalpracticeRewrite: {
            courseId: pendingRewrite.courseId,
            type: pendingRewrite.type,
            ...(typeof pendingRewrite.stageId === 'number' ? { stageId: pendingRewrite.stageId } : {}),
          },
        }
        : {}),
    });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to load your account role.' });
      return;
    }
    console.error('Could not load the signed-in account role:', error);
    res.status(500).json({ error: 'The account role could not be loaded.' });
  }
});

app.get('/api/work/dashboard', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in to open your work dashboard.' });
      return;
    }

    const db = getFirebaseAdminFirestore();
    const role = await getAccountRole(decoded.uid);
    if (role === 'owner') {
      const snapshots = await db.collection('vacancies').get();
      const vacancies = snapshots.docs
        .filter((snapshot) => snapshot.data().deleting !== true)
        .map((snapshot) => ({
          id: snapshot.id,
          title: String(snapshot.data().title || ''),
          description: String(snapshot.data().description || ''),
        }))
        .sort((first, second) => first.title.localeCompare(second.title));
      res.json({ role, vacancies });
      return;
    }

    const assignmentSnapshot = await db.collection('worker_assignments').doc(decoded.uid).get();
    const vacancyId = assignmentSnapshot.data()?.vacancyId;
    if (typeof vacancyId !== 'string') {
      res.status(403).json({ error: 'No active job is assigned to this account.' });
      return;
    }
    const vacancySnapshot = await db.collection('vacancies').doc(vacancyId).get();
    if (!vacancySnapshot.exists || vacancySnapshot.data()?.deleting === true) {
      res.status(403).json({ error: 'No active job is assigned to this account.' });
      return;
    }

    res.json({
      role,
      vacancy: {
        id: vacancySnapshot.id,
        title: String(vacancySnapshot.data()?.title || ''),
        description: String(vacancySnapshot.data()?.description || ''),
      },
    });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to open your work dashboard.' });
      return;
    }
    console.error('Could not load the signed-in worker dashboard:', error);
    res.status(500).json({ error: 'The work dashboard could not be loaded.' });
  }
});

function isVerifiedPassingAssessment(
  record: FirebaseFirestore.DocumentData,
  courseId: string,
  expectedType: 'stage_test' | 'graduation_exam',
  questions: ExamQuestion[],
): boolean {
  if (record.verificationVersion !== 1
    || record.courseId !== courseId
    || record.type !== expectedType
    || !Array.isArray(record.userAnswers)
    || record.userAnswers.length !== questions.length || questions.length === 0) {
    return false;
  }

  const answers = new Map<string, number>();
  for (const answer of record.userAnswers) {
    if (!answer || typeof answer.questionId !== 'string' || !Number.isInteger(answer.selectedOption)
      || answers.has(answer.questionId)) {
      return false;
    }
    answers.set(answer.questionId, answer.selectedOption);
  }

  let correctCount = 0;
  for (const question of questions) {
    if (question.type !== 'multiple_choice' || !Number.isInteger(question.correctIndex)) return false;
    const selectedOption = answers.get(question.id);
    if (typeof selectedOption !== 'number'
      || selectedOption < 0
      || selectedOption >= (question.options?.length || 0)) {
      return false;
    }
    if (selectedOption === question.correctIndex) correctCount++;
  }

  return (correctCount / questions.length) * 100 >= 70;
}

function matchesServerOwnedResult(
  result: FirebaseFirestore.DocumentData,
  documentId: string,
  attempt: FirebaseFirestore.DocumentData | undefined,
  uid: string,
): boolean {
  const savedResult = attempt?.verifiedResult as FirebaseFirestore.DocumentData | undefined;
  if (!savedResult
    || result.id !== documentId
    || attempt?.attemptId !== documentId
    || attempt?.uid !== uid
    || attempt?.courseId !== result.courseId
    || attempt?.type !== result.type
    || attempt?.stageId !== result.stageId
    || attempt?.status !== 'submitted'
    || result.verificationVersion !== 1
    || savedResult.id !== result.id
    || savedResult.courseId !== result.courseId
    || savedResult.type !== result.type
    || savedResult.stageId !== result.stageId
    || savedResult.score !== result.score
    || savedResult.totalQuestions !== result.totalQuestions
    || savedResult.percentage !== result.percentage
    || savedResult.passed !== result.passed
    || savedResult.timestamp !== result.timestamp
    || savedResult.verificationVersion !== result.verificationVersion
    || !Array.isArray(savedResult.userAnswers)
    || !Array.isArray(result.userAnswers)
    || savedResult.userAnswers.length !== result.userAnswers.length) {
    return false;
  }

  return savedResult.userAnswers.every((savedAnswer: FirebaseFirestore.DocumentData, index: number) => {
    const resultAnswer = result.userAnswers[index];
    return savedAnswer.questionId === resultAnswer?.questionId
      && savedAnswer.selectedOption === resultAnswer?.selectedOption
      && savedAnswer.isCorrect === resultAnswer?.isCorrect;
  });
}

async function loadServerVerifiedAssessmentResults(
  db: FirebaseFirestore.Firestore,
  uid: string,
  courseId: string,
): Promise<FirebaseFirestore.DocumentData[]> {
  const resultSnapshots = await db.collection('users').doc(uid).collection('results')
    .where('courseId', '==', courseId)
    .get();
  const candidates = resultSnapshots.docs.filter((snapshot) => {
    const result = snapshot.data();
    return result.verificationVersion === 1 && result.id === snapshot.id;
  });

  const verifiedResults = await Promise.all(candidates.map(async (snapshot) => {
    const attemptSnapshot = await db.collection('users').doc(uid)
      .collection('assessmentAttempts').doc(snapshot.id).get();
    const result = snapshot.data();
    return attemptSnapshot.exists
      && matchesServerOwnedResult(result, snapshot.id, attemptSnapshot.data(), uid)
      ? result
      : null;
  }));

  return verifiedResults.filter((result): result is FirebaseFirestore.DocumentData => result !== null);
}

function shuffleQuestions(questions: ExamQuestion[]): ExamQuestion[] {
  const shuffled = [...questions];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const swapIndex = randomInt(index + 1);
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

function getTurnUrls(): string[] {
  return (process.env.TURN_URLS || '')
    .split(',')
    .map((url) => url.trim())
    .filter((url) => /^turns?:/i.test(url) && !/^turns?:[^/?#]*@/i.test(url));
}

function isAssessmentAttemptId(value: unknown): value is string {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function getTurnConfiguration(uid: string): {
  iceServers: Array<{ urls: string[]; username: string; credential: string }>;
  iceTransportPolicy: 'relay';
} | null {
  const urls = getTurnUrls();
  const sharedSecret = process.env.TURN_SHARED_SECRET;
  if (urls.length === 0 || !sharedSecret) return null;

  const username = `${Math.floor(Date.now() / 1000) + 90 * 60}:${uid}`;
  const credential = createHmac('sha1', sharedSecret).update(username).digest('base64');
  return {
    iceServers: [{ urls, username, credential }],
    iceTransportPolicy: 'relay',
  };
}

async function getLiveSessionForParticipant(
  uid: string,
  sessionId: string,
): Promise<FirebaseFirestore.DocumentSnapshot | null> {
  const db = getFirebaseAdminFirestore();
  const session = await db.collection('live_proctor_sessions').doc(sessionId).get();
  if (!session.exists) return null;

  const data = session.data()!;
  const role = await getAccountRole(uid);
  const isStudent = data.studentUid === uid;
  const isAssignedProctor = data.proctorUid === uid && canManageLiveProctoring(role);
  return isStudent || isAssignedProctor ? session : null;
}

async function deleteLiveSessionSignals(
  db: FirebaseFirestore.Firestore,
  sessionRef: FirebaseFirestore.DocumentReference,
): Promise<void> {
  while (true) {
    const snapshot = await sessionRef.collection('signals').limit(400).get();
    if (snapshot.empty) return;
    const batch = db.batch();
    snapshot.docs.forEach((document) => batch.delete(document.ref));
    await batch.commit();
  }
}

async function endLiveProctorSessionForAttempt(
  db: FirebaseFirestore.Firestore,
  attemptId: string,
): Promise<void> {
  const sessionRef = db.collection('live_proctor_sessions').doc(attemptId);
  const session = await sessionRef.get();
  if (!session.exists || session.data()?.status === 'ended') return;
  await sessionRef.update({
    status: 'ended',
    endedAt: Date.now(),
    deleteAfter: Date.now() + 24 * 60 * 60 * 1000,
  });
  await deleteLiveSessionSignals(db, sessionRef);
}

app.get('/api/proctoring/sessions', liveProctoringPollRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in with an assigned proctor account.' });
      return;
    }
    if (!canManageLiveProctoring(await getAccountRole(decoded.uid))) {
      res.status(403).json({ error: 'An assigned proctor account is required.' });
      return;
    }

    const db = getFirebaseAdminFirestore();
    const [snapshot, availabilitySnapshot] = await Promise.all([
      db.collection('live_proctor_sessions')
      .where('status', 'in', ['waiting', 'active'])
        .limit(50)
        .get(),
      db.collection('proctor_availability').doc(decoded.uid).get(),
    ]);
    const now = Date.now();
    const available = isProctorAvailable(
      availabilitySnapshot.exists ? availabilitySnapshot.data() : undefined,
      now,
    );
    const sessions = snapshot.docs
      .filter((document) => Number(document.data().expiresAt) > now)
      .filter((document) => {
        const session = document.data();
        if (session.status === 'active') return session.proctorUid === decoded.uid;
        const declinedBy = Array.isArray(session.declinedBy) ? session.declinedBy : [];
        return available && !declinedBy.includes(decoded.uid);
      })
      .map((document) => {
        const session = document.data();
        return {
          id: document.id,
          status: session.status,
          courseName: session.courseName,
          stageTitle: session.stageTitle,
          requestedAt: session.requestedAt,
          expiresAt: session.expiresAt,
          examStatus: session.examStatus || 'awaiting_proctor',
          warningCount: Number(session.warningCount || 0),
        };
      });
    res.json({ sessions });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to view live sessions.' });
      return;
    }
    console.error('Could not load live proctoring sessions:', error);
    res.status(500).json({ error: 'Live proctoring sessions could not be loaded.' });
  }
});

app.get('/api/proctoring/availability', liveProctoringPollRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in with an assigned proctor account.' });
      return;
    }
    if (!canManageLiveProctoring(await getAccountRole(decoded.uid))) {
      res.status(403).json({ error: 'An assigned proctor account is required.' });
      return;
    }
    const db = getFirebaseAdminFirestore();
    const availabilityRef = db.collection('proctor_availability').doc(decoded.uid);
    const availability = await availabilityRef.get();
    let data = availability.exists ? availability.data() : undefined;
    if (data?.available === true
      && (typeof data.lastSeenAt !== 'number'
        || Date.now() - data.lastSeenAt >= PROCTOR_HEARTBEAT_WRITE_INTERVAL_MS)) {
      const lastSeenAt = Date.now();
      await availabilityRef.set({ lastSeenAt }, { merge: true });
      data = { ...data, lastSeenAt };
    }
    res.json({ available: isProctorAvailable(data) });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to check availability.' });
      return;
    }
    console.error('Could not load proctor availability:', error);
    res.status(500).json({ error: 'Proctor availability could not be loaded.' });
  }
});

app.put('/api/proctoring/availability', liveProctoringActionRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in with an assigned proctor account.' });
      return;
    }
    if (!canManageLiveProctoring(await getAccountRole(decoded.uid))) {
      res.status(403).json({ error: 'An assigned proctor account is required.' });
      return;
    }
    if (typeof req.body?.available !== 'boolean') {
      res.status(400).json({ error: 'Choose whether you are available for live requests.' });
      return;
    }
    const now = Date.now();
    await getFirebaseAdminFirestore().collection('proctor_availability').doc(decoded.uid).set({
      available: req.body.available,
      updatedAt: now,
      ...(req.body.available ? { lastSeenAt: now } : {}),
    }, { merge: true });
    res.json({ available: req.body.available });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to update availability.' });
      return;
    }
    console.error('Could not update proctor availability:', error);
    res.status(500).json({ error: 'Proctor availability could not be updated.' });
  }
});

app.post('/api/proctoring/sessions', liveProctoringActionRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in before requesting a live proctor.' });
      return;
    }
    if (await getAccountRole(decoded.uid) === 'proctor') {
      res.status(403).json({ error: 'Proctor accounts cannot request learner sessions.' });
      return;
    }
    if (req.body?.consent !== true || !isAssessmentAttemptId(req.body?.attemptId)) {
      res.status(400).json({ error: 'Explicit consent and an active assessment attempt are required.' });
      return;
    }
    if (!getTurnConfiguration(decoded.uid)) {
      res.status(503).json({ error: 'Live proctoring is unavailable until the school TURN relay is configured.' });
      return;
    }

    const db = getFirebaseAdminFirestore();
    const attemptRef = db.collection('users').doc(decoded.uid)
      .collection('assessmentAttempts').doc(req.body.attemptId);
    const sessionRef = db.collection('live_proctor_sessions').doc(req.body.attemptId);
    const now = Date.now();
    const outcome = await db.runTransaction(async (transaction) => {
      const [attemptSnapshot, sessionSnapshot] = await Promise.all([
        transaction.get(attemptRef),
        transaction.get(sessionRef),
      ]);
      if (!attemptSnapshot.exists) return 'missing-attempt';
      const attempt = attemptSnapshot.data()!;
      if (attempt.uid !== decoded.uid
        || !['awaiting_proctor', 'in_progress'].includes(attempt.status)
        || attempt.monitoringMode !== 'monitored'
        || typeof attempt.expiresAt !== 'number'
        || attempt.expiresAt <= now) {
        return 'inactive-attempt';
      }

      if (sessionSnapshot.exists) {
        const existing = sessionSnapshot.data()!;
        if (existing.studentUid === decoded.uid && existing.status === 'ended') {
          transaction.update(sessionRef, {
            status: 'waiting',
            requestedAt: now,
            consentedAt: now,
            consentVersion: 'live-proctor-v1',
            deleteAfter: attempt.expiresAt + 24 * 60 * 60 * 1000,
            signalSequence: 0,
            declinedBy: [],
            warningCount: Number(attempt.warningCount ?? attempt.confirmedIncidentCount ?? 0),
            acceptedAt: FieldValue.delete(),
            endedAt: FieldValue.delete(),
            endedBy: FieldValue.delete(),
            proctorUid: FieldValue.delete(),
          });
          return 'created';
        }
        return 'already-requested';
      }

      transaction.create(sessionRef, {
        studentUid: decoded.uid,
        attemptId: req.body.attemptId,
        status: 'waiting',
        consentedAt: now,
        consentVersion: 'live-proctor-v1',
        courseName: String(attempt.courseName || 'Assessment'),
        stageTitle: String(attempt.stageTitle || 'Assessment'),
        requestedAt: now,
        expiresAt: attempt.expiresAt,
        deleteAfter: attempt.expiresAt + 24 * 60 * 60 * 1000,
        signalSequence: 0,
        declinedBy: [],
        warningCount: Number(attempt.warningCount ?? attempt.confirmedIncidentCount ?? 0),
      });
      return 'created';
    });

    if (outcome !== 'created') {
      const status = outcome === 'already-requested' ? 409 : outcome === 'missing-attempt' ? 404 : 400;
      const message = outcome === 'already-requested'
        ? 'A live-proctor request already exists for this attempt.'
        : outcome === 'missing-attempt'
          ? 'The assessment attempt could not be found.'
          : 'Live proctoring is only available for a pending or active monitored assessment.';
      res.status(status).json({ error: message });
      return;
    }
    res.status(201).json({ sessionId: req.body.attemptId, status: 'waiting' });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to request a live proctor.' });
      return;
    }
    console.error('Could not create a live-proctor request:', error);
    res.status(500).json({ error: 'The live-proctor request could not be created.' });
  }
});

app.post('/api/proctoring/sessions/:sessionId/accept', liveProctoringActionRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in with an assigned proctor account to accept a session.' });
      return;
    }
    if (!canManageLiveProctoring(await getAccountRole(decoded.uid))) {
      res.status(403).json({ error: 'An assigned proctor account is required to accept a session.' });
      return;
    }
    if (!getTurnConfiguration(decoded.uid)) {
      res.status(503).json({ error: 'Live proctoring is unavailable until the school TURN relay is configured.' });
      return;
    }

    const db = getFirebaseAdminFirestore();
    if (!isAssessmentAttemptId(req.params.sessionId)) {
      res.status(400).json({ error: 'The live-session ID is invalid.' });
      return;
    }
    const sessionRef = db.collection('live_proctor_sessions').doc(req.params.sessionId);
    const availabilityRef = db.collection('proctor_availability').doc(decoded.uid);
    const now = Date.now();
    const outcome = await db.runTransaction(async (transaction) => {
      const [snapshot, availabilitySnapshot] = await Promise.all([
        transaction.get(sessionRef),
        transaction.get(availabilityRef),
      ]);
      if (!availabilitySnapshot.exists
        || !isProctorAvailable(availabilitySnapshot.data(), now)) return 'unavailable';
      if (!snapshot.exists) return 'missing';
      const session = snapshot.data()!;
      if (session.status !== 'waiting') return 'not-waiting';
      if (typeof session.expiresAt !== 'number' || session.expiresAt <= now) return 'expired';
      transaction.update(sessionRef, {
        status: 'active',
        proctorUid: decoded.uid,
        acceptedAt: now,
      });
      return 'accepted';
    });
    if (outcome !== 'accepted') {
      const status = outcome === 'missing' ? 404 : outcome === 'expired' ? 410 : 409;
      res.status(status).json({ error: outcome === 'missing'
        ? 'The live-proctor request no longer exists.'
        : outcome === 'expired'
          ? 'The assessment has expired.'
          : outcome === 'unavailable'
            ? 'Set your proctor availability to available before accepting a request.'
            : 'Another proctor has already accepted or closed this request.' });
      return;
    }
    res.json({ sessionId: req.params.sessionId, status: 'active' });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to accept this session.' });
      return;
    }
    console.error('Could not accept the live-proctor request:', error);
    res.status(500).json({ error: 'The live-proctor request could not be accepted.' });
  }
});

app.post('/api/proctoring/sessions/:sessionId/start-assessment', liveProctoringActionRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in with an assigned proctor account to start the assessment.' });
      return;
    }
    if (!canManageLiveProctoring(await getAccountRole(decoded.uid))) {
      res.status(403).json({ error: 'An assigned proctor account is required to start the assessment.' });
      return;
    }
    if (!isAssessmentAttemptId(req.params.sessionId)) {
      res.status(400).json({ error: 'The live-session ID is invalid.' });
      return;
    }

    const db = getFirebaseAdminFirestore();
    const sessionRef = db.collection('live_proctor_sessions').doc(req.params.sessionId);
    const now = Date.now();
    const outcome = await db.runTransaction(async (transaction) => {
      const sessionSnapshot = await transaction.get(sessionRef);
      if (!sessionSnapshot.exists) return 'missing-session';
      const session = sessionSnapshot.data()!;
      if (session.status !== 'active' || session.proctorUid !== decoded.uid) return 'inactive-session';

      const attemptRef = db.collection('users').doc(String(session.studentUid))
        .collection('assessmentAttempts').doc(req.params.sessionId);
      const startedEventRef = attemptRef.collection('integrityEvents').doc(randomUUID());
      const attemptSnapshot = await transaction.get(attemptRef);
      if (!attemptSnapshot.exists) return 'missing-attempt';
      const attempt = attemptSnapshot.data()!;
      if (attempt.status !== 'awaiting_proctor') return 'already-started';
      if (typeof attempt.requestExpiresAt !== 'number' || attempt.requestExpiresAt <= now) return 'expired';

      const expiresAt = now + Number(attempt.durationMs);
      transaction.update(attemptRef, {
        status: 'in_progress',
        startedAt: now,
        expiresAt,
        proctorUid: decoded.uid,
        integrityEventCount: Number(attempt.integrityEventCount || 0) + 1,
      });
      transaction.update(sessionRef, {
        examStatus: 'in_progress',
        examStartedAt: now,
        expiresAt,
        deleteAfter: expiresAt + 24 * 60 * 60 * 1000,
      });
      transaction.create(startedEventRef, {
        uid: session.studentUid,
        attemptId: req.params.sessionId,
        type: 'attempt_started',
        source: 'server',
        receivedAt: now,
        monitoringMode: 'monitored',
        proctorUid: decoded.uid,
        expiresAt: now + INTEGRITY_EVENT_RETENTION_MS,
      });
      return 'started';
    });

    if (outcome !== 'started') {
      const status = outcome === 'missing-session' || outcome === 'missing-attempt' ? 404
        : outcome === 'expired' ? 410 : 409;
      res.status(status).json({
        error: outcome === 'missing-session'
          ? 'The live-proctor session no longer exists.'
          : outcome === 'missing-attempt'
            ? 'The assessment attempt could not be found.'
            : outcome === 'expired'
              ? 'The proctor request expired before the assessment could begin.'
              : outcome === 'already-started'
                ? 'This assessment has already started or is no longer available.'
                : 'The live-proctor session must be active and assigned to you before starting the assessment.',
      });
      return;
    }
    res.json({ started: true, serverTime: now });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to start the assessment.' });
      return;
    }
    console.error('Could not start the live-proctored assessment:', error);
    res.status(500).json({ error: 'The assessment could not be started by the proctor.' });
  }
});

app.post('/api/proctoring/sessions/:sessionId/incidents', liveProctoringActionRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in with an assigned proctor account to issue a warning.' });
      return;
    }
    if (!canManageLiveProctoring(await getAccountRole(decoded.uid))) {
      res.status(403).json({ error: 'An assigned proctor account is required to issue a warning.' });
      return;
    }
    const incidentType = req.body?.incidentType;
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
    if (!isAssessmentAttemptId(req.params.sessionId)
      || typeof incidentType !== 'string'
      || !['looking_away', 'talking', 'other'].includes(incidentType)
      || note.length > 300) {
      res.status(400).json({ error: 'Select a supported incident type and keep notes under 300 characters.' });
      return;
    }

    const db = getFirebaseAdminFirestore();
    const sessionRef = db.collection('live_proctor_sessions').doc(req.params.sessionId);
    const now = Date.now();
    const result = await db.runTransaction(async (transaction) => {
      const sessionSnapshot = await transaction.get(sessionRef);
      if (!sessionSnapshot.exists) return { outcome: 'missing-session' as const };
      const session = sessionSnapshot.data()!;
      if (session.status !== 'active' || session.proctorUid !== decoded.uid) {
        return { outcome: 'inactive-session' as const };
      }

      const studentUid = String(session.studentUid);
      const attemptRef = db.collection('users').doc(studentUid)
        .collection('assessmentAttempts').doc(req.params.sessionId);
      const profileRef = db.collection('users').doc(studentUid);
      const [attemptSnapshot, profileSnapshot] = await Promise.all([
        transaction.get(attemptRef),
        transaction.get(profileRef),
      ]);
      if (!attemptSnapshot.exists) return { outcome: 'missing-attempt' as const };
      const attempt = attemptSnapshot.data()!;
      if (attempt.status !== 'in_progress') return { outcome: 'inactive-attempt' as const };

      const warningCount = Number(attempt.warningCount ?? attempt.confirmedIncidentCount ?? 0) + 1;
      const isMalpractice = warningCount >= 4;
      const profile = profileSnapshot.data() || {};
      const malpracticeCount = Number(profile.confirmedMalpracticeCount || 0) + (isMalpractice ? 1 : 0);
      const suspendedUntil = isMalpractice && malpracticeCount >= 2
        ? now + ACCOUNT_SUSPENSION_DURATION_MS
        : null;
      const retentionExpiry = now + INTEGRITY_EVENT_RETENTION_MS;
      const incidentEventRef = attemptRef.collection('integrityEvents').doc(randomUUID());
      const eventCount = Number(attempt.integrityEventCount || 0);
      if (eventCount + (isMalpractice ? 2 : 1) > MAX_INTEGRITY_EVENTS_PER_ATTEMPT) {
        return { outcome: 'event-limit' as const };
      }

      transaction.create(incidentEventRef, {
        uid: studentUid,
        attemptId: req.params.sessionId,
        type: `proctor_confirmed_${incidentType}`,
        source: 'proctor_confirmation',
        confirmedBy: decoded.uid,
        warningNumber: warningCount,
        ...(note ? { note } : {}),
        receivedAt: now,
        expiresAt: retentionExpiry,
      });
      transaction.update(attemptRef, {
        warningCount,
        confirmedIncidentCount: warningCount,
        integrityEventCount: eventCount + (isMalpractice ? 2 : 1),
        ...(isMalpractice ? {
          status: 'submitted',
          malpracticeTagged: true,
          malpracticeTaggedAt: now,
          submittedAt: now,
          submissionReason: 'four_confirmed_proctor_incidents',
          malpracticeSequence: malpracticeCount,
          integrityReviewStatus: 'not_requested',
          integrityReviewDeadlineAt: now + INTEGRITY_REVIEW_WINDOW_MS,
        } : {}),
      });
      transaction.update(sessionRef, { warningCount });
      transaction.set(profileRef, {
        ...(isMalpractice ? {
          confirmedMalpracticeCount: malpracticeCount,
          pendingMalpracticeRewrite: {
            courseId: attempt.courseId,
            type: attempt.type,
            ...(typeof attempt.stageId === 'number' ? { stageId: attempt.stageId } : {}),
            attemptId: req.params.sessionId,
            taggedAt: now,
          },
        } : {}),
        ...(suspendedUntil ? {
          suspendedUntil,
          suspensionReturnEmailStatus: 'pending',
          suspensionReturnEmailSentAt: FieldValue.delete(),
          suspensionReturnEmailLeaseUntil: FieldValue.delete(),
          suspensionReturnEmailAttemptId: FieldValue.delete(),
        } : {}),
      }, { merge: true });

      if (isMalpractice) {
        const submittedEventRef = attemptRef.collection('integrityEvents').doc(randomUUID());
        transaction.create(submittedEventRef, {
          uid: studentUid,
          attemptId: req.params.sessionId,
          type: 'attempt_submitted',
          source: 'server',
          receivedAt: now,
          submissionReason: 'malpractice',
          expiresAt: retentionExpiry,
        });
        transaction.update(sessionRef, {
          status: 'ended',
          endedAt: now,
          malpracticeTagged: true,
          deleteAfter: now + 24 * 60 * 60 * 1000,
        });
      }

      return {
        outcome: 'recorded' as const,
        warningCount,
        malpracticeTagged: isMalpractice,
        suspendedUntil,
      };
    });

    if (result.outcome !== 'recorded') {
      const status = result.outcome === 'missing-session' || result.outcome === 'missing-attempt' ? 404
        : result.outcome === 'event-limit' ? 429 : 409;
      res.status(status).json({
        error: result.outcome === 'missing-session'
          ? 'The live-proctor session no longer exists.'
          : result.outcome === 'missing-attempt'
            ? 'The assessment attempt could not be found.'
            : result.outcome === 'event-limit'
              ? 'The activity record limit for this attempt was reached.'
              : 'The session or assessment is no longer active.',
      });
      return;
    }
    res.status(201).json(result);
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to issue a warning.' });
      return;
    }
    console.error('Could not record a confirmed proctor incident:', error);
    res.status(500).json({ error: 'The proctor warning could not be recorded.' });
  }
});

app.post('/api/proctoring/sessions/:sessionId/decline', liveProctoringActionRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in with an assigned proctor account to decline a request.' });
      return;
    }
    if (!canManageLiveProctoring(await getAccountRole(decoded.uid))) {
      res.status(403).json({ error: 'An assigned proctor account is required to decline a request.' });
      return;
    }
    if (!isAssessmentAttemptId(req.params.sessionId)) {
      res.status(400).json({ error: 'The live-session ID is invalid.' });
      return;
    }
    const db = getFirebaseAdminFirestore();
    const sessionRef = db.collection('live_proctor_sessions').doc(req.params.sessionId);
    const outcome = await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(sessionRef);
      if (!snapshot.exists) return 'missing';
      const session = snapshot.data()!;
      if (session.status !== 'waiting' || Number(session.expiresAt) <= Date.now()) return 'inactive';
      const declinedBy = Array.isArray(session.declinedBy) ? session.declinedBy : [];
      if (!declinedBy.includes(decoded.uid)) {
        transaction.update(sessionRef, { declinedBy: [...declinedBy, decoded.uid] });
      }
      return 'declined';
    });
    if (outcome !== 'declined') {
      res.status(outcome === 'missing' ? 404 : 409).json({
        error: outcome === 'missing' ? 'The live-proctor request no longer exists.' : 'The request is no longer waiting.',
      });
      return;
    }
    res.json({ declined: true });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to decline a request.' });
      return;
    }
    console.error('Could not decline the live-proctor request:', error);
    res.status(500).json({ error: 'The live-proctor request could not be declined.' });
  }
});

app.get('/api/proctoring/sessions/:sessionId', liveProctoringPollRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in to view this live session.' });
      return;
    }
    if (!isAssessmentAttemptId(req.params.sessionId)) {
      res.status(400).json({ error: 'The live-session ID is invalid.' });
      return;
    }
    const snapshot = await getLiveSessionForParticipant(decoded.uid, req.params.sessionId);
    if (!snapshot) {
      res.status(404).json({ error: 'The live session is unavailable to this account.' });
      return;
    }
    const session = snapshot.data()!;
    const attemptSnapshot = await getFirebaseAdminFirestore()
      .collection('users').doc(String(session.studentUid))
      .collection('assessmentAttempts').doc(snapshot.id).get();
    const attempt = attemptSnapshot.exists ? attemptSnapshot.data()! : null;
    const attemptStatus = typeof attempt?.status === 'string' ? attempt.status : 'missing';
    const warningCount = Number(attempt?.warningCount ?? attempt?.confirmedIncidentCount ?? 0);
    const malpracticeTagged = attempt?.malpracticeTagged === true;
    const suspendedUntil = await getAccountSuspension(String(session.studentUid));
    const attemptState = {
      attemptStatus,
      warningCount,
      malpracticeTagged,
      ...(suspendedUntil ? { suspendedUntil } : {}),
    };
    if (Number(session.expiresAt) <= Date.now()) {
      res.json({ sessionId: snapshot.id, status: 'expired', expiresAt: session.expiresAt, ...attemptState });
      return;
    }
    if (session.status !== 'active') {
      res.json({ sessionId: snapshot.id, status: session.status, expiresAt: session.expiresAt, ...attemptState });
      return;
    }
    const turn = getTurnConfiguration(decoded.uid);
    if (!turn) {
      res.status(503).json({ error: 'Live proctoring is unavailable until the school TURN relay is configured.' });
      return;
    }
    res.json({
      sessionId: snapshot.id,
      status: session.status,
      expiresAt: session.expiresAt,
      serverTime: Date.now(),
      ...attemptState,
      ...(attemptStatus === 'in_progress' && Array.isArray(attempt?.publicQuestions)
        ? { questions: attempt.publicQuestions }
        : {}),
      iceServers: turn.iceServers,
      iceTransportPolicy: turn.iceTransportPolicy,
    });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to view this session.' });
      return;
    }
    console.error('Could not load the live-proctor session:', error);
    res.status(500).json({ error: 'The live-proctor session could not be loaded.' });
  }
});

app.post('/api/proctoring/sessions/:sessionId/automated-warnings', liveProctoringActionRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in to record an assessment warning.' });
      return;
    }

    const sessionId = req.params.sessionId;
    const eventId = req.body?.eventId;
    const incidentType = req.body?.incidentType;
    if (!isAssessmentAttemptId(sessionId)
      || !isAssessmentAttemptId(eventId)
      || !['tab_switch', 'looking_away', 'speech_detected'].includes(incidentType)) {
      res.status(400).json({ error: 'The automated assessment warning is invalid.' });
      return;
    }

    const db = getFirebaseAdminFirestore();
    const sessionRef = db.collection('live_proctor_sessions').doc(sessionId);
    const attemptRef = db.collection('users').doc(decoded.uid)
      .collection('assessmentAttempts').doc(sessionId);
    const profileRef = db.collection('users').doc(decoded.uid);
    const eventRef = attemptRef.collection('integrityEvents').doc(eventId);
    const now = Date.now();
    const outcome = await db.runTransaction(async (transaction) => {
      const sessionSnapshot = await transaction.get(sessionRef);
      if (!sessionSnapshot.exists) return { outcome: 'missing-session' as const };
      const session = sessionSnapshot.data()!;
      if (session.studentUid !== decoded.uid) return { outcome: 'unauthorized' as const };
      if (session.status !== 'active' || Number(session.expiresAt) <= now) {
        return { outcome: 'inactive-session' as const };
      }

      const [attemptSnapshot, profileSnapshot, eventSnapshot] = await Promise.all([
        transaction.get(attemptRef),
        transaction.get(profileRef),
        transaction.get(eventRef),
      ]);
      if (!attemptSnapshot.exists || attemptSnapshot.data()?.uid !== decoded.uid) {
        return { outcome: 'missing-attempt' as const };
      }
      const attempt = attemptSnapshot.data()!;
      const warningCount = Number(attempt.warningCount ?? attempt.confirmedIncidentCount ?? 0);
      if (eventSnapshot.exists) {
        return {
          outcome: 'duplicate' as const,
          warningCount,
          malpracticeTagged: attempt.malpracticeTagged === true,
          suspendedUntil: profileSnapshot.data()?.suspendedUntil ?? null,
        };
      }
      if (attempt.status !== 'in_progress' || Number(attempt.expiresAt) <= now) {
        return { outcome: 'inactive-attempt' as const };
      }
      if (!Number.isSafeInteger(warningCount) || warningCount < 0 || warningCount >= 4) {
        return { outcome: 'invalid-warning-count' as const };
      }

      const nextWarningCount = warningCount + 1;
      const isMalpractice = nextWarningCount >= 4;
      const profile = profileSnapshot.data() || {};
      const malpracticeCount = Number(profile.confirmedMalpracticeCount || 0) + (isMalpractice ? 1 : 0);
      const suspendedUntil = isMalpractice && malpracticeCount >= 2
        ? now + ACCOUNT_SUSPENSION_DURATION_MS
        : null;
      const eventCount = Number(attempt.integrityEventCount || 0);
      if (eventCount + (isMalpractice ? 2 : 1) > MAX_INTEGRITY_EVENTS_PER_ATTEMPT) {
        return { outcome: 'event-limit' as const };
      }
      const retentionExpiry = now + INTEGRITY_EVENT_RETENTION_MS;

      transaction.create(eventRef, {
        uid: decoded.uid,
        attemptId: sessionId,
        type: `automated_${incidentType}`,
        source: 'automated_assessment_signal',
        warningNumber: nextWarningCount,
        receivedAt: now,
        expiresAt: retentionExpiry,
      });
      transaction.update(attemptRef, {
        warningCount: nextWarningCount,
        confirmedIncidentCount: nextWarningCount,
        integrityEventCount: eventCount + (isMalpractice ? 2 : 1),
        ...(isMalpractice ? {
          status: 'submitted',
          malpracticeTagged: true,
          malpracticeTaggedAt: now,
          submittedAt: now,
          submissionReason: 'four_assessment_warnings',
          malpracticeSequence: malpracticeCount,
          integrityReviewStatus: 'not_requested',
          integrityReviewDeadlineAt: now + INTEGRITY_REVIEW_WINDOW_MS,
        } : {}),
      });
      transaction.update(sessionRef, { warningCount: nextWarningCount });
      transaction.set(profileRef, {
        ...(isMalpractice ? {
          confirmedMalpracticeCount: malpracticeCount,
          pendingMalpracticeRewrite: {
            courseId: attempt.courseId,
            type: attempt.type,
            ...(typeof attempt.stageId === 'number' ? { stageId: attempt.stageId } : {}),
            attemptId: sessionId,
            taggedAt: now,
          },
        } : {}),
        ...(suspendedUntil ? {
          suspendedUntil,
          suspensionReturnEmailStatus: 'pending',
          suspensionReturnEmailSentAt: FieldValue.delete(),
          suspensionReturnEmailLeaseUntil: FieldValue.delete(),
          suspensionReturnEmailAttemptId: FieldValue.delete(),
        } : {}),
      }, { merge: true });

      if (isMalpractice) {
        const submittedEventRef = attemptRef.collection('integrityEvents').doc(randomUUID());
        transaction.create(submittedEventRef, {
          uid: decoded.uid,
          attemptId: sessionId,
          type: 'attempt_submitted',
          source: 'server',
          receivedAt: now,
          submissionReason: 'malpractice',
          expiresAt: retentionExpiry,
        });
        transaction.update(sessionRef, {
          status: 'ended',
          endedAt: now,
          malpracticeTagged: true,
          deleteAfter: now + 24 * 60 * 60 * 1000,
        });
      }

      return {
        outcome: 'recorded' as const,
        warningCount: nextWarningCount,
        malpracticeTagged: isMalpractice,
        suspendedUntil,
      };
    });

    if (outcome.outcome !== 'recorded' && outcome.outcome !== 'duplicate') {
      const status = outcome.outcome === 'missing-session' || outcome.outcome === 'missing-attempt' ? 404
        : outcome.outcome === 'unauthorized' ? 403
          : outcome.outcome === 'event-limit' ? 429
            : outcome.outcome === 'invalid-warning-count' ? 409 : 409;
      res.status(status).json({
        error: outcome.outcome === 'missing-session'
          ? 'The live-proctor session no longer exists.'
          : outcome.outcome === 'missing-attempt'
            ? 'The assessment attempt could not be found.'
            : outcome.outcome === 'unauthorized'
              ? 'This account is not the learner in the live-proctor session.'
              : outcome.outcome === 'event-limit'
                ? 'The activity record limit for this attempt was reached.'
                : 'The live session or assessment is no longer active.',
      });
      return;
    }
    res.status(201).json({
      warningCount: outcome.warningCount,
      counted: true,
      malpracticeTagged: outcome.malpracticeTagged,
      suspendedUntil: outcome.suspendedUntil,
    });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to record an assessment warning.' });
      return;
    }
    console.error('Could not record an automated assessment warning:', error);
    res.status(500).json({ error: 'The automated assessment warning could not be recorded.' });
  }
});

app.post(
  '/api/proctoring/sessions/:sessionId/language-detections',
  liveProctoringActionRateLimit,
  express.raw({ type: 'application/octet-stream', limit: '960kb' }),
  async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const decoded = await verifyBearerToken(req.get('authorization'));
      if (!decoded) {
        res.status(401).json({ error: 'Sign in to identify the spoken language.' });
        return;
      }

      const sessionId = req.params.sessionId;
      const eventId = req.get('x-assessment-event-id');
      if (!isAssessmentAttemptId(sessionId)
        || !isAssessmentAttemptId(eventId)
        || !Buffer.isBuffer(req.body)) {
        res.status(400).json({ error: 'The audio sample or assessment event identifier is invalid.' });
        return;
      }

      const db = getFirebaseAdminFirestore();
      const sessionRef = db.collection('live_proctor_sessions').doc(sessionId);
      const attemptRef = db.collection('users').doc(decoded.uid)
        .collection('assessmentAttempts').doc(sessionId);
      const eventRef = attemptRef.collection('integrityEvents').doc(eventId);
      const now = Date.now();
      const preflight = await db.runTransaction(async (transaction) => {
        const [sessionSnapshot, attemptSnapshot] = await Promise.all([
          transaction.get(sessionRef),
          transaction.get(attemptRef),
        ]);
        if (!sessionSnapshot.exists) return { outcome: 'missing-session' as const };
        const session = sessionSnapshot.data()!;
        if (session.studentUid !== decoded.uid) return { outcome: 'unauthorized' as const };
        if (session.status !== 'active' || Number(session.expiresAt) <= now) {
          return { outcome: 'inactive-session' as const };
        }
        if (!attemptSnapshot.exists || attemptSnapshot.data()?.uid !== decoded.uid) {
          return { outcome: 'missing-attempt' as const };
        }
        const attempt = attemptSnapshot.data()!;
        if (attempt.status !== 'in_progress' || Number(attempt.expiresAt) <= now) {
          return { outcome: 'inactive-attempt' as const };
        }
        return { outcome: 'eligible' as const };
      });

      if (preflight.outcome !== 'eligible') {
        const status = preflight.outcome === 'missing-session' || preflight.outcome === 'missing-attempt' ? 404
          : preflight.outcome === 'unauthorized' ? 403 : 409;
        res.status(status).json({
          error: preflight.outcome === 'missing-session'
            ? 'The live-proctor session no longer exists.'
            : preflight.outcome === 'missing-attempt'
              ? 'The assessment attempt could not be found.'
              : preflight.outcome === 'unauthorized'
                ? 'This account is not the learner in the live-proctor session.'
                : 'The live session or assessment is no longer active.',
        });
        return;
      }

      let estimate: Awaited<ReturnType<typeof identifySpokenLanguage>>;
      try {
        estimate = await identifySpokenLanguage(req.body);
      } catch (error) {
        if (error instanceof Error && error.message === 'LANGUAGE_AUDIO_INVALID') {
          res.status(400).json({ error: 'The audio sample must contain 5 to 15 seconds of valid microphone audio.' });
          return;
        }
        throw error;
      }
      if (!estimate) {
        res.status(200).json({ detected: false });
        return;
      }

      const recordedAt = Date.now();
      const outcome = await db.runTransaction(async (transaction) => {
        const [sessionSnapshot, attemptSnapshot, eventSnapshot] = await Promise.all([
          transaction.get(sessionRef),
          transaction.get(attemptRef),
          transaction.get(eventRef),
        ]);
        if (!sessionSnapshot.exists) return { outcome: 'missing-session' as const };
        const session = sessionSnapshot.data()!;
        if (session.studentUid !== decoded.uid) return { outcome: 'unauthorized' as const };
        if (session.status !== 'active' || Number(session.expiresAt) <= recordedAt) {
          return { outcome: 'inactive-session' as const };
        }
        if (!attemptSnapshot.exists || attemptSnapshot.data()?.uid !== decoded.uid) {
          return { outcome: 'missing-attempt' as const };
        }
        if (eventSnapshot.exists) return { outcome: 'duplicate' as const };
        const attempt = attemptSnapshot.data()!;
        if (attempt.status !== 'in_progress' || Number(attempt.expiresAt) <= recordedAt) {
          return { outcome: 'inactive-attempt' as const };
        }
        const eventCount = Number(attempt.integrityEventCount || 0);
        if (!Number.isSafeInteger(eventCount) || eventCount < 0
          || eventCount + 1 > MAX_INTEGRITY_EVENTS_PER_ATTEMPT) {
          return { outcome: 'event-limit' as const };
        }

        transaction.create(eventRef, {
          uid: decoded.uid,
          attemptId: sessionId,
          type: 'language_detected',
          source: 'backend_language_model',
          languageCode: estimate.languageCode,
          receivedAt: recordedAt,
          expiresAt: recordedAt + INTEGRITY_EVENT_RETENTION_MS,
        });
        transaction.update(attemptRef, { integrityEventCount: eventCount + 1 });
        return { outcome: 'recorded' as const };
      });

      if (outcome.outcome !== 'recorded' && outcome.outcome !== 'duplicate') {
        const status = outcome.outcome === 'missing-session' || outcome.outcome === 'missing-attempt' ? 404
          : outcome.outcome === 'unauthorized' ? 403
            : outcome.outcome === 'event-limit' ? 429 : 409;
        res.status(status).json({
          error: outcome.outcome === 'missing-session'
            ? 'The live-proctor session no longer exists.'
            : outcome.outcome === 'missing-attempt'
              ? 'The assessment attempt could not be found.'
              : outcome.outcome === 'unauthorized'
                ? 'This account is not the learner in the live-proctor session.'
                : outcome.outcome === 'event-limit'
                  ? 'The activity record limit for this attempt was reached.'
                  : 'The live session or assessment is no longer active.',
        });
        return;
      }
      res.status(outcome.outcome === 'duplicate' ? 200 : 201).json({ detected: true });
    } catch (error) {
      if (isInvalidAuthToken(error)) {
        res.status(401).json({ error: 'Your sign-in has expired. Sign in again to identify the spoken language.' });
        return;
      }
      console.error('Could not process an assessment language sample:', error);
      res.status(503).json({
        error: 'Backend language identification is temporarily unavailable; the assessment can continue.',
      });
    } finally {
      if (Buffer.isBuffer(req.body)) req.body.fill(0);
    }
  },
);

app.get('/api/proctoring/sessions/:sessionId/signals', liveProctoringPollRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in to exchange live-session signaling.' });
      return;
    }
    if (!isAssessmentAttemptId(req.params.sessionId)) {
      res.status(400).json({ error: 'The live-session ID is invalid.' });
      return;
    }
    const session = await getLiveSessionForParticipant(decoded.uid, req.params.sessionId);
    if (!session
      || session.data()?.status !== 'active'
      || Number(session.data()?.expiresAt) <= Date.now()) {
      res.status(404).json({ error: 'The active live session was not found.' });
      return;
    }
    const after = Number(req.query.after || 0);
    if (!Number.isSafeInteger(after) || after < 0) {
      res.status(400).json({ error: 'The signaling cursor is invalid.' });
      return;
    }
    const snapshot = await session.ref.collection('signals')
      .where('sequence', '>', after)
      .orderBy('sequence', 'asc')
      .limit(100)
      .get();
    res.json({
      signals: snapshot.docs.map((document) => ({
        id: document.id,
        sequence: document.data().sequence,
        fromUid: document.data().fromUid,
        type: document.data().type,
        payload: document.data().payload,
      })),
    });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to exchange signaling.' });
      return;
    }
    console.error('Could not load live-session signaling:', error);
    res.status(500).json({ error: 'Live-session signaling could not be loaded.' });
  }
});

app.post('/api/proctoring/sessions/:sessionId/signals', liveProctoringPollRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in to exchange live-session signaling.' });
      return;
    }
    if (!isAssessmentAttemptId(req.params.sessionId)) {
      res.status(400).json({ error: 'The live-session ID is invalid.' });
      return;
    }
    const type = req.body?.type;
    const payload = req.body?.payload;
    if (!['offer', 'answer', 'ice-candidate', 'ice-restart-request'].includes(type)
      || !payload
      || typeof payload !== 'object'
      || Array.isArray(payload)
      || (type === 'ice-restart-request' && Object.keys(payload).length !== 0)) {
      res.status(400).json({ error: 'The signaling message has an invalid type or payload.' });
      return;
    }
    if (Buffer.byteLength(JSON.stringify(payload), 'utf8') > MAX_SIGNAL_PAYLOAD_BYTES) {
      res.status(413).json({ error: 'The signaling payload exceeds the 64 KB limit. Retry the live connection.' });
      return;
    }

    const db = getFirebaseAdminFirestore();
    const sessionRef = db.collection('live_proctor_sessions').doc(req.params.sessionId);
    const signalRef = sessionRef.collection('signals').doc(randomUUID());
    const outcome = await db.runTransaction(async (transaction) => {
      const sessionSnapshot = await transaction.get(sessionRef);
      if (!sessionSnapshot.exists) return 'missing';
      const session = sessionSnapshot.data()!;
      const role = await getAccountRole(decoded.uid);
      if (session.studentUid !== decoded.uid && !(session.proctorUid === decoded.uid && canManageLiveProctoring(role))) {
        return 'unauthorized';
      }
      if (session.status !== 'active' || Number(session.expiresAt) <= Date.now()) return 'inactive';
      const sequence = Number(session.signalSequence || 0) + 1;
      if (sequence > 1000) return 'limit';
      transaction.update(sessionRef, { signalSequence: sequence });
      transaction.create(signalRef, {
        sequence,
        fromUid: decoded.uid,
        type,
        payload,
        createdAt: Date.now(),
      });
      return 'created';
    });
    if (outcome !== 'created') {
      const status = outcome === 'missing' ? 404
        : outcome === 'unauthorized' ? 403
          : outcome === 'limit' ? 429 : 409;
      res.status(status).json({ error: outcome === 'missing'
        ? 'The live session no longer exists.'
        : outcome === 'unauthorized'
          ? 'This account is not a participant in the live session.'
          : outcome === 'limit'
            ? 'The signaling message limit for this session was reached.'
            : 'The live session is no longer active.' });
      return;
    }
    res.status(201).json({ sent: true });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to exchange signaling.' });
      return;
    }
    console.error('Could not send live-session signaling:', error);
    res.status(500).json({ error: 'The signaling message could not be sent.' });
  }
});

app.delete('/api/proctoring/sessions/:sessionId', liveProctoringActionRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in to end the live session.' });
      return;
    }
    if (!isAssessmentAttemptId(req.params.sessionId)) {
      res.status(400).json({ error: 'The live-session ID is invalid.' });
      return;
    }
    const db = getFirebaseAdminFirestore();
    const sessionRef = db.collection('live_proctor_sessions').doc(req.params.sessionId);
    const session = await getLiveSessionForParticipant(decoded.uid, req.params.sessionId);
    if (!session) {
      res.status(404).json({ error: 'The live session was not found.' });
      return;
    }
    const data = session.data()!;
    if (data.studentUid !== decoded.uid
      && !(data.proctorUid === decoded.uid && canManageLiveProctoring(await getAccountRole(decoded.uid)))) {
      res.status(403).json({ error: 'This account is not a participant in the live session.' });
      return;
    }
    await endLiveProctorSessionForAttempt(db, req.params.sessionId);
    res.json({ ended: true });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to end this session.' });
      return;
    }
    console.error('Could not end the live-proctor session:', error);
    res.status(500).json({ error: 'The live session could not be ended.' });
  }
});

app.post('/api/assessments/start', assessmentStartRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in before starting an assessment so your result can be verified.' });
      return;
    }

    const courseId = typeof req.body?.courseId === 'string' ? req.body.courseId : '';
    const course = COURSES.find((candidate) => candidate.id === courseId);
    const assessmentType = req.body?.type;
    if (!course || !['stage_test', 'graduation_exam'].includes(assessmentType)) {
      res.status(400).json({ error: 'Select a valid course and assessment.' });
      return;
    }
    if (req.body?.integrityNoticeVersion !== ASSESSMENT_NOTICE_VERSION) {
      res.status(400).json({ error: 'Review and acknowledge the assessment privacy notice before starting.' });
      return;
    }
    const monitoringMode = req.body?.monitoringMode;
    if (monitoringMode !== 'monitored') {
      res.status(400).json({ error: 'Camera, microphone, and screen checks are required to start this assessment.' });
      return;
    }
    const stages = getStagesForCourse(courseId);
    const db = getFirebaseAdminFirestore();
    const savedResults = await loadServerVerifiedAssessmentResults(db, decoded.uid, courseId);
    const passedStageIds = new Set<number>();
    for (const stage of stages) {
      const questions = generateStageAssessment(courseId, stage);
      if (savedResults.some((record) => (
        record.type === 'stage_test'
        && record.stageId === stage.id
        && isVerifiedPassingAssessment(record, courseId, 'stage_test', questions)
      ))) {
        passedStageIds.add(stage.id);
      }
    }

    let stageId: number | null = null;
    let stageTitle = 'Course Final Exam';
    let questions: ExamQuestion[];
    if (assessmentType === 'stage_test') {
      stageId = req.body?.stageId;
      const stageIndex = stages.findIndex((stage) => stage.id === stageId);
      if (stageIndex < 0) {
        res.status(400).json({ error: 'Select a valid course stage.' });
        return;
      }
      const previousStage = stages[stageIndex - 1];
      if (previousStage && !passedStageIds.has(previousStage.id)) {
        res.status(403).json({ error: `Pass Stage ${previousStage.id} with a verified result before starting this assessment.` });
        return;
      }
      const stage = stages[stageIndex];
      stageTitle = stage.title;
      questions = generateStageAssessment(courseId, stage);
    } else {
      const firstUnpassed = stages.find((stage) => !passedStageIds.has(stage.id));
      if (firstUnpassed) {
        res.status(403).json({ error: `Pass Stage ${firstUnpassed.id} with a verified result before starting the final exam.` });
        return;
      }
      questions = generateGraduationAssessment(courseId, stages);
    }

    const profileSnapshot = await db.collection('users').doc(decoded.uid).get();
    const pendingRewrite = profileSnapshot.data()?.pendingMalpracticeRewrite;
    if (pendingRewrite
      && (pendingRewrite.courseId !== courseId
        || pendingRewrite.type !== assessmentType
        || (assessmentType === 'stage_test' && pendingRewrite.stageId !== stageId))) {
      res.status(403).json({
        error: 'Complete the required rewrite for the assessment tagged for malpractice before starting another assessment.',
      });
      return;
    }

    if (questions.length === 0 || questions.some((question) => (
      question.type !== 'multiple_choice'
      || !Number.isInteger(question.correctIndex)
      || !question.options
      || question.options.length < 2
    ))) {
      throw new Error(`Assessment question bank is incomplete for ${courseId}.`);
    }

    const attemptId = randomUUID();
    const now = Date.now();
    const durationMs = assessmentType === 'stage_test' ? 30 * 60 * 1000 : 60 * 60 * 1000;
    const orderedQuestions = shuffleQuestions(questions);
    const publicQuestions = orderedQuestions.map((question) => ({
      id: question.id,
      question: question.question,
      topicTag: question.topicTag,
      type: 'multiple_choice' as const,
      options: question.options!.map((option) => ({ text: option.text })),
    }));
    const attemptRef = db.collection('users').doc(decoded.uid)
      .collection('assessmentAttempts').doc(attemptId);
    const requestedEventRef = attemptRef.collection('integrityEvents').doc(randomUUID());
    const consentedAt = Date.now();
    const requestExpiresAt = now + PROCTOR_REQUEST_TIMEOUT_MS;
    const attemptBatch = db.batch();
    attemptBatch.create(attemptRef, {
      attemptId,
      uid: decoded.uid,
      courseId,
      courseName: course.name,
      courseCode: course.courseCode,
      type: assessmentType,
      stageId,
      stageTitle,
      status: 'awaiting_proctor',
      requestExpiresAt,
      expiresAt: requestExpiresAt,
      durationMs,
      integrityNoticeVersion: req.body.integrityNoticeVersion,
      integrityConsentAt: consentedAt,
      monitoringMode,
      ...(pendingRewrite ? { rewriteOf: pendingRewrite.attemptId } : {}),
      integrityEventCount: 1,
      confirmedIncidentCount: 0,
      warningCount: 0,
      integrityReviewStatus: 'not_requested',
      questionKeys: orderedQuestions.map((question) => ({
        questionId: question.id,
        correctIndex: question.correctIndex,
        optionCount: question.options!.length,
        topicTag: question.topicTag,
      })),
      publicQuestions,
    });
    attemptBatch.create(requestedEventRef, {
      uid: decoded.uid,
      attemptId,
      type: 'proctoring_requested',
      source: 'server',
      receivedAt: now,
      monitoringMode,
      expiresAt: now + INTEGRITY_EVENT_RETENTION_MS,
    });
    await attemptBatch.commit();

    res.status(201).json({
      attemptId,
      expiresAt: null,
      serverTime: Date.now(),
      questions: [],
    });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again before starting the assessment.' });
      return;
    }
    console.error('Could not start the assessment:', error);
    res.status(500).json({ error: 'The assessment could not be started. Please try again.' });
  }
});

app.post('/api/assessments/:attemptId/submit', assessmentSubmitRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in to submit this assessment.' });
      return;
    }

    const attemptId = req.params.attemptId;
    const submittedAnswers = req.body?.answers;
    if (!/^[0-9a-f-]{36}$/i.test(attemptId)
      || !Array.isArray(submittedAnswers)
      || submittedAnswers.length === 0) {
      res.status(400).json({ error: 'Submit a valid assessment attempt and answers.' });
      return;
    }

    const db = getFirebaseAdminFirestore();
    const userRef = db.collection('users').doc(decoded.uid);
    const attemptRef = userRef.collection('assessmentAttempts').doc(attemptId);
    const sessionRef = db.collection('live_proctor_sessions').doc(attemptId);
    const resultRef = userRef.collection('results').doc(attemptId);
    const submittedEventRef = attemptRef.collection('integrityEvents').doc(randomUUID());
    const responseRecord = await db.runTransaction(async (transaction) => {
      const [attemptSnapshot, sessionSnapshot] = await Promise.all([
        transaction.get(attemptRef),
        transaction.get(sessionRef),
      ]);
      if (!attemptSnapshot.exists) throw new Error('ASSESSMENT_ATTEMPT_NOT_FOUND');
      const attempt = attemptSnapshot.data()!;
      if (attempt.status === 'submitted') {
        const savedResult = await transaction.get(resultRef);
        if (!savedResult.exists) throw new Error('ASSESSMENT_RESULT_MISSING');
        return savedResult.data();
      }
      if (attempt.status !== 'in_progress') throw new Error('ASSESSMENT_ATTEMPT_INVALID');
      if (!sessionSnapshot.exists
        || sessionSnapshot.data()?.status !== 'active'
        || sessionSnapshot.data()?.studentUid !== decoded.uid) {
        throw new Error('ASSESSMENT_PROCTOR_REQUIRED');
      }
      if (!Array.isArray(attempt.questionKeys) || !attempt.questionKeys.length) {
        throw new Error('ASSESSMENT_ATTEMPT_INVALID');
      }
      if (Date.now() > attempt.expiresAt) throw new Error('ASSESSMENT_ATTEMPT_EXPIRED');

      const answersById = new Map<string, number>();
      for (const answer of submittedAnswers) {
        if (!answer
          || typeof answer.questionId !== 'string'
          || !Number.isInteger(answer.selectedOption)
          || answersById.has(answer.questionId)) {
          throw new Error('ASSESSMENT_ANSWERS_INVALID');
        }
        answersById.set(answer.questionId, answer.selectedOption);
      }
      if (answersById.size !== attempt.questionKeys.length
        || attempt.questionKeys.some((question: { questionId: string }) => !answersById.has(question.questionId))) {
        throw new Error('ASSESSMENT_ANSWERS_INVALID');
      }

      let correctCount = 0;
      const userAnswers = attempt.questionKeys.map((question: {
        questionId: string;
        correctIndex: number;
        optionCount: number;
        topicTag: string;
      }) => {
        const selectedOption = answersById.get(question.questionId)!;
        if (selectedOption < -1 || selectedOption >= question.optionCount) {
          throw new Error('ASSESSMENT_ANSWERS_INVALID');
        }
        const isCorrect = selectedOption === question.correctIndex;
        if (isCorrect) correctCount++;
        return { questionId: question.questionId, selectedOption, isCorrect };
      });
      const totalQuestions = attempt.questionKeys.length;
      const percentage = Math.round((correctCount / totalQuestions) * 100);
      const result = {
        id: attemptId,
        courseId: attempt.courseId,
        courseName: attempt.courseName,
        courseCode: attempt.courseCode,
        ...(typeof attempt.stageId === 'number' ? { stageId: attempt.stageId } : {}),
        ...(typeof attempt.stageTitle === 'string' ? { stageTitle: attempt.stageTitle } : {}),
        type: attempt.type,
        score: correctCount,
        totalQuestions,
        percentage,
        passed: (correctCount / totalQuestions) >= 0.7,
        timestamp: Date.now(),
        verificationVersion: 1,
        userAnswers,
      };
      const submittedAt = Date.now();
      if (attempt.rewriteOf && result.passed) {
        await transaction.get(userRef);
      }
      transaction.create(resultRef, { ...result, userId: decoded.uid });
      transaction.update(attemptRef, {
        status: 'submitted',
        submittedAt,
        verifiedResult: result,
        integrityReviewStatus: 'not_requested',
        integrityReviewDeadlineAt: submittedAt + INTEGRITY_REVIEW_WINDOW_MS,
        integrityEventCount: (attempt.integrityEventCount || 0) + 1,
      });
      if (attempt.rewriteOf && result.passed) {
        transaction.update(userRef, { pendingMalpracticeRewrite: FieldValue.delete() });
      }
      transaction.create(submittedEventRef, {
        uid: decoded.uid,
        attemptId,
        type: 'attempt_submitted',
        source: 'server',
        receivedAt: submittedAt,
        expiresAt: submittedAt + INTEGRITY_EVENT_RETENTION_MS,
      });
      return result;
    });

    try {
      await endLiveProctorSessionForAttempt(db, attemptId);
    } catch (cleanupError) {
      console.error(`Assessment ${attemptId} was submitted, but its live-proctor session could not be closed:`, cleanupError);
    }
    res.status(200).json(responseRecord);
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to submit the assessment.' });
      return;
    }
    if (error instanceof Error) {
      const errors: Record<string, { status: number; message: string }> = {
        ASSESSMENT_ATTEMPT_NOT_FOUND: { status: 404, message: 'This assessment attempt was not found.' },
        ASSESSMENT_ATTEMPT_INVALID: { status: 400, message: 'This assessment attempt is invalid.' },
        ASSESSMENT_ATTEMPT_EXPIRED: { status: 410, message: 'This assessment attempt expired. Start a new attempt to try again.' },
        ASSESSMENT_PROCTOR_REQUIRED: { status: 409, message: 'A live proctor must be connected before this assessment can be submitted. Reconnect with a proctor and try again.' },
        ASSESSMENT_ANSWERS_INVALID: { status: 400, message: 'The submitted answers do not match this assessment.' },
        ASSESSMENT_RESULT_MISSING: { status: 500, message: 'The saved assessment result could not be retrieved. Contact support before starting another attempt.' },
      };
      const knownError = errors[error.message];
      if (knownError) {
        res.status(knownError.status).json({ error: knownError.message });
        return;
      }
    }
    console.error('Could not submit the assessment:', error);
    res.status(500).json({ error: 'The assessment could not be submitted. Please try again.' });
  }
});

const browserIntegrityEventTypes = new Set([
  'tab_hidden',
  'tab_visible',
  'window_blur',
  'window_focus',
  'copy',
  'cut',
  'paste',
  'fullscreen_entered',
  'fullscreen_exited',
  'connection_lost',
  'connection_restored',
  'answer_changed',
  'camera_stopped',
  'microphone_stopped',
  'screen_share_stopped',
  'camera_muted',
  'microphone_muted',
  'screen_share_paused',
  'camera_signal_restored',
  'microphone_signal_restored',
  'screen_share_resumed',
  'face_not_detected',
  'multiple_faces_detected',
  'face_presence_restored',
  'camera_permission_denied',
  'camera_permission_restored',
  'microphone_permission_denied',
  'microphone_permission_restored',
]);

app.post('/api/assessments/:attemptId/integrity-events', assessmentIntegrityEventRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in to record assessment activity.' });
      return;
    }

    const attemptId = req.params.attemptId;
    const events = req.body?.events;
    if (!/^[0-9a-f-]{36}$/i.test(attemptId)
      || !Array.isArray(events)
      || events.length < 1
      || events.length > 20
      || events.some((event: { id?: unknown; type?: unknown }) => (
        typeof event?.id !== 'string'
        || !/^[0-9a-f-]{36}$/i.test(event.id)
        || typeof event.type !== 'string'
        || !browserIntegrityEventTypes.has(event.type)
      ))
      || new Set(events.map((event: { id: string }) => event.id)).size !== events.length) {
      res.status(400).json({ error: 'The activity update is invalid.' });
      return;
    }

    const db = getFirebaseAdminFirestore();
    const attemptRef = db.collection('users').doc(decoded.uid)
      .collection('assessmentAttempts').doc(attemptId);
    const eventRefs = events.map((event: { id: string }) => (
      attemptRef.collection('integrityEvents').doc(event.id)
    ));
    await db.runTransaction(async (transaction) => {
      const attemptSnapshot = await transaction.get(attemptRef);
      if (!attemptSnapshot.exists || attemptSnapshot.data()?.uid !== decoded.uid) {
        throw new Error('INTEGRITY_ATTEMPT_NOT_FOUND');
      }
      const attempt = attemptSnapshot.data()!;
      if (attempt.status !== 'in_progress') throw new Error('INTEGRITY_ATTEMPT_NOT_ACTIVE');
      if (Date.now() > attempt.expiresAt) throw new Error('INTEGRITY_ATTEMPT_EXPIRED');
      const eventCount = Number.isInteger(attempt.integrityEventCount) ? attempt.integrityEventCount : 0;
      if (eventCount + events.length + 1 > MAX_INTEGRITY_EVENTS_PER_ATTEMPT) {
        throw new Error('INTEGRITY_EVENT_LIMIT_REACHED');
      }

      const receivedAt = Date.now();
      events.forEach((event: { id: string; type: string }, index: number) => {
        transaction.create(eventRefs[index], {
          uid: decoded.uid,
          attemptId,
          type: event.type,
          source: 'browser_signal',
          receivedAt,
          expiresAt: receivedAt + INTEGRITY_EVENT_RETENTION_MS,
        });
      });
      transaction.update(attemptRef, { integrityEventCount: eventCount + events.length });
    });
    res.status(201).json({ saved: events.length });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to record assessment activity.' });
      return;
    }
    if (error instanceof Error) {
      const errors: Record<string, { status: number; message: string }> = {
        INTEGRITY_ATTEMPT_NOT_FOUND: { status: 404, message: 'This assessment attempt was not found.' },
        INTEGRITY_ATTEMPT_NOT_ACTIVE: { status: 409, message: 'This assessment attempt is no longer active.' },
        INTEGRITY_ATTEMPT_EXPIRED: { status: 410, message: 'This assessment attempt has expired.' },
        INTEGRITY_EVENT_LIMIT_REACHED: { status: 429, message: 'The activity record limit for this attempt was reached.' },
      };
      const knownError = errors[error.message];
      if (knownError) {
        res.status(knownError.status).json({ error: knownError.message });
        return;
      }
    }
    console.error('Could not record assessment integrity events:', error);
    res.status(500).json({ error: 'Assessment activity could not be recorded.' });
  }
});

app.get('/api/assessments/:attemptId/integrity', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in to view your assessment activity record.' });
      return;
    }
    const attemptId = req.params.attemptId;
    if (!/^[0-9a-f-]{36}$/i.test(attemptId)) {
      res.status(400).json({ error: 'Select a valid assessment attempt.' });
      return;
    }

    const db = getFirebaseAdminFirestore();
    const attemptRef = db.collection('users').doc(decoded.uid)
      .collection('assessmentAttempts').doc(attemptId);
    const attemptSnapshot = await attemptRef.get();
    if (!attemptSnapshot.exists) {
      res.status(404).json({ error: 'This assessment attempt was not found.' });
      return;
    }
    const attempt = attemptSnapshot.data()!;
    if (attempt.uid !== decoded.uid) {
      res.status(403).json({ error: 'You do not have access to this assessment record.' });
      return;
    }

    const [eventsSnapshot, reviewSnapshot] = await Promise.all([
      attemptRef.collection('integrityEvents').orderBy('receivedAt', 'asc').limit(200).get(),
      db.collection('assessment_integrity_reviews').doc(attemptId).get(),
    ]);
    const review = reviewSnapshot.exists ? reviewSnapshot.data()! : null;
    res.json({
      confirmedIncidentCount: Number(attempt.warningCount ?? attempt.confirmedIncidentCount ?? 0),
      malpracticeTagged: attempt.malpracticeTagged === true,
      events: eventsSnapshot.docs.map((event) => ({
        id: event.id,
        type: event.data().type,
        source: event.data().source,
        receivedAt: event.data().receivedAt,
        ...(typeof event.data().warningNumber === 'number' ? { warningNumber: event.data().warningNumber } : {}),
        ...(typeof event.data().note === 'string' ? { note: event.data().note } : {}),
        ...(typeof event.data().languageCode === 'string' ? { languageCode: event.data().languageCode } : {}),
        ...(event.data().monitoringMode === 'monitored' || event.data().monitoringMode === 'standard'
          ? { monitoringMode: event.data().monitoringMode }
          : {}),
      })),
      review: review ? {
        status: review.status,
        reason: review.reason,
        requestedAt: review.requestedAt,
        studentName: review.studentName,
        studentEmail: review.studentEmail,
        ...(review.decision ? { decision: review.decision } : {}),
        ...(review.decisionNotes ? { decisionNotes: review.decisionNotes } : {}),
        ...(review.reviewedAt ? { reviewedAt: review.reviewedAt } : {}),
        ...(review.reviewedBy ? { reviewedBy: review.reviewedBy } : {}),
        ...(review.appealStatus ? { appealStatus: review.appealStatus } : {}),
        ...(review.appealReason ? { appealReason: review.appealReason } : {}),
        ...(review.appealRequestedAt ? { appealRequestedAt: review.appealRequestedAt } : {}),
        ...(review.appealDecision ? { appealDecision: review.appealDecision } : {}),
        ...(review.appealDecisionNotes ? { appealDecisionNotes: review.appealDecisionNotes } : {}),
        ...(review.appealReviewedAt ? { appealReviewedAt: review.appealReviewedAt } : {}),
      } : null,
      reviewDeadlineAt: typeof attempt.integrityReviewDeadlineAt === 'number'
        ? attempt.integrityReviewDeadlineAt
        : null,
      appealDeadlineAt: review && typeof review.reviewedAt === 'number'
        ? review.reviewedAt + INTEGRITY_REVIEW_WINDOW_MS
        : null,
    });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to view assessment activity.' });
      return;
    }
    console.error('Could not load assessment integrity details:', error);
    res.status(500).json({ error: 'Assessment integrity details could not be loaded.' });
  }
});

app.post('/api/assessments/:attemptId/integrity-review-requests', assessmentIntegrityReviewRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in to request a human assessment review.' });
      return;
    }
    const attemptId = req.params.attemptId;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!/^[0-9a-f-]{36}$/i.test(attemptId) || reason.length < 20 || reason.length > 2000) {
      res.status(400).json({ error: 'Provide a review explanation between 20 and 2,000 characters.' });
      return;
    }

    const db = getFirebaseAdminFirestore();
    const attemptRef = db.collection('users').doc(decoded.uid)
      .collection('assessmentAttempts').doc(attemptId);
    const caseRef = db.collection('assessment_integrity_reviews').doc(attemptId);
    const [account, profileSnapshot, attemptSnapshot, existingCase] = await Promise.all([
      getFirebaseAdminAuth().getUser(decoded.uid),
      db.collection('users').doc(decoded.uid).get(),
      attemptRef.get(),
      caseRef.get(),
    ]);
    if (!attemptSnapshot.exists) {
      res.status(404).json({ error: 'This assessment attempt was not found.' });
      return;
    }
    const attempt = attemptSnapshot.data()!;
    if (attempt.uid !== decoded.uid) {
      res.status(403).json({ error: 'You do not have access to this assessment attempt.' });
      return;
    }
    if (attempt.status !== 'submitted'
      || typeof attempt.integrityReviewDeadlineAt !== 'number'
      || Date.now() > attempt.integrityReviewDeadlineAt) {
      res.status(409).json({ error: 'Human review requests are available for 14 days after a submitted attempt.' });
      return;
    }
    if (existingCase.exists) {
      res.status(409).json({ error: 'A human review request has already been submitted for this attempt.' });
      return;
    }

    const requestedAt = Date.now();
    const profileName = profileSnapshot.data()?.displayName;
    const studentName = (account.displayName || (typeof profileName === 'string' ? profileName : '')).trim() || 'Student';
    const studentEmail = account.email || '';
    const review = {
      attemptId,
      uid: decoded.uid,
      courseName: attempt.courseName,
      type: attempt.type,
      stageTitle: attempt.stageTitle,
      reason,
      requestedAt,
      status: 'requested',
      studentName,
      studentEmail,
      expiresAt: requestedAt + INTEGRITY_EVENT_RETENTION_MS,
    };
    await db.runTransaction(async (transaction) => {
      const [currentAttempt, currentCase] = await Promise.all([
        transaction.get(attemptRef),
        transaction.get(caseRef),
      ]);
      if (!currentAttempt.exists || currentAttempt.data()?.status !== 'submitted') {
        throw new Error('INTEGRITY_REVIEW_ATTEMPT_NOT_SUBMITTED');
      }
      if (currentCase.exists) throw new Error('INTEGRITY_REVIEW_ALREADY_EXISTS');
      const deadlineAt = currentAttempt.data()?.integrityReviewDeadlineAt;
      if (typeof deadlineAt !== 'number' || Date.now() > deadlineAt) {
        throw new Error('INTEGRITY_REVIEW_WINDOW_CLOSED');
      }
      transaction.create(caseRef, review);
      transaction.update(attemptRef, { integrityReviewStatus: 'requested' });
    });
    res.status(201).json({
      review: {
        status: review.status,
        reason: review.reason,
        requestedAt: review.requestedAt,
        studentName: review.studentName,
        studentEmail: review.studentEmail,
      },
    });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to request a human review.' });
      return;
    }
    if (error instanceof Error) {
      const errors: Record<string, { status: number; message: string }> = {
        INTEGRITY_REVIEW_ATTEMPT_NOT_SUBMITTED: { status: 409, message: 'Submit the assessment before requesting a review.' },
        INTEGRITY_REVIEW_ALREADY_EXISTS: { status: 409, message: 'A human review request already exists for this attempt.' },
        INTEGRITY_REVIEW_WINDOW_CLOSED: { status: 409, message: 'The 14-day period to request a human review has ended.' },
      };
      const knownError = errors[error.message];
      if (knownError) {
        res.status(knownError.status).json({ error: knownError.message });
        return;
      }
    }
    console.error('Could not create assessment integrity review request:', error);
    res.status(500).json({ error: 'Your human review request could not be submitted.' });
  }
});

app.post('/api/assessments/:attemptId/integrity-review-appeals', assessmentIntegrityReviewRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in to appeal a human assessment review.' });
      return;
    }
    const attemptId = req.params.attemptId;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (!/^[0-9a-f-]{36}$/i.test(attemptId) || reason.length < 20 || reason.length > 2000) {
      res.status(400).json({ error: 'Provide an appeal explanation between 20 and 2,000 characters.' });
      return;
    }

    const db = getFirebaseAdminFirestore();
    const attemptRef = db.collection('users').doc(decoded.uid)
      .collection('assessmentAttempts').doc(attemptId);
    const caseRef = db.collection('assessment_integrity_reviews').doc(attemptId);
    const requestedAt = Date.now();
    await db.runTransaction(async (transaction) => {
      const [attemptSnapshot, caseSnapshot] = await Promise.all([
        transaction.get(attemptRef),
        transaction.get(caseRef),
      ]);
      if (!attemptSnapshot.exists || attemptSnapshot.data()?.uid !== decoded.uid) {
        throw new Error('INTEGRITY_APPEAL_ATTEMPT_NOT_FOUND');
      }
      if (!caseSnapshot.exists || caseSnapshot.data()?.status !== 'reviewed') {
        throw new Error('INTEGRITY_APPEAL_REVIEW_NOT_COMPLETE');
      }
      const review = caseSnapshot.data()!;
      if (review.appealStatus) throw new Error('INTEGRITY_APPEAL_ALREADY_EXISTS');
      if (typeof review.reviewedAt !== 'number'
        || requestedAt > review.reviewedAt + INTEGRITY_REVIEW_WINDOW_MS) {
        throw new Error('INTEGRITY_APPEAL_WINDOW_CLOSED');
      }
      transaction.update(caseRef, {
        appealStatus: 'requested',
        appealReason: reason,
        appealRequestedAt: requestedAt,
      });
      transaction.update(attemptRef, { integrityReviewStatus: 'appeal_requested' });
    });
    res.status(201).json({
      appeal: {
        status: 'requested',
        reason,
        requestedAt,
      },
    });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to appeal this review.' });
      return;
    }
    if (error instanceof Error) {
      const errors: Record<string, { status: number; message: string }> = {
        INTEGRITY_APPEAL_ATTEMPT_NOT_FOUND: { status: 404, message: 'This assessment attempt could not be found.' },
        INTEGRITY_APPEAL_REVIEW_NOT_COMPLETE: { status: 409, message: 'Wait until the first human review is complete before appealing.' },
        INTEGRITY_APPEAL_ALREADY_EXISTS: { status: 409, message: 'Only one appeal is available for this human review.' },
        INTEGRITY_APPEAL_WINDOW_CLOSED: { status: 409, message: 'The 14-day period to appeal this human review has ended.' },
      };
      const knownError = errors[error.message];
      if (knownError) {
        res.status(knownError.status).json({ error: knownError.message });
        return;
      }
    }
    console.error('Could not create assessment integrity appeal:', error);
    res.status(500).json({ error: 'Your appeal could not be submitted.' });
  }
});

app.get('/api/assessment-integrity/reviews', projectReviewRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in with an authorized reviewer account.' });
      return;
    }
    if (!isProjectReviewer(await getAccountRole(decoded.uid))) {
      res.status(403).json({ error: 'Only administrators and the CEO & Founder can review integrity requests.' });
      return;
    }
    const reviewCollection = getFirebaseAdminFirestore().collection('assessment_integrity_reviews');
    const [reviewSnapshot, appealSnapshot] = await Promise.all([
      reviewCollection.where('status', '==', 'requested').limit(100).get(),
      reviewCollection.where('appealStatus', '==', 'requested').limit(100).get(),
    ]);
    const reviewCases = reviewSnapshot.docs.map((document) => {
      const data = document.data();
      return {
        ...data,
        attemptId: document.id,
        requestedAt: Number(data.requestedAt),
        queuePhase: 'review' as const,
      };
    });
    const appealCases = appealSnapshot.docs.map((document) => {
      const data = document.data();
      return {
        ...data,
        reason: data.appealReason,
        requestedAt: Number(data.appealRequestedAt),
        attemptId: document.id,
        queuePhase: 'appeal' as const,
      };
    });
    const reviews = [...reviewCases, ...appealCases]
      .sort((first, second) => second.requestedAt - first.requestedAt);
    res.json({ reviews });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to review integrity requests.' });
      return;
    }
    console.error('Could not load assessment integrity review requests:', error);
    res.status(500).json({ error: 'Assessment integrity review requests could not be loaded.' });
  }
});

app.get('/api/assessment-integrity/reviews/:attemptId', projectReviewRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in with an authorized reviewer account.' });
      return;
    }
    if (!isProjectReviewer(await getAccountRole(decoded.uid))) {
      res.status(403).json({ error: 'Only administrators and the CEO & Founder can review integrity requests.' });
      return;
    }
    const attemptId = req.params.attemptId;
    if (!/^[0-9a-f-]{36}$/i.test(attemptId)) {
      res.status(400).json({ error: 'Select a valid assessment attempt.' });
      return;
    }
    const db = getFirebaseAdminFirestore();
    const caseSnapshot = await db.collection('assessment_integrity_reviews').doc(attemptId).get();
    if (!caseSnapshot.exists) {
      res.status(404).json({ error: 'This human review request was not found.' });
      return;
    }
    const review = caseSnapshot.data()!;
    const attemptRef = db.collection('users').doc(review.uid)
      .collection('assessmentAttempts').doc(attemptId);
    const [attemptSnapshot, eventsSnapshot] = await Promise.all([
      attemptRef.get(),
      attemptRef.collection('integrityEvents').orderBy('receivedAt', 'asc').limit(200).get(),
    ]);
    const attempt = attemptSnapshot.data() || {};
    res.json({
      confirmedIncidentCount: Number(attempt.warningCount ?? attempt.confirmedIncidentCount ?? 0),
      malpracticeTagged: attempt.malpracticeTagged === true,
      events: eventsSnapshot.docs.map((event) => ({
        id: event.id,
        type: event.data().type,
        source: event.data().source,
        receivedAt: event.data().receivedAt,
        ...(typeof event.data().warningNumber === 'number' ? { warningNumber: event.data().warningNumber } : {}),
        ...(typeof event.data().note === 'string' ? { note: event.data().note } : {}),
        ...(typeof event.data().languageCode === 'string' ? { languageCode: event.data().languageCode } : {}),
        ...(event.data().monitoringMode === 'monitored' || event.data().monitoringMode === 'standard'
          ? { monitoringMode: event.data().monitoringMode }
          : {}),
      })),
      review: {
        status: review.status,
        reason: review.reason,
        requestedAt: review.requestedAt,
        studentName: review.studentName,
        studentEmail: review.studentEmail,
        ...(review.decision ? { decision: review.decision } : {}),
        ...(review.decisionNotes ? { decisionNotes: review.decisionNotes } : {}),
        ...(review.reviewedAt ? { reviewedAt: review.reviewedAt } : {}),
        ...(review.reviewedBy ? { reviewedBy: review.reviewedBy } : {}),
        ...(review.appealStatus ? { appealStatus: review.appealStatus } : {}),
        ...(review.appealReason ? { appealReason: review.appealReason } : {}),
        ...(review.appealRequestedAt ? { appealRequestedAt: review.appealRequestedAt } : {}),
        ...(review.appealDecision ? { appealDecision: review.appealDecision } : {}),
        ...(review.appealDecisionNotes ? { appealDecisionNotes: review.appealDecisionNotes } : {}),
        ...(review.appealReviewedAt ? { appealReviewedAt: review.appealReviewedAt } : {}),
      },
      reviewDeadlineAt: null,
      appealDeadlineAt: typeof review.reviewedAt === 'number'
        ? review.reviewedAt + INTEGRITY_REVIEW_WINDOW_MS
        : null,
    });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to load review details.' });
      return;
    }
    console.error('Could not load assessment integrity review details:', error);
    res.status(500).json({ error: 'Assessment integrity review details could not be loaded.' });
  }
});

app.put('/api/assessment-integrity/reviews/:attemptId', projectReviewRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in with an authorized reviewer account.' });
      return;
    }
    if (!isProjectReviewer(await getAccountRole(decoded.uid))) {
      res.status(403).json({ error: 'Only administrators and the CEO & Founder can review integrity requests.' });
      return;
    }
    const attemptId = req.params.attemptId;
    const phase = req.body?.phase === 'appeal' ? 'appeal' : 'review';
    const decision = req.body?.decision;
    const decisionNotes = typeof req.body?.decisionNotes === 'string' ? req.body.decisionNotes.trim() : '';
    if (!/^[0-9a-f-]{36}$/i.test(attemptId)
      || !['no_concern', 'follow_up'].includes(decision)
      || decisionNotes.length < 10
      || decisionNotes.length > 2000) {
      res.status(400).json({ error: 'Select a human review outcome and provide 10–2,000 characters of reviewer notes.' });
      return;
    }

    const db = getFirebaseAdminFirestore();
    const caseRef = db.collection('assessment_integrity_reviews').doc(attemptId);
    const queueSnapshot = await caseRef.get();
    if (!queueSnapshot.exists) {
      res.status(404).json({ error: 'This human review request was not found.' });
      return;
    }
    const attemptRef = db.collection('users').doc(queueSnapshot.data()?.uid)
      .collection('assessmentAttempts').doc(attemptId);
    const reviewedAt = Date.now();
    await db.runTransaction(async (transaction) => {
      const [caseSnapshot, attemptSnapshot] = await Promise.all([
        transaction.get(caseRef),
        transaction.get(attemptRef),
      ]);
      if (!caseSnapshot.exists) throw new Error('INTEGRITY_REVIEW_NOT_PENDING');
      if (!attemptSnapshot.exists) throw new Error('INTEGRITY_REVIEW_ATTEMPT_NOT_FOUND');
      const currentCase = caseSnapshot.data()!;
      if (phase === 'appeal') {
        if (currentCase.status !== 'reviewed' || currentCase.appealStatus !== 'requested') {
          throw new Error('INTEGRITY_APPEAL_NOT_PENDING');
        }
        if (currentCase.reviewedBy === decoded.uid) {
          throw new Error('INTEGRITY_APPEAL_REVIEWER_CONFLICT');
        }
        transaction.update(caseRef, {
          appealStatus: 'reviewed',
          appealDecision: decision,
          appealDecisionNotes: decisionNotes,
          appealReviewedAt: reviewedAt,
          appealReviewedBy: decoded.uid,
        });
        transaction.update(attemptRef, { integrityReviewStatus: 'appeal_reviewed' });
      } else {
        if (currentCase.status !== 'requested') {
          throw new Error('INTEGRITY_REVIEW_NOT_PENDING');
        }
        transaction.update(caseRef, {
          status: 'reviewed',
          decision,
          decisionNotes,
          reviewedAt,
          reviewedBy: decoded.uid,
        });
        transaction.update(attemptRef, { integrityReviewStatus: 'reviewed' });
      }
    });
    res.json({ saved: true });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to save the human review.' });
      return;
    }
    if (error instanceof Error && error.message === 'INTEGRITY_REVIEW_NOT_PENDING') {
      res.status(409).json({ error: 'This human review request has already been completed.' });
      return;
    }
    if (error instanceof Error && error.message === 'INTEGRITY_REVIEW_ATTEMPT_NOT_FOUND') {
      res.status(404).json({ error: 'The associated assessment attempt was not found.' });
      return;
    }
    if (error instanceof Error && error.message === 'INTEGRITY_APPEAL_NOT_PENDING') {
      res.status(409).json({ error: 'This appeal has already been completed or is not available.' });
      return;
    }
    if (error instanceof Error && error.message === 'INTEGRITY_APPEAL_REVIEWER_CONFLICT') {
      res.status(403).json({ error: 'A different authorized reviewer must handle this appeal.' });
      return;
    }
    console.error('Could not save assessment integrity review:', error);
    res.status(500).json({ error: 'The human review could not be saved.' });
  }
});

app.get('/api/projects/submissions', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in to view your project submissions.' });
      return;
    }

    const snapshot = await getFirebaseAdminFirestore()
      .collection('project_submissions')
      .where('uid', '==', decoded.uid)
      .orderBy('createdAt', 'desc')
      .limit(100)
      .get();
    const submissions = snapshot.docs
      .map((document) => serializeProjectSubmission(document.id, document.data()))
    res.json({ submissions });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to view your project submissions.' });
      return;
    }
    console.error('Could not load the signed-in learner project submissions:', error);
    res.status(500).json({ error: 'Project submissions could not be loaded.' });
  }
});

app.post('/api/projects/submissions', projectSubmissionRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in before submitting a project.' });
      return;
    }

    const submissionId = typeof req.body?.id === 'string' ? req.body.id : '';
    const courseId = typeof req.body?.courseId === 'string' ? req.body.courseId : '';
    const stageId = req.body?.stageId;
    const projectUrl = typeof req.body?.projectUrl === 'string' ? req.body.projectUrl.trim() : '';
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    const course = COURSES.find((candidate) => candidate.id === courseId);
    const project = getCourseProject(courseId);
    const stages = getStagesForCourse(courseId);
    const stageIndex = stages.findIndex((stage) => stage.id === stageId);
    if (!/^[0-9a-f-]{36}$/i.test(submissionId) || !course || !project || stageIndex < 0) {
      res.status(400).json({ error: 'Select a valid course project and submission ID.' });
      return;
    }
    let parsedProjectUrl: URL;
    try {
      parsedProjectUrl = new URL(projectUrl);
    } catch {
      res.status(400).json({ error: 'Provide a valid public HTTPS project link no longer than 2,048 characters.' });
      return;
    }
    if (projectUrl.length > 2048
      || parsedProjectUrl.protocol !== 'https:'
      || parsedProjectUrl.username.length > 0
      || parsedProjectUrl.password.length > 0) {
      res.status(400).json({ error: 'Provide a valid public HTTPS project link no longer than 2,048 characters.' });
      return;
    }
    if (notes.length > 2000) {
      res.status(400).json({ error: 'Project notes must be 2,000 characters or fewer.' });
      return;
    }

    const auth = getFirebaseAdminAuth();
    const [account, profileSnapshot] = await Promise.all([
      auth.getUser(decoded.uid),
      getFirebaseAdminFirestore().collection('users').doc(decoded.uid).get(),
    ]);
    const submission = {
      uid: decoded.uid,
      studentName: (account.displayName || profileSnapshot.data()?.displayName || '').trim() || 'Student',
      studentEmail: account.email || '',
      courseId,
      courseName: course.name,
      stageId: stages[stageIndex].id,
      projectTitle: project.title,
      projectUrl,
      notes,
      status: 'submitted',
      createdAt: Date.now(),
    };
    const submissionRef = getFirebaseAdminFirestore().collection('project_submissions').doc(submissionId);
    await submissionRef.create(submission);
    res.status(201).json({
      submission: serializeProjectSubmission(submissionId, submission),
    });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again before submitting a project.' });
      return;
    }
    console.error('Could not create the project submission:', error);
    res.status(500).json({ error: 'The project submission could not be saved.' });
  }
});

app.get('/api/projects/reviews', projectReviewRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in with an authorized reviewer account.' });
      return;
    }
    const role = await getAccountRole(decoded.uid);
    if (!isProjectReviewer(role)) {
      res.status(403).json({ error: 'Only administrators and the CEO & Founder can review project submissions.' });
      return;
    }

    const snapshot = await getFirebaseAdminFirestore()
      .collection('project_submissions')
      .orderBy('createdAt', 'desc')
      .limit(200)
      .get();
    res.json({
      submissions: snapshot.docs.map((document) => (
        serializeProjectSubmission(document.id, document.data())
      )),
    });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to review project submissions.' });
      return;
    }
    console.error('Could not load project submissions for review:', error);
    res.status(500).json({ error: 'Project submissions could not be loaded for review.' });
  }
});

app.put('/api/projects/submissions/:submissionId/review', projectReviewRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in with an authorized reviewer account.' });
      return;
    }
    const role = await getAccountRole(decoded.uid);
    if (!isProjectReviewer(role)) {
      res.status(403).json({ error: 'Only administrators and the CEO & Founder can review project submissions.' });
      return;
    }

    const submissionId = req.params.submissionId;
    const scores = req.body?.scores;
    const feedback = typeof req.body?.feedback === 'string' ? req.body.feedback.trim() : '';
    const status = req.body?.status;
    if (!/^[0-9a-f-]{36}$/i.test(submissionId)
      || !scores
      || typeof scores !== 'object'
      || Array.isArray(scores)
      || !['reviewed', 'revision_requested'].includes(status)
      || feedback.length === 0
      || feedback.length > 3000) {
      res.status(400).json({ error: 'Enter rubric scores, feedback, and a valid review outcome.' });
      return;
    }
    const rubricIds = COURSE_PROJECT_RUBRIC.map((criterion) => criterion.id);
    const scoreKeys = Object.keys(scores);
    if (scoreKeys.length !== rubricIds.length
      || rubricIds.some((id) => !scoreKeys.includes(id)
        || !Number.isInteger(scores[id])
        || scores[id] < 0
        || scores[id] > 100)) {
      res.status(400).json({ error: 'Score every rubric criterion with a whole-number value from 0 to 100.' });
      return;
    }

    const db = getFirebaseAdminFirestore();
    const submissionRef = db.collection('project_submissions').doc(submissionId);
    const submissionSnapshot = await submissionRef.get();
    if (!submissionSnapshot.exists) {
      res.status(404).json({ error: 'This project submission was not found.' });
      return;
    }
    const submission = submissionSnapshot.data()!;
    const project = getCourseProject(submission.courseId);
    if (!project || submission.projectTitle !== project.title) {
      res.status(409).json({ error: 'This submission does not match a current course project.' });
      return;
    }
    const weightedScore = COURSE_PROJECT_RUBRIC.reduce(
      (total, criterion) => total + scores[criterion.id] * criterion.weight / 100,
      0,
    );
    const update = {
      scores,
      weightedScore: Math.round(weightedScore * 10) / 10,
      feedback,
      status,
      reviewedAt: Date.now(),
      reviewedBy: decoded.uid,
    };
    await submissionRef.update(update);
    res.json({
      submission: serializeProjectSubmission(submissionId, { ...submission, ...update }),
    });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again before saving this review.' });
      return;
    }
    console.error('Could not save the project review:', error);
    res.status(500).json({ error: 'The project review could not be saved.' });
  }
});

app.post('/api/certificates/issue', certificateIssueRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const decoded = await verifyBearerToken(req.get('authorization'));
    if (!decoded) {
      res.status(401).json({ error: 'Sign in to request a completion certificate.' });
      return;
    }
    const courseId = typeof req.body?.courseId === 'string' ? req.body.courseId : '';
    const course = COURSES.find((candidate) => candidate.id === courseId);
    if (!course) {
      res.status(400).json({ error: 'Select a valid course for certificate issuance.' });
      return;
    }

    const db = getFirebaseAdminFirestore();
    const results = await loadServerVerifiedAssessmentResults(db, decoded.uid, courseId);
    const stages = getStagesForCourse(courseId);
    const missingStage = stages.find((stage) => {
      const questions = generateStageAssessment(courseId, stage);
      return !results.some((record) => (
        record.type === 'stage_test'
        && record.stageId === stage.id
        && isVerifiedPassingAssessment(record, courseId, 'stage_test', questions)
      ));
    });
    if (missingStage) {
      res.status(403).json({ error: `Pass Stage ${missingStage.id} assessment with at least 70% while signed in so it can be verified for your certificate.` });
      return;
    }

    const graduationQuestions = generateGraduationAssessment(courseId, stages);
    const passedGraduation = results.some((record) => (
      record.type === 'graduation_exam'
      && isVerifiedPassingAssessment(record, courseId, 'graduation_exam', graduationQuestions)
    ));
    if (!passedGraduation) {
      res.status(403).json({ error: 'Pass the course final exam with at least 70% while signed in so it can be verified for your certificate.' });
      return;
    }

    const account = await getFirebaseAdminAuth().getUser(decoded.uid);
    const dbKey = `${decoded.uid}_${courseId}`;
    const indexRef = db.collection('course_certificate_indexes').doc(dbKey);
    const certificateId = `KTA-${randomUUID().replace(/-/g, '').toUpperCase()}`;
    const certificateRef = db.collection('course_certificates').doc(certificateId);
    const issuedAt = new Date().toISOString();
    const certificateRecord = {
      credentialId: certificateId,
      uid: decoded.uid,
      studentName: (account.displayName || '').trim() || 'KielTech Academy learner',
      courseId: course.id,
      courseName: course.name,
      courseCode: course.courseCode,
      issuedAt,
      status: 'valid',
      assessmentStandard: 'All stage assessments and the final exam passed at 70% or higher.',
    };

    const certificate = await db.runTransaction(async (transaction) => {
      const existingIndex = await transaction.get(indexRef);
      if (existingIndex.exists) {
        const existingId = existingIndex.data()?.credentialId;
        if (typeof existingId !== 'string') throw new Error('CERTIFICATE_INDEX_INVALID');
        const existingRef = db.collection('course_certificates').doc(existingId);
        const existing = await transaction.get(existingRef);
        if (!existing.exists || existing.data()?.status !== 'valid') {
          throw new Error('CERTIFICATE_RECORD_INVALID');
        }
        return existing.data();
      }

      transaction.create(certificateRef, certificateRecord);
      transaction.create(indexRef, { credentialId: certificateId, uid: decoded.uid, courseId });
      return certificateRecord;
    });

    res.status(200).json({
      credentialId: certificate?.credentialId,
      studentName: certificate?.studentName,
      courseId: certificate?.courseId,
      courseName: certificate?.courseName,
      courseCode: certificate?.courseCode,
      issuedAt: certificate?.issuedAt,
      verificationUrl: `${(process.env.PUBLIC_APP_URL || process.env.AUTH_CONTINUE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '')}/verify-certificate/${certificate?.credentialId}`,
    });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to request your certificate.' });
      return;
    }
    if (error instanceof Error && ['CERTIFICATE_INDEX_INVALID', 'CERTIFICATE_RECORD_INVALID'].includes(error.message)) {
      console.error('Certificate records are inconsistent:', error.message);
      res.status(500).json({ error: 'Your certificate record could not be loaded. Contact academy support.' });
      return;
    }
    console.error('Could not issue the course completion certificate:', error);
    res.status(500).json({ error: 'The certificate could not be issued. Check the server configuration and try again.' });
  }
});

app.get('/api/certificates/:credentialId', certificateVerifyRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const credentialId = req.params.credentialId;
  if (!/^KTA-[0-9A-F]{32}$/.test(credentialId)) {
    res.status(404).json({ valid: false, error: 'No certificate was found for that credential ID.' });
    return;
  }

  try {
    const snapshot = await getFirebaseAdminFirestore().collection('course_certificates').doc(credentialId).get();
    const record = snapshot.data();
    if (!snapshot.exists || record?.status !== 'valid') {
      res.status(404).json({ valid: false, error: 'No valid certificate was found for that credential ID.' });
      return;
    }

    res.json({
      valid: true,
      certificate: {
        credentialId: record.credentialId,
        studentName: record.studentName,
        courseName: record.courseName,
        courseCode: record.courseCode,
        issuedAt: record.issuedAt,
      },
    });
  } catch (error) {
    console.error('Could not verify the requested certificate:', error);
    res.status(500).json({ valid: false, error: 'Certificate verification is temporarily unavailable.' });
  }
});

app.get('/api/owner/users', ownerActionRateLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const owner = await getOwnerRequest(req);
    if (!owner) {
      res.status(403).json({ error: 'Only the Google-linked owner account can manage administrators.' });
      return;
    }

    const pageToken = typeof req.query.pageToken === 'string' ? req.query.pageToken : undefined;
    const authPage = await owner.authAdmin.listUsers(1000, pageToken);
    const googleUsers = authPage.users.filter((account) => (
      account.providerData.some((provider) => provider.providerId === 'google.com')
    ));
    const roleSnapshots = await getDocumentsInBatches(
      owner.db,
      googleUsers.map((account) => owner.db.collection('user_roles').doc(account.uid)),
    );
    const assignmentSnapshots = await getDocumentsInBatches(
      owner.db,
      googleUsers.map((account) => owner.db.collection('worker_assignments').doc(account.uid)),
    );
    const vacancyIds = [...new Set(assignmentSnapshots
      .map((snapshot) => snapshot.data()?.vacancyId)
      .filter((vacancyId): vacancyId is string => typeof vacancyId === 'string'))];
    const vacancySnapshots = await getDocumentsInBatches(
      owner.db,
      vacancyIds.map((vacancyId) => owner.db.collection('vacancies').doc(vacancyId)),
    );
    const vacancies = new Map(vacancyIds.map((vacancyId, index) => [
      vacancyId,
      vacancySnapshots[index].exists
        ? { id: vacancyId, title: String(vacancySnapshots[index].data()?.title || '') }
        : null,
    ]));
    const missingRoleUsers = googleUsers.filter((_, index) => !roleSnapshots[index].exists);
    const legacyProfiles = await getDocumentsInBatches(
      owner.db,
      missingRoleUsers.map((account) => owner.db.collection('users').doc(account.uid)),
    );
    const legacyRoles = new Map(missingRoleUsers.map((account, index) => [
      account.uid,
      normalizeLegacyRole(legacyProfiles[index].data()?.role),
    ]));

    res.json({
      users: googleUsers.map((account, index) => ({
        uid: account.uid,
        email: account.email || '',
        displayName: account.displayName || '',
        photoURL: account.photoURL || '',
        role: roleSnapshots[index].exists
          ? normalizeRole(roleSnapshots[index].data()?.role)
          : legacyRoles.get(account.uid) || 'student',
        vacancy: typeof assignmentSnapshots[index].data()?.vacancyId === 'string'
          ? vacancies.get(assignmentSnapshots[index].data()?.vacancyId as string) || null
          : null,
      })),
      nextPageToken: authPage.pageToken || null,
    });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to manage administrators.' });
      return;
    }
    console.error('Could not load owner user-management records:', error);
    res.status(500).json({ error: 'Users could not be loaded.' });
  }
});

app.get('/api/owner/vacancies', ownerActionRateLimit, async (req, res) => {
  try {
    const owner = await getOwnerRequest(req);
    if (!owner) {
      res.status(403).json({ error: 'Only the Google-linked CEO & Founder account can manage workers.' });
      return;
    }
    const snapshots = await owner.db.collection('vacancies').get();
    const vacancies = snapshots.docs
      .filter((snapshot) => snapshot.data().deleting !== true)
      .map((snapshot) => ({
        id: snapshot.id,
        title: String(snapshot.data().title || ''),
        description: String(snapshot.data().description || ''),
      }))
      .sort((first, second) => first.title.localeCompare(second.title));
    res.set('Cache-Control', 'no-store').json({ vacancies });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to manage vacancies.' });
      return;
    }
    console.error('Could not load worker vacancies:', error);
    res.status(500).json({ error: 'Vacancies could not be loaded.' });
  }
});

app.post('/api/owner/vacancies', ownerActionRateLimit, async (req, res) => {
  try {
    const owner = await getOwnerRequest(req);
    if (!owner) {
      res.status(403).json({ error: 'Only the Google-linked CEO & Founder account can manage workers.' });
      return;
    }
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    if (title.length < 2 || title.length > 100 || description.length > 500) {
      res.status(400).json({ error: 'Enter a vacancy title of 2–100 characters and a description up to 500 characters.' });
      return;
    }
    const vacancyRef = owner.db.collection('vacancies').doc();
    const vacancy = {
      title,
      description,
      createdAt: new Date().toISOString(),
      createdBy: owner.uid,
    };
    await vacancyRef.set(vacancy);
    res.status(201).json({ vacancy: { id: vacancyRef.id, title, description } });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to manage vacancies.' });
      return;
    }
    console.error('Could not create worker vacancy:', error);
    res.status(500).json({ error: 'The vacancy could not be created.' });
  }
});

app.delete('/api/owner/vacancies/:vacancyId', ownerActionRateLimit, async (req, res) => {
  const owner = await getOwnerRequest(req).catch((error: unknown) => {
    console.error('Could not authorize vacancy removal:', error);
    return null;
  });
  if (!owner) {
    res.status(403).json({ error: 'Only the Google-linked CEO & Founder account can manage workers.' });
    return;
  }

  const vacancyRef = owner.db.collection('vacancies').doc(req.params.vacancyId);
  try {
    const markedForDeletion = await owner.db.runTransaction(async (transaction) => {
      const vacancySnapshot = await transaction.get(vacancyRef);
      if (!vacancySnapshot.exists) return false;
      if (vacancySnapshot.data()?.deleting === true) return false;
      transaction.update(vacancyRef, { deleting: true });
      return true;
    });
    if (!markedForDeletion) {
      res.status(404).json({ error: 'The vacancy was not found or is already being removed.' });
      return;
    }

    const assignments = owner.db.collection('worker_assignments');
    while (true) {
      const assignedWorkers = await assignments.where('vacancyId', '==', vacancyRef.id).limit(400).get();
      if (assignedWorkers.empty) break;
      const batch = owner.db.batch();
      assignedWorkers.docs.forEach((snapshot) => batch.delete(snapshot.ref));
      await batch.commit();
    }
    await vacancyRef.delete();
    res.json({ id: vacancyRef.id, removed: true });
  } catch (error) {
    console.error('Could not remove vacancy and its worker assignments:', error);
    try {
      await vacancyRef.update({ deleting: false });
    } catch (rollbackError) {
      console.error('Could not restore vacancy after failed removal:', rollbackError);
    }
    res.status(500).json({ error: 'The vacancy could not be removed. Existing assignments were not intentionally retained.' });
  }
});

app.put('/api/owner/users/:uid/vacancy', ownerActionRateLimit, async (req, res) => {
  try {
    const owner = await getOwnerRequest(req);
    if (!owner) {
      res.status(403).json({ error: 'Only the Google-linked CEO & Founder account can assign vacancies.' });
      return;
    }
    const targetUid = req.params.uid;
    const vacancyId = req.body?.vacancyId;
    if (!targetUid || typeof vacancyId !== 'string' || vacancyId.length === 0) {
      res.status(400).json({ error: 'Select a valid vacancy to assign.' });
      return;
    }
    const targetAccount = await owner.authAdmin.getUser(targetUid);
    if (!targetAccount.providerData.some((provider) => provider.providerId === 'google.com')) {
      res.status(400).json({ error: 'Only Google-linked accounts can be assigned a vacancy.' });
      return;
    }

    const vacancyRef = owner.db.collection('vacancies').doc(vacancyId);
    const assignmentRef = owner.db.collection('worker_assignments').doc(targetUid);
    const assignment = await owner.db.runTransaction(async (transaction) => {
      const vacancySnapshot = await transaction.get(vacancyRef);
      if (!vacancySnapshot.exists || vacancySnapshot.data()?.deleting === true) {
        throw new Error('VACANCY_NOT_AVAILABLE');
      }
      const title = String(vacancySnapshot.data()?.title || '');
      const value = {
        vacancyId,
        assignedAt: new Date().toISOString(),
        assignedBy: owner.uid,
      };
      transaction.set(assignmentRef, value);
      return { id: vacancyId, title };
    });
    res.json({ uid: targetUid, vacancy: assignment });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to assign vacancies.' });
      return;
    }
    if (error instanceof Error && error.message === 'VACANCY_NOT_AVAILABLE') {
      res.status(404).json({ error: 'That vacancy is no longer available. Refresh the vacancy list.' });
      return;
    }
    if ((error as { code?: string }).code === 'auth/user-not-found') {
      res.status(404).json({ error: 'The Google-linked account could not be found.' });
      return;
    }
    console.error('Could not assign vacancy to worker:', error);
    res.status(500).json({ error: 'The vacancy could not be assigned.' });
  }
});

app.delete('/api/owner/users/:uid/vacancy', ownerActionRateLimit, async (req, res) => {
  try {
    const owner = await getOwnerRequest(req);
    if (!owner) {
      res.status(403).json({ error: 'Only the Google-linked CEO & Founder account can remove worker assignments.' });
      return;
    }

    const targetUid = req.params.uid;
    if (!targetUid) {
      res.status(400).json({ error: 'Select a valid worker account.' });
      return;
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (reason.length < 3 || reason.length > 2000) {
      res.status(400).json({ error: 'Enter a dismissal reason between 3 and 2,000 characters.' });
      return;
    }

    const targetAccount = await owner.authAdmin.getUser(targetUid);
    if (!targetAccount.providerData.some((provider) => provider.providerId === 'google.com')) {
      res.status(400).json({ error: 'Only Google-linked accounts can have worker assignments.' });
      return;
    }

    const assignmentRef = owner.db.collection('worker_assignments').doc(targetUid);
    const [assignmentSnapshot, mailer] = await Promise.all([
      assignmentRef.get(),
      Promise.resolve().then(() => getMailer()),
    ]);
    if (!assignmentSnapshot.exists) {
      res.status(404).json({ error: 'This worker no longer has an active job assignment.' });
      return;
    }
    const vacancyId = assignmentSnapshot.data()?.vacancyId;
    const vacancySnapshot = typeof vacancyId === 'string'
      ? await owner.db.collection('vacancies').doc(vacancyId).get()
      : null;
    const vacancyTitle = vacancySnapshot?.exists
      ? String(vacancySnapshot.data()?.title || 'your assigned role')
      : 'your assigned role';
    const recipient = targetAccount.email;
    if (!recipient) {
      res.status(400).json({ error: 'This worker account has no email address for the dismissal notice.' });
      return;
    }

    const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[character] || character);
    await mailer.transporter.sendMail({
      from: mailer.from,
      to: recipient,
      subject: `Update about your ${vacancyTitle} role at KielTech Academy`,
      text: [
        `Hello ${targetAccount.displayName || 'there'},`,
        '',
        `Your assignment as ${vacancyTitle} at KielTech Academy has ended.`,
        '',
        'Reason provided:',
        reason,
        '',
        'If you have questions, please contact the KielTech Academy team.',
      ].join('\n'),
      html: `<p>Hello ${escapeHtml(targetAccount.displayName || 'there')},</p><p>Your assignment as <strong>${escapeHtml(vacancyTitle)}</strong> at KielTech Academy has ended.</p><p><strong>Reason provided:</strong></p><p>${escapeHtml(reason).replace(/\n/g, '<br>')}</p><p>If you have questions, please contact the KielTech Academy team.</p>`,
    });
    await assignmentRef.delete();
    res.json({ uid: targetUid, removed: true, emailSent: true });
  } catch (error) {
    if (isInvalidAuthToken(error)) {
      res.status(401).json({ error: 'Your sign-in has expired. Sign in again to manage worker assignments.' });
      return;
    }
    if ((error as { code?: string }).code === 'auth/user-not-found') {
      res.status(404).json({ error: 'The Google-linked account could not be found.' });
      return;
    }
    console.error('Could not send the dismissal notice and remove the worker assignment:', error);
    res.status(500).json({ error: 'The dismissal email could not be sent, so the job assignment was not removed. Check SMTP settings and try again.' });
  }
});

app.put('/api/owner/users/:uid/role', ownerActionRateLimit, async (req, res) => {
  try {
    const owner = await getOwnerRequest(req);
    if (!owner) {
      res.status(403).json({ error: 'Only the Google-linked owner account can manage administrators.' });
      return;
    }

    const targetUid = req.params.uid;
    const requestedRole = req.body?.role;
    if (!targetUid || targetUid === owner.uid) {
      res.status(400).json({ error: 'You cannot change your own owner account role.' });
      return;
    }
    if (requestedRole !== 'admin' && requestedRole !== 'student' && requestedRole !== 'proctor') {
      res.status(400).json({ error: 'Roles can only be changed to admin, proctor, or student.' });
      return;
    }

    let targetAccount;
    try {
      targetAccount = await owner.authAdmin.getUser(targetUid);
    } catch (error) {
      if (isInvalidAuthToken(error)) {
        res.status(401).json({ error: 'Your sign-in has expired. Sign in again to manage administrators.' });
        return;
      }
      if ((error as { code?: string }).code === 'auth/user-not-found') {
        res.status(404).json({ error: 'The account could not be found.' });
        return;
      }
      throw error;
    }
    if (!targetAccount.providerData.some((provider) => provider.providerId === 'google.com')) {
      res.status(400).json({ error: 'Only accounts linked to Google can be made administrators.' });
      return;
    }

    const roleRef = owner.db.collection('user_roles').doc(targetUid);
    await owner.db.runTransaction(async (transaction) => {
      const currentRole = await transaction.get(roleRef);
      if (currentRole.data()?.role === 'CEO & Founder' || currentRole.data()?.role === 'owner') {
        throw new Error('Owner roles cannot be changed from this page.');
      }
      transaction.set(roleRef, {
        role: requestedRole,
        updatedAt: new Date().toISOString(),
        updatedBy: owner.uid,
      });
    });
    res.json({ uid: targetUid, role: requestedRole });
  } catch (error) {
    if (error instanceof Error && error.message === 'Owner roles cannot be changed from this page.') {
      res.status(403).json({ error: error.message });
      return;
    }
    console.error('Could not update administrator role:', error);
    res.status(500).json({ error: 'The role change could not be saved.' });
  }
});

function getMailer() {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM || user;
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;

  if (!host || !user || !pass || !from || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SMTP settings are incomplete or invalid.');
  }

  return {
    transporter: nodemailer.createTransport({
      host,
      port,
      secure,
      requireTLS: !secure,
      auth: { user, pass },
    }),
    from: {
      name: process.env.SMTP_FROM_NAME || 'KielTech Academy',
      address: from,
    },
  };
}

async function sendAuthEmail(
  to: string,
  subject: string,
  actionLabel: string,
  link: string,
  mailer: ReturnType<typeof getMailer> = getMailer(),
) {
  await mailer.transporter.sendMail({
    from: mailer.from,
    to,
    subject,
    text: `${actionLabel}\n\nOpen this link to continue:\n${link}\n\nIf you did not request this email, you can ignore it.`,
    html: `<p>${actionLabel}</p><p><a href="${link}">${actionLabel}</a></p><p>If you did not request this email, you can ignore it.</p>`,
  });
}

app.post('/api/auth/email-action', emailActionRateLimit, async (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    res.status(400).json({ error: 'A valid email action is required.' });
    return;
  }

  const { action, email } = req.body as { action?: unknown; email?: unknown };
  const normalizedEmail = typeof email === 'string' ? email.trim() : '';
  if (action !== 'password-reset' && action !== 'verify-email') {
    res.status(400).json({ error: 'A valid email action is required.' });
    return;
  }

  if (action === 'password-reset'
    && (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail))) {
    res.status(400).json({ error: 'Enter a valid email address.' });
    return;
  }

  try {
    const mailer = getMailer();
    const authAdmin = getFirebaseAdminAuth();
    const continueUrl = process.env.AUTH_CONTINUE_URL;
    const actionCodeSettings = continueUrl ? { url: continueUrl } : undefined;

    if (action === 'password-reset') {
      try {
        const resetLink = await authAdmin.generatePasswordResetLink(normalizedEmail, actionCodeSettings);
        await sendAuthEmail(
          normalizedEmail,
          'Reset your KielTech Academy password',
          'Reset your password',
          resetLink,
          mailer,
        );
      } catch (error) {
        if ((error as { code?: string }).code === 'auth/user-not-found') {
          res.status(202).json({ message: emailActionResponse });
          return;
        }
        throw error;
      }
      res.status(202).json({ message: emailActionResponse });
      return;
    }

    const authorization = req.get('authorization') || '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    if (!token) {
      res.status(401).json({ error: 'Sign in to request an account verification email.' });
      return;
    }

    const decodedToken = await authAdmin.verifyIdToken(token, true);
    const account = await authAdmin.getUser(decodedToken.uid);
    if (!account.email || account.emailVerified) {
      res.status(200).json({ message: 'This account is already verified.' });
      return;
    }

    const verificationLink = await authAdmin.generateEmailVerificationLink(account.email, actionCodeSettings);
    await sendAuthEmail(
      account.email,
      'Verify your KielTech Academy email',
      'Verify your email address',
      verificationLink,
      mailer,
    );
    res.status(202).json({ message: 'Verification email sent.' });
  } catch (error) {
    console.error('Could not process the requested authentication email.');
    console.error(error);
    res.status(500).json({ error: 'The email could not be sent. Check the server SMTP and Firebase Admin configuration.' });
  }
});

app.all('/api/ai/*', (_req, res) => {
  res.status(410).json({ error: 'AI features are disabled.' });
});

async function pruneExpiredAssessmentIntegrityData(): Promise<void> {
  const db = getFirebaseAdminFirestore();
  const now = Date.now();
  let deletedEvents = 0;
  let deletedReviews = 0;

  while (true) {
    const snapshot = await db.collectionGroup('integrityEvents')
      .where('expiresAt', '<=', now)
      .limit(400)
      .get();
    if (snapshot.empty) break;
    const batch = db.batch();
    snapshot.docs.forEach((document) => batch.delete(document.ref));
    await batch.commit();
    deletedEvents += snapshot.size;
  }

  while (true) {
    const snapshot = await db.collection('assessment_integrity_reviews')
      .where('expiresAt', '<=', now)
      .limit(400)
      .get();
    if (snapshot.empty) break;
    const batch = db.batch();
    snapshot.docs.forEach((document) => batch.delete(document.ref));
    await batch.commit();
    deletedReviews += snapshot.size;
  }

  if (deletedEvents > 0 || deletedReviews > 0) {
    console.info(
      `Pruned expired assessment integrity data: ${deletedEvents} events, ${deletedReviews} reviews.`,
    );
  }
}

async function pruneExpiredLiveProctoringData(): Promise<void> {
  const db = getFirebaseAdminFirestore();
  const now = Date.now();
  let deletedSessions = 0;
  while (true) {
    const snapshot = await db.collection('live_proctor_sessions')
      .where('deleteAfter', '<=', now)
      .limit(100)
      .get();
    if (snapshot.empty) break;
    for (const session of snapshot.docs) {
      await deleteLiveSessionSignals(db, session.ref);
      await session.ref.delete();
      deletedSessions += 1;
    }
  }
  if (deletedSessions > 0) {
    console.info(`Pruned expired live-proctor sessions: ${deletedSessions}.`);
  }
}

let suspensionReturnEmailSweepRunning = false;

async function sendSuspensionReturnEmail(
  profileRef: FirebaseFirestore.DocumentReference,
  now: number,
): Promise<void> {
  const attemptId = randomUUID();
  const leaseUntil = now + 5 * 60 * 1000;
  const claim = await getFirebaseAdminFirestore().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(profileRef);
    if (!snapshot.exists) return null;
    const profile = snapshot.data() || {};
    const suspendedUntil = profile.suspendedUntil;
    if (typeof suspendedUntil !== 'number' || suspendedUntil > now) return null;

    const isPending = profile.suspensionReturnEmailStatus === 'pending';
    const isExpiredClaim = profile.suspensionReturnEmailStatus === 'sending'
      && typeof profile.suspensionReturnEmailLeaseUntil === 'number'
      && profile.suspensionReturnEmailLeaseUntil <= now;
    if (!isPending && !isExpiredClaim) return null;

    transaction.update(profileRef, {
      suspensionReturnEmailStatus: 'sending',
      suspensionReturnEmailLeaseUntil: leaseUntil,
      suspensionReturnEmailAttemptId: attemptId,
    });
    return { suspendedUntil };
  });
  if (!claim) return;

  let emailDelivered = false;
  try {
    const account = await getFirebaseAdminAuth().getUser(profileRef.id);
    if (!account.email) {
      throw new Error(`Suspended student ${profileRef.id} has no email address in Firebase Authentication.`);
    }

    const appUrl = (process.env.PUBLIC_APP_URL || process.env.AUTH_CONTINUE_URL
      || 'https://kieltech-academy.web.app').replace(/\/+$/, '');
    const returnDate = new Date(claim.suspendedUntil).toLocaleString('en-US', { timeZone: 'UTC' });
    const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[character] || character);
    const mailer = getMailer();
    await mailer.transporter.sendMail({
      from: mailer.from,
      to: account.email,
      subject: 'Your KielTech Academy suspension has ended',
      text: [
        `Hello ${account.displayName || 'there'},`,
        '',
        `Your account suspension ended on ${returnDate} UTC.`,
        'You can now sign in to KielTech Academy and return to your learning.',
        '',
        `Return to KielTech Academy: ${appUrl}`,
        '',
        'If you need help, please contact the school.',
      ].join('\n'),
      html: `<p>Hello ${escapeHtml(account.displayName || 'there')},</p><p>Your account suspension ended on <strong>${escapeHtml(returnDate)} UTC</strong>.</p><p>You can now sign in to KielTech Academy and return to your learning.</p><p><a href="${escapeHtml(appUrl)}">Return to KielTech Academy</a></p><p>If you need help, please contact the school.</p>`,
    });
    emailDelivered = true;

    await getFirebaseAdminFirestore().runTransaction(async (transaction) => {
      const current = await transaction.get(profileRef);
      if (current.data()?.suspensionReturnEmailAttemptId !== attemptId) return;
      transaction.update(profileRef, {
        suspensionReturnEmailStatus: 'sent',
        suspensionReturnEmailSentAt: Date.now(),
        suspensionReturnEmailLeaseUntil: FieldValue.delete(),
        suspensionReturnEmailAttemptId: FieldValue.delete(),
        suspensionReturnEmailLastError: FieldValue.delete(),
      });
    });
    console.info(`Sent suspension-return email for student ${profileRef.id}.`);
  } catch (error) {
    if (emailDelivered) throw error;
    await getFirebaseAdminFirestore().runTransaction(async (transaction) => {
      const current = await transaction.get(profileRef);
      if (current.data()?.suspensionReturnEmailAttemptId !== attemptId) return;
      transaction.update(profileRef, {
        suspensionReturnEmailStatus: 'pending',
        suspensionReturnEmailLeaseUntil: FieldValue.delete(),
        suspensionReturnEmailAttemptId: FieldValue.delete(),
        suspensionReturnEmailLastError: error instanceof Error ? error.message : String(error),
      });
    });
    throw error;
  }
}

async function processExpiredSuspensionReturnEmails(): Promise<void> {
  if (suspensionReturnEmailSweepRunning) return;
  suspensionReturnEmailSweepRunning = true;
  try {
    const db = getFirebaseAdminFirestore();
    const now = Date.now();
    const [pending, expiredClaims] = await Promise.all([
      db.collection('users')
        .where('suspensionReturnEmailStatus', '==', 'pending')
        .where('suspendedUntil', '<=', now)
        .limit(50)
        .get(),
      db.collection('users')
        .where('suspensionReturnEmailStatus', '==', 'sending')
        .where('suspensionReturnEmailLeaseUntil', '<=', now)
        .limit(50)
        .get(),
    ]);
    const profiles = new Map([
      ...pending.docs.map((document) => [document.id, document] as const),
      ...expiredClaims.docs.map((document) => [document.id, document] as const),
    ]);
    for (const profile of profiles.values()) {
      try {
        await sendSuspensionReturnEmail(profile.ref, now);
      } catch (error) {
        console.error(`Could not send suspension-return email for student ${profile.id}; it will be retried:`, error);
      }
    }
  } finally {
    suspensionReturnEmailSweepRunning = false;
  }
}

const isDevelopment = process.argv.includes('--dev');
const serverDirectory = dirname(fileURLToPath(import.meta.url));
const projectRoot = isDevelopment ? serverDirectory : resolve(serverDirectory, '..');

async function startServer() {
  const suspensionReturnEmailSweep = setInterval(() => {
    void processExpiredSuspensionReturnEmails().catch((error: unknown) => {
      console.error('Could not process expired student suspensions:', error);
    });
  }, 60 * 1000);
  suspensionReturnEmailSweep.unref();
  void processExpiredSuspensionReturnEmails().catch((error: unknown) => {
    console.error('Could not process expired student suspensions:', error);
  });
  const retentionSweep = setInterval(() => {
    void pruneExpiredAssessmentIntegrityData().catch((error: unknown) => {
      console.error('Could not prune expired assessment integrity data:', error);
    });
  }, 6 * 60 * 60 * 1000);
  retentionSweep.unref();
  const liveProctoringSweep = setInterval(() => {
    void pruneExpiredLiveProctoringData().catch((error: unknown) => {
      console.error('Could not prune expired live-proctor data:', error);
    });
  }, 6 * 60 * 60 * 1000);
  liveProctoringSweep.unref();
  void pruneExpiredAssessmentIntegrityData().catch((error: unknown) => {
    console.error('Could not prune expired assessment integrity data:', error);
  });
  void pruneExpiredLiveProctoringData().catch((error: unknown) => {
    console.error('Could not prune expired live-proctor data:', error);
  });

  if (isDevelopment) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDirectory = resolve(projectRoot, 'dist');
    app.use(express.static(distDirectory));
    app.get('*', (_req, res) => {
      res.sendFile(resolve(distDirectory, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`KielTech Academy server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((error: unknown) => {
  console.error('Failed to start KielTech Academy server:', error);
  process.exitCode = 1;
});
