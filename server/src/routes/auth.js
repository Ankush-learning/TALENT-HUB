const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const db = require('../db');
const {
  setSessionCookie,
  clearSessionCookie,
  requireAuth,
} = require('../middleware/auth');
const { asyncRoute, passwordSchema } = require('../middleware/validate');

function createAuthRouter({ generateCsrfToken }) {
  const router = express.Router();

  router.get('/csrf', (req, res) => {
    const csrfToken = generateCsrfToken(req, res, { overwrite: true });
    res.json({ csrfToken });
  });

  router.post(
    '/register',
    asyncRoute(async (req, res) => {
      const schema = z.object({
        name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(100),
        email: z.string().trim().email('Please provide a valid email address.').max(190),
        password: passwordSchema,
      });

      const data = schema.parse(req.body);
      const normalizedEmail = data.email.toLowerCase();
      const hash = await bcrypt.hash(data.password, 12);

      // Role is strictly hardcoded to "student" for public registration (prevents privilege escalation).
      const [result] = await db.execute(
        'INSERT INTO users (name, email, password_hash, role, skills) VALUES (?, ?, ?, ?, ?)',
        [data.name, normalizedEmail, hash, 'student', JSON.stringify([])]
      );

      const user = {
        id: result.insertId,
        name: data.name,
        email: normalizedEmail,
        role: 'student',
      };

      setSessionCookie(res, user);
      res.status(201).json({ user });
    })
  );

  router.post(
    '/login',
    asyncRoute(async (req, res) => {
      const schema = z.object({
        email: z.string().trim().email().max(190),
        password: z.string().min(1).max(72),
      });

      const data = schema.parse(req.body);
      const [rows] = await db.execute(
        'SELECT id, name, email, password_hash, role FROM users WHERE email = ? LIMIT 1',
        [data.email.toLowerCase()]
      );

      if (!rows.length || !(await bcrypt.compare(data.password, rows[0].password_hash))) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const row = rows[0];
      const user = {
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
      };

      setSessionCookie(res, user);
      return res.json({ user });
    })
  );

  router.post('/logout', (req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}

module.exports = { createAuthRouter };
