import React, { createContext, useContext, useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { 
  User, 
  EmailAuthProvider,
  browserLocalPersistence,
  getRedirectResult,
  signInWithRedirect,
  signInWithPopup,
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  linkWithCredential,
  reauthenticateWithCredential,
  updatePassword,
  signOut as fbSignOut, 
  onAuthStateChanged,
  setPersistence,
  updateProfile,
} from 'firebase/auth';
import { 
  collection,
  addDoc,
  doc, 
  getDoc, 
  getDocs,
  setDoc, 
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, googleProvider, db } from '../lib/firebase';
import { apiUrl } from '../lib/api';
import { TestResultRecord } from '../types/curriculum';
import { AcademicActivityType } from '../types/adminActivity';

const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_TIMEOUT_MS = 2_147_000_000;

function requiresEmailVerification(firebaseUser: User): boolean {
  const hasPasswordProvider = firebaseUser.providerData.some(
    (provider) => provider.providerId === 'password',
  );
  const hasGoogleProvider = firebaseUser.providerData.some(
    (provider) => provider.providerId === 'google.com',
  );
  return hasPasswordProvider && !hasGoogleProvider && !firebaseUser.emailVerified;
}

interface CourseProgress {
  currentStageId?: number;
  completedStageIds?: number[];
  unlockedStageIds?: number[];
  defensePassed?: boolean;
  defenseScore?: number;
  conferredDiplomaDate?: string;
  testScores?: Record<string, number>;
  updatedAt?: string;
}

export interface StudentProfile {
  id: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: 'student' | 'faculty' | 'admin' | 'owner' | 'proctor';
  assignedVacancy?: { id: string; title: string } | null;
  suspendedUntil?: number;
  pendingMalpracticeRewrite?: {
    courseId: string;
    type: 'stage_test' | 'graduation_exam';
    stageId?: number;
  };
  studentId: string;
  currentCourseId?: string;
  matriculationDate: string;
  createdAt: string;
  updatedAt: string;
}

function isAccountRole(role: unknown): role is StudentProfile['role'] {
  return role === 'student' || role === 'faculty' || role === 'admin' || role === 'owner' || role === 'proctor';
}

interface AuthContextType {
  user: User | null;
  profile: StudentProfile | null;
  loading: boolean;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  googleSignInError: string | null;
  markAccountSuspended: (suspendedUntil: number) => void;
  clearPendingMalpracticeRewrite: (courseId: string, type: 'stage_test' | 'graduation_exam', stageId?: number) => void;
  clearGoogleSignInError: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, pass: string) => Promise<void>;
  signUpWithEmail: (email: string, pass: string, name: string) => Promise<void>;
  setAccountPassword: (newPassword: string, currentPassword?: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  syncCourseProgressToCloud: (courseId: string, progress: {
    currentStageId: number;
    completedStageIds: number[];
    unlockedStageIds: number[];
    defensePassed: boolean;
    defenseScore?: number;
    conferredDiplomaDate?: string;
    testScores?: Record<string, number>;
  }) => Promise<void>;
  loadCourseProgressFromCloud: (courseId: string) => Promise<CourseProgress | null>;
  syncCurrentCourseToCloud: (courseId: string) => Promise<void>;
  loadMostRecentCourseIdFromCloud: () => Promise<string | null>;
  loadTestResultsFromCloud: () => Promise<TestResultRecord[]>;
  recordAcademicActivity: (event: {
    type: AcademicActivityType;
    courseId?: string;
    courseName?: string;
    stageId?: number;
    assessmentType?: 'stage_test' | 'graduation_exam';
    score?: number;
    totalQuestions?: number;
    percentage?: number;
    passed?: boolean;
    lessonTitle?: string;
  }) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

async function loadServerManagedAccount(firebaseUser: User, legacyRole: StudentProfile['role']) {
  const fallbackAccount: Pick<StudentProfile, 'role' | 'assignedVacancy'> & { suspendedUntil?: number } = {
    role: legacyRole === 'owner' ? 'student' : legacyRole,
    assignedVacancy: null,
  };
  try {
    const response = await fetch(apiUrl('/api/account/role'), {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${await firebaseUser.getIdToken()}` },
    });
    if (!response.headers.get('content-type')?.includes('application/json')) {
      console.warn('The account-role API is unavailable. Deploy the authenticated Node backend to enable owner roles.');
      return fallbackAccount;
    }
    const result = await response.json() as {
      role?: unknown;
      assignedVacancy?: { id?: unknown; title?: unknown } | null;
      suspendedUntil?: unknown;
      pendingMalpracticeRewrite?: {
        courseId?: unknown;
        type?: unknown;
        stageId?: unknown;
      };
      error?: string;
    };
    if (!response.ok) {
      throw new Error(result.error || 'The server could not load the account role.');
    }
    if (isAccountRole(result.role)) {
      const assignedVacancy = result.assignedVacancy
        && typeof result.assignedVacancy.id === 'string'
        && typeof result.assignedVacancy.title === 'string'
        ? { id: result.assignedVacancy.id, title: result.assignedVacancy.title }
        : null;
      const pendingRewrite = result.pendingMalpracticeRewrite;
      return {
        role: result.role,
        assignedVacancy,
        ...(typeof result.suspendedUntil === 'number' ? { suspendedUntil: result.suspendedUntil } : {}),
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
      };
    }
    throw new Error('The server returned an invalid account role.');
  } catch (error) {
    console.error('Could not load the server-managed account role:', error);
    return fallbackAccount;
  }
}

async function requestAuthEmail(
  action: 'password-reset' | 'verify-email',
  options: { email?: string; idToken?: string },
): Promise<void> {
  const response = await fetch(apiUrl('/api/auth/email-action'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(options.idToken ? { Authorization: `Bearer ${options.idToken}` } : {}),
    },
    body: JSON.stringify({ action, ...(options.email ? { email: options.email } : {}) }),
  });
  const result = response.headers.get('content-type')?.includes('application/json')
    ? await response.json() as { error?: string }
    : { error: 'The email service is unavailable. Run the local Express server or configure the deployed backend.' };
  if (!response.ok) {
    throw new Error(result.error || 'The email could not be sent. Please try again later.');
  }
}

// Generate deterministic-looking academic student ID
function generateStudentId(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) & 0xffffffff;
  }
  const num = Math.abs(hash % 90000) + 10000;
  return `KT-${num}`;
}

function getGoogleSignInErrorMessage(error: unknown): string {
  const firebaseError = error as { code?: unknown; message?: unknown };
  const code = typeof firebaseError.code === 'string' ? firebaseError.code : 'unknown';
  const message = typeof firebaseError.message === 'string' ? firebaseError.message : 'Unknown error';

  if (code === 'auth/unauthorized-domain') {
    return `Google sign-in was blocked because this website domain is not authorized in Firebase Authentication. Add the website domain under Authentication > Settings > Authorized domains. (${code})`;
  }
  if (code === 'auth/operation-not-allowed') {
    return `Google sign-in is not enabled for this Firebase project. Enable the Google provider under Authentication > Sign-in method. (${code})`;
  }
  if (code === 'auth/network-request-failed') {
    return `Google sign-in could not reach Firebase. Check your internet connection and try again. (${code})`;
  }
  return `Google sign-in could not be completed. (${code}: ${message})`;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [googleSignInError, setGoogleSignInError] = useState<string | null>(null);
  const sessionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const allowUnverifiedAuthRef = useRef(false);
  const authStateVersionRef = useRef(0);

  const recordAcademicActivity: AuthContextType['recordAcademicActivity'] = useCallback(async (event) => {
    if (!auth.currentUser) return;
    try {
      await addDoc(collection(db, 'academicActivity'), {
        actorUid: auth.currentUser.uid,
        ...event,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      console.error(`Could not record academic activity (${event.type}):`, error);
    }
  }, []);

  // Sync / create profile in Firestore
  const syncUserProfile = async (firebaseUser: User): Promise<StudentProfile> => {
    const userDocRef = doc(db, 'users', firebaseUser.uid);
    try {
      const snap = await getDoc(userDocRef);
      const now = new Date().toISOString();

      if (snap.exists()) {
        const data = snap.data() as StudentProfile;
        const serverAccount = await loadServerManagedAccount(firebaseUser, data.role || 'student');
        if (!serverAccount.suspendedUntil) {
          await updateDoc(userDocRef, { updatedAt: now });
        }
        return {
          ...data,
          ...serverAccount,
        };
      } else {
        const studentId = generateStudentId(firebaseUser.uid);
        const newProfile: StudentProfile = {
          id: firebaseUser.uid,
          email: firebaseUser.email || '',
          displayName: firebaseUser.displayName || (firebaseUser.email ? firebaseUser.email.split('@')[0] : 'Student'),
          ...(firebaseUser.photoURL ? { photoURL: firebaseUser.photoURL } : {}),
          role: 'student',
          studentId,
          matriculationDate: now,
          createdAt: now,
          updatedAt: now,
        };
        await setDoc(userDocRef, newProfile);
        const serverAccount = await loadServerManagedAccount(firebaseUser, newProfile.role);
        return {
          ...newProfile,
          ...serverAccount,
        };
      }
    } catch (err) {
      console.error('Error syncing user profile in Firestore:', err);
      throw err;
    }
  };

  useEffect(() => {
    void getRedirectResult(auth)
      .then((result) => {
        if (result?.user) {
          setAuthModalOpen(false);
          void recordAcademicActivity({ type: 'sign-in' });
        }
      })
      .catch((error: unknown) => {
        console.error('Google redirect sign-in failed:', error);
        setGoogleSignInError(getGoogleSignInErrorMessage(error));
        setAuthModalOpen(true);
      });

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      const eventVersion = ++authStateVersionRef.current;
      if (auth.currentUser?.uid !== currentUser?.uid) return;
      if (sessionTimerRef.current) {
        clearTimeout(sessionTimerRef.current);
        sessionTimerRef.current = null;
      }
      if (currentUser) {
        if (requiresEmailVerification(currentUser)) {
          setUser(null);
          setProfile(null);
          setLoading(false);
          if (!allowUnverifiedAuthRef.current) {
            setAuthModalOpen(true);
            await fbSignOut(auth);
          }
          return;
        }

        try {
          const token = await currentUser.getIdTokenResult();
          if (eventVersion !== authStateVersionRef.current) return;
          const authenticatedAt = Date.parse(token.authTime);
          if (!Number.isFinite(authenticatedAt)) {
            throw new Error('Firebase did not provide a valid authentication timestamp.');
          }

          const expireSession = async () => {
            const remaining = authenticatedAt + SESSION_DURATION_MS - Date.now();
            if (remaining > 0) {
              sessionTimerRef.current = setTimeout(expireSession, Math.min(remaining, MAX_TIMEOUT_MS));
              return;
            }
            try {
              await fbSignOut(auth);
              setAuthModalOpen(true);
            } catch (error) {
              console.error('Could not end the expired student session:', error);
            }
          };

          if (authenticatedAt + SESSION_DURATION_MS <= Date.now()) {
            await fbSignOut(auth);
            if (eventVersion !== authStateVersionRef.current) return;
            setUser(null);
            setProfile(null);
            setAuthModalOpen(true);
            setLoading(false);
            return;
          }

          sessionTimerRef.current = setTimeout(
            expireSession,
            Math.min(authenticatedAt + SESSION_DURATION_MS - Date.now(), MAX_TIMEOUT_MS)
          );
          setUser(currentUser);
          const prof = await syncUserProfile(currentUser);
          if (eventVersion !== authStateVersionRef.current) return;
          setProfile(prof);
        } catch (e) {
          if (eventVersion !== authStateVersionRef.current) return;
          console.error('Failed to load profile on auth state change:', e);
          setUser(currentUser);
          setProfile(null);
        }
      } else {
        setUser(null);
        setProfile(null);
      }
      if (eventVersion === authStateVersionRef.current) setLoading(false);
    });

    return () => {
      unsubscribe();
      if (sessionTimerRef.current) clearTimeout(sessionTimerRef.current);
    };
  }, [recordAcademicActivity]);

  const signInWithGoogle = async () => {
    try {
      setGoogleSignInError(null);
      await setPersistence(auth, browserLocalPersistence);
      if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
        await signInWithPopup(auth, googleProvider);
        setAuthModalOpen(false);
        await recordAcademicActivity({ type: 'sign-in' });
        return;
      }
      await signInWithRedirect(auth, googleProvider);
    } catch (error: any) {
      console.error('Google Sign-In Error:', error);
      throw error;
    }
  };

  const signInWithEmail = async (email: string, pass: string) => {
    allowUnverifiedAuthRef.current = true;
    try {
      await setPersistence(auth, browserLocalPersistence);
      const res = await signInWithEmailAndPassword(auth, email.trim(), pass);
      if (res.user) {
        if (requiresEmailVerification(res.user)) {
          let verificationSent = false;
          try {
            await requestAuthEmail('verify-email', { idToken: await res.user.getIdToken() });
            verificationSent = true;
          } catch (error) {
            console.error('Could not send a verification email for an unverified account:', error);
          } finally {
            await fbSignOut(auth);
            setUser(null);
            setProfile(null);
          }
          throw Object.assign(
            new Error(verificationSent
              ? 'Your account is not verified yet. A new verification email has been sent.'
              : 'Your account is not verified, and a verification email could not be sent. Please try again later.'),
            { code: verificationSent ? 'auth/email-not-verified' : 'auth/verification-email-failed' },
          );
        }
        const prof = await syncUserProfile(res.user);
        setProfile(prof);
        setAuthModalOpen(false);
        await recordAcademicActivity({ type: 'sign-in' });
      }
    } catch (error: any) {
      console.error('Email Sign-In Error:', error);
      throw error;
    } finally {
      allowUnverifiedAuthRef.current = false;
    }
  };

  const signUpWithEmail = async (email: string, pass: string, name: string) => {
    allowUnverifiedAuthRef.current = true;
    let createdUid: string | undefined;
    try {
      await setPersistence(auth, browserLocalPersistence);
      const res = await createUserWithEmailAndPassword(auth, email.trim(), pass);
      if (res.user) {
        createdUid = res.user.uid;
        if (name.trim()) {
          await updateProfile(res.user, { displayName: name.trim() });
        }
        await requestAuthEmail('verify-email', { idToken: await res.user.getIdToken() });
        await recordAcademicActivity({ type: 'account-created' });
        await fbSignOut(auth);
        setUser(null);
        setProfile(null);
      }
    } catch (error: any) {
      console.error('Email Sign-Up Error:', error);
      if (createdUid && auth.currentUser?.uid === createdUid) {
        await fbSignOut(auth);
        setUser(null);
        setProfile(null);
      }
      throw error;
    } finally {
      allowUnverifiedAuthRef.current = false;
    }
  };

  const sendPasswordReset = async (email: string) => {
    try {
      await requestAuthEmail('password-reset', { email: email.trim() });
    } catch (error: any) {
      console.error('Password Reset Error:', error);
      throw error;
    }
  };

  const setAccountPassword = async (newPassword: string, currentPassword?: string) => {
    const currentUser = auth.currentUser;
    if (!currentUser || !currentUser.email) {
      throw new Error('Sign in to your account before changing its password.');
    }
    if (newPassword.length < 6) {
      throw Object.assign(new Error('Password must contain at least 6 characters.'), {
        code: 'auth/weak-password',
      });
    }

    const hasPasswordProvider = currentUser.providerData.some(
      (provider) => provider.providerId === EmailAuthProvider.PROVIDER_ID,
    );

    if (hasPasswordProvider) {
      if (!currentPassword) {
        throw new Error('Enter your current password before choosing a new one.');
      }
      const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
      await reauthenticateWithCredential(currentUser, credential);
      await updatePassword(currentUser, newPassword);
      return;
    }

    const credential = EmailAuthProvider.credential(currentUser.email, newPassword);
    const result = await linkWithCredential(currentUser, credential);
    setUser(result.user);
  };

  const signOut = async () => {
    try {
      await recordAcademicActivity({ type: 'sign-out' });
      await fbSignOut(auth);
      setProfile(null);
      setUser(null);
    } catch (error: any) {
      console.error('Sign Out Error:', error);
      throw error;
    }
  };

  const syncCourseProgressToCloud = async (courseId: string, progress: {
    currentStageId: number;
    completedStageIds: number[];
    unlockedStageIds: number[];
    defensePassed: boolean;
    defenseScore?: number;
    conferredDiplomaDate?: string;
    testScores?: Record<string, number>;
  }) => {
    if (!user) return;
    const progDocRef = doc(db, 'users', user.uid, 'progress', courseId);
    await setDoc(progDocRef, {
      userId: user.uid,
      courseId,
      currentStageId: progress.currentStageId,
      completedStageIds: progress.completedStageIds,
      unlockedStageIds: progress.unlockedStageIds,
      defensePassed: progress.defensePassed,
      defenseScore: progress.defenseScore ?? null,
      conferredDiplomaDate: progress.conferredDiplomaDate ?? null,
      testScores: progress.testScores ?? {},
      updatedAt: new Date().toISOString(),
    }, { merge: true });
  };

  const loadCourseProgressFromCloud = async (courseId: string) => {
    if (!user) return null;
    const progDocRef = doc(db, 'users', user.uid, 'progress', courseId);
    const snap = await getDoc(progDocRef);
    return snap.exists() ? snap.data() as CourseProgress : null;
  };

  const syncCurrentCourseToCloud = async (courseId: string) => {
    if (!user) return;
    const now = new Date().toISOString();
    await updateDoc(doc(db, 'users', user.uid), { currentCourseId: courseId, updatedAt: now });
    setProfile((previous) => previous ? { ...previous, currentCourseId: courseId, updatedAt: now } : previous);
  };

  const loadMostRecentCourseIdFromCloud = async () => {
    if (!user) return null;
    const progressSnapshot = await getDocs(collection(db, 'users', user.uid, 'progress'));
    const latestProgress = progressSnapshot.docs
      .map((progressDoc) => progressDoc.data() as CourseProgress & { courseId: string })
      .sort((first, second) => (second.updatedAt || '').localeCompare(first.updatedAt || ''))[0];
    return latestProgress?.courseId || null;
  };

  const loadTestResultsFromCloud = async () => {
    if (!user) return [];
    const resultsSnapshot = await getDocs(collection(db, 'users', user.uid, 'results'));
    return resultsSnapshot.docs
      .map((resultDoc) => resultDoc.data() as TestResultRecord)
      .sort((first, second) => second.timestamp - first.timestamp);
  };

  const markAccountSuspended = useCallback((suspendedUntil: number) => {
    setProfile((current) => current ? { ...current, suspendedUntil } : current);
  }, []);

  const clearPendingMalpracticeRewrite = useCallback((
    courseId: string,
    type: 'stage_test' | 'graduation_exam',
    stageId?: number,
  ) => {
    setProfile((current) => {
      const pendingRewrite = current?.pendingMalpracticeRewrite;
      if (!current || !pendingRewrite
        || pendingRewrite.courseId !== courseId
        || pendingRewrite.type !== type
        || (type === 'stage_test' && pendingRewrite.stageId !== stageId)) {
        return current;
      }
      const { pendingMalpracticeRewrite: _pendingMalpracticeRewrite, ...profileWithoutPendingRewrite } = current;
      return profileWithoutPendingRewrite;
    });
  }, []);

  const value = useMemo(() => ({
    user,
    profile,
    loading,
    authModalOpen,
    setAuthModalOpen,
    googleSignInError,
    markAccountSuspended,
    clearPendingMalpracticeRewrite,
    clearGoogleSignInError: () => setGoogleSignInError(null),
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    setAccountPassword,
    signOut,
    syncCourseProgressToCloud,
    loadCourseProgressFromCloud,
    syncCurrentCourseToCloud,
    loadMostRecentCourseIdFromCloud,
    loadTestResultsFromCloud,
    recordAcademicActivity,
  }), [
    user,
    profile,
    loading,
    authModalOpen,
    googleSignInError,
    recordAcademicActivity,
    markAccountSuspended,
    clearPendingMalpracticeRewrite,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
