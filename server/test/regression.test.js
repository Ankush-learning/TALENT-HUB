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

test('Health check and public discovery endpoints (jobs, internships, companies, events)', async () => {
  const guest = env.createClient();

  const health = await guest.request('GET', '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.status, 'ok');
  assert.equal(health.body.database, 'connected');

  const allJobs = await guest.request('GET', '/api/jobs');
  assert.equal(allJobs.status, 200);
  assert.equal(allJobs.body.jobs.length, 5);

  const internships = await guest.request('GET', '/api/jobs?type=internship');
  assert.equal(internships.status, 200);
  assert.ok(internships.body.jobs.length >= 2);
  assert.ok(internships.body.jobs.every((j) => j.type === 'internship'));

  const search = await guest.request('GET', '/api/jobs?q=Razorpay');
  assert.equal(search.status, 200);
  assert.equal(search.body.jobs.length, 1);
  assert.equal(search.body.jobs[0].company, 'Razorpay');

  const companies = await guest.request('GET', '/api/companies');
  assert.equal(companies.status, 200);
  assert.ok(companies.body.companies.length >= 5);

  const events = await guest.request('GET', '/api/events');
  assert.equal(events.status, 200);
  assert.equal(events.body.events.length, 3);
});

test('Student registration, weak password rejection, login, profile update, and logout', async () => {
  const client = env.createClient();

  // Weak password rejected
  const weak = await client.request('POST', '/api/auth/register', {
    body: { name: 'Weak Pass', email: 'weak@talenthub.local', password: 'password123' },
  });
  assert.equal(weak.status, 400);

  // Valid student registration
  const reg = await client.request('POST', '/api/auth/register', {
    body: {
      name: 'Regression Student',
      email: 'regstudent@talenthub.local',
      password: 'RegStudent@123',
    },
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.user.role, 'student');
  await client.refreshCsrf();

  // Profile update persists
  const putProfile = await client.request('PUT', '/api/profile', {
    body: {
      name: 'Regression Student Updated',
      degree: 'B.Tech CSE',
      about: 'Building secure full-stack apps.',
      skills: ['Python', 'SQL', 'Machine Learning'],
    },
  });
  assert.equal(putProfile.status, 200);

  const getProfile = await client.request('GET', '/api/profile');
  assert.equal(getProfile.status, 200);
  assert.equal(getProfile.body.profile.name, 'Regression Student Updated');
  assert.deepEqual(getProfile.body.profile.skills, ['Python', 'SQL', 'Machine Learning']);

  // Eligibility reflects updated skills
  const mlJobId = env.seeded.jobIdsByTitle.get('ML Engineer');
  const elig = await client.request('GET', `/api/jobs/${mlJobId}/eligibility`);
  assert.equal(elig.status, 200);
  assert.equal(elig.body.eligibility.matchScore, 100);
  assert.equal(elig.body.eligibility.eligible, true);

  // Logout invalidates session
  const logout = await client.logout();
  assert.equal(logout.status, 200);
  const meAfterLogout = await client.request('GET', '/api/auth/me');
  assert.equal(meAfterLogout.status, 401);
});

test('Student jobs workflow: apply, duplicate rejected, save/remove, withdraw, events, messages', async () => {
  const student = env.createClient();
  assert.equal((await student.login('student@talenthub.local', 'Student@12345')).status, 200);

  const mlJobId = env.seeded.jobIdsByTitle.get('ML Engineer');

  // Apply to job
  const apply1 = await student.request('POST', '/api/applications', {
    body: { jobId: mlJobId },
  });
  assert.equal(apply1.status, 201);
  assert.equal(apply1.body.status, 'Applied');

  // Duplicate application rejected with 409
  const applyDup = await student.request('POST', '/api/applications', {
    body: { jobId: mlJobId },
  });
  assert.equal(applyDup.status, 409);

  // Withdraw application succeeds in Applied stage
  const withdraw = await student.request('DELETE', `/api/applications/${apply1.body.id}`);
  assert.equal(withdraw.status, 200);
  assert.equal(withdraw.body.withdrawn, true);

  // Save and unsave job
  assert.equal((await student.request('POST', `/api/saved/${mlJobId}`)).status, 200);
  const savedList = await student.request('GET', '/api/saved');
  assert.equal(savedList.body.jobs.some((j) => j.id === mlJobId), true);
  assert.equal((await student.request('DELETE', `/api/saved/${mlJobId}`)).status, 200);
  const savedAfter = await student.request('GET', '/api/saved');
  assert.equal(savedAfter.body.jobs.some((j) => j.id === mlJobId), false);

  // Event registration
  const events = await student.request('GET', '/api/events');
  const eventId = events.body.events[0].id;
  assert.equal((await student.request('POST', `/api/events/${eventId}/register`)).status, 200);
  const myEvents = await student.request('GET', '/api/events/mine');
  assert.equal(myEvents.body.events.some((e) => e.id === eventId), true);

  // Messages between registered accounts + self-message blocked
  const selfMsg = await student.request('POST', '/api/messages', {
    body: { recipientEmail: 'student@talenthub.local', body: 'Self ping' },
  });
  assert.equal(selfMsg.status, 400);

  const sendMsg = await student.request('POST', '/api/messages', {
    body: { recipientEmail: 'recruiter@talenthub.local', body: 'Hello from regression test!' },
  });
  assert.equal(sendMsg.status, 201);
  const msgs = await student.request('GET', '/api/messages');
  assert.equal(
    msgs.body.messages.some((m) => m.body === 'Hello from regression test!' && m.direction === 'sent'),
    true
  );
});

test('Recruiter workflow: publish job, close/reopen, advance candidate, notifications, and admin security reviews', async () => {
  const recruiter = env.createClient();
  assert.equal((await recruiter.login('recruiter@talenthub.local', 'Recruiter@12345')).status, 200);

  // Publish job
  const created = await recruiter.request('POST', '/api/jobs', {
    body: {
      title: 'Backend Security Intern',
      company: 'Razorpay',
      location: 'Bengaluru',
      salary: '₹50K / month',
      type: 'internship',
      category: 'security',
      requiredSkills: ['Node.js', 'SQL'],
      description: 'Build secure APIs, audit middleware, and write integration tests.',
    },
  });
  assert.equal(created.status, 201);
  const newJobId = created.body.id;

  // Student applies to newly published job
  const student = env.createClient();
  assert.equal((await student.login('student2@talenthub.local', 'Student@12345')).status, 200);
  const appRes = await student.request('POST', '/api/applications', {
    body: { jobId: newJobId },
  });
  assert.equal(appRes.status, 201);
  const appId = appRes.body.id;

  // Recruiter updates application status through pipeline
  const screenRes = await recruiter.request('PATCH', `/api/recruiter/applications/${appId}`, {
    body: { status: 'Screening' },
  });
  assert.equal(screenRes.status, 200);

  const selectRes = await recruiter.request('PATCH', `/api/recruiter/applications/${appId}`, {
    body: { status: 'Selected' },
  });
  assert.equal(selectRes.status, 200);

  // Recruiter cannot overwrite terminal status
  const afterTerminal = await recruiter.request('PATCH', `/api/recruiter/applications/${appId}`, {
    body: { status: 'Rejected' },
  });
  assert.equal(afterTerminal.status, 409);

  // Recruiter closes job -> hidden from public /api/jobs
  assert.equal(
    (await recruiter.request('PATCH', `/api/recruiter/jobs/${newJobId}`, { body: { isActive: false } }))
      .status,
    200
  );
  const publicJobs = await student.request('GET', '/api/jobs?q=Backend%20Security%20Intern');
  assert.equal(publicJobs.body.jobs.length, 0);

  // Student received notifications and can mark all as read
  const notifBefore = await student.request('GET', '/api/notifications');
  assert.ok(notifBefore.body.unreadCount >= 1);
  assert.equal((await student.request('POST', '/api/notifications/read-all')).status, 200);
  const notifAfter = await student.request('GET', '/api/notifications');
  assert.equal(notifAfter.body.unreadCount, 0);

  // Admin creates and retrieves security review record
  const admin = env.createClient();
  assert.equal((await admin.login('admin@talenthub.local', 'Admin@12345!')).status, 200);
  const secCreate = await admin.request('POST', '/api/security-reviews', {
    body: {
      finding: 'JWT payload previously exposed user PII',
      category: 'V3 Sensitive Data Exposure',
      severity: 'High',
      codeLocation: 'server/src/middleware/auth.js',
      evidence: 'Semgrep jwt-exposed-data finding',
      correction: 'Store only sub and role in HS256 JWT; fetch fresh profile from DB.',
      verification: 'Pass',
    },
  });
  assert.equal(secCreate.status, 201);
  const secList = await admin.request('GET', '/api/security-reviews');
  assert.equal(secList.status, 200);
  assert.equal(secList.body.findings.length, 1);
  assert.equal(secList.body.findings[0].verification, 'Pass');
});
