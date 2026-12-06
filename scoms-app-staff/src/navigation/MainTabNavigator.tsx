import React from 'react';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { MainTabParamList } from './types';
import { DashboardScreen } from '../modules/dashboard/screens/DashboardScreen';
import { MoreNavigator } from './MoreNavigator';
import { useModuleLayout } from './moduleRegistry';
import { headerOptions } from './headerOptions';
import { AppTabBar } from './AppTabBar';
import { useRefreshAppModulesOnForeground } from '../services/api/appModules';
import { useOfflineAttendanceSync } from '../modules/attendance/offline/useOfflineAttendance';
import { useUnreadCount } from '../modules/notifications/services/notificationsService';
import { useApprovalsCount } from '../modules/approvals/services/approvalsService';
import { colors } from '../constants/theme';

const Tab = createBottomTabNavigator<MainTabParamList>();

// Requires the font actually linked per-platform: android/app/build.gradle applies
// react-native-vector-icons' fonts.gradle; iOS still needs the .ttf added to the
// Xcode project's Copy Bundle Resources on a Mac (see ios/*/Info.plist's UIAppFonts).
const tabIcon = (name: string) =>
  function TabIcon({ color, size }: { color: string; size: number }) {
    return <Icon name={name} color={color} size={size} />;
  };

/** Home · <3 module tabs: the school's choice for this role (Mobile App Access), or the defaults> · More.
 * Drawn by AppTabBar; the More tab carries the unread-notifications count. */
export function MainTabNavigator() {
  useRefreshAppModulesOnForeground();
  useOfflineAttendanceSync(); // attendance saved with no network goes as soon as the internet is back
  const { tabs, more } = useModuleLayout();
  const unread = useUnreadCount();
  // requests waiting for my approval — on the My Approvals tab when the school made it one
  const waiting = useApprovalsCount([...tabs, ...more].some((m) => m.key === 'approvals'));

  return (
    <Tab.Navigator
      tabBar={(props) => <AppTabBar {...props} accent={colors.primary} accentSoft={colors.primarySoft} />}
      screenOptions={{ ...headerOptions, tabBarHideOnKeyboard: true }}
    >
      <Tab.Screen name="Home" component={DashboardScreen} options={{ title: 'Home', headerShown: false, tabBarIcon: tabIcon('home') }} />
      {tabs.map((m) => (
        <Tab.Screen key={m.screen} name={m.screen} component={m.component} options={{ title: m.label, tabBarIcon: tabIcon(m.icon), tabBarBadge: m.key === 'approvals' && waiting > 0 ? waiting : undefined }} />
      ))}
      <Tab.Screen
        name="More"
        component={MoreNavigator}
        options={{ title: 'More', headerShown: false, tabBarIcon: tabIcon('grid-view'), tabBarBadge: unread > 0 ? unread : undefined }}
      />
    </Tab.Navigator>
  );
}
