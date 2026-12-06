import React from 'react';
import { StyleSheet, Text, View, ViewStyle } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { colors, moduleColor, radius, spacing, typography } from '../constants/theme';

/** The part of a request's approval-chain progress the badge needs (lists send it as `approvalChain`). */
export interface ChainInfo {
  step: number;
  totalSteps: number;
  waitingForLabel: string | null;
  steps?: { label: string }[];
}

const tint = moduleColor('approvals');

/**
 * "Step 2 of 3 · waiting for Principal" — a request on its way through the school's approval
 * chain (Workflow Engine). With `showSteps`, the chain under it: HOD → Principal → …
 * (steps already approved struck through, the current one bold). Renders nothing without a chain.
 */
export function ChainBadge({ chain, showSteps = false, style }: { chain?: ChainInfo | null; showSteps?: boolean; style?: ViewStyle }) {
  if (!chain) return null;
  return (
    <View style={style}>
      <View style={styles.pill} accessibilityLabel={`Approval step ${chain.step} of ${chain.totalSteps}, waiting for ${chain.waitingForLabel}`}>
        <Icon name="account-tree" size={13} color={tint.solid} />
        <Text style={styles.pillText} numberOfLines={2}>
          Step {chain.step} of {chain.totalSteps} · waiting for {chain.waitingForLabel}
        </Text>
      </View>
      {showSteps && chain.steps?.length ? (
        <Text style={styles.steps}>
          {chain.steps.map((s, i) => (
            <Text key={i} style={i + 1 === chain.step ? styles.current : i + 1 < chain.step ? styles.done : undefined}>
              {i > 0 ? ' → ' : ''}{s.label}
            </Text>
          ))}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%',
    backgroundColor: tint.soft, borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: 3,
  },
  // wraps in narrow cards (e.g. My Leave) instead of cutting off "waiting for Principal"
  pillText: { ...typography.caption, fontWeight: '700', color: tint.solid, marginLeft: 4, flexShrink: 1 },
  steps: { ...typography.caption, color: colors.textSecondary, marginTop: 4 },
  current: { fontWeight: '800', color: colors.textPrimary },
  done: { textDecorationLine: 'line-through' },
});
