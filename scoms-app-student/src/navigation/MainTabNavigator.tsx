import React from 'react';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { MainTabParamList } from './types';
import { DashboardScreen } from '../modules/dashboard/screens/DashboardScreen';
import { MoreNavigator } from './MoreNavigator';
import { useModuleLayout } from './moduleRegistry';
import { accentFor, headerOptions } from './headerOptions';
import { AppTabBar } from './AppTabBar';
import { useParent } from '../store/ParentContext';
import { useUnreadCount } from '../modules/notifications/services/notificationsService';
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
 * Drawn by AppTabBar in the student (indigo) or parent (violet) accent; More carries the unread count. */
export function MainTabNavigator() {
  const { tabs } = useModuleLayout();
  const { isParent } = useParent();
  const accent = accentFor(isParent);
  const accentSoft = isParent ? colors.parentLight : colors.primaryLight;
  const unread = useUnreadCount();

  return (
    <Tab.Navigator
      tabBar={(props) => <AppTabBar {...props} accent={accent} accentSoft={accentSoft} />}
      screenOptions={{ ...headerOptions(accent), tabBarHideOnKeyboard: true }}
    >
      <Tab.Screen name="Home" component={DashboardScreen} options={{ title: 'Home', headerShown: false, tabBarIcon: tabIcon('home') }} />
      {tabs.map((m) => (
        <Tab.Screen key={m.screen} name={m.screen} component={m.component} options={{ title: m.label, tabBarIcon: tabIcon(m.icon) }} />
      ))}
      <Tab.Screen
        name="More"
        component={MoreNavigator}
        options={{ title: 'More', headerShown: false, tabBarIcon: tabIcon('grid-view'), tabBarBadge: unread > 0 ? unread : undefined }}
      />
    </Tab.Navigator>
  );
}
