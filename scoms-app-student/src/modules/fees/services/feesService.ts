import { apiClient } from '../../../services/api/client';
import { ApiEnvelope } from '../../../types/api';

export interface FeeStructure {
  id: string;
  name: string;
  dueDate: string;
}

export interface FeeReceipt {
  id: string;
  receiptNumber: string;
  amount: number;
}

export interface FeePayment {
  id: string;
  amountPaid: number;
  paymentMode: string;
  paymentStatus: string;
  createdAt: string;
  receipt?: FeeReceipt | null;
}

export interface StudentFeeAssignment {
  id: string;
  totalAmount: number;
  discountAmount: number;
  paidAmount: number;
  dueAmount: number;
  status: string;
  feeStructure: FeeStructure;
  payments: FeePayment[];
}

export async function fetchFeesOverview(): Promise<StudentFeeAssignment[]> {
  const { data } = await apiClient.get<ApiEnvelope<StudentFeeAssignment[]>>('/fees');
  return data.data;
}

/**
 * How to open the payment — the institution's own gateway (set up by the Super Admin):
 *   RAZORPAY   → the Razorpay SDK with { key, orderId }
 *   REDIRECT   → PhonePe / Paytm payment page (opened in the app, closes on /api/v1/payments/done/)
 *   SIMULATED  → test payment (development servers only): confirm with { paymentId, signature }
 */
export type Checkout =
  | { type: 'RAZORPAY'; key: string; orderId: string; amount: number; currency: string }
  | { type: 'REDIRECT'; url: string }
  | { type: 'SIMULATED'; orderId: string; paymentId: string; signature: string; amount: number; currency: string };

export interface PaymentOrder {
  paymentOrderId: string; // the server's record of who pays, which fee and how much — sent back on verify
  provider: 'RAZORPAY' | 'PHONEPE' | 'PAYTM' | 'SIMULATED';
  environment: 'TEST' | 'LIVE';
  amount: number;
  currency: string;
  checkout: Checkout;
}

export async function initiateOnlinePayment(studentFeeAssignmentId: string, amount: number): Promise<PaymentOrder> {
  const { data } = await apiClient.post<ApiEnvelope<PaymentOrder>>('/fees/pay/initiate', {
    studentFeeAssignmentId,
    amount,
  });
  return data.data;
}

export interface VerifyPaymentPayload {
  studentFeeAssignmentId: string;
  paymentOrderId: string; // the server credits the amount fixed in this order, never one sent by the app
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}

export interface PaymentResult {
  receipt?: FeeReceipt | null;
  pending?: boolean;
  status?: 'PAID' | 'PENDING' | 'CREATED' | 'FAILED' | 'EXPIRED';
  order?: { id: string; status: string; amount: number; receiptNumber: string | null; failureReason: string | null };
}

export async function verifyOnlinePayment(payload: VerifyPaymentPayload): Promise<PaymentResult> {
  const { data } = await apiClient.post<ApiEnvelope<PaymentResult>>('/fees/pay/verify', payload);
  return data.data;
}

/** where a payment stands (asks the gateway again while it is waiting) */
export async function fetchPaymentOrder(paymentOrderId: string): Promise<PaymentResult & { message?: string }> {
  const { data } = await apiClient.get<ApiEnvelope<PaymentResult>>(`/fees/pay/orders/${encodeURIComponent(paymentOrderId)}`);
  return { ...data.data, message: data.message };
}
