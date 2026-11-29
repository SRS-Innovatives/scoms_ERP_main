import React from 'react';
import { Image, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useQuery } from '@tanstack/react-query';
import { colors, moduleColors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { Avatar } from '../../../components/Avatar';
import { queryKeys } from '../../../services/api/queryKeys';
import { fetchIdCard } from '../services/recordsService';

const tint = moduleColors.id_card;
const isUrl = (v?: string | null): v is string => !!v && /^https?:\/\//.test(v);

function Field({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.fieldValue}>{value}</Text>
    </View>
  );
}

/** The student's digital ID card (the active child's, for a parent). */
export function IdCardScreen() {
  const q = useQuery({ queryKey: queryKeys.idCard, queryFn: fetchIdCard });
  if (q.isLoading) return <LoadingView />;
  if (q.isError || !q.data) return <ErrorView onRetry={q.refetch} />;

  const { student: s, parentName, parentPhone } = q.data;
  const name = `${s.firstName} ${s.lastName ?? ''}`.trim();
  const inst = s.institution;
  const klass = [s.course?.name, s.section?.name ? `Section ${s.section.name}` : null].filter(Boolean).join(' · ');
  const year = s.section?.semester?.academicYear?.yearName;
  const address = [s.address, s.city, s.state, s.pincode].filter(Boolean).join(', ');

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
    >
      <View style={styles.card}>
        <View style={styles.header}>
          {isUrl(inst?.logo) ? (
            <Image source={{ uri: inst.logo }} style={styles.logo} resizeMode="contain" accessibilityLabel="School logo" />
          ) : (
            <View style={[styles.logo, styles.logoFallback]}>
              <Icon name="school" size={22} color={colors.primary} />
            </View>
          )}
          <View style={styles.headerText}>
            <Text style={styles.school} numberOfLines={2}>{inst?.name ?? 'School'}</Text>
            {inst?.code ? <Text style={styles.schoolSub}>{inst.code}</Text> : null}
          </View>
        </View>

        <View style={styles.photoWrap}>
          {isUrl(s.user?.avatar) ? (
            <Image source={{ uri: s.user.avatar }} style={styles.photo} accessibilityLabel={`${name} photo`} />
          ) : (
            <Avatar name={name || 'Student'} size={104} ring />
          )}
          <Text style={styles.name}>{name}</Text>
          {klass ? <Text style={styles.klass}>{klass}</Text> : null}
          {year ? <Text style={styles.year}>Academic year {year}</Text> : null}
        </View>

        <View style={styles.grid}>
          <Field label="ADMISSION NO." value={s.admissionNumber} />
          <Field label="ROLL NO." value={s.rollNumber} />
          <Field label="REGISTER NO." value={s.registerNumber} />
          <Field label="BLOOD GROUP" value={s.bloodGroup} />
        </View>

        {parentPhone || address ? (
          <View style={styles.footer}>
            {parentPhone ? (
              <View style={styles.footRow}>
                <Icon name="call" size={16} color={colors.textSecondary} />
                <Text style={styles.footText}>{parentName ? `${parentName} · ` : ''}{parentPhone}</Text>
              </View>
            ) : null}
            {address ? (
              <View style={styles.footRow}>
                <Icon name="place" size={16} color={colors.textSecondary} />
                <Text style={styles.footText}>{address}</Text>
              </View>
            ) : null}
          </View>
        ) : null}
        <View style={[styles.band, { backgroundColor: colors.primary }]} />
      </View>
      <Text style={styles.hint}>Show this card at the school gate, library and exam hall.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  card: { backgroundColor: colors.surface, borderRadius: radius.xl, overflow: 'hidden', ...shadow(3) },
  header: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.primary, padding: spacing.md },
  logo: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: '#fff' },
  logoFallback: { alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, marginLeft: spacing.sm },
  school: { ...typography.body, fontWeight: '800', color: '#fff' },
  schoolSub: { ...typography.caption, color: colors.textOnDarkMuted },
  photoWrap: { alignItems: 'center', paddingTop: spacing.lg, paddingHorizontal: spacing.md },
  photo: { width: 104, height: 104, borderRadius: 52, borderWidth: 4, borderColor: colors.primaryLight, backgroundColor: colors.surfaceMuted },
  name: { ...typography.h2, color: colors.textPrimary, marginTop: spacing.sm, textAlign: 'center' },
  klass: { ...typography.body, color: colors.primary, fontWeight: '700', marginTop: 2, textAlign: 'center' },
  year: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', padding: spacing.md, marginTop: spacing.sm },
  field: { width: '50%', paddingVertical: spacing.xs + 2, paddingRight: spacing.sm },
  fieldLabel: { ...typography.overline, color: colors.textSecondary },
  fieldValue: { ...typography.body, fontWeight: '700', color: colors.textPrimary, marginTop: 1 },
  footer: { borderTopWidth: 1, borderTopColor: colors.border, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  footRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 3 },
  footText: { ...typography.caption, color: colors.textSecondary, marginLeft: spacing.xs, flex: 1 },
  band: { height: 8, marginTop: spacing.sm },
  hint: { ...typography.caption, color: colors.textSecondary, textAlign: 'center', marginTop: spacing.md },
});
