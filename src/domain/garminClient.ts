import type { GarminWorkout } from './garminWorkout';

/**
 * Unofficial Garmin Connect client, following the mobile SSO and
 * workout-service calls used by python-garminconnect. Not verified
 * against a live account from this repository.
 */

export const GARMIN_SSO = 'https://sso.garmin.com';
export const GARMIN_IOS_SERVICE = 'https://mobile.integration.garmin.com/gcm/ios';
export const GARMIN_IOS_CLIENT = 'GCM_IOS_DARK';
export const GARMIN_DI_TOKEN_URL = 'https://diauth.garmin.com/di-oauth2-service/oauth/token';
export const GARMIN_DI_GRANT = 'https://connectapi.garmin.com/di-oauth2-service/oauth/grant/service_ticket';
export const GARMIN_API = 'https://connectapi.garmin.com';
export const GARMIN_DI_CLIENTS = [
  'GARMIN_CONNECT_MOBILE_ANDROID_DI_2025Q2',
  'GARMIN_CONNECT_MOBILE_ANDROID_DI_2024Q4',
  'GARMIN_CONNECT_MOBILE_ANDROID_DI',
  'GARMIN_CONNECT_MOBILE_IOS_DI',
] as const;

const IOS_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const NATIVE_UA = 'GCM-Android-5.23';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type GarminTokens = {
  accessToken: string;
  refreshToken: string;
  clientId: string;
};

export type MfaPending = {
  cookies: Record<string, string>;
  method: string;
  loginParams: Record<string, string>;
  serviceUrl: string;
};

export type LoginResult =
  | { status: 'ok'; tokens: GarminTokens }
  | { status: 'mfa'; pending: MfaPending; method: string };

export class CookieJar {
  readonly values = new Map<string, string>();

  absorb(response: Response): void {
    const listed = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
    const cookies = listed.length > 0 ? listed : headerList(response.headers.get('set-cookie'));
    for (const cookie of cookies) {
      const pair = cookie.split(';')[0] ?? '';
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      this.values.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }

  header(): string {
    return [...this.values.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  toJSON(): Record<string, string> {
    return Object.fromEntries(this.values);
  }

  static fromJSON(raw: Record<string, string>): CookieJar {
    const jar = new CookieJar();
    for (const [name, value] of Object.entries(raw)) jar.values.set(name, value);
    return jar;
  }
}

function headerList(value: string | null): string[] {
  if (!value) return [];
  return value.split(/,(?=[^;]+=[^;]+)/);
}

async function pause(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function basic(clientId: string): string {
  return `Basic ${btoa(`${clientId}:`)}`;
}

export function tokenExpiresSoon(accessToken: string, now = Date.now()): boolean {
  const parts = accessToken.split('.');
  const payload = parts[1];
  if (!payload) return true;
  try {
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: unknown };
    const exp = typeof json.exp === 'number' ? json.exp : Number.NaN;
    if (!Number.isFinite(exp)) return true;
    return now / 1000 > exp - 900;
  } catch {
    return true;
  }
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error(`Garmin returned a non-JSON response (${response.status}).`);
  }
}

function statusType(body: Record<string, unknown>): string {
  const status = body.responseStatus;
  if (status && typeof status === 'object' && 'type' in status) return String(status.type);
  return '';
}

export async function loginWithPassword(
  fetchImpl: FetchLike,
  email: string,
  password: string,
  delayMs = 2000,
): Promise<LoginResult> {
  const jar = new CookieJar();
  const signin = new URL(`${GARMIN_SSO}/mobile/sso/en_US/sign-in`);
  signin.searchParams.set('clientId', GARMIN_IOS_CLIENT);
  signin.searchParams.set('service', GARMIN_IOS_SERVICE);
  const page = await fetchImpl(signin.toString(), {
    headers: { 'User-Agent': IOS_UA, Accept: 'text/html' },
  });
  jar.absorb(page);
  if (page.status === 403 || page.status === 429) {
    throw new Error(`Garmin blocked the sign-in page (${page.status}). A datacentre address is often refused.`);
  }
  await pause(delayMs);

  const loginUrl = new URL(`${GARMIN_SSO}/mobile/api/login`);
  loginUrl.searchParams.set('clientId', GARMIN_IOS_CLIENT);
  loginUrl.searchParams.set('locale', 'en-US');
  loginUrl.searchParams.set('service', GARMIN_IOS_SERVICE);
  const headers: Record<string, string> = {
    'User-Agent': IOS_UA,
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Origin: GARMIN_SSO,
    Referer: signin.toString(),
  };
  const cookie = jar.header();
  if (cookie) headers.Cookie = cookie;
  const posted = await fetchImpl(loginUrl.toString(), {
    method: 'POST',
    headers,
    body: JSON.stringify({ username: email, password, rememberMe: true, captchaToken: '' }),
  });
  jar.absorb(posted);
  const body = await readJson(posted);
  const kind = statusType(body);
  if (kind === 'MFA_REQUIRED') {
    const info = body.customerMfaInfo;
    const method = info && typeof info === 'object' && 'mfaLastMethodUsed' in info
      ? String(info.mfaLastMethodUsed)
      : 'email';
    return {
      status: 'mfa',
      method,
      pending: {
        cookies: jar.toJSON(),
        method,
        loginParams: {
          clientId: GARMIN_IOS_CLIENT,
          locale: 'en-US',
          service: GARMIN_IOS_SERVICE,
        },
        serviceUrl: GARMIN_IOS_SERVICE,
      },
    };
  }
  if (kind === 'INVALID_USERNAME_PASSWORD') {
    throw new Error('Garmin refused the email or password.');
  }
  if (kind !== 'SUCCESSFUL' || typeof body.serviceTicketId !== 'string') {
    throw new Error(kind === 'CAPTCHA_REQUIRED'
      ? 'Garmin asked for a captcha. This login path cannot complete that challenge.'
      : `Garmin login did not succeed (${kind || posted.status}).`);
  }
  return { status: 'ok', tokens: await exchangeTicket(fetchImpl, body.serviceTicketId, GARMIN_IOS_SERVICE) };
}

export async function completeMfa(fetchImpl: FetchLike, pending: MfaPending, code: string): Promise<GarminTokens> {
  const jar = CookieJar.fromJSON(pending.cookies);
  const url = new URL(`${GARMIN_SSO}/mobile/api/mfa/verifyCode`);
  for (const [key, value] of Object.entries(pending.loginParams)) url.searchParams.set(key, value);
  const headers: Record<string, string> = {
    'User-Agent': IOS_UA,
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Origin: GARMIN_SSO,
  };
  const cookie = jar.header();
  if (cookie) headers.Cookie = cookie;
  const response = await fetchImpl(url.toString(), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      mfaMethod: pending.method,
      mfaVerificationCode: code,
      rememberMyBrowser: true,
      reconsentList: [],
      mfaSetup: false,
    }),
  });
  const body = await readJson(response);
  if (statusType(body) !== 'SUCCESSFUL' || typeof body.serviceTicketId !== 'string') {
    throw new Error('Garmin did not accept that verification code.');
  }
  return exchangeTicket(fetchImpl, body.serviceTicketId, pending.serviceUrl);
}

export async function exchangeTicket(fetchImpl: FetchLike, ticket: string, serviceUrl: string): Promise<GarminTokens> {
  let lastStatus = 0;
  for (const clientId of GARMIN_DI_CLIENTS) {
    const response = await fetchImpl(GARMIN_DI_TOKEN_URL, {
      method: 'POST',
      headers: {
        Authorization: basic(clientId),
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': NATIVE_UA,
      },
      body: new URLSearchParams({
        client_id: clientId,
        service_ticket: ticket,
        grant_type: GARMIN_DI_GRANT,
        service_url: serviceUrl,
      }),
    });
    lastStatus = response.status;
    if (!response.ok) continue;
    const data = await readJson(response);
    if (typeof data.access_token !== 'string' || typeof data.refresh_token !== 'string') continue;
    return { accessToken: data.access_token, refreshToken: data.refresh_token, clientId };
  }
  throw new Error(`Garmin token exchange failed (${lastStatus || 'no response'}).`);
}

export async function refreshTokens(fetchImpl: FetchLike, tokens: GarminTokens): Promise<GarminTokens> {
  const response = await fetchImpl(GARMIN_DI_TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: basic(tokens.clientId),
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': NATIVE_UA,
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: tokens.clientId,
      refresh_token: tokens.refreshToken,
    }),
  });
  if (!response.ok) throw new Error(`Garmin token refresh failed (${response.status}).`);
  const data = await readJson(response);
  if (typeof data.access_token !== 'string') throw new Error('Garmin token refresh returned no access token.');
  return {
    accessToken: data.access_token,
    refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : tokens.refreshToken,
    clientId: tokens.clientId,
  };
}

function apiHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'User-Agent': NATIVE_UA,
    NK: 'NT',
  };
}

export type ScheduleResult = {
  workoutId: number;
  workoutScheduleId: number | null;
  date: string;
};

export async function createAndScheduleWorkout(
  fetchImpl: FetchLike,
  accessToken: string,
  workout: GarminWorkout,
  date: string,
): Promise<ScheduleResult> {
  const created = await fetchImpl(`${GARMIN_API}/workout-service/workout`, {
    method: 'POST',
    headers: apiHeaders(accessToken),
    body: JSON.stringify(workout),
  });
  const createdBody = await readJson(created);
  const workoutId = typeof createdBody.workoutId === 'number' ? createdBody.workoutId : Number(createdBody.workoutId);
  if (!created.ok || !Number.isFinite(workoutId)) {
    throw new Error(`Garmin did not create the workout (${created.status}).`);
  }
  const scheduled = await fetchImpl(`${GARMIN_API}/workout-service/schedule/${workoutId}`, {
    method: 'POST',
    headers: apiHeaders(accessToken),
    body: JSON.stringify({ date }),
  });
  let scheduledBody: Record<string, unknown> = {};
  try {
    scheduledBody = await readJson(scheduled);
  } catch {
    scheduledBody = {};
  }
  if (!scheduled.ok) {
    throw new Error(`Workout ${workoutId} was created, but Garmin did not schedule it (${scheduled.status}).`);
  }
  const scheduleId = typeof scheduledBody.workoutScheduleId === 'number' ? scheduledBody.workoutScheduleId : null;
  return { workoutId, workoutScheduleId: scheduleId, date };
}
