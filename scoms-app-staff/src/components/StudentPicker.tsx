import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useQuery } from '@tanstack/react-query';
import { colors, radius, shadow, spacing, typography } from '../constants/theme';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { Avatar } from './Avatar';
import { TextField } from './TextField';

export interface PickerStudent {
  id: string;
  firstName: string;
  lastName: string;
  rollNumber: string;
  section: { name: string } | null;
}

interface Props {
  value: PickerStudent | null;
  onChange: (student: PickerStudent | null) => void;
  /** Runs the server search (it returns at most 30 students). `''` = the first page of my students. */
  search: (term: string) => Promise<PickerStudent[]>;
  /** Cache scope, so two forms never share each other's results. */
  scope: string;
  label?: string;
}

const nameOf = (s: PickerStudent) => `${s.firstName} ${s.lastName}`.trim();
const detail = (s: PickerStudent) => `Roll ${s.rollNumber}${s.section ? ` · ${s.section.name}` : ''}`;

/**
 * "Find one of my students": type a name or roll number, tap the match. The search waits for a
 * pause in typing (one small request, not one per keystroke), and each term has its own cache entry
 * so a slow older answer can never replace the results for what was typed later.
 */
export function StudentPicker({ value, onChange, search, scope, label = 'Student' }: Props) {
  const [text, setText] = useState('');
  const term = useDebouncedValue(text.trim(), 300);
  const q = useQuery({
    queryKey: ['studentPicker', scope, term],
    queryFn: () => search(term),
    enabled: !value,
    staleTime: 60_000,
  });

  if (value) {
    return (
      <View style={styles.wrap}>
        <Text style={styles.label}>{label}</Text>
        <View style={styles.selected}>
          <Avatar name={nameOf(value)} size={40} />
          <View style={styles.flex}>
            <Text style={styles.name} numberOfLines={1}>{nameOf(value)}</Text>
            <Text style={styles.meta}>{detail(value)}</Text>
          </View>
          <TouchableOpacity onPress={() => { onChange(null); setText(''); }} style={styles.change} accessibilityRole="button" accessibilityLabel="Choose a different student">
            <Text style={styles.changeText}>Change</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <TextField label={`${label} — type a name or roll number`} icon="search" value={text} onChangeText={setText} autoCapitalize="none" autoCorrect={false} maxLength={60} />
      {q.isLoading || q.isFetching ? <ActivityIndicator style={styles.spin} color={colors.primary} /> : null}
      {q.isError ? <Text style={styles.none}>Could not search. Check the internet and try again.</Text> : null}
      {q.data && !q.isFetching ? (
        q.data.length === 0 ? (
          <Text style={styles.none}>{term ? `No student of yours matches “${term}”.` : 'You have no students yet.'}</Text>
        ) : (
          <View style={styles.results}>
            {q.data.map((s) => (
              <TouchableOpacity key={s.id} onPress={() => onChange(s)} style={styles.row} accessibilityRole="button" accessibilityLabel={`Choose ${nameOf(s)}`}>
                <Avatar name={nameOf(s)} size={36} />
                <View style={styles.flex}>
                  <Text style={styles.name} numberOfLines={1}>{nameOf(s)}</Text>
                  <Text style={styles.meta}>{detail(s)}</Text>
                </View>
                <Icon name="chevron-right" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            ))}
            {q.data.length >= 30 ? <Text style={styles.more}>Showing the first 30 — type to narrow it down.</Text> : null}
          </View>
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.md },
  flex: { flex: 1, marginLeft: spacing.sm },
  label: { ...typography.caption, fontWeight: '700', color: colors.textSecondary, marginBottom: spacing.xs },
  selected: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.primaryLight, borderRadius: radius.lg, padding: spacing.sm + 2 },
  name: { ...typography.body, fontWeight: '700', color: colors.textPrimary },
  meta: { ...typography.caption, color: colors.textSecondary },
  change: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  changeText: { ...typography.caption, fontWeight: '800', color: colors.primary },
  spin: { marginVertical: spacing.sm },
  none: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.xs },
  results: { backgroundColor: colors.surface, borderRadius: radius.lg, ...shadow(1) },
  row: { flexDirection: 'row', alignItems: 'center', padding: spacing.sm + 2, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  more: { ...typography.caption, color: colors.textSecondary, textAlign: 'center', padding: spacing.sm },
});
