const express = require('express');
const db = require('../db');
const { asyncRoute } = require('../middleware/validate');
const { createAuthRouter } = require('./auth');
const jobsRouter = require('./jobs');
const applicationsRouter = require('./applications');
const savedRouter = require('./saved');
const eventsRouter = require('./events');
const profileRouter = require('./profile');
const messagesRouter = require('./messages');
const notificationsRouter = require('./notifications');
const recruiterRouter = require('./recruiter');
const securityReviewsRouter = require('./securityReviews');

function createApiRouter({ generateCsrfToken }) {
  const router = express.Router();

  router.get(
    '/health',
    asyncRoute(async (req, res) => {
      await db.query('SELECT 1');
      res.json({ status: 'ok', database: 'connected', client: db.getClientType() });
    })
  );

  router.use('/auth', createAuthRouter({ generateCsrfToken }));
  router.use(jobsRouter);
  router.use(applicationsRouter);
  router.use(savedRouter);
  router.use(eventsRouter);
  router.use(profileRouter);
  router.use(messagesRouter);
  router.use(notificationsRouter);
  router.use(recruiterRouter);
  router.use(securityReviewsRouter);

  return router;
}

module.exports = { createApiRouter };
