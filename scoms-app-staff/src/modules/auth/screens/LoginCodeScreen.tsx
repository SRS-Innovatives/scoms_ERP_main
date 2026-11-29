import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../../../components/Button';
import { TextField } from '../../../components/TextField';
import { colors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { useAuth } from '../../../store/AuthContext';
import { AuthStackParamList } from '../../../navigation/types';
import { useSecureWhileFocused } from '../../../hooks/useSecureScreen';

type Props = NativeStackScreenProps<AuthStackParamList, 'LoginCode'>;

/**
 * Second step of signing in when the school has login codes switched on: the 6-digit code sent by SMS
 * (or email). 5 minutes, 5 tries; a new code after 30 seconds (up to 3 times) — the server enforces it all.
 */
export function LoginCodeScreen({ navigation, route }: Props) {
  useSecureWhileFocused(); // no screenshots on this screen (Android)
  const insets = useSafeAreaInsets();
  const { verifyLoginCode, resendLoginCode } = useAuth();
  const [challenge, setChallenge] = useState(route.params.challenge);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [wait, setWait] = useState(route.params.challenge.resendAfterSeconds || 30);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const verify = async (value = code) => {
    if (!/^\d{6}$/.test(value)) {
      setError('Enter the 6-digit code.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await verifyLoginCode(challenge.challengeId, value); // signed in: the app moves on by itself
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Could not check the code. Please try again.';
      setError(msg);
      setCode('');
      if (/sign in again/i.test(msg)) setTimeout(() => navigation.goBack(), 1800);
    } finally {
      setLoading(false);
    }
  };

  const onChange = (v: string) => {
    const digits = v.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (digits.length === 6 && !loading) verify(digits);
  };

  const resend = async () => {
    setResending(true);
    setError(null);
    try {
      const next = await resendLoginCode(challenge.challengeId);
      setChallenge(next);
      setWait(next.resendAfterSeconds || 30);
      setNotice(`A new code was sent to ${next.sentTo}.`);
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Could not send a new code.');
    } finally {
      setResending(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + spacing.xl }]} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <View style={styles.iconWrap}>
            <Icon name={challenge.channel === 'EMAIL' ? 'mark-email-read' : 'sms'} size={30} color={colors.primary} />
          </View>
          <Text style={styles.title}>Enter the login code</Text>
          <Text style={styles.subtitle}>
            We sent a 6-digit code {challenge.channel === 'EMAIL' ? 'by email' : 'by SMS'} to {challenge.sentTo}. It is valid for 5 minutes.
          </Text>
          <TextField
            label="6-digit code"
            icon="pin"
            value={code}
            onChangeText={onChange}
            keyboardType="number-pad"
            maxLength={6}
            autoFocus
            autoComplete="sms-otp"
            textContentType="oneTimeCode"
            accessibilityLabel="Login code"
          />
          {notice && !error ? <Text style={styles.notice}>{notice}</Text> : null}
          {error ? (
            <View style={styles.errorBox}>
              <Icon name="error-outline" size={18} color={colors.danger} />
              <Text style={styles.error}>{error}</Text>
            </View>
          ) : null}
          <Button label="Verify and sign in" icon="verified-user" onPress={() => verify()} loading={loading} />
          <TouchableOpacity onPress={resend} disabled={wait > 0 || resending} style={styles.linkWrap} accessibilityRole="button">
            <Text style={[styles.link, (wait > 0 || resending) && styles.linkOff]}>
              {resending ? 'Sending…' : wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.linkWrap} accessibilityRole="button">
            <Text style={styles.back}>Back to sign in</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { flexGrow: 1, padding: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.xl, padding: spacing.lg, ...shadow(3) },
  iconWrap: { width: 60, height: 60, borderRadius: radius.lg, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  title: { ...typography.h1, color: colors.textPrimary },
  subtitle: { ...typography.body, color: colors.textSecondary, marginTop: spacing.xs, marginBottom: spacing.lg },
  notice: { ...typography.caption, color: colors.success, marginBottom: spacing.sm },
  errorBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.dangerLight, borderRadius: radius.md, padding: spacing.sm + 2, marginBottom: spacing.md },
  error: { ...typography.caption, color: colors.danger, marginLeft: spacing.sm, flex: 1 },
  linkWrap: { alignSelf: 'center', marginTop: spacing.md, padding: spacing.xs },
  link: { ...typography.body, fontWeight: '700', color: colors.primary },
  linkOff: { color: colors.textSecondary },
  back: { ...typography.body, color: colors.textSecondary },
});
