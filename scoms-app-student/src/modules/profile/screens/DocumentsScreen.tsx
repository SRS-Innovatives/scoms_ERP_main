import React, { useMemo, useState } from 'react';
import { Alert, FlatList, Linking, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useQuery } from '@tanstack/react-query';
import { colors, moduleColors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { queryKeys } from '../../../services/api/queryKeys';
import { MyDocument, fetchMyDocuments } from '../services/recordsService';

const tint = moduleColors.documents;
const TYPE_LABEL: Record<string, string> = {
  BIRTH_CERTIFICATE: 'Birth certificate',
  TRANSFER_CERTIFICATE: 'Transfer certificate',
  MARKSHEET: 'Marksheet',
  ID_PROOF: 'ID proof',
  ADDRESS_PROOF: 'Address proof',
  MEDICAL_RECORD: 'Medical record',
  OTHER: 'Other',
};
const label = (t: string) => TYPE_LABEL[t] ?? t;
const iconFor = (mime: string | null) => (mime?.startsWith('image/') ? 'image' : mime === 'application/pdf' ? 'picture-as-pdf' : 'description');
const added = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** Documents the school keeps on the student's record — view only, never editable here. */
export function DocumentsScreen() {
  const q = useQuery({ queryKey: queryKeys.documents, queryFn: fetchMyDocuments });
  const [type, setType] = useState<string | null>(null);

  const types = useMemo(() => [...new Set((q.data ?? []).map((d) => d.documentType))], [q.data]);
  const list = useMemo(() => (q.data ?? []).filter((d) => !type || d.documentType === type), [q.data, type]);

  const open = (d: MyDocument) => {
    if (!d.fileUrl) return Alert.alert('Not available', 'This document has no file attached.');
    return Linking.openURL(d.fileUrl).catch(() => Alert.alert("Can't open", 'No app on this phone can open this file.'));
  };

  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.content}
      data={list}
      keyExtractor={(d) => d.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListHeaderComponent={
        types.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chips} contentContainerStyle={styles.chipsRow}>
            {[null, ...types].map((t) => {
              const on = type === t;
              return (
                <TouchableOpacity key={t ?? 'all'} onPress={() => setType(t)} style={[styles.chip, on && styles.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{t ? label(t) : 'All'}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        ) : undefined
      }
      ListEmptyComponent={<EmptyView title="No documents" message="Documents the school uploads to this record will appear here." />}
      renderItem={({ item }) => (
        <TouchableOpacity onPress={() => open(item)} activeOpacity={0.85} style={styles.card} accessibilityRole="button" accessibilityLabel={`Open ${item.title}`}>
          <View style={[styles.iconBox, { backgroundColor: tint.soft }]}>
            <Icon name={iconFor(item.mimeType)} size={24} color={tint.solid} />
          </View>
          <View style={styles.body}>
            <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
            <Text style={styles.sub} numberOfLines={1}>{label(item.documentType)} · added {added(item.uploadedAt)}</Text>
          </View>
          <Icon name="open-in-new" size={20} color={colors.textSecondary} />
        </TouchableOpacity>
      )}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  chips: { marginBottom: spacing.sm, flexGrow: 0 },
  chipsRow: { paddingRight: spacing.md },
  chip: { paddingHorizontal: spacing.md, paddingVertical: 7, borderRadius: radius.full, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, marginRight: spacing.sm },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { ...typography.caption, fontWeight: '700', color: colors.textSecondary },
  chipTextOn: { color: '#fff' },
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  iconBox: { width: 46, height: 46, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  body: { flex: 1, marginRight: spacing.sm },
  title: { ...typography.body, fontWeight: '700', color: colors.textPrimary },
  sub: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
});
