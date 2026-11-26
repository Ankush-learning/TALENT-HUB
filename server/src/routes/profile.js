const express = require('express');
const { z } = require('zod');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { asyncRoute, parseSkills } = require('../middleware/validate');

const router = express.Router();

router.get(
  '/profile',
  requireAuth,
  asyncRoute(async (req, res) => {
    const [rows] = await db.execute(
      'SELECT id, name, email, role, degree, about, skills FROM users WHERE id = ? LIMIT 1',
      [req.user.id]
    );
    if (!rows.length) {
      return res.status(404).json({ error: 'Profile not found.' });
    }
    const row = rows[0];
    return res.json({
      profile: {
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        degree: row.degree || '',
        about: row.about || '',
        skills: parseSkills(row.skills),
      },
    });
  })
);

router.put(
  '/profile',
  requireAuth,
  asyncRoute(async (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(100),
      degree: z.string().trim().max(160).optional().default(''),
      about: z.string().trim().max(2000).optional().default(''),
      skills: z.array(z.string().trim().min(1).max(40)).max(30).optional().default([]),
    });

    const data = schema.parse(req.body);
    await db.execute(
      'UPDATE users SET name = ?, degree = ?, about = ?, skills = ? WHERE id = ?',
      [data.name, data.degree || '', data.about || '', JSON.stringify(data.skills || []), req.user.id]
    );

    res.json({
      ok: true,
      profile: {
        id: req.user.id,
        name: data.name,
        email: req.user.email,
        role: req.user.role,
        degree: data.degree || '',
        about: data.about || '',
        skills: data.skills || [],
      },
    });
  })
);

module.exports = router;
