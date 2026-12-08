import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { MediaItem, MediaKind, RecentChannel } from '../types/media';
import {
  buildBlockedItemPayload,
  buildCategoryPrefPayload,
  buildFavoriteItemPayload,
  buildRecentChannelPayload,
  buildUserProfilePayload,
  buildWatchProgressPayload,
  clampString,
  sanitizeFirestoreId,
  validateParentalPin,
} from '../utils/userData';

export interface UserSyncedProfile {
  parentalPassword: string;
  autoOpenLastChannel: boolean;
  lastLiveChannel: { id: string; name: string } | null;
}

export interface UserDataCallbacks {
  onProfile: (profile: UserSyncedProfile) => void;
  onHistory: (items: MediaItem[]) => void;
  onFavorites: (ids: string[], items: MediaItem[]) => void;
  onBlockedItems: (keys: Set<string>) => void;
  onCategoryPrefs: (prefs: Record<string, boolean>) => void;
  onRecentChannels: (channels: RecentChannel[]) => void;
  onError: (error: Error) => void;
}

function safeFirestoreCall(fn: () => never, onError?: (err: Error) => void): void {
  try {
    fn();
  } catch (err) {
    const errorObj = err instanceof Error ? err : new Error(String(err));
    if (onError) onError(errorObj);
  }
}

export async function ensureUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  let snap;
  try {
    snap = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  const providerId = user.providerData?.[0]?.providerId || 'password';
  const nextEmail = clampString(user.email || '', 254);
  const nextName = clampString(user.displayName || '', 120);

  if (!snap.exists()) {
    const payload = buildUserProfilePayload({
      uid: user.uid,
      email: nextEmail,
      displayName: nextName,
      providerId,
      parentalPassword: '0000',
      autoOpenLastChannel: false,
      lastLiveChannelId: '',
      lastLiveChannelName: '',
    });
    try {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
    return;
  }

  const existing = snap.data() as Partial<{
    email: string;
    displayName: string;
    providerId: string;
  }>;
  if (
    existing.email !== nextEmail ||
    existing.displayName !== nextName ||
    existing.providerId !== providerId
  ) {
    try {
      await updateDoc(ref, {
        email: nextEmail,
        displayName: nextName,
        providerId: clampString(providerId, 64) || 'password',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }
}

export function subscribeUserData(uid: string, callbacks: UserDataCallbacks): Unsubscribe {
  const unsubscribers: Unsubscribe[] = [];

  const profilePath = `users/${uid}`;
  unsubscribers.push(
    onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Record<string, unknown>;
        const pin =
          typeof data.parentalPassword === 'string' && validateParentalPin(data.parentalPassword)
            ? data.parentalPassword
            : '0000';
        const autoOpenLastChannel = Boolean(data.autoOpenLastChannel);
        const lastId = typeof data.lastLiveChannelId === 'string' ? data.lastLiveChannelId : '';
        const lastName = typeof data.lastLiveChannelName === 'string' ? data.lastLiveChannelName : '';
        callbacks.onProfile({
          parentalPassword: pin,
          autoOpenLastChannel,
          lastLiveChannel: lastId ? { id: lastId, name: lastName || lastId } : null,
        });
      },
      (err) => {
        safeFirestoreCall(
          () => handleFirestoreError(err, OperationType.GET, profilePath),
          callbacks.onError
        );
      }
    )
  );

  const progressPath = `users/${uid}/progress`;
  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'progress'), where('ownerId', '==', uid)),
      (snap) => {
        const entries = snap.docs
          .map((d) => {
            const data = d.data() as Record<string, unknown>;
            const ts = data.updatedAt as Timestamp | undefined;
            const updatedMs = ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
            const item: MediaItem = {
              id: String(data.itemId || ''),
              stream_id: data.view === 'series' ? undefined : String(data.itemId || ''),
              series_id: data.view === 'series' ? String(data.itemId || '') : undefined,
              name: String(data.name || ''),
              stream_icon: String(data.poster || ''),
              cover: String(data.poster || ''),
              category_id: String(data.categoryId || ''),
              _view: (data.view as MediaKind) || 'filmes',
              _progress: Number(data.progress) || 0,
              _duration: Number(data.duration) || 0,
              _resumeUrl: String(data.resumeUrl || ''),
              _resumeTitle: String(data.resumeTitle || ''),
              _srcType: (data.srcType as 'movie' | 'series' | 'tv') || 'movie',
              _srcId: String(data.srcId || ''),
            };
            return { item, updatedMs };
          })
          .sort((a, b) => b.updatedMs - a.updatedMs)
          .slice(0, 20)
          .map((entry) => entry.item);

        callbacks.onHistory(entries);
      },
      (err) => {
        safeFirestoreCall(
          () => handleFirestoreError(err, OperationType.LIST, progressPath),
          callbacks.onError
        );
      }
    )
  );

  const favPath = `users/${uid}/favorites`;
  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'favorites'), where('ownerId', '==', uid)),
      (snap) => {
        const items: MediaItem[] = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const view = (data.view as MediaKind) || 'filmes';
          return {
            id: String(data.itemId || ''),
            stream_id: view === 'series' ? undefined : String(data.itemId || ''),
            series_id: view === 'series' ? String(data.itemId || '') : undefined,
            name: String(data.name || ''),
            stream_icon: String(data.poster || ''),
            cover: String(data.poster || ''),
            category_id: String(data.categoryId || ''),
            _view: view,
          };
        });
        const ids = items.map((it) => String(it.id || '')).filter(Boolean);
        callbacks.onFavorites(ids, items);
      },
      (err) => {
        safeFirestoreCall(
          () => handleFirestoreError(err, OperationType.LIST, favPath),
          callbacks.onError
        );
      }
    )
  );

  const blockedPath = `users/${uid}/blockedItems`;
  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'blockedItems'), where('ownerId', '==', uid)),
      (snap) => {
        const keys = new Set<string>();
        snap.docs.forEach((d) => {
          const data = d.data() as Record<string, unknown>;
          if (typeof data.blockKey === 'string' && data.blockKey) {
            keys.add(data.blockKey);
          }
        });
        callbacks.onBlockedItems(keys);
      },
      (err) => {
        safeFirestoreCall(
          () => handleFirestoreError(err, OperationType.LIST, blockedPath),
          callbacks.onError
        );
      }
    )
  );

  const prefsPath = `users/${uid}/categoryPrefs`;
  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'categoryPrefs'), where('ownerId', '==', uid)),
      (snap) => {
        const prefs: Record<string, boolean> = {};
        snap.docs.forEach((d) => {
          const data = d.data() as Record<string, unknown>;
          if (typeof data.prefKey === 'string' && typeof data.blocked === 'boolean') {
            prefs[data.prefKey] = data.blocked;
          }
        });
        callbacks.onCategoryPrefs(prefs);
      },
      (err) => {
        safeFirestoreCall(
          () => handleFirestoreError(err, OperationType.LIST, prefsPath),
          callbacks.onError
        );
      }
    )
  );

  const recentPath = `users/${uid}/recentChannels`;
  unsubscribers.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'recentChannels'), where('ownerId', '==', uid)),
      (snap) => {
        const channels: RecentChannel[] = snap.docs
          .map((d) => {
            const data = d.data() as Record<string, unknown>;
            return {
              id: String(data.channelId || ''),
              name: String(data.name || ''),
              at: Number(data.watchedAtMs) || 0,
            };
          })
          .filter((ch) => Boolean(ch.id))
          .sort((a, b) => b.at - a.at)
          .slice(0, 20);
        callbacks.onRecentChannels(channels);
      },
      (err) => {
        safeFirestoreCall(
          () => handleFirestoreError(err, OperationType.LIST, recentPath),
          callbacks.onError
        );
      }
    )
  );

  return () => {
    unsubscribers.forEach((unsub) => unsub());
  };
}

export async function upsertWatchProgress(params: {
  uid: string;
  item: MediaItem;
  view: MediaKind;
  progress: number;
  duration: number;
  resumeUrl: string;
  resumeTitle: string;
  srcType?: 'movie' | 'series' | 'tv';
  srcId?: string;
}): Promise<void> {
  const payload = buildWatchProgressPayload(params);
  const docId = sanitizeFirestoreId(`${payload.view}:${payload.itemId}`);
  const path = `users/${params.uid}/progress/${docId}`;
  const ref = doc(db, 'users', params.uid, 'progress', docId);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (!snap.exists()) {
    try {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  } else {
    try {
      await updateDoc(ref, {
        name: payload.name,
        poster: payload.poster,
        categoryId: payload.categoryId,
        progress: payload.progress,
        duration: payload.duration,
        resumeUrl: payload.resumeUrl,
        resumeTitle: payload.resumeTitle,
        srcType: payload.srcType,
        srcId: payload.srcId,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }
}

export async function deleteWatchProgress(
  uid: string,
  view: MediaKind,
  rawItemId: string
): Promise<void> {
  const docId = sanitizeFirestoreId(`${view}:${rawItemId}`);
  const path = `users/${uid}/progress/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'progress', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function setFavoriteInFirestore(
  uid: string,
  item: MediaItem,
  view: MediaKind,
  shouldFavorite: boolean
): Promise<void> {
  const payload = buildFavoriteItemPayload(uid, item, view);
  const docId = sanitizeFirestoreId(`${payload.view}:${payload.itemId}`);
  const path = `users/${uid}/favorites/${docId}`;
  const ref = doc(db, 'users', uid, 'favorites', docId);

  if (!shouldFavorite) {
    try {
      await deleteDoc(ref);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
    return;
  }

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (!snap.exists()) {
    try {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  } else {
    try {
      await updateDoc(ref, {
        name: payload.name,
        poster: payload.poster,
        categoryId: payload.categoryId,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }
}

export async function setBlockedItemInFirestore(
  uid: string,
  blockKey: string,
  item: MediaItem | null,
  view: MediaKind,
  fallbackId: string,
  shouldBlock: boolean
): Promise<void> {
  const docId = sanitizeFirestoreId(blockKey);
  const path = `users/${uid}/blockedItems/${docId}`;
  const ref = doc(db, 'users', uid, 'blockedItems', docId);

  if (!shouldBlock) {
    try {
      await deleteDoc(ref);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
    return;
  }

  const payload = buildBlockedItemPayload(uid, blockKey, item, view, fallbackId);
  let snap;
  try {
    snap = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (!snap.exists()) {
    try {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  } else {
    try {
      await updateDoc(ref, {
        itemName: payload.itemName,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }
}

export async function setCategoryPrefInFirestore(
  uid: string,
  prefKey: string,
  blocked: boolean
): Promise<void> {
  const docId = sanitizeFirestoreId(prefKey);
  const path = `users/${uid}/categoryPrefs/${docId}`;
  const ref = doc(db, 'users', uid, 'categoryPrefs', docId);
  const payload = buildCategoryPrefPayload(uid, prefKey, blocked);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (!snap.exists()) {
    try {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  } else {
    try {
      await updateDoc(ref, {
        blocked: payload.blocked,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }
}

export async function upsertRecentChannelInFirestore(
  uid: string,
  entry: RecentChannel
): Promise<void> {
  const payload = buildRecentChannelPayload(uid, entry);
  const docId = sanitizeFirestoreId(payload.channelId);
  const path = `users/${uid}/recentChannels/${docId}`;
  const ref = doc(db, 'users', uid, 'recentChannels', docId);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (!snap.exists()) {
    try {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  } else {
    try {
      await updateDoc(ref, {
        name: payload.name,
        watchedAtMs: payload.watchedAtMs,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }
}

export async function updateLastLiveChannelInFirestore(
  uid: string,
  channelId: string,
  channelName: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      lastLiveChannelId: clampString(channelId, 128),
      lastLiveChannelName: clampString(channelName, 160),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateParentalPinInFirestore(uid: string, nextPin: string): Promise<void> {
  if (!validateParentalPin(nextPin)) {
    throw new Error('A senha deve ter de 4 a 12 dígitos numéricos.');
  }
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      parentalPassword: nextPin,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateAutoOpenLastChannelInFirestore(
  uid: string,
  enabled: boolean
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      autoOpenLastChannel: Boolean(enabled),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
