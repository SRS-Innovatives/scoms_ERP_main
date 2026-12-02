import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { WebView, WebViewNavigation } from 'react-native-webview';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { colors, spacing, typography } from '../../../constants/theme';

/**
 * PhonePe / Paytm payment page inside the app (a full-screen panel, not a Modal — so the Fees
 * screen's screenshot protection covers it). The gateway sends the payer back to SCOMS
 * (/api/v1/payments/return/… → /api/v1/payments/done/…); when the done page is reached the panel
 * closes and the Fees screen asks the server how the payment went (the server asks the gateway).
 * Links to UPI apps (upi://, intent://, phonepe://, paytmmp://, tez:// …) are handed to the phone.
 */
const DONE = /\/api\/v1\/payments\/done\//;

/** intent://pay?…#Intent;scheme=upi;package=…;end → upi://pay?… (what Linking can open) */
export const appLinkOf = (url: string): string => {
  if (!url.startsWith('intent://')) return url;
  const scheme = /#Intent;.*?scheme=([^;]+);/.exec(url)?.[1];
  const rest = url.slice('intent://'.length).split('#Intent;')[0];
  return scheme ? `${scheme}://${rest}` : url;
};

interface Props {
  url: string;
  title: string;
  onFinished: () => void; // reached SCOMS's result page
  onCancel: () => void; // the payer closed the panel
}

export function PaymentWebPanel({ url, title, onFinished, onCancel }: Props) {
  const web = useRef<WebView>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [loading, setLoading] = useState(true);
  const done = useRef(false);

  const finish = () => {
    if (done.current) return;
    done.current = true;
    onFinished();
  };

  const askClose = () => {
    Alert.alert('Leave the payment?', 'If you have already paid, the receipt still comes through automatically.', [
      { text: 'Stay', style: 'cancel' },
      { text: 'Leave', style: 'destructive', onPress: () => { done.current = true; onCancel(); } },
    ]);
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack) web.current?.goBack();
      else askClose();
      return true;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canGoBack]);

  const onRequest = (req: { url: string }) => {
    const u = req.url;
    if (DONE.test(u)) { finish(); return false; }
    if (/^https?:\/\//i.test(u) || u.startsWith('about:')) return true;
    // a UPI / wallet app: hand it to the phone
    Linking.openURL(appLinkOf(u)).catch(() => Alert.alert('No app found', 'Install a UPI app (GPay, PhonePe, Paytm, BHIM …) or choose another way to pay on this page.'));
    return false;
  };

  const onNav = (s: WebViewNavigation) => {
    setCanGoBack(s.canGoBack);
    if (DONE.test(s.url)) finish();
  };

  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <Icon name="lock" size={18} color={colors.success} />
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        <TouchableOpacity onPress={askClose} accessibilityLabel="Close payment" hitSlop={12}>
          <Icon name="close" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
      </View>
      <WebView
        ref={web}
        source={{ uri: url }}
        onShouldStartLoadWithRequest={onRequest}
        onNavigationStateChange={onNav}
        onLoadEnd={() => setLoading(false)}
        setSupportMultipleWindows={false}
        javaScriptEnabled
        domStorageEnabled
        originWhitelist={['*']}
        style={styles.web}
      />
      {loading ? <View style={styles.loading}><ActivityIndicator size="large" color={colors.primary} /></View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.background, zIndex: 20 },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, backgroundColor: colors.surface },
  title: { ...typography.h3, color: colors.textPrimary, flex: 1 },
  web: { flex: 1 },
  loading: { position: 'absolute', top: 60, left: 0, right: 0, alignItems: 'center' },
});
