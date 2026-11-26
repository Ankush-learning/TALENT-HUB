const crypto = require('crypto');
const path = require('path');

function getConfig() {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const port = Number(process.env.PORT || 4000);
  const jwtSecret = process.env.JWT_SECRET || '';

  if (jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be set to a random value of at least 32 characters.');
  }

  const csrfSecret =
    process.env.CSRF_SECRET && process.env.CSRF_SECRET.length >= 32
      ? process.env.CSRF_SECRET
      : crypto.createHmac('sha256', jwtSecret).update('talenthub-csrf-secret').digest('hex');

  const rawOrigins = process.env.CLIENT_ORIGIN || `http://localhost:${port}`;
  const allowedOrigins = rawOrigins
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const dbClient = (process.env.DB_CLIENT || 'sqlite').toLowerCase();
  if (!['sqlite', 'mysql'].includes(dbClient)) {
    throw new Error(`Unsupported DB_CLIENT "${dbClient}". Use "sqlite" or "mysql".`);
  }

  const sqlitePath = path.resolve(
    process.cwd(),
    process.env.SQLITE_PATH || path.join('server', 'data', 'talenthub.db')
  );

  return {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    port,
    jwtSecret,
    csrfSecret,
    allowedOrigins,
    cookieSecure: process.env.COOKIE_SECURE === 'true',
    dbClient,
    sqlitePath,
    mysql: {
      host: process.env.DB_HOST || '127.0.0.1',
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'talenthub',
    },
  };
}

module.exports = { getConfig };
