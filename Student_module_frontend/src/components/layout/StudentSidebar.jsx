import React, { useState, useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { navigationConfig } from '../../routes/navigationConfig';
import { ChevronDown, ChevronRight, Search, Sparkles, X } from 'lucide-react';
import { useStudentAuth } from '../../context/StudentAuthContext';
import { useInstitution } from '../../context/InstitutionContext';
import { feeService } from '../../services/feeService';

// Sidebar live badges: every 15 minutes, plus right away when an action that changes them
// fires window 'scoms:refresh-badges' (see the services) — not on every page change.
const LIVE_BADGE_REFRESH_MS = 15 * 60 * 1000;
const FEE_BADGE = { OVERDUE: { text: 'Overdue', cls: 'bg-rose-500' }, DUE: { text: 'Due', cls: 'bg-amber-500' } };

export const StudentSidebar = ({ isOpen, setIsOpen }) => {
  const location = useLocation();
  const { student } = useStudentAuth();
  const { institution, isModuleEnabled, isPathAllowed, academic } = useInstitution();

  // Live badges (navigationConfig `liveBadge`) — real state for this student, refreshed every
  // 15 minutes and right after a payment (scoms:refresh-badges); hidden when nothing is due.
  const [feeBadge, setFeeBadge] = useState(null);
  const feesOn = isModuleEnabled('fee');
  useEffect(() => {
    if (!feesOn) return undefined;
    let cancelled = false;
    const load = () => feeService.getFeeBadge()
      .then((res) => { if (!cancelled) setFeeBadge(FEE_BADGE[res?.data?.state] ? { ...FEE_BADGE[res.data.state], title: `₹${Number(res.data.totalDue).toLocaleString('en-IN')} due` } : null); })
      .catch(() => {});
    load();
    const timer = setInterval(load, LIVE_BADGE_REFRESH_MS);
    window.addEventListener('scoms:refresh-badges', load);
    return () => { cancelled = true; clearInterval(timer); window.removeEventListener('scoms:refresh-badges', load); };
  }, [feesOn]);
  const liveBadgeOf = (item) => (item.liveBadge === 'fees' ? feeBadge : null);
  const groupBadgeOf = (item) => item.children?.map(liveBadgeOf).find(Boolean) || null;

  // Nav items (or their individual children) can carry a `module` tag matching the
  // Super Admin module catalog — items without one are always visible; a parent with
  // children is dropped once every child under it has been module-gated out.
  const moduleFilteredNav = navigationConfig
    .filter((item) => isModuleEnabled(item.module))
    .filter((item) => item.children || !item.path || isPathAllowed(item.path))
    // titleTemplate: items whose title uses the institution's own academic terms
    .map((item) => (item.children ? { ...item, children: item.children.filter((c) => isModuleEnabled(c.module) && isPathAllowed(c.path)).map((c) => (c.titleTemplate ? { ...c, title: c.titleTemplate(academic) } : c)) } : item))
    .filter((item) => !item.children || item.children.length > 0);

  const [openMenus, setOpenMenus] = useState(() => {
    const initial = {};
    navigationConfig.forEach(item => {
      if (item.children) {
        const isActive = item.children.some(child => location.pathname === child.path);
        if (isActive) initial[item.key] = true;
      }
    });
    return initial;
  });

  const [navSearch, setNavSearch] = useState('');

  const toggleMenu = (key) => {
    if (!isOpen) { setIsOpen(true); return; } // expand the rail first, then open the submenu
    setOpenMenus(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const filteredNav = moduleFilteredNav.filter(item => {
    if (!navSearch) return true;
    const titleMatch = item.title.toLowerCase().includes(navSearch.toLowerCase());
    const childMatch = item.children?.some(c => c.title.toLowerCase().includes(navSearch.toLowerCase()));
    return titleMatch || childMatch;
  });

  return (
    <>
      {/* Mobile Backdrop — only when the drawer is fully open on a small screen */}
      {isOpen && (
        <div
          onClick={() => setIsOpen(false)}
          className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-xs lg:hidden"
        ></div>
      )}

      <aside
        className={`fixed top-0 left-0 z-40 h-screen glass-card border-r border-slate-200 dark:border-slate-800 transition-all duration-300 flex flex-col bg-white/95 dark:bg-slate-900/95 ${
          isOpen ? 'w-72 translate-x-0' : 'w-20 -translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Header Branding — real institution logo/name, falls back to a code-initial mark */}
        <div className={`h-16 flex items-center border-b border-slate-200 dark:border-slate-800 shrink-0 ${isOpen ? 'justify-between px-5' : 'justify-center px-2'}`}>
          <div className={`flex items-center gap-3 min-w-0 ${isOpen ? '' : 'justify-center'}`}>
            {institution?.logo ? (
              <img src={institution.logo} alt={institution.name} className="w-9 h-9 rounded-xl object-cover shadow-md shrink-0" />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 via-purple-600 to-indigo-700 flex items-center justify-center text-white font-black text-lg shadow-md shrink-0">
                {institution?.code?.[0] || institution?.name?.[0] || 'S'}
              </div>
            )}
            {isOpen && (
              <div className="min-w-0">
                <h2 className="text-sm font-black text-slate-900 dark:text-slate-100 tracking-tight truncate">{institution?.name || 'Loading...'}</h2>
                <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-widest">Student Portal</span>
              </div>
            )}
          </div>
          {isOpen && (
            <button
              onClick={() => setIsOpen(false)}
              className="lg:hidden p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Student Mini Profile Summary */}
        {isOpen && (
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 shrink-0 bg-indigo-50/40 dark:bg-indigo-950/20">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold text-xs border border-indigo-400 shrink-0">
                {student?.name ? `${student.name[0]}${student.name.split(' ')[1]?.[0] || ''}` : '..'}
              </span>
              <div className="min-w-0">
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">{student?.name}</h4>
                <p className="text-[10px] text-slate-500 truncate">{student?.admissionNo} • {student?.semester}</p>
              </div>
            </div>
          </div>
        )}

        {/* Sidebar Nav Search */}
        {isOpen && (
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={navSearch}
                onChange={(e) => setNavSearch(e.target.value)}
                placeholder="Search student features..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-1 focus:ring-indigo-500 text-slate-800 dark:text-slate-200"
              />
            </div>
          </div>
        )}

        {/* Menu Items List */}
        <div className={`flex-1 overflow-y-auto py-3 space-y-1 ${isOpen ? 'px-3' : 'px-2'}`}>
          {filteredNav.map((item) => {
            const Icon = item.icon;
            const hasChildren = item.children && item.children.length > 0;
            const isMenuExpanded = isOpen && openMenus[item.key];
            const isParentActive = hasChildren && item.children.some(c => location.pathname === c.path);

            if (!hasChildren) {
              return (
                <NavLink
                  key={item.key}
                  to={item.path}
                  title={!isOpen ? item.title : undefined}
                  className={({ isActive }) =>
                    `flex items-center rounded-xl text-xs font-semibold transition-all ${isOpen ? 'justify-between px-3 py-2.5' : 'justify-center py-2.5'} ${
                      isActive
                        ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/30'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`
                  }
                >
                  <div className={`flex items-center ${isOpen ? 'gap-3' : ''}`}>
                    <Icon className="w-4 h-4 shrink-0" />
                    {isOpen && <span>{item.title}</span>}
                  </div>
                  {isOpen && item.badge && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500 text-white font-bold">
                      {item.badge}
                    </span>
                  )}
                </NavLink>
              );
            }

            return (
              <div key={item.key} className="space-y-1">
                <button
                  onClick={() => toggleMenu(item.key)}
                  title={!isOpen ? item.title : undefined}
                  className={`w-full flex items-center rounded-xl text-xs font-semibold transition-all ${isOpen ? 'justify-between px-3 py-2.5' : 'justify-center py-2.5'} ${
                    isParentActive
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className={`flex items-center ${isOpen ? 'gap-3' : ''}`}>
                    <Icon className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    {isOpen && <span>{item.title}</span>}
                  </div>
                  {isOpen && (
                    <div className="flex items-center gap-1.5">
                      {item.badge && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500 text-white font-bold">
                          {item.badge}
                        </span>
                      )}
                      {!item.badge && !isMenuExpanded && groupBadgeOf(item) && (
                        <span title={groupBadgeOf(item).title} className={`text-[10px] px-2 py-0.5 rounded-full text-white font-bold ${groupBadgeOf(item).cls}`}>
                          {groupBadgeOf(item).text}
                        </span>
                      )}
                      {isMenuExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5 opacity-60" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 opacity-60" />
                      )}
                    </div>
                  )}
                </button>

                {/* Submenu Dropdown — only ever rendered while the rail is expanded */}
                {isMenuExpanded && (
                  <div className="pl-4 pr-1 py-1 space-y-1 border-l-2 border-slate-200 dark:border-slate-800 ml-5">
                    {item.children.map((child) => (
                      <NavLink
                        key={child.key}
                        to={child.path}
                        className={({ isActive }) =>
                          `flex items-center justify-between px-3 py-2 rounded-lg text-[11px] font-medium transition-all ${
                            isActive
                              ? 'bg-indigo-600 text-white font-bold shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-200'
                          }`
                        }
                      >
                        <span>{child.title}</span>
                        {child.badge && (
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-rose-500 text-white font-bold">
                            {child.badge}
                          </span>
                        )}
                        {liveBadgeOf(child) && (
                          <span title={liveBadgeOf(child).title} className={`text-[9px] px-1.5 py-0.2 rounded text-white font-bold ${liveBadgeOf(child).cls}`}>
                            {liveBadgeOf(child).text}
                          </span>
                        )}
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* AI Assistant Quick Banner — only when the AI tutor (module + assistant sub-module) is on */}
        {isOpen && isModuleEnabled('ai_tutor') && isPathAllowed('/student/ai') && (
          <div className="p-3 border-t border-slate-200 dark:border-slate-800 shrink-0">
            <NavLink
              to="/student/ai"
              className="block p-3 rounded-2xl bg-gradient-to-r from-indigo-600 to-purple-600 text-white text-xs font-bold shadow-md hover:brightness-110 transition-all"
            >
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-amber-300" /> AI Study Assistant
                </span>
                <ChevronRight className="w-4 h-4" />
              </div>
              <p className="text-[10px] font-normal text-indigo-100 mt-0.5">Instant concept explanations & study plan</p>
            </NavLink>
          </div>
        )}
      </aside>
    </>
  );
};

export default StudentSidebar;
