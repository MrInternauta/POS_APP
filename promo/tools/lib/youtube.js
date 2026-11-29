// YouTube Data API v3 upload helpers. No npm dependencies — Node 22 built-ins only.
// Credentials never enter the repo: the OAuth client secret and the cached token
// live under ~/.config/minipos-promo/ (or YT_CLIENT_SECRETS for the secret).
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const SCOPE = 'https://www.googleapis.com/auth/youtube.upload';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const UPLOAD_URL = 'https://www.googleapis.com/upload/youtube/v3/videos';
const PRIVACIES = ['public', 'unlisted', 'private'];

const configDir = () => path.join(os.homedir(), '.config', 'minipos-promo');
const secretsPath = () => process.env.YT_CLIENT_SECRETS || path.join(configDir(), 'client_secret.json');
const tokenPath = () => path.join(configDir(), 'youtube-token.json');

// ---- pure helpers (tested) ----

function pkcePair() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function buildAuthUrl({ clientId, redirectUri, challenge, state }) {
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  });
  return `${AUTH_URL}?${q}`;
}

// Maps the pipeline.json "youtube" block to the videos.insert body, with flag overrides.
function buildMetadata(config, overrides = {}) {
  const merged = { ...config, ...Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== undefined)) };
  return {
    snippet: {
      title: merged.title,
      description: merged.description,
      tags: merged.tags,
      categoryId: merged.categoryId,
      defaultLanguage: merged.defaultLanguage,
      defaultAudioLanguage: merged.defaultAudioLanguage,
    },
    status: {
      privacyStatus: merged.privacyStatus,
      selfDeclaredMadeForKids: merged.madeForKids,
      embeddable: merged.embeddable,
    },
  };
}

// Checks everything before any network call.
function validate(meta, filePath) {
  if (!filePath || !filePath.toLowerCase().endsWith('.mp4')) throw new Error(`el archivo debe ser .mp4: ${filePath}`);
  if (!fs.existsSync(filePath)) throw new Error(`no existe el archivo: ${filePath}`);
  if (fs.statSync(filePath).size === 0) throw new Error(`el archivo está vacío: ${filePath}`);
  const { snippet, status } = meta;
  if (!snippet.title || snippet.title.length > 100)
    throw new Error('el título es obligatorio y debe tener ≤100 caracteres');
  if ((snippet.description ?? '').length > 5000) throw new Error('la descripción debe tener ≤5000 caracteres');
  if (!PRIVACIES.includes(status.privacyStatus)) throw new Error(`privacyStatus inválido: ${status.privacyStatus}`);
  return true;
}

// ---- OAuth installed-app flow ----

function loadSecrets() {
  const p = secretsPath();
  if (!fs.existsSync(p)) {
    throw new Error(
      `No se encontró el client secret de Google / Google OAuth client secret not found:\n  ${p}\n\n` +
        `Configuración / Setup:\n` +
        `  1. En Google Cloud Console habilita "YouTube Data API v3".\n` +
        `  2. Crea un OAuth client de tipo "Desktop app" y agrega tu correo como test user.\n` +
        `  3. Descarga el JSON a la ruta de arriba (o apunta YT_CLIENT_SECRETS a él).\n` +
        `  1. In Google Cloud Console enable "YouTube Data API v3".\n` +
        `  2. Create a "Desktop app" OAuth client and add yourself as a test user.\n` +
        `  3. Download the JSON to the path above (or point YT_CLIENT_SECRETS at it).`
    );
  }
  const { installed } = JSON.parse(fs.readFileSync(p, 'utf8'));
  if (!installed?.client_id || !installed?.client_secret)
    throw new Error(`${p} no es un secret de "Desktop app" (falta "installed")`);
  return installed;
}

function loadToken() {
  try {
    return JSON.parse(fs.readFileSync(tokenPath(), 'utf8'));
  } catch {
    return null;
  }
}

function saveToken(token) {
  fs.mkdirSync(configDir(), { recursive: true, mode: 0o700 });
  fs.writeFileSync(tokenPath(), JSON.stringify(token), { mode: 0o600 });
}

async function postForm(url, fields) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${url} → ${res.status} ${data.error_description ?? data.error ?? ''}`);
  return data;
}

// Full flow: cached token → refresh → browser consent on a loopback redirect (PKCE + state).
async function getAccessToken(secrets) {
  const cached = loadToken();
  if (cached?.access_token && cached.expires_at > Date.now() + 60_000) return cached.access_token;
  if (cached?.refresh_token) {
    try {
      const r = await postForm(TOKEN_URL, {
        client_id: secrets.client_id,
        client_secret: secrets.client_secret,
        refresh_token: cached.refresh_token,
        grant_type: 'refresh_token',
      });
      const token = { ...cached, ...r, expires_at: Date.now() + r.expires_in * 1000 };
      saveToken(token);
      return token.access_token;
    } catch {
      // an invalid/revoked refresh token falls through to a fresh consent
    }
  }

  const { verifier, challenge } = pkcePair();
  const state = crypto.randomBytes(16).toString('hex');
  const server = http.createServer();
  const codePromise = new Promise((resolve, reject) => {
    server.on('request', (req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname !== '/') return res.writeHead(404).end();
      const code = url.searchParams.get('code');
      const gotState = url.searchParams.get('state');
      const error = url.searchParams.get('error');
      res.end('<h1>Mini POS</h1><p>Autorización recibida; ya puedes cerrar esta pestaña.</p>');
      server.close();
      if (error) return reject(new Error(`Google respondió error: ${error}`));
      if (!code || gotState !== state) return reject(new Error('la respuesta OAuth no trae el code/state esperado'));
      resolve(code);
    });
    server.on('error', reject);
    setTimeout(() => reject(new Error('se acabó el tiempo esperando la autorización')), 5 * 60_000).unref();
  });
  await new Promise((res, rej) => server.listen(0, '127.0.0.1', res).on('error', rej));
  const redirectUri = `http://127.0.0.1:${server.address().port}`;

  const url = buildAuthUrl({ clientId: secrets.client_id, redirectUri, challenge, state });
  console.log('Abre esta URL para autorizar la subida (se abrió en tu navegador):\n' + url);
  execFile('open', [url], () => {});
  const code = await codePromise;

  const r = await postForm(TOKEN_URL, {
    client_id: secrets.client_id,
    client_secret: secrets.client_secret,
    code,
    code_verifier: verifier,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
  });
  const token = { ...r, expires_at: Date.now() + r.expires_in * 1000 };
  saveToken(token);
  return token.access_token;
}

// ---- resumable upload ----

async function fetchWithRetry(url, options, tries = 3) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, options);
      if (res.status < 500) return res;
      lastErr = new Error(`${res.status}`);
    } catch (e) {
      lastErr = e;
    }
    await new Promise(r => setTimeout(r, 500 * 2 ** i));
  }
  throw lastErr;
}

async function uploadVideo(meta, filePath, accessToken) {
  const size = fs.statSync(filePath).size;
  const init = await fetchWithRetry(`${UPLOAD_URL}?uploadType=resumable&part=snippet,status`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${accessToken}`,
      'content-type': 'application/json; charset=UTF-8',
      'x-upload-content-type': 'video/mp4',
      'x-upload-content-length': String(size),
    },
    body: JSON.stringify(meta),
  });
  if (!init.ok) throw new Error(`inicio de subida → ${init.status} ${await init.text()}`);
  const location = init.headers.get('location');
  if (!location) throw new Error('YouTube no devolvió el Location de la subida resumable');

  const put = await fetchWithRetry(location, {
    method: 'PUT',
    headers: { 'content-type': 'video/mp4', 'content-length': String(size) },
    body: fs.readFileSync(filePath), // a buffer, so a retry resends the whole file
  });
  const video = await put.json();
  if (!put.ok) throw new Error(`subida → ${put.status} ${video.error?.message ?? ''}`);
  return video;
}

module.exports = {
  PRIVACIES,
  SCOPE,
  buildAuthUrl,
  buildMetadata,
  pkcePair,
  validate,
  loadSecrets,
  getAccessToken,
  uploadVideo,
};
