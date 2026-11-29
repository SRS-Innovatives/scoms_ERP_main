import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { useAuth } from '../store/AuthContext';
import { useAppModules } from '../store/AppModulesContext';
import { useParent } from '../store/ParentContext';
import { LoadingView } from '../components/LoadingView';
import { AuthNavigator } from './AuthNavigator';
import { SetPasswordScreen } from '../modules/auth/screens/SetPasswordScreen';
import { PrivacyNoticeScreen, PRIVACY_KEY, fetchPrivacyNotice } from '../modules/auth/screens/PrivacyNoticeScreen';
import { useQuery } from '@tanstack/react-query';
import { PushHandler } from '../modules/notifications/push/PushHandler';
import { navigationRef } from './navigationRef';
import { MainTabNavigator } from './MainTabNavigator';
import { ChildPickerScreen } from '../modules/parent/screens/ChildPickerScreen';
import { ParentStatusScreen } from '../modules/parent/screens/ParentStatusScreen';
import { ChildSwitcherSheet } from '../modules/parent/components/ChildSwitcherSheet';

/**
 * Logged out → Auth. Logged in:
 *   parent with no linked child / load error → ParentStatusScreen
 *   parent with 2+ children and no choice yet → ChildPickerScreen
 *   otherwise, once the module list is loaded → main tabs
 */
export function RootNavigator() {
  const { isAuthenticated, isBootstrapping, user } = useAuth();
  const { isReady: modulesReady } = useAppModules();
  const { status: parentStatus } = useParent();
  // DPDP: the privacy notice is accepted once per version before using the app (an older server: no gate)
  const privacy = useQuery({ queryKey: PRIVACY_KEY, queryFn: fetchPrivacyNotice, enabled: isAuthenticated && !user?.mustChangePassword, retry: false });

  if (isBootstrapping) return <LoadingView />;
  // signed in with a temporary password: choose your own before anything else
  if (isAuthenticated && user?.mustChangePassword) return <SetPasswordScreen />;
  if (isAuthenticated && privacy.isLoading) return <LoadingView />;
  if (isAuthenticated && privacy.data?.required) return <PrivacyNoticeScreen />;
  if (!isAuthenticated) {
    return (
      <NavigationContainer>
        <AuthNavigator />
      </NavigationContainer>
    );
  }

  if (parentStatus === 'loading') return <LoadingView />;
  if (parentStatus === 'no-children' || parentStatus === 'error') return <ParentStatusScreen kind={parentStatus} />;
  if (parentStatus === 'needs-choice') return <ChildPickerScreen />;
  // Wait for the module list so tabs don't flash in and then disappear
  if (!modulesReady) return <LoadingView />;

  return (
    <NavigationContainer ref={navigationRef}>
      <MainTabNavigator />
      <ChildSwitcherSheet />
      <PushHandler />
    </NavigationContainer>
  );
}
