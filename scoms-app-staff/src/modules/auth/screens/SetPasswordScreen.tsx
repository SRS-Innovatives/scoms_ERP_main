import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../../../components/Button';
import { TextField } from '../../../components/TextField';
import { colors, radius, shadow, spacing, typography } from '../../../constants/theme';
import { useAuth } from '../../../store/AuthContext';
import { useSecureScreen } from '../../../hooks/useSecureScreen';

/**
 * Shown instead of the app after signing in with a temporary password (a new account, or "send a new
 * password" by the school): choose your own before anything else. The temporary password typed at login is
 * reused; after an app restart it is asked for again.
 */
export function SetPasswordScreen() {
  useSecureScreen(); // no screenshots on this screen (Android)
  const insets = useSafeAreaInsets();
  const { hasTempPassword, setOwnPassword, logout } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!hasTempPassword && !current) return setError('Enter the temporary password you signed in with.');
    if (next.length < 8) return setError('Your new password must have at least 8 characters.');
    if (next !== confirm) return setError('The two new passwords are not the same.');
    setError(null);
    setLoading(true);
    try {
      await setOwnPassword(next, hasTempPassword ? undefined : current); // done: the app opens by itself
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'Could not save the password. Please try again.');
    } finally {
      setLoading(false);
    }
    return undefined;
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + spacing.xl }]} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <View style={styles.iconWrap}>
            <Icon name="lock-reset" size={30} color={colors.primary} />
          </View>
          <Text style={styles.title}>Set your own password</Text>
          <Text style={styles.subtitle}>You signed in with a temporary password. Choose your own password to continue — do not share it with anyone.</Text>
          {!hasTempPassword ? (
            <TextField label="Temporary password" icon="lock-clock" value={current} onChangeText={setCurrent} secureTextEntry />
          ) : null}
          <TextField label="New password (8+ characters)" icon="lock-outline" value={next} onChangeText={setNext} secureTextEntry />
          <TextField label="Type the new password again" icon="lock-outline" value={confirm} onChangeText={setConfirm} secureTextEntry returnKeyType="go" onSubmitEditing={save} />
          {error ? (
            <View style={styles.errorBox}>
              <Icon name="error-outline" size={18} color={colors.danger} />
              <Text style={styles.error}>{error}</Text>
            </View>
          ) : null}
          <Button label="Save and continue" icon="check" onPress={save} loading={loading} />
          <TouchableOpacity onPress={logout} style={styles.linkWrap} accessibilityRole="button">
            <Text style={styles.back}>Sign out</Text>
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
  errorBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.dangerLight, borderRadius: radius.md, padding: spacing.sm + 2, marginBottom: spacing.md },
  error: { ...typography.caption, color: colors.danger, marginLeft: spacing.sm, flex: 1 },
  linkWrap: { alignSelf: 'center', marginTop: spacing.md, padding: spacing.xs },
  back: { ...typography.body, color: colors.textSecondary },
});
