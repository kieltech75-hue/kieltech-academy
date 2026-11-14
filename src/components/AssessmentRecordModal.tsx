import React from 'react';
import { Download, FileText, Printer, X } from 'lucide-react';
import type { TestResultRecord } from '../types/curriculum';
import { KielTechLogo } from './KielTechLogo';

interface AssessmentRecordModalProps {
  isOpen: boolean;
  onClose: () => void;
  courseName: string;
  courseCode: string;
  department: string;
  results: TestResultRecord[];
  studentName?: string;
  studentId?: string;
}

export const AssessmentRecordModal: React.FC<AssessmentRecordModalProps> = ({
  isOpen,
  onClose,
  courseName,
  courseCode,
  department,
  results,
  studentName,
  studentId,
}) => {
  if (!isOpen) return null;

  const verifiedResults = results.filter((result) => result.verificationVersion === 1);
  const averageScore = verifiedResults.length > 0
    ? Math.round(verifiedResults.reduce((total, result) => total + result.percentage, 0) / verifiedResults.length)
    : 0;
  const passedCount = verifiedResults.filter((result) => result.passed).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/85 p-3 backdrop-blur-md sm:p-6 print:static print:bg-white print:p-0">
      <section
        aria-labelledby="assessment-record-title"
        aria-modal="true"
        className="my-auto w-full max-w-4xl overflow-hidden rounded-3xl border border-slate-700 bg-slate-900 shadow-2xl print:w-full print:max-w-none print:rounded-none print:border-none print:bg-white print:shadow-none"
        role="dialog"
      >
        <header className="flex items-center justify-between gap-3 border-b border-slate-800 bg-slate-950 px-5 py-4 print:hidden sm:px-6">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
            <FileText aria-hidden="true" className="h-4 w-4 text-cyan-300" />
            Assessment record preview
          </div>
          <div className="flex items-center gap-2">
            <button
              className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-3 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-cyan-400"
              onClick={() => window.print()}
              type="button"
            >
              <Printer aria-hidden="true" className="h-4 w-4" />
              <span>Print / Save PDF</span>
            </button>
            <button
              aria-label="Close assessment record"
              className="rounded-xl p-2 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
              onClick={onClose}
              type="button"
            >
              <X aria-hidden="true" className="h-5 w-5" />
            </button>
          </div>
        </header>

        <div className="bg-white p-5 text-slate-900 sm:p-10 print:p-8">
          <div className="flex flex-col items-center justify-between gap-5 border-b-2 border-slate-900 pb-6 sm:flex-row">
            <div className="flex items-center gap-4 text-center sm:text-left">
              <KielTechLogo className="h-16 w-16 shrink-0 object-contain" />
              <div>
                <h1 className="text-xl font-black uppercase tracking-tight sm:text-2xl">KielTech Academy</h1>
                <p className="mt-1 text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Course assessment record
                </p>
              </div>
            </div>
            <div className="text-center text-xs text-slate-600 sm:text-right">
              <p id="assessment-record-title" className="font-bold text-slate-900">LEARNER COPY</p>
              <p>Generated {new Date().toLocaleDateString()}</p>
            </div>
          </div>

          <div className="my-6 grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-2">
            <div>
              <span className="block text-[10px] font-bold uppercase text-slate-500">Learner</span>
              <span className="font-semibold">{studentName || 'Learner'}</span>
              {studentId && <span className="ml-2 text-xs text-slate-600">ID: {studentId}</span>}
            </div>
            <div>
              <span className="block text-[10px] font-bold uppercase text-slate-500">Course</span>
              <span className="font-semibold">{courseCode}: {courseName}</span>
            </div>
            <div>
              <span className="block text-[10px] font-bold uppercase text-slate-500">Learning area</span>
              <span>{department}</span>
            </div>
            <div>
              <span className="block text-[10px] font-bold uppercase text-slate-500">Assessments passed</span>
              <span>{passedCount} of {verifiedResults.length} server-verified assessments</span>
            </div>
          </div>

          <div className="mb-6 overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[580px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100 text-[10px] uppercase tracking-wider text-slate-600">
                  <th className="px-3 py-3">Assessment</th>
                  <th className="px-3 py-3">Type</th>
                  <th className="px-3 py-3 text-center">Score</th>
                  <th className="px-3 py-3 text-center">Result</th>
                  <th className="px-3 py-3 text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {results.map((record) => {
                  const isVerified = record.verificationVersion === 1;
                  return (
                  <tr key={record.id}>
                    <td className="px-3 py-3 font-semibold">{record.stageTitle || 'Course assessment'}</td>
                    <td className="px-3 py-3 text-slate-600">
                      {record.type === 'graduation_exam' ? 'Final exam' : 'Stage assessment'}
                    </td>
                    <td className="px-3 py-3 text-center font-semibold">
                      {record.score}/{record.totalQuestions} ({record.percentage}%)
                    </td>
                    <td className={`px-3 py-3 text-center font-bold ${isVerified ? (record.passed ? 'text-emerald-700' : 'text-rose-700') : 'text-slate-500'}`}>
                      {isVerified ? (record.passed ? 'Passed · verified' : 'Not passed · verified') : 'Legacy · unverified'}
                    </td>
                    <td className="px-3 py-3 text-right text-slate-600">
                      {new Date(record.timestamp).toLocaleDateString()}
                    </td>
                  </tr>
                  );
                })}
                {results.length === 0 && (
                  <tr>
                    <td className="px-3 py-6 text-center text-slate-500" colSpan={5}>No assessments recorded.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col justify-between gap-2 border-t border-slate-200 pt-4 text-sm sm:flex-row">
            <span>Average verified assessment score: <strong>{averageScore}%</strong></span>
            <span>Verified results recorded: <strong>{verifiedResults.length}</strong></span>
          </div>
          <p className="mt-6 border-t border-slate-200 pt-4 text-xs leading-5 text-slate-600">
            This is a learner-generated summary of assessment records in KielTech Academy, not an official academic
            transcript, accredited qualification, or proctored examination record. Legacy records marked unverified
            are shown for reference only and are excluded from verified totals. Course certificates are issued separately
            after server-side assessment checks.
          </p>
        </div>
      </section>
    </div>
  );
};
