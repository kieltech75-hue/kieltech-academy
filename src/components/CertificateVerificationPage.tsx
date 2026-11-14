import React, { useEffect, useState } from 'react';
import { AlertCircle, Award, CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';
import { apiUrl } from '../lib/api';
import { KielTechLogo } from './KielTechLogo';

interface PublicCertificate {
  credentialId: string;
  studentName: string;
  courseName: string;
  courseCode: string;
  issuedAt: string;
}

interface VerificationResponse {
  valid?: boolean;
  certificate?: PublicCertificate;
  error?: string;
}

interface CertificateVerificationPageProps {
  credentialId: string;
}

export const CertificateVerificationPage: React.FC<CertificateVerificationPageProps> = ({ credentialId }) => {
  const [certificate, setCertificate] = useState<PublicCertificate | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isCurrent = true;
    const verifyCertificate = async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(apiUrl(`/api/certificates/${encodeURIComponent(credentialId)}`), {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        const result = response.headers.get('content-type')?.includes('application/json')
          ? await response.json() as VerificationResponse
          : null;
        if (!response.ok || !result?.valid || !result.certificate) {
          throw new Error(result?.error || 'This credential could not be verified.');
        }
        if (isCurrent) setCertificate(result.certificate);
      } catch (verificationError) {
        console.error('Could not verify completion certificate:', verificationError);
        if (isCurrent) {
          setError(verificationError instanceof Error
            ? verificationError.message
            : 'Certificate verification is temporarily unavailable.');
        }
      } finally {
        if (isCurrent) setLoading(false);
      }
    };

    void verifyCertificate();
    return () => {
      isCurrent = false;
    };
  }, [credentialId]);

  const issuedDate = certificate ? new Date(certificate.issuedAt) : null;

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <section className="w-full max-w-2xl rounded-3xl border border-slate-800 bg-slate-900/80 p-6 shadow-2xl sm:p-10">
        <div className="flex flex-col items-center text-center">
          <KielTechLogo className="h-14 w-14 object-contain" />
          <p className="mt-3 text-xs font-bold uppercase tracking-[0.25em] text-cyan-300">KielTech Academy</p>
          <h1 className="mt-2 text-2xl font-black text-white sm:text-3xl">Credential verification</h1>
          <p className="mt-2 max-w-lg text-sm leading-6 text-slate-400">
            Verify an Academy course-completion credential using its unique ID.
          </p>
        </div>

        {loading ? (
          <div className="mt-8 flex items-center justify-center gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-6 text-sm text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin" /> Checking the credential record…
          </div>
        ) : error ? (
          <div className="mt-8 flex items-start gap-3 rounded-xl border border-rose-500/30 bg-rose-950/30 p-5 text-sm text-rose-200" role="alert">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-bold">Credential not verified</p>
              <p className="mt-1">{error}</p>
              <p className="mt-3 break-all font-mono text-xs text-rose-300/80">{credentialId}</p>
            </div>
          </div>
        ) : certificate ? (
          <div className="mt-8 rounded-2xl border border-emerald-500/30 bg-emerald-950/20 p-5 sm:p-7">
            <div className="flex items-center gap-3">
              <span className="rounded-xl bg-emerald-500/10 p-3 text-emerald-300">
                <CheckCircle2 className="h-6 w-6" />
              </span>
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-emerald-300">Valid credential</p>
                <h2 className="mt-1 text-xl font-bold text-white">Course completion confirmed</h2>
              </div>
            </div>
            <dl className="mt-6 grid gap-4 border-t border-emerald-500/20 pt-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <dt className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Learner</dt>
                <dd className="mt-1 break-words text-lg font-semibold text-slate-100">{certificate.studentName}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Course</dt>
                <dd className="mt-1 text-sm font-semibold text-slate-100">{certificate.courseName}</dd>
                <dd className="mt-0.5 font-mono text-xs text-cyan-300">{certificate.courseCode}</dd>
              </div>
              <div>
                <dt className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Issued</dt>
                <dd className="mt-1 text-sm text-slate-200">
                  {issuedDate && Number.isFinite(issuedDate.getTime())
                    ? issuedDate.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
                    : 'Date unavailable'}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Credential ID</dt>
                <dd className="mt-1 break-all font-mono text-sm text-slate-300">{certificate.credentialId}</dd>
              </div>
            </dl>
            <p className="mt-6 flex items-start gap-2 border-t border-emerald-500/20 pt-4 text-xs leading-5 text-slate-400">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              This confirms completion of a KielTech Academy online course and its assessments. It is not an accredited
              university degree, professional license, or guarantee of employment.
            </p>
          </div>
        ) : (
          <div className="mt-8 flex items-center gap-3 rounded-xl border border-slate-800 p-5 text-sm text-slate-300">
            <Award className="h-5 w-5 text-cyan-300" />
            The verification service returned no credential details.
          </div>
        )}
      </section>
    </main>
  );
};
