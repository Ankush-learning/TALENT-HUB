const express = require('express');
const db = require('../db');
const { requireAuth, allowRoles } = require('../middleware/auth');
const { asyncRoute, parsePositiveInt } = require('../middleware/validate');

const router = express.Router();

router.get(
  '/events',
  asyncRoute(async (req, res) => {
    const [rows] = await db.execute(
      'SELECT id, title, event_at AS eventAt, description FROM events ORDER BY event_at ASC'
    );
    res.json({ events: rows });
  })
);

router.get(
  '/events/mine',
  requireAuth,
  asyncRoute(async (req, res) => {
    const [rows] = await db.execute(
      'SELECT e.id, e.title, e.event_at AS eventAt, e.description FROM event_registrations er JOIN events e ON e.id = er.event_id WHERE er.user_id = ? ORDER BY e.event_at ASC',
      [req.user.id]
    );
    res.json({ events: rows });
  })
);

router.post(
  '/events/:id/register',
  requireAuth,
  allowRoles('student'),
  asyncRoute(async (req, res) => {
    const eventId = parsePositiveInt(req.params.id, 'event ID');
    const [events] = await db.execute(
      'SELECT id, title FROM events WHERE id = ? LIMIT 1',
      [eventId]
    );
    if (!events.length) {
      return res.status(404).json({ error: 'Event not found.' });
    }

    let created = false;
    try {
      await db.execute(
        'INSERT INTO event_registrations (user_id, event_id) VALUES (?, ?)',
        [req.user.id, eventId]
      );
      created = true;
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY') throw err;
    }

    if (created) {
      await db.execute(
        'INSERT INTO notifications (user_id, title, body) VALUES (?, ?, ?)',
        [req.user.id, 'Event registered', `You are registered for "${events[0].title}".`]
      );
    }

    return res.json({ registered: true, alreadyRegistered: !created });
  })
);

module.exports = router;
