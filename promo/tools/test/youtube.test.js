const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const yt = require('../lib/youtube');

const base = {
  file: 'playstore/minipos-promo.mp4',
  title: 'Mini POS – Punto de venta simple para tu tienda',
  description: 'desc',
  tags: ['pos'],
  categoryId: '28',
  defaultLanguage: 'es-MX',
  defaultAudioLanguage: 'es-MX',
  privacyStatus: 'unlisted',
  madeForKids: false,
  embeddable: true,
};

test('buildMetadata maps madeForKids → selfDeclaredMadeForKids and applies overrides', () => {
  const m = yt.buildMetadata(base, { title: 'Otro', privacyStatus: 'private' });
  assert.equal(m.status.selfDeclaredMadeForKids, false);
  assert.equal(m.status.privacyStatus, 'private');
  assert.equal(m.snippet.title, 'Otro');
  assert.equal(m.snippet.categoryId, '28');
  const m2 = yt.buildMetadata({ ...base, madeForKids: true });
  assert.equal(m2.status.selfDeclaredMadeForKids, true);
});

test('the auth URL has the scope, S256, state and loopback redirect', () => {
  const url = new URL(
    yt.buildAuthUrl({
      clientId: 'cid',
      redirectUri: 'http://127.0.0.1:9999',
      challenge: 'CH',
      state: 'ST',
    })
  );
  assert.equal(url.searchParams.get('scope'), yt.SCOPE);
  assert.equal(url.searchParams.get('code_challenge'), 'CH');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('state'), 'ST');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://127.0.0.1:9999');
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.equal(url.searchParams.get('prompt'), 'consent');
});

test('the PKCE challenge is base64url(sha256(verifier))', () => {
  const { verifier, challenge } = yt.pkcePair();
  assert.equal(challenge, crypto.createHash('sha256').update(verifier).digest('base64url'));
});

test('validate rejects a missing file, a long title and a bad privacy', () => {
  const meta = yt.buildMetadata(base);
  assert.throws(() => yt.validate(meta, '/nonexistent/x.mp4'), /no existe/);
  assert.throws(() => yt.validate(meta, '/tmp/x.mkv'), /\.mp4/);

  const f = path.join(os.tmpdir(), 'yt-test.mp4');
  fs.writeFileSync(f, 'x');
  assert.throws(() => yt.validate(yt.buildMetadata({ ...base, title: 'x'.repeat(101) }), f), /100/);
  assert.throws(() => yt.validate(yt.buildMetadata({ ...base, privacyStatus: 'friends' }), f), /privacyStatus/);
  assert.equal(yt.validate(meta, f), true);
  fs.unlinkSync(f);
});
