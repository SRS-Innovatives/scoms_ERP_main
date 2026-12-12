import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, spacing } from '../../../constants/theme';

/**
 * The meeting inside the app — the platform's own Jitsi server (shared/meetings/videoProvider.js). `url`
 * already carries this parent's one-time pass for this room. Full screen; Leave closes it.
 * Camera / microphone: asked by MeetingsScreen before this opens; the WebView then grants them to the call.
 */
export function MeetingRoomModal({ url, title, onClose }: { url: string; title: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.wrap, { paddingTop: insets.top }]}>
        <View style={styles.bar}>
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          <Pressable onPress={onClose} style={styles.leave} accessibilityRole="button" accessibilityLabel="Leave the meeting">
            <Icon name="call-end" size={18} color="#fff" />
            <Text style={styles.leaveText}>Leave</Text>
          </Pressable>
        </View>
        <WebView
          source={{ uri: url }}
          style={styles.web}
          javaScriptEnabled
          domStorageEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          mediaCapturePermissionGrantType="grant"
          // the call's own "leave" sends the page to the server's close page — close the room then
          onShouldStartLoadWithRequest={(req) => {
            if (/\/static\/close(3)?\.html/.test(req.url)) { onClose(); return false; }
            return true;
          }}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#0F172A' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  title: { color: '#fff', fontWeight: '700', fontSize: 15, flex: 1, marginRight: spacing.sm },
  leave: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.danger, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  leaveText: { color: '#fff', fontWeight: '800' },
  web: { flex: 1, backgroundColor: '#0F172A' },
});
