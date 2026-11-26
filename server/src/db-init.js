require('dotenv').config();
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { getConfig } = require('./config');
const db = require('./db');

const DEMO_USERS = [
  {
    name: 'Demo Student',
    email: 'student@talenthub.local',
    password: 'Student@12345',
    role: 'student',
    degree: 'B.Tech · Computer Science & AI',
    about: 'Final-year CS student focused on full-stack web engineering and applied machine learning.',
    skills: ['JavaScript', 'Node.js', 'Python', 'SQL', 'React'],
  },
  {
    name: 'Aarav Kulkarni',
    email: 'student2@talenthub.local',
    password: 'Student@12345',
    role: 'student',
    degree: 'B.Tech · Data Science',
    about: 'Interested in analytics, machine learning pipelines, and product experimentation.',
    skills: ['Python', 'SQL', 'Tableau', 'Machine Learning', 'Statistics'],
  },
  {
    name: 'Demo Recruiter',
    email: 'recruiter@talenthub.local',
    password: 'Recruiter@12345',
    role: 'recruiter',
    degree: 'Campus Recruiting Lead · Razorpay & Partner Roles',
    about: 'Hiring student engineers and interns for product, AI, and frontend tracks.',
    skills: ['Technical Recruiting', 'Campus Hiring'],
  },
  {
    name: 'Meera Nair',
    email: 'recruiter2@talenthub.local',
    password: 'Recruiter@12345',
    role: 'recruiter',
    degree: 'University Talent Partner · Freshworks & Zoho',
    about: 'Managing early-career analytics and AI research openings.',
    skills: ['Talent Acquisition', 'Data & AI Hiring'],
  },
  {
    name: 'TalentHub Admin',
    email: 'admin@talenthub.local',
    password: 'Admin@12345!',
    role: 'admin',
    degree: 'Platform Security & Operations',
    about: 'Oversees platform integrity, RBAC governance, and Lab 7 security review records.',
    skills: ['AppSec', 'RBAC', 'Compliance'],
  },
];

const SEED_JOBS = [
  {
    title: 'ML Engineer',
    company: 'Razorpay',
    location: 'Bengaluru · Hybrid',
    salary: '₹12–16 LPA',
    jobType: 'full-time',
    category: 'ai',
    requiredSkills: ['Python', 'Machine Learning', 'SQL'],
    description: 'Build, evaluate, and deploy fraud-detection and ranking models with production monitoring.',
    ownerEmail: 'recruiter@talenthub.local',
  },
  {
    title: 'Product Intern',
    company: 'Atlassian',
    location: 'Remote · India',
    salary: '₹55K / month',
    jobType: 'internship',
    category: 'product',
    requiredSkills: ['SQL', 'Product Analytics', 'Communication'],
    description: 'Support product discovery, funnel analytics, customer interviews, and roadmap prioritization.',
    ownerEmail: 'recruiter@talenthub.local',
  },
  {
    title: 'Frontend Engineer',
    company: 'Myntra',
    location: 'Bengaluru',
    salary: '₹10–14 LPA',
    jobType: 'full-time',
    category: 'frontend',
    requiredSkills: ['JavaScript', 'React', 'CSS', 'Accessibility'],
    description: 'Build fast, accessible, responsive storefront experiences serving millions of shoppers.',
    ownerEmail: 'recruiter@talenthub.local',
  },
  {
    title: 'Data Analyst',
    company: 'Freshworks',
    location: 'Chennai · Hybrid',
    salary: '₹8–11 LPA',
    jobType: 'full-time',
    category: 'data',
    requiredSkills: ['SQL', 'Python', 'Tableau'],
    description: 'Design executive dashboards, analyze SaaS retention metrics, and partner with product teams.',
    ownerEmail: 'recruiter2@talenthub.local',
  },
  {
    title: 'AI Research Intern',
    company: 'Zoho',
    location: 'Chennai',
    salary: '₹35K / month',
    jobType: 'internship',
    category: 'ai',
    requiredSkills: ['Python', 'NLP', 'Machine Learning'],
    description: 'Prototype applied NLP and retrieval-augmented capabilities for enterprise productivity tools.',
    ownerEmail: 'recruiter2@talenthub.local',
  },
];

const SEED_EVENTS = [
  {
    title: 'AI Career Sprint',
    eventAt: '2026-12-12 16:00:00',
    description: 'Mock technical interviews, project deep-dives, and AI-focused resume reviews.',
  },
  {
    title: 'Women in Tech Meetup',
    eventAt: '2026-12-16 14:00:00',
    description: 'Engineering leadership panel, mentorship circles, and campus networking.',
  },
  {
    title: 'Campus Hiring Bootcamp',
    eventAt: '2026-12-20 10:00:00',
    description: 'End-to-end placement preparation workshop covering DSA, system design, and behavioral rounds.',
  },
];

async function initializeSchema(config) {
  if (config.dbClient === 'mysql') {
    const mysql = require('mysql2/promise');
    const conn = await mysql.createConnection({
      host: config.mysql.host,
      port: config.mysql.port,
      user: config.mysql.user,
      password: config.mysql.password,
      multipleStatements: true,
    });
    const sql = fs.readFileSync(path.join(__dirname, '../sql/schema.sql'), 'utf8');
    await conn.query(sql);
    await conn.end();
    return;
  }

  const sql = fs.readFileSync(path.join(__dirname, '../sql/schema.sqlite.sql'), 'utf8');
  await db.getDb().execScript(sql);
}

async function seedDatabase({ bcryptRounds = 12 } = {}) {
  const userIdsByEmail = new Map();

  for (const user of DEMO_USERS) {
    const [existing] = await db.execute('SELECT id FROM users WHERE email = ? LIMIT 1', [user.email]);
    if (existing.length > 0) {
      userIdsByEmail.set(user.email, existing[0].id);
      continue;
    }
    const hash = await bcrypt.hash(user.password, bcryptRounds);
    const [inserted] = await db.execute(
      'INSERT INTO users (name, email, password_hash, role, degree, about, skills) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [user.name, user.email, hash, user.role, user.degree, user.about, JSON.stringify(user.skills)]
    );
    userIdsByEmail.set(user.email, inserted.insertId);
  }

  const jobIdsByTitle = new Map();
  for (const job of SEED_JOBS) {
    const ownerId = userIdsByEmail.get(job.ownerEmail) || null;
    const [existing] = await db.execute(
      'SELECT id, created_by FROM jobs WHERE title = ? AND company = ? LIMIT 1',
      [job.title, job.company]
    );
    if (existing.length > 0) {
      jobIdsByTitle.set(job.title, existing[0].id);
      if (existing[0].created_by == null && ownerId != null) {
        await db.execute('UPDATE jobs SET created_by = ?, required_skills = ? WHERE id = ?', [
          ownerId,
          JSON.stringify(job.requiredSkills),
          existing[0].id,
        ]);
      }
      continue;
    }
    const [inserted] = await db.execute(
      'INSERT INTO jobs (title, company, location, salary, job_type, category, required_skills, description, created_by, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
      [
        job.title,
        job.company,
        job.location,
        job.salary,
        job.jobType,
        job.category,
        JSON.stringify(job.requiredSkills),
        job.description,
        ownerId,
      ]
    );
    jobIdsByTitle.set(job.title, inserted.insertId);
  }

  for (const event of SEED_EVENTS) {
    const [existing] = await db.execute('SELECT id FROM events WHERE title = ? LIMIT 1', [event.title]);
    if (existing.length > 0) continue;
    await db.execute('INSERT INTO events (title, event_at, description) VALUES (?, ?, ?)', [
      event.title,
      event.eventAt,
      event.description,
    ]);
  }

  // Seed one baseline application for Demo Student so recruiter pipeline & tracking work immediately
  const studentId = userIdsByEmail.get('student@talenthub.local');
  const frontendJobId = jobIdsByTitle.get('Frontend Engineer');
  if (studentId && frontendJobId) {
    const [existingApp] = await db.execute(
      'SELECT id FROM applications WHERE user_id = ? AND job_id = ? LIMIT 1',
      [studentId, frontendJobId]
    );
    if (existingApp.length === 0) {
      await db.execute('INSERT INTO applications (user_id, job_id, status) VALUES (?, ?, ?)', [
        studentId,
        frontendJobId,
        'Applied',
      ]);
      await db.execute('INSERT INTO notifications (user_id, title, body) VALUES (?, ?, ?)', [
        studentId,
        'Application submitted',
        'Your application for Frontend Engineer at Myntra has been received.',
      ]);
    }
  }

  return { userIdsByEmail, jobIdsByTitle };
}

async function initializeDatabase(options = {}) {
  const config = getConfig();
  await initializeSchema(config);
  const seeded = await seedDatabase(options);
  return { dbClient: config.dbClient, ...seeded };
}

if (require.main === module) {
  initializeDatabase()
    .then(async ({ dbClient }) => {
      console.log(`Database initialized (${dbClient}). Demo accounts created (change passwords before deployment).`);
      await db.closeDb();
    })
    .catch(async (err) => {
      console.error(err);
      await db.closeDb();
      process.exit(1);
    });
}

module.exports = { initializeDatabase, DEMO_USERS, SEED_JOBS, SEED_EVENTS };
