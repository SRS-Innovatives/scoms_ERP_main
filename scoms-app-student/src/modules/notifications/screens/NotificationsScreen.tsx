import React, { useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { colors, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Card } from '../../../components/Card';
import { fetchNotifications, markNotificationRead, NotificationItem, sendTestPush } from '../services/notificationsService';
import { queryKeys } from '../../../services/api/queryKeys';
import { openLink } from '../push/openLink';
import { useModuleLayout } from '../../../navigation/moduleRegistry';

export function NotificationsScreen() {
  const queryClient = useQueryClient();
  const layout = useModuleLayout();
  const [testing, setTesting] = useState(false);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: queryKeys.notifications,
    queryFn: () => fetchNotifications(30),
  });

  const test = async () => {
    setTesting(true);
    try {
      const r = await sendTestPush();
      Alert.alert('Test notification', r.message);
      refetch();
    } catch (err: any) {
      Alert.alert('Test notification', err?.response?.data?.message || 'Could not send the test. Check the internet and try again.');
    } finally {
      setTesting(false);
    }
  };
  const testButton = (
    <TouchableOpacity onPress={test} disabled={testing} style={styles.testBtn} accessibilityRole="button">
      <Text style={styles.testText}>{testing ? 'Sending…' : 'Send me a test notification'}</Text>
    </TouchableOpacity>
  );

  if (isLoading) return <LoadingView />;
  if (isError) return <ErrorView onRetry={refetch} />;
  if (!data?.length) {
    return (
      <View style={styles.empty}>
        <EmptyView title="No notifications yet" />
        {testButton}
      </View>
    );
  }

  const onPress = async (item: NotificationItem) => {
    if (!item.isRead) {
      await markNotificationRead(item.id).catch(() => {});
      queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll }); // bell badge + recent updates
    }
    // a notification about something with its own screen opens it (same as tapping the push)
    if (item.link && item.link !== '/notifications') openLink(item.link, layout);
  };

  return (
    <FlatList
      contentContainerStyle={styles.content}
      data={data}
      keyExtractor={(item) => item.id}
      ListFooterComponent={testButton}
      renderItem={({ item }) => (
        <TouchableOpacity onPress={() => onPress(item)}>
          <Card style={[styles.card, !item.isRead && styles.unread]}>
            <Text style={styles.title}>{item.title}</Text>
            <Text style={styles.message}>{item.message}</Text>
            <Text style={styles.meta}>{new Date(item.createdAt).toLocaleString()}</Text>
          </Card>
        </TouchableOpacity>
      )}
    />
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.md, backgroundColor: colors.background },
  empty: { flex: 1, backgroundColor: colors.background },
  card: { marginBottom: spacing.sm },
  unread: { borderColor: colors.primary },
  title: { ...typography.h3, color: colors.textPrimary },
  message: { ...typography.body, color: colors.textSecondary, marginTop: spacing.xs },
  meta: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.xs },
  testBtn: { alignSelf: 'center', marginVertical: spacing.md, padding: spacing.sm },
  testText: { ...typography.caption, fontWeight: '700', color: colors.primary },
});
