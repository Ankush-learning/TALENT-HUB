const express = require('express');
const { z } = require('zod');
const db = require('../db');
const { requireAuth, allowRoles } = require('../middleware/auth');
const {
  asyncRoute,
  parsePositiveInt,
  escapeLike,
  parseSkills,
} = require('../middleware/validate');

const router = express.Router();

function formatJob(row) {
  return {
    id: row.id,
    title: row.title,
    company: row.company,
    location: row.location,
    salary: row.salary,
    type: row.type,
    category: row.category,
    requiredSkills: parseSkills(row.required_skills),
    description: row.description,
  };
}

router.get(
  '/jobs',
  asyncRoute(async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 100);
    const type = String(req.query.type || '').trim();
    const category = String(req.query.category || '').trim().slice(0, 60);

    const clauses = ['is_active = 1'];
    const params = [];

    if (q) {
      const escaped = `%${escapeLike(q)}%`;
      clauses.push(
        "(title LIKE ? ESCAPE '\\' OR company LIKE ? ESCAPE '\\' OR category LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')"
      );
      params.push(escaped, escaped, escaped, escaped);
    }

    if (type === 'full-time' || type === 'internship') {
      clauses.push('job_type = ?');
      params.push(type);
    }

    if (category) {
      clauses.push('LOWER(category) = LOWER(?)');
      params.push(category);
    }

    const sql =
      'SELECT id, title, company, location, salary, job_type AS type, category, required_skills, description ' +
      `FROM jobs WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT 100`;

    const [rows] = await db.execute(sql, params);
    res.json({ jobs: rows.map(formatJob) });
  })
);

router.get(
  '/companies',
  asyncRoute(async (req, res) => {
    const [rows] = await db.execute(
      'SELECT company, COUNT(*) AS openings FROM jobs WHERE is_active = 1 GROUP BY company ORDER BY company'
    );
    res.json({ companies: rows });
  })
);

router.get(
  '/jobs/:id',
  asyncRoute(async (req, res) => {
    const jobId = parsePositiveInt(req.params.id, 'job ID');
    const [rows] = await db.execute(
      'SELECT id, title, company, location, salary, job_type AS type, category, required_skills, description FROM jobs WHERE id = ? AND is_active = 1 LIMIT 1',
      [jobId]
    );
    if (!rows.length) {
      return res.status(404).json({ error: 'Job not found.' });
    }
    return res.json({ job: formatJob(rows[0]) });
  })
);

// Session-bound eligibility check: derives student identity strictly from req.user.id (prevents IDOR)
// and returns minimized match data without exposing unrelated student PII.
router.get(
  '/jobs/:id/eligibility',
  requireAuth,
  allowRoles('student'),
  asyncRoute(async (req, res) => {
    const jobId = parsePositiveInt(req.params.id, 'job ID');
    const [jobRows] = await db.execute(
      'SELECT id, title, company, required_skills FROM jobs WHERE id = ? AND is_active = 1 LIMIT 1',
      [jobId]
    );
    if (!jobRows.length) {
      return res.status(404).json({ error: 'Job not found.' });
    }

    const [userRows] = await db.execute('SELECT skills FROM users WHERE id = ? LIMIT 1', [
      req.user.id,
    ]);
    const studentSkills = parseSkills(userRows[0]?.skills);
    const studentSkillSet = new Set(studentSkills.map((s) => s.toLowerCase()));
    const requiredSkills = parseSkills(jobRows[0].required_skills);

    const matchedSkills = requiredSkills.filter((skill) =>
      studentSkillSet.has(skill.toLowerCase())
    );
    const missingSkills = requiredSkills.filter(
      (skill) => !studentSkillSet.has(skill.toLowerCase())
    );
    const matchScore =
      requiredSkills.length === 0
        ? 100
        : Math.round((matchedSkills.length / requiredSkills.length) * 100);

    return res.json({
      eligibility: {
        jobId: jobRows[0].id,
        jobTitle: jobRows[0].title,
        company: jobRows[0].company,
        matchScore,
        eligible: matchScore >= 50 || requiredSkills.length === 0,
        matchedSkills,
        missingSkills,
      },
    });
  })
);

router.post(
  '/jobs',
  requireAuth,
  allowRoles('recruiter', 'admin'),
  asyncRoute(async (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(2).max(160),
      company: z.string().trim().min(2).max(160),
      location: z.string().trim().min(2).max(160),
      salary: z.string().trim().max(80).optional().default(''),
      type: z.enum(['full-time', 'internship']),
      category: z.string().trim().min(1).max(60).default('general'),
      requiredSkills: z
        .union([z.array(z.string().trim().min(1).max(40)).max(20), z.string().max(400)])
        .optional()
        .default([]),
      description: z.string().trim().min(10).max(4000),
    });

    const data = schema.parse(req.body);
    const skills = Array.isArray(data.requiredSkills)
      ? data.requiredSkills
      : parseSkills(data.requiredSkills);

    const [result] = await db.execute(
      'INSERT INTO jobs (title, company, location, salary, job_type, category, required_skills, description, created_by, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
      [
        data.title,
        data.company,
        data.location,
        data.salary || '',
        data.type,
        data.category,
        JSON.stringify(skills),
        data.description,
        req.user.id,
      ]
    );

    res.status(201).json({ id: result.insertId });
  })
);

module.exports = router;
