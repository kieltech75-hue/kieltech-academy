import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, CheckCircle2, Maximize, Mic, Monitor, ShieldCheck } from 'lucide-react';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { MicVAD as MicVADInstance } from '@ricky0123/vad-web';
import { useAuth } from '../context/AuthContext';
import type { AssessmentIntegrityEventType } from '../lib/assessments';
import type { AssessmentQuestion } from '../types/curriculum';
import { apiUrl } from '../lib/api';
import { reportSpokenLanguageDetection } from '../hooks/useLiveProctorConnection';
import { LiveProctoringControls } from './LiveProctoringControls';
import type { AutomatedWarningType } from '../hooks/useAutomatedAssessmentWarnings';

interface AssessmentProctoringSetupProps {
  attemptActive: boolean;
  attemptId: string | null;
  assessmentStarted: boolean;
  starting: boolean;
  onStart: () => void;
  onAssessmentStarted: (expiresAt: number, serverTime: number, questions: AssessmentQuestion[]) => void;
  onMalpracticeSubmitted: (suspendedUntil?: number) => void;
  onAutomatedWarning: (type: AutomatedWarningType) => void;
  onMonitoringStateChange: (connected: boolean) => void;
  trackEvent: (type: AssessmentIntegrityEventType) => void;
}

type DevicePermissionName = 'camera' | 'microphone';
type DevicePermissionState = PermissionState | 'unavailable';
type GazeModelStatus = 'inactive' | 'loading' | 'ready' | 'error';
type SpeechModelStatus = 'inactive' | 'loading' | 'ready' | 'error';

interface PreferredTabDisplayMediaOptions extends DisplayMediaStreamOptions {
  preferCurrentTab: boolean;
  selfBrowserSurface: 'include';
}

function stopTracks(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

export const AssessmentProctoringSetup: React.FC<AssessmentProctoringSetupProps> = ({
  attemptActive,
  attemptId,
  assessmentStarted,
  starting,
  onStart,
  onAssessmentStarted,
  onMalpracticeSubmitted,
  onAutomatedWarning,
  onMonitoringStateChange,
  trackEvent,
}) => {
  const { user } = useAuth();
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [microphoneReady, setMicrophoneReady] = useState(false);
  const [screenReady, setScreenReady] = useState(false);
  const [cameraMuted, setCameraMuted] = useState(false);
  const [microphoneMuted, setMicrophoneMuted] = useState(false);
  const [screenPaused, setScreenPaused] = useState(false);
  const [cameraPermission, setCameraPermission] = useState<DevicePermissionState>('unavailable');
  const [microphonePermission, setMicrophonePermission] = useState<DevicePermissionState>('unavailable');
  const [cameraMicChecking, setCameraMicChecking] = useState(false);
  const [screenChecking, setScreenChecking] = useState(false);
  const [fullscreen, setFullscreen] = useState(Boolean(document.fullscreenElement));
  const [pageVisible, setPageVisible] = useState(document.visibilityState === 'visible');
  const [microphoneLevel, setMicrophoneLevel] = useState(0);
  const [detectedFaces, setDetectedFaces] = useState<number | null>(null);
  const [gazeModelStatus, setGazeModelStatus] = useState<GazeModelStatus>('inactive');
  const [speechModelStatus, setSpeechModelStatus] = useState<SpeechModelStatus>('inactive');
  const [serviceReachable, setServiceReachable] = useState<boolean | null>(null);
  const [networkChecking, setNetworkChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const cameraPreviewRef = useRef<HTMLVideoElement | null>(null);
  const screenPreviewRef = useRef<HTMLVideoElement | null>(null);
  const trackEventRef = useRef(trackEvent);
  const onAutomatedWarningRef = useRef(onAutomatedWarning);
  const userRef = useRef(user);
  const faceLandmarkerRef = useRef<FaceLandmarker | null>(null);
  const speechVadRef = useRef<MicVADInstance | null>(null);
  const speechVadInitializationRef = useRef<Promise<void> | null>(null);
  const lastSpeechWarningAtRef = useRef(0);
  const languageDetectionInFlightRef = useRef(false);
  const lastLanguageDetectionAtRef = useRef(0);
  const wasAttemptActiveRef = useRef(false);
  const attemptActiveRef = useRef(attemptActive);
  const assessmentStartedRef = useRef(assessmentStarted);
  const suppressedTracksRef = useRef(new Set<MediaStreamTrack>());
  const facePresenceRef = useRef<'present' | 'missing' | 'multiple' | null>(null);
  const faceCandidateRef = useRef<{ presence: 'present' | 'missing' | 'multiple'; count: number } | null>(null);
  const liveProctorConnectedRef = useRef(false);
  const monitoringInterruptedRef = useRef(false);

  trackEventRef.current = trackEvent;
  onAutomatedWarningRef.current = onAutomatedWarning;
  userRef.current = user;
  attemptActiveRef.current = attemptActive;
  assessmentStartedRef.current = assessmentStarted;
  const monitoringInterrupted = !cameraReady || !microphoneReady || !screenReady
    || cameraMuted || microphoneMuted || screenPaused
    || gazeModelStatus !== 'ready'
    || speechModelStatus !== 'ready'
    || detectedFaces !== 1
    || !fullscreen || !pageVisible;
  monitoringInterruptedRef.current = monitoringInterrupted;

  useEffect(() => {
    onMonitoringStateChange(liveProctorConnectedRef.current && !monitoringInterrupted);
  }, [monitoringInterrupted, onMonitoringStateChange]);

  const stopCameraAndMicrophone = () => {
    const audioContext = audioContextRef.current;
    audioContextRef.current = null;
    const speechDetector = speechVadRef.current;
    speechVadRef.current = null;
    const pendingSpeechInitialization = speechVadInitializationRef.current;
    cameraStreamRef.current?.getTracks().forEach((track) => {
      suppressedTracksRef.current.add(track);
      track.stop();
    });
    cameraStreamRef.current = null;
    setCameraStream(null);
    setCameraReady(false);
    setMicrophoneReady(false);
    setCameraMuted(false);
    setMicrophoneMuted(false);
    setMicrophoneLevel(0);
    setDetectedFaces(null);
    if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
    animationFrameRef.current = null;
    void (async () => {
      if (speechDetector) {
        try {
          await speechDetector.destroy();
        } catch (detectorError) {
          console.error('Could not stop the local speech-activity model:', detectorError);
        }
      }
      if (pendingSpeechInitialization) await pendingSpeechInitialization;
      if (audioContext && audioContext.state !== 'closed') {
        try {
          await audioContext.close();
        } catch (audioError) {
          console.error('Could not close the local microphone meter:', audioError);
        }
      }
    })();
    facePresenceRef.current = null;
    faceCandidateRef.current = null;
  };

  const stopScreenSharing = () => {
    screenStreamRef.current?.getTracks().forEach((track) => {
      suppressedTracksRef.current.add(track);
      track.stop();
    });
    screenStreamRef.current = null;
    setScreenStream(null);
    setScreenReady(false);
    setScreenPaused(false);
  };

  const stopMonitoring = () => {
    stopCameraAndMicrophone();
    stopScreenSharing();
  };

  useEffect(() => {
    const handleFullscreenChange = () => setFullscreen(Boolean(document.fullscreenElement));
    const handleVisibilityChange = () => setPageVisible(document.visibilityState === 'visible');
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (attemptActive) {
      wasAttemptActiveRef.current = true;
      return;
    }
    if (wasAttemptActiveRef.current) {
      wasAttemptActiveRef.current = false;
      stopMonitoring();
    }
  }, [attemptActive]);

  useEffect(() => {
    const preview = cameraPreviewRef.current;
    if (!preview || !cameraStream) return;
    if (preview.srcObject !== cameraStream) preview.srcObject = cameraStream;
    void preview.play().catch((previewError: unknown) => {
      if (previewError instanceof DOMException && previewError.name === 'AbortError') return;
      console.error('Could not start the local camera preview:', previewError);
      setError('The camera is active but its preview could not start. Close other camera apps, then restart the camera check.');
    });
  }, [attemptActive, cameraStream]);

  useEffect(() => {
    const preview = screenPreviewRef.current;
    if (!preview || !screenStream) return;
    if (preview.srcObject !== screenStream) preview.srcObject = screenStream;
    void preview.play().catch((previewError: unknown) => {
      if (previewError instanceof DOMException && previewError.name === 'AbortError') return;
      console.error('Could not start the local screen preview:', previewError);
      setError('Screen sharing is active but its preview could not start. Resume screen sharing and retry.');
    });
  }, [attemptActive, screenStream]);

  useEffect(() => {
    if (!cameraStream || !navigator.permissions?.query) return undefined;
    let active = true;
    const listeners: Array<{ status: PermissionStatus; handler: () => void }> = [];
    const permissions: Array<{
      name: DevicePermissionName;
      setState: (state: DevicePermissionState) => void;
      deniedEvent: 'camera_permission_denied' | 'microphone_permission_denied';
      restoredEvent: 'camera_permission_restored' | 'microphone_permission_restored';
    }> = [
      {
        name: 'camera',
        setState: setCameraPermission,
        deniedEvent: 'camera_permission_denied',
        restoredEvent: 'camera_permission_restored',
      },
      {
        name: 'microphone',
        setState: setMicrophonePermission,
        deniedEvent: 'microphone_permission_denied',
        restoredEvent: 'microphone_permission_restored',
      },
    ];

    permissions.forEach(({ name, setState, deniedEvent, restoredEvent }) => {
      void navigator.permissions.query({ name } as PermissionDescriptor).then((status) => {
        if (!active) return;
        let previousState = status.state;
        setState(previousState);
        const handler = () => {
          if (!active) return;
          const nextState = status.state;
          setState(nextState);
          if (previousState === nextState) return;
          const wasDenied = previousState === 'denied';
          previousState = nextState;
          if (!attemptActiveRef.current) return;
          if (nextState === 'denied') trackEventRef.current(deniedEvent);
          else if (wasDenied && nextState === 'granted') {
            trackEventRef.current(restoredEvent);
          }
        };
        status.addEventListener('change', handler);
        listeners.push({ status, handler });
      }).catch((permissionError: unknown) => {
        if (!active) return;
        console.info(`The browser does not expose ${name} permission changes:`, permissionError);
        setState('unavailable');
      });
    });

    return () => {
      active = false;
      listeners.forEach(({ status, handler }) => status.removeEventListener('change', handler));
    };
  }, [cameraStream]);

  useEffect(() => {
    if (!cameraStream) {
      setGazeModelStatus('inactive');
      setDetectedFaces(null);
      return undefined;
    }

    let active = true;
    let detector: FaceLandmarker | null = null;
    setGazeModelStatus('loading');
    setError(null);
    const initializeDetector = async () => {
      try {
        const wasmBasePath = `${import.meta.env.BASE_URL}mediapipe/wasm`;
        const modelOptions = {
          baseOptions: {
            modelAssetPath: `${import.meta.env.BASE_URL}models/face_landmarker.task`,
            delegate: 'CPU' as const,
          },
          runningMode: 'VIDEO' as const,
          numFaces: 3,
          outputFaceBlendshapes: true,
        };
        const files = await FilesetResolver.forVisionTasks(wasmBasePath);
        detector = await FaceLandmarker.createFromOptions(files, modelOptions);
        if (!active) {
          detector.close();
          return;
        }
        faceLandmarkerRef.current = detector;
        setGazeModelStatus('ready');
      } catch (detectorError) {
        console.error('Could not initialize the local gaze and face-presence model:', detectorError);
        if (!active) return;
        setGazeModelStatus('error');
        setDetectedFaces(null);
        setError('Camera gaze detection could not load its face model. Check your connection and reload this page, then retry the camera check.');
      }
    };
    void initializeDetector();

    return () => {
      active = false;
      if (faceLandmarkerRef.current === detector) faceLandmarkerRef.current = null;
      detector?.close();
    };
  }, [cameraStream]);

  useEffect(() => {
    if (!cameraStream) {
      setSpeechModelStatus('inactive');
      return undefined;
    }

    let active = true;
    let detector: MicVADInstance | null = null;
    const audioContext = audioContextRef.current;
    setSpeechModelStatus('loading');

    const initializeDetector = async () => {
      try {
        if (!audioContext) {
          throw new Error('The local microphone audio context is unavailable.');
        }
        const { MicVAD } = await import('@ricky0123/vad-web');
        if (!active) return;
        const assetBase = `${import.meta.env.BASE_URL}assessment-vad/`;
        detector = await MicVAD.new({
          model: 'v5',
          baseAssetPath: assetBase,
          onnxWASMBasePath: assetBase,
          audioContext,
          startOnLoad: false,
          minSpeechMs: 1000,
          getStream: async () => {
            const microphoneTrack = cameraStream.getAudioTracks()[0];
            if (!microphoneTrack || microphoneTrack.readyState !== 'live') {
              throw new Error('The assessment microphone is unavailable.');
            }
            return new MediaStream([microphoneTrack]);
          },
          pauseStream: async () => {},
          resumeStream: async (stream) => stream,
          onSpeechEnd: (audio) => {
            if (!attemptActiveRef.current || !assessmentStartedRef.current) return;
            if (audio.length >= 16_000) {
              const now = Date.now();
              if (now - lastSpeechWarningAtRef.current >= 30_000) {
                lastSpeechWarningAtRef.current = now;
                onAutomatedWarningRef.current('speech_detected');
              }
            }
            if (audio.length < 5 * 16_000
              || !attemptId
              || !userRef.current
              || languageDetectionInFlightRef.current
              || Date.now() - lastLanguageDetectionAtRef.current < 60_000) return;

            const sample = audio.length > 15 * 16_000
              ? audio.subarray(audio.length - 15 * 16_000)
              : audio;
            languageDetectionInFlightRef.current = true;
            lastLanguageDetectionAtRef.current = Date.now();
            void (async () => {
              const learner = userRef.current;
              if (!learner || !assessmentStartedRef.current) return;
              await reportSpokenLanguageDetection(
                learner,
                attemptId,
                crypto.randomUUID(),
                sample,
              );
            })().catch((identificationError: unknown) => {
              console.error('Could not submit audio for backend language identification:', identificationError);
            }).finally(() => {
              languageDetectionInFlightRef.current = false;
            });
          },
          ortConfig: (ort) => {
            const runtimeFile = window.crossOriginIsolated
              ? 'ort-wasm-simd-threaded'
              : 'ort-wasm-simd-threaded.asyncify';
            ort.env.wasm.numThreads = 1;
            ort.env.wasm.wasmPaths = {
              wasm: `${assetBase}${runtimeFile}.wasm`,
              mjs: `${assetBase}${runtimeFile}.mjs`,
            };
          },
        });
        await detector.start();
        await detector.pause();
        if (!active) {
          await detector.destroy();
          detector = null;
          return;
        }
        speechVadRef.current = detector;
        setSpeechModelStatus('ready');
      } catch (detectorError) {
        if (detector) {
          try {
            await detector.destroy();
          } catch (cleanupError) {
            console.error('Could not release the local speech-activity model:', cleanupError);
          }
          detector = null;
        }
        if (!active) return;
        console.error('Could not initialize the local speech-activity model:', detectorError);
        setSpeechModelStatus('error');
        setError('Local speech detection could not start. Restart the camera and microphone check, then try again.');
        return;
      }
    };

    const initialization = initializeDetector();
    speechVadInitializationRef.current = initialization;
    void initialization.finally(() => {
      if (speechVadInitializationRef.current === initialization) {
        speechVadInitializationRef.current = null;
      }
    });
    return () => {
      active = false;
      if (detector && speechVadRef.current === detector) {
        speechVadRef.current = null;
        void detector.destroy().catch((detectorError: unknown) => {
          console.error('Could not stop the local speech-activity model:', detectorError);
        });
      }
    };
  }, [cameraStream]);

  useEffect(() => {
    const detector = speechVadRef.current;
    if (!detector || speechModelStatus !== 'ready') return;

    if (assessmentStarted) {
      void detector.start().catch((detectorError: unknown) => {
        console.error('Could not start the local speech-activity model:', detectorError);
        setSpeechModelStatus('error');
        setError('Local speech detection was interrupted. The exam will stay locked until the check is restored.');
      });
    } else {
      void detector.pause().catch((detectorError: unknown) => {
        console.error('Could not pause the local speech-activity model:', detectorError);
        setSpeechModelStatus('error');
        setError('Local speech detection could not be paused safely. Restart the camera and microphone check.');
      });
    }
  }, [assessmentStarted, speechModelStatus]);

  useEffect(() => {
    const detector = faceLandmarkerRef.current;
    if (!cameraStream || gazeModelStatus !== 'ready' || !detector) {
      setDetectedFaces(null);
      return undefined;
    }

    let checking = false;
    let failed = false;
    let gazeAwayFrames = 0;
    let gazeCenterFrames = 0;
    let gazeEpisodeWarned = false;
    let lastGazeWarningAt = 0;
    const intervalId = window.setInterval(() => {
      const video = cameraPreviewRef.current;
      if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || checking || failed) return;
      checking = true;
      try {
        const result = detector.detectForVideo(video, performance.now());
        const faceCount = result.faceLandmarks.length;
        const nextPresence = faceCount === 1 ? 'present' : faceCount === 0 ? 'missing' : 'multiple';
        let candidate = faceCandidateRef.current;
        if (candidate?.presence === nextPresence) candidate.count += 1;
        else candidate = { presence: nextPresence, count: 1 };
        faceCandidateRef.current = candidate;
        if (candidate.count >= 3) {
          const previousPresence = facePresenceRef.current;
          setDetectedFaces(faceCount);
          facePresenceRef.current = nextPresence;
          if (attemptActiveRef.current && previousPresence !== nextPresence) {
            if (nextPresence === 'missing') trackEventRef.current('face_not_detected');
            else if (nextPresence === 'multiple') trackEventRef.current('multiple_faces_detected');
            else if (previousPresence === 'missing' || previousPresence === 'multiple') {
              trackEventRef.current('face_presence_restored');
            }
          }
        }

        if (!assessmentStarted || faceCount !== 1) {
          gazeAwayFrames = 0;
          gazeCenterFrames = 0;
          return;
        }
        const blendshapes = result.faceBlendshapes?.[0]?.categories || [];
        const scores = new Map(blendshapes.map(({ categoryName, score }) => [categoryName, score]));
        const mean = (first: string, second: string) => (
          ((scores.get(first) || 0) + (scores.get(second) || 0)) / 2
        );
        const horizontalLook = Math.max(
          mean('eyeLookOutLeft', 'eyeLookInRight'),
          mean('eyeLookInLeft', 'eyeLookOutRight'),
        );
        const directionalLook = Math.max(
          mean('eyeLookUpLeft', 'eyeLookUpRight'),
          mean('eyeLookDownLeft', 'eyeLookDownRight'),
          horizontalLook,
        );
        if (directionalLook >= 0.62) {
          gazeAwayFrames += 1;
          gazeCenterFrames = 0;
          if (!gazeEpisodeWarned && gazeAwayFrames >= 6 && Date.now() - lastGazeWarningAt >= 30000) {
            gazeEpisodeWarned = true;
            lastGazeWarningAt = Date.now();
            onAutomatedWarningRef.current('looking_away');
          }
        } else {
          gazeAwayFrames = 0;
          gazeCenterFrames += 1;
          if (gazeCenterFrames >= 6) gazeEpisodeWarned = false;
        }
      } catch (detectionError) {
        failed = true;
        console.error('Could not run the local camera gaze and presence model:', detectionError);
        setGazeModelStatus('error');
        setError('Local camera gaze detection was interrupted. The exam will stay locked until the check is restored.');
        setDetectedFaces(null);
        facePresenceRef.current = null;
        faceCandidateRef.current = null;
      } finally {
        checking = false;
      }
    }, 500);

    return () => window.clearInterval(intervalId);
  }, [assessmentStarted, cameraStream, gazeModelStatus]);

  useEffect(() => () => {
    stopTracks(cameraStreamRef.current);
    stopTracks(screenStreamRef.current);
    if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
    if (audioContextRef.current) void audioContextRef.current.close();
  }, []);

  const checkCameraAndMicrophone = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser does not support the required camera and microphone checks. Try a supported browser and device.');
      return;
    }
    if (cameraMicChecking) return;
    setCameraMicChecking(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      if (!stream.getVideoTracks().some((track) => track.readyState === 'live')
        || !stream.getAudioTracks().some((track) => track.readyState === 'live')) {
        stopTracks(stream);
        throw new Error('Enable both a camera and a microphone, then retry the device check.');
      }
      stopCameraAndMicrophone();
      cameraStreamRef.current = stream;
      setCameraStream(stream);
      setCameraReady(true);
      setMicrophoneReady(true);

      const audioContext = new AudioContext();
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      audioContext.createMediaStreamSource(stream).connect(analyser);
      audioContextRef.current = audioContext;
      const samples = new Uint8Array(analyser.fftSize);
      let lastUpdate = 0;
      const measureLevel = (time: number) => {
        analyser.getByteTimeDomainData(samples);
        let sumSquares = 0;
        samples.forEach((sample) => {
          const amplitude = (sample - 128) / 128;
          sumSquares += amplitude * amplitude;
        });
        if (time - lastUpdate > 250) {
          setMicrophoneLevel(Math.min(100, Math.round(Math.sqrt(sumSquares / samples.length) * 400)));
          lastUpdate = time;
        }
        animationFrameRef.current = requestAnimationFrame(measureLevel);
      };
      animationFrameRef.current = requestAnimationFrame(measureLevel);

      stream.getVideoTracks()[0].addEventListener('ended', () => {
        setCameraReady(false);
        if (attemptActiveRef.current && !suppressedTracksRef.current.has(stream.getVideoTracks()[0])) {
          trackEventRef.current('camera_stopped');
        }
      }, { once: true });
      stream.getVideoTracks()[0].addEventListener('mute', () => {
        setCameraMuted(true);
        if (attemptActiveRef.current && !suppressedTracksRef.current.has(stream.getVideoTracks()[0])) {
          trackEventRef.current('camera_muted');
        }
      });
      stream.getVideoTracks()[0].addEventListener('unmute', () => {
        setCameraMuted(false);
        if (attemptActiveRef.current && !suppressedTracksRef.current.has(stream.getVideoTracks()[0])) {
          trackEventRef.current('camera_signal_restored');
        }
      });
      stream.getAudioTracks()[0].addEventListener('ended', () => {
        setMicrophoneReady(false);
        if (attemptActiveRef.current && !suppressedTracksRef.current.has(stream.getAudioTracks()[0])) {
          trackEventRef.current('microphone_stopped');
        }
      }, { once: true });
      stream.getAudioTracks()[0].addEventListener('mute', () => {
        setMicrophoneMuted(true);
        if (attemptActiveRef.current && !suppressedTracksRef.current.has(stream.getAudioTracks()[0])) {
          trackEventRef.current('microphone_muted');
        }
      });
      stream.getAudioTracks()[0].addEventListener('unmute', () => {
        setMicrophoneMuted(false);
        if (attemptActiveRef.current && !suppressedTracksRef.current.has(stream.getAudioTracks()[0])) {
          trackEventRef.current('microphone_signal_restored');
        }
      });
    } catch (deviceError) {
      stopCameraAndMicrophone();
      console.error('Could not access assessment camera and microphone:', deviceError);
      const errorName = deviceError instanceof DOMException ? deviceError.name : '';
      setError(errorName === 'NotAllowedError' || errorName === 'PermissionDeniedError'
        ? 'Camera or microphone permission is blocked. Allow access in your browser or site settings, then retry.'
        : deviceError instanceof Error
          ? deviceError.message
          : 'Camera and microphone access was unavailable. Check your device and browser permissions, then retry.');
    } finally {
      setCameraMicChecking(false);
    }
  };

  const checkNetwork = async () => {
    setNetworkChecking(true);
    setServiceReachable(null);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(apiUrl('/api/health'), {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`The assessment service returned HTTP ${response.status}.`);
      }
      const result = await response.json() as { status?: string };
      if (result.status !== 'ok') {
        throw new Error('The assessment service did not confirm readiness.');
      }
      setServiceReachable(true);
      setError(null);
    } catch (networkError) {
      console.error('Could not complete the assessment network readiness check:', networkError);
      setServiceReachable(false);
      setError(navigator.onLine
        ? 'The assessment service could not be reached. Check your connection, then retry the network check before starting.'
        : 'Your device reports that it is offline. Reconnect to the internet, then retry the network check.');
    } finally {
      window.clearTimeout(timeout);
      setNetworkChecking(false);
    }
  };

  const shareScreen = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError('This browser does not support the required screen-sharing check. Try a supported browser and device.');
      return;
    }
    if (screenChecking) return;
    setScreenChecking(true);
    try {
      const options: PreferredTabDisplayMediaOptions = {
        video: { displaySurface: 'browser' },
        audio: false,
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
      };
      const stream = await navigator.mediaDevices.getDisplayMedia(options);
      if (!stream.getVideoTracks().some((track) => track.readyState === 'live')) {
        stopTracks(stream);
        throw new Error('Screen sharing did not provide an active display. Select a screen and retry.');
      }
      stopScreenSharing();
      screenStreamRef.current = stream;
      setScreenStream(stream);
      setScreenReady(true);
      stream.getVideoTracks()[0].addEventListener('ended', () => {
        setScreenReady(false);
        if (attemptActiveRef.current && !suppressedTracksRef.current.has(stream.getVideoTracks()[0])) {
          trackEventRef.current('screen_share_stopped');
        }
      }, { once: true });
      stream.getVideoTracks()[0].addEventListener('mute', () => {
        setScreenPaused(true);
        if (attemptActiveRef.current && !suppressedTracksRef.current.has(stream.getVideoTracks()[0])) {
          trackEventRef.current('screen_share_paused');
        }
      });
      stream.getVideoTracks()[0].addEventListener('unmute', () => {
        setScreenPaused(false);
        if (attemptActiveRef.current && !suppressedTracksRef.current.has(stream.getVideoTracks()[0])) {
          trackEventRef.current('screen_share_resumed');
        }
      });
    } catch (screenError) {
      console.error('Could not start local assessment screen sharing:', screenError);
      setError(screenError instanceof Error && screenError.name !== 'NotAllowedError'
        ? screenError.message
        : 'Screen sharing was cancelled or blocked. Select a screen and retry.');
    } finally {
      setScreenChecking(false);
    }
  };

  const startMonitored = async () => {
    setError(null);
    if (!cameraReady || !microphoneReady || !screenReady
      || gazeModelStatus !== 'ready' || speechModelStatus !== 'ready'
      || detectedFaces !== 1) {
      setError('Camera, microphone, screen sharing, and the required camera and speech checks must be ready, with one person detected.');
      return;
    }
    try {
      if (!document.fullscreenElement) {
        if (!document.documentElement.requestFullscreen) {
          throw new Error('Fullscreen is not supported by this browser. Try a supported browser.');
        }
        await document.documentElement.requestFullscreen();
      }
      onStart();
    } catch (fullscreenError) {
      console.error('Could not enter fullscreen for the assessment:', fullscreenError);
      setError('Fullscreen could not be enabled. Allow fullscreen access and retry.');
    }
  };

  const reenterFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.();
      }
    } catch (fullscreenError) {
      console.error('Could not re-enter fullscreen for the assessment:', fullscreenError);
      setError('Fullscreen could not be restored. Your assessment can continue; this event is recorded as context.');
    }
  };

  if (!attemptActive && starting) {
    return <p className="rounded-lg border border-sky-500/30 bg-sky-950/20 p-3 text-xs text-sky-100" role="status">Starting your assessment…</p>;
  }

  if (attemptActive) {
    const monitoringIssues = [
      ...(!cameraReady
        ? [cameraPermission === 'denied'
          ? 'Camera permission is blocked or was revoked. Allow it in browser settings, then restart the camera check.'
          : 'Camera signal is unavailable. Restart the camera check.']
        : []),
      ...(!microphoneReady
        ? [microphonePermission === 'denied'
          ? 'Microphone permission is blocked or was revoked. Allow it in browser settings, then restart the microphone check.'
          : 'Microphone signal is unavailable. Restart the microphone check.']
        : []),
      ...(cameraMuted ? ['The camera signal is temporarily interrupted.'] : []),
      ...(microphoneMuted ? ['The microphone signal is temporarily interrupted.'] : []),
      ...(!screenReady
        ? ['Screen sharing stopped. Select a screen again to resume the check.']
        : []),
      ...(screenPaused ? ['Screen sharing is paused. Resume sharing from the browser prompt.'] : []),
      ...(gazeModelStatus !== 'ready'
        ? ['The local gaze-estimation model is unavailable. Restart the camera and microphone check.']
        : []),
      ...(speechModelStatus !== 'ready'
        ? ['The local speech-detection model is unavailable. Restart the camera and microphone check.']
        : []),
      ...(detectedFaces !== 1
        ? ['The local camera check is not detecting exactly one person.']
        : []),
      ...(!fullscreen ? ['Fullscreen was exited. Re-enter fullscreen if possible.'] : []),
      ...(!pageVisible ? ['The assessment page is not visible.'] : []),
    ];

    return (
      <section
        aria-hidden={assessmentStarted && !monitoringInterrupted}
        className={assessmentStarted && !monitoringInterrupted
          ? 'fixed left-[-10000px] top-0 h-px w-px overflow-hidden opacity-0 pointer-events-none'
          : 'space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-950/10 p-4'}
        inert={assessmentStarted && !monitoringInterrupted}
        aria-label="Assessment monitoring status"
      >
        <p className={`flex items-center gap-2 text-sm font-semibold ${monitoringInterrupted ? 'text-amber-100' : 'text-emerald-100'}`} role="status">
          {monitoringInterrupted ? <AlertCircle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
          {monitoringInterrupted ? 'A local check is interrupted' : 'Local checks active'}
        </p>
        <p className="text-xs leading-5 text-slate-300">
          A live school proctor is required for the full exam. After you consent, camera, microphone, and screen streams are relayed for real-time review and are not recorded or stored. Camera frames and microphone audio are also analyzed locally for possible looking-away and sustained speech; the models do not identify you or recognize spoken words, and their estimates can be wrong.
        </p>
        {!assessmentStarted && (
          <p className="rounded-lg border border-violet-500/30 bg-violet-950/20 p-3 text-xs text-violet-100" role="status">
            Waiting for a proctor to accept, connect, and start your exam. You cannot see the questions or timer until then.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <video ref={cameraPreviewRef} autoPlay className="max-h-40 w-full rounded-lg bg-black object-contain" muted playsInline aria-label="Local camera preview" />
          <video ref={screenPreviewRef} autoPlay className="max-h-40 w-full rounded-lg bg-black object-contain" muted playsInline aria-label="Local screen preview" />
        </div>
        <p className="flex items-center gap-2 text-xs text-slate-300">
          <Mic className="h-4 w-4" /> Microphone level and speech activity are measured locally.
          <span className="h-2 w-16 overflow-hidden rounded bg-slate-700" aria-label={`Microphone level ${microphoneLevel}%`}>
            <span className="block h-full bg-emerald-400" style={{ width: `${microphoneLevel}%` }} />
          </span>
        </p>
        <p className="text-xs text-slate-300" role="status">
          Camera presence check: {detectedFaces === null
            ? gazeModelStatus === 'loading' ? 'loading local model' : gazeModelStatus === 'error' ? 'unavailable; restart camera check' : 'waiting for camera'
            : detectedFaces === 1
              ? 'one person detected'
              : detectedFaces === 0
                ? 'no person detected'
                : 'multiple people detected'}
        </p>
        <p className="text-xs text-slate-300" role="status">
          Local looking-away warning model: {gazeModelStatus === 'ready'
            ? 'active; sustained estimates may count as warnings'
            : gazeModelStatus === 'loading' ? 'loading' : 'unavailable'}
        </p>
        <p className="text-xs text-slate-300" role="status">
          Local speech warning model: {speechModelStatus === 'ready'
            ? 'ready; sustained speech-like audio may count as a warning'
            : speechModelStatus === 'loading' ? 'loading' : 'unavailable'}
        </p>
        <p className="text-xs text-slate-300" role="status">
          Spoken-language identification is optional and runs on the school backend; only confident labels are saved as context.
        </p>
        <p className="text-xs text-slate-400">
          Device permission status: camera {cameraPermission} · microphone {microphonePermission}
        </p>
        {error && <p className="flex items-start gap-2 text-xs text-amber-200" role="alert"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}
        <div className="flex flex-wrap gap-2">
          {(!cameraReady || !microphoneReady || cameraMuted || microphoneMuted
            || speechModelStatus === 'error') && (
            <button
              className="rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-semibold text-amber-100 hover:bg-amber-500/10"
              disabled={cameraMicChecking}
              onClick={() => void checkCameraAndMicrophone()}
              type="button"
            >
              {cameraMicChecking ? 'Requesting camera and microphone…' : 'Restart camera and microphone checks'}
            </button>
          )}
          {(!screenReady || screenPaused) && (
            <button
              className="rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-semibold text-amber-100 hover:bg-amber-500/10"
              disabled={screenChecking}
              onClick={() => void shareScreen()}
              type="button"
            >
              {screenChecking ? 'Requesting screen…' : 'Resume screen sharing'}
            </button>
          )}
        </div>
        {monitoringInterrupted && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 p-3 text-xs leading-5 text-amber-100" role="alert" aria-live="assertive">
            <p className="font-semibold">A local check needs attention. Exam questions are locked until monitoring is restored; this check alone does not count as a malpractice incident.</p>
            <ul className="mt-1 list-disc space-y-1 pl-4">
              {monitoringIssues.map((issue) => <li key={issue}>{issue}</li>)}
            </ul>
            <p className="mt-2">Only interruption type and server receipt time are saved in the assessment record. Media remains relayed only to the assigned live proctor as consented; it is not stored.</p>
          </div>
        )}
        {!fullscreen && (
          <button className="inline-flex items-center gap-2 rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-semibold text-amber-100" onClick={() => void reenterFullscreen()} type="button">
            <Maximize className="h-4 w-4" /> Re-enter fullscreen
          </button>
        )}
        {attemptId && (
          <LiveProctoringControls
            attemptId={attemptId}
            cameraStream={cameraStream}
            screenStream={screenStream}
            onAssessmentStarted={onAssessmentStarted}
            onMalpracticeSubmitted={onMalpracticeSubmitted}
            onMonitoringStateChange={(connected) => {
              liveProctorConnectedRef.current = connected;
              onMonitoringStateChange(connected && !monitoringInterruptedRef.current);
            }}
          />
        )}
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-4" aria-labelledby="assessment-device-checks">
      <div>
        <h2 id="assessment-device-checks" className="flex items-center gap-2 text-sm font-semibold text-indigo-100">
          <ShieldCheck className="h-4 w-4" /> Required device checks
        </h2>
        <p className="mt-1 text-xs leading-5 text-slate-300">
          Before you can start, this assessment checks your camera, microphone, selected screen, and fullscreen. The local speech detector must also load. A live proctor is required for the exam; your streams are relayed only after you explicitly consent and are not recorded or stored.
        </p>
      </div>

      <div className="rounded-lg border border-sky-500/25 bg-sky-950/15 p-3 text-xs leading-5 text-sky-100">
        <p className="font-semibold">Camera, microphone, screen-sharing, and fullscreen checks are required to take this assessment.</p>
        <p className="mt-1 text-slate-300">
          You may use browser zoom, keyboard navigation, and a screen reader. If your device or circumstances prevent you from completing these checks, contact your school before the assessment.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <button className="flex items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-3 text-left text-xs text-slate-200 hover:border-indigo-400" disabled={starting || cameraMicChecking} onClick={() => void checkCameraAndMicrophone()} type="button">
          <span className="flex items-center gap-2"><Camera className="h-4 w-4" /> Camera + mic</span>
          {cameraReady && microphoneReady && detectedFaces === 1 ? <CheckCircle2 className="h-4 w-4 text-emerald-300" /> : <span>Check</span>}
        </button>
        <button className="flex items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-3 text-left text-xs text-slate-200 hover:border-indigo-400" disabled={starting || screenChecking} onClick={() => void shareScreen()} type="button">
          <span className="flex items-center gap-2"><Monitor className="h-4 w-4" /> Share current tab</span>
          {screenReady ? <CheckCircle2 className="h-4 w-4 text-emerald-300" /> : <span>Select</span>}
        </button>
        <div className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-3 text-xs text-slate-300">
          <Maximize className="h-4 w-4" /> Fullscreen is enabled when you start
        </div>
        <p className="text-xs text-slate-400" role="status">
          Browser readiness: {window.isSecureContext ? 'secure page' : 'secure page required'} ·
          {' '}{'mediaDevices' in navigator && 'getUserMedia' in navigator.mediaDevices ? 'camera/microphone API supported' : 'camera/microphone API unavailable'} ·
          {' '}{'mediaDevices' in navigator && 'getDisplayMedia' in navigator.mediaDevices ? 'screen-sharing API supported' : 'screen-sharing API unavailable'} ·
          {' '}{typeof RTCPeerConnection !== 'undefined' ? 'WebRTC supported' : 'WebRTC unavailable'} ·
          {' '}Local camera gaze model: {gazeModelStatus === 'ready'
            ? 'ready'
            : gazeModelStatus === 'loading' ? 'loading' : gazeModelStatus === 'error' ? 'unavailable' : 'not started'} ·
          {' '}Local speech model: {speechModelStatus === 'ready'
            ? 'ready'
            : speechModelStatus === 'loading' ? 'loading' : speechModelStatus === 'error' ? 'unavailable' : 'not started'} ·
          {' '}Language identification: backend optional
        </p>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
          <span role="status">
            Network / assessment service: {serviceReachable === true
              ? 'reachable'
              : serviceReachable === false
                ? 'unavailable'
                : navigator.onLine
                  ? 'not tested'
                  : 'device reports offline'}
          </span>
          <button
            className="rounded-lg border border-slate-700 px-3 py-2 font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50"
            disabled={networkChecking || starting}
            onClick={() => void checkNetwork()}
            type="button"
          >
            {networkChecking ? 'Testing connection…' : 'Test network connection'}
          </button>
        </div>
        {serviceReachable === false && (
          <p className="text-xs leading-5 text-amber-200" role="alert">
            Keep the assessment page open. Check Wi-Fi or mobile data, reconnect, and run the test again. Do not start until this check succeeds; the assessment deadline does not pause if the connection is lost.
          </p>
        )}
      </div>

      {(cameraStream || screenStream) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {cameraStream && <video ref={cameraPreviewRef} autoPlay className="max-h-40 w-full rounded-lg bg-black object-contain" muted playsInline aria-label="Local camera preview" />}
          {screenStream && <video ref={screenPreviewRef} autoPlay className="max-h-40 w-full rounded-lg bg-black object-contain" muted playsInline aria-label="Local screen preview" />}
        </div>
      )}

      {error && <p className="flex items-start gap-2 text-xs text-amber-200" role="alert"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}

      <div className="flex flex-wrap gap-2">
        <button className="rounded-lg bg-indigo-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-indigo-300 disabled:cursor-not-allowed disabled:opacity-50" disabled={starting || !cameraReady || !microphoneReady || !screenReady || gazeModelStatus !== 'ready' || detectedFaces !== 1} onClick={() => void startMonitored()} type="button">
          {starting ? 'Starting…' : 'Start assessment'}
        </button>
      </div>
    </section>
  );
};
