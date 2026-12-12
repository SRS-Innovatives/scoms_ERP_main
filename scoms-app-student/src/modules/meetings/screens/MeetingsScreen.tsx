import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, PermissionsAndroid, Platform, Pressable, RefreshControl, SectionList, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useQuery } from '@tanstack/react-query';
import { colors, moduleColors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { queryKeys } from '../../../services/api/queryKeys';
import { fetchMeetings, joinMeeting, joinOpen, Meeting } from '../services/meetingsService';
import { MeetingRoomModal } from '../components/MeetingRoomModal';

/** camera + microphone for a call inside the app — false = the parent said no (they can still listen) */
const askCallPermissions = async () => {
  if (Platform.OS !== 'android') return true;
  const r = await PermissionsAndroid.requestMultiple([PermissionsAndroid.PERMISSIONS.CAMERA, PermissionsAndroid.PERMISSIONS.RECORD_AUDIO]);
  return Object.values(r).every((v) => v === PermissionsAndroid.RESULTS.GRANTED);
};

const tint = moduleColors.online_meetings ?? moduleColors.ptm;
const when = (d: string) => new Date(d).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const STATE: Record<Meeting['state'], { label: string; color: string; bg: string }> = {
  LIVE: { label: 'Happening now', color: colors.success, bg: colors.successLight },
  UPCOMING: { label: 'Upcoming', color: colors.primary, bg: colors.primaryLight },
  CANCELLED: { label: 'Cancelled', color: colors.danger, bg: colors.dangerLight },
  ENDED: { label: 'Ended', color: colors.textSecondary, bg: colors.surfaceMuted },
};

/**
 * Online Meetings (parent) — video meetings with the teachers, every child together: whole-class meetings
 * and one-parent meetings. Join opens the meeting (Jitsi / Google Meet / Zoom) in the phone's browser or app;
 * it works from 10 minutes before the start.
 */
export function MeetingsScreen() {
  const { data, isLoading, isError, refetch, isRefetching } = useQuery({ queryKey: queryKeys.meetings, queryFn: fetchMeetings, staleTime: 60_000 });
  const [joining, setJoining] = useState<string | null>(null);
  const [room, setRoom] = useState<{ url: string; title: string } | null>(null);
  const [, setTick] = useState(0);
  // Join buttons switch on by themselves as the time comes
  useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);

  if (isLoading) return <LoadingView />;
  if (isError || !data) return <ErrorView onRetry={refetch} />;

  const join = async (m: Meeting) => {
    setJoining(m.id);
    try {
      const { url, mode } = await joinMeeting(m.id);
      if (mode === 'EMBED') {
        // own Jitsi server: the call opens inside the app
        if (!(await askCallPermissions())) Alert.alert('Camera / microphone off', 'You can still see and hear the meeting. Allow them in phone Settings to talk.');
        setRoom({ url, title: m.title });
      } else {
        await Linking.openURL(url);
      }
    } catch (err: any) {
      Alert.alert('Not yet', err?.response?.data?.message || 'Could not open the meeting. Please try again.');
    } finally {
      setJoining(null);
    }
  };

  const sections = [
    { title: 'Upcoming', data: data.upcoming, past: false },
    ...(data.past.length ? [{ title: 'Past', data: data.past, past: true }] : []),
  ];

  return (
    <>
    {room ? <MeetingRoomModal url={room.url} title={room.title} onClose={() => { setRoom(null); refetch(); }} /> : null}
    <SectionList
      style={styles.container}
      contentContainerStyle={styles.content}
      sections={sections}
      keyExtractor={(m) => m.id}
      stickySectionHeadersEnabled={false}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { refetch(); }} colors={[tint.solid]} />}
      ListHeaderComponent={
        <View style={[styles.hero, { backgroundColor: tint.solid }]}>
          <Icon name="videocam" size={28} color="#fff" />
          <Text style={styles.heroTitle}>Online Meetings</Text>
          <Text style={styles.heroText}>Video meetings with your child's teachers. Join opens 10 minutes before the start.</Text>
        </View>
      }
      renderSectionHeader={({ section }) => <Text style={styles.section}>{section.title.toUpperCase()}</Text>}
      renderSectionFooter={({ section }) => (section.data.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>No meetings planned. You'll get a notification when a teacher schedules one.</Text>
        </View>
      ) : null)}
      renderItem={({ item: m, section }) => {
        const st = STATE[m.state];
        const open = joinOpen(m);
        return (
          <View style={[styles.card, section.past && styles.cardPast]}>
            <View style={styles.cardTop}>
              <View style={[styles.kind, { backgroundColor: tint.soft }]}>
                <Icon name={m.kind === 'CLASS' ? 'groups' : 'person'} size={20} color={tint.solid} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.title} numberOfLines={2}>{m.title}</Text>
                <Text style={styles.meta}>{when(m.scheduledAt)} · {m.durationMins} min</Text>
              </View>
              <View style={[styles.state, { backgroundColor: st.bg }]}><Text style={[styles.stateText, { color: st.color }]}>{st.label}</Text></View>
            </View>
            <Text style={styles.meta}>
              {m.kind === 'CLASS' ? `Class meeting · ${m.class.name}` : `About ${m.student?.name ?? 'your child'}`}
              {m.host ? ` · with ${m.host.name}` : ''}
              {m.forChildren?.length ? ` · for ${m.forChildren.join(' & ')}` : ''}
            </Text>
            {m.agenda ? <Text style={styles.agenda} numberOfLines={3}>{m.agenda}</Text> : null}
            {m.state === 'CANCELLED' ? <Text style={styles.cancelled}>Cancelled{m.cancelReason ? ` — ${m.cancelReason}` : ''}</Text> : null}
            {m.youJoined ? <Text style={styles.joined}>✓ You joined</Text> : null}
            {!section.past && m.state !== 'CANCELLED' ? (
              <Pressable
                onPress={() => join(m)}
                disabled={!open || joining === m.id}
                style={[styles.joinBtn, { backgroundColor: open ? colors.success : colors.disabled }]}
                accessibilityRole="button"
                accessibilityState={{ disabled: !open }}
              >
                {joining === m.id ? <ActivityIndicator color="#fff" /> : <Icon name="videocam" size={20} color="#fff" />}
                <Text style={styles.joinText}>{open ? 'Join now' : 'Join opens 10 min before'}</Text>
              </Pressable>
            ) : null}
          </View>
        );
      }}
    />
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  flex: { flex: 1, marginLeft: spacing.sm },
  hero: { borderRadius: radius.xl, padding: spacing.md, marginBottom: spacing.md, ...shadow(2) },
  heroTitle: { ...typography.h2, color: '#fff', marginTop: spacing.xs },
  heroText: { ...typography.caption, color: colors.textOnDarkMuted, marginTop: 2 },
  section: { ...typography.overline, color: colors.textSecondary, marginTop: spacing.sm, marginBottom: spacing.sm, marginLeft: spacing.xs },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm + 4, ...shadow(1) },
  cardPast: { opacity: 0.8 },
  cardTop: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs },
  kind: { width: 38, height: 38, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  title: { ...typography.h3, color: colors.textPrimary },
  meta: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  agenda: { ...typography.body, color: colors.textSecondary, marginTop: spacing.xs },
  state: { borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: 3, marginLeft: spacing.xs },
  stateText: { fontSize: 10, fontWeight: '800' },
  cancelled: { ...typography.caption, color: colors.danger, fontWeight: '700', marginTop: spacing.xs },
  joined: { ...typography.caption, color: colors.success, fontWeight: '700', marginTop: spacing.xs },
  joinBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, minHeight: 46, borderRadius: radius.md, marginTop: spacing.sm },
  joinText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  empty: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, ...shadow(1) },
  emptyText: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
});
