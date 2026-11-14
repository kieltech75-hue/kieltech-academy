import React, { useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { AutomatedWarning } from '../hooks/useAutomatedAssessmentWarnings';

interface AutomatedAssessmentWarningDialogProps {
  warning: AutomatedWarning | null;
  onDismiss: () => void;
  onRetry: () => void;
}

export const AutomatedAssessmentWarningDialog: React.FC<AutomatedAssessmentWarningDialogProps> = ({
  warning,
  onDismiss,
  onRetry,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const isOpen = Boolean(warning);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !isOpen || dialog.open) return;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [isOpen]);

  if (!warning) return null;

  const reason = warning.type === 'tab_switch'
    ? 'The assessment page was hidden. Return to the exam and keep it open.'
    : warning.type === 'looking_away'
      ? 'The local camera model estimated that your eyes were directed away from the assessment for several seconds. The estimate can be wrong; look back at your work.'
      : 'The local microphone model detected sustained speech-like audio. It does not identify who spoke or what was said; nearby voices or other sounds may cause a false detection.';

  return (
      <dialog
        aria-labelledby="assessment-warning-title"
        className="m-auto w-full max-w-lg border-0 bg-transparent p-4 text-slate-100 backdrop:bg-slate-950/85"
        ref={dialogRef}
        role="alertdialog"
      >
        <section className="space-y-4 rounded-2xl border border-amber-400/50 bg-slate-900 p-6 shadow-2xl">
        <h2 id="assessment-warning-title" className="flex items-center gap-2 text-xl font-black text-amber-200">
          <AlertTriangle className="h-6 w-6" />
          {warning.warningNumber
            ? `Assessment warning ${warning.warningNumber}`
            : 'Assessment warning'}
        </h2>
        <p className="text-sm leading-6 text-slate-200">{reason}</p>
        {warning.submitting && (
          <p className="text-xs text-amber-100" role="status">Recording this warning with the assessment service…</p>
        )}
        {warning.error && <p className="text-sm text-rose-200" role="alert">{warning.error}</p>}
        {warning.malpracticeTagged && (
          <p className="text-sm font-semibold text-rose-200" role="alert">
            The attempt has been submitted and tagged. It will not receive a grade or GP credit.
          </p>
        )}
        {!warning.malpracticeTagged && warning.warningNumber !== undefined && (
          <p className="text-xs leading-5 text-amber-100">
            The fourth recorded warning submits and tags the attempt. A later tagged attempt may result in a one-week suspension.
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {warning.error && warning.warningNumber === undefined && (
            <button
              className="rounded-lg border border-amber-300/50 px-4 py-2 text-sm font-semibold text-amber-100 hover:bg-amber-400/10"
              onClick={onRetry}
              type="button"
            >
              Retry recording
            </button>
          )}
          <button
            className="rounded-lg bg-amber-300 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-amber-200 disabled:opacity-50"
            disabled={warning.submitting}
            onClick={onDismiss}
            type="button"
          >
            {warning.malpracticeTagged ? 'Continue' : 'Return to assessment'}
          </button>
        </div>
        </section>
      </dialog>
  );
};
