const express = require('express');
const { z } = require('zod');
const db = require('../db');
const { requireAuth, allowRoles } = require('../middleware/auth');
const { asyncRoute } = require('../middleware/validate');

const router = express.Router();

router.get(
  '/security-reviews',
  requireAuth,
  allowRoles('admin'),
  asyncRoute(async (req, res) => {
    const [rows] = await db.execute(
      `SELECT id, finding, category, severity, code_location AS codeLocation, evidence, correction, verification, created_at AS createdAt
       FROM security_reviews
       ORDER BY CASE severity
         WHEN 'Critical' THEN 1
         WHEN 'High' THEN 2
         WHEN 'Medium' THEN 3
         WHEN 'Low' THEN 4
         ELSE 5
       END, created_at DESC, id DESC`
    );
    res.json({ findings: rows });
  })
);

router.post(
  '/security-reviews',
  requireAuth,
  allowRoles('admin'),
  asyncRoute(async (req, res) => {
    const schema = z.object({
      finding: z.string().trim().min(3).max(200),
      category: z.string().trim().min(2).max(80),
      severity: z.enum(['Critical', 'High', 'Medium', 'Low', 'Informational']),
      codeLocation: z.string().trim().max(200).optional().default(''),
      evidence: z.string().trim().max(4000).optional().default(''),
      correction: z.string().trim().max(4000).optional().default(''),
      verification: z
        .enum(['Not tested', 'Pass', 'Fail', 'Not applicable'])
        .optional()
        .default('Not tested'),
    });

    const data = schema.parse(req.body);
    const [result] = await db.execute(
      'INSERT INTO security_reviews (finding, category, severity, code_location, evidence, correction, verification, reviewer_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [
        data.finding,
        data.category,
        data.severity,
        data.codeLocation || '',
        data.evidence || '',
        data.correction || '',
        data.verification || 'Not tested',
        req.user.id,
      ]
    );

    res.status(201).json({ id: result.insertId });
  })
);

module.exports = router;
