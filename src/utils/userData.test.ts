import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLUEPRINT_LIMITS,
  VALID_ID_REGEX,
  buildBlockedItemPayload,
  buildUserProfilePayload,
  buildWatchProgressPayload,
  normalizeMediaView,
  sanitizeFirestoreId,
  translateFirebaseAuthError,
  validateAuthPassword,
  validateEmail,
  validateParentalPin,
} from './userData';

test('validateEmail accepts valid emails and rejects invalid ones', () => {
  assert.equal(validateEmail('usuario@exemplo.com'), true);
  assert.equal(validateEmail('nome.sobrenome+tv@gmail.com'), true);
  assert.equal(validateEmail('invalido'), false);
  assert.equal(validateEmail('sem-dominio@'), false);
  assert.equal(validateEmail('@sem-usuario.com'), false);
  assert.equal(validateEmail(''), false);
});

test('validateAuthPassword enforces minimum and maximum lengths', () => {
  assert.equal(validateAuthPassword('12345'), 'A senha deve ter pelo menos 6 caracteres.');
  assert.equal(validateAuthPassword('123456'), null);
  assert.equal(validateAuthPassword('a'.repeat(129)), 'A senha deve ter no máximo 128 caracteres.');
});

test('validateParentalPin enforces 4-12 numeric digits', () => {
  assert.equal(validateParentalPin('0000'), true);
  assert.equal(validateParentalPin('123456789012'), true);
  assert.equal(validateParentalPin('123'), false);
  assert.equal(validateParentalPin('abcd'), false);
});

test('sanitizeFirestoreId always yields valid, bounded Firestore document IDs without collisions', () => {
  const a = sanitizeFirestoreId('filmes:tt1234567');
  const b = sanitizeFirestoreId('filmes_tt1234567');
  assert.match(a, VALID_ID_REGEX);
  assert.match(b, VALID_ID_REGEX);
  assert.notEqual(a, b);

  const longId = sanitizeFirestoreId('x'.repeat(300));
  assert.ok(longId.length <= BLUEPRINT_LIMITS.ID_MAX);
  assert.match(longId, VALID_ID_REGEX);
});

test('payload builders clamp strings and normalize values to match firebase-blueprint limits', () => {
  const profile = buildUserProfilePayload({
    uid: 'user-123',
    email: 'a'.repeat(300),
    displayName: 'n'.repeat(200),
    parentalPassword: 'bad-pin',
    autoOpenLastChannel: true,
  });
  assert.equal(profile.parentalPassword, '0000');
  assert.equal(profile.email.length, BLUEPRINT_LIMITS.EMAIL_MAX);
  assert.equal(profile.displayName.length, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);

  assert.equal(normalizeMediaView('kids'), 'filmes');
  const progress = buildWatchProgressPayload({
    uid: 'user-123',
    item: { id: 'tt999', name: 'Filme Teste', stream_icon: 'https://img.example/p.jpg' },
    view: 'filmes',
    progress: -10,
    duration: 1200,
    resumeUrl: 'https://cdn.example/video.m3u8',
    resumeTitle: 'Filme Teste',
  });
  assert.equal(progress.view, 'filmes');
  assert.equal(progress.progress, 0);
  assert.equal(progress.duration, 1200);

  const blocked = buildBlockedItemPayload('user-123', 'series:tt1', { series_id: 'tt1', name: 'Série' }, 'series');
  assert.equal(blocked.view, 'series');
  assert.equal(blocked.itemId, 'tt1');
});

test('translateFirebaseAuthError maps common codes to clear Portuguese guidance', () => {
  assert.match(translateFirebaseAuthError({ code: 'auth/operation-not-allowed' }), /Firebase Console/);
  assert.match(translateFirebaseAuthError({ code: 'auth/email-already-in-use' }), /cadastrado/);
});

test('translateFirebaseAuthError unauthorized-domain names the domain to authorise', () => {
  const msg = translateFirebaseAuthError({ code: 'auth/unauthorized-domain' });
  assert.match(msg, /Authorized domains/);
  assert.match(msg, /Add domain/);
  // O domínio exato a autorizar no Firebase Console.
  assert.match(msg, /santstv-plus\.vercel\.app/);
});
