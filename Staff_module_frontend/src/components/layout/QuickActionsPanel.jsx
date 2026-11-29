import React from 'react';
import { Link } from 'react-router-dom';
import { useInstitution } from '../../context/InstitutionContext';
import { CheckSquare, PlusCircle, BookOpen, Clock, FilePlus, Send } from 'lucide-react';

export const QuickActionsPanel = ({ onOpenCompose }) => {
  // shortcuts to a module / sub-module Super Admin switched off are left out
  const { isPathAllowed } = useInstitution();
  const actions = [
    { label: 'Take Attendance', icon: CheckSquare, path: '/staff/attendance/take', color: 'bg-success-50 text-success-600 border-success-200 dark:bg-success-950/60 dark:text-success-400 dark:border-success-800' },
    { label: 'Create Assignment', icon: PlusCircle, path: '/staff/assignments/create', color: 'bg-brand-50 text-brand-600 border-brand-200 dark:bg-brand-950/60 dark:text-brand-400 dark:border-brand-800' },
    { label: 'Add Question', icon: FilePlus, path: '/staff/exams/create-q', color: 'bg-brand-50 text-brand-600 border-brand-200 dark:bg-brand-950/60 dark:text-brand-400 dark:border-brand-800' },
    { label: 'Apply Leave', icon: Clock, path: '/staff/leave/apply', color: 'bg-warning-50 text-warning-600 border-warning-200 dark:bg-warning-950/60 dark:text-warning-400 dark:border-warning-800' },
    { label: 'Upload Material', icon: BookOpen, path: '/staff/materials/upload', color: 'bg-brand-50 text-brand-600 border-brand-200 dark:bg-brand-950/60 dark:text-brand-400 dark:border-brand-800' }
  ];

  return (
    <div className="glass-card p-4 rounded-2xl border border-slate-200 dark:border-slate-800 mb-6">
      <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-3">
        Quick Staff Operations
      </h4>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {actions.filter((act) => isPathAllowed(act.path)).map((act, idx) => {
          const Icon = act.icon;
          return (
            <Link
              key={idx}
              to={act.path}
              className={`p-3 rounded-xl border font-semibold text-xs flex flex-col items-center justify-center gap-2 text-center transition-all hover:scale-105 ${act.color}`}
            >
              <Icon className="w-5 h-5" />
              <span>{act.label}</span>
            </Link>
          );
        })}
        <button
          onClick={onOpenCompose}
          className="p-3 rounded-xl border font-semibold text-xs flex flex-col items-center justify-center gap-2 text-center transition-all hover:scale-105 bg-danger-50 text-danger-600 border-danger-200 dark:bg-danger-950/60 dark:text-danger-400 dark:border-danger-800"
        >
          <Send className="w-5 h-5" />
          <span>Send Notice</span>
        </button>
      </div>
    </div>
  );
};

export default QuickActionsPanel;
