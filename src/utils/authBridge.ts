export const DEFAULT_AUTH_BRIDGE_ORIGIN =
  'https://ais-pre-etcpr3id7sudduy4jvhm6j-691908371366.us-east1.run.app';

export const BRIDGE_STORAGE_KEY = 'kamuflatv_bridge_user_json';
export const BRIDGE_URL_STORAGE_KEY = 'kamuflatv_auth_bridge_origin';
export const BRIDGE_PENDING_KEY = 'kamuflatv_auth_bridge_pending';
export const BRIDGE_CHANNEL_NAME = 'kamufla_auth_bridge';
export const BRIDGE_SYNC_EVENT_KEY = 'kamufla_auth_bridge_sync_event';
export const REDIRECT_PENDING_KEY = 'kamufla_auth_redirect_pending';

export interface AuthBridgePayload {
  type: 'KAMUFLA_AUTH_BRIDGE';
  state: string;
  providerId: string;
  userJson: Record<string, unknown>;
  issuedAt: number;
}

export interface AuthBridgeQueryState {
  active: boolean;
  provider: 'google' | 'apple' | null;
  state: string;
  returnTo: string;
}

declare global {
  interface Window {
    __KAMUFLA_AUTH_BRIDGE_URL__?: string;
    __KAMUFLA_RESTORED_SESSION__?: AuthBridgePayload | null;
  }
}

export function normalizeBridgeOrigin(raw: string | null | undefined): string {
  const value = String(raw || '').trim();
  if (!value) return DEFAULT_AUTH_BRIDGE_ORIGIN;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return DEFAULT_AUTH_BRIDGE_ORIGIN;
    }
    return parsed.origin;
  } catch {
    return DEFAULT_AUTH_BRIDGE_ORIGIN;
  }
}

export function getConfiguredBridgeOrigin(): string {
  if (typeof window === 'undefined') return DEFAULT_AUTH_BRIDGE_ORIGIN;
  if (window.__KAMUFLA_AUTH_BRIDGE_URL__) {
    return normalizeBridgeOrigin(window.__KAMUFLA_AUTH_BRIDGE_URL__);
  }
  try {
    const saved = window.localStorage.getItem(BRIDGE_URL_STORAGE_KEY);
    if (saved) return normalizeBridgeOrigin(saved);
  } catch {
    // Ignore storage errors
  }
  if (window.location.protocol === 'https:' || window.location.protocol === 'http:') {
    return normalizeBridgeOrigin(window.location.origin);
  }
  return DEFAULT_AUTH_BRIDGE_ORIGIN;
}

export function saveConfiguredBridgeOrigin(origin: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BRIDGE_URL_STORAGE_KEY, normalizeBridgeOrigin(origin));
  } catch {
    // Ignore storage errors
  }
}

export function buildAuthBridgeUrl(
  origin: string,
  params: { provider: 'google' | 'apple'; state: string; returnTo?: string }
): string {
  const base = normalizeBridgeOrigin(origin);
  const url = new URL('/', base);
  url.searchParams.set('authBridge', '1');
  url.searchParams.set('provider', params.provider);
  url.searchParams.set('state', params.state);
  if (params.returnTo) {
    url.searchParams.set('returnTo', params.returnTo);
  }
  return url.toString();
}

export function parseAuthBridgeQuery(search: string): AuthBridgeQueryState {
  try {
    const params = new URLSearchParams(search || '');
    const active = params.get('authBridge') === '1';
    const rawProvider = params.get('provider');
    const provider =
      rawProvider === 'google' || rawProvider === 'apple' ? rawProvider : null;
    const state = String(params.get('state') || '').trim();
    const returnTo = String(params.get('returnTo') || '').trim();
    return { active, provider, state, returnTo };
  } catch {
    return { active: false, provider: null, state: '', returnTo: '' };
  }
}

export const PENDING_BRIDGE_TTL_MS = 15 * 60 * 1000;

export function serializePendingBridgeQuery(
  query: AuthBridgeQueryState,
  nowMs = Date.now()
): string | null {
  if (!query.active) return null;
  return JSON.stringify({
    active: true,
    provider: query.provider,
    state: query.state || '',
    returnTo: query.returnTo || '',
    savedAt: nowMs,
  });
}

export function deserializePendingBridgeQuery(
  raw: string | null | undefined,
  nowMs = Date.now()
): AuthBridgeQueryState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AuthBridgeQueryState> & { savedAt?: unknown };
    if (!parsed || parsed.active !== true) return null;
    const savedAt = typeof parsed.savedAt === 'number' ? parsed.savedAt : 0;
    if (!savedAt || nowMs - savedAt > PENDING_BRIDGE_TTL_MS) return null;
    const provider =
      parsed.provider === 'google' || parsed.provider === 'apple' ? parsed.provider : null;
    return {
      active: true,
      provider,
      state: String(parsed.state || '').trim(),
      returnTo: String(parsed.returnTo || '').trim(),
    };
  } catch {
    return null;
  }
}

export function savePendingBridgeQuery(query: AuthBridgeQueryState): void {
  if (typeof window === 'undefined') return;
  const serialized = serializePendingBridgeQuery(query);
  if (!serialized) return;
  try {
    window.sessionStorage.setItem(BRIDGE_PENDING_KEY, serialized);
  } catch {
    // Ignore storage error
  }
  try {
    window.localStorage.setItem(BRIDGE_PENDING_KEY, serialized);
  } catch {
    // Ignore storage error
  }
}

export function loadPendingBridgeQuery(nowMs = Date.now()): AuthBridgeQueryState | null {
  if (typeof window === 'undefined') return null;
  const candidates: (string | null)[] = [];
  try {
    candidates.push(window.sessionStorage.getItem(BRIDGE_PENDING_KEY));
  } catch {
    // Ignore
  }
  try {
    candidates.push(window.localStorage.getItem(BRIDGE_PENDING_KEY));
  } catch {
    // Ignore
  }
  for (const raw of candidates) {
    const parsed = deserializePendingBridgeQuery(raw, nowMs);
    if (parsed) return parsed;
  }
  return null;
}

export function clearPendingBridgeQuery(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(BRIDGE_PENDING_KEY);
  } catch {
    // Ignore
  }
  try {
    window.localStorage.removeItem(BRIDGE_PENDING_KEY);
  } catch {
    // Ignore
  }
}

export function resolveInitialBridgeQuery(search: string): AuthBridgeQueryState {
  const fromUrl = parseAuthBridgeQuery(search);
  if (fromUrl.active) {
    savePendingBridgeQuery(fromUrl);
    return fromUrl;
  }
  return loadPendingBridgeQuery() || fromUrl;
}

export function createBridgeStateToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function isHttpReturnUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function utf8ToBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToUtf8(b64u: string): string {
  const padded = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function isValidAuthBridgePayload(value: unknown): value is AuthBridgePayload {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Partial<AuthBridgePayload>;
  if (obj.type !== 'KAMUFLA_AUTH_BRIDGE') return false;
  if (!obj.userJson || typeof obj.userJson !== 'object') return false;
  const userJson = obj.userJson as Record<string, unknown>;
  if (typeof userJson.uid !== 'string' || !userJson.uid.trim()) return false;
  const sts = userJson.stsTokenManager as Record<string, unknown> | undefined;
  if (!sts || typeof sts.refreshToken !== 'string' || !sts.refreshToken.trim()) return false;
  return true;
}

export function encodeAuthBridgeToken(payload: AuthBridgePayload): string {
  return `KAMUFLA_AUTH:${utf8ToBase64Url(JSON.stringify(payload))}`;
}

export function decodeAuthBridgeToken(raw: string): AuthBridgePayload | null {
  const input = String(raw || '').trim();
  if (!input) return null;

  let encoded = input;
  const hashMatch = input.match(/kamuflaAuth=([^&#\s]+)/i);
  if (hashMatch?.[1]) {
    try {
      encoded = decodeURIComponent(hashMatch[1]);
    } catch {
      encoded = hashMatch[1];
    }
  }
  if (encoded.startsWith('KAMUFLA_AUTH:')) {
    encoded = encoded.slice('KAMUFLA_AUTH:'.length);
  }

  try {
    const parsed = JSON.parse(base64UrlToUtf8(encoded));
    return isValidAuthBridgePayload(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function injectBridgeMetaIntoHtml(
  html: string,
  origin: string,
  sessionPayload?: AuthBridgePayload | null
): string {
  const cleanOrigin = normalizeBridgeOrigin(origin);
  const lines = [`window.__KAMUFLA_AUTH_BRIDGE_URL__=${JSON.stringify(cleanOrigin)};`];
  if (sessionPayload && isValidAuthBridgePayload(sessionPayload)) {
    lines.push(`window.__KAMUFLA_RESTORED_SESSION__=${JSON.stringify(sessionPayload)};`);
  }
  const scriptTag = `<script>${lines.join('').replace(/<\/script/gi, '<\\/script')}</script>`;
  if (html.includes('</body>')) {
    return html.replace('</body>', `${scriptTag}</body>`);
  }
  return `${html}${scriptTag}`;
}
