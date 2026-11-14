import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  recordAssessmentIntegrityEvents,
  type AssessmentIntegrityEventType,
} from '../lib/assessments';

const MAX_QUEUED_EVENTS = 100;
const MAX_EVENTS_PER_REQUEST = 20;

export function useAssessmentIntegrity(user: User | null, attemptId: string | null) {
  const queueRef = useRef<Array<{ id: string; type: AssessmentIntegrityEventType }>>([]);
  const flushPromiseRef = useRef<Promise<boolean> | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() => (
    typeof navigator === 'undefined' || navigator.onLine
  ));

  const flush = useCallback(async () => {
    if (!user || !attemptId) return;
    if (flushPromiseRef.current) {
      const saved = await flushPromiseRef.current;
      if (saved && queueRef.current.length > 0) await flush();
      return;
    }
    if (queueRef.current.length === 0) return;
    const batch = queueRef.current.splice(0, MAX_EVENTS_PER_REQUEST);
    let saved = false;
    const pendingFlush = (async () => {
      try {
        await recordAssessmentIntegrityEvents(user, attemptId, batch);
        setSyncError(null);
        return true;
      } catch (error) {
        queueRef.current = [...batch, ...queueRef.current].slice(-MAX_QUEUED_EVENTS);
        console.error('Could not sync assessment integrity events:', error);
        setSyncError('Some activity details could not be saved. This will not affect your assessment score.');
        return false;
      }
    })();
    flushPromiseRef.current = pendingFlush;
    saved = await pendingFlush;
    if (flushPromiseRef.current === pendingFlush) flushPromiseRef.current = null;
    if (saved && queueRef.current.length > 0) await flush();
  }, [attemptId, user]);

  const track = useCallback((type: AssessmentIntegrityEventType) => {
    if (!user || !attemptId) return;
    if (queueRef.current.length >= MAX_QUEUED_EVENTS) {
      queueRef.current.shift();
    }
    queueRef.current.push({ id: crypto.randomUUID(), type });
    if (queueRef.current.length >= MAX_EVENTS_PER_REQUEST) void flush();
  }, [attemptId, flush, user]);

  useEffect(() => {
    if (!attemptId || !user) return undefined;
    setIsOnline(navigator.onLine);
    const onVisibilityChange = () => track(document.visibilityState === 'hidden' ? 'tab_hidden' : 'tab_visible');
    const onFocus = () => track('window_focus');
    const onBlur = () => track('window_blur');
    const onCopy = () => track('copy');
    const onCut = () => track('cut');
    const onPaste = () => track('paste');
    const onFullscreenChange = () => track(document.fullscreenElement ? 'fullscreen_entered' : 'fullscreen_exited');
    const onOnline = () => {
      setIsOnline(true);
      track('connection_restored');
    };
    const onOffline = () => {
      setIsOnline(false);
      track('connection_lost');
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCut);
    document.addEventListener('paste', onPaste);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    const intervalId = window.setInterval(() => void flush(), 5000);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCut);
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.clearInterval(intervalId);
      void flush();
    };
  }, [attemptId, flush, track, user]);

  return { track, flush, syncError, isOnline };
}
