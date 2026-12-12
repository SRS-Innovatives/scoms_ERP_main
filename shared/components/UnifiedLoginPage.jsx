import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ToastContainer, toast } from 'react-toastify';
import {
  ShieldCheck,
  Building2,
  UserCheck,
  GraduationCap,
  User,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  KeyRound,
  Smartphone,
  Loader2,
  Info,
  Headphones,
  BadgeCheck,
  CalendarCheck,
  Wallet,
  ClipboardCheck,
  Bus,
} from 'lucide-react';
import { ScomsMark } from './ScomsLogo';
import { AUTH_KEYS, applySessionChoice, getRememberedId } from './rememberSession.mjs';

export const MODULE_ROLES = [
  {
    id: 'SUPER_ADMIN',
    name: 'Super Admin',
    subtitle: 'Platform Control',
    icon: ShieldCheck,
    port: 5001,
    frontendPort: 5173,
    color: 'text-warning-600',
    bgColor: 'bg-warning-50',
    borderColor: 'border-warning-200',
    activeRing: 'ring-warning-600 border-warning-600',
    inputPlaceholder: 'Your email address',
    inputLabel: 'Email',
    buttonColor: 'bg-warning-600 hover:bg-warning-700 focus:ring-warning-600',
    redirectUrl: '/super-admin/dashboard',
    apiPrefix: '/api/v1/super-admin',
    forgotPasswordUrl: '/super-admin/forgot-password',
  },
  {
    id: 'INSTITUTE_ADMIN',
    name: 'Institute Admin',
    subtitle: 'School Management',
    icon: Building2,
    port: 5002,
    frontendPort: 5174,
    color: 'text-brand-600',
    bgColor: 'bg-brand-50',
    borderColor: 'border-brand-200',
    activeRing: 'ring-brand-600 border-brand-600',
    inputPlaceholder: '6-digit SCOMS ID or email',
    inputLabel: 'SCOMS ID / Email',
    buttonColor: 'bg-brand-600 hover:bg-brand-700 focus:ring-brand-600',
    redirectUrl: '/admin/dashboard',
    apiPrefix: '/api/v1/admin',
    forgotPasswordUrl: '/admin/forgot-password',
  },
  {
    id: 'STAFF',
    name: 'Staff & Faculty',
    subtitle: 'Teachers & HODs',
    icon: UserCheck,
    port: 5003,
    frontendPort: 5175,
    color: 'text-success-600',
    bgColor: 'bg-success-50',
    borderColor: 'border-success-200',
    activeRing: 'ring-success-600 border-success-600',
    inputPlaceholder: '6-digit SCOMS ID or email',
    inputLabel: 'SCOMS ID / Email',
    buttonColor: 'bg-success-600 hover:bg-success-700 focus:ring-success-600',
    redirectUrl: '/staff/dashboard',
    apiPrefix: '/api/v1/staff',
    forgotPasswordUrl: '/staff/forgot-password',
  },
  {
    id: 'STUDENT',
    name: 'Student & Parent',
    subtitle: 'Academics & Fees',
    icon: GraduationCap,
    port: 5004,
    frontendPort: 5176,
    color: 'text-brand-600',
    bgColor: 'bg-brand-50',
    borderColor: 'border-brand-200',
    activeRing: 'ring-brand-600 border-brand-600',
    inputPlaceholder: 'Student: SCOMS ID · Parent: mobile number',
    inputLabel: 'SCOMS ID / Mobile / Email',
    buttonColor: 'bg-brand-600 hover:bg-brand-700 focus:ring-brand-600',
    redirectUrl: '/student/dashboard',
    apiPrefix: '/api/v1/student',
    forgotPasswordUrl: '/student/forgot-password',
  },
];

// ONE sign-in page for every account (each portal shows the same page): the account's role decides which portal
// opens — first POST /api/v1/auth/portal (checks the password, says which portal), then that portal's own login.
// `defaultRole` is only the portal whose site the page is on. The backend of a portal comes from VITE_API_URL
// (or the per-portal VITE_<ROLE>_API_URL); nothing set = local dev ports.
const env = import.meta.env || {};
const API_URL_OVERRIDES = {
  SUPER_ADMIN: env.VITE_SUPER_ADMIN_API_URL,
  INSTITUTE_ADMIN: env.VITE_INSTITUTE_ADMIN_API_URL,
  STAFF: env.VITE_STAFF_API_URL,
  STUDENT: env.VITE_STUDENT_API_URL,
};

/** Backend origin for a portal, e.g. https://scoms-erp-main-1.onrender.com */
export const getModuleApiUrl = (moduleItem, portalRole) =>
  API_URL_OVERRIDES[moduleItem.id] ||
  (moduleItem.id === portalRole && env.VITE_API_URL) ||
  `http://localhost:${moduleItem.port}`;

// Demo-credential autofill and the pre-filled-password banner are dev-tooling, not
// something a real deployment should ship — import.meta.env.DEV is false in every
// `vite build` output (what actually gets deployed), true only under `vite`/`vite dev`,
// so this needs no separate config flag to stay off in production.
const isDevEnvironment = Boolean(import.meta.env.DEV);

// Demo logins (the seeded test accounts) — ONLY in a development build. Written as `import.meta.env.DEV ? … : {}` so
// `vite build` replaces the condition with false and drops the whole object: no demo email or password is shipped in
// the production JavaScript, where anyone could read it.
const DEMO_USERS = import.meta.env.DEV
  ? {
    SUPER_ADMIN: { identifier: 'superadmin@scoms.in', password: 'Password@123', roleName: 'Super Admin' },
    INSTITUTE_ADMIN: { identifier: 'admin@dpis-delhi.edu.in', password: 'Password@123', roleName: 'Institute Admin' },
    STAFF: { identifier: 'teacher@dpis-delhi.edu.in', password: 'Password@123', roleName: 'Staff / Faculty' },
    STUDENT: { identifier: 'arun.kumar@student.dpis.edu.in', password: 'Password@123', roleName: 'Student' },
  }
  : {};
const demoFor = (moduleId) => DEMO_USERS[moduleId] || { identifier: '', password: '', roleName: '' };

// one sign-in page for every account: the ID typed here is remembered for all portals ("Remember me")
const ANY_PORTAL = 'ANY';
const SIGN_IN_ID = { label: 'SCOMS ID, email or mobile', placeholder: 'e.g. 482917 or name@school.in' };

/**
 * The login ID is always lowercase: whatever is typed or pasted becomes lowercase as it is entered, and the server
 * looks it up in lowercase too (shared/auth/findLoginUser.js). The password is NOT changed — it is case-sensitive.
 */
const toLoginId = (value) => String(value ?? '').toLowerCase();

const SELLING_POINTS = [
  { icon: CalendarCheck, label: 'Attendance' },
  { icon: Wallet, label: 'Fees' },
  { icon: ClipboardCheck, label: 'Exams' },
  { icon: Bus, label: 'Transport' },
];
const TRUST_POINTS = [
  { icon: ShieldCheck, text: 'Secure sign-in with one-time codes' },
  { icon: BadgeCheck, text: 'One SCOMS ID for every portal' },
  { icon: Headphones, text: 'Support every day of the year' },
];

/**
 * Every alert on the login page goes through react-toastify: one at a time (a new one replaces the last, so a
 * second wrong password never stacks), with an id so React's double render in development cannot show it twice.
 */
const notify = {
  error: (message) => { toast.dismiss(); toast.error(message, { toastId: `error:${message}`, autoClose: 6000 }); },
  success: (message) => { toast.dismiss(); toast.success(message, { toastId: `success:${message}`, autoClose: 2500 }); },
  info: (message) => { toast.info(message, { toastId: `info:${message}`, autoClose: 7000 }); },
};

const inputClass = (hasError) =>
  `block w-full h-11 rounded-xl border bg-white text-sm text-slate-900 placeholder:text-slate-400 transition-shadow focus:outline-none focus:ring-2 ${
    hasError ? 'border-danger-400 focus:ring-danger-200' : 'border-slate-300 hover:border-slate-400 focus:border-brand-500 focus:ring-brand-200'
  }`;
const primaryButton =
  'flex w-full h-11 items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60';

const FieldError = ({ id, children }) =>
  children ? (
    <p id={id} className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-danger-600">
      <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {children}
    </p>
  ) : null;

export const UnifiedLoginPage = ({ defaultRole = 'INSTITUTE_ADMIN', onCustomLoginSuccess }) => {
  const navigate = useNavigate();
  // the portal whose site this page is on — everyone can sign in here
  const activeModule = useMemo(() => MODULE_ROLES.find((m) => m.id === defaultRole) || MODULE_ROLES[1], [defaultRole]);
  // the portal the account belongs to (from /api/v1/auth/portal). A ref, not state: it is found and the sign-in is
  // finished in the same click, and the login-code / new-password steps that follow talk to that portal too.
  const targetRef = useRef(activeModule.id);
  const chooseTarget = (id) => { targetRef.current = id; };
  const currentTarget = () => MODULE_ROLES.find((m) => m.id === targetRef.current) || activeModule;

  // "Remember me": ticked by default only if an ID was remembered on this device before (the person chose it then)
  const remembered = useMemo(() => getRememberedId(ANY_PORTAL) || getRememberedId(activeModule.id), [activeModule.id]);
  // ?id=… : sent here from another portal's sign-in page (local development) — the ID is filled in
  const [identifier, setIdentifier] = useState(() => {
    let fromLink = '';
    try { fromLink = new URLSearchParams(window.location.search).get('id') || ''; } catch { /* no window */ }
    return toLoginId(fromLink || remembered || (isDevEnvironment ? demoFor(activeModule.id).identifier : ''));
  });
  const [password, setPassword] = useState(isDevEnvironment ? demoFor(activeModule.id).password : '');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(Boolean(remembered));
  const [capsLock, setCapsLock] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [loading, setLoading] = useState(false);
  // two-step login (SMS OTP) and "set your own password" after a temporary one
  const [otp, setOtp] = useState(null); // { challengeId, channel, sentTo, resendAt }
  const [code, setCode] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [pending, setPending] = useState(null); // { data } — logged in, but must choose a new password first
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const identifierRef = useRef(null);
  const passwordRef = useRef(null);

  useEffect(() => {
    if (!otp) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [otp]);

  // why the person was signed out (idle timeout, browser closed) — shown once, as a toast
  useEffect(() => {
    let reason = '';
    try { reason = sessionStorage.getItem('scoms_signed_out_reason') || ''; sessionStorage.removeItem('scoms_signed_out_reason'); } catch { /* storage blocked */ }
    if (reason) notify.info(reason);
    // start in the right box: the password when the ID is already filled in
    const field = identifier ? passwordRef.current : identifierRef.current;
    if (field && !isDevEnvironment) field.focus();
    return () => toast.dismiss();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // the login code, resend and "choose your own password" steps talk to the portal the account belongs to
  const post = async (path, body, token) => {
    const t = currentTarget();
    const response = await fetch(`${getModuleApiUrl(t, defaultRole)}${t.apiPrefix}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error(result.message || 'Something went wrong — please try again.');
    return result;
  };
  /** A failed fetch (no internet, server asleep) is a TypeError — say that, not "Failed to fetch". */
  const explain = (err) =>
    err instanceof TypeError
      ? 'Can’t reach the server. Check your internet connection and try again.'
      : err.message || 'Something went wrong — please try again.';

  /** Logged in: store the session and go — unless the account is on a temporary password. */
  const handleLoggedIn = (data) => {
    if (data?.user?.mustChangePassword && !pending) {
      setOtp(null);
      setPending({ data });
      return;
    }
    storeAndGo(data);
  };

  const storeAndGo = (data) => {
    const { user, accessToken, refreshToken, redirectUrl } = data;

    // A success response with no real token is a backend bug, not something to
    // paper over with a fake token string — that would silently send the user
    // into the app carrying credentials that will fail on the very first
    // authenticated request, with no indication why.
    if (!accessToken || !refreshToken) {
      throw new Error('Login succeeded but the server did not return a session token. Please try again or contact support.');
    }

    localStorage.setItem('scoms_access_token', accessToken);
    localStorage.setItem('scoms_refresh_token', refreshToken);
    localStorage.setItem('scoms_user', JSON.stringify(user));
    localStorage.setItem('scoms_current_role', user.role || activeModule.id);

    // Set role/module-specific tokens and user details
    if (user.role === 'SUPER_ADMIN' || user.role === 'PLATFORM_ADMIN') {
      localStorage.setItem('scoms_superadmin_token', accessToken);
      localStorage.setItem('scoms_superadmin_user', JSON.stringify(user));
    } else if (user.role === 'INSTITUTE_ADMIN') {
      localStorage.setItem('scoms_admin_token', accessToken);
      localStorage.setItem('scoms_admin_user', JSON.stringify(user));
    } else if ([
      'PRINCIPAL', 'VICE_PRINCIPAL', 'HOD', 'TEACHER', 'STAFF',
      'ACCOUNTANT', 'LIBRARIAN', 'TRANSPORT_MANAGER', 'HOSTEL_WARDEN',
      'EXAM_ADMIN', 'PLACEMENT_OFFICER'
    ].includes(user.role)) {
      localStorage.setItem('scoms_staff_token', accessToken);
      localStorage.setItem('scoms_staff_user', JSON.stringify(user));
    } else if (user.role === 'STUDENT' || user.role === 'PARENT') {
      localStorage.setItem('scoms_student_token', accessToken);
      localStorage.setItem('scoms_student_user', JSON.stringify(user));
    }

    // This site's own portal can refuse the account (e.g. a student signing in on the Super Admin site). Then
    // nothing of the sign-in may stay behind, and no success message is shown. An account of ANOTHER portal is
    // not this portal's business — that portal opens and checks it itself.
    const target = currentTarget(); // the portal this account belongs to (not the state value — see targetRef)
    const here = target.id === activeModule.id;
    if (onCustomLoginSuccess && here) {
      try {
        onCustomLoginSuccess(user, accessToken, activeModule.id);
      } catch (err) {
        AUTH_KEYS.forEach((k) => localStorage.removeItem(k));
        throw err;
      }
    }

    // "Remember me": ticked → stay signed in on this device and remember the ID; unticked → the sign-in ends
    // when the browser is closed and no ID is kept
    applySessionChoice(ANY_PORTAL, { remember: rememberMe, identifier: identifier.trim() });
    applySessionChoice(target.id, { remember: rememberMe, identifier: identifier.trim() });
    notify.success(here ? 'Signed in. Taking you to your dashboard…' : `Signed in. Opening the ${target.name} portal…`);

    setTimeout(() => {
      const finalUrl = redirectUrl || target.redirectUrl;
      if (here) { navigate(finalUrl); return; }
      // another portal: load its app. Live, every portal is on this same site (/super-admin, /admin, /staff,
      // /student) so the session just stored is there. In local development each portal runs on its own port
      // (its own storage): open that portal's own sign-in page with the ID filled in.
      if (window.location.port && Number(window.location.port) === activeModule.frontendPort && target.frontendPort !== activeModule.frontendPort) {
        const loginPath = target.redirectUrl.replace(/\/dashboard$/, '/login');
        window.location.href = `http://localhost:${target.frontendPort}${loginPath}?id=${encodeURIComponent(identifier.trim())}`;
        return;
      }
      window.location.assign(finalUrl);
    }, 900);
  };

  const verifyCode = async (e) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.trim())) { notify.error('Enter the 6-digit code.'); return; }
    setLoading(true);
    try {
      const result = await post('/auth/login/verify-otp', { challengeId: otp.challengeId, otp: code.trim() });
      handleLoggedIn(result.data);
    } catch (err) {
      notify.error(explain(err));
      if (/sign in again/.test(err.message)) { setOtp(null); setCode(''); }
    } finally { setLoading(false); }
  };

  const resendCode = async () => {
    setLoading(true);
    try {
      const result = await post('/auth/login/resend-otp', { challengeId: otp.challengeId });
      setOtp({ ...otp, ...result.data, resendAt: Date.now() + (result.data.resendAfterSeconds || 30) * 1000 });
      notify.info(result.message || 'A new code has been sent.');
      setCode('');
    } catch (err) { notify.error(explain(err)); } finally { setLoading(false); }
  };

  const setOwnPassword = async (e) => {
    e.preventDefault();
    if (newPassword.length < 8) { notify.error('Use at least 8 characters.'); return; }
    if (newPassword !== confirmPassword) { notify.error('The two passwords do not match.'); return; }
    if (newPassword === password) { notify.error('Choose a password different from the temporary one.'); return; }
    setLoading(true);
    try {
      await post('/auth/change-password', { oldPassword: password, newPassword }, pending.data.accessToken);
      const data = { ...pending.data, user: { ...pending.data.user, mustChangePassword: false } };
      setPassword(newPassword);
      storeAndGo(data);
    } catch (err) { notify.error(explain(err)); } finally { setLoading(false); }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errors = {};
    if (!identifier.trim()) errors.identifier = 'Enter your SCOMS ID, email or mobile number.';
    if (!password) errors.password = 'Enter your password.';
    setFieldErrors(errors);
    if (errors.identifier || errors.password) {
      (errors.identifier ? identifierRef : passwordRef).current?.focus();
      return;
    }

    setLoading(true);
    toast.dismiss();
    const id = toLoginId(identifier.trim());

    try {
      // 1. Which portal is this account for? (asked of this site's own backend; it checks the password first,
      //    so the answer is only given to someone who knows it — shared/auth/unifiedAuth.js handleWhichPortal)
      let portalId = activeModule.id;
      const which = await fetch(`${getModuleApiUrl(activeModule, defaultRole)}/api/v1/auth/portal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: id, password }),
      });
      if (which.status !== 404) { // 404: a backend from before the single login page — sign in here as before
        const w = await which.json().catch(() => ({}));
        if (!which.ok || !w.success) throw new Error(w.message || 'Invalid credentials. Please check your details and try again.');
        portalId = w.data.portal;
      }
      const portal = MODULE_ROLES.find((m) => m.id === portalId) || activeModule;
      chooseTarget(portal.id);

      // 2. Sign in to that portal exactly as its own page always did (login code, temporary password … as before)
      const backendUrl = `${getModuleApiUrl(portal, defaultRole)}${portal.apiPrefix}/auth/login`;
      const response = await fetch(backendUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: id,
          email: id,
          admissionNumber: id,
          employeeCode: id,
          password,
          targetRole: portal.id,
        }),
      });

      const result = await response.json().catch(() => ({}));

      if (response.ok && result.success) {
        if (result.data.otpRequired) {
          setOtp({ ...result.data, resendAt: Date.now() + (result.data.resendAfterSeconds || 30) * 1000 });
          setCode('');
          return; // the code box itself says where the code went
        }
        handleLoggedIn(result.data);
      } else {
        throw new Error(result.message || 'Invalid credentials. Please check your details and try again.');
      }
    } catch (err) {
      console.error('[SCOMS Unified Auth] Backend call failed:', err.message);
      notify.error(explain(err));
      if (!(err instanceof TypeError)) { passwordRef.current?.focus(); passwordRef.current?.select(); } // a wrong password: retype it
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-white font-sans text-slate-900 selection:bg-brand-100 selection:text-brand-900">
      <ToastContainer position="top-right" autoClose={5000} limit={2} newestOnTop closeOnClick pauseOnHover pauseOnFocusLoss={false} theme="light" />

      {/* Left pane — what SCOMS is (wide screens only) */}
      <aside className="hidden lg:flex lg:w-5/12 xl:w-1/2 relative overflow-hidden flex-col justify-between p-10 xl:p-14 bg-gradient-to-br from-[#16133F] via-[#1E1B4B] to-[#312E81]" aria-label="About SCOMS">
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          <div className="absolute -top-32 -right-24 h-96 w-96 rounded-full bg-info-500/20 blur-3xl" />
          <div className="absolute -bottom-40 -left-24 h-[28rem] w-[28rem] rounded-full bg-brand-500/25 blur-3xl" />
        </div>

        <div className="relative z-10 flex items-center gap-3">
          <ScomsMark className="h-11 w-11 drop-shadow-xl" />
          <div>
            <p className="text-xl font-bold tracking-[0.18em] text-white">SCOMS</p>
            <p className="text-xs text-indigo-200">Smart Campus Organization Management System</p>
          </div>
        </div>

        <div className="relative z-10 max-w-lg">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-300">Schools · Colleges · Universities</p>
          <h2 className="mt-4 text-4xl xl:text-5xl font-bold leading-[1.1] tracking-tight text-white">
            Your whole campus,<br /><span className="text-cyan-300">one sign-in.</span>
          </h2>
          <p className="mt-5 text-base xl:text-lg leading-relaxed text-indigo-100/90">
            Admissions, classes, fees and results — for management, staff, students and parents, on the web and on every phone.
          </p>

          <ul className="mt-8 grid grid-cols-4 gap-3" aria-label="Some of what you can do in SCOMS">
            {SELLING_POINTS.map(({ icon: Icon, label }) => (
              <li key={label} className="flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.06] px-2 py-4 backdrop-blur-sm">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-400 to-info-500 text-white shadow-lg">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="text-xs font-semibold text-white">{label}</span>
              </li>
            ))}
          </ul>

          <ul className="mt-8 space-y-3">
            {TRUST_POINTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-sm text-indigo-100">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-cyan-300">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative z-10 text-xs text-indigo-300/80">© {new Date().getFullYear()} SCOMS · All rights reserved</p>
      </aside>

      {/* Right pane — sign-in */}
      <main className="relative flex w-full flex-col items-center justify-center bg-slate-50 px-5 py-8 sm:p-10 lg:w-7/12 xl:w-1/2">
        <div className="w-full max-w-[420px]">

          {/* Small screens: the brand above the card */}
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <ScomsMark className="h-10 w-10" />
            <div>
              <p className="text-lg font-bold tracking-[0.15em] text-slate-900">SCOMS</p>
              <p className="text-[11px] text-slate-500">Smart Campus Organization Management System</p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_10px_40px_-12px_rgba(49,46,129,0.18)] sm:p-8">
            {/* One sign-in for everyone — the account decides which portal opens */}
            <div className="mb-6">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">{pending ? 'Choose your password' : otp ? 'Check your phone' : 'Sign in to SCOMS'}</h1>
              <p className="mt-1.5 text-sm text-slate-500">
                {pending ? 'One last step before your dashboard.' : otp ? 'Enter the code we just sent you.' : 'For management, staff, students and parents.'}
              </p>
            </div>

            {otp && !pending && (
              <form onSubmit={verifyCode} className="space-y-5" noValidate>
                <div className="flex items-start gap-3 rounded-xl border border-brand-100 bg-brand-50 p-4">
                  <Smartphone className="h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
                  <p className="text-sm text-brand-900">We sent a 6-digit code {otp.channel === 'EMAIL' ? 'by email to' : 'by SMS to'} <b>{otp.sentTo}</b>. It expires in 5 minutes.</p>
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700" htmlFor="login-otp">Login code</label>
                  <input id="login-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="••••••" className={`${inputClass(false)} h-14 text-center text-2xl font-semibold tracking-[0.5em]`} />
                </div>
                <button type="submit" disabled={loading || code.length !== 6} className={primaryButton} aria-busy={loading}>
                  {loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <>Verify and sign in <ArrowRight className="h-4 w-4" aria-hidden="true" /></>}
                </button>
                <div className="flex items-center justify-between text-sm">
                  <button type="button" onClick={() => { setOtp(null); setCode(''); toast.dismiss(); }} className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-slate-800">
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back
                  </button>
                  {otp.resendAt > now
                    ? <span className="text-slate-400">Resend code in {Math.ceil((otp.resendAt - now) / 1000)}s</span>
                    : <button type="button" onClick={resendCode} disabled={loading} className="font-medium text-brand-600 hover:text-brand-700">Resend code</button>}
                </div>
              </form>
            )}

            {pending && (
              <form onSubmit={setOwnPassword} className="space-y-5" noValidate>
                <div className="flex items-start gap-3 rounded-xl border border-warning-100 bg-warning-50 p-4">
                  <KeyRound className="h-5 w-5 shrink-0 text-warning-600" aria-hidden="true" />
                  <p className="text-sm text-warning-900">You signed in with a <b>temporary password</b>. Choose your own password to continue.</p>
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700" htmlFor="new-password">New password</label>
                  <input id="new-password" type="password" autoComplete="new-password" autoFocus value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="At least 8 characters" className={`${inputClass(false)} px-4`} />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700" htmlFor="confirm-password">Type it again</label>
                  <input id="confirm-password" type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className={`${inputClass(false)} px-4`} />
                </div>
                <button type="submit" disabled={loading} className={primaryButton} aria-busy={loading}>
                  {loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <>Save password and continue <ArrowRight className="h-4 w-4" aria-hidden="true" /></>}
                </button>
              </form>
            )}

            {/* Form */}
            {!otp && !pending && (
              <form onSubmit={handleSubmit} className="space-y-5" noValidate>
                <div>
                  <label htmlFor="login-identifier" className="mb-1.5 block text-sm font-medium text-slate-700">
                    {SIGN_IN_ID.label}
                  </label>
                  <div className="relative">
                    <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5">
                      <User className="h-4.5 w-4.5 text-slate-400" aria-hidden="true" />
                    </div>
                    <input
                      id="login-identifier"
                      ref={identifierRef}
                      type="text"
                      inputMode="email"
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={identifier}
                      onChange={(e) => { setIdentifier(toLoginId(e.target.value)); if (fieldErrors.identifier) setFieldErrors((f) => ({ ...f, identifier: undefined })); }}
                      placeholder={SIGN_IN_ID.placeholder}
                      aria-invalid={Boolean(fieldErrors.identifier)}
                      aria-describedby={fieldErrors.identifier ? 'login-identifier-error' : 'login-identifier-hint'}
                      className={`${inputClass(fieldErrors.identifier)} pl-11 pr-4`}
                    />
                  </div>
                  {fieldErrors.identifier
                    ? <FieldError id="login-identifier-error">{fieldErrors.identifier}</FieldError>
                    : <p id="login-identifier-hint" className="mt-1.5 text-xs text-slate-500">Your 6-digit SCOMS ID, email or mobile number — always in small letters.</p>}
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label htmlFor="login-password" className="block text-sm font-medium text-slate-700">Password</label>
                    <button
                      type="button"
                      onClick={() => navigate(activeModule.forgotPasswordUrl)}
                      className="text-sm font-medium text-brand-600 transition-colors hover:text-brand-700"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5">
                      <Lock className="h-4.5 w-4.5 text-slate-400" aria-hidden="true" />
                    </div>
                    <input
                      id="login-password"
                      ref={passwordRef}
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => { setPassword(e.target.value); if (fieldErrors.password) setFieldErrors((f) => ({ ...f, password: undefined })); }}
                      onKeyUp={(e) => setCapsLock(e.getModifierState ? e.getModifierState('CapsLock') : false)}
                      onBlur={() => setCapsLock(false)}
                      placeholder="Enter your password"
                      aria-invalid={Boolean(fieldErrors.password)}
                      aria-describedby={fieldErrors.password ? 'login-password-error' : capsLock ? 'login-caps' : undefined}
                      className={`${inputClass(fieldErrors.password)} pl-11 pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showPassword}
                      className="absolute inset-y-0 right-0 flex items-center rounded-r-xl pr-3.5 text-slate-400 transition-colors hover:text-slate-600 focus:outline-none focus-visible:text-brand-600"
                    >
                      {showPassword ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
                    </button>
                  </div>
                  <FieldError id="login-password-error">{fieldErrors.password}</FieldError>
                  {capsLock && !fieldErrors.password ? (
                    <p id="login-caps" className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-warning-700">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Caps Lock is on
                    </p>
                  ) : null}
                </div>

                <div className="flex items-center gap-2">
                  <label className="flex cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      aria-describedby="remember-help"
                      className="h-4 w-4 rounded border-slate-300 accent-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
                    />
                    <span className="text-sm font-medium text-slate-700">Keep me signed in</span>
                  </label>
                  <span className="group relative inline-flex">
                    <Info className="h-4 w-4 text-slate-400" aria-hidden="true" />
                    <span id="remember-help" role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 w-64 -translate-x-1/2 rounded-lg bg-slate-900 px-3 py-2 text-xs leading-relaxed text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                      Stay signed in on this device and remember your ID. Leave it unticked on a shared computer — you are signed out when the browser closes.
                    </span>
                  </span>
                </div>

                <button type="submit" disabled={loading} className={primaryButton} aria-busy={loading}>
                  {loading ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Signing in…
                    </>
                  ) : (
                    <>
                      Sign in
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </>
                  )}
                </button>
              </form>
            )}
          </div>

          <p className="mt-6 text-center text-sm text-slate-500">
            Need help signing in? <span className="font-medium text-slate-700">Contact your school or college office.</span>
          </p>

          {/* Quick Demo Pre-fill helper banner — dev builds only (import.meta.env.DEV: removed from production builds) */}
          {import.meta.env.DEV && (
            <div className="mt-6 p-4 rounded-xl bg-white border border-slate-200">
              <p className="text-xs text-slate-500 text-center flex flex-wrap items-center justify-center gap-2">
                <span>Demo credentials pre-filled.</span>
                <span className="flex items-center gap-1.5">
                  Test Password: <code className="text-xs font-semibold text-slate-700 bg-slate-50 px-2 py-0.5 rounded border border-slate-200">{demoFor(activeModule.id).password}</code>
                </span>
              </p>
            </div>
          )}

        </div>
        <p className="mt-8 text-center text-xs text-slate-400 lg:hidden">© {new Date().getFullYear()} SCOMS · All rights reserved</p>
      </main>
    </div>
  );
};

export default UnifiedLoginPage;
