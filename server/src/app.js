const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const { ZodError } = require('zod');
const { getConfig } = require('./config');
const { createCsrfMiddleware } = require('./middleware/csrf');
const { HttpError } = require('./middleware/validate');
const { createApiRouter } = require('./routes/api');

function createApp() {
  const config = getConfig();
  const app = express();
  const isTest = config.nodeEnv === 'test';

  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/+$/, '');
        if (config.allowedOrigins.includes(normalized)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '30kb' }));
  app.use(cookieParser());

  const {
    originGuard,
    generateCsrfToken,
    doubleCsrfProtection,
    invalidCsrfTokenError,
  } = createCsrfMiddleware(config);

  const authRateLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: isTest ? 500 : 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please try again later.' },
  });

  const apiRateLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: isTest ? 2000 : 250,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down.' },
  });

  app.use('/api', apiRateLimit);
  app.use('/api/auth', authRateLimit);
  app.use('/api', originGuard);
  app.use('/api', doubleCsrfProtection);
  app.use('/api', createApiRouter({ generateCsrfToken }));

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const clientDir = path.join(__dirname, '../../client');
  app.use(express.static(clientDir));
  app.get('*', (req, res) => {
    res.sendFile(path.join(clientDir, 'index.html'));
  });

  app.use((err, req, res, next) => {
    if (err === invalidCsrfTokenError || err?.code === 'EBADCSRFTOKEN') {
      return res
        .status(403)
        .json({ error: 'Invalid or missing CSRF token. Please refresh and try again.' });
    }
    if (err instanceof ZodError) {
      return res.status(400).json({
        error: err.issues[0]?.message || 'Invalid input.',
        details: err.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Malformed JSON request body.' });
    }
    if (err?.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'This record already exists.' });
    }
    if (!isTest) {
      console.error(err);
    }
    return res.status(500).json({
      error: config.isProduction
        ? 'Unexpected server error.'
        : 'Request failed. Check server logs.',
    });
  });

  return app;
}

module.exports = { createApp };
