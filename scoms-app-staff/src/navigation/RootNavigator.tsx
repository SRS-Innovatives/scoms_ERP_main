import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { useAuth } from '../store/AuthContext';
import { LoadingView } from '../components/LoadingView';
import { AuthNavigator } from './AuthNavigator';
import { MainTabNavigator } from './MainTabNavigator';
import { SetPasswordScreen } from '../modules/auth/screens/SetPasswordScreen';
import { PushHandler } from '../modules/notifications/push/PushHandler';
import { navigationRef } from './navigationRef';

export function RootNavigator() {
  const { isAuthenticated, isBootstrapping, user } = useAuth();

  if (isBootstrapping) return <LoadingView />;
  // signed in with a temporary password: choose your own before anything else
  if (isAuthenticated && user?.mustChangePassword) return <SetPasswordScreen />;

  return (
    <NavigationContainer ref={navigationRef}>
      {isAuthenticated ? (
        <>
          <MainTabNavigator />
          <PushHandler />
        </>
      ) : <AuthNavigator />}
    </NavigationContainer>
  );
}
