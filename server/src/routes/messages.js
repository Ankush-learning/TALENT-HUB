const express = require('express');
const { z } = require('zod');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { asyncRoute } = require('../middleware/validate');

const router = express.Router();

router.get(
  '/messages',
  requireAuth,
  asyncRoute(async (req, res) => {
    const [rows] = await db.execute(
      'SELECT m.id, m.body, m.created_at AS createdAt, m.sender_id AS senderId, s.name AS sender, r.name AS recipient FROM messages m JOIN users s ON s.id = m.sender_id JOIN users r ON r.id = m.recipient_id WHERE m.sender_id = ? OR m.recipient_id = ? ORDER BY m.created_at DESC, m.id DESC LIMIT 100',
      [req.user.id, req.user.id]
    );

    res.json({
      messages: rows.map((row) => ({
        id: row.id,
        body: row.body,
        createdAt: row.createdAt,
        sender: row.sender,
        recipient: row.recipient,
        direction: String(row.senderId) === String(req.user.id) ? 'sent' : 'received',
      })),
    });
  })
);

router.post(
  '/messages',
  requireAuth,
  asyncRoute(async (req, res) => {
    const data = z
      .object({
        recipientEmail: z.string().trim().email().max(190),
        body: z.string().trim().min(1, 'Message cannot be empty.').max(3000),
      })
      .parse(req.body);

    const recipientEmail = data.recipientEmail.toLowerCase();
    if (recipientEmail === req.user.email.toLowerCase()) {
      return res.status(400).json({ error: 'You cannot send a message to yourself.' });
    }

    const [users] = await db.execute(
      'SELECT id, name FROM users WHERE email = ? LIMIT 1',
      [recipientEmail]
    );
    if (!users.length) {
      return res.status(404).json({ error: 'Recipient not found.' });
    }

    const recipient = users[0];
    const [result] = await db.execute(
      'INSERT INTO messages (sender_id, recipient_id, body) VALUES (?, ?, ?)',
      [req.user.id, recipient.id, data.body]
    );

    await db.execute(
      'INSERT INTO notifications (user_id, title, body) VALUES (?, ?, ?)',
      [recipient.id, 'New message', `You received a new message from ${req.user.name}.`]
    );

    return res.status(201).json({ id: result.insertId, sent: true });
  })
);

module.exports = router;
