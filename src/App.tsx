/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Menu } from 'lucide-react';
import { COURSES, getStagesForCourse, getGraduationExamForCourse } from './data/coursesCurriculum';
import { LanguageCourse, CourseStage, TestResultRecord, CertificateData, BookmarkedLesson } from './types/curriculum';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { WelcomeModal } from './components/WelcomeModal';
import { StageTeachingView } from './components/StageTeachingView';
import { StageTestView } from './components/StageTestView';
import { ResultPortal } from './components/ResultPortal';
import { GraduationExamView } from './components/GraduationExamView';
import { CourseCompletionCertificateModal } from './components/CourseCompletionCertificateModal';
import { Footer } from './components/Footer';
import { useAuth } from './context/AuthContext';
import { AuthModal } from './components/AuthModal';
import { HomePage } from './components/HomePage';
import { CookieConsentModal } from './components/CookieConsentModal';
import { CurriculumReviewView } from './components/CurriculumReviewView';
import { AdminDashboard } from './components/AdminDashboard';
import { AboutView } from './components/AboutView';
import { PrivacyPolicyView } from './components/PrivacyPolicyView';
import { OwnerManagementView } from './components/OwnerManagementView';
import { SettingsView } from './components/SettingsView';
import { WorkerDashboard } from './components/WorkerDashboard';
import { RoleAccessSidebar } from './components/RoleAccessSidebar';
import { CertificateVerificationPage } from './components/CertificateVerificationPage';
import { ProctorDashboard } from './components/ProctorDashboard';
import { apiUrl } from './lib/api';

type AppView = 'home' | 'stage' | 'test' | 'results' | 'exam' | 'about' | 'privacy-policy' | 'settings' | 'admin' | 'curriculum-review' | 'owner-management' | 'worker-dashboard' | 'proctor-dashboard' | 'certificate-verification';

export default function App() {
  const verificationCredentialId = window.location.pathname.match(/^\/verify-certificate\/([^/]+)\/?$/)?.[1] || '';
  const { 
    user, 
    profile, 
    loading: authLoading,
    authModalOpen, 
    setAuthModalOpen, 
    syncCourseProgressToCloud, 
    loadCourseProgressFromCloud,
    syncCurrentCourseToCloud,
    loadMostRecentCourseIdFromCloud,
    loadTestResultsFromCloud,
    recordAcademicActivity,
    clearPendingMalpracticeRewrite,
    signOut,
  } = useAuth();

  // Saved active course or default to Python backend
  const [selectedCourse, setSelectedCourse] = useState<LanguageCourse>(() => {
    try {
      const saved = localStorage.getItem('kieltech_selected_course');
      if (saved) {
        const parsed = JSON.parse(saved);
        const match = COURSES.find((c) => c.id === parsed.id);
        if (match) return match;
      }
    } catch {}
    return COURSES[0]; // Python default (CS-301)
  });
  const previousCourseId = useRef(selectedCourse.id);
  const restoredAccountId = useRef<string | null>(null);

  // Track if welcome modal should show (track and course selection)
  const [showWelcomeModal, setShowWelcomeModal] = useState<boolean>(false);

  // Cookie consent state
  const [hasAcceptedCookies, setHasAcceptedCookies] = useState<boolean>(() => {
    try {
      return !!localStorage.getItem('kieltech_cookie_consent');
    } catch {
      return false;
    }
  });

  // Cookie Modal display state
  const [showCookieModal, setShowCookieModal] = useState<boolean>(false);

  // Onboarding sequence tracker ('auth' -> 'cookies' -> 'track_select')
  const [isOnboardingFlow, setIsOnboardingFlow] = useState<boolean>(false);
  const [loadedProgressKey, setLoadedProgressKey] = useState<string | null>(null);
  const [accountCourseRestored, setAccountCourseRestored] = useState<boolean>(false);

  // Stages for currently selected course
  const courseStages = getStagesForCourse(selectedCourse.id);
  const [currentStageId, setCurrentStageId] = useState<number>(1);

  // Active view state:
  // 'home' = institutional website overview & admissions presentation
  // 'stage' = viewing stage teachings
  // 'test' = viewing locked stage test
  // 'results' = student Academic Transcript Portal
  // 'exam' = graduation examination defense
  const [activeView, setActiveView] = useState<AppView>(
    verificationCredentialId ? 'certificate-verification' : 'home',
  );
  const lastViewedStageActivity = useRef<string | null>(null);

  // Mobile sidebar toggle state
  const [isSidebarOpenMobile, setIsSidebarOpenMobile] = useState<boolean>(false);
  const [isRoleSidebarOpen, setIsRoleSidebarOpen] = useState(false);
  const [isAssessmentInProgress, setIsAssessmentInProgress] = useState(false);

  // Laptop / Desktop sidebar toggle state (persisted in localStorage, default true)
  const [isSidebarOpenDesktop, setIsSidebarOpenDesktop] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('kieltech_sidebar_desktop_open');
      return saved !== null ? saved === 'true' : true;
    } catch {
      return true;
    }
  });

  const handleToggleSidebar = () => {
    // If on small screen / mobile viewport, toggle mobile drawer
    if (window.innerWidth < 1024) {
      setIsSidebarOpenMobile((prev) => !prev);
    } else {
      // On laptop / desktop viewport, toggle collapsible sidebar
      setIsSidebarOpenDesktop((prev) => {
        const next = !prev;
        try {
          localStorage.setItem('kieltech_sidebar_desktop_open', String(next));
        } catch {}
        return next;
      });
    }
  };

  const [activeCertificate, setActiveCertificate] = useState<CertificateData | null>(null);
  const [isIssuingCertificate, setIsIssuingCertificate] = useState(false);
  const [certificateIssueError, setCertificateIssueError] = useState<string | null>(null);

  // Global Theme: 'dark' (default) or 'light' (high-contrast University Light), persisted in localStorage
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const savedTheme = localStorage.getItem('kieltech_theme');
      if (savedTheme === 'light' || savedTheme === 'dark') {
        return savedTheme;
      }
    } catch {}
    return 'dark';
  });

  // Persist theme to localStorage and document root
  useEffect(() => {
    try {
      localStorage.setItem('kieltech_theme', theme);
      if (theme === 'light') {
        document.documentElement.classList.add('theme-light');
      } else {
        document.documentElement.classList.remove('theme-light');
      }
    } catch {}
  }, [theme]);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  // Completed stage IDs stored in state and localStorage
  const [completedStageIds, setCompletedStageIds] = useState<number[]>(() => {
    try {
      const key = `kieltech_completed_stages_${selectedCourse.id}`;
      const saved = localStorage.getItem(key);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Unlocked stage IDs start with [1]; later stages unlock after the previous stage assessment.
  const [unlockedStageIds, setUnlockedStageIds] = useState<number[]>(() => {
    try {
      const key = `kieltech_unlocked_stages_${selectedCourse.id}`;
      const saved = localStorage.getItem(key);
      return saved ? JSON.parse(saved) : [1];
    } catch {
      return [1];
    }
  });

  // Legacy course progression flag for a passed final exam.
  const [hasGraduatedCourse, setHasGraduatedCourse] = useState<boolean>(() => {
    try {
      const key = `kieltech_graduated_${selectedCourse.id}`;
      return localStorage.getItem(key) === 'true';
    } catch {
      return false;
    }
  });

  // Test Results Record stored per user in localStorage
  const [testResults, setTestResults] = useState<TestResultRecord[]>(() => {
    try {
      const saved = localStorage.getItem('kieltech_student_test_results');
      if (!saved) return [];
      const storedResults = JSON.parse(saved) as TestResultRecord[];
      return Array.isArray(storedResults)
        ? storedResults.map((result) => ({ ...result, verificationVersion: undefined }))
        : [];
    } catch {
      return [];
    }
  });

  // Bookmarked lessons/modules stored per student across courses in localStorage
  const [bookmarkedLessons, setBookmarkedLessons] = useState<BookmarkedLesson[]>(() => {
    try {
      const saved = localStorage.getItem('kieltech_bookmarked_lessons');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (!user) {
      restoredAccountId.current = null;
      setAccountCourseRestored(false);
      setLoadedProgressKey(null);
      return;
    }

    if (!profile || restoredAccountId.current === user.uid) return;
    restoredAccountId.current = user.uid;
    let isCurrent = true;
    setAccountCourseRestored(false);

    const restoreCourse = async () => {
      let courseId = profile.currentCourseId;
      if (!courseId) {
        try {
          const savedSelection = localStorage.getItem('kieltech_selected_course');
          if (savedSelection) courseId = JSON.parse(savedSelection).id;
        } catch {}
      }
      if (!courseId) courseId = await loadMostRecentCourseIdFromCloud() || undefined;
      if (!isCurrent) return;

      const savedCourse = COURSES.find((course) => course.id === courseId);
      if (savedCourse) {
        setSelectedCourse(savedCourse);
        setActiveView('stage');
        if (!profile.currentCourseId) {
          syncCurrentCourseToCloud(savedCourse.id)
            .catch((error) => console.error('Could not restore the saved course to the student account:', error));
        }
        let acceptedOnThisDevice = false;
        try {
          acceptedOnThisDevice = Boolean(localStorage.getItem('kieltech_cookie_consent'));
        } catch {}
        if (!acceptedOnThisDevice) setShowCookieModal(true);
      }
      setAccountCourseRestored(true);
    };

    restoreCourse()
      .catch((error) => {
        console.error('Could not restore the student course from the account:', error);
        if (isCurrent) setAccountCourseRestored(true);
      });

    return () => {
      isCurrent = false;
    };
  }, [user, profile, loadMostRecentCourseIdFromCloud, syncCurrentCourseToCloud]);

  useEffect(() => {
    if (authLoading || !user) return;
    let isCurrent = true;
    loadTestResultsFromCloud()
      .then((cloudResults) => {
        if (!isCurrent) return;
        setTestResults((currentResults) => {
          const resultsById = new Map(currentResults.map((result) => [result.id, result]));
          cloudResults.forEach((result) => resultsById.set(result.id, result));
          return Array.from(resultsById.values()).sort((first, second) => second.timestamp - first.timestamp);
        });
      })
      .catch((error) => console.error('Could not load academic results from the student account:', error));
    return () => {
      isCurrent = false;
    };
  }, [authLoading, user, loadTestResultsFromCloud]);

  // Sync bookmarkedLessons to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('kieltech_bookmarked_lessons', JSON.stringify(bookmarkedLessons));
    } catch {}
  }, [bookmarkedLessons]);

  const handleToggleBookmark = (item: Omit<BookmarkedLesson, 'savedAt'>) => {
    const exists = bookmarkedLessons.some((bookmark) => bookmark.id === item.id);
    setBookmarkedLessons((previous) => exists
      ? previous.filter((bookmark) => bookmark.id !== item.id)
      : [{ ...item, savedAt: Date.now() }, ...previous]);
    recordAcademicActivity({
      type: exists ? 'lesson-unbookmarked' : 'lesson-bookmarked',
      courseId: selectedCourse.id,
      courseName: selectedCourse.name,
      stageId: item.stageId,
      lessonTitle: item.title,
    });
  };

  const handleRemoveBookmark = (lessonId: string) => {
    const bookmark = bookmarkedLessons.find((item) => item.id === lessonId);
    setBookmarkedLessons((prev) => prev.filter((b) => b.id !== lessonId));
    if (bookmark) {
      recordAcademicActivity({
        type: 'lesson-unbookmarked',
        courseId: bookmark.courseId,
        courseName: bookmark.courseName,
        stageId: bookmark.stageId,
        lessonTitle: bookmark.title,
      });
    }
  };

  const handleSelectBookmarkedLesson = (lesson: BookmarkedLesson) => {
    // If the bookmark is from another course, optionally switch course if available
    const matchingCourse = COURSES.find((c) => c.id === lesson.courseId || c.courseCode === lesson.courseId || c.name === lesson.courseName);
    if (matchingCourse && matchingCourse.id !== selectedCourse.id) {
      setSelectedCourse(matchingCourse);
    }
    setCurrentStageId(lesson.stageId);
    setActiveView('stage');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Sync completion and unlock states when course changes
  useEffect(() => {
    try {
      localStorage.setItem('kieltech_selected_course', JSON.stringify(selectedCourse));
    } catch {}

    if (previousCourseId.current === selectedCourse.id) return;
    previousCourseId.current = selectedCourse.id;

    try {
      const keyCompleted = `kieltech_completed_stages_${selectedCourse.id}`;
      const savedCompleted = localStorage.getItem(keyCompleted);
      setCompletedStageIds(savedCompleted ? JSON.parse(savedCompleted) : []);

      const keyUnlocked = `kieltech_unlocked_stages_${selectedCourse.id}`;
      const savedUnlocked = localStorage.getItem(keyUnlocked);
      setUnlockedStageIds(savedUnlocked ? JSON.parse(savedUnlocked) : [1]);

      const keyGrad = `kieltech_graduated_${selectedCourse.id}`;
      setHasGraduatedCourse(localStorage.getItem(keyGrad) === 'true');

      setCurrentStageId(1);
      setActiveView('stage');
    } catch {}
  }, [selectedCourse]);

  // Sync completedStageIds to localStorage
  useEffect(() => {
    try {
      const key = `kieltech_completed_stages_${selectedCourse.id}`;
      localStorage.setItem(key, JSON.stringify(completedStageIds));
    } catch {}
  }, [completedStageIds, selectedCourse.id]);

  // Sync unlockedStageIds to localStorage
  useEffect(() => {
    try {
      const key = `kieltech_unlocked_stages_${selectedCourse.id}`;
      localStorage.setItem(key, JSON.stringify(unlockedStageIds));
    } catch {}
  }, [unlockedStageIds, selectedCourse.id]);

  // Sync hasGraduatedCourse to localStorage
  useEffect(() => {
    try {
      const key = `kieltech_graduated_${selectedCourse.id}`;
      localStorage.setItem(key, hasGraduatedCourse ? 'true' : 'false');
    } catch {}
  }, [hasGraduatedCourse, selectedCourse.id]);

  // Sync testResults to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('kieltech_student_test_results', JSON.stringify(testResults));
    } catch {}
  }, [testResults]);

  // Load cloud progress before allowing local state to be written back to the account.
  useEffect(() => {
    if (!user || profile?.currentCourseId !== selectedCourse.id) return;
    const progressKey = `${user.uid}:${selectedCourse.id}`;
    let isCurrent = true;
    setLoadedProgressKey(null);
    loadCourseProgressFromCloud(selectedCourse.id)
      .then((cloudData) => {
        if (!isCurrent) return;
        if (cloudData) {
          if (typeof cloudData.currentStageId === 'number') setCurrentStageId(cloudData.currentStageId);
          if (Array.isArray(cloudData.completedStageIds)) {
            setCompletedStageIds((previous) => Array.from(new Set([...previous, ...cloudData.completedStageIds!])));
          }
          if (Array.isArray(cloudData.unlockedStageIds)) {
            setUnlockedStageIds((previous) => Array.from(new Set([...previous, ...cloudData.unlockedStageIds!])));
          }
          if (cloudData.defensePassed) setHasGraduatedCourse(true);
        }
        setLoadedProgressKey(progressKey);
      })
      .catch((error) => console.error('Could not load course progress from the student account:', error));
    return () => {
      isCurrent = false;
    };
  }, [user, profile?.currentCourseId, selectedCourse.id, loadCourseProgressFromCloud]);

  // Sync course progress to Cloud Firestore on progress change
  useEffect(() => {
    if (!user || profile?.currentCourseId !== selectedCourse.id || loadedProgressKey !== `${user.uid}:${selectedCourse.id}`) return;
    syncCourseProgressToCloud(selectedCourse.id, {
      currentStageId,
      completedStageIds,
      unlockedStageIds,
      defensePassed: hasGraduatedCourse,
    }).catch((error) => console.error('Could not save course progress to the student account:', error));
  }, [user, profile?.currentCourseId, loadedProgressKey, selectedCourse.id, completedStageIds, unlockedStageIds, hasGraduatedCourse, currentStageId, syncCourseProgressToCloud]);

  // Handlers for Home Page Onboarding Flow (Get Started -> Auth -> Cookies -> Track Selection)
  const handleGetStarted = () => {
    setIsOnboardingFlow(true);
    // 1. If not logged in yet -> Open Sign In / Sign Up Modal
    if (!user) {
      setAuthModalOpen(true);
      return;
    }

    // 2. If logged in but hasn't confirmed cookie preferences -> Open Cookie Consent
    if (!hasAcceptedCookies) {
      setShowCookieModal(true);
      return;
    }

    // 3. Logged in and cookies accepted -> Open Course & Track Selection
    setShowWelcomeModal(true);
  };

  // Automatically advance onboarding when student signs in
  useEffect(() => {
    if (user && profile && accountCourseRestored && isOnboardingFlow) {
      setAuthModalOpen(false);
      if (!hasAcceptedCookies) {
        setShowCookieModal(true);
      } else {
        const savedCourse = COURSES.find((course) => course.id === profile.currentCourseId);
        if (savedCourse) {
          setSelectedCourse(savedCourse);
          setActiveView('stage');
          setShowWelcomeModal(false);
        } else {
          setShowWelcomeModal(true);
        }
        setIsOnboardingFlow(false);
      }
    }
  }, [user, profile, accountCourseRestored, isOnboardingFlow, hasAcceptedCookies, setAuthModalOpen]);

  // Proceed as guest from AuthModal
  const handleContinueAsGuest = () => {
    setAuthModalOpen(false);
    if (!hasAcceptedCookies) {
      setShowCookieModal(true);
    } else {
      setShowWelcomeModal(true);
      setIsOnboardingFlow(false);
    }
  };

  // Handle Cookie Acceptance
  const handleAcceptCookies = () => {
    setHasAcceptedCookies(true);
    setShowCookieModal(false);
    const savedCourse = COURSES.find((course) => course.id === profile?.currentCourseId);
    if (user && savedCourse) {
      setSelectedCourse(savedCourse);
      setActiveView('stage');
      setIsOnboardingFlow(false);
    } else {
      setShowWelcomeModal(true);
    }
  };

  // Handle course selection from Welcome Modal
  const handleSelectLanguage = (course: LanguageCourse) => {
    setSelectedCourse(course);
    setShowWelcomeModal(false);
    setIsOnboardingFlow(false);
    setActiveView('stage');
    recordAcademicActivity({
      type: 'course-selected',
      courseId: course.id,
      courseName: course.name,
    });
    if (user) {
      syncCurrentCourseToCloud(course.id)
        .catch((error) => console.error('Could not save the selected course to the student account:', error));
    }
    try {
      localStorage.setItem('kieltech_has_visited', 'true');
    } catch {}
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Record a completed test or graduation exam
  const handleRecordTestResult = (record: TestResultRecord) => {
    if (record.verificationVersion !== 1) {
      console.error('Ignored an assessment result that was not verified by the assessment service.');
      return;
    }
    recordAcademicActivity({
      type: 'assessment-submitted',
      courseId: record.courseId,
      courseName: record.courseName,
      stageId: record.stageId,
      assessmentType: record.type,
      score: record.score,
      totalQuestions: record.totalQuestions,
      percentage: record.percentage,
      passed: record.passed,
    });
    setTestResults((prev) => [record, ...prev]);
    if (record.passed) {
      clearPendingMalpracticeRewrite(record.courseId, record.type, record.stageId);
    }

    // If passed stage test, mark stage as completed
    if (record.type === 'stage_test' && record.passed && record.stageId) {
      setCompletedStageIds((prev) =>
        prev.includes(record.stageId!) ? prev : [...prev, record.stageId!]
      );
    }

    // Preserve the legacy progress flag for older saved records.
    if (record.type === 'graduation_exam' && record.passed) {
      setHasGraduatedCourse(true);
    }
  };

  const handleSelectStage = (stageId: number) => {
    setCurrentStageId(stageId);
    setActiveView('stage');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    if (!user || activeView !== 'stage') return;
    const activityKey = `${user.uid}:${selectedCourse.id}:${currentStageId}`;
    if (lastViewedStageActivity.current === activityKey) return;
    lastViewedStageActivity.current = activityKey;
    recordAcademicActivity({
      type: 'stage-viewed',
      courseId: selectedCourse.id,
      courseName: selectedCourse.name,
      stageId: currentStageId,
    });
  }, [user, activeView, selectedCourse.id, selectedCourse.name, currentStageId, recordAcademicActivity]);

  const currentStage =
    courseStages.find((s) => s.id === currentStageId) || courseStages[0];
  const [currentTime, setCurrentTime] = useState(Date.now());

  useEffect(() => {
    if (!profile?.suspendedUntil) return undefined;
    const timer = window.setTimeout(
      () => setCurrentTime(Date.now()),
      Math.max(0, profile.suspendedUntil - Date.now() + 1000),
    );
    return () => window.clearTimeout(timer);
  }, [profile?.suspendedUntil]);

  const graduationExam = getGraduationExamForCourse(selectedCourse.id);
  const verifiedCourseResults = testResults.filter((result) => (
    result.courseId === selectedCourse.id && result.verificationVersion === 1
  ));
  const havePassedAllStageAssessments = courseStages.every((stage) => verifiedCourseResults.some((result) => (
    result.type === 'stage_test' && result.stageId === stage.id && result.passed
  )));
  const isCourseCompleted = havePassedAllStageAssessments && verifiedCourseResults.some((result) => (
    result.courseId === selectedCourse.id && result.verificationVersion === 1
    && result.type === 'graduation_exam' && result.passed
  ));
  const hasVerifiedPassedFinalExam = verifiedCourseResults.some((result) => (
    result.type === 'graduation_exam' && result.passed
  ));

  // Check if current stage has passed its mid-way test
  const isCurrentStageTestPassed = verifiedCourseResults.some((result) => (
    result.stageId === currentStage.id && result.type === 'stage_test' && result.passed
  ));

  const handleOpenCourseCertificate = async () => {
    setCertificateIssueError(null);
    if (!user) {
      setAuthModalOpen(true);
      return;
    }

    setIsIssuingCertificate(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(apiUrl('/api/certificates/issue'), {
        method: 'POST',
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ courseId: selectedCourse.id }),
      });
      const result = response.headers.get('content-type')?.includes('application/json')
        ? await response.json() as CertificateData & { error?: string }
        : null;
      if (!response.ok) {
        throw new Error(result?.error || 'The completion certificate could not be issued.');
      }
      if (!result
        || typeof result.credentialId !== 'string'
        || typeof result.studentName !== 'string'
        || typeof result.courseId !== 'string'
        || typeof result.courseName !== 'string'
        || typeof result.courseCode !== 'string'
        || typeof result.issuedAt !== 'string'
        || typeof result.verificationUrl !== 'string') {
        throw new Error('The certificate service returned an invalid credential.');
      }
      setActiveCertificate(result);
    } catch (error) {
      console.error('Could not issue the course-completion certificate:', error);
      setCertificateIssueError(error instanceof Error
        ? error.message
        : 'The completion certificate could not be issued.');
    } finally {
      setIsIssuingCertificate(false);
    }
  };

  const isStaffRole = profile?.role === 'admin' || profile?.role === 'owner';
  const canAccessOperations = activeView === 'admin' || activeView === 'curriculum-review'
    ? isStaffRole
    : activeView === 'owner-management'
      ? profile?.role === 'owner'
      : activeView === 'proctor-dashboard'
        ? profile?.role === 'proctor' || profile?.role === 'owner'
      : profile?.role === 'owner' || !!profile?.assignedVacancy;
  const pendingRewrite = profile?.pendingMalpracticeRewrite;
  const pendingRewriteCourseName = pendingRewrite
    ? COURSES.find((course) => course.id === pendingRewrite.courseId)?.name || pendingRewrite.courseId
    : '';

  if (profile?.suspendedUntil && profile.suspendedUntil > currentTime) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-100">
        <section className="max-w-lg space-y-4 rounded-2xl border border-rose-500/40 bg-rose-950/30 p-8 text-center" role="alert">
          <h1 className="text-2xl font-black text-rose-100">Student account suspended</h1>
          <div className="rounded-xl border border-rose-400/20 bg-slate-950/40 px-4 py-3">
            <p className="font-semibold text-slate-300 line-through decoration-rose-400 decoration-2">
              {profile.displayName || 'Student account'}
            </p>
            {profile.email && (
              <p className="mt-1 text-sm text-slate-400 line-through decoration-rose-400 decoration-2">
                {profile.email}
              </p>
            )}
          </div>
          <p className="text-sm leading-6 text-rose-100">
            A second assessment was tagged for malpractice. Suspended — return{' '}
            <time dateTime={new Date(profile.suspendedUntil).toISOString()}>
              {new Date(profile.suspendedUntil).toLocaleString()}
            </time>
            . Contact the school if you believe this is an error.
          </p>
          <button
            className="rounded-lg border border-rose-300/40 px-4 py-2 text-sm font-semibold text-rose-100 hover:bg-rose-900/50"
            onClick={() => void signOut()}
            type="button"
          >
            Sign out
          </button>
        </section>
      </main>
    );
  }

  return (
    <div className={`min-h-screen ${theme === 'light' ? 'theme-light bg-slate-50 text-slate-900' : 'bg-slate-950 text-slate-100'} flex flex-col font-sans selection:bg-amber-400/20 selection:text-amber-200 transition-colors duration-200`}>
      {/* Student Authentication Modal (Google & Email Sign-In) */}
      <AuthModal
        isOpen={authModalOpen}
        onClose={() => {
          setAuthModalOpen(false);
          setIsOnboardingFlow(false);
        }}
        onContinueAsGuest={handleContinueAsGuest}
      />

      {pendingRewrite && (
        <div className="mx-auto mt-4 w-full max-w-5xl rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-100" role="alert">
          You must complete a rewrite of {pendingRewriteCourseName}
          {pendingRewrite.type === 'stage_test' && typeof pendingRewrite.stageId === 'number'
            ? ` — Stage ${pendingRewrite.stageId} assessment`
            : ' — graduation exam'}
          {' '}before starting another assessment. The malpractice-tagged attempt receives no grade or GP credit.
        </div>
      )}

      {/* Academic Cookie & Session Storage Modal */}
      <CookieConsentModal
        isOpen={showCookieModal && !isAssessmentInProgress}
        onAccept={handleAcceptCookies}
        onClose={() => setShowCookieModal(false)}
      />

      {activeCertificate && !isAssessmentInProgress && (
        <CourseCompletionCertificateModal
          isOpen={!!activeCertificate}
          onClose={() => setActiveCertificate(null)}
          certificate={activeCertificate}
        />
      )}
      {certificateIssueError && !isAssessmentInProgress && (
        <div
          className="fixed right-4 top-24 z-[60] flex max-w-md items-start gap-3 rounded-xl border border-rose-500/40 bg-rose-950 p-4 text-sm text-rose-100 shadow-2xl"
          role="alert"
        >
          <p className="flex-1">{certificateIssueError}</p>
          <button
            aria-label="Dismiss certificate message"
            className="rounded px-2 text-rose-200 hover:bg-rose-900"
            onClick={() => setCertificateIssueError(null)}
            type="button"
          >
            ×
          </button>
        </div>
      )}

      {/* Welcome Modal for track & language selection */}
      <WelcomeModal
        isOpen={showWelcomeModal && !isAssessmentInProgress}
        onSelectLanguage={handleSelectLanguage}
      />

      {/* Top Navigation Bar */}
      {!isAssessmentInProgress && <Navbar
        onBrandClick={() => {
          setActiveView('home');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        activeView={activeView}
        onNavigateHome={() => {
          setActiveView('home');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        courseName={selectedCourse.name}
        courseCode={selectedCourse.courseCode}
        categoryName={selectedCourse.category}
        completedStagesCount={completedStageIds.length}
        totalStages={courseStages.length}
        isCourseCompleted={isCourseCompleted}
        isIssuingCertificate={isIssuingCertificate}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        isSidebarOpen={isSidebarOpenDesktop}
        onToggleSidebar={handleToggleSidebar}
        onOpenMobileSidebar={() => setIsSidebarOpenMobile(true)}
        onSwitchTrack={() => setShowWelcomeModal(true)}
        onOpenCertificate={handleOpenCourseCertificate}
        onOpenResults={() => {
          setActiveView('results');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenRoleDashboard={() => {
          if (profile?.role === 'admin' || profile?.role === 'owner') {
            setActiveView('admin');
          } else if (profile?.assignedVacancy) {
            setActiveView('worker-dashboard');
          }
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />}
      {/* Primary Layout Router: Home Page vs Academic Workspace */}
      {activeView === 'certificate-verification' ? (
        <CertificateVerificationPage credentialId={verificationCredentialId} />
      ) : activeView === 'home' ? (
        <main className="flex-1 w-full min-w-0">
          <HomePage
            onGetStarted={handleGetStarted}
            onExploreCurriculum={handleGetStarted}
            onSelectCourseDirect={(course) => {
              if (user) {
                setSelectedCourse(course);
              }
              handleGetStarted();
            }}
            currentCourse={selectedCourse}
          />
        </main>
      ) : activeView === 'admin' || activeView === 'curriculum-review' || activeView === 'owner-management' || activeView === 'worker-dashboard' || activeView === 'proctor-dashboard' ? (
        canAccessOperations ? (
          <div className="mx-auto flex w-full max-w-7xl flex-1 transition-all duration-300">
            <Sidebar
              course={selectedCourse}
              stages={courseStages}
              currentStageId={currentStageId}
              completedStageIds={completedStageIds}
              unlockedStageIds={unlockedStageIds}
              activeView={activeView}
              hasCompletedCourse={isCourseCompleted}
              bookmarkedLessons={bookmarkedLessons}
              onSelectStage={handleSelectStage}
              onSelectBookmarkedLesson={handleSelectBookmarkedLesson}
              onRemoveBookmark={handleRemoveBookmark}
              onOpenResults={() => {
                setActiveView('results');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onOpenAbout={() => {
                setActiveView('about');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onOpenPrivacyPolicy={() => {
                setActiveView('privacy-policy');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onOpenSettings={() => {
                setActiveView('settings');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onOpenExam={() => {
                if (!havePassedAllStageAssessments) return;
                recordAcademicActivity({
                  type: 'degree-defense-started',
                  courseId: selectedCourse.id,
                  courseName: selectedCourse.name,
                  stageId: currentStageId,
                });
                setActiveView('exam');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onOpenCertificate={handleOpenCourseCertificate}
              onChangeCourse={() => setShowWelcomeModal(true)}
              onSelectCourse={(course) => handleSelectLanguage(course)}
              isOpenMobile={isSidebarOpenMobile}
              onCloseMobile={() => setIsSidebarOpenMobile(false)}
              isOpenDesktop={isSidebarOpenDesktop}
              onToggleDesktop={handleToggleSidebar}
            />
            <main className="relative min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
              <div className="relative mb-5 flex justify-end">
                <button
                  aria-controls="role-access-sidebar"
                  aria-expanded={isRoleSidebarOpen}
                  aria-label={isRoleSidebarOpen ? 'Close role navigation' : 'Open role navigation'}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${
                    isRoleSidebarOpen
                      ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200'
                      : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-500/50 hover:text-cyan-200'
                  }`}
                  onClick={() => setIsRoleSidebarOpen((open) => !open)}
                  type="button"
                >
                  <Menu aria-hidden="true" className="h-4 w-4" />
                  <span>Role menu</span>
                </button>
                <RoleAccessSidebar
                  role={profile?.role}
                  hasAssignedVacancy={!!profile?.assignedVacancy || profile?.role === 'owner'}
                  activeView={activeView}
                  isOpen={isRoleSidebarOpen}
                  onClose={() => setIsRoleSidebarOpen(false)}
                  onNavigate={(view) => {
                    const isAllowed = view === 'worker-dashboard'
                      ? profile?.role === 'owner' || !!profile?.assignedVacancy
                      : view === 'owner-management'
                        ? profile?.role === 'owner'
                        : view === 'proctor-dashboard'
                          ? profile?.role === 'proctor' || profile?.role === 'owner'
                        : profile?.role === 'admin' || profile?.role === 'owner';
                    if (!isAllowed) return;
                    setActiveView(view);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                />
              </div>
              {activeView === 'admin' ? (
                  <AdminDashboard
                      adminId={user?.uid ?? profile?.id ?? ''}
                      isOwner={profile?.role === 'owner'}
                  />
                  ) : activeView === 'owner-management' ? (
                    profile?.role === 'owner'
                      ? <OwnerManagementView />
                      : <AdminDashboard
                        adminId={user?.uid ?? profile?.id ?? ''}
                      />
                ) : activeView === 'proctor-dashboard' ? (
                  profile?.role === 'proctor' || profile?.role === 'owner'
                    ? <ProctorDashboard />
                    : null
                ) : activeView === 'worker-dashboard' ? (
                  <WorkerDashboard />
                ) : (
                  <CurriculumReviewView adminId={user?.uid ?? profile?.id ?? ''} />
                )}
            </main>
          </div>
        ) : (
          <main className="mx-auto flex w-full max-w-2xl flex-1 items-center justify-center px-4 py-12">
            <section className="w-full rounded-2xl border border-rose-500/30 bg-rose-950/20 p-6 text-center">
              <h1 className="text-xl font-bold text-white">Admin access required</h1>
              <p className="mt-2 text-sm leading-6 text-slate-300">
                This page is available to authorized administrators, the CEO &amp; Founder, or workers with an active job assignment.
              </p>
              <button
                className="mt-5 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-300"
                onClick={() => setActiveView('home')}
                type="button"
              >
                Return home
              </button>
            </section>
          </main>
        )
      ) : (
        <div className={isAssessmentInProgress
          ? 'flex-1 w-full transition-all duration-300'
          : 'flex-1 flex max-w-7xl w-full mx-auto transition-all duration-300'}>
          {!isAssessmentInProgress && <Sidebar
            course={selectedCourse}
            stages={courseStages}
            currentStageId={currentStageId}
            completedStageIds={completedStageIds}
            unlockedStageIds={unlockedStageIds}
            activeView={activeView}
            hasCompletedCourse={isCourseCompleted}
            bookmarkedLessons={bookmarkedLessons}
            onSelectStage={handleSelectStage}
            onSelectBookmarkedLesson={handleSelectBookmarkedLesson}
            onRemoveBookmark={handleRemoveBookmark}
            onOpenResults={() => {
              setActiveView('results');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenAbout={() => {
              setActiveView('about');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenPrivacyPolicy={() => {
              setActiveView('privacy-policy');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenSettings={() => {
              setActiveView('settings');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenExam={() => {
              if (!havePassedAllStageAssessments) return;
              recordAcademicActivity({
                type: 'degree-defense-started',
                courseId: selectedCourse.id,
                courseName: selectedCourse.name,
                stageId: currentStageId,
              });
              setActiveView('exam');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenCertificate={handleOpenCourseCertificate}
            onChangeCourse={() => setShowWelcomeModal(true)}
            onSelectCourse={(course) => handleSelectLanguage(course)}
            isOpenMobile={isSidebarOpenMobile}
            onCloseMobile={() => setIsSidebarOpenMobile(false)}
            isOpenDesktop={isSidebarOpenDesktop}
            onToggleDesktop={() => handleToggleSidebar()}
          />}

          {/* Content Pane */}
          <main className={`flex-1 p-4 sm:p-6 lg:p-8 min-w-0 ${isAssessmentInProgress ? 'mx-auto w-full max-w-5xl' : ''}`}>
          {activeView === 'about' && <AboutView />}
          {activeView === 'privacy-policy' && <PrivacyPolicyView />}
          {activeView === 'settings' && <SettingsView theme={theme} onToggleTheme={handleToggleTheme} />}
          {/* View 1: Normal Stage Teachings */}
          {activeView === 'stage' && (
            <StageTeachingView
              courseId={selectedCourse.id}
              user={user}
              onRequestSignIn={() => setAuthModalOpen(true)}
              userId={user?.uid}
              onNavigateToStage={(stageId) => {
                setCurrentStageId(stageId);
                setActiveView('stage');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              courseName={selectedCourse.name}
              courseCode={selectedCourse.courseCode}
              department={selectedCourse.department}
              stage={currentStage}
              isStageTestPassed={isCurrentStageTestPassed}
              canTakeFinalExam={havePassedAllStageAssessments}
              hasVerifiedPassedFinalExam={hasVerifiedPassedFinalExam}
              bookmarkedLessonIds={bookmarkedLessons.map((b) => b.id)}
              onToggleBookmark={handleToggleBookmark}
              onReadyForTest={() => {
                recordAcademicActivity({
                  type: 'stage-test-started',
                  courseId: selectedCourse.id,
                  courseName: selectedCourse.name,
                  stageId: currentStageId,
                });
                setActiveView('test');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onReadyToGraduate={() => {
                if (!havePassedAllStageAssessments) return;
                recordAcademicActivity({
                  type: 'degree-defense-started',
                  courseId: selectedCourse.id,
                  courseName: selectedCourse.name,
                  stageId: currentStageId,
                });
                setActiveView('exam');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}

          {/* View 2: Locked Stage Test */}
          {activeView === 'test' && (
            <StageTestView
              courseId={selectedCourse.id}
              courseName={selectedCourse.name}
              stage={currentStage}
              onSubmitResult={handleRecordTestResult}
              onAttemptLockChange={setIsAssessmentInProgress}
              onReturnToStage={() => {
                setActiveView('stage');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}

          {/* View 3: Result Portal */}
          {activeView === 'results' && (
            <ResultPortal
              courseName={selectedCourse.name}
              courseCode={selectedCourse.courseCode}
              department={selectedCourse.department}
              results={testResults.filter((r) => r.courseId === selectedCourse.id)}
              isCourseCompleted={isCourseCompleted}
              isIssuingCertificate={isIssuingCertificate}
              onIssueCertificate={() => void handleOpenCourseCertificate()}
              onBackToCourse={() => {
                setActiveView('stage');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onClearHistory={() => {
                setTestResults((prev) => prev.filter((r) => r.courseId !== selectedCourse.id));
              }}
            />
          )}

          {/* View 4: Graduation Examination with Code Playground */}
          {activeView === 'exam' && havePassedAllStageAssessments && (
            <GraduationExamView
              courseId={selectedCourse.id}
              courseName={selectedCourse.name}
              exam={graduationExam}
              onSubmitResult={handleRecordTestResult}
              onAttemptLockChange={setIsAssessmentInProgress}
              onBackToCourse={() => {
                setActiveView('stage');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}

          {activeView === 'exam' && !havePassedAllStageAssessments && (
            <div className="mx-auto max-w-2xl rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 text-center">
              <h2 className="text-lg font-bold text-white">Stage assessments required</h2>
              <p className="mt-2 text-sm text-slate-300">
                Pass every stage assessment with a verified result to unlock the course final assessment.
              </p>
              <button
                type="button"
                onClick={() => setActiveView('stage')}
                className="mt-4 rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-amber-300"
              >
                Return to course
              </button>
            </div>
          )}

        </main>
      </div>
      )}

      {!isAssessmentInProgress && <Footer
        onBrandClick={() => {
          setActiveView('home');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenCookies={() => setShowCookieModal(true)}
      />}
    </div>
  );
}
