import React, { useState } from 'react';
import { TestResultRecord } from '../types/curriculum';
import { 
  BarChart3, 
  CheckCircle2, 
  XCircle, 
  Award, 
  Calendar, 
  GraduationCap, 
  ArrowRight,
  AlertTriangle,
  Building2,
  CheckCircle,
  Download,
} from 'lucide-react';
import { AssessmentRecordModal } from './AssessmentRecordModal';
import { useAuth } from '../context/AuthContext';

interface ResultPortalProps {
  courseName: string;
  courseCode?: string;
  department?: string;
  results: TestResultRecord[];
  isCourseCompleted: boolean;
  isIssuingCertificate: boolean;
  onIssueCertificate: () => void;
  onBackToCourse: () => void;
  onClearHistory: () => void;
}

export const ResultPortal: React.FC<ResultPortalProps> = ({
  courseName,
  courseCode = 'CS-301',
  department = 'Department of Computer Science',
  results,
  isCourseCompleted,
  isIssuingCertificate,
  onIssueCertificate,
  onBackToCourse,
  onClearHistory,
}) => {
  const [isTranscriptModalOpen, setIsTranscriptModalOpen] = useState(false);
  const { profile } = useAuth();

  const verifiedResults = results.filter((result) => result.verificationVersion === 1);
  const legacyResultCount = results.length - verifiedResults.length;
  const totalTests = verifiedResults.length;
  const passedTests = verifiedResults.filter((result) => result.passed).length;
  const averageScore = totalTests > 0
    ? Math.round(verifiedResults.reduce((acc, result) => acc + result.percentage, 0) / totalTests)
    : 0;

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-16">
      {/* Printable assessment record */}
      <AssessmentRecordModal
        isOpen={isTranscriptModalOpen}
        onClose={() => setIsTranscriptModalOpen(false)}
        courseName={courseName}
        courseCode={courseCode}
        department={department}
        results={results}
        studentName={profile?.displayName}
        studentId={profile?.studentId}
      />

      {/* Assessment record header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-800 pb-6">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-400 font-mono">
            <Building2 className="h-3.5 w-3.5" />
            <span>KielTech Academy Assessment Record</span>
          </div>
          <h1 className="text-3xl font-extrabold text-white mt-2 tracking-tight">Course Assessment Record</h1>
          <p className="text-sm text-slate-400 mt-1 font-mono">
            Course ID: <strong className="text-white">{courseCode}</strong> · {department}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            Learner: <span className="text-slate-300 font-medium">{profile?.displayName || 'Learner'}{profile?.studentId ? ` (ID: ${profile.studentId})` : ''}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setIsTranscriptModalOpen(true)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 font-extrabold text-xs transition-all shadow-md shadow-emerald-500/20 cursor-pointer hover:scale-105"
            title="Print or save the assessment record as PDF"
          >
            <Download className="h-4 w-4" />
            <span>Print Assessment Record</span>
          </button>

          {isCourseCompleted && (
            <button
              disabled={isIssuingCertificate}
              onClick={onIssueCertificate}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs transition-all shadow-md cursor-pointer"
            >
              <Award className="h-4 w-4" />
              <span>{isIssuingCertificate ? 'Verifying…' : 'Get course certificate'}</span>
            </button>
          )}

          {totalTests > 0 && (
            <button
              onClick={onClearHistory}
              className="text-xs text-slate-400 hover:text-rose-400 bg-slate-900 border border-slate-800 px-3 py-2.5 rounded-xl transition-colors cursor-pointer"
            >
              Reset Record Log
            </button>
          )}

          <button
            onClick={onBackToCourse}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs transition-colors cursor-pointer"
          >
            <span>Back to Syllabus</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Assessment summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-1 shadow-md">
          <span className="text-[11px] font-mono text-amber-400 uppercase tracking-wider block">Average assessment score</span>
          <div className="text-3xl font-extrabold text-white font-mono">
            {averageScore}%
          </div>
          <p className="text-[11px] text-slate-500">Across {totalTests} server-verified assessment{totalTests === 1 ? '' : 's'}</p>
        </div>

        {/* Milestones Passed */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-1 shadow-md">
          <span className="text-[11px] font-mono text-emerald-400 uppercase tracking-wider block">
            Assessments passed
          </span>
          <div className="text-3xl font-extrabold text-emerald-400 font-mono">
            {passedTests} <span className="text-base text-slate-400 font-normal">/ {totalTests}</span>
          </div>
          <p className="text-[11px] text-slate-500">Verified results at 70%+</p>
        </div>

        {/* Course completion status */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-1 shadow-md">
          <span className="text-[11px] font-mono text-purple-400 uppercase tracking-wider block">
            Course completion
          </span>
          <div className="text-base font-bold text-white mt-1 flex items-center gap-1.5">
            {isCourseCompleted ? (
              <span className="text-emerald-400 flex items-center gap-1">
                <CheckCircle className="h-4 w-4" /> Completed
              </span>
            ) : (
              <span className="text-amber-400 flex items-center gap-1">
                <Building2 className="h-4 w-4" /> In progress
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500">{courseName}</p>
        </div>
      </div>
      {legacyResultCount > 0 && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-3 text-xs leading-5 text-amber-200">
          {legacyResultCount} historical result{legacyResultCount === 1 ? '' : 's'} {legacyResultCount === 1 ? 'is' : 'are'} shown below for reference only. These records were not server-verified and do not count toward assessment passes or certificate eligibility.
        </p>
      )}

      {/* Assessment record ledger */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/90 overflow-hidden shadow-xl">
        <div className="p-4 bg-slate-950/80 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Award className="h-4 w-4 text-amber-400" />
            <span>Assessment history</span>
          </h3>
          <div className="flex items-center gap-3 text-xs font-mono text-slate-400">
            <span>Recorded sessions: {results.length}</span>
          </div>
        </div>

        {results.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <BarChart3 className="h-12 w-12 text-slate-600 mx-auto" />
            <div className="text-base font-bold text-white">No Examination Sessions Recorded</div>
            <p className="text-xs text-slate-400 max-w-sm mx-auto">
              Complete a course assessment to begin your learning record.
            </p>
            <button
              onClick={onBackToCourse}
              className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
            >
              <span>Begin Module 01 Assessment</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {results.map((item) => {
              const isVerified = item.verificationVersion === 1;
              return (
                <div
                  key={item.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-start gap-3.5">
                    <div
                      className={`p-2.5 rounded-xl shrink-0 mt-0.5 ${
                        isVerified && item.passed ? 'bg-emerald-500/10 text-emerald-400' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {item.type === 'graduation_exam' ? (
                        <GraduationCap className="h-5 w-5" />
                      ) : item.passed ? (
                        <CheckCircle2 className="h-5 w-5" />
                      ) : (
                        <XCircle className="h-5 w-5" />
                      )}
                    </div>

                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-bold uppercase tracking-wider text-amber-400">
                          {item.type === 'graduation_exam'
                            ? `${courseCode} Course Final Exam`
                            : `${courseCode}.${item.stageId} Stage Assessment`}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full font-mono ${
                            !isVerified
                              ? 'bg-slate-800 text-slate-300 border border-slate-600'
                              : item.passed
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                          }`}
                        >
                          {!isVerified ? 'LEGACY · UNVERIFIED' : item.passed ? 'PASSED · SERVER VERIFIED' : 'NOT PASSED · SERVER VERIFIED'}
                        </span>
                      </div>

                      <h4 className="text-sm font-bold text-white mt-1">
                        {item.stageTitle || (item.type === 'graduation_exam' ? 'Course Final Exam' : 'Stage Assessment')}
                      </h4>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 mt-1 font-mono">
                        <span>Course: {item.courseName}</span>
                        <span>·</span>
                        <span className="flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          {new Date(item.timestamp).toLocaleDateString()} {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <span>·</span>
                      </div>

                      {/* Missed topics summary if recorded */}
                      {item.missedTopics && item.missedTopics.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                          <span className="text-rose-400 font-semibold flex items-center gap-1 font-mono">
                            <AlertTriangle className="h-3 w-3" /> Syllabus Deficiencies:
                          </span>
                          {item.missedTopics.slice(0, 3).map((topic, i) => (
                            <span key={i} className="bg-slate-900 border border-rose-500/20 px-2 py-0.5 rounded text-rose-200 font-mono text-[10px]">
                              {topic}
                            </span>
                          ))}
                          {item.missedTopics.length > 3 && (
                            <span className="text-slate-500 font-mono text-[10px]">
                              +{item.missedTopics.length - 3} more topics
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center border-t sm:border-t-0 sm:border-l border-slate-800 pt-3 sm:pt-0 sm:pl-6 shrink-0 gap-2">
                    <div className="text-right">
                      <div className="text-2xl font-extrabold text-white font-mono tabular-nums">
                        {item.percentage}%
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {item.score} / {item.totalQuestions} Assertions Correct
                      </div>
                    </div>

                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
