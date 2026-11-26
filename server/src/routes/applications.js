const express = require('express');
const { z } = require('zod');
const db = require('../db');
const { requireAuth, allowRoles } = require('../middleware/auth');
const { asyncRoute, parsePositiveInt } = require('../middleware/validate');

const router = express.Router();

const WITHDRAWABLE_STATUSES = new Set(['Applied', 'Screening']);

router.post(
  '/applications',
  requireAuth,
  allowRoles('student'),
  asyncRoute(async (req, res) => {
    const data = z.object({ jobId: z.number().int().positive() }).parse(req.body);

    const [jobs] = await db.execute(
      'SELECT id, title, company, created_by FROM jobs WHERE id = ? AND is_active = 1 LIMIT 1',
      [data.jobId]
    );
    if (!jobs.length) {
      return res.status(404).json({ error: 'Job not found or no longer accepting applications.' });
    }

    const job = jobs[0];
    try {
      const [result] = await db.execute(
        'INSERT INTO applications (user_id, job_id, status) VALUES (?, ?, ?)',
        [req.user.id, data.jobId, 'Applied']
      );

      await db.execute(
        'INSERT INTO notifications (user_id, title, body) VALUES (?, ?, ?)',
        [
          req.user.id,
          'Application submitted',
          `Your application for ${job.title} at ${job.company} was submitted successfully.`,
        ]
      );

      if (job.created_by) {
        await db.execute(
          'INSERT INTO notifications (user_id, title, body) VALUES (?, ?, ?)',
          [
            job.created_by,
            'New applicant received',
            `${req.user.name} applied for ${job.title} at ${job.company}.`,
          ]
        );
      }

      return res.status(201).json({ id: result.insertId, status: 'Applied' });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: 'You have already applied for this job.' });
      }
      throw err;
    }
  })
);

router.get(
  '/applications',
  requireAuth,
  asyncRoute(async (req, res) => {
    const [rows] = await db.execute(
      'SELECT a.id, a.job_id AS jobId, a.status, a.created_at AS createdAt, j.title, j.company, j.location FROM applications a JOIN jobs j ON j.id = a.job_id WHERE a.user_id = ? ORDER BY a.created_at DESC, a.id DESC',
      [req.user.id]
    );
    res.json({ applications: rows });
  })
);

router.get(
  '/applications/:id',
  requireAuth,
  asyncRoute(async (req, res) => {
    const applicationId = parsePositiveInt(req.params.id, 'application ID');
    const [rows] = await db.execute(
      'SELECT a.id, a.user_id, a.job_id AS jobId, a.status, a.created_at AS createdAt, j.title, j.company, j.created_by FROM applications a JOIN jobs j ON j.id = a.job_id WHERE a.id = ? LIMIT 1',
      [applicationId]
    );
    if (!rows.length) {
      return res.status(404).json({ error: 'Application not found.' });
    }

    const row = rows[0];
    if (req.user.role === 'student' && String(row.user_id) !== String(req.user.id)) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    if (req.user.role === 'recruiter' && String(row.created_by) !== String(req.user.id)) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    return res.json({
      application: {
        id: row.id,
        jobId: row.jobId,
        status: row.status,
        title: row.title,
        company: row.company,
        createdAt: row.createdAt,
      },
    });
  })
);

router.delete(
  '/applications/:id',
  requireAuth,
  allowRoles('student'),
  asyncRoute(async (req, res) => {
    const applicationId = parsePositiveInt(req.params.id, 'application ID');
    const [rows] = await db.execute(
      'SELECT id, user_id, status FROM applications WHERE id = ? LIMIT 1',
      [applicationId]
    );
    if (!rows.length) {
      return res.status(404).json({ error: 'Application not found.' });
    }
    if (String(rows[0].user_id) !== String(req.user.id)) {
      return res.status(403).json({ error: 'You can only withdraw your own applications.' });
    }
    if (!WITHDRAWABLE_STATUSES.has(rows[0].status)) {
      return res.status(409).json({
        error: `Applications in the "${rows[0].status}" stage cannot be withdrawn.`,
      });
    }

    await db.execute('DELETE FROM applications WHERE id = ? AND user_id = ?', [
      applicationId,
      req.user.id,
    ]);

    return res.json({ withdrawn: true });
  })
);

module.exports = router;
