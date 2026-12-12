import React, { useEffect, useRef } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../constants/theme';

/**
 * The bottom navigation bar (Home · up to 3 module tabs · More), in the style of Instagram's
 * floating bar:
 *   - a white rounded bar floating above the screen's edge, with a soft shadow;
 *   - every tab shows its icon and its name; a grey outline icon when not selected, and the filled
 *     icon (pairs in tabIcons.tsx) in the accent colour on a soft rounded highlight once selected,
 *     with a small "pop";
 *   - long names shrink a little to fit on one line instead of being cut;
 *   - `tabBarBadge` shows a red count on the icon (e.g. unread notifications on More);
 *   - it sits above the phone's gesture / button bar (safe-area inset), never under it.
 */
export function AppTabBar({ state, descriptors, navigation, accent = colors.primary, accentSoft = colors.primaryLight }: BottomTabBarProps & { accent?: string; accentSoft?: string }) {
  const insets = useSafeAreaInsets();
  const focusedOptions = descriptors[state.routes[state.index].key].options;
  if ((focusedOptions.tabBarStyle as { display?: string } | undefined)?.display === 'none') return null;

  return (
    <View style={[styles.outer, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      <View style={styles.bar} accessibilityRole="tablist">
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
              style={styles.item}
              hitSlop={4}
            >
              {/* the selected tab's rounded highlight. `key` re-creates the view whenever the selection
                  changes: Android drops the rounded corners if a view's background changes later */}
              <View key={focused ? 'on' : 'off'} style={[styles.highlight, { backgroundColor: focused ? accentSoft : colors.surface }]}>
                <PopIcon focused={focused}>
                  {options.tabBarIcon?.({ focused, color, size: 24 })}
                  {badge !== undefined && badge !== null && badge !== 0 ? (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>{typeof badge === 'number' && badge > 99 ? '99+' : String(badge)}</Text>
                    </View>
                  ) : null}
                </PopIcon>
                <Text
                  style={[styles.label, { color }, focused && styles.labelFocused]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {label}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Scales the icon up briefly when its tab becomes the selected one. */
function PopIcon({ focused, children }: { focused: boolean; children: React.ReactNode }) {
  const scale = useRef(new Animated.Value(1)).current;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; } // no pop when the bar first appears
    if (!focused) return;
    scale.setValue(0.8);
    Animated.spring(scale, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }).start();
  }, [focused, scale]);
  return <Animated.View style={[styles.icon, { transform: [{ scale }] }]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  // the strip under the floating bar takes the screen's background, so the bar looks lifted off it
  outer: { backgroundColor: colors.background, paddingHorizontal: 14, paddingTop: 6 },
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: 30,
    paddingHorizontal: 6,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    ...Platform.select({
      android: { elevation: 10 },
      default: { shadowColor: '#0F172A', shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 4 } },
    }),
  },
  item: { flex: 1 },
  highlight: { alignItems: 'center', justifyContent: 'center', borderRadius: 22, paddingVertical: 6, paddingHorizontal: 2, minHeight: 52 },
  icon: { width: 36, height: 28, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 11, fontWeight: '600', marginTop: 2, letterSpacing: 0.1, textAlign: 'center', alignSelf: 'stretch' },
  labelFocused: { fontWeight: '800' },
  badge: {
    position: 'absolute',
    top: -4,
    right: -6,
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
