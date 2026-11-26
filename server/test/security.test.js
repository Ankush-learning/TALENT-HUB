const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers');

let env;

test.before(async () => {
  env = await startTestServer();
});

test.after(async () => {
  if (env) await env.close();
});

test('V1(a) RBAC: public registration ignores injected role and always assigns student', async () => {
  const client = env.createClient();
  const res = await client.request('POST', '/api/auth/register', {
    body: {
      name: 'Escalation Tester',
      email: 'escalate@talenthub.local',
      password: 'StrongPassword@123',
      role: 'admin',
    },
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.user.role, 'student');
});

test('V1(a) RBAC: student is denied recruiter and admin endpoints (403)', async () => {
  const student = env.createClient();
  const login = await student.login('student@talenthub.local', 'Student@12345');
  assert.equal(login.status, 200);

  const postJob = await student.request('POST', '/api/jobs', {
    body: {
      title: 'Unauthorized Job',
      company: 'FakeCo',
      location: 'Remote',
      type: 'full-time',
      category: 'ai',
      description: 'Students must not be permitted to create job listings.',
    },
  });
  assert.equal(postJob.status, 403);

  const candidates = await student.request('GET', '/api/recruiter/candidates');
  assert.equal(candidates.status, 403);

  const secRead = await student.request('GET', '/api/security-reviews');
  assert.equal(secRead.status, 403);

  const secWrite = await student.request('POST', '/api/security-reviews', {
    body: { finding: 'Test', category: 'RBAC', severity: 'High' },
  });
  assert.equal(secWrite.status, 403);
});

test('V1(a) RBAC: recruiter is denied admin security reviews and student-only apply (403)', async () => {
  const recruiter = env.createClient();
  assert.equal((await recruiter.login('recruiter@talenthub.local', 'Recruiter@12345')).status, 200);

  assert.equal((await recruiter.request('GET', '/api/security-reviews')).status, 403);
  const applyRes = await recruiter.request('POST', '/api/applications', {
    body: { jobId: env.seeded.jobIdsByTitle.get('ML Engineer') },
  });
  assert.equal(applyRes.status, 403);
});

test('V1(b) IDOR: student cannot read or withdraw another student application', async () => {
  const student1 = env.createClient();
  assert.equal((await student1.login('student@talenthub.local', 'Student@12345')).status, 200);
  const list1 = await student1.request('GET', '/api/applications');
  assert.ok(list1.body.applications.length >= 1);
  const targetAppId = list1.body.applications[0].id;

  const student2 = env.createClient();
  assert.equal((await student2.login('student2@talenthub.local', 'Student@12345')).status, 200);

  const readOther = await student2.request('GET', `/api/applications/${targetAppId}`);
  assert.equal(readOther.status, 403);

  const deleteOther = await student2.request('DELETE', `/api/applications/${targetAppId}`);
  assert.equal(deleteOther.status, 403);
});

test('V1(b) IDOR: recruiter A cannot view, update, or close recruiter B jobs/applicants; admin can', async () => {
  // Student 2 applies to Recruiter 2's job ("Data Analyst" at Freshworks)
  const student2 = env.createClient();
  assert.equal((await student2.login('student2@talenthub.local', 'Student@12345')).status, 200);
  const recruiter2JobId = env.seeded.jobIdsByTitle.get('Data Analyst');
  const apply = await student2.request('POST', '/api/applications', {
    body: { jobId: recruiter2JobId },
  });
  assert.equal(apply.status, 201);
  const recruiter2AppId = apply.body.id;

  // Recruiter 1 attempts cross-tenant access
  const recruiter1 = env.createClient();
  assert.equal((await recruiter1.login('recruiter@talenthub.local', 'Recruiter@12345')).status, 200);

  const candList = await recruiter1.request('GET', '/api/recruiter/candidates');
  assert.equal(candList.status, 200);
  assert.equal(
    candList.body.candidates.some((c) => c.id === recruiter2AppId),
    false,
    'Recruiter 1 must not see Recruiter 2 applicants'
  );

  const appDetail = await recruiter1.request('GET', `/api/applications/${recruiter2AppId}`);
  assert.equal(appDetail.status, 403);

  const statusPatch = await recruiter1.request(
    'PATCH',
    `/api/recruiter/applications/${recruiter2AppId}`,
    { body: { status: 'Screening' } }
  );
  assert.equal(statusPatch.status, 403);

  const jobPatch = await recruiter1.request('PATCH', `/api/recruiter/jobs/${recruiter2JobId}`, {
    body: { isActive: false },
  });
  assert.equal(jobPatch.status, 403);

  // Recruiter 2 CAN view and update their own applicant
  const recruiter2 = env.createClient();
  assert.equal((await recruiter2.login('recruiter2@talenthub.local', 'Recruiter@12345')).status, 200);
  const r2List = await recruiter2.request('GET', '/api/recruiter/candidates');
  assert.equal(r2List.body.candidates.some((c) => c.id === recruiter2AppId), true);

  // Admin CAN access cross-tenant applications and security reviews
  const admin = env.createClient();
  assert.equal((await admin.login('admin@talenthub.local', 'Admin@12345!')).status, 200);
  const adminList = await admin.request('GET', '/api/recruiter/candidates');
  assert.equal(adminList.body.candidates.some((c) => c.id === recruiter2AppId), true);
  assert.equal((await admin.request('GET', '/api/security-reviews')).status, 200);
});

test('V1(b) & V3: eligibility endpoint uses session user only and returns minimized data', async () => {
  const student = env.createClient();
  assert.equal((await student.login('student@talenthub.local', 'Student@12345')).status, 200);
  const jobId = env.seeded.jobIdsByTitle.get('ML Engineer');

  // Even if caller supplies another studentId in query string, server ignores it and uses req.user.id
  const res = await student.request('GET', `/api/jobs/${jobId}/eligibility?studentId=999`);
  assert.equal(res.status, 200);
  assert.equal(res.body.eligibility.jobId, jobId);
  assert.equal(res.body.eligibility.email, undefined);
  assert.equal(res.body.eligibility.password_hash, undefined);
});

test('V3 Sensitive Data Exposure: JWT omits PII and API responses never leak password_hash', async () => {
  const student = env.createClient();
  const login = await student.login('student@talenthub.local', 'Student@12345');
  assert.equal(login.status, 200);

  const sessionToken = student.cookies.th_session;
  assert.ok(sessionToken, 'th_session cookie must be set');
  const payload = JSON.parse(
    Buffer.from(sessionToken.split('.')[1], 'base64url').toString('utf8')
  );
  assert.equal(payload.email, undefined);
  assert.equal(payload.name, undefined);
  assert.equal(payload.password_hash, undefined);

  // Cookie security flags
  const sessionCookieHeader = login.setCookies.find((c) => c.startsWith('th_session='));
  assert.match(sessionCookieHeader, /HttpOnly/i);
  assert.match(sessionCookieHeader, /SameSite=Strict/i);

  const profile = await student.request('GET', '/api/profile');
  assert.equal(profile.status, 200);
  assert.equal(profile.body.profile.password_hash, undefined);

  // Private messages isolation
  await student.request('POST', '/api/messages', {
    body: { recipientEmail: 'recruiter@talenthub.local', body: 'Confidential interview follow-up' },
  });
  const student2 = env.createClient();
  await student2.login('student2@talenthub.local', 'Student@12345');
  const s2Msgs = await student2.request('GET', '/api/messages');
  assert.equal(
    s2Msgs.body.messages.some((m) => m.body.includes('Confidential interview follow-up')),
    false
  );
});

test('V4 Predictable Identifiers: invalid non-numeric route IDs are rejected with 400', async () => {
  const student = env.createClient();
  await student.login('student@talenthub.local', 'Student@12345');

  assert.equal((await student.request('GET', '/api/jobs/1abc')).status, 400);
  assert.equal((await student.request('GET', '/api/applications/not-an-id')).status, 400);
  assert.equal((await student.request('POST', '/api/saved/-10')).status, 400);
  assert.equal((await student.request('POST', '/api/events/0/register')).status, 400);
});

test('V5 SQL Injection: malicious search payloads and LIKE wildcards are treated literally', async () => {
  const client = env.createClient();

  const sqli = await client.request(
    'GET',
    '/api/jobs?q=' + encodeURIComponent("' OR 1=1 --")
  );
  assert.equal(sqli.status, 200);
  assert.equal(sqli.body.jobs.length, 0);

  const dropAttempt = await client.request(
    'GET',
    '/api/jobs?q=' + encodeURIComponent("'; DROP TABLE jobs; --")
  );
  assert.equal(dropAttempt.status, 200);
  assert.equal(dropAttempt.body.jobs.length, 0);

  const wildcard = await client.request('GET', '/api/jobs?q=' + encodeURIComponent('%'));
  assert.equal(wildcard.status, 200);
  assert.equal(wildcard.body.jobs.length, 0);

  // Verify jobs table is intact
  const normal = await client.request('GET', '/api/jobs');
  assert.equal(normal.status, 200);
  assert.ok(normal.body.jobs.length >= 5);
});

test('CSRF, Origin, Sec-Fetch-Site, JWT tampering, and security headers are enforced', async () => {
  const student = env.createClient();
  await student.login('student@talenthub.local', 'Student@12345');

  // Missing CSRF token
  const noCsrf = await student.request('PUT', '/api/profile', {
    body: { name: 'No CSRF' },
    includeCsrf: false,
  });
  assert.equal(noCsrf.status, 403);

  // Forged CSRF token
  const badCsrf = await student.request('PUT', '/api/profile', {
    body: { name: 'Bad CSRF' },
    headers: { 'X-CSRF-Token': 'forged-token-value' },
  });
  assert.equal(badCsrf.status, 403);

  // Mismatched Origin
  const badOrigin = await student.request('PUT', '/api/profile', {
    body: { name: 'Wrong Origin' },
    headers: { Origin: 'https://evil.example' },
  });
  assert.equal(badOrigin.status, 403);

  // Cross-site Fetch Metadata
  const crossSite = await student.request('PUT', '/api/profile', {
    body: { name: 'Cross Site' },
    headers: { 'Sec-Fetch-Site': 'cross-site' },
  });
  assert.equal(crossSite.status, 403);

  // Tampered alg:none JWT
  const fakeHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const fakePayload = Buffer.from(
    JSON.stringify({ sub: '1', role: 'admin', iss: 'talenthub' })
  ).toString('base64url');
  const forgedClient = env.createClient();
  forgedClient.cookies.th_session = `${fakeHeader}.${fakePayload}.`;
  const authMe = await forgedClient.request('GET', '/api/auth/me');
  assert.equal(authMe.status, 401);

  // Helmet headers & no x-powered-by
  const health = await student.request('GET', '/api/health');
  assert.equal(health.status, 200);
  assert.ok(health.headers.get('content-security-policy'));
  assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(health.headers.get('x-powered-by'), null);
});
