import React, { useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Linking, Platform, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColor, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Button } from '../../../components/Button';
import { TextField } from '../../../components/TextField';
import { Chip } from '../../../components/Chip';
import { queryKeys } from '../../../services/api/queryKeys';
import { parseDayMonthYear } from '../../../utils/dates';
import {
  PUBLICATION_TYPES,
  Publication,
  PublicationInput,
  PublicationType,
  createPublication,
  deletePublication,
  fetchPublications,
  linkFor,
  updatePublication,
} from '../services/researchService';

const tint = moduleColor('research');
const typeInfo = (t: string) => PUBLICATION_TYPES.find((x) => x.value === t) ?? PUBLICATION_TYPES[0];
/** Stored as midnight UTC; show the calendar day itself (not shifted by the phone's time zone). */
const dmy = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
};
const monthYear = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });

function PublicationForm({ existing, onDone }: { existing: Publication | null; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(existing?.title ?? '');
  const [type, setType] = useState<PublicationType>((existing?.publicationType as PublicationType) ?? 'JOURNAL');
  const [venue, setVenue] = useState(existing?.journalName ?? '');
  const [dateText, setDateText] = useState(existing ? dmy(existing.publicationDate) : '');
  const [link, setLink] = useState(existing?.doiOrLink ?? '');
  const [coAuthors, setCoAuthors] = useState(existing?.coAuthors ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');

  const parsed = dateText.trim() ? parseDayMonthYear(dateText, { allowFuture: true }) : null;
  const dateError = parsed && 'error' in parsed ? parsed.error : undefined;
  const day = parsed && 'day' in parsed ? parsed.day : null;
  const unsafeLink = /^\s*(javascript|data|file|vbscript|intent|content|blob):/i.test(link);

  const save = useMutation({
    mutationFn: () => {
      const input: PublicationInput = {
        title: title.trim(),
        publicationType: type,
        journalName: venue.trim() || null,
        publicationDate: day as string,
        doiOrLink: link.trim() || null,
        coAuthors: coAuthors.trim() || null,
        description: description.trim() || null,
      };
      return existing ? updatePublication(existing.id, input) : createPublication(input);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.research });
      onDone();
    },
    onError: (err: any) => Alert.alert('Not saved', err?.response?.data?.message || 'Could not save the publication. Please try again.'),
  });

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <TextField label="Title" icon="article" value={title} onChangeText={setTitle} maxLength={300} multiline />
        <Text style={styles.label}>Type</Text>
        <View style={styles.chips}>
          {PUBLICATION_TYPES.map((t) => (
            <Chip key={t.value} label={t.label} selected={type === t.value} onPress={() => setType(t.value)} style={styles.chip} />
          ))}
        </View>
        <TextField label={typeInfo(type).venueLabel} icon="menu-book" value={venue} onChangeText={setVenue} maxLength={200} />
        <TextField label="Date (DD-MM-YYYY)" icon="event" value={dateText} onChangeText={setDateText} keyboardType="numbers-and-punctuation" placeholder="14-08-2026" maxLength={10} error={dateError} />
        <TextField label="DOI, web link or patent number" icon="link" value={link} onChangeText={setLink} autoCapitalize="none" autoCorrect={false} maxLength={300} error={unsafeLink ? 'Use a web address (https://…), a DOI or a patent number' : undefined} />
        <TextField label="Co-authors (optional)" icon="group" value={coAuthors} onChangeText={setCoAuthors} maxLength={300} />
        <TextField label="Summary (optional)" icon="notes" value={description} onChangeText={setDescription} multiline maxLength={1000} />
        <Button label={existing ? 'Save changes' : 'Add publication'} icon="check" onPress={() => save.mutate()} loading={save.isPending} disabled={!title.trim() || !day || unsafeLink} />
        <Button label="Cancel" variant="secondary" onPress={onDone} style={styles.gapTop} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** My own publications, patents, conference papers and book chapters. Teachers and HODs. */
export function ResearchScreen() {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: queryKeys.research, queryFn: fetchPublications });
  const [editing, setEditing] = useState<Publication | 'new' | null>(null);

  const remove = useMutation({
    mutationFn: deletePublication,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.research }),
    onError: (err: any) => Alert.alert('Not deleted', err?.response?.data?.message || 'Could not delete the publication.'),
  });
  const confirmDelete = (p: Publication) =>
    Alert.alert('Delete this publication?', `“${p.title}” will be removed from your record.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => remove.mutate(p.id) },
    ]);
  const openLink = (p: Publication) => {
    const url = linkFor(p.doiOrLink);
    if (url) Linking.openURL(url).catch(() => Alert.alert("Can't open", 'No app on this phone can open this link.'));
  };

  if (editing) return <PublicationForm existing={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />;
  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.list}
      data={q.data}
      keyExtractor={(p) => p.id}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} colors={[tint.solid]} />}
      ListHeaderComponent={<Button label="Add publication" icon="add-circle-outline" onPress={() => setEditing('new')} style={styles.addBtn} />}
      ListEmptyComponent={<EmptyView icon="science" title="No publications yet" message="Add your papers, patents and conference talks to keep one record." />}
      renderItem={({ item }) => {
        const t = typeInfo(item.publicationType);
        const url = linkFor(item.doiOrLink);
        return (
          <View style={styles.card}>
            <View style={styles.cardTop}>
              <View style={[styles.typeChip, { backgroundColor: tint.soft }]}>
                <Text style={[styles.typeText, { color: tint.solid }]}>{t.label}</Text>
              </View>
              <Text style={styles.date}>{monthYear(item.publicationDate)}</Text>
            </View>
            <Text style={styles.title}>{item.title}</Text>
            {item.journalName ? <Text style={styles.venue}>{item.journalName}</Text> : null}
            {item.coAuthors ? <Text style={styles.sub}>With {item.coAuthors}</Text> : null}
            {item.doiOrLink && !url ? <Text style={styles.sub}>{item.doiOrLink}</Text> : null}
            {item.description ? <Text style={styles.desc} numberOfLines={3}>{item.description}</Text> : null}
            <View style={styles.actions}>
              {url ? (
                <TouchableOpacity onPress={() => openLink(item)} style={styles.action} accessibilityRole="button" accessibilityLabel={`Open link for ${item.title}`}>
                  <Icon name="open-in-new" size={18} color={colors.primary} />
                  <Text style={styles.actionText}>Open link</Text>
                </TouchableOpacity>
              ) : <View />}
              <View style={styles.actionGroup}>
                <TouchableOpacity onPress={() => setEditing(item)} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={`Edit ${item.title}`}>
                  <Icon name="edit" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => confirmDelete(item)} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={`Delete ${item.title}`}>
                  <Icon name="delete-outline" size={22} color={colors.danger} />
                </TouchableOpacity>
              </View>
            </View>
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  list: { padding: spacing.md, paddingBottom: spacing.xl, flexGrow: 1 },
  addBtn: { marginBottom: spacing.md },
  form: { padding: spacing.md, paddingBottom: spacing.xl },
  gapTop: { marginTop: spacing.sm },
  label: { ...typography.caption, fontWeight: '700', color: colors.textSecondary, marginBottom: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.md },
  chip: { marginRight: spacing.sm, marginBottom: spacing.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  typeChip: { borderRadius: radius.sm, paddingHorizontal: 9, paddingVertical: 3 },
  typeText: { ...typography.caption, fontWeight: '800' },
  date: { ...typography.caption, color: colors.textSecondary },
  title: { ...typography.body, fontWeight: '800', color: colors.textPrimary, marginTop: spacing.sm },
  venue: { ...typography.caption, fontWeight: '700', color: tint.solid, marginTop: 2 },
  sub: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  desc: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.xs, lineHeight: 18 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.sm },
  action: { flexDirection: 'row', alignItems: 'center' },
  actionText: { ...typography.caption, fontWeight: '800', color: colors.primary, marginLeft: 4 },
  actionGroup: { flexDirection: 'row' },
  iconBtn: { padding: spacing.xs + 2, marginLeft: spacing.xs },
});
