import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const DATA_DIR = path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const STORE_FILE = path.join(DATA_DIR, 'portal-store.json');

const SESSION_COOKIE_NAME = 'bharvix_admin_session';
const SESSION_TTL_MS = Math.max(15, Number(process.env.SESSION_TTL_MINUTES) || 120) * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const MAX_LOGO_BYTES = 1024 * 1024; // 1 MB
const MAX_LOGS = 200;

const PUBLIC_FILES = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/config.js', 'config.js'],
  ['/style.css', 'style.css'],
  ['/script.js', 'script.js'],
  ['/admin.css', 'admin.css'],
  ['/admin.js', 'admin.js'],
]);

const ALLOWED_ORIGINS = new Set(
  String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      try {
        const parsed = new URL(entry);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          return parsed.origin.toLowerCase();
        }
      } catch {
        return '';
      }
      return '';
    })
    .filter(Boolean)
);

const ALLOWED_IMAGE_MIME = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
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
// FILESYSTEM & ATOMIC STORE HELPERS
// =====================================

function ensureDirs() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true, mode: 0o700 });
}

function cloneDefaultStore() {
  return JSON.parse(JSON.stringify(DEFAULT_STORE));
}

function loadStore() {
  ensureDirs();
  if (!fs.existsSync(STORE_FILE)) {
    const initial = cloneDefaultStore();
    saveStore(initial);
    return initial;
  }

  try {
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    const merged = cloneDefaultStore();
    if (parsed && typeof parsed === 'object') {
      merged.admin = parsed.admin || null;
      merged.branding = { ...merged.branding, ...(parsed.branding || {}) };
      merged.maintenance = { ...merged.maintenance, ...(parsed.maintenance || {}) };
      merged.contact = { ...merged.contact, ...(parsed.contact || {}) };
      if (Array.isArray(parsed.categories)) {
        merged.categories = [...new Set(parsed.categories.map(String).map((c) => c.trim()).filter(Boolean))];
      }
      if (Array.isArray(parsed.websites)) {
        merged.websites = parsed.websites;
      }
      if (Array.isArray(parsed.logs)) {
        merged.logs = parsed.logs.slice(0, MAX_LOGS);
      }
    }
    return merged;
  } catch (err) {
    console.error('Failed to read store file, initializing defaults:', err.message);
    return cloneDefaultStore();
  }
}

function saveStore(store) {
  ensureDirs();
  const tmpFile = `${STORE_FILE}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpFile, STORE_FILE);
}

// =====================================
// PASSWORD HASHING (SCRYPT + CONSTANT TIME)
// =====================================

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$${salt}$${key}`;
}

function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  if (!salt || !originalHex) return false;

  try {
    const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
    const original = Buffer.from(originalHex, 'hex');
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
  } catch {
    return false;
  }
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

function safeCompareText(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// =====================================
// INITIALIZE STORE & OPTIONAL ENV BOOTSTRAP
// =====================================

const store = loadStore();

// If env vars are configured and no admin record is saved yet, hash into store immediately (never keep plaintext).
if (!store.admin && process.env.ADMIN_INITIAL_PASSWORD && process.env.ADMIN_LOGIN_ID) {
  const envLoginId = process.env.ADMIN_LOGIN_ID.trim();
  const envPassword = process.env.ADMIN_INITIAL_PASSWORD;
  if (!validateLoginId(envLoginId) && envPassword.length >= 8) {
    const now = new Date().toISOString();
    store.admin = {
      loginId: envLoginId,
      passwordHash: hashPassword(envPassword),
      role: 'super_admin',
      createdAt: now,
      updatedAt: now,
    };
    saveStore(store);
    console.log('Initialized admin account from environment variables.');
  } else {
    console.warn('ADMIN_LOGIN_ID / ADMIN_INITIAL_PASSWORD provided but did not meet validation rules.');
  }
}

function addActivityLog(action, detail = '', actor = 'system') {
  const entry = {
    id: crypto.randomUUID(),
    action: String(action).slice(0, 80),
    detail: String(detail).slice(0, 240),
    actor: String(actor).slice(0, 60),
    timestamp: new Date().toISOString(),
  };
  store.logs.unshift(entry);
  if (store.logs.length > MAX_LOGS) {
    store.logs = store.logs.slice(0, MAX_LOGS);
  }
}

// =====================================
// SESSIONS, COOKIES & RATE LIMITING
// =====================================

// Map<sha256(token), { loginId, role, createdAt, expiresAt }>
const sessions = new Map();
// Map<key, { count, firstAttempt, lockedUntil }>
const loginAttempts = new Map();

function hashSessionToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function pruneExpiredSessions() {
  const now = Date.now();
  for (const [key, session] of sessions.entries()) {
    if (session.expiresAt <= now) {
      sessions.delete(key);
    }
  }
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

function isHttpsRequest(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return req.secure || proto === 'https';
}

function setSessionCookie(req, res, rawToken, maxAgeMs) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Strict');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Strict');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function getActiveSession(req) {
  pruneExpiredSessions();
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;
  const tokenHash = hashSessionToken(rawToken);
  const session = sessions.get(tokenHash);
  if (!session || session.expiresAt <= Date.now()) {
    sessions.delete(tokenHash);
    return null;
  }
  return { tokenHash, ...session };
}

function createSession(loginId, role) {
  pruneExpiredSessions();
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  sessions.set(tokenHash, {
    loginId,
    role,
    createdAt: now,
    expiresAt,
  });
  return { rawToken, expiresAt };
}

function checkRateLimit(key) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry) return { blocked: false, retryAfter: 0 };

  if (entry.lockedUntil && entry.lockedUntil > now) {
    return {
      blocked: true,
      retryAfter: Math.ceil((entry.lockedUntil - now) / 1000),
    };
  }
  if (now - entry.firstAttempt > LOCKOUT_MS) {
    loginAttempts.delete(key);
    return { blocked: false, retryAfter: 0 };
  }
  return { blocked: false, retryAfter: 0 };
}

function recordFailedAttempt(key) {
  const now = Date.now();
  const existing = loginAttempts.get(key);
  if (!existing || now - existing.firstAttempt > LOCKOUT_MS) {
    loginAttempts.set(key, { count: 1, firstAttempt: now, lockedUntil: 0 });
    return { remaining: MAX_FAILED_ATTEMPTS - 1, locked: false, retryAfter: 0 };
  }
  existing.count += 1;
  if (existing.count >= MAX_FAILED_ATTEMPTS) {
    existing.lockedUntil = now + LOCKOUT_MS;
    return {
      remaining: 0,
      locked: true,
      retryAfter: Math.ceil(LOCKOUT_MS / 1000),
    };
  }
  return { remaining: MAX_FAILED_ATTEMPTS - existing.count, locked: false, retryAfter: 0 };
}

function clearRateLimit(key) {
  loginAttempts.delete(key);
}

// =====================================
// VALIDATION & SANITIZATION HELPERS
// =====================================

function sanitizeText(value, maxLen = 200) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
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
  // Allow safe internal uploaded logo path
  if (/^\/api\/uploads\/[a-f0-9-]{36}\.(png|jpg|webp|gif)$/i.test(trimmed)) {
    return trimmed;
  }
  return safeExternalUrl(trimmed);
}

function verifyMagicBytes(buffer, ext) {
  if (buffer.length < 12) return false;
  if (ext === 'png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (ext === 'jpg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ext === 'gif') {
    const sig = buffer.subarray(0, 6).toString('ascii');
    return sig === 'GIF87a' || sig === 'GIF89a';
  }
  if (ext === 'webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

function removeUploadedFileIfLocal(logoUrl) {
  if (typeof logoUrl !== 'string') return;
  const match = /^\/api\/uploads\/([a-f0-9-]{36}\.(png|jpg|webp|gif))$/i.exec(logoUrl.trim());
  if (!match) return;
  const resolved = path.resolve(UPLOAD_DIR, match[1]);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) return;
  if (fs.existsSync(resolved)) {
    try {
      fs.unlinkSync(resolved);
    } catch (err) {
      console.warn('Could not delete old logo file:', err.message);
    }
  }
}

function sanitizeDigits(value, maxLen = 20) {
  return String(value || '').replace(/\D/g, '').slice(0, maxLen);
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

// =====================================
// GLOBAL SECURITY HEADERS & BODY PARSER
// =====================================

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

app.use(express.json({ limit: '2mb' }));

// Reject malformed JSON cleanly
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload is too large (max 2 MB).' });
  }
  return next(err);
});

function getExpectedHost(req) {
  return String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
}

function parseOriginInfo(req, originHeader) {
  if (!originHeader || typeof originHeader !== 'string') return null;
  try {
    const parsed = new URL(originHeader.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const expectedHost = getExpectedHost(req);
    const sameHost = Boolean(expectedHost && parsed.host.toLowerCase() === expectedHost);
    const allowedCrossOrigin = !sameHost && ALLOWED_ORIGINS.has(parsed.origin.toLowerCase());
    return {
      origin: parsed.origin,
      host: parsed.host.toLowerCase(),
      sameHost,
      allowedCrossOrigin,
      allowed: sameHost || allowedCrossOrigin,
    };
  } catch {
    return null;
  }
}

// Strict CORS allowlist for API routes when frontend is hosted on a separate origin
app.use('/api', (req, res, next) => {
  const originHeader = req.headers.origin;
  if (originHeader) {
    const info = parseOriginInfo(req, originHeader);
    res.setHeader('Vary', 'Origin');
    if (info && info.allowed) {
      res.setHeader('Access-Control-Allow-Origin', info.origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With');
      res.setHeader('Access-Control-Max-Age', '600');
    } else if (req.method === 'OPTIONS') {
      return res.status(403).json({ error: 'Origin not allowed by CORS policy.' });
    }
  }

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  return next();
});

// CSRF protection for state-changing API routes (same-host or allowlisted Origin + custom header required)
function verifyCsrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

  const xRequestedWith = String(req.headers['x-requested-with'] || '');
  const origin = req.headers.origin;

  if (origin) {
    const info = parseOriginInfo(req, origin);
    if (!info) {
      return res.status(403).json({ error: 'Invalid Origin header.' });
    }
    if (!info.allowed) {
      return res.status(403).json({ error: 'Cross-origin request rejected.' });
    }
    if (info.allowedCrossOrigin && xRequestedWith !== 'BHARVIX-Admin') {
      return res.status(403).json({ error: 'Missing required request verification header.' });
    }
  } else if (xRequestedWith !== 'BHARVIX-Admin') {
    return res.status(403).json({ error: 'Missing required request verification header.' });
  }

  return next();
}

function requireAdmin(req, res, next) {
  const session = getActiveSession(req);
  if (!session) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }
  if (session.role !== 'super_admin' && session.role !== 'admin') {
    return res.status(403).json({ error: 'Insufficient permissions.' });
  }
  req.adminSession = session;
  return next();
}

// =====================================
// PUBLIC PORTAL ENDPOINT (NO AUTH)
// =====================================

const PUBLIC_SITE_STATUSES = new Set(['active', 'coming_soon', 'maintenance']);
const ALL_SITE_STATUSES = new Set(['active', 'coming_soon', 'maintenance', 'inactive', 'draft']);

app.get('/api/health', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ status: 'ok', service: 'bharvix-backend' });
});

app.get('/api/public/portal', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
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

  res.json({
    branding: store.branding,
    maintenance: store.maintenance,
    contact: store.contact,
    categories: store.categories,
    websites: publicWebsites,
  });
});

// Safe uploaded logo file serving (confined strictly to UPLOAD_DIR)
app.get('/api/uploads/:filename', (req, res) => {
  const filename = String(req.params.filename || '');
  if (!/^[a-f0-9-]{36}\.(png|jpg|webp|gif)$/i.test(filename)) {
    return res.status(404).end();
  }
  const resolved = path.resolve(UPLOAD_DIR, filename);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(resolved)) {
    return res.status(404).end();
  }
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  return res.sendFile(resolved);
});

// =====================================
// AUTHENTICATION ENDPOINTS
// =====================================

app.get('/api/auth/session', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const session = getActiveSession(req);
  if (session) {
    return res.json({
      authenticated: true,
      loginId: session.loginId,
      role: session.role,
      expiresAt: session.expiresAt,
    });
  }
  return res.json({
    authenticated: false,
  });
});

app.post('/api/auth/login', verifyCsrf, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!store.admin) {
    return res.status(503).json({
      error: 'Admin Login service is currently unavailable. Please connect the BHARVIX backend server.',
    });
  }

  const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
  const loginId = sanitizeText(req.body?.loginId, 48);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!loginId || !password) {
    return res.status(400).json({ error: 'Please enter both Login ID and Password.' });
  }

  const rateKey = `ip:${clientIp}`;
  const status = checkRateLimit(rateKey);
  if (status.blocked) {
    res.setHeader('Retry-After', String(status.retryAfter));
    return res.status(429).json({
      error: `Too many failed login attempts. Try again in ${Math.ceil(status.retryAfter / 60)} minute(s).`,
      retryAfter: status.retryAfter,
    });
  }

  const idMatches = safeCompareText(loginId.toLowerCase(), store.admin.loginId.toLowerCase());
  const pwMatches = verifyPassword(password, store.admin.passwordHash);

  if (!idMatches || !pwMatches) {
    const result = recordFailedAttempt(rateKey);
    addActivityLog('Failed Login Attempt', `Unsuccessful login attempt from ${clientIp}.`, 'anonymous');
    saveStore(store);

    if (result.locked) {
      res.setHeader('Retry-After', String(result.retryAfter));
      return res.status(429).json({
        error: `Account login temporarily locked for 15 minutes due to repeated failed attempts.`,
        retryAfter: result.retryAfter,
      });
    }

    return res.status(401).json({
      error: `Invalid Login ID or Password. ${result.remaining} attempt(s) remaining before temporary lockout.`,
    });
  }

  clearRateLimit(rateKey);
  const { rawToken, expiresAt } = createSession(store.admin.loginId, store.admin.role);
  setSessionCookie(req, res, rawToken, SESSION_TTL_MS);

  addActivityLog('Admin Login', 'Administrator signed in securely.', store.admin.loginId);
  saveStore(store);

  return res.json({
    authenticated: true,
    loginId: store.admin.loginId,
    role: store.admin.role,
    expiresAt,
  });
});

app.post('/api/auth/logout', verifyCsrf, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const session = getActiveSession(req);
  if (session) {
    sessions.delete(session.tokenHash);
    addActivityLog('Admin Logout', 'Administrator signed out.', session.loginId);
    saveStore(store);
  }
  clearSessionCookie(req, res);
  return res.json({ authenticated: false });
});

// =====================================
// PROTECTED ADMIN API ENDPOINTS
// =====================================

app.get('/api/admin/data', requireAdmin, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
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

  res.json({
    stats: {
      totalWebsites: totalSites + 1, // +1 for official BHARVIX portal
      managedWebsites: totalSites,
      activeWebsites: activeSites + 1,
      comingSoonWebsites: comingSoonSites,
      hiddenWebsites: hiddenSites,
      totalCategories: store.categories.length,
      maintenanceMode: Boolean(store.maintenance.enabled),
      totalLogs: store.logs.length,
    },
    admin: {
      loginId: store.admin?.loginId || req.adminSession.loginId,
      role: store.admin?.role || req.adminSession.role,
      updatedAt: store.admin?.updatedAt || null,
      sessionExpiresAt: req.adminSession.expiresAt,
    },
    branding: store.branding,
    maintenance: store.maintenance,
    contact: store.contact,
    categories: store.categories,
    websites: store.websites,
    logs: store.logs,
  });
});

// Logo upload (strict MIME + magic bytes + random UUID filename)
app.post('/api/admin/upload-logo', verifyCsrf, requireAdmin, (req, res) => {
  const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl);
  if (!match) {
    return res.status(400).json({
      error: 'Only PNG, JPG, WEBP, or GIF image files are allowed.',
    });
  }

  const mime = match[1].toLowerCase();
  const ext = ALLOWED_IMAGE_MIME.get(mime);
  if (!ext) {
    return res.status(400).json({ error: 'Unsupported image format.' });
  }

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > MAX_LOGO_BYTES) {
    return res.status(400).json({ error: 'Image file must be under 1 MB.' });
  }

  if (!verifyMagicBytes(buffer, ext)) {
    return res.status(400).json({ error: 'Uploaded file content does not match its image type.' });
  }

  ensureDirs();
  const fileName = `${crypto.randomUUID()}.${ext}`;
  const targetPath = path.resolve(UPLOAD_DIR, fileName);
  if (!targetPath.startsWith(UPLOAD_DIR + path.sep)) {
    return res.status(400).json({ error: 'Invalid upload destination.' });
  }

  fs.writeFileSync(targetPath, buffer, { mode: 0o600 });
  addActivityLog('Logo Uploaded', `Uploaded new ${ext.toUpperCase()} logo asset.`, req.adminSession.loginId);
  saveStore(store);

  return res.status(201).json({
    logoUrl: `/api/uploads/${fileName}`,
  });
});

// Add Website
app.post('/api/admin/websites', verifyCsrf, requireAdmin, (req, res) => {
  const name = sanitizeText(req.body?.name, 80);
  const rawUrl = String(req.body?.url || '').trim();
  const url = rawUrl ? safeExternalUrl(rawUrl) : '';
  const description = sanitizeText(req.body?.description, 320);
  const category = sanitizeText(req.body?.category, 50) || 'Digital Service';
  const rawStatus = String(req.body?.status || 'active').toLowerCase();
  const status = ALL_SITE_STATUSES.has(rawStatus) ? rawStatus : 'active';
  const visible = req.body?.visible !== false;
  const logo = safeLogoUrl(req.body?.logo || '');

  if (!name) return res.status(400).json({ error: 'Website name is required.' });
  if (status === 'active' && !url) {
    return res.status(400).json({ error: 'A valid http:// or https:// website URL is required for Active websites.' });
  }
  if (rawUrl && !url) {
    return res.status(400).json({ error: 'Website URL must start with http:// or https://.' });
  }

  const now = new Date().toISOString();
  const website = {
    id: crypto.randomUUID(),
    name,
    url,
    description: description || 'Explore this BHARVIX digital platform.',
    category,
    logo,
    status,
    visible,
    tags: [],
    createdAt: now,
    updatedAt: now,
  };

  if (!store.categories.some((c) => c.toLowerCase() === category.toLowerCase())) {
    store.categories.push(category);
  }

  store.websites.unshift(website);
  addActivityLog('Website Added', `Added "${name}" (${category}, status: ${status}).`, req.adminSession.loginId);
  saveStore(store);

  return res.status(201).json({ website });
});

// Update Website
app.put('/api/admin/websites/:id', verifyCsrf, requireAdmin, (req, res) => {
  const id = sanitizeText(req.params.id, 64);
  const index = store.websites.findIndex((s) => s.id === id);
  if (index === -1) return res.status(404).json({ error: 'Website not found.' });

  const existing = store.websites[index];
  const name = req.body?.name !== undefined ? sanitizeText(req.body.name, 80) : existing.name;
  const rawUrl = req.body?.url !== undefined ? String(req.body.url || '').trim() : existing.url;
  const url = rawUrl ? safeExternalUrl(rawUrl) : '';
  const description =
    req.body?.description !== undefined ? sanitizeText(req.body.description, 320) : existing.description;
  const category =
    req.body?.category !== undefined
      ? sanitizeText(req.body.category, 50) || 'Digital Service'
      : existing.category;
  const requestedStatus = req.body?.status !== undefined ? String(req.body.status).toLowerCase() : existing.status;
  const status = ALL_SITE_STATUSES.has(requestedStatus) ? requestedStatus : existing.status;
  const visible = req.body?.visible !== undefined ? Boolean(req.body.visible) : existing.visible;
  const logo = req.body?.logo !== undefined ? safeLogoUrl(req.body.logo) : existing.logo;

  if (!name) return res.status(400).json({ error: 'Website name is required.' });
  if (status === 'active' && !url) {
    return res.status(400).json({ error: 'A valid http:// or https:// website URL is required for Active websites.' });
  }
  if (rawUrl && !url) {
    return res.status(400).json({ error: 'Website URL must start with http:// or https://.' });
  }

  if (existing.logo && existing.logo !== logo) {
    removeUploadedFileIfLocal(existing.logo);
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
    status,
    visible,
    logo,
    updatedAt: new Date().toISOString(),
  };

  store.websites[index] = updated;
  addActivityLog('Website Updated', `Updated "${name}" (status: ${status}, visible: ${visible}).`, req.adminSession.loginId);
  saveStore(store);

  return res.json({ website: updated });
});

// Delete Website
app.delete('/api/admin/websites/:id', verifyCsrf, requireAdmin, (req, res) => {
  const id = sanitizeText(req.params.id, 64);
  const index = store.websites.findIndex((s) => s.id === id);
  if (index === -1) return res.status(404).json({ error: 'Website not found.' });

  const [removed] = store.websites.splice(index, 1);
  if (removed.logo) {
    removeUploadedFileIfLocal(removed.logo);
  }
  addActivityLog('Website Deleted', `Deleted "${removed.name}".`, req.adminSession.loginId);
  saveStore(store);

  return res.json({ deletedId: id });
});

// Category Management
app.post('/api/admin/categories', verifyCsrf, requireAdmin, (req, res) => {
  const name = sanitizeText(req.body?.name, 50);
  if (!name) return res.status(400).json({ error: 'Category name is required.' });

  if (store.categories.some((c) => c.toLowerCase() === name.toLowerCase())) {
    return res.status(409).json({ error: 'Category already exists.' });
  }

  store.categories.push(name);
  addActivityLog('Category Added', `Added category "${name}".`, req.adminSession.loginId);
  saveStore(store);

  return res.status(201).json({ categories: store.categories });
});

app.delete('/api/admin/categories/:name', verifyCsrf, requireAdmin, (req, res) => {
  const target = sanitizeText(decodeURIComponent(req.params.name || ''), 50);
  if (!target) return res.status(400).json({ error: 'Category name is required.' });
  if (target.toLowerCase() === 'official') {
    return res.status(400).json({ error: 'The Official category cannot be removed.' });
  }

  const next = store.categories.filter((c) => c.toLowerCase() !== target.toLowerCase());
  if (next.length === store.categories.length) {
    return res.status(404).json({ error: 'Category not found.' });
  }

  store.categories = next;
  addActivityLog('Category Deleted', `Removed category "${target}".`, req.adminSession.loginId);
  saveStore(store);

  return res.json({ categories: store.categories });
});

// Homepage Branding & Logo Management
app.put('/api/admin/branding', verifyCsrf, requireAdmin, (req, res) => {
  const nextBrand = {
    brandName: sanitizeText(req.body?.brandName, 40) || 'BHARVIX',
    heroTag: sanitizeText(req.body?.heroTag, 60) || 'DIGITAL INNOVATION PLATFORM',
    heroHeading: sanitizeText(req.body?.heroHeading, 80) || 'Building a',
    heroHeadingAccent: sanitizeText(req.body?.heroHeadingAccent, 60),
    heroHeadingSuffix: sanitizeText(req.body?.heroHeadingSuffix, 60),
    heroDescription: sanitizeText(req.body?.heroDescription, 340) || store.branding.heroDescription,
    tagline: sanitizeText(req.body?.tagline, 100) || 'One Platform. Multiple Possibilities.',
    logoUrl: req.body?.logoUrl !== undefined ? safeLogoUrl(req.body.logoUrl) : store.branding.logoUrl,
  };

  if (store.branding.logoUrl && store.branding.logoUrl !== nextBrand.logoUrl) {
    removeUploadedFileIfLocal(store.branding.logoUrl);
  }

  store.branding = nextBrand;
  addActivityLog('Branding Updated', 'Updated homepage heading, branding, or logo.', req.adminSession.loginId);
  saveStore(store);

  return res.json({ branding: store.branding });
});

// Maintenance Mode
app.put('/api/admin/maintenance', verifyCsrf, requireAdmin, (req, res) => {
  const enabled = Boolean(req.body?.enabled);
  const message =
    sanitizeText(req.body?.message, 320) ||
    'BHARVIX is currently undergoing scheduled maintenance. Please visit again soon.';

  store.maintenance = { enabled, message };
  addActivityLog(
    enabled ? 'Maintenance Enabled' : 'Maintenance Disabled',
    enabled ? 'Public portal switched to maintenance mode.' : 'Public portal is now live.',
    req.adminSession.loginId
  );
  saveStore(store);

  return res.json({ maintenance: store.maintenance });
});

// Contact Information Management
app.put('/api/admin/contact', verifyCsrf, requireAdmin, (req, res) => {
  const whatsappNumber = sanitizeDigits(req.body?.whatsappNumber, 15);
  const whatsappDisplay = sanitizeText(req.body?.whatsappDisplay, 30);
  const email = sanitizeText(req.body?.email, 120);
  const instagramHandle = sanitizeText(req.body?.instagramHandle, 40).replace(/^@/, '');
  const advocateWhatsapp = sanitizeDigits(req.body?.advocateWhatsapp, 15);
  const advocateHeading = sanitizeText(req.body?.advocateHeading, 80);
  const advocateDescription = sanitizeText(req.body?.advocateDescription, 240);

  if (email && !isValidEmail(email)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }
  if (instagramHandle && !/^[A-Za-z0-9._-]+$/.test(instagramHandle)) {
    return res.status(400).json({ error: 'Instagram handle contains invalid characters.' });
  }

  store.contact = {
    whatsappNumber: whatsappNumber || store.contact.whatsappNumber,
    whatsappDisplay: whatsappDisplay || store.contact.whatsappDisplay,
    email: email || store.contact.email,
    instagramHandle: instagramHandle || store.contact.instagramHandle,
    advocateWhatsapp: advocateWhatsapp || store.contact.advocateWhatsapp,
    advocateHeading: advocateHeading || store.contact.advocateHeading,
    advocateDescription: advocateDescription || store.contact.advocateDescription,
  };

  addActivityLog('Contact Updated', 'Updated public portal contact details.', req.adminSession.loginId);
  saveStore(store);

  return res.json({ contact: store.contact });
});

// Activity Logs
app.delete('/api/admin/logs', verifyCsrf, requireAdmin, (req, res) => {
  store.logs = [];
  addActivityLog('Logs Cleared', 'Administrator cleared prior activity logs.', req.adminSession.loginId);
  saveStore(store);
  return res.json({ logs: store.logs });
});

// Account & Security — Change Admin Login ID and/or Password
app.put('/api/admin/account', verifyCsrf, requireAdmin, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newLoginIdRaw = typeof req.body?.newLoginId === 'string' ? req.body.newLoginId.trim() : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

  if (!currentPassword) {
    return res.status(400).json({ error: 'Current password is required to save security changes.' });
  }

  if (!store.admin || !verifyPassword(currentPassword, store.admin.passwordHash)) {
    addActivityLog('Security Check Failed', 'Incorrect current password entered during credential update.', req.adminSession.loginId);
    saveStore(store);
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }

  let updatedLoginId = store.admin.loginId;
  let changedId = false;
  let changedPw = false;

  if (newLoginIdRaw && newLoginIdRaw !== store.admin.loginId) {
    const loginErr = validateLoginId(newLoginIdRaw);
    if (loginErr) return res.status(400).json({ error: loginErr });
    updatedLoginId = newLoginIdRaw;
    changedId = true;
  }

  if (newPassword || confirmPassword) {
    const pwErr = validatePasswordStrength(newPassword);
    if (pwErr) return res.status(400).json({ error: pwErr });
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'New password and confirm password do not match.' });
    }
    if (verifyPassword(newPassword, store.admin.passwordHash)) {
      return res.status(400).json({ error: 'New password must be different from your current password.' });
    }
    store.admin.passwordHash = hashPassword(newPassword);
    changedPw = true;
  }

  if (!changedId && !changedPw) {
    return res.status(400).json({ error: 'No changes detected. Enter a new Login ID or a new Password.' });
  }

  store.admin.loginId = updatedLoginId;
  store.admin.updatedAt = new Date().toISOString();

  // Invalidate all other active sessions for security
  const currentTokenHash = req.adminSession.tokenHash;
  for (const key of sessions.keys()) {
    if (key !== currentTokenHash) {
      sessions.delete(key);
    }
  }
  // Update current session's loginId
  const currentSessionObj = sessions.get(currentTokenHash);
  if (currentSessionObj) {
    currentSessionObj.loginId = updatedLoginId;
  }

  const summary = [
    changedId ? `Login ID updated to "${updatedLoginId}"` : '',
    changedPw ? 'Password rotated' : '',
  ].filter(Boolean).join('; ');

  addActivityLog('Credentials Updated', summary, updatedLoginId);
  saveStore(store);

  return res.json({
    message: 'Admin credentials updated securely.',
    loginId: updatedLoginId,
    updatedAt: store.admin.updatedAt,
  });
});

// Reject unknown API endpoints with JSON 404
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// =====================================
// STRICT STATIC FILE ALLOWLIST
// =====================================

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return next();
  }
  const fileName = PUBLIC_FILES.get(req.path);
  if (fileName) {
    return res.sendFile(path.join(__dirname, fileName));
  }
  return next();
});

app.use((req, res) => {
  if (req.method === 'GET' || req.method === 'HEAD') {
    return res.sendFile(path.join(__dirname, 'index.html'));
  }
  return res.status(404).json({ error: 'Not Found' });
});

app.listen(PORT, HOST, () => {
  console.log(`BHARVIX Master Portal running at http://${HOST}:${PORT}`);
});
