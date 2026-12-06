import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../constants/theme';

/**
 * The bottom navigation bar (Home Â· up to 3 module tabs Â· More) â€” a flat Material-style bar:
 *   - the active tab has a tinted pill behind its icon and a bold label in the accent colour;
 *   - every tab always shows its label (one line), with a ripple on touch;
 *   - `tabBarBadge` shows a red count on the icon (e.g. unread notifications on More);
 *   - it sits above the phone's gesture / button bar (safe-area inset), never under it.
 * Tab icons come from each screen's `tabBarIcon`; labels from `title`.
 */
export function AppTabBar({ state, descriptors, navigation, accent = colors.primary, accentSoft = colors.primaryLight }: BottomTabBarProps & { accent?: string; accentSoft?: string }) {
  const insets = useSafeAreaInsets();
  const focusedOptions = descriptors[state.routes[state.index].key].options;
  if ((focusedOptions.tabBarStyle as { display?: string } | undefined)?.display === 'none') return null;

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]} accessibilityRole="tablist">
      {state.routes.map((route, index) => {
        const { options } = descriptors[route.key];
        const focused = state.index === index;
        const label = typeof options.title === 'string' ? options.title : route.name;
        const badge = options.tabBarBadge;
        const color = focused ? accent : colors.textSecondary;

        const onPress = () => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
        };
        const onLongPress = () => navigation.emit({ type: 'tabLongPress', target: route.key });

        return (
          <Pressable
            key={route.key}
            onPress={onPress}
            onLongPress={onLongPress}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={badge ? `${label}, ${badge} new` : label}
            android_ripple={{ color: accentSoft, borderless: true, radius: 40 }}
            style={styles.item}
            hitSlop={4}
          >
            <View style={[styles.pill, focused && { backgroundColor: accentSoft }]}>
              {options.tabBarIcon?.({ focused, color, size: 24 })}
              {badge !== undefined && badge !== null && badge !== 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{typeof badge === 'number' && badge > 99 ? '99+' : String(badge)}</Text>
                </View>
              ) : null}
            </View>
            <Text style={[styles.label, { color }, focused && styles.labelFocused]} numberOfLines={1}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    ...Platform.select({ android: { elevation: 8 }, default: { shadowColor: '#0F172A', shadowOpacity: 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: -2 } } }),
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 52 },
  pill: { width: 60, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 12, fontWeight: '600', marginTop: 4, letterSpacing: 0.1, paddingHorizontal: 2 },
  labelFocused: { fontWeight: '800' },
  badge: {
    position: 'absolute',
    top: -2,
    right: 10,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: colors.danger,
    borderWidth: 2,
    borderColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
});
