const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { asyncRoute } = require('../middleware/validate');

const router = express.Router();

router.get(
  '/notifications',
  requireAuth,
  asyncRoute(async (req, res) => {
    const [rows] = await db.execute(
      'SELECT id, title, body, read_at AS readAt, created_at AS createdAt FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100',
      [req.user.id]
    );
    const unreadCount = rows.filter((item) => !item.readAt).length;
    res.json({ notifications: rows, unreadCount });
  })
);

router.post(
  '/notifications/read-all',
  requireAuth,
  asyncRoute(async (req, res) => {
    await db.execute(
      'UPDATE notifications SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP) WHERE user_id = ?',
      [req.user.id]
    );
    res.json({ ok: true });
  })
);

module.exports = router;
