import React, { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';
import { colors, radius, spacing, typography } from '../../../constants/theme';

interface SmsLanguage {
  smsLanguage: 'EN' | 'TA' | 'HI' | null;
  schoolDefault: 'EN' | 'TA' | 'HI';
  effective: 'EN' | 'TA' | 'HI';
  options: { code: 'EN' | 'TA' | 'HI'; label: string; sample: string }[];
}
const KEY = ['settings', 'smsLanguage'] as const;

/**
 * The language of the school's SMS to this family — English, தமிழ் or हिन्दी (the same choice as the
 * Student portal → Settings). A parent's choice applies to all their children at the school.
 */
export function SmsLanguageCard() {
  const qc = useQueryClient();
  const [saving, setSaving] = useState<string | null>(null);
  const q = useQuery({
    queryKey: KEY,
    queryFn: async () => (await apiClient.get<ApiEnvelope<SmsLanguage>>('/settings/sms-language')).data.data,
    retry: false,
  });
  if (q.isError || !q.data) return null; // older server: nothing to show
  const d = q.data;
  const label = (code: string) => d.options.find((o) => o.code === code)?.label ?? code;

  const choose = async (code: string | null) => {
    setSaving(code ?? 'DEFAULT');
    try {
      await apiClient.put('/settings/sms-language', { smsLanguage: code });
      await qc.invalidateQueries({ queryKey: KEY });
    } catch (err: any) {
      Alert.alert('Not saved', err?.response?.data?.message || 'Please try again.');
    } finally {
      setSaving(null);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Icon name="translate" size={20} color={colors.primary} />
        <Text style={styles.title}>SMS language</Text>
      </View>
      <Text style={styles.hint}>The language of the school's SMS to you — absence alerts, fee reminders and login codes.</Text>
      {d.options.map((o) => {
        const on = d.smsLanguage === o.code;
        return (
          <TouchableOpacity key={o.code} onPress={() => choose(o.code)} disabled={!!saving} style={[styles.option, on && styles.optionOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
            <View style={styles.optionHead}>
              <Icon name={on ? 'radio-button-checked' : 'radio-button-unchecked'} size={20} color={on ? colors.primary : colors.textSecondary} />
              <Text style={styles.optionLabel}>{o.label}</Text>
              {saving === o.code ? <ActivityIndicator size="small" color={colors.primary} /> : null}
            </View>
            <Text style={styles.sample} numberOfLines={3}>{o.sample}</Text>
          </TouchableOpacity>
        );
      })}
      <View style={styles.footer}>
        <Text style={styles.now}>Now: {label(d.effective)}{d.smsLanguage ? '' : " (the school's default)"}</Text>
        {d.smsLanguage ? (
          <TouchableOpacity onPress={() => choose(null)} disabled={!!saving} accessibilityRole="button">
            <Text style={styles.reset}>Use the school's default</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginTop: spacing.md, borderWidth: 1, borderColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { ...typography.h3, color: colors.textPrimary },
  hint: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.xs, marginBottom: spacing.sm },
  option: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.sm + 2, marginTop: spacing.sm },
  optionOn: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  optionHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  optionLabel: { ...typography.body, fontWeight: '700', color: colors.textPrimary, flex: 1 },
  sample: { ...typography.caption, color: colors.textSecondary, marginTop: 4 },
  footer: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginTop: spacing.sm, gap: spacing.sm },
  now: { ...typography.caption, color: colors.textSecondary },
  reset: { ...typography.caption, fontWeight: '700', color: colors.primary },
});
