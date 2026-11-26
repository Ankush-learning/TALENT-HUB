const { doubleCsrf } = require('csrf-csrf');
const { SESSION_COOKIE_NAME } = require('./auth');

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function createCsrfMiddleware(config) {
  const csrfInstance = doubleCsrf({
    getSecret: () => config.csrfSecret,
    getSessionIdentifier: (req) => req.cookies?.[SESSION_COOKIE_NAME] || 'guest',
    cookieName: config.cookieSecure ? '__Host-th.csrf' : 'th.csrf',
    cookieOptions: {
      httpOnly: true,
      sameSite: 'strict',
      path: '/',
      secure: process.env.COOKIE_SECURE === 'true',
    },
    size: 32,
    ignoredMethods: ['GET', 'HEAD', 'OPTIONS'],
    getCsrfTokenFromRequest: (req) => req.get('x-csrf-token'),
  });

  function originGuard(req, res, next) {
    if (!MUTATING_METHODS.has(req.method)) {
      return next();
    }

    const fetchSite = req.get('sec-fetch-site');
    if (fetchSite === 'cross-site') {
      return res.status(403).json({ error: 'Cross-site request blocked.' });
    }

    const origin = req.get('origin');
    if (origin) {
      const normalized = origin.replace(/\/+$/, '');
      const allowed = new Set(config.allowedOrigins);
      const host = req.get('host');
      if (host) {
        allowed.add(`${req.protocol}://${host}`);
      }
      if (!allowed.has(normalized)) {
        return res.status(403).json({ error: 'Cross-origin request blocked.' });
      }
    }

    return next();
  }

  return {
    originGuard,
    generateCsrfToken: csrfInstance.generateCsrfToken,
    doubleCsrfProtection: csrfInstance.doubleCsrfProtection,
    invalidCsrfTokenError: csrfInstance.invalidCsrfTokenError,
  };
}

module.exports = { createCsrfMiddleware };
