import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import authService from '../services/authService';
import { createAcademicHelpers } from '../../../shared/components/academicStructure';
import { createFeatureAccess } from '../../../shared/components/featureAccess';
import { navigationConfig } from '../routes/navigationConfig';

const InstitutionContext = createContext();

// Must match shared/constants/institutionModules.js CORE_MODULE_KEYS
const CORE_MODULE_KEYS = ['dashboard', 'setup', 'settings'];

export const InstitutionProvider = ({ children }) => {
  const [institution, setInstitution] = useState(null);
  const [enabledModules, setEnabledModules] = useState(null); // null = not yet resolved
  const [loading, setLoading] = useState(true);

  const refetch = () => {
    const token = localStorage.getItem('scoms_admin_token');
    if (!token) {
      setLoading(false);
      return;
    }
    return authService
      .getMe()
      .then((res) => {
        const inst = res.data?.institution || null;
        setInstitution(inst);
        setEnabledModules(inst?.enabledModules || null);
      })
      .catch((err) => console.error('Failed to load institution context', err))
      .finally(() => setLoading(false));
  };

  useEffect(() => { refetch(); }, []);

  // Core modules are always visible. While the institution context hasn't resolved yet
  // (or for institutions that predate module assignment) we fail-open so the sidebar
  // doesn't flash empty/incomplete during the initial load.
  const isModuleEnabled = (key) => {
    if (CORE_MODULE_KEYS.includes(key)) return true;
    if (!enabledModules) return true;
    return enabledModules.includes(key);
  };

  // Institution type -> levels/labels/regulations, resolved server-side (see /auth/me)
  const academic = useMemo(() => createAcademicHelpers(institution?.academicStructure), [institution]);

  // Sub-modules (Super Admin → Module Access): isFeatureEnabled('fee.refunds'), and
  // isPathAllowed('/admin/fee/refund') for menus and the page guard (module OR sub-module off)
  const access = useMemo(() => createFeatureAccess({ institution, navigation: navigationConfig, isModuleEnabled, portalRoot: '/admin' }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [institution, enabledModules]);

  return (
    <InstitutionContext.Provider value={{ institution, enabledModules, loading, isModuleEnabled, refetch, academic, isFeatureEnabled: access.isFeatureEnabled, isPathAllowed: access.isPathAllowed, blockedReason: access.blockedReason }}>
      {children}
    </InstitutionContext.Provider>
  );
};

export const useInstitution = () => useContext(InstitutionContext);
export const useAcademic = () => useContext(InstitutionContext).academic;

export default InstitutionContext;
