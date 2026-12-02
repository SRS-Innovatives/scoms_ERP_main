# Online payments — each institution's own gateway

Fees (and website application fees) are paid into **the institution's own merchant account** —
Razorpay, PhonePe or Paytm. SCOMS never holds the money. Code: `shared/payments/`.

## Who does what

| Who | Where | What |
|---|---|---|
| Super Admin | Institutions → *institution* → **Payment Gateway** | enters the keys, tests them, switches one gateway on |
| Institute Admin | Fee Management → **Online Payments** (also Settings → Payment Gateway) | sees the status and every payment; "Check again"; CSV export |
| Students / parents | web portal → Pay Fees · student app → Fees | pay; get the receipt |

Keys are stored encrypted (`FIELD_ENCRYPTION_KEY` must be set on the server — production refuses to
save keys without it) and are never shown again, not even to the Super Admin.

## Setting up a school

1. Ask the school for its merchant keys — **Test (sandbox) keys first**:
   - **Razorpay**: Dashboard → Account & Settings → API Keys → *Key ID* (`rzp_test_…` / `rzp_live_…`) + *Key Secret*.
   - **PhonePe**: Business Dashboard → Developer Settings → *Client ID*, *Client Secret*, *Client Version*
     (older accounts: *Merchant ID*, *Salt Key*, *Salt Index* — choose "older accounts").
   - **Paytm**: Paytm for Business → Developer Settings → API Keys → *MID* + *Merchant Key* (16 characters).
2. Super Admin → institution → Payment Gateway → the provider → **Set up**, mode **Test** → **Save and test**.
   The test only checks the keys with the gateway — no money moves.
3. **Use for payments**. Pay a small test fee as a student (web and app) — the receipt must appear,
   and the payment must show *Paid* in the admin's Online Payments.
4. Copy the **webhook address** shown on the page into the gateway's dashboard (Razorpay: Webhooks →
   events `payment.captured`, `order.paid`; PhonePe: Webhook URL; Paytm: Payment Notification URL).
   Optional — waiting payments are re-checked every few minutes anyway — but it makes them instant.
5. When the school is ready: **Change keys** → Live keys, mode **Live** → Save and test → Use for payments.

## How a payment is confirmed

```
student "Pay"  →  PaymentOrder (who, which fee, how much — fixed here)  →  order at the school's gateway
   Razorpay: pop-up on the page / app          PhonePe, Paytm: their payment page → back to SCOMS
                     ↘                                   ↙
          settle(): asks the GATEWAY's own status API — full amount confirmed?
             yes → payment + receipt (school's own receipt number)   no → waiting / failed
```

- Nothing the browser sends is believed; the amount is the one fixed when the payment started.
- The return page, the webhook, the "Check again" button and the 5-minute reconcile job all end in
  `settle()`; it is safe to run at the same moment — the receipt is made once.
- A gateway reporting a different amount is **not** credited (marked failed, server alert sent).
- Still waiting after 48 hours → *Not completed*.
- Receipt numbers: `<INSTITUTION CODE>/<year>/<000123>`, one running number per institution
  (`InstitutionCounter`) — never repeated, also for counter payments.

## Server settings

| Variable | |
|---|---|
| `FIELD_ENCRYPTION_KEY` | required to save gateway keys in production |
| `PUBLIC_API_URL` | optional — this API's public `https://` address for return / webhook links (default: the address the request came in on) |
| `PAYMENT_RECONCILE_JOB=off` | stop the re-check job on this instance (running it on several is harmless) |
| `PAYMENT_SIMULATION_ALLOWED=true` | demo servers only — test payments in production |

The old `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` server settings are no longer used.

## Notes

- Paytm hosts: new MIDs use `secure.paytmpayments.com` (sandbox `securestage.paytmpayments.com`); an older MID
  may need *Gateway host* `https://securegw.paytm.in` in the Paytm form.
- Refunds are done in the gateway's dashboard (record them in SCOMS → Refund Management).
- Website application fees: the integration guide on Admissions → Pre-Admission Settings handles all three gateways.
