import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, AppState, Linking, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { colors, moduleColor, radius, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Card } from '../../../components/Card';
import { Button } from '../../../components/Button';
import { Chip } from '../../../components/Chip';
import {
  TrackerStatus,
  TripSession,
  askPermissions,
  endTripRequest,
  fetchDriverToday,
  renewTrackerToken,
  startSharing,
  startTripRequest,
  stopSharing,
  trackerAvailable,
  trackerStatus,
} from '../services/driverService';

export const DRIVER_QUERY_KEY = ['driver', 'today'] as const;
const tint = moduleColor('transport');

const END_TEXT: Record<string, string> = {
  REACHED_CAMPUS: 'Reached school — the trip ended by itself.',
  RETURNED_TO_CAMPUS: 'Back at the campus — the trip ended by itself.',
  LAST_STOP: 'Last stop reached — the trip ended by itself.',
  TIMEOUT: 'The trip stopped after 3 hours.',
  DRIVER: 'Trip ended.',
};

const hm = (ms: number) => (ms ? new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—');

function problemText(s: TrackerStatus): string | null {
  switch (s.lastError) {
    case null: case undefined: return null;
    case 'GPS_OFF': return 'Location (GPS) is off. Turn it on from the quick settings.';
    case 'OFFLINE': return `No internet. ${s.queued} positions are saved and will be sent automatically.`;
    case 'LOGIN_EXPIRED': return 'Renewing your login…';
    case 'SERVER_BUSY': return 'The server is busy — trying again.';
    case 'NO_PERMISSION': return 'Location permission is missing.';
    default: return s.lastError;
  }
}

/**
 * Driver area: the bus's driver presses Start trip; the phone shares the bus position (even with
 * the screen off) until the bus reaches school / the last stop — the server ends the trip then —
 * or the driver presses End trip.
 */
export function DriverScreen() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: DRIVER_QUERY_KEY, queryFn: fetchDriverToday });
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [routeId, setRouteId] = useState<string | null>(null);
  const [session, setSession] = useState<TripSession | null>(null);
  const [tracker, setTracker] = useState<TrackerStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const data = q.data;
  const running = data?.runningTrip ?? null;
  const vehicle = useMemo(() => data?.vehicles.find((v) => v.id === (running?.vehicleId ?? vehicleId)) ?? data?.vehicles[0], [data, running, vehicleId]);
  const route = vehicle?.routes.find((r) => r.id === (running?.routeId ?? routeId)) ?? vehicle?.routes[0];
  const chosenSession: TripSession = running?.session ?? session ?? data?.suggestedSession ?? 'MORNING';

  // keep an eye on the phone side: every 3 s while this screen is open
  const poll = useCallback(async () => {
    const s = await trackerStatus();
    setTracker(s);
    if (s.lastError === 'LOGIN_EXPIRED') renewTrackerToken().catch(() => {});
    if (!s.running && (s.status === 'ENDED' || s.status === 'ERROR') && running && s.tripId === running.id) {
      setNotice(s.status === 'ENDED' ? END_TEXT[s.endReason || 'DRIVER'] || 'Trip ended.' : s.lastError);
      qc.invalidateQueries({ queryKey: DRIVER_QUERY_KEY });
    }
  }, [qc, running]);

  useEffect(() => {
    poll();
    const t = setInterval(poll, 3000);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') { poll(); q.refetch(); } });
    return () => { clearInterval(t); sub.remove(); };
  }, [poll]); // eslint-disable-line react-hooks/exhaustive-deps

  const explainPermission = (p: 'denied' | 'blocked') => Alert.alert(
    'Location needed',
    p === 'blocked'
      ? 'Location permission is turned off for SCOMS Staff. Open Settings → Permissions → Location → Allow while using the app (precise).'
      : 'The bus position can only be shared with location permission.',
    p === 'blocked' ? [{ text: 'Cancel', style: 'cancel' }, { text: 'Open Settings', onPress: () => Linking.openSettings() }] : undefined,
  );

  const share = async (tripId: string, everySec: number) => {
    const p = await askPermissions();
    if (p !== 'ok') { explainPermission(p); return false; }
    await startSharing(tripId, everySec, `Bus ${vehicle?.vehicleNumber ?? ''}`.trim());
    return true;
  };

  const onStart = async () => {
    if (!vehicle) return;
    setBusy(true);
    setNotice(null);
    try {
      // permission first: no trip (and no "bus started" alert to parents) unless the phone can share
      const p = await askPermissions();
      if (p !== 'ok') { explainPermission(p); return; }
      const r =await startTripRequest({ vehicleId: vehicle.id, routeId: route?.id, session: chosenSession });
      await share(r.trip.id, r.trackEverySec);
      await qc.invalidateQueries({ queryKey: DRIVER_QUERY_KEY });
      poll();
    } catch (err: any) {
      Alert.alert('Could not start', err?.response?.data?.message || err?.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const onResume = async () => {
    if (!running) return;
    setBusy(true);
    try {
      await share(running.id, data?.trackEverySec ?? 5);
      poll();
    } catch (err: any) {
      Alert.alert('Could not resume', err?.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const onEnd = () => {
    if (!running) return;
    Alert.alert('End this trip?', 'Location sharing stops and parents stop seeing the bus.', [
      { text: 'Keep driving', style: 'cancel' },
      {
        text: 'End trip',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            await endTripRequest(running.id);
            await stopSharing();
            setNotice('Trip ended.');
            await qc.invalidateQueries({ queryKey: DRIVER_QUERY_KEY });
          } catch (err: any) {
            Alert.alert('Could not end the trip', err?.response?.data?.message || 'Check the internet and try again.');
          } finally {
            setBusy(false);
            poll();
          }
        },
      },
    ]);
  };

  if (q.isLoading) return <LoadingView />;
  if (q.isError || !data) return <ErrorView onRetry={q.refetch} />;
  if (!data.isDriver) {
    return <EmptyView icon="directions-bus" title="No bus assigned" message="You are not set as the driver of any bus. The transport office links drivers to buses in the admin portal." />;
  }

  const sharingThis = !!running && !!tracker?.running && tracker.tripId === running.id;
  const problem = tracker && sharingThis ? problemText(tracker) : null;
  const stops = route?.stops ?? [];

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); poll(); }} colors={[tint.solid]} />}>
      {!trackerAvailable && (
        <Card style={[styles.banner, { backgroundColor: colors.warningLight }]}>
          <Text style={styles.bannerText}>Location sharing works in the Android app only.</Text>
        </Card>
      )}
      {notice && (
        <Card style={[styles.banner, { backgroundColor: colors.successLight }]}>
          <Text style={styles.bannerText}>{notice}</Text>
        </Card>
      )}

      <Card style={styles.card}>
        <View style={styles.row}>
          <View style={[styles.busIcon, { backgroundColor: tint.soft }]}><Icon name="directions-bus" size={28} color={tint.solid} /></View>
          <View style={styles.flex}>
            <Text style={styles.title}>{vehicle?.vehicleNumber}</Text>
            <Text style={styles.meta}>{route ? route.routeName : 'No route linked to this bus'}</Text>
          </View>
        </View>

        {!running && data.vehicles.length > 1 && (
          <View style={styles.chips}>
            {data.vehicles.map((v) => <Chip key={v.id} label={v.vehicleNumber} selected={v.id === vehicle?.id} onPress={() => { setVehicleId(v.id); setRouteId(null); }} />)}
          </View>
        )}
        {!running && (vehicle?.routes.length ?? 0) > 1 && (
          <View style={styles.chips}>
            {vehicle!.routes.map((r) => <Chip key={r.id} label={r.routeName} selected={r.id === route?.id} onPress={() => setRouteId(r.id)} />)}
          </View>
        )}
        {!running && (
          <View style={styles.chips}>
            <Chip label="Morning trip" selected={chosenSession === 'MORNING'} onPress={() => setSession('MORNING')} />
            <Chip label="Evening trip" selected={chosenSession === 'EVENING'} onPress={() => setSession('EVENING')} />
          </View>
        )}
      </Card>

      {running ? (
        <Card style={[styles.card, styles.liveCard]}>
          <View style={styles.row}>
            <View style={[styles.dot, { backgroundColor: sharingThis && !problem ? colors.success : colors.warning }]} />
            <Text style={styles.liveTitle}>{running.session === 'MORNING' ? 'Morning' : 'Evening'} trip running</Text>
          </View>
          <Text style={styles.meta}>Started {hm(new Date(running.startedAt).getTime())}</Text>
          {sharingThis ? (
            <Text style={styles.body}>
              Sharing location · last sent {hm(tracker!.lastSentAt)}{tracker!.queued > 1 ? ` · ${tracker!.queued} waiting` : ''}
            </Text>
          ) : (
            <Text style={[styles.body, styles.warnText]}>This phone is not sharing the location for this trip.</Text>
          )}
          {problem && <Text style={[styles.body, styles.warnText]}>{problem}</Text>}
          <Text style={styles.hint}>
            {chosenSession === 'MORNING'
              ? 'The trip stops by itself when the bus reaches school.'
              : 'The trip stops by itself at the last stop or back at the campus.'}
            {' '}You can lock the phone — keep the notification.
          </Text>
          {!sharingThis && trackerAvailable && <Button label="Resume sharing" icon="my-location" onPress={onResume} loading={busy} color={tint.solid} style={styles.bigButton} />}
          <Button label="End trip" icon="stop-circle" variant="danger" onPress={onEnd} loading={busy} style={styles.bigButton} />
        </Card>
      ) : (
        <Card style={styles.card}>
          {!data.campusSet && <Text style={[styles.body, styles.warnText, styles.gapBelow]}>The school has not marked the campus on the map yet, so the trip will not stop by itself — press End trip when you arrive.</Text>}
          <Button label={`Start ${chosenSession === 'MORNING' ? 'morning' : 'evening'} trip`} icon="play-arrow" onPress={onStart} loading={busy} disabled={!trackerAvailable} color={colors.success} style={styles.bigButton} />
          <Text style={styles.hint}>Parents on this route get "Bus started", "Bus near your stop" and "Reached school" alerts. Location is shared only during the trip.</Text>
        </Card>
      )}

      {stops.length > 0 && (
        <Card style={styles.card}>
          <Text style={styles.section}>Stops</Text>
          {stops.map((s) => {
            const time = chosenSession === 'MORNING' ? s.morningTime : s.eveningTime;
            return (
              <View key={s.id} style={styles.stop}>
                <Text style={styles.stopSeq}>{s.seq}</Text>
                <Text style={[styles.body, styles.flex]}>{s.name}</Text>
                {time ? <Text style={styles.meta}>{time}</Text> : null}
              </View>
            );
          })}
        </Card>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  card: { marginBottom: spacing.md },
  liveCard: { borderWidth: 1, borderColor: colors.primarySoft },
  banner: { marginBottom: spacing.md, padding: spacing.md },
  bannerText: { ...typography.body, color: colors.textPrimary },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
  busIcon: { width: 52, height: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  title: { ...typography.h2, color: colors.textPrimary },
  liveTitle: { ...typography.h3, color: colors.textPrimary },
  meta: { ...typography.caption, color: colors.textSecondary, marginTop: 2 },
  body: { ...typography.body, color: colors.textPrimary, marginTop: spacing.xs },
  warnText: { color: '#B45309' },
  gapBelow: { marginBottom: spacing.sm },
  hint: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
  dot: { width: 12, height: 12, borderRadius: 6 },
  bigButton: { marginTop: spacing.md, height: 56 },
  section: { ...typography.overline, color: colors.textSecondary, marginBottom: spacing.sm },
  stop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  stopSeq: { width: 24, height: 24, borderRadius: 12, textAlign: 'center', lineHeight: 24, backgroundColor: tint.soft, color: tint.solid, fontWeight: '700', overflow: 'hidden' },
});
