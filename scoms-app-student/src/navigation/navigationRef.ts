import { createNavigationContainerRef } from '@react-navigation/native';
import { MainTabParamList } from './types';

/** The app's navigator, reachable from outside screens (opening a tapped push notification). */
export const navigationRef = createNavigationContainerRef<MainTabParamList>();
