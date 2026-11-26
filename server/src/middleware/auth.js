const jwt = require('jsonwebtoken');
const db = require('../db');
const { getConfig } = require('../config');

const SESSION_COOKIE_NAME = 'th_session';
const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;

function signSessionToken(user) {
  const config = getConfig();
  // Store only non-PII subject identifier and role in the JWT payload (avoids exposing email/name in token).
  return jwt.sign({ sub: String(user.id), role: user.role }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '8h',
    issuer: 'talenthub',
  });
}

function getSessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE === 'true',
    sameSite: 'strict',
    maxAge: SESSION_MAX_AGE_MS,
    path: '/',
  };
}

function setSessionCookie(res, user) {
  const token = signSessionToken(user);
  res.cookie(SESSION_COOKIE_NAME, token, getSessionCookieOptions());
}

function clearSessionCookie(res) {
  const { maxAge, ...clearOpts } = getSessionCookieOptions();
  res.clearCookie(SESSION_COOKIE_NAME, clearOpts);
}

async function loadUserFromToken(token) {
  const config = getConfig();
  const payload = jwt.verify(token, config.jwtSecret, {
    algorithms: ['HS256'],
    issuer: 'talenthub',
  });
  const userId = Number(payload.sub);
  if (!Number.isInteger(userId) || userId <= 0) {
    return null;
  }
  const [rows] = await db.execute(
    'SELECT id, name, email, role FROM users WHERE id = ? LIMIT 1',
    [userId]
  );
  if (!rows.length) {
    return null;
  }
  return rows[0];
}

async function requireAuth(req, res, next) {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (!token) {
    return res.status(401).json({ error: 'Please sign in to continue.' });
  }
  try {
    const user = await loadUserFromToken(token);
    if (!user) {
      return res.status(401).json({ error: 'Session is no longer valid. Please sign in again.' });
    }
    req.user = user;
    return next();
  } catch {
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }
}

async function optionalAuth(req, res, next) {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (!token) return next();
  try {
    const user = await loadUserFromToken(token);
    if (user) req.user = user;
  } catch {
    // Ignore expired or invalid cookie on public routes.
  }
  return next();
}

function allowRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    }
    return next();
  };
}

module.exports = {
  SESSION_COOKIE_NAME,
  signSessionToken,
  setSessionCookie,
  clearSessionCookie,
  requireAuth,
  optionalAuth,
  allowRoles,
};
