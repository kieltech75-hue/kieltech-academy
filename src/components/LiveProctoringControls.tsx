import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, Radio, ShieldCheck, Square } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { AssessmentQuestion } from '../types/curriculum';
import {
  endLiveProctorSession,
  getLiveProctorSession,
  requestLiveProctorSession,
  useLiveProctorConnection,
  LiveProctoringSuspendedError,
} from '../hooks/useLiveProctorConnection';

interface LiveProctoringControlsProps {
  attemptId: string;
  cameraStream: MediaStream | null;
  screenStream: MediaStream | null;
  onAssessmentStarted: (expiresAt: number, serverTime: number, questions: AssessmentQuestion[]) => void;
  onMalpracticeSubmitted: (suspendedUntil?: number) => void;
  onMonitoringStateChange: (connected: boolean) => void;
}

export const LiveProctoringControls: React.FC<LiveProctoringControlsProps> = ({
  attemptId,
  cameraStream,
  screenStream,
  onAssessmentStarted,
  onMalpracticeSubmitted,
  onMonitoringStateChange,
}) => {
  const { user } = useAuth();
  const [consent, setConsent] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'requesting' | 'waiting' | 'active' | 'ended'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [warningCount, setWarningCount] = useState(0);
  const connection = useLiveProctorConnection(
    user,
    status === 'active' ? sessionId : null,
    'learner',
    cameraStream,
    screenStream,
  );
  const devicesReady = Boolean(
    cameraStream?.getTracks().some((track) => track.readyState === 'live')
    && screenStream?.getTracks().some((track) => track.readyState === 'live'),
  );
  const callbacksRef = useRef({
    onAssessmentStarted,
    onMalpracticeSubmitted,
    onMonitoringStateChange,
  });
  callbacksRef.current = {
    onAssessmentStarted,
    onMalpracticeSubmitted,
    onMonitoringStateChange,
  };

  useEffect(() => {
    if (!user || !sessionId || !['waiting', 'active'].includes(status)) return undefined;
    let active = true;
    let timer: number | null = null;
    const poll = async () => {
      try {
        const session = await getLiveProctorSession(user, sessionId);
        if (!active) return;
        if (typeof session.warningCount === 'number') setWarningCount(session.warningCount);
        if (session.malpracticeTagged) {
          setStatus('ended');
          callbacksRef.current.onMonitoringStateChange(false);
          callbacksRef.current.onMalpracticeSubmitted(session.suspendedUntil);
          return;
        }
        if (session.status === 'active') {
          setStatus('active');
          if (session.attemptStatus === 'in_progress'
            && Number.isFinite(session.expiresAt)
            && Number.isFinite(session.serverTime)
            && Array.isArray(session.questions)
            && session.questions.length > 0) {
            callbacksRef.current.onAssessmentStarted(session.expiresAt!, session.serverTime!, session.questions);
          }
          timer = window.setTimeout(() => void poll(), 2000);
        } else if (session.status === 'ended' || session.status === 'expired') {
          setStatus('ended');
          callbacksRef.current.onMonitoringStateChange(false);
        } else {
          timer = window.setTimeout(() => void poll(), 2000);
        }
      } catch (pollError) {
        if (active) {
          console.error('Could not check the live-proctor request:', pollError);
          if (pollError instanceof LiveProctoringSuspendedError) {
            callbacksRef.current.onMonitoringStateChange(false);
            callbacksRef.current.onMalpracticeSubmitted(pollError.suspendedUntil);
            return;
          }
          setError(pollError instanceof Error ? pollError.message : 'The live-proctor request could not be checked.');
          timer = window.setTimeout(() => void poll(), 4000);
        }
      }
    };
    void poll();
    return () => {
      active = false;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [sessionId, status, user]);

  useEffect(() => {
    const connected = status === 'active'
      && connection.connectionState === 'connected'
      && connection.relayConfirmed;
    callbacksRef.current.onMonitoringStateChange(connected);
  }, [connection.connectionState, connection.relayConfirmed, status]);

  useEffect(() => {
    setConsent(false);
    setSessionId(null);
    setStatus('idle');
    setError(null);
    setWarningCount(0);
  }, [attemptId]);

  const requestProctor = async () => {
    if (!user || !consent || !devicesReady || status === 'requesting') return;
    setStatus('requesting');
    setError(null);
    try {
      const requestedSessionId = await requestLiveProctorSession(user, attemptId);
      setSessionId(requestedSessionId);
      setStatus('waiting');
    } catch (requestError) {
      console.error('Could not request a live proctor:', requestError);
      setError(requestError instanceof Error ? requestError.message : 'A live proctor could not be requested.');
      setStatus('idle');
    }
  };

  const endSession = async () => {
    if (user && sessionId) {
      try {
        await endLiveProctorSession(user, sessionId);
      } catch (endError) {
        console.error('Could not end the live-proctor session:', endError);
        setError(endError instanceof Error ? endError.message : 'The live session could not be ended.');
        return;
      }
    }
    setStatus('ended');
  };

  const connectionQualityLabel = connection.connectionQuality === 'good'
    ? 'Good'
    : connection.connectionQuality === 'fair'
      ? 'Fair'
      : connection.connectionQuality === 'poor'
        ? 'Poor'
        : connection.connectionQuality === 'disconnected'
          ? 'Disconnected'
          : 'Checking';

  return (
    <section className="space-y-3 rounded-xl border border-violet-500/30 bg-violet-950/15 p-4" aria-label="Required live proctor">
      <div className="flex items-center gap-2 text-sm font-semibold text-violet-100">
        <Radio className="h-4 w-4" />
        Required live proctor
      </div>
      <p className="text-xs leading-5 text-slate-300">
        A school proctor must be connected before the exam begins and remain connected throughout. After you consent,
        your live camera, microphone, and shared screen are transmitted through the school-controlled TURN relay for
        real-time viewing only. No media is recorded or stored. Looking away or talking may prompt a proctor warning,
        and sustained local estimates of looking away count as automated warnings. The camera estimate can be wrong. The proctor may also issue a warning after confirming an incident. Without an active proctor, the exam cannot start or continue.
      </p>
      {status === 'idle' || status === 'requesting' ? (
        <>
          <label className="flex items-start gap-2 text-xs leading-5 text-slate-200">
            <input
              checked={consent}
              className="mt-1 accent-violet-400"
              onChange={(event) => setConsent(event.target.checked)}
              type="checkbox"
            />
            <span>I consent to live transmission of my camera, microphone, and shared screen to an authorized school proctor for the full exam, and to local camera-based face and eye-direction analysis for assessment warnings. I understand the media is not recorded or stored and the eye-direction estimate can be wrong.</span>
          </label>
          <button
            className="inline-flex items-center gap-2 rounded-lg bg-violet-400 px-3 py-2 text-xs font-bold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!consent || !devicesReady || status === 'requesting'}
            onClick={() => void requestProctor()}
            type="button"
          >
            {status === 'requesting' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radio className="h-4 w-4" />}
            Request live proctor
          </button>
          {!devicesReady && <p className="text-xs text-amber-200">Camera, microphone, and screen sharing must be active first.</p>}
        </>
      ) : status === 'waiting' ? (
        <div className="space-y-2">
          <p className="flex items-center gap-2 text-xs text-violet-100" role="status">
            <Loader2 className="h-4 w-4 animate-spin" /> Waiting for an available proctor to accept. No media is transmitted yet.
          </p>
          <button
            className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
            onClick={() => void endSession()}
            type="button"
          >
            Cancel request
          </button>
        </div>
      ) : status === 'active' ? (
        <div className="space-y-2">
          <p className="flex items-center gap-2 text-xs text-emerald-200" role="status">
            <ShieldCheck className="h-4 w-4" />
            {connection.connectionState === 'connected'
              ? 'Live camera, microphone, and screen are being shared with the assigned proctor'
              : `Proctor accepted · ${connection.connectionState}`}
          </p>
          <p className="text-xs text-slate-300" role="status">
            Relay quality: {connectionQualityLabel}
            {connection.relayConfirmed ? ' · school TURN relay confirmed' : ' · waiting for TURN relay confirmation'}
          </p>
          <p className="text-xs text-violet-100" role="status">{warningCount}/3 warning(s)</p>
          <p className="text-xs text-slate-300" role="status">
            Questions and the timer unlock only after the proctor confirms the live connection and starts the exam.
          </p>
          {connection.error && <p className="text-xs text-amber-200">{connection.error}</p>}
          <button
            className="rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/10 disabled:opacity-50"
            disabled={connection.reconnecting}
            onClick={() => void connection.reconnect()}
            type="button"
          >
            {connection.reconnecting ? 'Requesting reconnect…' : 'Request connection retry'}
          </button>
          <button
            className="inline-flex items-center gap-2 rounded-lg border border-rose-500/40 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/10"
            onClick={() => void endSession()}
            type="button"
          >
            <Square className="h-3.5 w-3.5" /> End live session
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-slate-300" role="status">
            {status === 'ended'
              ? 'The live session ended. No media is being transmitted. The assessment is locked until a proctor reconnects.'
              : 'No live proctor is connected. The assessment cannot begin without one.'}
          </p>
          {status === 'ended' && (
            <button
              className="rounded-lg border border-violet-500/40 px-3 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/10"
              onClick={() => {
                setConsent(false);
                setSessionId(null);
                setStatus('idle');
                setError(null);
              }}
              type="button"
            >
              Request another proctor
            </button>
          )}
        </div>
      )}
      {error && (
        <p className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 p-3 text-xs text-amber-100" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </p>
      )}
    </section>
  );
};
