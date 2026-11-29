import { useNavigation } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { MainTabParamList } from './types';
import { ModuleKey } from './moduleKeys';
import { useModuleLayout } from './moduleRegistry';

/** Opens a module screen from anywhere inside the tab navigator, whether that module is
 * currently a bottom tab or lives inside More. No-op for a hidden module. */
export function useOpenModule() {
  const navigation = useNavigation<BottomTabNavigationProp<MainTabParamList>>();
  const { tabs, more } = useModuleLayout();
  // With ~30 screens, TypeScript can no longer resolve navigate()'s overloads for a union of screen
  // names. Every name passed here comes from the typed registry, so the loose call is safe.
  const go = navigation as unknown as { navigate: (name: string, params?: { screen: string }) => void };
  return (key: ModuleKey) => {
    const tab = tabs.find((m) => m.key === key);
    if (tab) return go.navigate(tab.screen);
    const inMore = more.find((m) => m.key === key);
    if (inMore) return go.navigate('More', { screen: inMore.screen });
    return undefined;
  };
}
