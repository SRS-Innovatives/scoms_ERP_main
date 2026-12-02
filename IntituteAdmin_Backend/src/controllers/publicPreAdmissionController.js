/**
 * Public Pre-Admission Submission Controller
 *
 * The one endpoint an institution's own external website integrates with — no SCOMS
 * login involved. Authenticated by that institution's own preAdmissionApiKey (sent as
 * either an X-Api-Key header or an apiKey field in the JSON body, so it works from a
 * plain HTML <form> POST or a JS fetch() equally easily), never by JWT.
 */
const net = require('net');
const { prisma, sendSuccess, ValidationError, AuthenticationError, NotFoundError, PaymentError, ROLES, logger } = require('../../../shared');
const { startPayment, apiBaseOf, safeReturnUrl } = require('../../../shared/payments/orders');
const { settle, publicOrder } = require('../../../shared/payments/settle');
const { pushNotificationToMany } = require('../../../shared/utils/notificationCenter');
const { isFeatureOn } = require('../../../shared/utils/featureFlags');
const { isFeatureEnabled } = require('../../../shared/features/resolveFeatures');
const { AuthorizationError } = require('../../../shared/errors/customErrors');
const { createApplicationWithNumber } = require('../services/preAdmissionCore');
const { checkStandardFields, checkCustomFields, throwIfErrors, CUSTOM_FIELD_SELECT } = require('../services/preAdmissionValidation');

const APPLICATIONS_LINK = '/admin/admissions/pre-admission';

/** In-app bell notification to the institution's active Institute Admins. Never blocks or
 * fails the applicant's request — a notification problem is only logged. */
const notifyAdmins = (institutionId, title, message) => {
  prisma.user.findMany({ where: { institutionId, role: ROLES.INSTITUTE_ADMIN, status: 'ACTIVE' }, select: { id: true } })
    .then((admins) => admins.length && pushNotificationToMany({
      userIds: admins.map((a) => a.id), institutionId, type: 'ADMISSION', link: APPLICATIONS_LINK, title, message,
    }))
    .catch((err) => logger.error('Pre-admission admin notification failed:', err));
};

const resolveInstitutionByApiKey = async (req, { allowSwitchedOff = false } = {}) => {
  const apiKey = req.headers['x-api-key'] || req.body?.apiKey || req.query?.apiKey;
  if (!apiKey) throw new AuthenticationError('Missing API key — send it as an X-Api-Key header or an apiKey field/query param.');
  const institution = await prisma.institution.findUnique({
    where: { preAdmissionApiKey: apiKey },
    select: { id: true, code: true, name: true, preAdmissionFeeAmount: true },
  });
  if (!institution) throw new AuthenticationError('Invalid API key.');
  // Super Admin switched "Website form integration" off (or the whole Pre-Admission module,
  // which this used to ignore) → the website can't use the API at all
  if (!allowSwitchedOff && !(await isFeatureEnabled(institution.id, 'pre_admission.website_api'))) {
    const err = new AuthorizationError('Online applications through the website are not enabled for this institution.');
    err.code = 'FEATURE_DISABLED';
    throw err;
  }
  // "Application fee" off → applications are taken without a fee
  institution.feeOn = await isFeatureEnabled(institution.id, 'pre_admission.application_fee');
  if (!institution.feeOn) institution.preAdmissionFeeAmount = null;
  return institution;
};

/** The institution's own website calls this first to know which extra fields (beyond
 * the standard ones) to render on its admission form — only ever the SuperAdmin-approved
 * ones, so nothing an institution added unilaterally can appear on a live public form.
 * Also tells it up front whether an application fee is required, and how much, so the
 * form can decide whether to render a payment step at all. */
const getFormSchema = async (req, res, next) => {
  try {
    const institution = await resolveInstitutionByApiKey(req);
    const fields = await prisma.admissionCustomField.findMany({
      where: { institutionId: institution.id, entityType: 'ADMISSION', status: 'APPROVED' },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      select: { fieldKey: true, label: true, fieldType: true, section: true, options: true, required: true, order: true, helpText: true, hidden: true, visibilityCondition: true },
    });
    // the field list changes rarely — let the school's site / browser reuse it for 5 minutes
    res.set('Cache-Control', 'private, max-age=300');
    return sendSuccess(res, {
      institutionName: institution.name,
      customFields: fields,
      applicationFeeAmount: institution.preAdmissionFeeAmount || null,
    }, 'Form schema retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/** A custom field's value, however the website sent it: nested JSON `customFields: { key }`,
 * a form field named `customFields[key]`, or simply a field named `key`. */
const customFieldValue = (body, key) => {
  if (!body) return undefined;
  if (body.customFields && typeof body.customFields === 'object' && body.customFields[key] !== undefined) return body.customFields[key];
  if (body[`customFields[${key}]`] !== undefined) return body[`customFields[${key}]`];
  return body[key];
};

/** For a plain HTML form post: where to send the applicant back (only http/https pages). */
const formRedirectUrl = (req, which) => {
  if (!String(req.headers['content-type'] || '').includes('application/x-www-form-urlencoded')) return null;
  const raw = req.body?.[which];
  if (!raw) return null;
  try {
    const url = new URL(String(raw));
    return ['http:', 'https:'].includes(url.protocol) ? url : null;
  } catch {
    return null;
  }
};

/** Who sent it. req.ip is the visitor's real address ('trust proxy' is set in app.js, so it is
 * read from Render's X-Forwarded-For safely — not the raw header, which anyone can fake).
 * When a school posts from its own server, req.ip is that server; it may pass the applicant's
 * address as `applicantIp`, stored as "applicant (via server)". */
const submittedFrom = (req) => {
  const ip = (req.ip || '').replace(/^::ffff:/, '') || null;
  const applicant = String(req.body?.applicantIp || '').trim();
  if (applicant && net.isIP(applicant) && applicant !== ip) return `${applicant} (via ${ip || 'unknown'})`.slice(0, 100);
  return ip;
};

const submitApplication = async (req, res, next) => {
  try {
    const result = await submitApplicationCore(req);
    const success = formRedirectUrl(req, 'successUrl');
    if (success) {
      success.searchParams.set('applicationNumber', result.data.applicationNumber);
      success.searchParams.set('applicationId', result.data.id);
      if (result.data.feeAmount && !result.data.feePaid) success.searchParams.set('feeDue', String(result.data.feeAmount));
      return res.redirect(303, success.toString());
    }
    return sendSuccess(res, result.data, result.message, result.status);
  } catch (err) {
    const failure = formRedirectUrl(req, 'errorUrl');
    if (failure) {
      failure.searchParams.set('error', err.message || 'Could not submit the application');
      return res.redirect(303, failure.toString());
    }
    next(err);
  }
};

const submitApplicationCore = async (req) => {
  {
    const institution = await resolveInstitutionByApiKey(req);

    const body = req.body || {};

    // Standard fields (phone, email, date of birth, gender, lengths) and every APPROVED custom
    // field by its type — all problems reported together. A key for an unapproved or unknown
    // field is silently dropped, not stored. services/preAdmissionValidation.js
    const standard = checkStandardFields(body);
    const approvedFields = await prisma.admissionCustomField.findMany({
      where: { institutionId: institution.id, entityType: 'ADMISSION', status: 'APPROVED' },
      select: CUSTOM_FIELD_SELECT,
    });
    const custom = checkCustomFields(approvedFields, (key) => customFieldValue(body, key));
    throwIfErrors([...standard.errors, ...custom.errors]);
    const customFields = custom.values;

    // next free number (highest used + 1, retried on a clash) — services/preAdmissionCore.js
    const { application, duplicate } = await createApplicationWithNumber({
      institutionId: institution.id,
      code: institution.code,
      data: {
        ...standard.data,
        source: 'WEBSITE',
        submittedFromIp: submittedFrom(req),
        // the full submission as received, minus the institution's API key
        rawPayload: Object.fromEntries(Object.entries(req.body || {}).filter(([k]) => k !== 'apiKey')),
        customFields: Object.keys(customFields).length > 0 ? customFields : undefined,
        // Snapshotted at submission time — a later change to the institution's fee
        // amount never silently rewrites what this specific applicant already owes.
        feeAmount: institution.preAdmissionFeeAmount || null,
      },
    });

    const feeDue = application.feeAmount && !application.feePaid;
    if (!duplicate) {
      const name = [application.studentFirstName, application.studentLastName].filter(Boolean).join(' ');
      const forWhat = application.classAppliedFor || application.courseApplied;
      notifyAdmins(institution.id, 'New Website Application',
        `${name}${forWhat ? ` applied for ${forWhat}` : ' applied'} from your website — ${application.applicationNumber}.${feeDue ? ` Application fee ₹${application.feeAmount} not yet paid.` : ''}`);
    }
    return {
      // a repeat of an earlier submission → 200 with that same application, nothing new stored
      status: duplicate ? 200 : 201,
      data: {
        id: application.id,
        applicationNumber: application.applicationNumber,
        status: application.status,
        feeAmount: application.feeAmount,
        feePaid: application.feePaid,
        duplicate,
      },
      message: `${duplicate ? 'This application was already received' : 'Application received'}. Your reference number is ${application.applicationNumber}.${feeDue ? ` An application fee of ₹${application.feeAmount} is due — call /pre-admission/${application.id}/fee/initiate next.` : ''}`,
    };
  }
};

/** The institution's website calls this once the applicant reaches the payment step — starts a
 * payment for exactly this application's snapshotted fee amount through the institution's OWN
 * gateway (shared/payments). Razorpay: open the pop-up with { key, orderId }. PhonePe / Paytm:
 * send the applicant to checkout.url; they come back to `returnUrl` (the school's own page) with
 * ?payment=<id>&status=PAID|PENDING|FAILED, and the page can ask /fee/status to be sure. */
const initiateApplicationFeePayment = async (req, res, next) => {
  try {
    const institution = await resolveInstitutionByApiKey(req);
    // Feature Flag "Online fee payments" (Super Admin) — no new online payments while off
    if (!(await isFeatureOn('online_payments'))) throw new PaymentError('Online payments are switched off right now. Please pay at the admission office.');
    // Application fee sub-module off → no new online fee payments (one already started can still be verified)
    if (!institution.feeOn) throw new PaymentError('Application fees are not collected online for this institution. Please contact the admission office.');
    const { id } = req.params;

    const application = await prisma.preAdmissionApplication.findFirst({ where: { id, institutionId: institution.id } });
    if (!application) throw new NotFoundError('Application not found');
    if (!application.feeAmount) throw new ValidationError('This application has no fee due');
    if (application.feePaid) throw new ValidationError('This application fee has already been paid');

    const pay = await startPayment(prisma, {
      institutionId: institution.id,
      purpose: 'PRE_ADMISSION',
      amount: application.feeAmount, // snapshotted at submission — never what the website sends
      applicationId: application.id,
      client: 'WEBSITE',
      returnUrl: safeReturnUrl(req.body?.returnUrl, { anyHttp: true }),
      apiBase: apiBaseOf(req),
    });
    const c = pay.checkout;
    return sendSuccess(res, {
      ...pay,
      applicationId: application.id,
      // the fields a Razorpay pop-up (and websites built for the earlier version) read
      orderId: c.orderId || null,
      key: c.key || null,
      simulated: c.type === 'SIMULATED',
      paymentId: c.paymentId,
      signature: c.signature,
      orderToken: pay.paymentOrderId,
    }, 'Payment order created successfully');
  } catch (err) {
    next(err);
  }
};

/** this application's payment order — by id (paymentOrderId / orderToken) or the Razorpay order id */
const findApplicationOrder = async (application, { paymentOrderId, gatewayOrderId }) => {
  if (!paymentOrderId && !gatewayOrderId) throw new ValidationError('paymentOrderId is required');
  const order = await prisma.paymentOrder.findFirst({
    where: {
      preAdmissionApplicationId: application.id,
      institutionId: application.institutionId,
      ...(paymentOrderId ? { id: String(paymentOrderId) } : { gatewayOrderId: String(gatewayOrderId) }),
    },
  });
  if (!order) throw new PaymentError('This payment could not be matched to the order started for this application. Please start the payment again.');
  return order;
};

const loadApplication = async (req) => {
  // a payment already made must always be confirmable — even if the website integration was switched off meanwhile
  const institution = await resolveInstitutionByApiKey(req, { allowSwitchedOff: true });
  const application = await prisma.preAdmissionApplication.findFirst({ where: { id: req.params.id, institutionId: institution.id } });
  if (!application) throw new NotFoundError('Application not found');
  return application;
};

/** Confirms a Razorpay pop-up (or test) payment. The fee is marked paid only when the gateway's own
 * status API confirms the full snapshotted amount (shared/payments/settle.js) — the ids the website
 * sends are only used to find the order. A repeat returns the same answer. */
const verifyApplicationFeePayment = async (req, res, next) => {
  try {
    const application = await loadApplication(req);
    const { razorpayOrderId, razorpayPaymentId, razorpaySignature, orderToken, paymentOrderId } = req.body;
    if (!application.feeAmount) throw new ValidationError('This application has no fee due');
    const order = await findApplicationOrder(application, { paymentOrderId: paymentOrderId || orderToken, gatewayOrderId: razorpayOrderId });
    const out = await settle(prisma, order.id, { proof: { paymentId: razorpayPaymentId, signature: razorpaySignature } });
    if (out.status === 'PAID') {
      return sendSuccess(res, { id: application.id, feePaid: true, amountPaid: order.amount, duplicate: Boolean(out.already || out.result?.duplicate), order: out.order }, 'Application fee payment verified successfully');
    }
    if (out.status === 'PENDING') return sendSuccess(res, { id: application.id, feePaid: false, pending: true, order: out.order }, out.message, 202);
    throw new PaymentError(out.message || 'Payment verification failed. This payment was not confirmed by the gateway.');
  } catch (err) {
    next(err);
  }
};

/** GET /pre-admission/:id/fee/status?paymentOrderId=… — for the school's page the applicant returns to
 * after PhonePe / Paytm. Still waiting → asks the gateway again. */
const getApplicationFeeStatus = async (req, res, next) => {
  try {
    const application = await loadApplication(req);
    const order = await findApplicationOrder(application, { paymentOrderId: req.query.paymentOrderId || req.query.payment });
    const out = order.status === 'CREATED' ? await settle(prisma, order.id) : { status: order.status, order: publicOrder(order) };
    return sendSuccess(res, { id: application.id, feePaid: out.status === 'PAID', status: out.status, order: out.order }, out.message || 'Payment status');
  } catch (err) {
    next(err);
  }
};

// what the applicant sees for each stage (internal review notes are never shown)
const STATUS_TEXT = {
  NEW: 'Application received',
  UNDER_REVIEW: 'Under review',
  SHORTLISTED: 'Shortlisted',
  DOCUMENTS_VERIFIED: 'Documents verified',
  ENROLLED: 'Selected for admission',
  CONVERTED: 'Admitted',
  REJECTED: 'Not selected',
};

const lastTenDigits = (v) => String(v || '').replace(/\D/g, '').slice(-10);

/** "Check my application" — the parent gives the application number + the parent phone used
 * when applying, and gets back the stage and whether the fee is paid. A wrong number and a
 * wrong phone get the same answer, so the endpoint can't be used to discover applications. */
const getApplicationStatus = async (req, res, next) => {
  try {
    const institution = await resolveInstitutionByApiKey(req);
    const src = { ...(req.query || {}), ...(req.body || {}) };
    const applicationNumber = String(src.applicationNumber || '').trim();
    const phone = lastTenDigits(src.parentPhone);
    if (!applicationNumber || phone.length < 10) throw new ValidationError('applicationNumber and parentPhone are required');

    const application = await prisma.preAdmissionApplication.findFirst({
      where: { institutionId: institution.id, applicationNumber: { equals: applicationNumber, mode: 'insensitive' } },
      select: { id: true, applicationNumber: true, studentFirstName: true, studentLastName: true, classAppliedFor: true, courseApplied: true, parentPhone: true, status: true, feeAmount: true, feePaid: true, feePaidAt: true, createdAt: true, updatedAt: true },
    });
    if (!application || lastTenDigits(application.parentPhone) !== phone) {
      throw new NotFoundError('No application found with that application number and phone number.');
    }

    res.set('Cache-Control', 'no-store');
    return sendSuccess(res, {
      id: application.id,
      applicationNumber: application.applicationNumber,
      studentName: [application.studentFirstName, application.studentLastName].filter(Boolean).join(' '),
      appliedFor: application.classAppliedFor || application.courseApplied || null,
      status: application.status,
      statusText: STATUS_TEXT[application.status] || application.status,
      feeAmount: application.feeAmount,
      feePaid: application.feePaid,
      feeDue: Boolean(application.feeAmount && !application.feePaid),
      feePaidAt: application.feePaidAt,
      submittedAt: application.createdAt,
      lastUpdatedAt: application.updatedAt,
    }, 'Application status retrieved successfully');
  } catch (err) {
    next(err);
  }
};

module.exports = { getFormSchema, submitApplication, getApplicationStatus, initiateApplicationFeePayment, verifyApplicationFeePayment, getApplicationFeeStatus };
