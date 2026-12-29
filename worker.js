/* =========================================
   BHARVIX MASTER PORTAL
   Cloudflare Worker Backend (Zero Secrets in Code)
   Handles /api/* endpoints using Cloudflare KV (BHARVIX_STORE)
   and serves static frontend files via ASSETS binding.
   ========================================= */

const STORE_KEY = 'bharvix:portal-store:v1';
const SESSION_PREFIX = 'bharvix:session:';
const RATELIMIT_PREFIX = 'bharvix:ratelimit:';
const UPLOAD_PREFIX = 'bharvix:upload:';

const SESSION_COOKIE_NAME = 'bharvix_admin_session';
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 15 * 60;
const MAX_LOGO_BYTES = 1024 * 1024; // 1 MB
const MAX_LOGS = 200;
const PBKDF2_ITERATIONS = 100000;

const PUBLIC_SITE_STATUSES = new Set(['active', 'coming_soon', 'maintenance']);
const ALL_SITE_STATUSES = new Set(['active', 'coming_soon', 'maintenance', 'inactive', 'draft']);

const ALLOWED_IMAGE_MIME = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
]);

const MIME_BY_EXT = new Map([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['webp', 'image/webp'],
  ['gif', 'image/gif'],
]);

const DEFAULT_STORE = {
  admin: null, // { loginId, passwordHash, role: 'super_admin', createdAt, updatedAt }
  branding: {
    brandName: 'BHARVIX',
    heroTag: 'DIGITAL INNOVATION PLATFORM',
    heroHeading: 'Building a',
    heroHeadingAccent: 'Smarter Digital',
    heroHeadingSuffix: 'Future.',
    heroDescription:
      'Welcome to BHARVIX — one central destination for digital platforms, technology, online solutions and modern digital experiences.',
    tagline: 'One Platform. Multiple Possibilities.',
    logoUrl: '',
  },
  maintenance: {
    enabled: false,
    message:
      'BHARVIX is currently undergoing scheduled maintenance. Please visit again soon.',
  },
  contact: {
    whatsappNumber: '919455112247',
    whatsappDisplay: '+91 94551 12247',
    email: 'up.csc.com@gmail.com',
    instagramHandle: 'ia.mmanish',
    advocateWhatsapp: '919118466900',
    advocateHeading: 'Need Legal Guidance?',
    advocateDescription:
      'For legal enquiries and assistance, connect directly with our Advocate contact.',
  },
  categories: ['Official', 'Web Platform', 'Software', 'Online Tool', 'Digital Service'],
  websites: [],
  logs: [],
};

// =====================================
// ENCODING, CRYPTO & PASSWORD HELPERS
// =====================================

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  if (!hex || hex.length % 2 !== 0) return new Uint8Array(0);
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function randomToken(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function constantTimeEqual(aBytes, bBytes) {
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ bBytes[i];
  }
  return diff === 0;
}

function safeCompareText(a, b) {
  const enc = new TextEncoder();
  return constantTimeEqual(enc.encode(String(a)), enc.encode(String(b)));
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(value)));
  return bytesToHex(new Uint8Array(digest));
}

async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}

async function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  const saltHex = parts[2];
  const expectedHex = parts[3];
  if (!Number.isFinite(iterations) || iterations < 10000 || iterations > 500000) return false;
  if (!saltHex || !expectedHex) return false;

  try {
    const salt = hexToBytes(saltHex);
    const expected = hexToBytes(expectedHex);
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      keyMaterial,
      expected.length * 8
    );
    return constantTimeEqual(new Uint8Array(bits), expected);
  } catch {
    return false;
  }
}

// =====================================
// VALIDATION & SANITIZATION HELPERS
// =====================================

function sanitizeText(value, maxLen = 200) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function sanitizeDigits(value, maxLen = 20) {
  return String(value || '').replace(/\D/g, '').slice(0, maxLen);
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function validatePasswordStrength(password) {
  if (typeof password !== 'string') return 'Password is required.';
  if (password.length < 8) return 'Password must be at least 8 characters long.';
  if (password.length > 128) return 'Password must be 128 characters or fewer.';
  if (!/[a-z]/.test(password)) return 'Password must include a lowercase letter.';
  if (!/[A-Z]/.test(password)) return 'Password must include an uppercase letter.';
  if (!/[0-9]/.test(password)) return 'Password must include a number.';
  if (!/[^A-Za-z0-9]/.test(password)) return 'Password must include a special character.';
  return '';
}

function validateLoginId(loginId) {
  if (typeof loginId !== 'string') return 'Login ID is required.';
  const clean = loginId.trim();
  if (clean.length < 3 || clean.length > 48) {
    return 'Login ID must be between 3 and 48 characters.';
  }
  if (!/^[A-Za-z0-9._-]+$/.test(clean)) {
    return 'Login ID may only contain letters, numbers, dots, underscores, and hyphens.';
  }
  return '';
}

function safeExternalUrl(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return '';
  }
  return '';
}

function safeLogoUrl(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (/^\/api\/uploads\/[a-f0-9-]{36}\.(png|jpg|webp|gif)$/i.test(trimmed)) {
    return trimmed;
  }
  return safeExternalUrl(trimmed);
}

function verifyMagicBytes(bytes, ext) {
  if (bytes.length < 12) return false;
  if (ext === 'png') {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (ext === 'jpg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (ext === 'gif') {
    const sig = String.fromCharCode(...bytes.slice(0, 6));
    return sig === 'GIF87a' || sig === 'GIF89a';
  }
  if (ext === 'webp') {
    const riff = String.fromCharCode(...bytes.slice(0, 4));
    const webp = String.fromCharCode(...bytes.slice(8, 12));
    return riff === 'RIFF' && webp === 'WEBP';
  }
  return false;
}

// =====================================
// KV STORE HELPERS
// =====================================

function cloneDefaultStore() {
  return JSON.parse(JSON.stringify(DEFAULT_STORE));
}

function getKv(env) {
  return env && env.BHARVIX_STORE ? env.BHARVIX_STORE : null;
}

async function loadStore(env) {
  const kv = getKv(env);
  if (!kv) return cloneDefaultStore();

  const raw = await kv.get(STORE_KEY, 'json');
  const merged = cloneDefaultStore();
  if (raw && typeof raw === 'object') {
    merged.admin = raw.admin || null;
    merged.branding = { ...merged.branding, ...(raw.branding || {}) };
    merged.maintenance = { ...merged.maintenance, ...(raw.maintenance || {}) };
    merged.contact = { ...merged.contact, ...(raw.contact || {}) };
    if (Array.isArray(raw.categories)) {
      merged.categories = [...new Set(raw.categories.map(String).map((c) => c.trim()).filter(Boolean))];
    }
    if (Array.isArray(raw.websites)) {
      merged.websites = raw.websites;
    }
    if (Array.isArray(raw.logs)) {
      merged.logs = raw.logs.slice(0, MAX_LOGS);
    }
  }
  return merged;
}

async function saveStore(env, store) {
  const kv = getKv(env);
  if (!kv) return false;
  await kv.put(STORE_KEY, JSON.stringify(store));
  return true;
}

function addActivityLog(store, action, detail = '', actor = 'system') {
  store.logs.unshift({
    id: crypto.randomUUID(),
    action: String(action).slice(0, 80),
    detail: String(detail).slice(0, 240),
    actor: String(actor).slice(0, 60),
    timestamp: new Date().toISOString(),
  });
  if (store.logs.length > MAX_LOGS) {
    store.logs = store.logs.slice(0, MAX_LOGS);
  }
}

async function ensureAdminBootstrapped(env, store) {
  if (store.admin) return store;
  const envLoginId = typeof env.ADMIN_LOGIN_ID === 'string' ? env.ADMIN_LOGIN_ID.trim() : '';
  const envPassword = typeof env.ADMIN_INITIAL_PASSWORD === 'string' ? env.ADMIN_INITIAL_PASSWORD : '';
  if (!envLoginId || !envPassword) return store;
  if (validateLoginId(envLoginId) || envPassword.length < 8) return store;

  const now = new Date().toISOString();
  store.admin = {
    loginId: envLoginId,
    passwordHash: await hashPassword(envPassword),
    role: 'super_admin',
    createdAt: now,
    updatedAt: now,
  };
  addActivityLog(store, 'Admin Initialized', 'Administrator account bootstrapped from server secrets.', 'system');
  await saveStore(env, store);
  return store;
}

async function deleteKvLogoIfLocal(env, logoUrl) {
  const kv = getKv(env);
  if (!kv || typeof logoUrl !== 'string') return;
  const match = /^\/api\/uploads\/([a-f0-9-]{36}\.(png|jpg|webp|gif))$/i.exec(logoUrl.trim());
  if (!match) return;
  await kv.delete(`${UPLOAD_PREFIX}${match[1]}`);
}

// =====================================
// COOKIES, SESSIONS & RATE LIMITING
// =====================================

function getSessionTtlSeconds(env) {
  const mins = Number(env && env.SESSION_TTL_MINUTES);
  const clamped = Number.isFinite(mins) ? Math.max(15, mins) : 120;
  return Math.floor(clamped * 60);
}

function parseCookies(headerValue) {
  const cookies = Object.create(null);
  if (!headerValue || typeof headerValue !== 'string') return cookies;
  headerValue.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx === -1) return;
    const name = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (name) {
      try {
        cookies[name] = decodeURIComponent(val);
      } catch {
        cookies[name] = val;
      }
    }
  });
  return cookies;
}

function isHttpsRequest(request) {
  const url = new URL(request.url);
  const proto = String(request.headers.get('x-forwarded-proto') || '').split(',')[0].trim();
  return url.protocol === 'https:' || proto === 'https';
}

function buildCookieHeader(request, rawToken, maxAgeSeconds) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttpsRequest(request)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Strict');
  }
  return parts.join('; ');
}

async function getActiveSession(request, env) {
  const kv = getKv(env);
  if (!kv) return null;
  const cookies = parseCookies(request.headers.get('cookie'));
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;
  const tokenHash = await sha256Hex(rawToken);
  const session = await kv.get(`${SESSION_PREFIX}${tokenHash}`, 'json');
  if (!session || session.expiresAt <= Date.now()) {
    await kv.delete(`${SESSION_PREFIX}${tokenHash}`);
    return null;
  }
  return { tokenHash, ...session };
}

async function createSession(env, loginId, role) {
  const kv = getKv(env);
  const rawToken = randomToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const ttlSeconds = getSessionTtlSeconds(env);
  const now = Date.now();
  const expiresAt = now + ttlSeconds * 1000;
  await kv.put(
    `${SESSION_PREFIX}${tokenHash}`,
    JSON.stringify({ loginId, role, createdAt: now, expiresAt }),
    { expirationTtl: ttlSeconds }
  );
  return { rawToken, expiresAt, ttlSeconds };
}

async function revokeOtherSessions(env, currentTokenHash) {
  const kv = getKv(env);
  if (!kv) return;
  let cursor;
  do {
    const page = await kv.list({ prefix: SESSION_PREFIX, cursor });
    for (const key of page.keys) {
      if (key.name !== `${SESSION_PREFIX}${currentTokenHash}`) {
        await kv.delete(key.name);
      }
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
}

async function checkRateLimit(env, ip) {
  const kv = getKv(env);
  if (!kv) return { blocked: false, retryAfter: 0 };
  const entry = await kv.get(`${RATELIMIT_PREFIX}${ip}`, 'json');
  if (!entry) return { blocked: false, retryAfter: 0 };
  const now = Date.now();
  if (entry.lockedUntil && entry.lockedUntil > now) {
    return { blocked: true, retryAfter: Math.ceil((entry.lockedUntil - now) / 1000) };
  }
  return { blocked: false, retryAfter: 0 };
}

async function recordFailedAttempt(env, ip) {
  const kv = getKv(env);
  const now = Date.now();
  const key = `${RATELIMIT_PREFIX}${ip}`;
  const existing = (await kv.get(key, 'json')) || { count: 0, firstAttempt: now, lockedUntil: 0 };
  if (now - existing.firstAttempt > LOCKOUT_SECONDS * 1000) {
    existing.count = 1;
    existing.firstAttempt = now;
    existing.lockedUntil = 0;
  } else {
    existing.count += 1;
  }

  if (existing.count >= MAX_FAILED_ATTEMPTS) {
    existing.lockedUntil = now + LOCKOUT_SECONDS * 1000;
    await kv.put(key, JSON.stringify(existing), { expirationTtl: LOCKOUT_SECONDS });
    return { remaining: 0, locked: true, retryAfter: LOCKOUT_SECONDS };
  }
  await kv.put(key, JSON.stringify(existing), { expirationTtl: LOCKOUT_SECONDS });
  return { remaining: MAX_FAILED_ATTEMPTS - existing.count, locked: false, retryAfter: 0 };
}

async function clearRateLimit(env, ip) {
  const kv = getKv(env);
  if (kv) await kv.delete(`${RATELIMIT_PREFIX}${ip}`);
}

// =====================================
// CORS, CSRF & RESPONSE HELPERS
// =====================================

function parseAllowedOrigins(env) {
  const raw = env && typeof env.ALLOWED_ORIGINS === 'string' ? env.ALLOWED_ORIGINS : '';
  const set = new Set();
  raw.split(',').forEach((entry) => {
    const clean = entry.trim();
    if (!clean) return;
    try {
      const parsed = new URL(clean);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        set.add(parsed.origin.toLowerCase());
      }
    } catch {
      // ignore invalid origin
    }
  });
  return set;
}

function parseOriginInfo(request, env, originHeader) {
  if (!originHeader) return null;
  try {
    const parsed = new URL(originHeader.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const reqUrl = new URL(request.url);
    const sameHost = parsed.host.toLowerCase() === reqUrl.host.toLowerCase();
    const allowedOrigins = parseAllowedOrigins(env);
    const allowedCrossOrigin = !sameHost && allowedOrigins.has(parsed.origin.toLowerCase());
    return {
      origin: parsed.origin,
      sameHost,
      allowedCrossOrigin,
      allowed: sameHost || allowedCrossOrigin,
    };
  } catch {
    return null;
  }
}

function buildSecurityHeaders(request, env, extra = {}) {
  const headers = new Headers({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    ...extra,
  });
  const originHeader = request.headers.get('origin');
  if (originHeader) {
    headers.set('Vary', 'Origin');
    const info = parseOriginInfo(request, env, originHeader);
    if (info && info.allowed) {
      headers.set('Access-Control-Allow-Origin', info.origin);
      headers.set('Access-Control-Allow-Credentials', 'true');
      headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With');
      headers.set('Access-Control-Max-Age', '600');
    }
  }
  return headers;
}

function jsonResponse(request, env, data, status = 200, extraHeaders = {}) {
  const headers = buildSecurityHeaders(request, env, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  return new Response(JSON.stringify(data), { status, headers });
}

function verifyCsrf(request, env) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return null;
  const xRequestedWith = String(request.headers.get('x-requested-with') || '');
  const origin = request.headers.get('origin');

  if (origin) {
    const info = parseOriginInfo(request, env, origin);
    if (!info) return jsonResponse(request, env, { error: 'Invalid Origin header.' }, 403);
    if (!info.allowed) return jsonResponse(request, env, { error: 'Cross-origin request rejected.' }, 403);
    if (info.allowedCrossOrigin && xRequestedWith !== 'BHARVIX-Admin') {
      return jsonResponse(request, env, { error: 'Missing required request verification header.' }, 403);
    }
  } else if (xRequestedWith !== 'BHARVIX-Admin') {
    return jsonResponse(request, env, { error: 'Missing required request verification header.' }, 403);
  }
  return null;
}

async function readJsonBody(request) {
  const text = await request.text();
  if (text.length > 2 * 1024 * 1024) {
    return { error: 'Request payload is too large (max 2 MB).', status: 413 };
  }
  if (!text.trim()) return { body: {} };
  try {
    return { body: JSON.parse(text) };
  } catch {
    return { error: 'Invalid JSON request body.', status: 400 };
  }
}

function requireKvError(request, env) {
  if (!getKv(env)) {
    return jsonResponse(
      request,
      env,
      {
        error:
          'Cloudflare KV binding BHARVIX_STORE is missing. Bind a KV namespace named BHARVIX_STORE in Worker Settings and add ADMIN_LOGIN_ID & ADMIN_INITIAL_PASSWORD secrets.',
      },
      503
    );
  }
  return null;
}

async function requireAdminSession(request, env) {
  const kvErr = requireKvError(request, env);
  if (kvErr) return { errorResponse: kvErr };
  const session = await getActiveSession(request, env);
  if (!session) {
    return { errorResponse: jsonResponse(request, env, { error: 'Authentication required. Please log in.' }, 401) };
  }
  if (session.role !== 'super_admin' && session.role !== 'admin') {
    return { errorResponse: jsonResponse(request, env, { error: 'Insufficient permissions.' }, 403) };
  }
  return { session };
}

// =====================================
// API ROUTER
// =====================================

async function handleApiRequest(request, env, pathname) {
  if (request.method === 'OPTIONS') {
    const originHeader = request.headers.get('origin');
    if (originHeader) {
      const info = parseOriginInfo(request, env, originHeader);
      if (!info || !info.allowed) {
        return jsonResponse(request, env, { error: 'Origin not allowed by CORS policy.' }, 403);
      }
    }
    return new Response(null, { status: 204, headers: buildSecurityHeaders(request, env) });
  }

  // Health Check
  if (pathname === '/api/health' && request.method === 'GET') {
    const kvBound = Boolean(getKv(env));
    let adminConfigured = Boolean(env.ADMIN_LOGIN_ID && env.ADMIN_INITIAL_PASSWORD);
    if (kvBound && !adminConfigured) {
      const existing = await loadStore(env);
      adminConfigured = Boolean(existing.admin);
    }
    return jsonResponse(request, env, {
      status: 'ok',
      service: 'bharvix-worker',
      kvConnected: kvBound,
      adminConfigured,
    });
  }

  // Public Portal Data
  if (pathname === '/api/public/portal' && request.method === 'GET') {
    const store = await loadStore(env);
    const publicWebsites = store.websites
      .filter((site) => {
        if (!site || site.visible === false) return false;
        const st = String(site.status || 'active').toLowerCase();
        return PUBLIC_SITE_STATUSES.has(st);
      })
      .map((site) => ({
        id: site.id,
        name: site.name,
        url: site.url || '',
        description: site.description,
        category: site.category,
        logo: site.logo || '',
        status: String(site.status || 'active').toLowerCase(),
        tags: Array.isArray(site.tags) ? site.tags : [],
      }));

    return jsonResponse(request, env, {
      branding: store.branding,
      maintenance: store.maintenance,
      contact: store.contact,
      categories: store.categories,
      websites: publicWebsites,
    });
  }

  // Serve Uploaded Logo from KV
  const uploadMatch = /^\/api\/uploads\/([a-f0-9-]{36}\.(png|jpg|webp|gif))$/i.exec(pathname);
  if (uploadMatch && request.method === 'GET') {
    const kv = getKv(env);
    if (!kv) return new Response(null, { status: 404 });
    const fileName = uploadMatch[1];
    const ext = uploadMatch[2].toLowerCase();
    const { value, metadata } = await kv.getWithMetadata(`${UPLOAD_PREFIX}${fileName}`, 'arrayBuffer');
    if (!value) return new Response(null, { status: 404 });
    return new Response(value, {
      status: 200,
      headers: buildSecurityHeaders(request, env, {
        'Content-Type': (metadata && metadata.contentType) || MIME_BY_EXT.get(ext) || 'application/octet-stream',
        'Cache-Control': 'public, max-age=86400',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      }),
    });
  }

  // Auth Session Check
  if (pathname === '/api/auth/session' && request.method === 'GET') {
    const kvErr = requireKvError(request, env);
    if (kvErr) return kvErr;
    const session = await getActiveSession(request, env);
    if (session) {
      return jsonResponse(request, env, {
        authenticated: true,
        loginId: session.loginId,
        role: session.role,
        expiresAt: session.expiresAt,
      });
    }
    return jsonResponse(request, env, { authenticated: false });
  }

  // Auth Login
  if (pathname === '/api/auth/login' && request.method === 'POST') {
    const csrfErr = verifyCsrf(request, env);
    if (csrfErr) return csrfErr;
    const kvErr = requireKvError(request, env);
    if (kvErr) return kvErr;

    const { body, error, status } = await readJsonBody(request);
    if (error) return jsonResponse(request, env, { error }, status);

    let store = await loadStore(env);
    store = await ensureAdminBootstrapped(env, store);
    if (!store.admin) {
      return jsonResponse(
        request,
        env,
        {
          error:
            'Admin account is not configured yet. Set ADMIN_LOGIN_ID and ADMIN_INITIAL_PASSWORD secrets in Cloudflare Worker Settings.',
        },
        503
      );
    }

    const clientIp = request.headers.get('cf-connecting-ip') || 'unknown';
    const loginId = sanitizeText(body.loginId, 48);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!loginId || !password) {
      return jsonResponse(request, env, { error: 'Please enter both Login ID and Password.' }, 400);
    }

    const rateStatus = await checkRateLimit(env, clientIp);
    if (rateStatus.blocked) {
      return jsonResponse(
        request,
        env,
        {
          error: `Too many failed login attempts. Try again in ${Math.ceil(rateStatus.retryAfter / 60)} minute(s).`,
          retryAfter: rateStatus.retryAfter,
        },
        429,
        { 'Retry-After': String(rateStatus.retryAfter) }
      );
    }

    const idMatches = safeCompareText(loginId.toLowerCase(), store.admin.loginId.toLowerCase());
    const pwMatches = await verifyPassword(password, store.admin.passwordHash);
    if (!idMatches || !pwMatches) {
      const res = await recordFailedAttempt(env, clientIp);
      addActivityLog(store, 'Failed Login Attempt', `Unsuccessful login attempt from ${clientIp}.`, 'anonymous');
      await saveStore(env, store);
      if (res.locked) {
        return jsonResponse(
          request,
          env,
          {
            error: 'Account login temporarily locked for 15 minutes due to repeated failed attempts.',
            retryAfter: res.retryAfter,
          },
          429,
          { 'Retry-After': String(res.retryAfter) }
        );
      }
      return jsonResponse(
        request,
        env,
        {
          error: `Invalid Login ID or Password. ${res.remaining} attempt(s) remaining before temporary lockout.`,
        },
        401
      );
    }

    await clearRateLimit(env, clientIp);
    const { rawToken, expiresAt, ttlSeconds } = await createSession(env, store.admin.loginId, store.admin.role);
    addActivityLog(store, 'Admin Login', 'Administrator signed in securely.', store.admin.loginId);
    await saveStore(env, store);

    return jsonResponse(
      request,
      env,
      {
        authenticated: true,
        loginId: store.admin.loginId,
        role: store.admin.role,
        expiresAt,
      },
      200,
      { 'Set-Cookie': buildCookieHeader(request, rawToken, ttlSeconds) }
    );
  }

  // Auth Logout
  if (pathname === '/api/auth/logout' && request.method === 'POST') {
    const csrfErr = verifyCsrf(request, env);
    if (csrfErr) return csrfErr;
    const kv = getKv(env);
    if (kv) {
      const session = await getActiveSession(request, env);
      if (session) {
        await kv.delete(`${SESSION_PREFIX}${session.tokenHash}`);
        const store = await loadStore(env);
        addActivityLog(store, 'Admin Logout', 'Administrator signed out.', session.loginId);
        await saveStore(env, store);
      }
    }
    return jsonResponse(request, env, { authenticated: false }, 200, {
      'Set-Cookie': buildCookieHeader(request, '', 0),
    });
  }

  // Admin Data Overview
  if (pathname === '/api/admin/data' && request.method === 'GET') {
    const { session, errorResponse } = await requireAdminSession(request, env);
    if (errorResponse) return errorResponse;

    const store = await loadStore(env);
    const totalSites = store.websites.length;
    const activeSites = store.websites.filter(
      (s) => s.visible !== false && String(s.status || 'active').toLowerCase() === 'active'
    ).length;
    const comingSoonSites = store.websites.filter(
      (s) => String(s.status || '').toLowerCase() === 'coming_soon'
    ).length;
    const hiddenSites = store.websites.filter(
      (s) => s.visible === false || ['inactive', 'draft'].includes(String(s.status || '').toLowerCase())
    ).length;

    return jsonResponse(request, env, {
      stats: {
        totalWebsites: totalSites + 1,
        managedWebsites: totalSites,
        activeWebsites: activeSites + 1,
        comingSoonWebsites: comingSoonSites,
        hiddenWebsites: hiddenSites,
        totalCategories: store.categories.length,
        maintenanceMode: Boolean(store.maintenance.enabled),
        totalLogs: store.logs.length,
      },
      admin: {
        loginId: (store.admin && store.admin.loginId) || session.loginId,
        role: (store.admin && store.admin.role) || session.role,
        updatedAt: (store.admin && store.admin.updatedAt) || null,
        sessionExpiresAt: session.expiresAt,
      },
      branding: store.branding,
      maintenance: store.maintenance,
      contact: store.contact,
      categories: store.categories,
      websites: store.websites,
      logs: store.logs,
    });
  }

  // Admin Upload Logo
  if (pathname === '/api/admin/upload-logo' && request.method === 'POST') {
    const csrfErr = verifyCsrf(request, env);
    if (csrfErr) return csrfErr;
    const { session, errorResponse } = await requireAdminSession(request, env);
    if (errorResponse) return errorResponse;

    const { body, error, status } = await readJsonBody(request);
    if (error) return jsonResponse(request, env, { error }, status);

    const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl.trim() : '';
    const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl);
    if (!match) {
      return jsonResponse(request, env, { error: 'Only PNG, JPG, WEBP, or GIF image files are allowed.' }, 400);
    }
    const mime = match[1].toLowerCase();
    const ext = ALLOWED_IMAGE_MIME.get(mime);
    if (!ext) return jsonResponse(request, env, { error: 'Unsupported image format.' }, 400);

    let bytes;
    try {
      bytes = base64ToBytes(match[2]);
    } catch {
      return jsonResponse(request, env, { error: 'Invalid base64 image data.' }, 400);
    }
    if (bytes.length === 0 || bytes.length > MAX_LOGO_BYTES) {
      return jsonResponse(request, env, { error: 'Image file must be under 1 MB.' }, 400);
    }
    if (!verifyMagicBytes(bytes, ext)) {
      return jsonResponse(request, env, { error: 'Uploaded file content does not match its image type.' }, 400);
    }

    const fileName = `${crypto.randomUUID()}.${ext}`;
    await env.BHARVIX_STORE.put(`${UPLOAD_PREFIX}${fileName}`, bytes, {
      metadata: { contentType: mime },
    });

    const store = await loadStore(env);
    addActivityLog(store, 'Logo Uploaded', `Uploaded new ${ext.toUpperCase()} logo asset.`, session.loginId);
    await saveStore(env, store);

    return jsonResponse(request, env, { logoUrl: `/api/uploads/${fileName}` }, 201);
  }

  // Add Website
  if (pathname === '/api/admin/websites' && request.method === 'POST') {
    const csrfErr = verifyCsrf(request, env);
    if (csrfErr) return csrfErr;
    const { session, errorResponse } = await requireAdminSession(request, env);
    if (errorResponse) return errorResponse;

    const { body, error, status } = await readJsonBody(request);
    if (error) return jsonResponse(request, env, { error }, status);

    const name = sanitizeText(body.name, 80);
    const rawUrl = String(body.url || '').trim();
    const url = rawUrl ? safeExternalUrl(rawUrl) : '';
    const description = sanitizeText(body.description, 320);
    const category = sanitizeText(body.category, 50) || 'Digital Service';
    const rawStatus = String(body.status || 'active').toLowerCase();
    const siteStatus = ALL_SITE_STATUSES.has(rawStatus) ? rawStatus : 'active';
    const visible = body.visible !== false;
    const logo = safeLogoUrl(body.logo || '');

    if (!name) return jsonResponse(request, env, { error: 'Website name is required.' }, 400);
    if (siteStatus === 'active' && !url) {
      return jsonResponse(
        request,
        env,
        { error: 'A valid http:// or https:// website URL is required for Active websites.' },
        400
      );
    }
    if (rawUrl && !url) {
      return jsonResponse(request, env, { error: 'Website URL must start with http:// or https://.' }, 400);
    }

    const now = new Date().toISOString();
    const website = {
      id: crypto.randomUUID(),
      name,
      url,
      description: description || 'Explore this BHARVIX digital platform.',
      category,
      logo,
      status: siteStatus,
      visible,
      tags: [],
      createdAt: now,
      updatedAt: now,
    };

    const store = await loadStore(env);
    if (!store.categories.some((c) => c.toLowerCase() === category.toLowerCase())) {
      store.categories.push(category);
    }
    store.websites.unshift(website);
    addActivityLog(store, 'Website Added', `Added "${name}" (${category}, status: ${siteStatus}).`, session.loginId);
    await saveStore(env, store);

    return jsonResponse(request, env, { website }, 201);
  }

  // Update / Delete Website
  const websiteMatch = /^\/api\/admin\/websites\/([^/]+)$/.exec(pathname);
  if (websiteMatch && (request.method === 'PUT' || request.method === 'DELETE')) {
    const csrfErr = verifyCsrf(request, env);
    if (csrfErr) return csrfErr;
    const { session, errorResponse } = await requireAdminSession(request, env);
    if (errorResponse) return errorResponse;

    const id = sanitizeText(decodeURIComponent(websiteMatch[1]), 64);
    const store = await loadStore(env);
    const index = store.websites.findIndex((s) => s.id === id);
    if (index === -1) return jsonResponse(request, env, { error: 'Website not found.' }, 404);

    if (request.method === 'DELETE') {
      const [removed] = store.websites.splice(index, 1);
      if (removed.logo) await deleteKvLogoIfLocal(env, removed.logo);
      addActivityLog(store, 'Website Deleted', `Deleted "${removed.name}".`, session.loginId);
      await saveStore(env, store);
      return jsonResponse(request, env, { deletedId: id });
    }

    const { body, error, status } = await readJsonBody(request);
    if (error) return jsonResponse(request, env, { error }, status);

    const existing = store.websites[index];
    const name = body.name !== undefined ? sanitizeText(body.name, 80) : existing.name;
    const rawUrl = body.url !== undefined ? String(body.url || '').trim() : existing.url;
    const url = rawUrl ? safeExternalUrl(rawUrl) : '';
    const description =
      body.description !== undefined ? sanitizeText(body.description, 320) : existing.description;
    const category =
      body.category !== undefined ? sanitizeText(body.category, 50) || 'Digital Service' : existing.category;
    const requestedStatus =
      body.status !== undefined ? String(body.status).toLowerCase() : existing.status;
    const siteStatus = ALL_SITE_STATUSES.has(requestedStatus) ? requestedStatus : existing.status;
    const visible = body.visible !== undefined ? Boolean(body.visible) : existing.visible;
    const logo = body.logo !== undefined ? safeLogoUrl(body.logo) : existing.logo;

    if (!name) return jsonResponse(request, env, { error: 'Website name is required.' }, 400);
    if (siteStatus === 'active' && !url) {
      return jsonResponse(
        request,
        env,
        { error: 'A valid http:// or https:// website URL is required for Active websites.' },
        400
      );
    }
    if (rawUrl && !url) {
      return jsonResponse(request, env, { error: 'Website URL must start with http:// or https://.' }, 400);
    }

    if (existing.logo && existing.logo !== logo) {
      await deleteKvLogoIfLocal(env, existing.logo);
    }
    if (!store.categories.some((c) => c.toLowerCase() === category.toLowerCase())) {
      store.categories.push(category);
    }

    const updated = {
      ...existing,
      name,
      url,
      description,
      category,
      status: siteStatus,
      visible,
      logo,
      updatedAt: new Date().toISOString(),
    };
    store.websites[index] = updated;
    addActivityLog(
      store,
      'Website Updated',
      `Updated "${name}" (status: ${siteStatus}, visible: ${visible}).`,
      session.loginId
    );
    await saveStore(env, store);
    return jsonResponse(request, env, { website: updated });
  }

  // Categories
  if (pathname === '/api/admin/categories' && request.method === 'POST') {
    const csrfErr = verifyCsrf(request, env);
    if (csrfErr) return csrfErr;
    const { session, errorResponse } = await requireAdminSession(request, env);
    if (errorResponse) return errorResponse;

    const { body, error, status } = await readJsonBody(request);
    if (error) return jsonResponse(request, env, { error }, status);

    const name = sanitizeText(body.name, 50);
    if (!name) return jsonResponse(request, env, { error: 'Category name is required.' }, 400);

    const store = await loadStore(env);
    if (store.categories.some((c) => c.toLowerCase() === name.toLowerCase())) {
      return jsonResponse(request, env, { error: 'Category already exists.' }, 409);
    }
    store.categories.push(name);
    addActivityLog(store, 'Category Added', `Added category "${name}".`, session.loginId);
    await saveStore(env, store);
    return jsonResponse(request, env, { categories: store.categories }, 201);
  }

  const catMatch = /^\/api\/admin\/categories\/([^/]+)$/.exec(pathname);
  if (catMatch && request.method === 'DELETE') {
    const csrfErr = verifyCsrf(request, env);
    if (csrfErr) return csrfErr;
    const { session, errorResponse } = await requireAdminSession(request, env);
    if (errorResponse) return errorResponse;

    const target = sanitizeText(decodeURIComponent(catMatch[1]), 50);
    if (!target) return jsonResponse(request, env, { error: 'Category name is required.' }, 400);
    if (target.toLowerCase() === 'official') {
      return jsonResponse(request, env, { error: 'The Official category cannot be removed.' }, 400);
    }

    const store = await loadStore(env);
    const next = store.categories.filter((c) => c.toLowerCase() !== target.toLowerCase());
    if (next.length === store.categories.length) {
      return jsonResponse(request, env, { error: 'Category not found.' }, 404);
    }
    store.categories = next;
    addActivityLog(store, 'Category Deleted', `Removed category "${target}".`, session.loginId);
    await saveStore(env, store);
    return jsonResponse(request, env, { categories: store.categories });
  }

  // Branding
  if (pathname === '/api/admin/branding' && request.method === 'PUT') {
    const csrfErr = verifyCsrf(request, env);
    if (csrfErr) return csrfErr;
    const { session, errorResponse } = await requireAdminSession(request, env);
    if (errorResponse) return errorResponse;

    const { body, error, status } = await readJsonBody(request);
    if (error) return jsonResponse(request, env, { error }, status);

    const store = await loadStore(env);
    const nextBrand = {
      brandName: sanitizeText(body.brandName, 40) || 'BHARVIX',
      heroTag: sanitizeText(body.heroTag, 60) || 'DIGITAL INNOVATION PLATFORM',
      heroHeading: sanitizeText(body.heroHeading, 80) || 'Building a',
      heroHeadingAccent: sanitizeText(body.heroHeadingAccent, 60),
      heroHeadingSuffix: sanitizeText(body.heroHeadingSuffix, 60),
      heroDescription: sanitizeText(body.heroDescription, 340) || store.branding.heroDescription,
      tagline: sanitizeText(body.tagline, 100) || 'One Platform. Multiple Possibilities.',
      logoUrl: body.logoUrl !== undefined ? safeLogoUrl(body.logoUrl) : store.branding.logoUrl,
    };

    if (store.branding.logoUrl && store.branding.logoUrl !== nextBrand.logoUrl) {
      await deleteKvLogoIfLocal(env, store.branding.logoUrl);
    }
    store.branding = nextBrand;
    addActivityLog(store, 'Branding Updated', 'Updated homepage heading, branding, or logo.', session.loginId);
    await saveStore(env, store);
    return jsonResponse(request, env, { branding: store.branding });
  }

  // Maintenance Mode
  if (pathname === '/api/admin/maintenance' && request.method === 'PUT') {
    const csrfErr = verifyCsrf(request, env);
    if (csrfErr) return csrfErr;
    const { session, errorResponse } = await requireAdminSession(request, env);
    if (errorResponse) return errorResponse;

    const { body, error, status } = await readJsonBody(request);
    if (error) return jsonResponse(request, env, { error }, status);

    const enabled = Boolean(body.enabled);
    const message =
      sanitizeText(body.message, 320) ||
      'BHARVIX is currently undergoing scheduled maintenance. Please visit again soon.';
    const store = await loadStore(env);
    store.maintenance = { enabled, message };
    addActivityLog(
      store,
      enabled ? 'Maintenance Enabled' : 'Maintenance Disabled',
      enabled ? 'Public portal switched to maintenance mode.' : 'Public portal is now live.',
      session.loginId
    );
    await saveStore(env, store);
    return jsonResponse(request, env, { maintenance: store.maintenance });
  }

  // Contact Info
  if (pathname === '/api/admin/contact' && request.method === 'PUT') {
    const csrfErr = verifyCsrf(request, env);
    if (csrfErr) return csrfErr;
    const { session, errorResponse } = await requireAdminSession(request, env);
    if (errorResponse) return errorResponse;

    const { body, error, status } = await readJsonBody(request);
    if (error) return jsonResponse(request, env, { error }, status);

    const whatsappNumber = sanitizeDigits(body.whatsappNumber, 15);
    const whatsappDisplay = sanitizeText(body.whatsappDisplay, 30);
    const email = sanitizeText(body.email, 120);
    const instagramHandle = sanitizeText(body.instagramHandle, 40).replace(/^@/, '');
    const advocateWhatsapp = sanitizeDigits(body.advocateWhatsapp, 15);
    const advocateHeading = sanitizeText(body.advocateHeading, 80);
    const advocateDescription = sanitizeText(body.advocateDescription, 240);

    if (email && !isValidEmail(email)) {
      return jsonResponse(request, env, { error: 'Please provide a valid email address.' }, 400);
    }
    if (instagramHandle && !/^[A-Za-z0-9._-]+$/.test(instagramHandle)) {
      return jsonResponse(request, env, { error: 'Instagram handle contains invalid characters.' }, 400);
    }

    const store = await loadStore(env);
    store.contact = {
      whatsappNumber: whatsappNumber || store.contact.whatsappNumber,
      whatsappDisplay: whatsappDisplay || store.contact.whatsappDisplay,
      email: email || store.contact.email,
      instagramHandle: instagramHandle || store.contact.instagramHandle,
      advocateWhatsapp: advocateWhatsapp || store.contact.advocateWhatsapp,
      advocateHeading: advocateHeading || store.contact.advocateHeading,
      advocateDescription: advocateDescription || store.contact.advocateDescription,
    };
    addActivityLog(store, 'Contact Updated', 'Updated public portal contact details.', session.loginId);
    await saveStore(env, store);
    return jsonResponse(request, env, { contact: store.contact });
  }

  // Activity Logs
  if (pathname === '/api/admin/logs' && request.method === 'DELETE') {
    const csrfErr = verifyCsrf(request, env);
    if (csrfErr) return csrfErr;
    const { session, errorResponse } = await requireAdminSession(request, env);
    if (errorResponse) return errorResponse;

    const store = await loadStore(env);
    store.logs = [];
    addActivityLog(store, 'Logs Cleared', 'Administrator cleared prior activity logs.', session.loginId);
    await saveStore(env, store);
    return jsonResponse(request, env, { logs: store.logs });
  }

  // Account & Security — Update Admin Login ID / Password
  if (pathname === '/api/admin/account' && request.method === 'PUT') {
    const csrfErr = verifyCsrf(request, env);
    if (csrfErr) return csrfErr;
    const { session, errorResponse } = await requireAdminSession(request, env);
    if (errorResponse) return errorResponse;

    const { body, error, status } = await readJsonBody(request);
    if (error) return jsonResponse(request, env, { error }, status);

    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newLoginIdRaw = typeof body.newLoginId === 'string' ? body.newLoginId.trim() : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';

    if (!currentPassword) {
      return jsonResponse(request, env, { error: 'Current password is required to save security changes.' }, 400);
    }

    const store = await loadStore(env);
    if (!store.admin || !(await verifyPassword(currentPassword, store.admin.passwordHash))) {
      addActivityLog(
        store,
        'Security Check Failed',
        'Incorrect current password entered during credential update.',
        session.loginId
      );
      await saveStore(env, store);
      return jsonResponse(request, env, { error: 'Current password is incorrect.' }, 401);
    }

    let updatedLoginId = store.admin.loginId;
    let changedId = false;
    let changedPw = false;

    if (newLoginIdRaw && newLoginIdRaw !== store.admin.loginId) {
      const loginErr = validateLoginId(newLoginIdRaw);
      if (loginErr) return jsonResponse(request, env, { error: loginErr }, 400);
      updatedLoginId = newLoginIdRaw;
      changedId = true;
    }

    if (newPassword || confirmPassword) {
      const pwErr = validatePasswordStrength(newPassword);
      if (pwErr) return jsonResponse(request, env, { error: pwErr }, 400);
      if (newPassword !== confirmPassword) {
        return jsonResponse(request, env, { error: 'New password and confirm password do not match.' }, 400);
      }
      if (await verifyPassword(newPassword, store.admin.passwordHash)) {
        return jsonResponse(request, env, { error: 'New password must be different from your current password.' }, 400);
      }
      store.admin.passwordHash = await hashPassword(newPassword);
      changedPw = true;
    }

    if (!changedId && !changedPw) {
      return jsonResponse(request, env, { error: 'No changes detected. Enter a new Login ID or a new Password.' }, 400);
    }

    store.admin.loginId = updatedLoginId;
    store.admin.updatedAt = new Date().toISOString();

    await revokeOtherSessions(env, session.tokenHash);
    const remainingTtl = Math.max(60, Math.floor((session.expiresAt - Date.now()) / 1000));
    await env.BHARVIX_STORE.put(
      `${SESSION_PREFIX}${session.tokenHash}`,
      JSON.stringify({
        loginId: updatedLoginId,
        role: store.admin.role,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
      }),
      { expirationTtl: remainingTtl }
    );

    const summary = [
      changedId ? `Login ID updated to "${updatedLoginId}"` : '',
      changedPw ? 'Password rotated' : '',
    ]
      .filter(Boolean)
      .join('; ');
    addActivityLog(store, 'Credentials Updated', summary, updatedLoginId);
    await saveStore(env, store);

    return jsonResponse(request, env, {
      message: 'Admin credentials updated securely.',
      loginId: updatedLoginId,
      updatedAt: store.admin.updatedAt,
    });
  }

  return jsonResponse(request, env, { error: 'API endpoint not found.' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env, url.pathname);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not Found', { status: 404 });
  },
};
