import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { colors, radius, shadow, spacing, typography } from '../constants/theme';

export interface GridItem {
  id: string;
  label: string;
  icon: string; // MaterialIcons name
  tint: { solid: string; soft: string };
  onPress: () => void;
  badge?: number;
}

/**
 * A titled card of module tiles, 4 per row (3 on narrow phones): a tinted icon square and a two-line label.
 * Used by the More screen; every tile is at least 48 dp tall with a ripple.
 */
export function ModuleGrid({ title, items, columns = 4 }: { title?: string; items: GridItem[]; columns?: 3 | 4 }) {
  if (items.length === 0) return null;
  const width = columns === 4 ? '25%' : '33.333%';
  return (
    <View style={styles.wrap}>
      {title ? <Text style={styles.title}>{title.toUpperCase()}</Text> : null}
      <View style={styles.card}>
        {items.map((item) => (
          <Pressable
            key={item.id}
            onPress={item.onPress}
            style={[styles.tile, { width }]}
            android_ripple={{ color: item.tint.soft, borderless: false }}
            accessibilityRole="button"
            accessibilityLabel={item.badge ? `${item.label}, ${item.badge} new` : item.label}
          >
            <View style={[styles.icon, { backgroundColor: item.tint.soft }]}>
              <Icon name={item.icon} size={24} color={item.tint.solid} />
              {item.badge ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{item.badge > 99 ? '99+' : item.badge}</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.label} numberOfLines={2}>{item.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: spacing.md },
  title: { ...typography.overline, color: colors.textSecondary, marginBottom: spacing.sm, marginLeft: spacing.xs },
  card: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: colors.surface, borderRadius: radius.lg, paddingVertical: spacing.xs, ...shadow(1) },
  tile: { alignItems: 'center', paddingVertical: spacing.sm + 2, paddingHorizontal: 2, minHeight: 92, borderRadius: radius.md, overflow: 'hidden' },
  icon: { width: 50, height: 50, borderRadius: radius.md + 2, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  label: { fontSize: 12, lineHeight: 15, fontWeight: '600', color: colors.textPrimary, textAlign: 'center', paddingHorizontal: 2 },
  badge: {
    position: 'absolute', top: -4, right: -6, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4,
    backgroundColor: colors.danger, borderWidth: 2, borderColor: colors.surface, alignItems: 'center', justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
});
