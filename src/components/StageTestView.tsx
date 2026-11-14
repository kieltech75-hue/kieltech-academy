import React, { useState, useEffect, useRef } from 'react';
import { AssessmentQuestion, CourseStage, TestResultRecord } from '../types/curriculum';
import { 
  ShieldCheck, 
  AlertCircle, 
  CheckCircle2, 
  XCircle, 
  ArrowRight, 
  Sparkles,
  Timer,
  Clock
} from 'lucide-react';
import { IncompleteSubmissionModal } from './IncompleteSubmissionModal';
import { useAuth } from '../context/AuthContext';
import { assessmentErrorMessage, startAssessment, submitAssessment } from '../lib/assessments';
import {
  AssessmentIntegrityNotice,
  ASSESSMENT_INTEGRITY_NOTICE_VERSION,
} from './AssessmentIntegrityNotice';
import { AssessmentIntegrityPanel } from './AssessmentIntegrityPanel';
import { useAssessmentIntegrity } from '../hooks/useAssessmentIntegrity';
import { AssessmentProctoringSetup } from './AssessmentProctoringSetup';
import { AutomatedAssessmentWarningDialog } from './AutomatedAssessmentWarningDialog';
import { useAutomatedAssessmentWarnings } from '../hooks/useAutomatedAssessmentWarnings';

interface StageTestViewProps {
  courseId: string;
  courseName: string;
  stage: CourseStage;
  onSubmitResult: (record: TestResultRecord) => void;
  onAttemptLockChange: (locked: boolean) => void;
  onReturnToStage: () => void;
}

export const StageTestView: React.FC<StageTestViewProps> = ({
  courseId,
  courseName,
  stage,
  onSubmitResult,
  onAttemptLockChange,
  onReturnToStage,
}) => {
  const { midStageTest } = stage;
  const { user, setAuthModalOpen, markAccountSuspended } = useAuth();
  const [questions, setQuestions] = useState<AssessmentQuestion[]>([]);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [isStartingAttempt, setIsStartingAttempt] = useState(false);
  const [assessmentError, setAssessmentError] = useState<string | null>(null);
  const [attemptRequest, setAttemptRequest] = useState(0);
  const [integrityNoticeAccepted, setIntegrityNoticeAccepted] = useState(false);
  const [proctoringSetupComplete, setProctoringSetupComplete] = useState(false);
  const [assessmentStarted, setAssessmentStarted] = useState(false);
  const [proctorConnected, setProctorConnected] = useState(false);
  const [malpracticeSubmitted, setMalpracticeSubmitted] = useState(false);

  // Stage assessment time limit.
  const TEST_DURATION_SECONDS = 30 * 60;
  const [timeLeft, setTimeLeft] = useState<number>(TEST_DURATION_SECONDS);
  const [attemptExpiresAt, setAttemptExpiresAt] = useState<number | null>(null);
  const [isTimeUp, setIsTimeUp] = useState<boolean>(false);

  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [submittedResult, setSubmittedResult] = useState<TestResultRecord | null>(null);
  const [isSubmitConfirmationOpen, setIsSubmitConfirmationOpen] = useState(false);
  const { track: trackIntegrityEvent, flush: flushIntegrityEvents, syncError: integritySyncError, isOnline } = useAssessmentIntegrity(
    user,
    submittedResult || malpracticeSubmitted || !assessmentStarted ? null : attemptId,
  );
  const automatedWarnings = useAutomatedAssessmentWarnings(user, attemptId, assessmentStarted, (suspendedUntil) => {
    setMalpracticeSubmitted(true);
    setAssessmentStarted(false);
    setProctorConnected(false);
    onAttemptLockChange(false);
    if (suspendedUntil) markAccountSuspended(suspendedUntil);
  });
  const submissionStartedRef = useRef(false);
  const autoSubmitTriggeredRef = useRef(false);
  const serverClockOffsetRef = useRef(0);

  // References to access up-to-date state inside the timer callback
  const selectedAnswersRef = useRef(selectedAnswers);
  selectedAnswersRef.current = selectedAnswers;
  const submittedResultRef = useRef(submittedResult);
  submittedResultRef.current = submittedResult;

  useEffect(() => {
    let isCurrent = true;
    const beginAttempt = async () => {
      if (!integrityNoticeAccepted || !proctoringSetupComplete) {
        setIsStartingAttempt(false);
        return;
      }
      if (!user) {
        setIsStartingAttempt(false);
        setAssessmentError('Sign in before taking an assessment. Your result will be scored and saved by the assessment service.');
        setAuthModalOpen(true);
        return;
      }

      setIsStartingAttempt(true);
      setAssessmentError(null);
      onAttemptLockChange(true);
      try {
        const attempt = await startAssessment(
          user,
          courseId,
          'stage_test',
          ASSESSMENT_INTEGRITY_NOTICE_VERSION,
          'monitored',
          stage.id,
        );
        if (!isCurrent) return;
        autoSubmitTriggeredRef.current = false;
        serverClockOffsetRef.current = attempt.serverTime - Date.now();
        setAssessmentStarted(false);
        setProctorConnected(false);
        setAttemptExpiresAt(null);
        setQuestions(attempt.questions);
        setAttemptId(attempt.attemptId);
      } catch (error) {
        console.error('Could not start the verified stage assessment:', error);
        if (isCurrent) {
          onAttemptLockChange(false);
          setAssessmentError(assessmentErrorMessage(error, 'The assessment could not be started.'));
          setProctoringSetupComplete(false);
        }
      } finally {
        if (isCurrent) setIsStartingAttempt(false);
      }
    };

    void beginAttempt();
    return () => {
      isCurrent = false;
    };
  }, [user, courseId, stage.id, attemptRequest, integrityNoticeAccepted, proctoringSetupComplete, onAttemptLockChange, setAuthModalOpen]);

  const handleSubmit = async (autoSubmittedDueToTime = false) => {
    if (submittedResultRef.current || malpracticeSubmitted || submissionStartedRef.current
      || !assessmentStarted || !proctorConnected || !attemptId || !user) return;
    submissionStartedRef.current = true;
    setIsSubmitConfirmationOpen(false);
    const currentSelections = selectedAnswersRef.current;
    if (autoSubmittedDueToTime) {
      setIsTimeUp(true);
    }

    try {
      await flushIntegrityEvents();
      const record = await submitAssessment(user, attemptId, questions.map((question) => ({
        questionId: question.id,
        selectedOption: currentSelections[question.id] ?? -1,
      })));
      setAssessmentError(null);
      setSubmittedResult(record);
      onAttemptLockChange(false);
      onSubmitResult(record);
    } catch (error) {
      console.error('Could not submit the verified stage assessment:', error);
      setAssessmentError(assessmentErrorMessage(error, 'The assessment could not be submitted.'));
      submissionStartedRef.current = false;
    }
  };

  // Countdown timer effect
  useEffect(() => {
    if (submittedResult || malpracticeSubmitted || !assessmentStarted || !attemptId || attemptExpiresAt === null) return;

    const updateRemainingTime = () => {
      const remaining = Math.max(0, Math.ceil(
        (attemptExpiresAt - (Date.now() + serverClockOffsetRef.current)) / 1000,
      ));
      setTimeLeft(remaining);
      if (remaining === 0 && proctorConnected && !autoSubmitTriggeredRef.current) {
        autoSubmitTriggeredRef.current = true;
        handleSubmit(true);
      }
    };
    updateRemainingTime();
    const interval = setInterval(updateRemainingTime, 1000);
    return () => clearInterval(interval);
  }, [attemptExpiresAt, submittedResult, attemptId, assessmentStarted, malpracticeSubmitted, proctorConnected]);

  const handleSelectOption = (questionId: string, optionIndex: number) => {
    if (submittedResult || malpracticeSubmitted || !proctorConnected || isTimeUp) return;
    setSelectedAnswers((prev) => ({ ...prev, [questionId]: optionIndex }));
    trackIntegrityEvent('answer_changed');
  };

  const unansweredQuestionNumbers = questions.reduce<number[]>((unanswered, question, index) => {
    const hasAnswer = selectedAnswers[question.id] !== undefined;
    if (!hasAnswer) unanswered.push(index + 1);
    return unanswered;
  }, []);

  const requestSubmit = () => {
    if (unansweredQuestionNumbers.length > 0) {
      setIsSubmitConfirmationOpen(true);
      return;
    }
    handleSubmit();
  };

  const handleRestartAttempt = () => {
    submissionStartedRef.current = false;
    autoSubmitTriggeredRef.current = false;
    setSelectedAnswers({});
    setIsTimeUp(false);
    setSubmittedResult(null);
    setAssessmentStarted(false);
    setProctorConnected(false);
    setMalpracticeSubmitted(false);
    setAttemptId(null);
    setAttemptExpiresAt(null);
    setQuestions([]);
    setTimeLeft(TEST_DURATION_SECONDS);
    setProctoringSetupComplete(false);
    setAttemptRequest((count) => count + 1);
  };

  // Formatting minutes and seconds
  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;
  const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

  const isUrgent = timeLeft > 0 && timeLeft <= 60;
  const isCritical = timeLeft > 0 && timeLeft <= 30;

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-16">
      {!assessmentStarted && (
        <AssessmentIntegrityNotice
          accepted={integrityNoticeAccepted}
          onAccept={() => {
            setIntegrityNoticeAccepted(true);
            if (!user) {
              setAssessmentError('Sign in before taking an assessment. Your result will be scored and saved by the assessment service.');
              setAuthModalOpen(true);
            }
          }}
          starting={isStartingAttempt}
        />
      )}
      {integrityNoticeAccepted && user && !submittedResult && !malpracticeSubmitted && (
        <AssessmentProctoringSetup
          attemptActive={Boolean(attemptId && !submittedResult && !malpracticeSubmitted)}
          attemptId={attemptId}
          assessmentStarted={assessmentStarted}
          starting={isStartingAttempt}
          onStart={() => {
            setAssessmentError(null);
            setProctoringSetupComplete(true);
          }}
          onAssessmentStarted={(expiresAt, serverTime, startedQuestions) => {
            serverClockOffsetRef.current = serverTime - Date.now();
            setAttemptExpiresAt(expiresAt);
            setTimeLeft(Math.max(0, Math.ceil((expiresAt - serverTime) / 1000)));
            setQuestions(startedQuestions);
            setAssessmentStarted(true);
          }}
          onMalpracticeSubmitted={(suspendedUntil) => {
            setMalpracticeSubmitted(true);
            setAssessmentStarted(false);
            setProctorConnected(false);
            onAttemptLockChange(false);
            if (suspendedUntil) markAccountSuspended(suspendedUntil);
          }}
          onAutomatedWarning={automatedWarnings.reportWarning}
          onMonitoringStateChange={setProctorConnected}
          trackEvent={trackIntegrityEvent}
        />
      )}
      <AutomatedAssessmentWarningDialog
        warning={automatedWarnings.warning}
        onDismiss={automatedWarnings.dismissWarning}
        onRetry={automatedWarnings.retryWarning}
      />
      {integritySyncError && <p className="rounded-lg border border-amber-500/30 bg-amber-950/20 p-3 text-xs text-amber-100" role="status">{integritySyncError}</p>}
      {(submittedResult || malpracticeSubmitted) && user && attemptId && (
        <AssessmentIntegrityPanel user={user} attemptId={attemptId} />
      )}
      {malpracticeSubmitted && (
        <section className="space-y-3 rounded-xl border border-rose-500/40 bg-rose-950/30 p-5" role="alert">
          <h2 className="text-lg font-bold text-rose-100">Assessment submitted and tagged for malpractice</h2>
          <p className="text-sm leading-6 text-rose-100">
            Four assessment warnings were recorded. This attempt receives no score, grade, or GP credit. A rewrite of this same assessment is required.
          </p>
          <button
            className="rounded-lg bg-rose-300 px-4 py-2 text-sm font-bold text-slate-950"
            onClick={handleRestartAttempt}
            type="button"
          >
            Start required rewrite
          </button>
        </section>
      )}
      {/* Test Header Notice with Live Countdown Timer */}
      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 backdrop-blur-md">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            <div className="p-3 bg-amber-500/20 text-amber-400 rounded-xl shrink-0">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-amber-400">
                  Server-scored stage assessment · {stage.stageNumber}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 border border-slate-700 px-2 py-0.5 text-[10px] font-mono text-slate-300">
                  <Clock className="h-3 w-3 text-amber-400" />
                  <span>30-minute timed assessment</span>
                </span>
              </div>
              <h1 className="text-2xl font-extrabold text-white">{courseName}: {midStageTest.testTitle}</h1>
              <p className="text-sm text-slate-300">
                {midStageTest.instructions} Your answers are scored and saved by the assessment service.
              </p>
              <p className="text-xs text-amber-300 font-medium pt-1">
                Your attempt expires when the countdown reaches 00:00.
              </p>
            </div>
          </div>

          {/* Countdown Clock Display */}
          <div className="flex flex-col items-center md:items-end shrink-0">
            <div
              className={`flex items-center gap-2.5 px-4 py-2.5 rounded-2xl border backdrop-blur-md transition-all shadow-md ${
                submittedResult
                  ? 'border-slate-800 bg-slate-900/80 text-slate-400'
                  : isCritical
                  ? 'border-rose-500/80 bg-rose-950/80 text-rose-300 animate-pulse ring-2 ring-rose-500/50'
                  : isUrgent
                  ? 'border-amber-500/80 bg-amber-950/80 text-amber-300'
                  : 'border-slate-700 bg-slate-900/90 text-slate-200'
              }`}
            >
              <Timer
                className={`h-5 w-5 ${
                  submittedResult
                    ? 'text-slate-500'
                    : isCritical
                    ? 'text-rose-400 animate-bounce'
                    : isUrgent
                    ? 'text-amber-400'
                    : 'text-amber-400'
                }`}
              />
              <div className="text-right">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                  {submittedResult || malpracticeSubmitted
                    ? 'Status'
                    : !assessmentStarted
                      ? 'Proctor required'
                      : isCritical
                        ? 'Time Warning!'
                        : 'Time Remaining'}
                </div>
                <div className="text-2xl sm:text-3xl font-extrabold font-mono tracking-tight tabular-nums">
                  {submittedResult || malpracticeSubmitted
                    ? 'Finished'
                    : assessmentStarted
                      ? formattedTime
                      : 'Waiting'}
                </div>
              </div>
            </div>
            {!submittedResult && (
              <span className="text-[11px] text-amber-300/80 font-mono mt-1">
                Allocated: 30 min ({questions.length} questions)
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Auto-submission alert when timer expired */}
      {isTimeUp && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-xs text-rose-200 flex items-center gap-3">
          <AlertCircle className="h-5 w-5 text-rose-400 shrink-0" />
          <span>
            <strong>Time has expired!</strong> Your selected answers are being submitted for server scoring. If submission fails, use the retry controls below.
          </span>
        </div>
      )}
      {!isOnline && attemptId && !submittedResult && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/20 p-4 text-xs text-amber-100" role="alert" aria-live="assertive">
          Network connection lost. The server-set exam deadline continues to run, and answer changes are not saved until you submit. Keep this page open; live monitoring and submission require a working connection.
        </div>
      )}
      {assessmentStarted && !proctorConnected && !malpracticeSubmitted && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/20 p-4 text-sm text-amber-100" role="alert">
          Live monitoring is interrupted. Questions are locked until the assigned proctor reconnects. The exam deadline continues to run.
        </div>
      )}

      {/* Result Card when submitted */}
      {submittedResult && (
        <div
          className={`rounded-2xl border p-6 sm:p-8 backdrop-blur-md shadow-xl animate-fadeIn ${
            submittedResult.passed
              ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-100'
              : 'border-rose-500/40 bg-rose-950/40 text-rose-100'
          }`}
        >
          <div className="flex flex-col sm:flex-row items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              <div
                className={`p-4 rounded-2xl ${
                  submittedResult.passed ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
                }`}
              >
                {submittedResult.passed ? (
                  <CheckCircle2 className="h-10 w-10" />
                ) : (
                  <XCircle className="h-10 w-10" />
                )}
              </div>
              <div>
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-400">
                  Backend Evaluation Result
                </span>
                <h2 className="text-2xl font-extrabold text-white">
                  {submittedResult.passed ? 'Stage Milestone Passed!' : 'Need More Practice'}
                </h2>
                <p className="text-sm text-slate-300 mt-1">
                  You scored {submittedResult.score} out of {submittedResult.totalQuestions} ({submittedResult.percentage}%).
                  {submittedResult.passed
                    ? ' Great job! This result has been recorded in your Result Portal.'
                    : ' You need 70% to pass. Review explanations below and retry.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={onReturnToStage}
                className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-sm transition-colors cursor-pointer"
              >
                Back to Teachings
              </button>
            </div>
          </div>
        </div>
      )}

      {isStartingAttempt && (
        <div className="rounded-xl border border-slate-700 bg-slate-900 p-5 text-sm text-slate-300" role="status">
          Starting a server-scored assessment…
        </div>
      )}
      {assessmentError && (
        <div className="flex items-start gap-3 rounded-xl border border-rose-500/30 bg-rose-950/30 p-4 text-sm text-rose-200" role="alert">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="flex-1">
            <p>{assessmentError}</p>
            {!isStartingAttempt && user && (
              <div className="mt-3 flex flex-wrap gap-2">
                {attemptId && (
                  <button
                    className="rounded-lg border border-rose-400/30 px-3 py-1.5 text-xs font-semibold hover:bg-rose-900/50"
                    onClick={() => handleSubmit(isTimeUp)}
                    type="button"
                  >
                    Retry submission
                  </button>
                )}
                <button
                  className="rounded-lg border border-rose-400/30 px-3 py-1.5 text-xs font-semibold hover:bg-rose-900/50"
                  onClick={handleRestartAttempt}
                  type="button"
                >
                  {attemptId ? 'Start a new attempt' : 'Try again'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Questions list */}
      {assessmentStarted && proctorConnected && !malpracticeSubmitted && <div className="space-y-6">
        {questions.map((q, qIndex) => {
          const userAnswer = selectedAnswers[q.id];
          const isSubmitted = !!submittedResult;
          const isCorrect = !!submittedResult?.userAnswers.find((answer) => answer.questionId === q.id)?.isCorrect;

          return (
            <div
              key={q.id}
              className={`rounded-2xl border bg-slate-900/80 p-6 shadow-md transition-colors ${
                isSubmitted
                  ? isCorrect
                    ? 'border-emerald-500/40 bg-emerald-950/10'
                    : 'border-rose-500/40 bg-rose-950/10'
                  : 'border-slate-800'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 rounded-lg">
                  Question {qIndex + 1} of {questions.length}
                </span>

                {q.topicTag && (
                  <span className="text-xs font-medium text-slate-400">
                    Lesson topic: {q.topicTag}
                  </span>
                )}

                {isSubmitted && (
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full ${
                      isCorrect
                        ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                        : 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                    }`}
                  >
                    {isCorrect ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                    <span>{isCorrect ? 'Correct (+1)' : 'Incorrect (0)'}</span>
                  </span>
                )}
              </div>

              <h3 className="text-lg font-bold text-white mb-3 leading-snug">{q.question}</h3>

              {/* Options selection */}
              <div className="space-y-2.5">
                {q.options?.map((opt, optIndex) => {
                  const isSelected = userAnswer === optIndex;
                  const isRightAnswer = isSubmitted
                    && submittedResult?.userAnswers.find((answer) => answer.questionId === q.id)?.selectedOption === optIndex
                    && isCorrect;

                  let optionStyles = 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700 hover:bg-slate-800/50';

                  if (isSubmitted) {
                    if (isRightAnswer) {
                      optionStyles = 'border-emerald-500/80 bg-emerald-500/10 text-emerald-200 font-semibold';
                    } else if (isSelected && !isRightAnswer) {
                      optionStyles = 'border-rose-500/80 bg-rose-500/10 text-rose-200';
                    } else {
                      optionStyles = 'border-slate-800/60 bg-slate-950/30 text-slate-500';
                    }
                  } else if (isSelected) {
                    optionStyles = 'border-amber-400 bg-amber-500/10 text-white font-medium ring-1 ring-amber-400';
                  }

                  return (
                    <button
                      key={optIndex}
                      disabled={isSubmitted || !proctorConnected}
                      onClick={() => handleSelectOption(q.id, optIndex)}
                      className={`w-full flex items-start gap-3 p-3.5 rounded-xl border text-left text-sm transition-all ${optionStyles}`}
                    >
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-mono font-bold ${
                          isSelected ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {String.fromCharCode(65 + optIndex)}
                      </span>
                      <div className="flex-1">
                        <div>{opt.text}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>}

      {/* Submit footer */}
      {!submittedResult && assessmentStarted && proctorConnected && !malpracticeSubmitted && (
        <div className="flex items-center justify-between p-6 rounded-2xl border border-slate-800 bg-slate-900/90 shadow-xl">
          <div className="text-xs text-slate-400">
            {questions.length - unansweredQuestionNumbers.length} of {questions.length} questions answered
          </div>
          <button
            onClick={requestSubmit}
            disabled={isTimeUp || submissionStartedRef.current || !proctorConnected}
            className="flex items-center gap-2 rounded-xl bg-amber-400 px-8 py-3.5 text-sm font-bold text-slate-950 shadow-md shadow-amber-500/20 transition-all hover:bg-amber-300 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
          >
            <span>Submit Test for Evaluation</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      )}
      {isSubmitConfirmationOpen && unansweredQuestionNumbers.length > 0 && !submittedResult && (
        <IncompleteSubmissionModal
          unansweredQuestionNumbers={unansweredQuestionNumbers}
          timeLeft={timeLeft}
          onCancel={() => setIsSubmitConfirmationOpen(false)}
          onConfirm={() => handleSubmit()}
        />
      )}
    </div>
  );
};
