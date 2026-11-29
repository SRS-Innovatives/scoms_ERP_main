import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { colors, radius, spacing, typography } from '../../../constants/theme';
import { OLD_WAITING_MS, QueuedAttendance } from './offlineAttendance';
import { useOfflineAttendanceQueue } from './useOfflineAttendance';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

const STATE: Record<QueuedAttendance['state'], { icon: string; color: string; label: string }> = {
  WAITING: { icon: 'cloud-upload', color: '#B45309', label: 'Waiting to send' },
  SENT: { icon: 'cloud-done', color: colors.success, label: 'Sent' },
  CONFLICT: { icon: 'block', color: colors.danger, label: 'Not sent — already taken' },
  FAILED: { icon: 'error-outline', color: colors.danger, label: 'Not sent' },
};

/**
 * The attendance saved on this phone: waiting ones (with "Send now"), sent today, and the ones the server
 * refused (already taken / locked) until the teacher dismisses them. Renders nothing when the list is empty.
 */
export function OfflineQueuePanel() {
  const { list, waiting, oldest, sendNow, remove } = useOfflineAttendanceQueue();
  const [sending, setSending] = useState(false);
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => b.takenAt.localeCompare(a.takenAt));
  const old = oldest && Date.now() - new Date(oldest).getTime() > OLD_WAITING_MS;
  return (
    <View style={styles.box}>
      <View style={styles.head}>
        <Text style={styles.title}>{waiting ? `${waiting} attendance waiting to send` : 'Attendance saved on this phone'}</Text>
        {waiting ? (
          <TouchableOpacity
            onPress={async () => { setSending(true); try { await sendNow(); } finally { setSending(false); } }}
            style={styles.sendBtn}
            accessibilityRole="button"
            disabled={sending}
          >
            {sending ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.sendText}>Send now</Text>}
          </TouchableOpacity>
        ) : null}
      </View>
      {old ? <Text style={styles.warn}>Some attendance has been waiting for more than 2 days. Connect to the internet (Wi-Fi or mobile data) and press Send now.</Text> : null}
      {sorted.map((q) => {
        const st = STATE[q.state];
        return (
          <View key={q.clientRef} style={styles.row}>
            <Icon name={st.icon} size={20} color={st.color} />
            <View style={styles.flex}>
              <Text style={styles.cls} numberOfLines={1}>{q.classTitle} · {q.subjectName}</Text>
              <Text style={styles.meta}>
                Taken {when(q.takenAt)} · {q.counts.present} P / {q.counts.absent} A{q.counts.onDuty ? ` / ${q.counts.onDuty} OD` : ''}
              </Text>
              <Text style={[styles.meta, { color: st.color }]}>
                {st.label}{q.state === 'SENT' && q.sentAt ? ` ${when(q.sentAt)}` : ''}{q.state !== 'SENT' && q.message ? ` — ${q.message}` : ''}
              </Text>
              {q.skipped?.length ? <Text style={styles.meta}>Left out (no longer in the class): {q.skipped.join(', ')}</Text> : null}
              {q.absenceAlerts === 'SKIPPED_LATE' ? <Text style={styles.meta}>Sent a day later, so parents were not sent absence alerts.</Text> : null}
            </View>
            {q.state === 'CONFLICT' || q.state === 'FAILED' ? (
              <TouchableOpacity onPress={() => remove(q.clientRef)} accessibilityRole="button" accessibilityLabel="Dismiss" hitSlop={10}>
                <Icon name="close" size={20} color={colors.textSecondary} />
              </TouchableOpacity>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.md, borderWidth: 1, borderColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.xs },
  title: { ...typography.body, fontWeight: '700', color: colors.textPrimary, flex: 1 },
  sendBtn: { backgroundColor: colors.primary, borderRadius: radius.full, paddingHorizontal: spacing.md, paddingVertical: 6, minWidth: 90, alignItems: 'center' },
  sendText: { ...typography.caption, color: '#fff', fontWeight: '800' },
  warn: { ...typography.caption, color: colors.danger, marginBottom: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  flex: { flex: 1 },
  cls: { ...typography.body, fontWeight: '600', color: colors.textPrimary },
  meta: { ...typography.caption, color: colors.textSecondary, marginTop: 1 },
});
