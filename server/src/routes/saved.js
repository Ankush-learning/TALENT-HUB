const express = require('express');
const db = require('../db');
const { requireAuth, allowRoles } = require('../middleware/auth');
const { asyncRoute, parsePositiveInt, parseSkills } = require('../middleware/validate');

const router = express.Router();

router.get(
  '/saved',
  requireAuth,
  asyncRoute(async (req, res) => {
    const [rows] = await db.execute(
      'SELECT j.id, j.title, j.company, j.location, j.salary, j.job_type AS type, j.category, j.required_skills, j.description FROM saved_jobs s JOIN jobs j ON j.id = s.job_id WHERE s.user_id = ? AND j.is_active = 1 ORDER BY s.created_at DESC',
      [req.user.id]
    );
    res.json({
      jobs: rows.map((row) => ({
        id: row.id,
        title: row.title,
        company: row.company,
        location: row.location,
        salary: row.salary,
        type: row.type,
        category: row.category,
        requiredSkills: parseSkills(row.required_skills),
        description: row.description,
      })),
    });
  })
);

router.post(
  '/saved/:jobId',
  requireAuth,
  allowRoles('student'),
  asyncRoute(async (req, res) => {
    const jobId = parsePositiveInt(req.params.jobId, 'job ID');
    const [jobs] = await db.execute(
      'SELECT id FROM jobs WHERE id = ? AND is_active = 1 LIMIT 1',
      [jobId]
    );
    if (!jobs.length) {
      return res.status(404).json({ error: 'Job not found.' });
    }

    try {
      await db.execute('INSERT INTO saved_jobs (user_id, job_id) VALUES (?, ?)', [
        req.user.id,
        jobId,
      ]);
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY') throw err;
    }

    return res.json({ saved: true });
  })
);

router.delete(
  '/saved/:jobId',
  requireAuth,
  allowRoles('student'),
  asyncRoute(async (req, res) => {
    const jobId = parsePositiveInt(req.params.jobId, 'job ID');
    await db.execute('DELETE FROM saved_jobs WHERE user_id = ? AND job_id = ?', [
      req.user.id,
      jobId,
    ]);
    return res.json({ saved: false });
  })
);

module.exports = router;
