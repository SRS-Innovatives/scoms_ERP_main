import { useCallback, useEffect } from 'react';
import { NativeModules, Platform } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

/**
 * No screenshots / screen recording on a sensitive screen (Android; the native ScreenSecurity module sets
 * FLAG_SECURE). iOS cannot block screenshots — nothing happens there.
 */
const Native: { enable(): void; disable(): void } | undefined = Platform.OS === 'android' ? NativeModules.ScreenSecurity : undefined;

/** While this component is on screen (for screens outside the navigator, e.g. "set your own password"). */
export function useSecureScreen(active = true): void {
  useEffect(() => {
    if (!active || !Native) return undefined;
    Native.enable();
    return () => Native.disable();
  }, [active]);
}

/** While this navigator screen is the one shown (a tab stays mounted in the background — then it is not protected). */
export function useSecureWhileFocused(active = true): void {
  useFocusEffect(
    useCallback(() => {
      if (!active || !Native) return undefined;
      Native.enable();
      return () => Native.disable();
    }, [active]),
  );
}
