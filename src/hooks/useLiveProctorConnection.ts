import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { apiUrl } from '../lib/api';
import type { AssessmentQuestion } from '../types/curriculum';

type LiveSignalType = 'offer' | 'answer' | 'ice-candidate' | 'ice-restart-request';
type LiveSignalPayload = RTCSessionDescriptionInit | RTCIceCandidateInit | Record<string, never>;
type LiveProctorRole = 'learner' | 'proctor';
export type LiveConnectionQuality = 'checking' | 'good' | 'fair' | 'poor' | 'disconnected';

interface LiveProctorApiResponse {
  error?: string;
  status?: 'waiting' | 'active' | 'ended' | 'expired';
  expiresAt?: number;
  serverTime?: number;
  attemptStatus?: string;
  warningCount?: number;
  malpracticeTagged?: boolean;
  suspendedUntil?: number;
  questions?: AssessmentQuestion[];
  iceServers?: RTCIceServer[];
  iceTransportPolicy?: RTCIceTransportPolicy;
}

export class LiveProctoringSuspendedError extends Error {
  constructor(message: string, public readonly suspendedUntil: number) {
    super(message);
    this.name = 'LiveProctoringSuspendedError';
  }
}

interface LiveSignal {
  sequence: number;
  fromUid: string;
  type: LiveSignalType;
  payload: LiveSignalPayload;
}

export interface LiveProctorSession {
  id: string;
  status: 'waiting' | 'active';
  examStatus: string;
  warningCount: number;
  courseName: string;
  stageTitle: string;
  requestedAt: number;
  expiresAt: number;
}

async function liveProctorRequest<T>(
  user: User,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${await user.getIdToken()}`);
  if (init?.body) headers.set('Content-Type', 'application/json');
  const response = await fetch(apiUrl(path), {
    ...init,
    cache: 'no-store',
    headers,
  });
  const result = response.headers.get('content-type')?.includes('application/json')
    ? await response.json() as T & { error?: string; suspendedUntil?: number }
    : null;
  if (!response.ok) {
    if (response.status === 423
      && typeof result?.suspendedUntil === 'number') {
      throw new LiveProctoringSuspendedError(
        result.error || 'This student account is suspended.',
        result.suspendedUntil,
      );
    }
    throw new Error(result?.error || 'Live proctoring is unavailable.');
  }
  if (!result) throw new Error('The live-proctoring service returned an invalid response.');
  return result;
}

export async function requestLiveProctorSession(user: User, attemptId: string): Promise<string> {
  const result = await liveProctorRequest<{ sessionId: string }>(
    user,
    '/api/proctoring/sessions',
    { method: 'POST', body: JSON.stringify({ attemptId, consent: true }) },
  );
  if (typeof result.sessionId !== 'string') {
    throw new Error('The live-proctoring service returned an invalid session.');
  }
  return result.sessionId;
}

export async function getLiveProctorSession(
  user: User,
  sessionId: string,
): Promise<LiveProctorApiResponse> {
  return liveProctorRequest<LiveProctorApiResponse>(
    user,
    `/api/proctoring/sessions/${encodeURIComponent(sessionId)}`,
  );
}

export async function acceptLiveProctorSession(user: User, sessionId: string): Promise<void> {
  await liveProctorRequest<{ status: string }>(
    user,
    `/api/proctoring/sessions/${encodeURIComponent(sessionId)}/accept`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export async function startLiveProctoredAssessment(user: User, sessionId: string): Promise<void> {
  await liveProctorRequest<{ started: boolean }>(
    user,
    `/api/proctoring/sessions/${encodeURIComponent(sessionId)}/start-assessment`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export async function confirmLiveProctorIncident(
  user: User,
  sessionId: string,
  incidentType: 'looking_away' | 'talking' | 'other',
): Promise<{ warningCount: number; malpracticeTagged: boolean; suspendedUntil?: number }> {
  const result = await liveProctorRequest<{
    warningCount: number;
    malpracticeTagged: boolean;
    suspendedUntil?: number | null;
  }>(
    user,
    `/api/proctoring/sessions/${encodeURIComponent(sessionId)}/incidents`,
    { method: 'POST', body: JSON.stringify({ incidentType }) },
  );
  if (!Number.isInteger(result.warningCount) || typeof result.malpracticeTagged !== 'boolean') {
    throw new Error('The proctoring service returned an invalid warning record.');
  }
  return {
    warningCount: result.warningCount,
    malpracticeTagged: result.malpracticeTagged,
    ...(typeof result.suspendedUntil === 'number' ? { suspendedUntil: result.suspendedUntil } : {}),
  };
}

export async function reportAutomatedAssessmentWarning(
  user: User,
  sessionId: string,
  eventId: string,
  incidentType: 'tab_switch' | 'looking_away' | 'speech_detected',
): Promise<{ warningCount: number; counted: boolean; malpracticeTagged: boolean; suspendedUntil?: number }> {
  const result = await liveProctorRequest<{
    warningCount: number;
    counted: boolean;
    malpracticeTagged: boolean;
    suspendedUntil?: number | null;
  }>(
    user,
    `/api/proctoring/sessions/${encodeURIComponent(sessionId)}/automated-warnings`,
    { method: 'POST', body: JSON.stringify({ eventId, incidentType }) },
  );
  if (!Number.isInteger(result.warningCount)
    || typeof result.counted !== 'boolean'
    || typeof result.malpracticeTagged !== 'boolean') {
    throw new Error('The proctoring service returned an invalid automated-warning record.');
  }
  return {
    warningCount: result.warningCount,
    counted: result.counted,
    malpracticeTagged: result.malpracticeTagged,
    ...(typeof result.suspendedUntil === 'number' ? { suspendedUntil: result.suspendedUntil } : {}),
  };
}

export async function reportSpokenLanguageDetection(
  user: User,
  sessionId: string,
  eventId: string,
  audio: Float32Array,
): Promise<boolean> {
  const body = new ArrayBuffer(audio.byteLength);
  new Float32Array(body).set(audio);
  const token = await user.getIdToken();
  const response = await fetch(apiUrl(
    `/api/proctoring/sessions/${encodeURIComponent(sessionId)}/language-detections`,
  ), {
    method: 'POST',
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/octet-stream',
      'X-Assessment-Event-ID': eventId,
    },
    body,
  });
  const result = response.headers.get('content-type')?.includes('application/json')
    ? await response.json() as { detected?: boolean; error?: string }
    : null;
  if (!response.ok) {
    throw new Error(result?.error || 'The spoken-language service is unavailable.');
  }
  if (typeof result?.detected !== 'boolean') {
    throw new Error('The spoken-language service returned an invalid response.');
  }
  return result.detected;
}

export async function declineLiveProctorSession(user: User, sessionId: string): Promise<void> {
  await liveProctorRequest<{ declined: boolean }>(
    user,
    `/api/proctoring/sessions/${encodeURIComponent(sessionId)}/decline`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export async function getProctorAvailability(user: User): Promise<boolean> {
  const result = await liveProctorRequest<{ available: boolean }>(
    user,
    '/api/proctoring/availability',
  );
  if (typeof result.available !== 'boolean') {
    throw new Error('The proctor service returned an invalid availability status.');
  }
  return result.available;
}

export async function setProctorAvailability(user: User, available: boolean): Promise<void> {
  await liveProctorRequest<{ available: boolean }>(
    user,
    '/api/proctoring/availability',
    { method: 'PUT', body: JSON.stringify({ available }) },
  );
}

export async function listLiveProctorSessions(user: User): Promise<LiveProctorSession[]> {
  const result = await liveProctorRequest<{ sessions: LiveProctorSession[] }>(
    user,
    '/api/proctoring/sessions',
  );
  if (!Array.isArray(result.sessions)) {
    throw new Error('The live-proctoring service returned an invalid session list.');
  }
  return result.sessions;
}

export async function endLiveProctorSession(user: User, sessionId: string): Promise<void> {
  await liveProctorRequest<{ ended: boolean }>(
    user,
    `/api/proctoring/sessions/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' },
  );
}

export function useLiveProctorConnection(
  user: User | null,
  sessionId: string | null,
  role: LiveProctorRole,
  cameraStream: MediaStream | null,
  screenStream: MediaStream | null,
) {
  const [remoteCameraStream, setRemoteCameraStream] = useState<MediaStream | null>(null);
  const [remoteScreenStream, setRemoteScreenStream] = useState<MediaStream | null>(null);
  const [connectionState, setConnectionState] = useState<RTCPeerConnectionState | 'connecting'>('connecting');
  const [connectionQuality, setConnectionQuality] = useState<LiveConnectionQuality>('checking');
  const [relayConfirmed, setRelayConfirmed] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mediaStreamsRef = useRef({ cameraStream, screenStream });
  const reconnectRef = useRef<() => Promise<void>>(async () => undefined);
  mediaStreamsRef.current = { cameraStream, screenStream };

  useEffect(() => {
    if (!user || !sessionId) return undefined;
    let disposed = false;
    let cursor = 0;
    let pollTimer: number | null = null;
    let statusTimer: number | null = null;
    let polling = false;
    let sessionEnded = false;
    let reconnectAttempts = 0;
    let reconnectTimer: number | null = null;
    let statsTimer: number | null = null;
    const previousInboundStats = new Map<string, { packetsReceived: number; packetsLost: number }>();
    const queuedCandidates: RTCIceCandidateInit[] = [];
    const cameraRemote = new MediaStream();
    const screenRemote = new MediaStream();
    let peer: RTCPeerConnection | null = null;

    const requestIceRestart = async () => {
      if (disposed || !peer || role !== 'proctor' || sessionEnded) return;
      if (reconnectAttempts >= 3) {
        setReconnecting(false);
        setError('Automatic reconnect attempts are exhausted. Check both internet connections, then use Retry connection or end and request a new session.');
        return;
      }
      if (peer.signalingState !== 'stable') {
        reconnectTimer = window.setTimeout(() => void requestIceRestart(), 1000);
        return;
      }
      reconnectAttempts += 1;
      setReconnecting(true);
      setError(`Reconnecting live relay (${reconnectAttempts}/3)…`);
      try {
        const offer = await peer.createOffer({ iceRestart: true });
        await peer.setLocalDescription(offer);
        await sendSignal('offer', offer);
      } catch (restartError) {
        console.error('Could not restart the live relay connection:', restartError);
        if (!disposed) setError('Automatic reconnect failed. Check both connections and retry.');
      }
    };

    const reconnect = async () => {
      if (!peer || sessionEnded) return;
      if (role === 'proctor') {
        reconnectAttempts = 0;
        await requestIceRestart();
      } else {
        setReconnecting(true);
        setError('Asking the assigned proctor to retry the relay connection. Keep this page open.');
        try {
          await sendSignal('ice-restart-request', {});
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            setReconnecting(false);
            setError('No reconnect response yet. Check with the proctor, or end the session and request another.');
          }, 12000);
        } catch (signalError) {
          console.error('Could not ask the proctor to retry the live relay:', signalError);
          setReconnecting(false);
          setError('The reconnect request could not be sent. Check your internet connection and try again.');
        }
      }
    };
    reconnectRef.current = reconnect;

    const sendSignal = async (
      type: LiveSignalType,
      payload: LiveSignalPayload,
    ) => {
      await liveProctorRequest<{ sent: boolean }>(
        user,
        `/api/proctoring/sessions/${encodeURIComponent(sessionId)}/signals`,
        { method: 'POST', body: JSON.stringify({ type, payload }) },
      );
    };

    const applyQueuedCandidates = async () => {
      if (!peer?.remoteDescription) return;
      while (queuedCandidates.length > 0) {
        await peer.addIceCandidate(queuedCandidates.shift()!);
      }
    };

    const handleSignal = async (signal: LiveSignal) => {
      if (!peer || signal.fromUid === user.uid) return;
      if (signal.type === 'ice-restart-request' && role === 'proctor') {
        reconnectAttempts = 0;
        await requestIceRestart();
      } else if (signal.type === 'offer' && role === 'learner') {
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        await peer.setRemoteDescription(signal.payload as RTCSessionDescriptionInit);
        await applyQueuedCandidates();
        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);
        await sendSignal('answer', answer);
      } else if (signal.type === 'answer' && role === 'proctor') {
        await peer.setRemoteDescription(signal.payload as RTCSessionDescriptionInit);
        await applyQueuedCandidates();
        reconnectAttempts = 0;
        setReconnecting(false);
        setError(null);
      } else if (signal.type === 'ice-candidate') {
        const candidate = signal.payload as RTCIceCandidateInit;
        if (peer.remoteDescription) await peer.addIceCandidate(candidate);
        else queuedCandidates.push(candidate);
      }
    };

    const pollSignals = async () => {
      if (disposed || sessionEnded || polling || !peer) return;
      polling = true;
      try {
        const result = await liveProctorRequest<{ signals?: LiveSignal[] }>(
          user,
          `/api/proctoring/sessions/${encodeURIComponent(sessionId)}/signals?after=${cursor}`,
        );
        for (const signal of result.signals || []) {
          cursor = Math.max(cursor, signal.sequence);
          await handleSignal(signal);
        }
      } catch (pollError) {
        if (!disposed) {
          console.error('Could not receive live-proctoring signaling:', pollError);
          setError(pollError instanceof Error ? pollError.message : 'Live signaling was interrupted.');
        }
      } finally {
        polling = false;
        if (!disposed && !sessionEnded) pollTimer = window.setTimeout(() => void pollSignals(), 1000);
      }
    };

    const stopExpiredSession = () => {
      if (sessionEnded) return;
      sessionEnded = true;
      peer?.close();
      setConnectionState('closed');
      setError('The live session has ended or expired. No media is being transmitted.');
    };

    const watchSession = async () => {
      if (disposed || sessionEnded) return;
      try {
        const session = await getLiveProctorSession(user, sessionId);
        if (session.status !== 'active') {
          stopExpiredSession();
          return;
        }
      } catch (watchError) {
        if (!disposed) {
          console.error('Could not confirm the live-session status:', watchError);
          setError(watchError instanceof Error ? watchError.message : 'The live-session status could not be confirmed.');
        }
      }
      if (!disposed && !sessionEnded) {
        statusTimer = window.setTimeout(() => void watchSession(), 3000);
      }
    };

    const start = async () => {
      try {
        const session = await getLiveProctorSession(user, sessionId);
        if (disposed) return;
        if (session.status !== 'active' || !session.iceServers?.length) {
          throw new Error('The live session is not active or TURN relay configuration is unavailable.');
        }
        setError(null);
        peer = new RTCPeerConnection({
          iceServers: session.iceServers,
          iceTransportPolicy: session.iceTransportPolicy || 'relay',
        });
        setConnectionState('connecting');
        setRemoteCameraStream(cameraRemote);
        setRemoteScreenStream(screenRemote);
        peer.onicecandidate = (event) => {
          if (event.candidate) {
            void sendSignal('ice-candidate', event.candidate.toJSON()).catch((signalError: unknown) => {
              console.error('Could not send live-proctoring connection data:', signalError);
              if (!disposed) setError('The live connection could not exchange network details.');
            });
          }
        };
        peer.ontrack = (event) => {
          const transceiverIndex = peer?.getTransceivers().indexOf(event.transceiver) ?? -1;
          const target = transceiverIndex === 2 ? screenRemote : cameraRemote;
          if (!target.getTracks().some((track) => track.id === event.track.id)) {
            target.addTrack(event.track);
          }
        };
        peer.onconnectionstatechange = () => {
          if (!peer || disposed) return;
          setConnectionState(peer.connectionState);
          if (peer.connectionState === 'connected') {
            if (reconnectTimer !== null) {
              window.clearTimeout(reconnectTimer);
              reconnectTimer = null;
            }
            reconnectAttempts = 0;
            setReconnecting(false);
            setError(null);
          } else if (peer.connectionState === 'disconnected' || peer.connectionState === 'failed') {
            setConnectionQuality('disconnected');
            setReconnecting(true);
            setError('The relay connection was interrupted. Keep the assessment open while the connection recovers.');
            if (role === 'proctor' && reconnectTimer === null) {
              reconnectTimer = window.setTimeout(() => {
                reconnectTimer = null;
                void requestIceRestart();
              }, peer.connectionState === 'failed' ? 0 : 1500);
            }
          }
        };
        if (role === 'learner') {
          const localCameraStream = mediaStreamsRef.current.cameraStream;
          const localScreenStream = mediaStreamsRef.current.screenStream;
          if (!localCameraStream?.getTracks().some((track) => track.readyState === 'live')
            || !localScreenStream?.getTracks().some((track) => track.readyState === 'live')) {
            throw new Error('Camera, microphone, and screen sharing must remain active for live proctoring.');
          }
          localCameraStream.getVideoTracks().forEach((track) => peer?.addTrack(track, localCameraStream));
          localCameraStream.getAudioTracks().forEach((track) => peer?.addTrack(track, localCameraStream));
          localScreenStream.getVideoTracks().forEach((track) => peer?.addTrack(track, localScreenStream));
        }
        if (role === 'proctor') {
          peer.addTransceiver('video', { direction: 'recvonly' });
          peer.addTransceiver('audio', { direction: 'recvonly' });
          peer.addTransceiver('video', { direction: 'recvonly' });
          const offer = await peer.createOffer();
          await peer.setLocalDescription(offer);
          await sendSignal('offer', offer);
        }
        statsTimer = window.setInterval(() => {
          if (!peer || disposed) return;
          void peer.getStats().then((report) => {
            let selectedPair: RTCStats | undefined;
            report.forEach((stat) => {
              if (stat.type === 'transport'
                && 'selectedCandidatePairId' in stat
                && typeof stat.selectedCandidatePairId === 'string') {
                selectedPair = report.get(stat.selectedCandidatePairId);
              }
            });
            if (!selectedPair || selectedPair.type !== 'candidate-pair' || !('state' in selectedPair)) {
              setConnectionQuality(peer?.connectionState === 'connected' ? 'checking' : 'disconnected');
              setRelayConfirmed(false);
              return;
            }
            const pair = selectedPair;
            const localCandidate = 'localCandidateId' in pair && typeof pair.localCandidateId === 'string'
              ? report.get(pair.localCandidateId)
              : undefined;
            const remoteCandidate = 'remoteCandidateId' in pair && typeof pair.remoteCandidateId === 'string'
              ? report.get(pair.remoteCandidateId)
              : undefined;
            const usesRelay = [localCandidate, remoteCandidate].some((candidate) => (
              candidate?.type === 'local-candidate'
              && 'candidateType' in candidate
              && candidate.candidateType === 'relay'
            ));
            setRelayConfirmed(usesRelay);
            const rtt = 'currentRoundTripTime' in pair && typeof pair.currentRoundTripTime === 'number'
              ? pair.currentRoundTripTime
              : null;
            let packetsReceived = 0;
            let packetsLost = 0;
            let sampledInboundStreams = 0;
            report.forEach((stat) => {
              if (stat.type === 'inbound-rtp') {
                const current = {
                  packetsReceived: 'packetsReceived' in stat && typeof stat.packetsReceived === 'number'
                    ? stat.packetsReceived
                    : 0,
                  packetsLost: 'packetsLost' in stat && typeof stat.packetsLost === 'number'
                    ? Math.max(0, stat.packetsLost)
                    : 0,
                };
                const previous = previousInboundStats.get(stat.id);
                previousInboundStats.set(stat.id, current);
                if (!previous) return;
                packetsReceived += Math.max(0, current.packetsReceived - previous.packetsReceived);
                packetsLost += Math.max(0, current.packetsLost - previous.packetsLost);
                sampledInboundStreams += 1;
              }
            });
            const lossRate = packetsReceived + packetsLost > 0
              ? packetsLost / (packetsReceived + packetsLost)
              : null;
            setConnectionQuality(!usesRelay
              ? 'poor'
              : rtt === null || lossRate === null || sampledInboundStreams === 0
                ? 'checking'
                : rtt < 0.2 && lossRate < 0.03
                  ? 'good'
                  : rtt < 0.5 && lossRate < 0.1
                    ? 'fair'
                    : 'poor');
          }).catch((statsError: unknown) => {
            console.error('Could not read live relay connection quality:', statsError);
            if (!disposed) setConnectionQuality('checking');
          });
        }, 2500);
        void pollSignals();
        void watchSession();
      } catch (startError) {
        console.error('Could not start the live-proctoring connection:', startError);
        if (!disposed) setError(startError instanceof Error ? startError.message : 'The live connection could not start.');
      }
    };

    void start();
    return () => {
      disposed = true;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      if (statusTimer !== null) window.clearTimeout(statusTimer);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (statsTimer !== null) window.clearInterval(statsTimer);
      reconnectRef.current = async () => undefined;
      if (peer) {
        peer.ontrack = null;
        peer.onicecandidate = null;
        peer.onconnectionstatechange = null;
        peer.close();
      }
    };
  }, [role, sessionId, user]);

  return {
    remoteCameraStream,
    remoteScreenStream,
    connectionState,
    connectionQuality,
    relayConfirmed,
    reconnecting,
    reconnect: () => reconnectRef.current(),
    error,
  };
}
