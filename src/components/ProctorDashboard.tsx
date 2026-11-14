import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Bell, BellOff, Loader2, Radio, RefreshCw, ShieldCheck, Square, Wifi } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  acceptLiveProctorSession,
  confirmLiveProctorIncident,
  declineLiveProctorSession,
  endLiveProctorSession,
  getProctorAvailability,
  listLiveProctorSessions,
  setProctorAvailability,
  startLiveProctoredAssessment,
  useLiveProctorConnection,
  type LiveProctorSession,
} from '../hooks/useLiveProctorConnection';

const StreamPreview: React.FC<{
  stream: MediaStream | null;
  label: string;
}> = ({ stream, label }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream;
  }, [stream]);

  return (
    <video
      ref={videoRef}
      autoPlay
      className="max-h-72 min-h-40 w-full rounded-xl bg-black object-contain"
      controls
      playsInline
      aria-label={label}
    />
  );
};

const ProctorSessionView: React.FC<{
  session: LiveProctorSession;
  onEnd: (sessionId: string) => void;
}> = ({ session, onEnd }) => {
  const { user } = useAuth();
  const connection = useLiveProctorConnection(user, session.id, 'proctor', null, null);
  const [warningCount, setWarningCount] = useState(session.warningCount);
  const [malpracticeTagged, setMalpracticeTagged] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setWarningCount(session.warningCount);
  }, [session.warningCount]);

  const startAssessment = async () => {
    if (!user || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    try {
      await startLiveProctoredAssessment(user, session.id);
    } catch (error) {
      console.error('Could not start the live-proctored assessment:', error);
      setActionError(error instanceof Error ? error.message : 'The assessment could not be started.');
    } finally {
      setActionBusy(false);
    }
  };

  const confirmIncident = async (incidentType: 'looking_away' | 'talking' | 'other') => {
    if (!user || actionBusy || warningCount >= 4) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const result = await confirmLiveProctorIncident(user, session.id, incidentType);
      setWarningCount(result.warningCount);
      setMalpracticeTagged(result.malpracticeTagged);
    } catch (error) {
      console.error('Could not record the confirmed proctor incident:', error);
      setActionError(error instanceof Error ? error.message : 'The proctor warning could not be recorded.');
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <article className="space-y-4 rounded-2xl border border-violet-500/30 bg-violet-950/10 p-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold text-white">{session.courseName} · {session.stageTitle}</h3>
          <p className="mt-1 text-xs text-slate-400">
            Session {session.id.slice(0, 8)} · expires {new Date(session.expiresAt).toLocaleTimeString()}
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-200" role="status">
          <Radio className="h-3.5 w-3.5" /> Assigned to you · {connection.connectionState}
        </span>
      </header>
      <p className="flex items-center gap-2 text-xs text-slate-300" role="status">
        <Wifi className="h-4 w-4" /> Relay quality: {connection.connectionQuality}
        {connection.relayConfirmed ? ' · TURN relay confirmed' : ' · waiting for relay confirmation'}
      </p>
      {connection.error ? (
        <p className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 p-3 text-xs text-amber-100" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {connection.error}
        </p>
      ) : (
        <p className="text-xs leading-5 text-slate-300">
          Live camera, microphone, and screen are relayed through the configured school TURN server. Do not capture,
          record, download, or retain any stream. Use this view only for the current learner-authorized session.
        </p>
      )}
      <p className="rounded-lg border border-sky-500/20 bg-sky-950/20 p-3 text-xs leading-5 text-sky-100">
        The learner's local model can automatically count sustained looking-away estimates, and leaving the assessment page also counts as a warning. The model may be inaccurate; review the stream and learner context before adding a separate proctor-confirmed warning. A fourth warning submits and tags the attempt for malpractice.
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <p className="mb-2 text-xs font-semibold text-slate-300">Learner camera and microphone</p>
          <StreamPreview stream={connection.remoteCameraStream} label="Learner's live camera and audio" />
        </div>
        <div>
          <p className="mb-2 text-xs font-semibold text-slate-300">Learner shared screen</p>
          <StreamPreview stream={connection.remoteScreenStream} label="Learner's live shared screen" />
        </div>
      </div>
      <button
        className="inline-flex items-center gap-2 rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/10"
        disabled={connection.reconnecting}
        onClick={() => void connection.reconnect()}
        type="button"
      >
        <RefreshCw className="h-3.5 w-3.5" /> {connection.reconnecting ? 'Reconnecting…' : 'Retry connection'}
      </button>
      {session.examStatus !== 'in_progress' ? (
        <button
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-400 px-3 py-2 text-xs font-bold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={actionBusy || connection.connectionState !== 'connected' || !connection.relayConfirmed}
          onClick={() => void startAssessment()}
          type="button"
        >
          <ShieldCheck className="h-4 w-4" />
          {actionBusy ? 'Starting…' : 'Start exam (after confirming live connection)'}
        </button>
      ) : (
        <div className="space-y-3 rounded-lg border border-amber-500/25 bg-amber-950/15 p-3">
          <p className="text-xs font-semibold text-amber-100" role="status">
            Warnings: {warningCount}/3 · {warningCount >= 3 ? 'next warning submits the attempt' : 'review live behavior and audio'}
          </p>
          {malpracticeTagged ? (
            <p className="text-xs text-rose-200" role="alert">
              This attempt was submitted and tagged for malpractice. The attempt will not receive a grade or GP credit.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                className="rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-semibold text-amber-100 disabled:opacity-50"
                disabled={actionBusy || connection.connectionState !== 'connected'}
                onClick={() => void confirmIncident('looking_away')}
                type="button"
              >
                Confirm looking away
              </button>
              <button
                className="rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-semibold text-amber-100 disabled:opacity-50"
                disabled={actionBusy || connection.connectionState !== 'connected'}
                onClick={() => void confirmIncident('talking')}
                type="button"
              >
                Confirm talking
              </button>
              <button
                className="rounded-lg border border-slate-600 px-3 py-2 text-xs font-semibold text-slate-200 disabled:opacity-50"
                disabled={actionBusy || connection.connectionState !== 'connected'}
                onClick={() => void confirmIncident('other')}
                type="button"
              >
                Confirm other concern
              </button>
            </div>
          )}
        </div>
      )}
      {actionError && <p className="text-xs text-rose-200" role="alert">{actionError}</p>}
      <button
        className="inline-flex items-center gap-2 rounded-lg border border-rose-500/40 px-3 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/10"
        onClick={() => onEnd(session.id)}
        type="button"
      >
        <Square className="h-3.5 w-3.5" /> End live session
      </button>
    </article>
  );
};

export const ProctorDashboard: React.FC = () => {
  const { user, profile } = useAuth();
  const [sessions, setSessions] = useState<LiveProctorSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [busySessionId, setBusySessionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [available, setAvailable] = useState(false);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'unsupported'>(
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );
  const seenSessionsRef = useRef<Set<string> | null>(null);

  const refresh = useCallback(async (showLoading = false) => {
    if (!user) {
      setError('Sign in with your assigned proctor account to view live requests.');
      setLoading(false);
      return;
    }
    if (showLoading) setLoading(true);
    try {
      const [liveSessions, availability] = await Promise.all([
        listLiveProctorSessions(user),
        getProctorAvailability(user),
      ]);
      const previousSessionIds = seenSessionsRef.current;
      if (previousSessionIds && notificationPermission === 'granted') {
        liveSessions
          .filter((session) => session.status === 'waiting' && !previousSessionIds.has(session.id))
          .forEach((session) => {
            new Notification('New live-proctor request', {
              body: 'A learner requested live-proctor support. Open your dashboard to review.',
              tag: 'new-live-proctor-request',
            });
          });
      }
      seenSessionsRef.current = new Set(liveSessions.map((session) => session.id));
      setSessions(liveSessions);
      setAvailable(availability);
      setError(null);
    } catch (loadError) {
      console.error('Could not load live proctoring requests:', loadError);
      setError(loadError instanceof Error ? loadError.message : 'Live requests could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [notificationPermission, user]);

  useEffect(() => {
    void refresh(true);
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const accept = async (session: LiveProctorSession) => {
    if (!user) return;
    setBusySessionId(session.id);
    setError(null);
    try {
      await acceptLiveProctorSession(user, session.id);
      setSessions((current) => current.map((item) => (
        item.id === session.id ? { ...item, status: 'active' } : item
      )));
    } catch (acceptError) {
      console.error(`Could not accept live-proctor session ${session.id}:`, acceptError);
      setError(acceptError instanceof Error ? acceptError.message : 'The live request could not be accepted.');
    } finally {
      setBusySessionId(null);
    }
  };

  const decline = async (sessionId: string) => {
    if (!user) return;
    setBusySessionId(sessionId);
    setError(null);
    try {
      await declineLiveProctorSession(user, sessionId);
      setSessions((current) => current.filter((session) => session.id !== sessionId));
    } catch (declineError) {
      console.error(`Could not decline live-proctor session ${sessionId}:`, declineError);
      setError(declineError instanceof Error ? declineError.message : 'The request could not be declined.');
    } finally {
      setBusySessionId(null);
    }
  };

  const updateAvailability = async () => {
    if (!user || availabilityBusy) return;
    const nextAvailability = !available;
    setAvailabilityBusy(true);
    setError(null);
    try {
      await setProctorAvailability(user, nextAvailability);
      setAvailable(nextAvailability);
    } catch (availabilityError) {
      console.error('Could not update proctor availability:', availabilityError);
      setError(availabilityError instanceof Error ? availabilityError.message : 'Availability could not be updated.');
    } finally {
      setAvailabilityBusy(false);
    }
  };

  const enableNotifications = async () => {
    if (typeof Notification === 'undefined') {
      setNotificationPermission('unsupported');
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      setNotificationPermission(permission);
    } catch (notificationError) {
      console.error('Could not enable browser notifications:', notificationError);
      setError('Browser notifications could not be enabled. Keep the proctor dashboard open to see new requests.');
    }
  };

  const end = async (sessionId: string) => {
    if (!user) return;
    setBusySessionId(sessionId);
    try {
      await endLiveProctorSession(user, sessionId);
      setSessions((current) => current.filter((session) => session.id !== sessionId));
    } catch (endError) {
      console.error(`Could not end live-proctor session ${sessionId}:`, endError);
      setError(endError instanceof Error ? endError.message : 'The live session could not be ended.');
    } finally {
      setBusySessionId(null);
    }
  };

  if (!user || (profile?.role !== 'proctor' && profile?.role !== 'owner')) {
    return (
      <section className="rounded-2xl border border-rose-500/30 bg-rose-950/20 p-6 text-center">
        <h1 className="text-xl font-bold text-white">Proctor access required</h1>
        <p className="mt-2 text-sm text-slate-300">Only dedicated proctors and the CEO &amp; Founder can accept or view live sessions.</p>
      </section>
    );
  }

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-violet-300">
            <ShieldCheck className="h-4 w-4" /> {profile.role === 'owner' ? 'CEO & Founder access' : 'Dedicated proctor access'}
          </p>
          <h1 className="mt-2 text-2xl font-black text-white">Live proctoring</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300">
            Accept a learner's explicit request to view a live stream. The school relay must be configured;
            sessions fail closed and the app provides no recording controls or media storage.
          </p>
        </div>
        <button
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          onClick={() => void refresh(true)}
          type="button"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
        <div>
          <p className="text-sm font-semibold text-white">Availability: {available ? 'Available' : 'Not accepting requests'}</p>
          <p className="mt-1 text-xs text-slate-400">Active sessions assigned to you continue if you become unavailable. Availability expires shortly after the dashboard stops checking in.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            className="rounded-lg border border-violet-500/40 px-3 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/10 disabled:opacity-50"
            disabled={availabilityBusy}
            onClick={() => void updateAvailability()}
            type="button"
          >
            {availabilityBusy ? 'Updating…' : available ? 'Stop accepting requests' : 'Become available'}
          </button>
          {notificationPermission === 'default' ? (
            <button
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              onClick={() => void enableNotifications()}
              type="button"
            >
              <Bell className="h-3.5 w-3.5" /> Enable browser notifications
            </button>
          ) : (
            <p className="inline-flex items-center gap-2 text-xs text-slate-400" role="status">
              {notificationPermission === 'granted' ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
              {notificationPermission === 'granted'
                ? 'Browser notifications enabled'
                : notificationPermission === 'unsupported'
                  ? 'Browser notifications unavailable; in-app requests still update'
                  : 'Browser notifications blocked; in-app requests still update'}
            </p>
          )}
        </div>
      </div>
      {error && (
        <p className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-950/20 p-3 text-sm text-rose-100" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </p>
      )}
      {loading ? (
        <div className="flex items-center gap-2 rounded-xl border border-slate-800 p-6 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Checking for live requests…
        </div>
      ) : sessions.length === 0 ? (
        <p className="rounded-xl border border-slate-800 p-6 text-sm text-slate-400">No learner requests are waiting or active.</p>
      ) : (
        <div className="space-y-4">
          <p className="text-xs font-semibold text-violet-200" role="status">
            {sessions.filter((session) => session.status === 'waiting').length} request(s) waiting · {sessions.filter((session) => session.status === 'active').length} session(s) assigned to you
          </p>
          {sessions.map((session) => session.status === 'active' ? (
            <ProctorSessionView key={session.id} session={session} onEnd={(id) => void end(id)} />
          ) : (
            <article key={session.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div>
                <h2 className="font-semibold text-white">{session.courseName} · {session.stageTitle}</h2>
                <p className="mt-1 text-xs text-slate-400">
                  Requested {new Date(session.requestedAt).toLocaleTimeString()} · session {session.id.slice(0, 8)}
                </p>
                <p className="mt-2 text-xs text-violet-200">Declining removes this request from your queue only; another available proctor may accept it. Media is not transmitted until a proctor accepts and the connection is established.</p>
              </div>
              <div className="flex gap-2">
                <button
                  className="rounded-lg border border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                  disabled={busySessionId === session.id}
                  onClick={() => void decline(session.id)}
                  type="button"
                >
                  {busySessionId === session.id ? 'Updating…' : 'Decline for me'}
                </button>
                <button
                  className="inline-flex items-center gap-2 rounded-lg bg-violet-400 px-4 py-2.5 text-xs font-bold text-slate-950 disabled:opacity-50"
                  disabled={busySessionId === session.id || !available}
                  onClick={() => void accept(session)}
                  type="button"
                >
                  {busySessionId === session.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radio className="h-4 w-4" />}
                  Accept and assign to me
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
      {busySessionId && <p className="text-xs text-slate-500" role="status">Updating live session…</p>}
    </section>
  );
};
