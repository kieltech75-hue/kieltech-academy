import React, { useEffect, useState } from 'react';
import { Award, CheckCircle, Copy, Printer, ShieldCheck, X } from 'lucide-react';
import type { CertificateData } from '../types/curriculum';
import { KielTechLogo } from './KielTechLogo';

interface CourseCompletionCertificateModalProps {
  isOpen: boolean;
  onClose: () => void;
  certificate: CertificateData;
}

export const CourseCompletionCertificateModal: React.FC<CourseCompletionCertificateModalProps> = ({
  isOpen,
  onClose,
  certificate,
}) => {
  const [copyError, setCopyError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    document.body.classList.add('printing-course-certificate');
    return () => document.body.classList.remove('printing-course-certificate');
  }, [isOpen]);

  if (!isOpen) return null;

  const issuedDate = new Date(certificate.issuedAt);
  const completionDate = Number.isNaN(issuedDate.getTime())
    ? 'Date unavailable'
    : issuedDate.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  const copyVerificationLink = async () => {
    try {
      await navigator.clipboard.writeText(certificate.verificationUrl);
      setCopyError(null);
    } catch (error) {
      console.error('Could not copy certificate verification link:', error);
      setCopyError('Copy failed. Select and copy the verification link below.');
    }
  };

  return (
    <div id="course-completion-certificate" className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/90 p-4 backdrop-blur-md print:fixed print:inset-0 print:z-[100] print:overflow-visible print:bg-white print:p-0 print:backdrop-blur-none">
      <section
        aria-labelledby="certificate-modal-title"
        aria-modal="true"
        className="my-8 w-full max-w-4xl rounded-2xl border border-cyan-500/40 bg-slate-900 p-5 text-slate-100 shadow-2xl sm:p-8 print:my-0 print:max-w-none print:rounded-none print:border-none print:bg-white print:p-8 print:text-slate-900 print:shadow-none"
        role="dialog"
      >
        <header className="mb-6 flex items-center justify-between gap-4 border-b border-slate-800 pb-4 print:hidden">
          <div className="flex items-center gap-3">
            <span className="rounded-lg border border-cyan-500/20 bg-cyan-500/10 p-2 text-cyan-300">
              <Award className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-sm font-bold uppercase tracking-wider text-white" id="certificate-modal-title">
                Course completion certificate
              </h2>
              <p className="text-xs text-slate-400">Credential ID: {certificate.credentialId}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              className="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700"
              onClick={() => window.print()}
              type="button"
            >
              <Printer className="h-4 w-4" />
              <span>Print / Save PDF</span>
            </button>
            <button
              aria-label="Close certificate"
              className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
              onClick={onClose}
              type="button"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>

        <article className="relative overflow-hidden border-4 border-double border-cyan-500/50 bg-gradient-to-b from-slate-800 via-slate-900 to-slate-950 px-5 py-10 text-center shadow-inner sm:px-12 print:overflow-visible print:border-slate-700 print:bg-white print:shadow-none">
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.04]">
            <Award className="h-96 w-96 text-cyan-200 print:hidden" />
          </div>
          <div className="relative z-10">
            <KielTechLogo className="mx-auto mb-3 h-16 w-16 object-contain" />
            <p className="text-xs font-bold uppercase tracking-[0.3em] text-cyan-300 print:text-cyan-800">KielTech Academy</p>
            <h1 className="mt-5 font-serif text-3xl font-bold tracking-tight text-white sm:text-5xl print:text-slate-900">
              Certificate of Completion
            </h1>
            <p className="mt-3 text-sm text-slate-300 print:text-slate-700">This certificate is awarded to</p>
            <p className="mt-6 break-words font-serif text-3xl font-bold text-cyan-200 sm:text-4xl print:text-cyan-900">
              {certificate.studentName}
            </p>
            <p className="mx-auto mt-6 max-w-2xl text-sm leading-7 text-slate-300 sm:text-base print:text-slate-700">
              for successfully completing the KielTech Academy online course
            </p>
            <p className="mt-3 text-xl font-bold text-white sm:text-2xl print:text-slate-900">
              {certificate.courseName}
              <span               className="mt-1 block font-mono text-sm font-semibold text-cyan-300 print:text-cyan-800">
                {certificate.courseCode}
              </span>
            </p>
            <div className="mx-auto mt-9 flex max-w-xl flex-col items-center justify-between gap-5 border-t border-cyan-500/30 pt-6 sm:flex-row">
              <div className="text-center sm:text-left">
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 print:text-slate-600">Completion date</p>
                <p className="mt-1 text-sm font-semibold text-slate-200 print:text-slate-900">{completionDate}</p>
              </div>
              <div className="flex items-center gap-2 text-left">
                <ShieldCheck className="h-7 w-7 shrink-0 text-emerald-400" />
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 print:text-slate-600">Credential status</p>
                  <p className="mt-1 flex items-center gap-1 text-sm font-semibold text-emerald-300 print:text-emerald-800">
                    <CheckCircle className="h-3.5 w-3.5" /> Verifiable
                  </p>
                </div>
              </div>
            </div>
            <p className="mt-8 break-all font-mono text-[11px] text-slate-400 print:text-slate-700">
              {certificate.credentialId}
            </p>
          </div>
        </article>

        <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950/60 p-4 print:border-slate-300 print:bg-white">
          <p className="text-xs leading-5 text-slate-400 print:text-slate-700">
            This credential verifies completion of a KielTech Academy online course and its assessments. It is not
            an accredited university degree, professional license, or guarantee of employment.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <a
              className="min-w-0 flex-1 break-all rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-cyan-300 underline underline-offset-2 print:border-slate-300 print:bg-white print:text-cyan-800"
              href={certificate.verificationUrl}
              rel="noreferrer"
              target="_blank"
            >
              {certificate.verificationUrl}
            </a>
            <button
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-cyan-500/30 px-3 py-2 text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/10 print:hidden"
              onClick={() => void copyVerificationLink()}
              type="button"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy verification link
            </button>
          </div>
          {copyError && <p className="mt-2 text-xs text-rose-300" role="alert">{copyError}</p>}
        </div>
      </section>
    </div>
  );
};
