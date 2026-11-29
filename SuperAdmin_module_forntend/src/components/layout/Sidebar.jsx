import React, { useState, useMemo, useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { navigationConfig } from '../../routes/navigationConfig';
import { ChevronDown, ChevronRight, Search, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { can } from '../../utils/permissions';
import supportService from '../../services/supportService';

// Sidebar live badges refresh every 15 minutes
const LIVE_BADGE_REFRESH_MS = 15 * 60 * 1000;

export const Sidebar = ({ isOpen, setIsOpen }) => {
  const location = useLocation();
  const { user } = useAuth();

  // Live menu badges (navigationConfig `liveBadge`) — real counts, refreshed every 15 minutes,
  // hidden when zero or not loaded. Today: open support tickets.
  const [liveCounts, setLiveCounts] = useState({});
  useEffect(() => {
    let cancelled = false;
    const load = () => supportService.getOpenCount()
      .then((res) => { if (!cancelled) setLiveCounts((p) => ({ ...p, openTickets: res?.data?.open ?? 0 })); })
      .catch(() => {});
    load();
    const timer = setInterval(load, LIVE_BADGE_REFRESH_MS);
    return () => { cancelled = true; clearInterval(timer); };
  }, []);
  const badgeOf = (item) => {
    if (!item.liveBadge) return item.badge;
    const n = liveCounts[item.liveBadge];
    return n > 0 ? `${n} Open` : null;
  };

  // A child with no requiredPermission is always visible (most pages still have real
  // view-only value even for a role that can't mutate there); a parent group with no
  // `path` of its own disappears once every one of its children is filtered out.
  const roleFilteredNav = useMemo(() => {
    return navigationConfig
      .map((item) => {
        if (!item.children) return item;
        const children = item.children.filter((c) => !c.requiredPermission || can(user?.role, c.requiredPermission));
        return { ...item, children };
      })
      .filter((item) => !item.children || item.children.length > 0);
  }, [user?.role]);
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
    if (!isOpen) { setIsOpen(true); return; } // expand the rail first, then open the submenu — no room for a flyout while collapsed
    setOpenMenus(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const filteredNav = roleFilteredNav.filter(item => {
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
        {/* Header Branding — the logo badge always stays visible, even collapsed to a rail */}
        <div className={`h-16 flex items-center border-b border-slate-200 dark:border-slate-800 shrink-0 ${isOpen ? 'justify-between px-5' : 'justify-center px-2'}`}>
          <div className={`flex items-center gap-3 min-w-0 ${isOpen ? '' : 'justify-center'}`}>
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 to-purple-600 flex items-center justify-center text-white font-black text-lg shadow-md shrink-0">
              S
            </div>
            {isOpen && (
              <div className="min-w-0">
                <h2 className="text-sm font-black text-slate-900 dark:text-slate-100 tracking-tight truncate">SCOMS SaaS</h2>
                <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-widest">Super Admin</span>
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

        {/* Sidebar Nav Search */}
        {isOpen && (
          <div className="p-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={navSearch}
                onChange={(e) => setNavSearch(e.target.value)}
                placeholder="Search platform modules..."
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
                  end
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
                  {isOpen && badgeOf(item) && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500 text-white font-bold">
                      {badgeOf(item)}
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
                      {badgeOf(item) && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500 text-white font-bold">
                          {badgeOf(item)}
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
                        end
                        className={({ isActive }) =>
                          `block px-3 py-2 rounded-lg text-[11px] font-medium transition-all ${
                            isActive
                              ? 'bg-indigo-600 text-white font-bold shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-200'
                          }`
                        }
                      >
                        {child.title}
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer info inside sidebar */}
        {isOpen && (
          <div className="p-3 border-t border-slate-200 dark:border-slate-800 text-center shrink-0">
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
              <p className="text-[11px] font-bold text-slate-800 dark:text-slate-200 flex items-center justify-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" /> Multi-Tenant Control
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">SCOMS SaaS v4.2 Platform</p>
            </div>
          </div>
        )}
      </aside>
    </>
  );
};

export default Sidebar;
