import React from 'react';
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
// outline / filled icon pairs. Fonts are linked by android/app/build.gradle (fonts.gradle);
// iOS still needs the .ttf files added to the Xcode project (see ios/*/Info.plist's UIAppFonts).
import { tabIcon } from './tabIcons';

const Tab = createBottomTabNavigator<MainTabParamList>();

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
