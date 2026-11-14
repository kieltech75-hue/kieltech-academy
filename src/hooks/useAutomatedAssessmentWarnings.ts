import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { reportAutomatedAssessmentWarning } from './useLiveProctorConnection';

export type AutomatedWarningType = 'tab_switch' | 'looking_away' | 'speech_detected';

export interface AutomatedWarning {
  eventId: string;
  type: AutomatedWarningType;
  warningNumber?: number;
  submitting: boolean;
  error?: string;
  malpracticeTagged?: boolean;
}

export function useAutomatedAssessmentWarnings(
  user: User | null,
  attemptId: string | null,
  assessmentStarted: boolean,
  onMalpracticeSubmitted: (suspendedUntil?: number) => void,
) {
  const [warning, setWarning] = useState<AutomatedWarning | null>(null);
  const warningRef = useRef(warning);
  const inFlightRef = useRef(false);
  const hiddenAtRef = useRef<number | null>(null);
  const onMalpracticeSubmittedRef = useRef(onMalpracticeSubmitted);
  warningRef.current = warning;
  onMalpracticeSubmittedRef.current = onMalpracticeSubmitted;

  const submitWarning = useCallback(async (eventId: string, type: AutomatedWarningType) => {
    if (!user || !attemptId || inFlightRef.current) return;
    inFlightRef.current = true;
    setWarning({ eventId, type, submitting: true });
    try {
      const result = await reportAutomatedAssessmentWarning(user, attemptId, eventId, type);
      setWarning({
        eventId,
        type,
        warningNumber: result.warningCount,
        submitting: false,
        malpracticeTagged: result.malpracticeTagged,
        ...(!result.counted ? { error: 'This warning could not be counted. Contact the live proctor.' } : {}),
      });
      if (result.malpracticeTagged) {
        onMalpracticeSubmittedRef.current(result.suspendedUntil);
      }
    } catch (error) {
      console.error('Could not record an automated assessment warning:', error);
      setWarning({
        eventId,
        type,
        submitting: false,
        error: error instanceof Error ? error.message : 'The warning could not be recorded.',
      });
    } finally {
      inFlightRef.current = false;
    }
  }, [attemptId, user]);

  const reportWarning = useCallback((type: AutomatedWarningType) => {
    if (!assessmentStarted || warningRef.current || inFlightRef.current) return;
    const eventId = crypto.randomUUID();
    void submitWarning(eventId, type);
  }, [assessmentStarted, submitWarning]);

  const retryWarning = useCallback(() => {
    const current = warningRef.current;
    if (!current?.error || current.warningNumber !== undefined) return;
    void submitWarning(current.eventId, current.type);
  }, [submitWarning]);

  const dismissWarning = useCallback(() => {
    if (warningRef.current?.submitting) return;
    setWarning(null);
  }, []);

  useEffect(() => {
    if (!assessmentStarted || !user || !attemptId) {
      hiddenAtRef.current = null;
      return undefined;
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
        return;
      }
      const hiddenAt = hiddenAtRef.current;
      hiddenAtRef.current = null;
      if (hiddenAt !== null && Date.now() - hiddenAt >= 1000) {
        reportWarning('tab_switch');
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      hiddenAtRef.current = null;
    };
  }, [assessmentStarted, attemptId, reportWarning, user]);

  return { warning, reportWarning, retryWarning, dismissWarning };
}
