import React, { useEffect, useMemo, useState } from 'react';
import { Alert, AppState, BackHandler, FlatList, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, moduleColors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Avatar } from '../../../components/Avatar';
import { useAuth } from '../../../store/AuthContext';
import { queryKeys } from '../../../services/api/queryKeys';
import { clock, daysFromToday, shortDate, timeAgo } from '../../../utils/dates';
import { ChatMessage, ChatTeacher, fetchChatTeachers, fetchConversation, sendChatMessage } from '../services/messagesService';

const tint = moduleColors.messages;
const MAX = 2000;
const dayHeading = (iso: string) => {
  const d = daysFromToday(iso);
  return d === 0 ? 'Today' : d === -1 ? 'Yesterday' : shortDate(iso);
};

function Conversation({ teacher, onBack }: { teacher: ChatTeacher; onBack: () => void }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const key = useMemo(() => [...queryKeys.messages, 'conversation', teacher.userId], [teacher.userId]);
  // Full thread once; then poll every 15 s for messages AFTER the newest one we have (a few rows,
  // not the last 200), only while the app is in the foreground.
  const q = useQuery({ queryKey: key, queryFn: () => fetchConversation(teacher.userId), staleTime: Infinity });
  const loaded = q.isSuccess;
  useEffect(() => {
    if (!loaded) return undefined;
    const timer = setInterval(async () => {
      if (AppState.currentState !== 'active') return;
      const current = queryClient.getQueryData<ChatMessage[]>(key) ?? [];
      const newest = current[current.length - 1]?.createdAt;
      try {
        const fresh = await fetchConversation(teacher.userId, newest);
        if (fresh.length) {
          queryClient.setQueryData<ChatMessage[]>(key, (old) => {
            const seen = new Set((old ?? []).map((m) => m.id));
            return [...(old ?? []), ...fresh.filter((m) => !seen.has(m.id))];
          });
        }
      } catch {
        // keep what we have; the next tick retries
      }
    }, 15_000);
    return () => clearInterval(timer);
  }, [loaded, teacher.userId, key, queryClient]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  const send = useMutation({
    mutationFn: (content: string) => sendChatMessage(teacher.userId, content),
    onSuccess: (msg) => {
      queryClient.setQueryData<ChatMessage[]>(key, (old) => [...(old ?? []), msg]);
      queryClient.invalidateQueries({ queryKey: [...queryKeys.messages, 'teachers'] });
    },
    onError: (err: any, content) => {
      setText(content); // give the text back so nothing typed is lost
      Alert.alert('Not sent', err?.response?.data?.message || 'Could not send the message.');
    },
  });

  const onSend = () => {
    const content = text.trim();
    if (!content || send.isPending) return;
    setText('');
    send.mutate(content);
  };

  // newest first for the inverted list, with a day heading when the day changes
  const items = useMemo(() => {
    const msgs = q.data ?? [];
    const out: ({ kind: 'msg'; m: ChatMessage } | { kind: 'day'; id: string; label: string })[] = [];
    msgs.forEach((m, i) => {
      const prev = msgs[i - 1];
      if (!prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString()) {
        out.push({ kind: 'day', id: `day-${m.id}`, label: dayHeading(m.createdAt) });
      }
      out.push({ kind: 'msg', m });
    });
    return out.reverse();
  }, [q.data]);

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <View style={styles.chatHeader}>
        <TouchableOpacity onPress={onBack} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Back to teachers" hitSlop={8}>
          <Icon name="arrow-back" size={22} color={colors.primary} />
        </TouchableOpacity>
        <Avatar name={teacher.name} size={38} />
        <View style={styles.flex}>
          <Text style={styles.name} numberOfLines={1}>{teacher.name}</Text>
          <Text style={styles.meta} numberOfLines={1}>{[teacher.subject, teacher.designation].filter(Boolean).join(' · ')}</Text>
        </View>
      </View>

      {q.isLoading ? (
        <LoadingView />
      ) : q.isError ? (
        <ErrorView onRetry={q.refetch} />
      ) : (
        <FlatList
          inverted
          style={styles.flex1}
          contentContainerStyle={styles.thread}
          data={items}
          keyExtractor={(it) => (it.kind === 'day' ? it.id : it.m.id)}
          ListEmptyComponent={<Text style={styles.startHint}>Say hello — {teacher.name.split(' ')[0]} will get a notification.</Text>}
          renderItem={({ item }) => {
            if (item.kind === 'day') return <Text style={styles.day}>{item.label}</Text>;
            const mine = item.m.senderId === user?.id;
            return (
              <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
                <Text style={[styles.bubbleText, mine && styles.onTint]}>{item.m.content}</Text>
                <Text style={[styles.bubbleTime, mine && styles.onTintMuted]}>{clock(item.m.createdAt)}</Text>
              </View>
            );
          }}
        />
      )}

      <View style={styles.composer}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Write a message…"
          placeholderTextColor={colors.textSecondary}
          style={styles.input}
          multiline
          maxLength={MAX}
        />
        <TouchableOpacity
          onPress={onSend}
          disabled={!text.trim() || send.isPending}
          style={[styles.sendBtn, (!text.trim() || send.isPending) && styles.sendOff]}
          accessibilityRole="button"
          accessibilityLabel="Send"
        >
          <Icon name="send" size={20} color="#fff" />
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

/** Chat with the teachers of my class. */
export function MessagesScreen() {
  const [open, setOpen] = useState<ChatTeacher | null>(null);
  const q = useQuery({ queryKey: [...queryKeys.messages, 'teachers'], queryFn: fetchChatTeachers, refetchInterval: open ? false : 120_000 });

  const list = useMemo(
    () =>
      [...(q.data ?? [])].sort((a, b) => {
        const ta = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : 0;
        const tb = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : 0;
        return tb - ta || a.name.localeCompare(b.name);
      }),
    [q.data],
  );

  if (open) return <Conversation teacher={open} onBack={() => setOpen(null)} />;
  if (q.isLoading) return <LoadingView />;
  if (q.isError) return <ErrorView onRetry={q.refetch} />;
  if (!q.data?.length) return <EmptyView title="No teachers to message" message="You can message the teachers of your class once the timetable is set up." />;

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.list}
      data={list}
      keyExtractor={(t) => t.userId}
      refreshing={q.isRefetching}
      onRefresh={() => { q.refetch(); }}
      renderItem={({ item }) => (
        <TouchableOpacity style={styles.chatRow} onPress={() => setOpen(item)} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={`Chat with ${item.name}`}>
          <Avatar name={item.name} size={46} />
          <View style={styles.flex}>
            <View style={styles.chatTop}>
              <Text style={styles.chatName} numberOfLines={1}>{item.name}</Text>
              {item.lastMessage ? <Text style={styles.chatTime}>{timeAgo(item.lastMessage.createdAt)}</Text> : null}
            </View>
            <Text style={styles.chatSubject} numberOfLines={1}>{item.subject}</Text>
            <Text style={styles.chatPreview} numberOfLines={1}>
              {item.lastMessage ? `${item.lastMessage.fromMe ? 'You: ' : ''}${item.lastMessage.content}` : 'No messages yet — tap to start'}
            </Text>
          </View>
        </TouchableOpacity>
      )}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  flex1: { flex: 1 },
  list: { padding: spacing.md, paddingBottom: spacing.xl },
  chatRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, marginBottom: spacing.sm, ...shadow(1) },
  chatTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginLeft: spacing.md },
  chatName: { ...typography.body, fontWeight: '700', color: colors.textPrimary, flex: 1 },
  chatTime: { ...typography.caption, color: colors.textSecondary, marginLeft: spacing.sm },
  chatSubject: { ...typography.caption, color: tint.solid, fontWeight: '700', marginLeft: spacing.md },
  chatPreview: { ...typography.caption, color: colors.textSecondary, marginLeft: spacing.md, marginTop: 1 },
  chatHeader: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  backBtn: { marginRight: spacing.sm, padding: 4 },
  name: { ...typography.body, fontWeight: '700', color: colors.textPrimary, marginLeft: spacing.sm },
  meta: { ...typography.caption, color: colors.textSecondary, marginLeft: spacing.sm },
  thread: { padding: spacing.md },
  startHint: { ...typography.body, color: colors.textSecondary, textAlign: 'center', padding: spacing.xl, transform: [{ scaleY: -1 }] },
  day: { ...typography.caption, fontWeight: '700', color: colors.textSecondary, alignSelf: 'center', marginVertical: spacing.sm },
  bubble: { maxWidth: '82%', borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, marginBottom: spacing.xs + 2 },
  bubbleMine: { alignSelf: 'flex-end', backgroundColor: tint.solid, borderBottomRightRadius: 4 },
  bubbleTheirs: { alignSelf: 'flex-start', backgroundColor: colors.surface, borderBottomLeftRadius: 4, ...shadow(1) },
  bubbleText: { ...typography.body, color: colors.textPrimary },
  bubbleTime: { ...typography.caption, fontSize: 10, color: colors.textSecondary, alignSelf: 'flex-end', marginTop: 2 },
  onTint: { color: '#fff' },
  onTintMuted: { color: 'rgba(255,255,255,0.75)' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', padding: spacing.sm, backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  input: { flex: 1, maxHeight: 110, ...typography.body, color: colors.textPrimary, backgroundColor: colors.surfaceMuted, borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  sendBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: tint.solid, alignItems: 'center', justifyContent: 'center', marginLeft: spacing.sm },
  sendOff: { opacity: 0.4 },
});
