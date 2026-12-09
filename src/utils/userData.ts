import type { MediaItem, MediaKind, RecentChannel } from '../types/media';
import { itemId, itemName } from './catalog';

export const BLUEPRINT_LIMITS = {
  ID_MAX: 128,
  EMAIL_MAX: 254,
  DISPLAY_NAME_MAX: 120,
  PROVIDER_ID_MAX: 64,
  PIN_MIN: 4,
  PIN_MAX: 12,
  LIVE_CHANNEL_NAME_MAX: 160,
  ITEM_NAME_MAX: 200,
  POSTER_MAX: 600,
  RESUME_URL_MAX: 1000,
  RESUME_TITLE_MAX: 220,
  SRC_ID_MAX: 160,
  KEY_MAX: 160,
} as const;

export const VALID_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
export const VALID_PIN_REGEX = /^[0-9]{4,12}$/;
export const VALID_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function clampString(value: unknown, maxLen: number, fallback = ''): string {
  const str = typeof value === 'string' ? value : value == null ? fallback : String(value);
  return str.length > maxLen ? str.slice(0, maxLen) : str;
}

export function validateEmail(email: string): boolean {
  const trimmed = email.trim();
  return trimmed.length > 0 && trimmed.length <= BLUEPRINT_LIMITS.EMAIL_MAX && VALID_EMAIL_REGEX.test(trimmed);
}

export function validateAuthPassword(password: string): string | null {
  if (!password || password.length < 6) {
    return 'A senha deve ter pelo menos 6 caracteres.';
  }
  if (password.length > 128) {
    return 'A senha deve ter no máximo 128 caracteres.';
  }
  return null;
}

export function validateParentalPin(pin: string): boolean {
  return VALID_PIN_REGEX.test(pin);
}

function fnv1aHex(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function sanitizeFirestoreId(raw: string): string {
  const source = String(raw || 'item');
  const cleaned = source.replace(/[^a-zA-Z0-9_-]/g, '_');
  const hash = fnv1aHex(source);
  const needsHash = cleaned !== source || cleaned.length === 0 || cleaned.length > BLUEPRINT_LIMITS.ID_MAX;
  if (!needsHash && VALID_ID_REGEX.test(cleaned)) {
    return cleaned;
  }
  const base = (cleaned || 'item').slice(0, BLUEPRINT_LIMITS.ID_MAX - hash.length - 1);
  return `${base}_${hash}`;
}

export interface UserProfileDocData {
  ownerId: string;
  email: string;
  displayName: string;
  providerId: string;
  parentalPassword: string;
  autoOpenLastChannel: boolean;
  lastLiveChannelId: string;
  lastLiveChannelName: string;
}

export function buildUserProfilePayload(params: {
  uid: string;
  email?: string | null;
  displayName?: string | null;
  providerId?: string | null;
  parentalPassword?: string;
  autoOpenLastChannel?: boolean;
  lastLiveChannelId?: string;
  lastLiveChannelName?: string;
}): UserProfileDocData {
  const pin = validateParentalPin(params.parentalPassword || '') ? String(params.parentalPassword) : '0000';
  return {
    ownerId: clampString(params.uid, BLUEPRINT_LIMITS.ID_MAX),
    email: clampString(params.email || '', BLUEPRINT_LIMITS.EMAIL_MAX),
    displayName: clampString(params.displayName || '', BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
    providerId: clampString(params.providerId || 'password', BLUEPRINT_LIMITS.PROVIDER_ID_MAX) || 'password',
    parentalPassword: pin,
    autoOpenLastChannel: Boolean(params.autoOpenLastChannel),
    lastLiveChannelId: clampString(params.lastLiveChannelId || '', BLUEPRINT_LIMITS.ID_MAX),
    lastLiveChannelName: clampString(params.lastLiveChannelName || '', BLUEPRINT_LIMITS.LIVE_CHANNEL_NAME_MAX),
  };
}

export interface WatchProgressDocData {
  ownerId: string;
  itemId: string;
  view: 'filmes' | 'series' | 'canais';
  name: string;
  poster: string;
  categoryId: string;
  progress: number;
  duration: number;
  resumeUrl: string;
  resumeTitle: string;
  srcType: 'movie' | 'series' | 'tv';
  srcId: string;
}

export function normalizeMediaView(view: MediaKind | string | undefined): 'filmes' | 'series' | 'canais' {
  if (view === 'series' || view === 'canais') return view;
  return 'filmes';
}

export function buildWatchProgressPayload(params: {
  uid: string;
  item: MediaItem;
  view: MediaKind;
  progress: number;
  duration: number;
  resumeUrl: string;
  resumeTitle: string;
  srcType?: 'movie' | 'series' | 'tv';
  srcId?: string;
}): WatchProgressDocData {
  const id = clampString(itemId(params.item) || 'unknown', BLUEPRINT_LIMITS.ID_MAX) || 'unknown';
  const normalizedView = normalizeMediaView(params.item._view || params.view);
  const srcType: 'movie' | 'series' | 'tv' =
    params.srcType ||
    params.item._srcType ||
    (normalizedView === 'series' ? 'series' : normalizedView === 'canais' ? 'tv' : 'movie');
  const srcId =
    clampString(params.srcId || params.item._srcId || id, BLUEPRINT_LIMITS.SRC_ID_MAX) || id;

  return {
    ownerId: clampString(params.uid, BLUEPRINT_LIMITS.ID_MAX),
    itemId: id,
    view: normalizedView,
    name: clampString(itemName(params.item), BLUEPRINT_LIMITS.ITEM_NAME_MAX) || 'Sem título',
    poster: clampString(
      params.item.stream_icon || params.item.cover || params.item.movie_image || '',
      BLUEPRINT_LIMITS.POSTER_MAX
    ),
    categoryId: clampString(
      params.item.category_id != null ? String(params.item.category_id) : '',
      BLUEPRINT_LIMITS.ID_MAX
    ),
    progress: Number.isFinite(params.progress) && params.progress >= 0 ? params.progress : 0,
    duration: Number.isFinite(params.duration) && params.duration >= 0 ? params.duration : 0,
    resumeUrl: clampString(params.resumeUrl || '', BLUEPRINT_LIMITS.RESUME_URL_MAX),
    resumeTitle: clampString(params.resumeTitle || itemName(params.item), BLUEPRINT_LIMITS.RESUME_TITLE_MAX),
    srcType,
    srcId,
  };
}

export interface FavoriteItemDocData {
  ownerId: string;
  itemId: string;
  view: 'filmes' | 'series' | 'canais';
  name: string;
  poster: string;
  categoryId: string;
}

export function buildFavoriteItemPayload(
  uid: string,
  item: MediaItem,
  view: MediaKind
): FavoriteItemDocData {
  const id = clampString(itemId(item) || 'unknown', BLUEPRINT_LIMITS.ID_MAX) || 'unknown';
  return {
    ownerId: clampString(uid, BLUEPRINT_LIMITS.ID_MAX),
    itemId: id,
    view: normalizeMediaView(item._view || view),
    name: clampString(itemName(item), BLUEPRINT_LIMITS.ITEM_NAME_MAX) || 'Sem título',
    poster: clampString(
      item.stream_icon || item.cover || item.movie_image || '',
      BLUEPRINT_LIMITS.POSTER_MAX
    ),
    categoryId: clampString(
      item.category_id != null ? String(item.category_id) : '',
      BLUEPRINT_LIMITS.ID_MAX
    ),
  };
}

export interface BlockedItemDocData {
  ownerId: string;
  blockKey: string;
  itemId: string;
  view: 'filmes' | 'series' | 'canais';
  itemName: string;
}

export function buildBlockedItemPayload(
  uid: string,
  blockKey: string,
  item: MediaItem | null,
  view: MediaKind,
  fallbackId = ''
): BlockedItemDocData {
  const id = clampString((item ? itemId(item) : fallbackId) || 'unknown', BLUEPRINT_LIMITS.ID_MAX) || 'unknown';
  return {
    ownerId: clampString(uid, BLUEPRINT_LIMITS.ID_MAX),
    blockKey: clampString(blockKey, BLUEPRINT_LIMITS.KEY_MAX),
    itemId: id,
    view: normalizeMediaView(item?._view || view),
    itemName: clampString(item ? itemName(item) : fallbackId, BLUEPRINT_LIMITS.ITEM_NAME_MAX),
  };
}

export interface CategoryPrefDocData {
  ownerId: string;
  prefKey: string;
  blocked: boolean;
}

export function buildCategoryPrefPayload(
  uid: string,
  prefKey: string,
  blocked: boolean
): CategoryPrefDocData {
  return {
    ownerId: clampString(uid, BLUEPRINT_LIMITS.ID_MAX),
    prefKey: clampString(prefKey, BLUEPRINT_LIMITS.KEY_MAX),
    blocked: Boolean(blocked),
  };
}

export interface RecentChannelDocData {
  ownerId: string;
  channelId: string;
  name: string;
  watchedAtMs: number;
}

export function buildRecentChannelPayload(uid: string, entry: RecentChannel): RecentChannelDocData {
  return {
    ownerId: clampString(uid, BLUEPRINT_LIMITS.ID_MAX),
    channelId: clampString(entry.id || 'unknown', BLUEPRINT_LIMITS.ID_MAX) || 'unknown',
    name: clampString(entry.name || 'Canal ao Vivo', BLUEPRINT_LIMITS.ITEM_NAME_MAX) || 'Canal ao Vivo',
    watchedAtMs: Number.isFinite(entry.at) && entry.at >= 0 ? entry.at : Date.now(),
  };
}

export function translateFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/invalid-email':
      return 'O e-mail informado não é válido.';
    case 'auth/email-already-in-use':
      return 'Este e-mail já está cadastrado. Tente entrar ou recuperar sua senha.';
    case 'auth/weak-password':
      return 'A senha é muito fraca. Use pelo menos 6 caracteres.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'E-mail ou senha incorretos.';
    case 'auth/too-many-requests':
      return 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.';
    case 'auth/popup-closed-by-user':
      return 'O login foi cancelado antes da conclusão.';
    case 'auth/popup-blocked':
      return 'O navegador bloqueou a janela de login. Permita pop-ups para continuar.';
    case 'auth/account-exists-with-different-credential':
      return 'Já existe uma conta com este e-mail usando outro método de login.';
    case 'auth/operation-not-allowed':
      return 'Este método de login ainda precisa ser ativado no Firebase Console (Authentication → Sign-in method).';
    case 'auth/unauthorized-domain': {
      // Isto não se resolve por código: o domínio tem de ser autorizado no
      // Firebase Console (ver o relatório). Incluímos o domínio real para o
      // utilizador saber exatamente o que adicionar.
      const host =
        typeof window !== 'undefined' && window.location?.hostname
          ? window.location.hostname
          : 'este domínio';
      return `Este domínio (${host}) precisa ser autorizado no Firebase Console: Authentication → Settings → Authorized domains → Add domain → ${host}. Para este site, autorize santstv-plus.vercel.app (e também santstv-plus-sants8.vercel.app, se usar esse endereço). Depois de guardar, tente entrar novamente.`;
    }
    case 'auth/network-request-failed':
      return 'Falha de conexão. Verifique sua internet e tente novamente.';
    default:
      return error instanceof Error && error.message
        ? error.message
        : 'Não foi possível concluir a autenticação. Tente novamente.';
  }
}
