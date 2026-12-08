import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuthBridgeUrl,
  createBridgeStateToken,
  decodeAuthBridgeToken,
  DEFAULT_AUTH_BRIDGE_ORIGIN,
  deserializePendingBridgeQuery,
  encodeAuthBridgeToken,
  injectBridgeMetaIntoHtml,
  isHttpReturnUrl,
  normalizeBridgeOrigin,
  parseAuthBridgeQuery,
  PENDING_BRIDGE_TTL_MS,
  serializePendingBridgeQuery,
  type AuthBridgePayload,
} from './authBridge';

test('normalizeBridgeOrigin accepts http/https origins and falls back safely', () => {
  assert.equal(normalizeBridgeOrigin('https://example.com/some/path?x=1'), 'https://example.com');
  assert.equal(normalizeBridgeOrigin('http://localhost:3000/abc'), 'http://localhost:3000');
  assert.equal(normalizeBridgeOrigin('file:///C:/KamuflaTV.html'), DEFAULT_AUTH_BRIDGE_ORIGIN);
  assert.equal(normalizeBridgeOrigin('javascript:alert(1)'), DEFAULT_AUTH_BRIDGE_ORIGIN);
});

test('buildAuthBridgeUrl and parseAuthBridgeQuery round-trip cleanly', () => {
  const url = buildAuthBridgeUrl('https://app.kamufla.test', {
    provider: 'google',
    state: 'st_abc123',
    returnTo: 'file:///storage/emulated/0/Download/KamuflaTV.html',
  });
  const parsedUrl = new URL(url);
  assert.equal(parsedUrl.origin, 'https://app.kamufla.test');

  const parsed = parseAuthBridgeQuery(parsedUrl.search);
  assert.deepEqual(parsed, {
    active: true,
    provider: 'google',
    state: 'st_abc123',
    returnTo: 'file:///storage/emulated/0/Download/KamuflaTV.html',
  });
});

test('serializePendingBridgeQuery and deserializePendingBridgeQuery respect TTL and inactivity', () => {
  const now = 1_700_000_000_000;
  assert.equal(
    serializePendingBridgeQuery({ active: false, provider: null, state: '', returnTo: '' }, now),
    null
  );

  const raw = serializePendingBridgeQuery(
    {
      active: true,
      provider: 'google',
      state: 'st_redirect',
      returnTo: 'https://kamuflatv.app/',
    },
    now
  );
  assert.ok(raw);

  assert.deepEqual(deserializePendingBridgeQuery(raw, now + 60_000), {
    active: true,
    provider: 'google',
    state: 'st_redirect',
    returnTo: 'https://kamuflatv.app/',
  });

  assert.equal(deserializePendingBridgeQuery(raw, now + PENDING_BRIDGE_TTL_MS + 1), null);
  assert.equal(deserializePendingBridgeQuery('{broken-json', now), null);
  assert.ok(createBridgeStateToken().length >= 8);
});

test('encodeAuthBridgeToken and decodeAuthBridgeToken round-trip unicode and URL hashes', () => {
  const payload: AuthBridgePayload = {
    type: 'KAMUFLA_AUTH_BRIDGE',
    state: 'xyz987',
    providerId: 'apple.com',
    issuedAt: 1700000000000,
    userJson: {
      uid: 'uid_apple_123',
      email: 'joao@icloud.com',
      displayName: 'João TV+',
      emailVerified: true,
      stsTokenManager: {
        refreshToken: 'refresh_tok_abc',
        accessToken: 'access_tok_xyz',
        expirationTime: 1700003600000,
      },
    },
  };

  const token = encodeAuthBridgeToken(payload);
  assert.ok(token.startsWith('KAMUFLA_AUTH:'));
  assert.deepEqual(decodeAuthBridgeToken(token), payload);

  const fullHash = `https://app.test/#kamuflaAuth=${encodeURIComponent(token)}`;
  assert.deepEqual(decodeAuthBridgeToken(fullHash), payload);
  assert.equal(decodeAuthBridgeToken('invalid-token'), null);
});

test('isHttpReturnUrl only allows http/https redirects', () => {
  assert.equal(isHttpReturnUrl('https://kamuflatv.app/'), true);
  assert.equal(isHttpReturnUrl('http://localhost:3000/'), true);
  assert.equal(isHttpReturnUrl('file:///KamuflaTV.html'), false);
  assert.equal(isHttpReturnUrl('javascript:alert(1)'), false);
});

test('injectBridgeMetaIntoHtml injects origin and optional session before closing body', () => {
  const baseHtml = '<html><body><div id="root"></div></body></html>';
  const payload: AuthBridgePayload = {
    type: 'KAMUFLA_AUTH_BRIDGE',
    state: 's1',
    providerId: 'google.com',
    issuedAt: 1700000000000,
    userJson: {
      uid: 'u1',
      stsTokenManager: { refreshToken: 'rt1' },
    },
  };
  const injected = injectBridgeMetaIntoHtml(baseHtml, 'https://custom.example.com/page', payload);
  assert.ok(injected.includes('window.__KAMUFLA_AUTH_BRIDGE_URL__="https://custom.example.com"'));
  assert.ok(injected.includes('window.__KAMUFLA_RESTORED_SESSION__='));
  assert.ok(injected.endsWith('</script></body></html>'));
});
