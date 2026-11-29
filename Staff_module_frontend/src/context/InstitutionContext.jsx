import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import authService from '../services/authService';
import { createAcademicHelpers } from '../../../shared/components/academicStructure';
import { createFeatureAccess } from '../../../shared/components/featureAccess';
import { permissionForPath } from '../routes/pagePermissions';
import { navigationConfig } from '../routes/navigationConfig';

const InstitutionContext = createContext();

// Must match shared/constants/institutionModules.js CORE_MODULE_KEYS
const CORE_MODULE_KEYS = ['dashboard', 'setup', 'settings'];

// Staff-portal-local nav groups that are personal/self-service utilities with no
// institution module concept at all — their backend routes carry no requireModule
// gate (checked against Staff_backend/src/routes/apiRoutes.js). Without this list the
// blanket per-top-level-key module filter below would permanently hide a staff
// member's own Profile, Classes, Materials, Performance, Leave, Self-Attendance and
// Print nav groups the moment an institution has any explicit modules[] configured —
// which every institution onboarded through the wizard does.
const STAFF_ALWAYS_VISIBLE_KEYS = ['profile', 'classes', 'materials', 'performance', 'leave', 'self-attendance', 'print'];

export const InstitutionProvider = ({ children }) => {
  const [institution, setInstitution] = useState(null);
  const [enabledModules, setEnabledModules] = useState(null); // null = not yet resolved
  const [loading, setLoading] = useState(true);
  const [permissions, setPermissions] = useState(null); // null = not loaded → nothing hidden for it

  useEffect(() => {
    const token = localStorage.getItem('scoms_staff_token');
    if (!token) {
      setLoading(false);
      return;
    }
    authService
      .getMe()
      .then((res) => {
        const inst = res.data?.institution || null;
        setInstitution(inst);
        setEnabledModules(inst?.enabledModules || null);
        setPermissions(Array.isArray(res.data?.permissions) ? res.data.permissions : null);
      })
      .catch((err) => console.error('Failed to load institution context', err))
      .finally(() => setLoading(false));
  }, []);

  // Core modules are always visible. While the institution context hasn't resolved yet
  // (or for institutions that predate module assignment) we fail-open so the sidebar
  // doesn't flash empty/incomplete during the initial load.
  const isModuleEnabled = (key) => {
    if (CORE_MODULE_KEYS.includes(key) || STAFF_ALWAYS_VISIBLE_KEYS.includes(key)) return true;
    if (!enabledModules) return true;
    return enabledModules.includes(key);
  };

  // Institution type -> levels/labels/regulations, resolved server-side (see /auth/me)
  const academic = useMemo(() => createAcademicHelpers(institution?.academicStructure), [institution]);

  // Sub-modules (Super Admin → Module Access): isFeatureEnabled('staff.leave'), and
  // isPathAllowed('/staff/leave/apply') for menus and the page guard (module OR sub-module off)
  const access = useMemo(() => createFeatureAccess({ institution, navigation: navigationConfig, isModuleEnabled, portalRoot: '/staff' }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [institution, enabledModules]);

  // pages for other roles (Library desk, Lab, approvals …): hidden from the menu, explained when opened directly
  const blockedReason = (path) => {
    const r = access.blockedReason(path);
    if (r) return r;
    const need = permissionForPath(path);
    if (need && permissions && !permissions.includes('*') && !permissions.includes(need)) return { kind: 'role', key: need };
    return null;
  };
  const isPathAllowed = (path) => !blockedReason(path);

  return (
    <InstitutionContext.Provider value={{ institution, enabledModules, loading, isModuleEnabled, academic, isFeatureEnabled: access.isFeatureEnabled, isPathAllowed, blockedReason, permissions }}>
      {children}
    </InstitutionContext.Provider>
  );
};

export const useInstitution = () => useContext(InstitutionContext);
export const useAcademic = () => useContext(InstitutionContext).academic;

export default InstitutionContext;
