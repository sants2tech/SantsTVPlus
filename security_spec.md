# KamuflaTV+ Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict Ownership**: Every document in `/users/{userId}` and its subcollections (`progress`, `favorites`, `blockedItems`, `categoryPrefs`, `recentChannels`) MUST belong strictly to `userId == request.auth.uid` and verify `ownerId == request.auth.uid`.
2. **Verified Email Mandate**: Only verified authenticated users (`request.auth != null && request.auth.token.email_verified == true`) may read or write user profile and library documents.
3. **Master Gate**: Subcollection single-doc reads/writes MUST verify parent ownership at `/users/{userId}` (`exists` + `data.ownerId == request.auth.uid`). Subcollection `list` queries MUST enforce `resource.data.ownerId == request.auth.uid` directly without `get()`/`exists()` calls.
4. **Immutability & Temporal Integrity**: `ownerId` and `createdAt` are immutable after creation. `createdAt == request.time` on creation and `updatedAt == request.time` on creation and update.
5. **Bounded Types & IDs**: Every document ID matches `^[a-zA-Z0-9_\-]+$` (max 128 chars). Every string field has explicit min/max `.size()` bounds; no unbounded arrays or JSON stringified blobs are permitted.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Write**: Create `/users/u1` with `request.auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: Create `/users/u1` with `request.auth.uid == 'u1'` and `email_verified: false` -> `PERMISSION_DENIED`.
3. **Cross-User Profile Read/Write**: Authenticated `u2` reads or writes `/users/u1` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection (Ghost Field)**: Create `/users/u1` with extra `isAdmin: true` -> `PERMISSION_DENIED`.
5. **OwnerId Hijack**: Create `/users/u1/progress/filmes_1` with `ownerId: 'u2'` -> `PERMISSION_DENIED`.
6. **ID Poisoning**: Write `/users/u1/progress/${'a'.repeat(300)}` or `progress/bad..id` -> `PERMISSION_DENIED`.
7. **Orphan Subcollection Write**: Create `/users/u1/favorites/fav1` when `/users/u1` parent doc does not exist -> `PERMISSION_DENIED`.
8. **Immutable Field Tampering**: Update `/users/u1` changing `ownerId` or `createdAt` -> `PERMISSION_DENIED`.
9. **Client Clock Manipulation**: Create/Update `/users/u1/progress/filmes_1` with client `Date` instead of `request.time` -> `PERMISSION_DENIED`.
10. **Value / Type Poisoning**: Update `parentalPassword` to `'abc'` (non-numeric) or `1MB` string -> `PERMISSION_DENIED`.
11. **Action-Update Bypass**: Update `/users/u1/blockedItems/b1` modifying `blockKey` or `itemId` -> `PERMISSION_DENIED`.
12. **Unscoped List Scraping**: Query `/users/u1/progress` without `where('ownerId', '==', auth.uid)` or as `u2` -> `PERMISSION_DENIED`.
