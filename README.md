# TalentHub — Full-Stack Student Career Platform

TalentHub is a security-hardened, full-stack student recruitment web application built with **Node.js, Express 4, SQLite / MySQL 8, HTML5, CSS3, and vanilla JavaScript**. It implements role-based access control (RBAC), object-level authorization (IDOR protection), double-submit CSRF protection, session-bound skill eligibility matching, and a complete **Laboratory 7 AI-Assisted Security Review** workspace with verifiable scan and test evidence.

---

## Key Features

### Student Workspace
- **Account & Auth:** Public registration (strictly hardcoded to `student` role) with password complexity enforcement, bcrypt (12 rounds), HS256-pinned JWT in `HttpOnly` + `SameSite=Strict` cookies, and logout DOM scrubbing.
- **Jobs & Internships:** Server-side search (SQL wildcard-safe), type filters, company directory, and job detail modal.
- **Skill Eligibility Matching:** Session-bound `GET /api/jobs/:id/eligibility` calculates match score, matched skills, and recommended skills from the signed-in student's profile.
- **Applications & Shortlist:** Apply once per job (duplicate prevention), track status updates, withdraw early-stage applications (`Applied` / `Screening`), and save/remove shortlisted jobs.
- **Events, Messages & Notifications:** Register for campus workshops, exchange messages with registered users, and receive real-time unread notifications.
- **Profile & Career Hub:** Manage degree, bio, and skills (with DPDPA 2023 privacy notice) plus local browser interview practice notes.

### Recruiter Workspace
- **Role Publishing & Visibility:** Publish jobs/internships with required skills and close/reopen **only your own** postings.
- **Tenant-Isolated Applicant Pipeline:** View applicants strictly for roles created by your account (`jobs.created_by = req.user.id`) and move candidates across `Screening`, `Technical Round`, `Selected`, and `Rejected` (terminal states locked for recruiters).

### Admin Workspace
- **Cross-Tenant Oversight:** View and manage jobs and applicant pipelines across all recruiters.
- **Lab 7 Security Review Workspace:** Admin-only CRUD interface (`/api/security-reviews`) for recording and tracking validated security findings.

---

## Architecture Overview

```text
Browser SPA (client/)
  ├── index.html, styles.css, app.js (Fetch API + X-CSRF-Token + HTML esc())
  │
  ▼  Same-Origin HTTP + HttpOnly JWT Cookie + Double-Submit CSRF Token
Express Server (server/src/)
  ├── app.js                  Helmet CSP, CORS allow-list, rate limiters, error handler
  ├── config.js               Validated env config (SQLite / MySQL, secrets, origins)
  ├── middleware/
  │   ├── auth.js             HS256-pinned JWT (sub + role only) + DB user check + allowRoles
  │   ├── csrf.js             csrf-csrf double-submit protection + Origin & Sec-Fetch-Site guard
  │   └── validate.js         Zod schemas, parsePositiveInt, escapeLike, password policy
  ├── routes/
  │   ├── api.js              API router aggregator + GET /api/health
  │   ├── auth.js             CSRF token, register, login, logout, /me
  │   ├── jobs.js             Search, details, session-bound eligibility, companies, publish
  │   ├── applications.js     Apply, list own, detail (owner-checked), withdraw
  │   ├── saved.js            Saved jobs CRUD
  │   ├── events.js           Events list, registrations
  │   ├── profile.js          Authenticated user profile read/update
  │   ├── messages.js         Participant-scoped messaging
  │   ├── notifications.js    User notifications + mark all read
  │   ├── recruiter.js        Owner-scoped jobs & applicant pipeline
  │   └── securityReviews.js  Admin-only Lab 7 security findings
  └── db.js + db-init.js      Dual-adapter DB layer (SQLite default via node:sqlite | MySQL 8 via mysql2)
```

---

## Quick Start

### Prerequisites
- **Node.js 22.5+** (tested on Node `v24.15.0` — uses built-in `node:sqlite` for zero-config local setup)
- *(Optional)* **MySQL 8+** or **Docker** if you want to run with MySQL instead of SQLite

### 1. Clone and install dependencies

```powershell
git clone https://github.com/Ankush-learning/TALENT-HUB.git
cd TALENT-HUB
npm install
Copy-Item .env.example .env
```

### 2. Configure secrets in `.env`

Generate strong 48-byte random secrets for `JWT_SECRET` and `CSRF_SECRET`:

```powershell
node -e "console.log('JWT_SECRET=' + require('crypto').randomBytes(48).toString('hex'))"
node -e "console.log('CSRF_SECRET=' + require('crypto').randomBytes(48).toString('hex'))"
```

Paste both values into `.env`. By default, `DB_CLIENT=sqlite` stores data locally at `server/data/talenthub.db` with **no external database installation required**.

### 3. Initialize database and start the server

```powershell
npm run db:init
npm start
```

Open **http://localhost:4000** in your browser.

### Optional: Running with MySQL 8 (Local or Docker)

1. Start MySQL (either local MySQL/XAMPP or `docker compose up -d`).
2. Update `.env`:
   ```env
   DB_CLIENT=mysql
   DB_HOST=127.0.0.1
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=your_mysql_password
   DB_NAME=talenthub
   ```
3. Run `npm run db:init` and `npm start`.

---

## Local Development Demo Accounts

`npm run db:init` creates these **development-only** accounts (remove or change passwords before any public deployment):

| Role | Email | Password | Notes |
|---|---|---|---|
| Student 1 | `student@talenthub.local` | `Student@12345` | Pre-seeded with skills & 1 sample application |
| Student 2 | `student2@talenthub.local` | `Student@12345` | Useful for student-to-student IDOR tests |
| Recruiter 1 | `recruiter@talenthub.local` | `Recruiter@12345` | Owns Razorpay, Atlassian, and Myntra roles |
| Recruiter 2 | `recruiter2@talenthub.local` | `Recruiter@12345` | Owns Freshworks and Zoho roles (cross-recruiter IDOR testing) |
| Admin | `admin@talenthub.local` | `Admin@12345!` | Full cross-tenant access + Security Review workspace |

---

## Available Scripts

| Command | Description |
|---|---|
| `npm start` | Start the TalentHub server |
| `npm run dev` | Start in watch mode (`node --watch`) |
| `npm run db:init` | Initialize schema and seed local demo data (idempotent) |
| `npm test` | Run all automated tests (unit + security + regression — 21 checks) |
| `npm run test:unit` | Run middleware & validation unit tests |
| `npm run test:security` | Run Lab 7 Part C1 live HTTP security verification suite |
| `npm run test:regression` | Run Lab 7 Part C3 end-to-end functional regression suite |
| `npm run audit:deps` | Run `npm audit` dependency security scan |
| `npm run audit:licenses` | Inspect dependency licences via `license-checker` |

---

## API Reference

All mutating `/api` routes (`POST`, `PUT`, `PATCH`, `DELETE`) require a valid `X-CSRF-Token` header obtained from `GET /api/auth/csrf` and matching same-origin headers.

| Method | Route | Access | Purpose |
|---|---|---|---|
| `GET` | `/api/health` | Public | Server & database connectivity check |
| `GET` | `/api/auth/csrf` | Public | Issue double-submit CSRF token |
| `POST` | `/api/auth/register` | Public (rate-limited) | Register a `student` account (role hardcoded) |
| `POST` | `/api/auth/login` | Public (rate-limited) | Authenticate and set HttpOnly JWT cookie |
| `POST` | `/api/auth/logout` | Public | Clear session cookie |
| `GET` | `/api/auth/me` | Authenticated | Return current authenticated user |
| `GET` | `/api/jobs`, `/api/jobs/:id`, `/api/companies` | Public | Browse and search active roles and companies |
| `GET` | `/api/jobs/:id/eligibility` | Student | Session-bound skill match calculation |
| `POST` | `/api/jobs` | Recruiter / Admin | Publish a new role |
| `POST` / `GET` / `GET :id` / `DELETE :id` | `/api/applications` | Student / Owner / Admin | Apply, track, inspect, and withdraw applications |
| `GET` / `POST` / `DELETE` | `/api/saved` | Student | Manage shortlisted jobs |
| `GET` / `POST` | `/api/events`, `/api/events/mine`, `/api/events/:id/register` | Public / Student | Browse and register for events |
| `GET` / `PUT` | `/api/profile` | Authenticated | View and update own profile & skills |
| `GET` / `POST` | `/api/messages` | Authenticated | Participant-scoped messaging |
| `GET` / `POST` | `/api/notifications`, `/api/notifications/read-all` | Authenticated | View and mark notifications as read |
| `GET` / `PATCH` | `/api/recruiter/jobs`, `/api/recruiter/jobs/:id` | Recruiter (own) / Admin | List and open/close owned roles |
| `GET` / `PATCH` | `/api/recruiter/candidates`, `/api/recruiter/applications/:id` | Recruiter (own) / Admin | View applicants and update pipeline status |
| `GET` / `POST` | `/api/security-reviews` | Admin only | Read and record Lab 7 security findings |

---

## Security Controls & Lab 7 Review Summary

This repository includes a complete **Laboratory 7 AI-Assisted Security Review** in [`docs/SECURITY_REVIEW.md`](docs/SECURITY_REVIEW.md) along with retained before/after tool outputs under [`docs/evidence/`](docs/evidence/README.md):

- **Authentication & Session Safety:** `bcryptjs` (12 rounds), HS256-pinned JWTs containing only non-PII `{ sub, role }` claims, DB-verified sessions, and `HttpOnly` + `SameSite=Strict` cookies.
- **CSRF & Origin Protection:** `csrf-csrf` double-submit token verification (`X-CSRF-Token`), normalized `CLIENT_ORIGIN` checking, and `Sec-Fetch-Site: cross-site` blocking.
- **RBAC & IDOR Defense:** Server-side role allow-lists (`allowRoles`), strict owner scoping on applications, messages, recruiter jobs, and applicant pipelines, plus session-bound eligibility checks.
- **Injection & XSS Defense:** Parameterized SQL queries across every route, SQL `LIKE` wildcard escaping, strict positive-integer ID validation, Helmet strict CSP (`script-src 'self'; style-src 'self'`), HTML escaping (`esc()`), and DOM scrubbing on logout.
- **Verified Scan Results:**
  - `npm audit`: **3 vulnerabilities (1 High, 2 Moderate) → 0 vulnerabilities**
  - `semgrep scan --config auto`: `jwt-exposed-data` resolved; remaining `express-check-csurf-middleware-usage` verified as a false positive for `csrf-csrf` and backed by live 403 tests.
  - Automated Tests: **21/21 passing** (`npm test`).

---

## Production Deployment Checklist

Before deploying publicly:
1. Serve behind HTTPS and set `NODE_ENV=production` and `COOKIE_SECURE=true`.
2. Set production `CLIENT_ORIGIN`, managed MySQL credentials, and fresh random `JWT_SECRET` / `CSRF_SECRET`.
3. Remove or rotate all local demo accounts from `db-init.js`.
4. Add database backups, structured logging/monitoring, and DPDPA 2023 consent/erasure workflows.

---

## License

MIT — see [`package.json`](package.json). All 101 third-party npm dependencies use permissive open-source licences (`MIT`, `ISC`, `BSD-2-Clause`, `BSD-3-Clause`, `Apache-2.0`).
