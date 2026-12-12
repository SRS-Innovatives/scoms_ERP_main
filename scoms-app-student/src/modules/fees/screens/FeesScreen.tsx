import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import RazorpayCheckout from 'react-native-razorpay';
import { colors, spacing, typography } from '../../../constants/theme';
import { LoadingView } from '../../../components/LoadingView';
import { ErrorView } from '../../../components/ErrorView';
import { EmptyView } from '../../../components/EmptyView';
import { Card } from '../../../components/Card';
import { Button } from '../../../components/Button';
import { TextField } from '../../../components/TextField';
import { useAuth } from '../../../store/AuthContext';
import { queryKeys } from '../../../services/api/queryKeys';
import {
  StudentFeeAssignment,
  fetchFeesOverview,
  fetchPaymentOrder,
  initiateOnlinePayment,
  verifyOnlinePayment,
} from '../services/feesService';
import { PaymentWebPanel } from '../components/PaymentWebPanel';
import { useSecureWhileFocused } from '../../../hooks/useSecureScreen';

const wait = (ms: number) => new Promise<void>((r) => { setTimeout(() => r(), ms); });
const GATEWAY_NAME: Record<string, string> = { PHONEPE: 'PhonePe', PAYTM: 'Paytm', RAZORPAY: 'Razorpay' };

/**
 * "Pay Now" never marks a fee paid itself — the server does, and only after the
 * institution's own gateway confirms the money through its own API (shared/payments).
 *   Razorpay → the Razorpay SDK, then /fees/pay/verify
 *   PhonePe / Paytm → their payment page in an in-app panel; when it comes back to SCOMS the
 *     screen asks /fees/pay/orders/:id how it went
 *   test payment (no gateway, development servers only) → confirmed straight away
 * See Student_module_frontend/src/pages/fees/PayFeesPage.jsx for the same logic on web.
 */
export function FeesScreen() {
  useSecureWhileFocused(); // no screenshots on this screen (Android)
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: queryKeys.fees,
    queryFn: fetchFeesOverview,
  });

  const [selected, setSelected] = useState<StudentFeeAssignment | null>(null);
  const [amount, setAmount] = useState('');
  const [processing, setProcessing] = useState(false);
  const [web, setWeb] = useState<{ url: string; title: string; orderId: string } | null>(null);

  if (isLoading) return <LoadingView />;
  if (isError || !data) return <ErrorView onRetry={refetch} />;

  const dueAssignments = data.filter((a) => a.dueAmount > 0);

  const openPayment = (assignment: StudentFeeAssignment) => {
    setSelected(assignment);
    setAmount(String(assignment.dueAmount));
  };

  const refreshFees = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.feesAll });
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboardAll }); // fee-due tile
  };

  const paid = (receiptNumber?: string | null, amt?: number) => {
    Alert.alert('Payment Successful', `₹${Number(amt ?? amount).toLocaleString()} received${receiptNumber ? ` — Receipt ${receiptNumber}` : ''}`);
    setSelected(null);
    refreshFees();
  };

  /** after a PhonePe / Paytm page: ask the server (which asks the gateway) a few times */
  const checkOrder = async (orderId: string, { quiet = false } = {}) => {
    setProcessing(true);
    try {
      for (let i = 0; i < 6; i += 1) {
        const r = await fetchPaymentOrder(orderId);
        if (r.status === 'PAID') { paid(r.receipt?.receiptNumber || r.order?.receiptNumber, r.order?.amount); return; }
        if (r.status === 'FAILED' || r.status === 'EXPIRED') {
          if (!quiet) Alert.alert('Payment Failed', `${r.order?.failureReason || 'The payment did not go through.'} If money was taken, your bank returns it automatically.`);
          return;
        }
        await wait(3000);
      }
      if (!quiet) Alert.alert('Confirming your payment', 'The gateway has not confirmed it yet. If money was taken it is recorded automatically within a few minutes — please do not pay again.');
      refreshFees();
    } catch (err: any) {
      if (!quiet) Alert.alert('Could not check the payment', err?.response?.data?.message || 'Please check your fee status in a few minutes.');
    } finally {
      setProcessing(false);
    }
  };

  const finishPayment = async (order: {
    paymentOrderId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }) => {
    if (!selected) return;
    try {
      const result = await verifyOnlinePayment({
        studentFeeAssignmentId: selected.id,
        ...order,
      });
      if (result.pending) { await checkOrder(order.paymentOrderId); return; }
      paid(result.receipt?.receiptNumber);
    } catch (err: any) {
      Alert.alert('Payment Failed', err?.response?.data?.message || 'Please try again.');
    } finally {
      setProcessing(false);
    }
  };

  const handlePay = async () => {
    if (!selected || !amount || Number(amount) <= 0 || Number(amount) > selected.dueAmount) return;
    setProcessing(true);
    try {
      const order = await initiateOnlinePayment(selected.id, Number(amount));
      const c = order.checkout;

      if (c.type === 'REDIRECT') {
        setWeb({ url: c.url, title: `Secure payment — ${GATEWAY_NAME[order.provider] || 'Gateway'}`, orderId: order.paymentOrderId });
        return; // the panel's onFinished / onCancel continue
      }

      if (c.type === 'RAZORPAY') {
        const student = user?.student;
        const checkoutResult = await RazorpayCheckout.open({
          key: c.key,
          amount: Math.round(Number(order.amount) * 100),
          currency: order.currency || 'INR',
          name: 'SCOMS Fee Payment',
          description: selected.feeStructure?.name || 'Fee Payment',
          order_id: c.orderId,
          prefill: {
            name: student ? `${student.firstName} ${student.lastName}` : undefined,
            email: user?.email || undefined,
            contact: user?.mobile || undefined,
          },
          theme: { color: colors.primary },
        });
        await finishPayment({
          paymentOrderId: order.paymentOrderId,
          razorpayOrderId: checkoutResult.razorpay_order_id,
          razorpayPaymentId: checkoutResult.razorpay_payment_id,
          razorpaySignature: checkoutResult.razorpay_signature,
        });
        return;
      }

      // Test payment (no gateway — development servers only): the server already made a
      // payment id + signature only it can make, so confirm straight away.
      await finishPayment({
        paymentOrderId: order.paymentOrderId,
        razorpayOrderId: c.orderId,
        razorpayPaymentId: c.paymentId,
        razorpaySignature: c.signature,
      });
    } catch (err: any) {
      if (err?.code !== 0) {
        // code 0 is RazorpayCheckout's own "user dismissed the widget" — not a real error
        Alert.alert('Payment Failed', err?.description || err?.response?.data?.message || 'Please try again.');
      }
      setProcessing(false);
    }
  };

  if (web) {
    return (
      <PaymentWebPanel
        url={web.url}
        title={web.title}
        onFinished={() => { const id = web.orderId; setWeb(null); checkOrder(id); }}
        // closed early: they may still have paid in a UPI app — check quietly once, the receipt comes anyway
        onCancel={() => { const id = web.orderId; setWeb(null); checkOrder(id, { quiet: true }); }}
      />
    );
  }

  if (selected) {
    return (
      <View style={styles.container}>
        <Card style={styles.payCard}>
          <Text style={styles.title}>{selected.feeStructure?.name}</Text>
          <View style={styles.outstanding}>
            <Text style={styles.label}>Outstanding</Text>
            <Text style={[styles.value, { color: colors.danger }]}>₹{selected.dueAmount.toLocaleString()}</Text>
          </View>

          <TextField
            label="Amount to pay"
            value={amount}
            onChangeText={setAmount}
            keyboardType="numeric"
          />

          <Button
            label={processing ? 'Processing...' : `Pay ₹${Number(amount || 0).toLocaleString()}`}
            onPress={handlePay}
            loading={processing}
            disabled={!amount || Number(amount) <= 0 || Number(amount) > selected.dueAmount}
          />
          <TouchableOpacity onPress={() => setSelected(null)} style={styles.cancelWrap} accessibilityRole="button">
            <Text style={styles.cancel}>Cancel</Text>
          </TouchableOpacity>
        </Card>
      </View>
    );
  }

  if (!dueAssignments.length) {
    return <EmptyView title="No pending fees" message="You're all caught up!" />;
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {dueAssignments.map((assignment) => (
        <Card key={assignment.id} style={styles.card}>
          <View style={styles.row}>
            <Text style={[styles.label, styles.feeName]} numberOfLines={2}>{assignment.feeStructure?.name}</Text>
            <Text style={[styles.value, { color: colors.danger }]}>₹{assignment.dueAmount.toLocaleString()}</Text>
          </View>
          {assignment.feeStructure?.dueDate ? (
            <Text style={styles.due}>Due {new Date(assignment.feeStructure.dueDate).toLocaleDateString()}</Text>
          ) : null}
          <Button label="Pay Now" onPress={() => openPayment(assignment)} style={styles.payButton} />
        </Card>
      ))}

      <TouchableOpacity onPress={() => refetch()}>
        <Text style={styles.link}>View payment history</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md },
  card: { marginBottom: spacing.md },
  // the fee name takes the free space and wraps; the amount stays on the right, centred beside it
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.xs },
  feeName: { flex: 1, marginRight: spacing.sm, color: colors.textPrimary, fontWeight: '600' },
  label: { ...typography.body, color: colors.textSecondary },
  value: { ...typography.h3, textAlign: 'right' },
  due: { ...typography.caption, color: colors.textSecondary, marginBottom: spacing.sm },
  payButton: { marginTop: spacing.sm },
  payCard: { margin: spacing.md },
  title: { ...typography.h2, color: colors.textPrimary, marginBottom: spacing.sm },
  outstanding: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: spacing.sm, marginBottom: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  cancelWrap: { alignSelf: 'center', marginTop: spacing.sm, paddingVertical: spacing.sm, paddingHorizontal: spacing.lg },
  cancel: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
  link: { color: colors.primary, textAlign: 'center', marginTop: spacing.sm, ...typography.body },
});
