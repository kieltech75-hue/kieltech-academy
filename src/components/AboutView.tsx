import React from 'react';
import {
  BookOpen,
  CheckCircle2,
  CircleHelp,
  Code2,
  GraduationCap,
  LockKeyhole,
  Mail,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { COURSES, getStagesForCourse } from '../data/coursesCurriculum';
import { COURSE_PROJECT_RUBRIC, getCourseProject } from '../data/courseProjects';

const sectionClass = 'rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:p-6';
const headingClass = 'text-lg font-bold text-white';
const bodyClass = 'mt-2 text-sm leading-6 text-slate-300';

function getSelfPacedEstimate(courseId: string): string {
  const stages = getStagesForCourse(courseId);
  const ranges = stages.map((stage) => {
    const match = stage.durationHours.match(/(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?/);
    if (!match) return null;
    return { min: Number(match[1]), max: Number(match[2] ?? match[1]) };
  });

  if (ranges.length === 0 || ranges.some((range) => range === null)) {
    return 'Estimate not available';
  }

  const validRanges = ranges.filter((range): range is { min: number; max: number } => range !== null);
  const totalMin = validRanges.reduce((total, range) => total + range.min, 0);
  const totalMax = validRanges.reduce((total, range) => total + range.max, 0);
  return `${totalMin}-${totalMax} estimated hours across ${stages.length} stages`;
}

export const AboutView: React.FC = () => (
  <article className="mx-auto w-full max-w-5xl space-y-6">
    <header className="rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-500/10 via-slate-900 to-slate-900 p-6 sm:p-8">
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300">About the learning platform</p>
      <h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">KielTech Academy</h1>
      <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-300 sm:text-base">
        A self-paced software engineering learning portal with structured course stages, examples,
        practice assessments, saved lessons, and progress tracking. Use this page to understand how
        the learning workspace works and what its records and credentials mean.
      </p>
    </header>

    <section className={sectionClass}>
      <div className="flex items-center gap-2">
        <BookOpen className="h-5 w-5 text-amber-400" />
        <h2 className={headingClass}>What you can learn</h2>
      </div>
      <p className={bodyClass}>
        Courses are organized into backend and frontend engineering tracks. Each course contains
        progressive stages with explanations, examples, and related practice. The course catalogue
        currently includes:
      </p>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {COURSES.map((course) => (
          <li key={course.id} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Code2 className="h-4 w-4 shrink-0 text-cyan-400" />
              <span>{course.name}</span>
            </div>
            <p className="mt-1 text-xs leading-5 text-slate-400">{course.description}</p>
            <p className="mt-2 text-xs font-medium text-amber-300">{getSelfPacedEstimate(course.id)}</p>
            <p className="mt-1 text-xs text-slate-400">
              Practical project: {getCourseProject(course.id)?.title ?? 'Not listed'}
            </p>
            <details className="mt-3 border-t border-slate-800 pt-3">
              <summary className="cursor-pointer text-xs font-semibold text-cyan-300">
                View stage-by-stage breakdown
              </summary>
              <ol className="mt-3 space-y-3">
                {getStagesForCourse(course.id).map((stage) => (
                  <li key={stage.id} className="border-l border-slate-700 pl-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                      <h3 className="text-xs font-semibold text-slate-200">{stage.title}</h3>
                      <span className="text-[11px] text-amber-300">{stage.durationHours}</span>
                    </div>
                    <p className="mt-1 text-xs leading-5 text-slate-400">{stage.summary}</p>
                  </li>
                ))}
              </ol>
            </details>
          </li>
        ))}
      </ul>
      <p className={bodyClass}>
        Choose a track and course from the sidebar. Work through the available stages, revisit
        saved lessons, and use the course selector to move between topics.
      </p>
      <p className="mt-3 rounded-lg border border-slate-700 bg-slate-950/60 p-3 text-xs leading-5 text-slate-400">
        Time figures are estimates summed from the stage descriptions for self-paced study. They are
        not measured contact hours, credit hours, or independently audited workload. Course codes
        and any credit-like catalog values are internal labels, not academic credit awards.
      </p>
    </section>

    <section className={sectionClass}>
      <div className="flex items-center gap-2">
        <CheckCircle2 className="h-5 w-5 text-cyan-400" />
        <h2 className={headingClass}>Practical projects and self-review rubric</h2>
      </div>
      <p className={bodyClass}>
        Each course includes a suggested independent project with deliverables in its teaching
        pages. Use this shared rubric to review your own work; projects are not currently submitted
        to or graded by the academy and do not affect assessment results or certificates.
      </p>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {COURSE_PROJECT_RUBRIC.map((criterion) => (
          <li key={criterion.criterion} className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-white">{criterion.criterion}</h3>
              <span className="text-sm font-bold text-cyan-300">{criterion.weight}%</span>
            </div>
            <p className="mt-2 text-xs leading-5 text-slate-400">{criterion.description}</p>
          </li>
        ))}
      </ul>
    </section>

    <section className={sectionClass}>
      <div className="flex items-center gap-2">
        <CheckCircle2 className="h-5 w-5 text-emerald-400" />
        <h2 className={headingClass}>Learning, assessments, and progress</h2>
      </div>
      <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-300">
        <li>Study a stage’s lessons and examples before attempting its knowledge checks.</li>
        <li>Each stage has a server-scored, timed 30-question assessment; the course final is a timed 60-question assessment. A score of at least 70% is required for each pass.</li>
        <li>Assessment results are shown in your learning record; unanswered items count as incorrect.</li>
        <li>Some later course content is locked until its prerequisites are completed.</li>
        <li>Use the bookmark control on a lesson to save it in the sidebar for later review.</li>
        <li>After passing every stage assessment and the final exam, you can request a server-issued, publicly verifiable course-completion certificate.</li>
      </ul>
    </section>

    <section className={sectionClass}>
      <div className="flex items-center gap-2">
        <UserRound className="h-5 w-5 text-cyan-400" />
        <h2 className={headingClass}>Accounts and saved work</h2>
      </div>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold text-white">Using an account</h3>
          <p className={bodyClass}>
            Sign in with Google through Firebase, or register with email and password. Email/password
            accounts must verify their email before sign-in. Password resets and verification links
            are delivered by the configured email service when it is available.
          </p>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-white">Guest and signed-in data</h3>
          <p className={bodyClass}>
            Some learning state is stored in this browser. When signed in, supported profile,
            progress, and assessment records can also sync to the academy’s Firestore database.
            Browser-only data may not follow you to another device, and clearing browser storage can
            remove local-only records.
          </p>
        </div>
      </div>
    </section>

    <section className={sectionClass}>
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-5 w-5 text-amber-400" />
        <h2 className={headingClass}>Privacy and security</h2>
      </div>
      <ul className="mt-3 space-y-2 text-sm leading-6 text-slate-300">
        <li>Authentication is handled by Firebase; the app does not need your Google password.</li>
        <li>Account-based features store the profile details and learning records needed to provide sign-in, saved progress, results, and administration.</li>
        <li>Cookie or browser storage consent controls are available when shown; essential browser storage supports app settings and learning state.</li>
        <li>Never share your password, email app password, or other private credentials. Official admin tools are for authorized administrators only.</li>
      </ul>
    </section>

    <section className={sectionClass}>
      <div className="flex items-center gap-2">
        <GraduationCap className="h-5 w-5 text-purple-400" />
        <h2 className={headingClass}>Academic scope</h2>
      </div>
      <p className={bodyClass}>
        The course material is educational and intended for independent study. References to
        academic standards describe curriculum design goals; KielTech Academy is not accredited by
        ABET, ACM, or a university. Course certificates verify completion of online assessments, are
        not proctored qualifications or professional licenses, and do not replace formal credentials.
      </p>
    </section>

    <section className={sectionClass}>
      <div className="flex items-center gap-2">
        <CircleHelp className="h-5 w-5 text-cyan-400" />
        <h2 className={headingClass}>Need help?</h2>
      </div>
      <p className={bodyClass}>
        For account access, first check your email’s spam folder for verification or reset messages.
        If email delivery or cloud syncing is unavailable, those features depend on the academy’s
        server and Firebase configuration and may need administrator attention.
      </p>
      <p className="mt-3 flex items-start gap-2 text-xs leading-5 text-slate-400">
        <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
        <span>No public support address or help desk is configured in the app at this time.</span>
      </p>
      <p className="mt-3 flex items-center gap-2 text-xs text-slate-400">
        <Mail className="h-4 w-4 text-slate-500" />
        <span>Account emails are private and sent to the address associated with the account.</span>
      </p>
    </section>
  </article>
);
