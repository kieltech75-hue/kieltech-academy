import React, { useEffect, useRef } from 'react';
import {
  BriefcaseBusiness,
  GraduationCap,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import type { StudentProfile } from '../context/AuthContext';

type RoleView = 'admin' | 'curriculum-review' | 'owner-management' | 'worker-dashboard' | 'proctor-dashboard';

interface RoleAccessSidebarProps {
  role: StudentProfile['role'] | undefined;
  hasAssignedVacancy: boolean;
  activeView: string;
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (view: RoleView) => void;
}

export const RoleAccessSidebar: React.FC<RoleAccessSidebarProps> = ({
  role,
  hasAssignedVacancy,
  activeView,
  isOpen,
  onClose,
  onNavigate,
}) => {
  const isAdminOrOwner = role === 'admin' || role === 'owner';
  const isOwner = role === 'owner';
  const isProctor = role === 'proctor';
  const canManageLiveProctoring = isProctor || isOwner;
  const hasRoleAccess = isAdminOrOwner || isProctor || hasAssignedVacancy;
  const roleLabel = isOwner ? 'CEO & Founder' : role === 'admin' ? 'Administrator' : isProctor ? 'Assessment proctor' : 'Worker access';
  const menuRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!isOpen) return undefined;

    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target;
      const isMenuTrigger = target instanceof Element
        && target.closest('[aria-controls="role-access-sidebar"]');
      if (target instanceof Node && !menuRef.current?.contains(target) && !isMenuTrigger) {
        onClose();
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isOpen, onClose]);

  if (!isOpen || !hasRoleAccess) return null;

  const linkClass = (view: RoleView, color: 'cyan' | 'amber' | 'emerald') => {
    const active = activeView === view;
    const colorClasses = {
      cyan: active
        ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200'
        : 'border-transparent text-slate-300 hover:border-slate-700 hover:bg-slate-800 hover:text-white',
      amber: active
        ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
        : 'border-transparent text-slate-300 hover:border-slate-700 hover:bg-slate-800 hover:text-white',
      emerald: active
        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
        : 'border-transparent text-slate-300 hover:border-slate-700 hover:bg-slate-800 hover:text-white',
    };
    return `flex w-full items-center gap-3 rounded-xl border p-3 text-left text-sm font-semibold transition-colors ${colorClasses[color]}`;
  };

  const navigate = (view: RoleView) => {
    onNavigate(view);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50" role="presentation">
      <button
        aria-label="Close role navigation"
        className="absolute inset-0 h-full w-full cursor-default bg-slate-950/50 backdrop-blur-[1px]"
        onClick={onClose}
        type="button"
      />
      <aside
        ref={menuRef}
        id="role-access-sidebar"
        aria-label={`${roleLabel} role access`}
        className="absolute bottom-0 right-0 top-0 flex h-full w-80 max-w-[calc(100vw-2rem)] flex-col overflow-hidden border-l border-slate-700 bg-slate-950 shadow-2xl"
      >
        <header className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-300">Role access</p>
            <h2 className="mt-1 text-lg font-bold text-white">{roleLabel}</h2>
          </div>
          <button
            aria-label="Close role access sidebar"
            className="rounded-lg border border-slate-700 p-2 text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
            onClick={onClose}
            type="button"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <nav aria-label="Role-specific pages" className="flex-1 space-y-2 overflow-y-auto p-4">
          {canManageLiveProctoring && (
            <button
              aria-current={activeView === 'proctor-dashboard' ? 'page' : undefined}
              className={linkClass('proctor-dashboard', 'cyan')}
              onClick={() => navigate('proctor-dashboard')}
              type="button"
            >
              <ShieldCheck className="h-4 w-4 text-cyan-300" />
              <span>Live proctoring</span>
            </button>
          )}
          {hasAssignedVacancy && (
            <button
              aria-current={activeView === 'worker-dashboard' ? 'page' : undefined}
              className={linkClass('worker-dashboard', 'cyan')}
              onClick={() => navigate('worker-dashboard')}
              type="button"
            >
              <BriefcaseBusiness className="h-4 w-4 text-cyan-300" />
              <span>{isOwner ? 'All worker vacancies' : 'My work dashboard'}</span>
            </button>
          )}
          {isAdminOrOwner && (
            <>
              <button
                aria-current={activeView === 'admin' ? 'page' : undefined}
                className={linkClass('admin', 'amber')}
                onClick={() => navigate('admin')}
                type="button"
              >
                <ShieldCheck className="h-4 w-4 text-amber-300" />
                <span>{isOwner ? 'CEO & Founder dashboard' : 'Admin dashboard'}</span>
              </button>
              <button
                aria-current={activeView === 'curriculum-review' ? 'page' : undefined}
                className={linkClass('curriculum-review', 'amber')}
                onClick={() => navigate('curriculum-review')}
                type="button"
              >
                <GraduationCap className="h-4 w-4 text-amber-300" />
                <span>Curriculum review</span>
              </button>
            </>
          )}
          {isOwner && (
            <button
              aria-current={activeView === 'owner-management' ? 'page' : undefined}
              className={linkClass('owner-management', 'emerald')}
              onClick={() => navigate('owner-management')}
              type="button"
            >
              <Users className="h-4 w-4 text-emerald-300" />
              <span>Manage workers</span>
            </button>
          )}
        </nav>
        <p className="border-t border-slate-800 px-5 py-4 text-xs leading-5 text-slate-500">
          These pages are shown according to your account role and active work assignment.
        </p>
      </aside>
    </div>
  );
};
