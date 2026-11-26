# TalentHub — Laboratory 7 AI-Assisted Security Review

**Application:** TalentHub Full-Stack Student Career Platform  
**Repository:** `https://github.com/Ankush-learning/TALENT-HUB`  
**Stack reviewed:** Node.js (v24.15.0), Express 4, SQLite (`node:sqlite`) / MySQL 8 (`mysql2`), HTML5 / CSS3 / Vanilla JavaScript  
**Review basis:** Laboratory 7 – AI-Assisted Security Review  
**Review date:** 2026-11-26  
**Review status:** Automated scans, AI-assisted code review, human validation, security corrections, post-correction scans, and automated security + regression test suites executed with retained evidence under [`docs/evidence/`](evidence/README.md).

---

## Workflow

Automated Security Analysis → AI-Assisted Security Review → Human Validation & Prioritization → Review & Apply Correction → Security Verification → Regression Testing → Privacy, Licensing & Accountability Review → Security Review Record (REV) → Final Review Decision.

---

## Part A — Security Analysis and Review

### A1. Automated Security Analysis (Baseline / BEFORE)

Baseline tools were executed on the unmodified project repository prior to applying corrections:

| Tool | Purpose | Command | Baseline Result | Evidence File |
|---|---|---|---|---|
| **Semgrep** (`1.187.0`) | Source code SAST analysis | `semgrep scan --config auto --exclude node_modules .` | **2 blocking findings** (`jwt-exposed-data` in `server/src/routes/api.js:18`, `express-check-csurf-middleware-usage` in `server/src/index.js:5`) | [`docs/evidence/semgrep-before.txt`](evidence/semgrep-before.txt) |
| **npm audit** (`npm 11.12.1`) | Dependency vulnerability scan | `npm audit` | **3 vulnerabilities** (1 High: `zod <4.6.6` `GHSA-mrhx-c7xc-m3w5`; 2 Moderate: `minimatch` via `nodemon` `GHSA-g3hv-75wg-m249`) | [`docs/evidence/npm-audit-before.txt`](evidence/npm-audit-before.txt) |
| **license-checker** | Dependency licence inventory | `npx license-checker --summary` | 126 third-party packages (MIT/ISC/BSD/Apache/BlueOak) + 1 `UNLICENSED` root package | [`docs/evidence/license-summary-before.txt`](evidence/license-summary-before.txt) |

### A2–A3. AI-Assisted Security Review & Human Validation Record

| Vulnerability Category | Finding & Code Location | Severity | Human Validation Evidence |
|---|---|---|---|
| **V1(a) – Role-Based Access Control** | Role checks implemented (`allowRoles`), public registration hardcodes `student`; however, seeded jobs had `created_by = NULL` (`server/sql/schema.sql:71-77`), preventing demo recruiter RBAC/pipeline testing. | Medium (workflow gap) / High if absent | Verified in `server/src/routes/api.js` and `server/sql/schema.sql`. Automated tests in `server/test/security.test.js` verify student/recruiter/admin role enforcement and role-injection rejection. |
| **V1(b) – Object-Level Authorization (IDOR)** | Recruiter scoping existed for candidate list/updates, but recruiter job management lacked ownership-checked endpoints and seeded jobs lacked owners (`created_by = NULL`). Added session-bound eligibility endpoint (`GET /api/jobs/:id/eligibility`) strictly reading `req.user.id`. | High | Verified via two-student and two-recruiter tests (`server/test/security.test.js`): Student 2 receives `403` reading/withdrawing Student 1's application; Recruiter 1 cannot list, read (`403`), update (`403`), or close (`403`) Recruiter 2's jobs/applicants; Admin retains cross-tenant access. |
| **V3 – Sensitive Data Exposure** | **Confirmed (2 issues):** (1) `server/src/routes/api.js:18` passed full `user` object (including PII `email` and `name`) directly to `jwt.sign(user, ...)` (flagged by Semgrep `jwt-exposed-data`). (2) `client/app.js:25-28` did not clear private DOM views (`#profileForm`, `#messagesList`, `#notificationsList`, `#applicationsList`, `#candidatesList`, `#securityList`) upon logout, exposing previous user data on shared browsers. | High (JWT PII) / Medium (DOM retention) | Confirmed directly in [`docs/evidence/semgrep-before.txt`](evidence/semgrep-before.txt) and by inspecting `client/app.js` logout handler. |
| **V4 – Predictable Identifiers** | Sequential numeric IDs used across routes; route params (`:id`, `:jobId`) were passed raw to SQL queries without strict positive-integer validation (`server/src/routes/api.js:23,27,29-32,41`), and non-auth API routes lacked rate limiting. | Medium | Inspected route handlers: non-numeric strings (e.g. `1abc`, `-10`, `0`) were not rejected before reaching DB queries; no general API rate limiter existed. |
| **V5 – SQL Injection** | All SQL queries used `mysql2` parameterized placeholders (`?`), preventing classic SQLi; however, `GET /api/jobs` (`server/src/routes/api.js:21`) did not escape `LIKE` wildcards (`%`, `_`), allowing wildcard abuse. | Low (hardening) / High if unparameterized | Verified parameterized queries across all routes; added `escapeLike()` with `ESCAPE '\'` and tested `' OR 1=1 --`, `'; DROP TABLE jobs; --`, and `%` in `server/test/security.test.js`. |
| **Other – CSRF & Origin Guard Misconfiguration** | **Confirmed:** (1) Semgrep flagged missing CSRF middleware (`server/src/index.js:5`). (2) Origin guard (`server/src/index.js:9`) compared against `process.env.CLIENT_ORIGIN` with no fallback (breaking mutating requests if unset) and did not check `Sec-Fetch-Site`. | High | Confirmed in [`docs/evidence/semgrep-before.txt`](evidence/semgrep-before.txt) and line-by-line review of `server/src/index.js:7-9`. |
| **Other – Vulnerable Dependencies & JWT Algorithm Pinning** | **Confirmed:** (1) `npm audit` reported High severity `zod <4.6.6` memory exhaustion (`GHSA-mrhx-c7xc-m3w5`) and Moderate `minimatch` DoS via `nodemon` (`GHSA-g3hv-75wg-m249`). (2) `jwt.verify` in `server/src/middleware/auth.js:5` did not pin `algorithms: ['HS256']` or validate active user existence in DB. | High (dependencies) / Medium (JWT) | Confirmed in [`docs/evidence/npm-audit-before.txt`](evidence/npm-audit-before.txt) and `server/src/middleware/auth.js:5`. |

---

## Part B — Security Corrections

### Correction 1: Eliminate JWT PII Exposure & Pin HS256 Verification (`V3` + JWT Hardening)
- **Risk:** Passing the full `user` object into `jwt.sign` embeds base64-readable PII (`email`, `name`) inside session cookies (flagged by Semgrep `jwt-exposed-data`). Omitting `algorithms: ['HS256']` weakens defense against algorithm confusion, and trusting stale JWT payloads ignores deleted/updated accounts.
- **Changes applied (`server/src/middleware/auth.js`):**
  - Sign only minimal non-PII claims `{ sub: String(user.id), role: user.role }` with explicit `algorithm: 'HS256'`, `expiresIn: '8h'`, `issuer: 'talenthub'`.
  - Verify tokens with `{ algorithms: ['HS256'], issuer: 'talenthub' }` and load live `{ id, name, email, role }` from the database on each authenticated request.
  - Preserved all existing API response shapes and cookie flags (`HttpOnly`, `SameSite=Strict`).

### Correction 2: Double-Submit CSRF Token Protection, Origin/Fetch-Metadata Guard & API Rate Limiting
- **Risk:** State-changing endpoints lacked CSRF token verification (flagged by Semgrep), the Origin check failed if `CLIENT_ORIGIN` was unset, `Sec-Fetch-Site: cross-site` was not blocked, and general `/api` routes had no rate limiting.
- **Changes applied (`server/src/middleware/csrf.js`, `server/src/app.js`, `server/src/routes/auth.js`, `client/app.js`):**
  - Integrated `csrf-csrf@4.1.0` (`doubleCsrfProtection`) bound to the active session cookie (`req.cookies.th_session || 'guest'`), served via `GET /api/auth/csrf`, and automatically attached as `X-CSRF-Token` by `client/app.js` (refreshed on init, login, register, and logout).
  - Normalized `CLIENT_ORIGIN` allow-list in `server/src/config.js` with safe localhost fallback and added `Sec-Fetch-Site: cross-site` blocking in `originGuard`.
  - Added general `/api` rate limiting (250 req / 15 min) alongside strict `/api/auth` rate limiting (30 req / 15 min).
  - Tightened Helmet CSP (`styleSrc: ["'self'"]`, removing `'unsafe-inline'`).

### Correction 3: Remediate High/Moderate Dependency Vulnerabilities (`npm audit`)
- **Risk:** `zod <4.6.6` had a High severity memory-exhaustion DoS advisory (`GHSA-mrhx-c7xc-m3w5`) and `nodemon` pulled vulnerable `minimatch` (`GHSA-g3hv-75wg-m249`).
- **Changes applied (`package.json`, `package-lock.json`):**
  - Upgraded `zod` to `^4.6.7` and verified schema validation compatibility.
  - Replaced `nodemon` with Node's built-in `node --watch server/src/index.js`, removing 27 unnecessary transitive packages and bringing `npm audit` to **0 vulnerabilities**.

### Correction 4: Client DOM Scrubbing on Logout (`V3`), Strict ID Validation (`V4`), LIKE Escaping (`V5`) & Recruiter Ownership (`V1(b)`)
- **Risk:** Private user data lingered in DOM fields after sign-out; invalid route IDs reached SQL unvalidated; LIKE wildcards were unescaped; seeded jobs had `NULL` owners.
- **Changes applied (`client/app.js`, `server/src/middleware/validate.js`, `server/src/routes/*.js`, `server/src/db-init.js`):**
  - Implemented `clearPrivateViews()` on sign-out in `client/app.js` to wipe all user-scoped lists, badges, and form inputs.
  - Added `parsePositiveInt()` on all `:id` / `:jobId` routes (returns `400` on invalid input) and `escapeLike()` with `ESCAPE '\'` on job search.
  - Added strict password complexity policy (`passwordSchema`: 10–72 chars, upper, lower, digit, symbol).
  - Assigned seeded jobs across two demo recruiters (`recruiter@talenthub.local` and `recruiter2@talenthub.local`), added recruiter job open/close management with ownership enforcement (`PATCH /api/recruiter/jobs/:id`), and added session-bound `GET /api/jobs/:id/eligibility`.

---

## Part C — Security Verification and Regression Testing

### C1. Security Verification Record (`npm run test:security`)

Full retained output: [`docs/evidence/security-tests.txt`](evidence/security-tests.txt) and [`docs/evidence/unit-tests.txt`](evidence/unit-tests.txt).

| Test Scenario | Expected Result | Actual Result |
|---|---|---|
| Public registration with injected `role: 'admin'` | Account created as `student` only | **PASS** (201, `role === 'student'`) |
| Student calls `POST /api/jobs`, `GET /api/recruiter/candidates`, `GET/POST /api/security-reviews` | HTTP 403 | **PASS** (all returned 403) |
| Recruiter calls `GET /api/security-reviews` and `POST /api/applications` | HTTP 403 | **PASS** (all returned 403) |
| Student 2 requests or withdraws Student 1's application ID | HTTP 403; no data disclosed | **PASS** (403 on GET and DELETE) |
| Recruiter 1 lists/reads/updates/closes Recruiter 2's jobs & applicants | Not listed; 403 on read/update/close | **PASS** (excluded from list; 403 on direct ID access) |
| Admin lists cross-tenant candidates and reads/writes Security REV records | HTTP 200 / 201 | **PASS** |
| Eligibility check with forged `?studentId=999` query param | Uses `req.user.id` from session; returns minimized data | **PASS** (200, no PII leaked) |
| Inspect JWT payload & API responses (`/profile`, `/messages`) | Zero PII in JWT; no `password_hash`; private messages isolated | **PASS** |
| Non-numeric / negative route IDs (`1abc`, `not-an-id`, `-10`, `0`) | HTTP 400 | **PASS** (all returned 400) |
| SQLi payloads (`' OR 1=1 --`, `'; DROP TABLE jobs; --`, `%`) in `/api/jobs?q=` | Treated as literal text (0 rows); table intact | **PASS** |
| Missing/forged `X-CSRF-Token`, wrong `Origin`, `Sec-Fetch-Site: cross-site` | HTTP 403 | **PASS** (all 4 returned 403) |
| Unsigned (`alg: none`) forged JWT | HTTP 401 | **PASS** (401) |
| Cookie flags & Helmet security headers | `HttpOnly`, `SameSite=Strict`, CSP present, `X-Powered-By` absent | **PASS** |

### C2. Automated Security Analysis Comparison (BEFORE vs AFTER)

| Tool | Before Correction | After Correction | Evidence Files |
|---|---|---|---|
| **Semgrep** (`1.187.0`) | 2 blocking findings (`jwt-exposed-data`, `express-check-csurf-middleware-usage`) | **1 finding** (`express-check-csurf-middleware-usage` on `server/src/app.js:15`) — **validated false positive**: Semgrep's community rule looks for deprecated `csurf`/`lusca`, while this app enforces modern `csrf-csrf@4.1.0` (`doubleCsrfProtection`) + `originGuard` + `Sec-Fetch-Site` + `SameSite=Strict`, verified by 4 live HTTP 403 CSRF tests. `jwt-exposed-data` is **fully resolved (0 findings)**. | [`semgrep-before.txt`](evidence/semgrep-before.txt) → [`semgrep-after.txt`](evidence/semgrep-after.txt) |
| **npm audit** | 3 vulnerabilities (1 High: `zod`, 2 Moderate: `minimatch`/`nodemon`) | **0 vulnerabilities** | [`npm-audit-before.txt`](evidence/npm-audit-before.txt) → [`npm-audit-after.txt`](evidence/npm-audit-after.txt) |
| **license-checker** | 126 third-party deps + 1 private root (`UNLICENSED`) | **101 third-party deps** (92 MIT, 4 ISC, 2 BSD-3-Clause, 2 Apache-2.0, 1 BSD-2-Clause; 0 copyleft/unknown) + 1 private root (`MIT` in `package.json`) | [`license-summary-before.txt`](evidence/license-summary-before.txt) → [`license-summary-after.txt`](evidence/license-summary-after.txt) |

### C3. Regression Testing (`npm run test:regression`)

Full retained output: [`docs/evidence/regression-tests.txt`](evidence/regression-tests.txt) (**21/21 total tests passed across unit, security, and regression suites**).

- [x] Health check and DB connectivity (`GET /api/health`)
- [x] Student registration (strong password policy enforced), login, `/auth/me`, and logout session invalidation
- [x] Job search, full-time & internship filters, companies directory, and skill eligibility scoring
- [x] Apply to a job; duplicate application rejected (`409`); early-stage application withdrawal
- [x] Saved jobs add and remove
- [x] Profile update persists in database and reflects in eligibility score
- [x] Events listing and student registration
- [x] Messages sent and listed between registered accounts (self-messaging rejected)
- [x] Recruiter publishes a role, closes/reopens own role, advances candidate through pipeline, terminal statuses protected
- [x] Notifications created on applications/status updates/messages/events and marked read
- [x] Admin reads and writes Lab 7 Security Review records
- [x] Live server smoke check (`GET /`, `/styles.css`, `/app.js`, `/api/health`, `/api/jobs` all HTTP 200)

### C4. Privacy, Licensing, and Accountability Review

| Review Category | Activity | Observation / Corrective Action |
|---|---|---|
| **Data privacy (DPDPA 2023)** | Identify privacy concerns considering applicable DPDPA 2023 obligations. | TalentHub processes personal data (name, email, degree, skills, applications, messages). **Actions taken:** (1) Removed email/name PII from JWT cookies (`sub` + `role` only); (2) scrubbed private DOM fields immediately on logout; (3) minimized API responses (e.g., `/eligibility` and `/recruiter/candidates` expose only task-necessary fields); (4) added an explicit Privacy Notice in the Profile view explaining purpose limitation and dummy-data lab use. **Before public deployment:** add explicit consent capture, data-deletion/erasure workflow, encrypted backups, and retention schedules. |
| **Software licensing** | Verify licences of third-party libraries and reused code. | Executed `npx license-checker --summary` and verified all 101 third-party packages use permissive OSS licences (`MIT`: 92, `ISC`: 4, `BSD-3-Clause`: 2, `Apache-2.0`: 2, `BSD-2-Clause`: 1; zero GPL/AGPL/unknown third-party packages). Added `"license": "MIT"` to `package.json`. Note: Apache-2.0 and BSD notices must be retained if redistributing bundled artifacts. |
| **Developer accountability** | Confirm AI-generated code and security corrections were reviewed and validated. | Every proposed change was reviewed line-by-line, modularized for auditability (replacing unreadable single-line minified files), validated with real Semgrep + `npm audit` + `license-checker` runs, and verified against live HTTP security and regression tests (21/21 passing). False positive (`express-check-csurf-middleware-usage`) was analyzed rather than blindly suppressed or bypassed with deprecated `csurf`. |

### C5. Security Review Record (REV)

| Vulnerability & Code Location | Severity | Correction | Verification Result |
|---|---|---|---|
| **JWT PII Exposure & Missing Algorithm Pinning** — `server/src/routes/api.js:18` → `server/src/middleware/auth.js` | High | Store only `{ sub, role }` in HS256 JWT; verify with pinned `algorithms: ['HS256']` and DB user lookup | **PASS** — Semgrep `jwt-exposed-data` resolved (0 findings); unit & security tests pass |
| **Missing CSRF Token Protection & Origin Guard Misconfiguration** — `server/src/index.js:5,9` → `server/src/middleware/csrf.js`, `server/src/app.js` | High | Implemented `csrf-csrf@4.1.0` double-submit CSRF tokens + normalized `CLIENT_ORIGIN` + `Sec-Fetch-Site` check + general API rate limiter | **PASS** — Missing CSRF, forged CSRF, bad Origin, and `Sec-Fetch-Site: cross-site` all return HTTP 403 |
| **Vulnerable Dependencies (`zod`, `minimatch`/`nodemon`)** — `package.json` / `package-lock.json` | High | Upgraded `zod` to `^4.6.7`; replaced `nodemon` with native `node --watch` | **PASS** — `npm audit` reduced from 3 vulnerabilities (1 High, 2 Moderate) to **0 vulnerabilities** |
| **DOM Sensitive Data Retention on Logout, Unvalidated Route IDs & Unowned Seeded Jobs** — `client/app.js`, `server/src/middleware/validate.js`, `server/src/db-init.js` | Medium | Added `clearPrivateViews()` on logout, `parsePositiveInt()` on all ID params, `escapeLike()` for SQL LIKE, and 2-recruiter job ownership seeding | **PASS** — All V1(b), V3, V4, V5 automated security tests pass (10/10) |

### Final Review Observations

| Review Item | Result / Evidence |
|---|---|
| **Remaining security concerns** | Acceptable for local demonstration and Lab 7 submission. Before public internet deployment: enable HTTPS with `COOKIE_SECURE=true`, replace local demo seed accounts, move rate-limit store to Redis if horizontally scaled, add account lockout / email verification, and implement DPDPA erasure/export endpoints. |
| **Privacy, licensing & accountability observations** | All 101 third-party packages are permissively licensed (MIT/ISC/BSD/Apache-2.0). PII removed from JWT payloads and DOM on sign-out. Privacy Notice displayed in UI. All corrections inspected and verified via live tests. |
| **Regression testing** | **PASS** (21/21 automated tests passed; live HTTP smoke check passed) — [`docs/evidence/regression-tests.txt`](evidence/regression-tests.txt) |
| **Final decision** | **APPROVED** (for local/lab environment; production checklist documented in `README.md`) |
| **Reviewer / Date** | Ankush / 2026-11-26 |

---

## Lab 7 Submission Evidence Checklist

- [x] Original Semgrep report — [`docs/evidence/semgrep-before.txt`](evidence/semgrep-before.txt)
- [x] Original npm audit report — [`docs/evidence/npm-audit-before.txt`](evidence/npm-audit-before.txt)
- [x] AI-assisted findings and human validation evidence — Part A2–A3 above
- [x] At least two justified corrections (4 implemented) — Part B above
- [x] Post-correction security verification results — [`docs/evidence/security-tests.txt`](evidence/security-tests.txt) & [`docs/evidence/unit-tests.txt`](evidence/unit-tests.txt)
- [x] Post-correction automated scan reports — [`docs/evidence/semgrep-after.txt`](evidence/semgrep-after.txt) & [`docs/evidence/npm-audit-after.txt`](evidence/npm-audit-after.txt)
- [x] Regression testing results — [`docs/evidence/regression-tests.txt`](evidence/regression-tests.txt)
- [x] Privacy, licensing and accountability observations — Part C4 & [`docs/evidence/license-summary-after.txt`](evidence/license-summary-after.txt)
- [x] Completed REV and final review decision — Part C5 above
