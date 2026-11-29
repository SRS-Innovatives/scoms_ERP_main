import React, { useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { colors, radius, spacing, typography } from '../../../constants/theme';
import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';
import { useAuth } from '../../../store/AuthContext';

interface Notice {
  required: boolean;
  notice?: { version: string; title: string; intro: string; sections: { heading: string; points: string[] }[] };
}
export const PRIVACY_KEY = ['privacy', 'notice'] as const;
export const fetchPrivacyNotice = async (): Promise<Notice> => (await apiClient.get<ApiEnvelope<Notice>>('/privacy/notice')).data.data;

/**
 * DPDP Act: the school's privacy notice, accepted once per version before using the app (a parent accepts for
 * their children). RootNavigator shows this instead of the app until it is accepted.
 */
export function PrivacyNoticeScreen() {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { logout } = useAuth();
  const q = useQuery({ queryKey: PRIVACY_KEY, queryFn: fetchPrivacyNotice });
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = q.data?.notice;

  const accept = async () => {
    setSaving(true);
    setError(null);
    try {
      await apiClient.post('/privacy/consent');
      await qc.invalidateQueries({ queryKey: PRIVACY_KEY });
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Could not save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + spacing.md }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>{n?.title ?? 'Privacy notice'}</Text>
        {n ? <Text style={styles.intro}>{n.intro}</Text> : null}
        {n?.sections.map((s) => (
          <View key={s.heading} style={styles.section}>
            <Text style={styles.heading}>{s.heading}</Text>
            {s.points.map((p) => <Text key={p} style={styles.point}>• {p}</Text>)}
          </View>
        ))}
        {n ? <Text style={styles.version}>Notice version {n.version}</Text> : null}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <View style={styles.agreeRow}>
          <Switch value={agreed} onValueChange={setAgreed} accessibilityLabel="I agree" />
          <Text style={styles.agreeText}>I have read this and agree to my school using my (my child's) personal data as described.</Text>
        </View>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <Button label="I agree — continue" onPress={accept} loading={saving} disabled={!agreed || !n} />
        <TouchableOpacity onPress={logout} style={styles.signOut} accessibilityRole="button"><Text style={styles.signOutText}>Sign out</Text></TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { padding: spacing.md, paddingBottom: spacing.lg },
  title: { ...typography.h1, color: colors.textPrimary },
  intro: { ...typography.body, color: colors.textSecondary, marginTop: spacing.sm, marginBottom: spacing.md },
  section: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.sm },
  heading: { ...typography.h3, color: colors.textPrimary, marginBottom: spacing.xs },
  point: { ...typography.body, color: colors.textSecondary, marginTop: 4 },
  version: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.sm },
  footer: { padding: spacing.md, backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  agreeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  agreeText: { ...typography.caption, color: colors.textPrimary, flex: 1 },
  error: { ...typography.caption, color: colors.danger, marginBottom: spacing.sm },
  signOut: { alignSelf: 'center', marginTop: spacing.sm, padding: spacing.xs },
  signOutText: { ...typography.body, color: colors.textSecondary },
});
