import React from 'react';
import { Info, ShieldCheck } from 'lucide-react';

export const ASSESSMENT_INTEGRITY_NOTICE_VERSION = 'privacy-integrity-v12';

interface AssessmentIntegrityNoticeProps {
  accepted: boolean;
  starting: boolean;
  onAccept: () => void;
}

export const AssessmentIntegrityNotice: React.FC<AssessmentIntegrityNoticeProps> = ({
  accepted,
  starting,
  onAccept,
}) => (
  <section className="space-y-3 rounded-xl border border-sky-500/30 bg-sky-950/20 p-4" aria-labelledby="assessment-integrity-notice">
    <h2 id="assessment-integrity-notice" className="flex items-center gap-2 text-sm font-semibold text-sky-100">
      <ShieldCheck className="h-4 w-4" />
      Assessment integrity and privacy
    </h2>
    <ul className="space-y-1.5 text-xs leading-5 text-slate-300">
      <li>Camera, microphone, and screen checks are required and run locally until you explicitly consent to live monitoring. A live school proctor must be connected before the exam starts and remain connected throughout. After consent, your streams are relayed in real time through the school-controlled TURN server. Media is not recorded or stored. A local face-landmark model processes camera frames in your browser for face presence and sustained eye direction; it does not identify you, and camera frames are not uploaded to a model service or stored. A separate local voice-activity model checks for sustained speech-like audio; it does not transcribe speech, identify words or speakers, or upload audio for speech recognition. For a speech segment at least five seconds long, a short audio sample may be sent to the school backend for language identification. The backend processes it in memory and discards it after inference; only a confident language label and event timestamp are saved as activity context. Audio and transcripts are not retained by the language-identification service. The 107-language model is downloaded and cached on the backend, not on your device. Your microphone stream is also shared with the assigned live proctor after you consent.</li>
      <li>Automated estimates can be wrong: the camera model can misread normal eye movement, disability-related movement, lighting, camera placement, or device performance; the microphone model can mistake nearby voices or other sounds for speech or miss quiet speech; language labels may be inaccurate, especially for short clips, accents, or noisy audio. Language labels are context only and never count as warnings. A sustained estimate of looking away (about three seconds), speech-like audio (about one second; at most one speech warning every 30 seconds), or leaving the assessment page for at least one second can each count as an automated warning; the assigned proctor can also issue a warning after personally confirming an incident. The first three warnings prompt alerts. A fourth warning submits and tags the attempt for malpractice. A tagged attempt receives no score, grade, or GP credit, and a rewrite of the same assessment is required. A second tagged attempt results in a one-week suspension of the student account. You may request a human review within 14 days after submission and appeal the response within 14 days; an appeal is handled by a different authorized reviewer.</li>
      <li>The service also records timestamps for answer changes and limited browser signals such as tab visibility, focus, clipboard actions, fullscreen changes, and connection status. Signals other than tab departures, sustained local gaze estimates, and speech-like audio are context only and do not count as warnings. Detected language labels are context only and never count as warnings. If your device or circumstances prevent the required checks or live session, contact your school before the assessment. Request metadata is scheduled for deletion within 24 hours after session end or assessment expiry; signaling data is deleted when the session ends; activity records are retained for up to 90 days.</li>
      <li>Your attempt deadline is set and enforced by the assessment server. Losing internet does not pause the timer, and answer changes are not saved until submission. If you lose connection, keep this page open, reconnect, and retry submission before the deadline.</li>
    </ul>
    {accepted ? (
      <p className="flex items-center gap-2 text-xs font-medium text-emerald-200" role="status">
        <Info className="h-4 w-4" /> Notice acknowledged; complete the required device checks below.
      </p>
    ) : (
      <button
        className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
        disabled={starting}
        onClick={onAccept}
        type="button"
      >
        {starting ? 'Starting…' : 'I understand — start assessment'}
      </button>
    )}
  </section>
);
