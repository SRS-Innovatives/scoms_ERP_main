import React, { useEffect, useState, useCallback } from 'react';
import { Users, BookOpen, ChevronRight, Loader2, LayoutGrid } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useNotification } from '../../context/NotificationContext';
import { useAcademic } from '../../context/InstitutionContext';
import attendanceService from '../../services/attendanceService';
import ErrorState from '../../components/common/ErrorState';

export const AssignedClassesPage = () => {
  const navigate = useNavigate();
  const { error: showError } = useNotification();
  const academic = useAcademic();
  const courseUnit = academic.label('course');
  const sectionUnit = academic.label('section');
  const [mappings, setMappings] = useState([]);
  const [classTeacherSections, setClassTeacherSections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(false);
    Promise.all([attendanceService.getMyClasses(), attendanceService.getClassTeacherSections().catch(() => ({ data: [] }))])
      .then(([res, ctRes]) => { setMappings(res.data || []); setClassTeacherSections(ctRes.data || []); })
      .catch((err) => { showError(err.message || 'Failed to load assigned classes', 'Load Failed'); setError(true); })
      .finally(() => setLoading(false));
  }, [showError]);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-600" /></div>;
  }

  if (error) {
    return <ErrorState onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">Assigned {courseUnit}s & Subjects</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">{sectionUnit}s and subjects your Institute Admin has assigned you to teach.</p>
        </div>
      </div>

      {classTeacherSections.length > 0 && (
        <div className="glass-card p-5 rounded-2xl border border-success-200 dark:border-success-900 bg-success-50/40 dark:bg-success-950/20">
          <p className="text-xs font-bold text-success-800 dark:text-success-300 mb-3">{academic.label('classTeacher')} of</p>
          <div className="flex flex-wrap gap-3">
            {classTeacherSections.map((s) => (
              <div key={s.id} className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-success-200 dark:border-success-900 text-xs">
                <p className="font-bold text-slate-900 dark:text-slate-100">{[s.semester?.course?.name, s.name].filter(Boolean).join(' - ')}</p>
                <p className="text-[11px] text-slate-500">{s._count?.students ?? 0} students · daily attendance &amp; leave approval</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {mappings.length === 0 && classTeacherSections.length === 0 ? (
        <div className="glass-card p-10 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
          <LayoutGrid className="w-8 h-8 text-slate-300" /> Nothing assigned yet. Ask your Institute Admin to assign you a subject and {sectionUnit.toLowerCase()}.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {mappings.map((m) => {
            const semester = m.section?.semester;
            // Only the levels this institution actually uses (e.g. no program/batch for a school)
            const context = [
              academic.isLevelEnabled('department') && semester?.course?.department?.name,
              academic.isLevelEnabled('program') && semester?.course?.program?.name,
              academic.isLevelEnabled('batch') && semester?.batch?.name && `${academic.label('batch')} ${semester.batch.name}`,
            ].filter(Boolean);
            return (
              <div key={m.id} className="glass-card p-5 rounded-2xl border border-slate-200 dark:border-slate-800 hover:shadow-lg transition-all">
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded bg-brand-100 dark:bg-brand-950 text-brand-700 dark:text-brand-300">
                      {sectionUnit}: {m.section?.name}
                    </span>
                    <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-100 mt-1">{semester?.course?.name}</h3>
                    {context.length > 0 && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{context.join(' • ')}</p>
                    )}
                  </div>
                </div>

                <p className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-3 flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-brand-500" /> Subject: {m.subject?.name}
                </p>

                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <span className="flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-brand-500" /> {m.section?._count?.students ?? 0} Enrolled Students
                  </span>
                  <span>{academic.label('semester')}: {semester?.name}</span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => navigate('/staff/attendance/take')}
                    className="flex-1 py-2 text-xs font-semibold text-white bg-brand-600 hover:bg-brand-700 dark:bg-brand-500 rounded-xl transition-all flex items-center justify-center gap-1"
                  >
                    <span>Take Attendance</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => navigate('/staff/materials/upload')}
                    className="px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-all"
                  >
                    Share Material
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AssignedClassesPage;
