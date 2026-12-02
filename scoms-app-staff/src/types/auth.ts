export interface EnabledModule {
  key: string;
  name: string;
  enabled: boolean;
  permissions?: string[];
}

export interface Institution {
  id: string;
  name: string;
  code: string;
  type: string;
  logo: string | null;
  enabledModules?: EnabledModule[] | string[];
}

export interface StaffSummary {
  id: string;
  employeeCode: string;
  /** Present from the gateway version that returns them (older: undefined) */
  firstName?: string;
  lastName?: string;
  designation: string;
  department?: { name: string } | null;
}

export interface AuthUser {
  id: string;
  email: string | null;
  mobile: string | null;
  /** the 6-digit SCOMS ID — students and staff (not parents); used to sign in */
  scomsId?: string | null;
  admissionNumber: string | null;
  employeeCode: string | null;
  userCode?: string;
  avatar: string | null;
  role: string;
  status: string;
  /** signed in with a temporary password: the app asks for a new one before anything else */
  mustChangePassword?: boolean;
  institutionId: string | null;
  institutionName?: string | null;
  institution?: Institution;
  staff?: StaffSummary | null;
  /** What this role may do (GET /auth/me) — e.g. 'events.manage'; screens hide actions the role cannot use. */
  permissions?: string[] | null;
}

/** Login codes are on for this portal: no session yet — the 6-digit code was sent (SMS, or email). */
export interface LoginChallenge {
  otpRequired: true;
  challengeId: string;
  channel: 'SMS' | 'EMAIL';
  sentTo: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
}

export interface LoginResponse {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
  redirectUrl: string;
}

export interface RefreshResponse {
  accessToken: string;
  refreshToken: string;
}
