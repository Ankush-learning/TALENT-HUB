const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'unit_test_jwt_secret_0123456789abcdef0123456789';

const { allowRoles, signSessionToken } = require('../src/middleware/auth');
const { parsePositiveInt, escapeLike, parseSkills } = require('../src/middleware/validate');

function mockResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test('allowRoles permits an explicitly allowed role', () => {
  const req = { user: { role: 'recruiter' } };
  const res = mockResponse();
  let nextCalled = false;
  allowRoles('recruiter', 'admin')(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
});

test('allowRoles rejects a role outside the allow-list with 403', () => {
  const req = { user: { role: 'student' } };
  const res = mockResponse();
  let nextCalled = false;
  allowRoles('recruiter', 'admin')(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error, 'You do not have permission to perform this action.');
});

test('allowRoles rejects missing req.user with 403', () => {
  const req = {};
  const res = mockResponse();
  let nextCalled = false;
  allowRoles('admin')(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});

test('signSessionToken uses HS256 and omits PII fields from JWT payload', () => {
  const token = signSessionToken({
    id: 42,
    name: 'Private Name',
    email: 'private@talenthub.local',
    role: 'student',
    password_hash: 'secret_hash',
  });
  const [headerB64, payloadB64] = token.split('.');
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));

  assert.equal(header.alg, 'HS256');
  assert.equal(payload.sub, '42');
  assert.equal(payload.role, 'student');
  assert.equal(payload.iss, 'talenthub');
  assert.equal(payload.email, undefined);
  assert.equal(payload.name, undefined);
  assert.equal(payload.password_hash, undefined);
});

test('parsePositiveInt accepts strict positive integers and rejects invalid strings', () => {
  assert.equal(parsePositiveInt('15', 'job ID'), 15);
  assert.throws(() => parsePositiveInt('0', 'job ID'), /Invalid job ID/);
  assert.throws(() => parsePositiveInt('-3', 'job ID'), /Invalid job ID/);
  assert.throws(() => parsePositiveInt('1abc', 'job ID'), /Invalid job ID/);
  assert.throws(() => parsePositiveInt('1 OR 1=1', 'job ID'), /Invalid job ID/);
});

test('escapeLike escapes SQL LIKE wildcards and backslashes', () => {
  assert.equal(escapeLike('50%_test\\path'), '50\\%\\_test\\\\path');
});

test('parseSkills parses arrays, JSON strings, and CSV strings safely', () => {
  assert.deepEqual(parseSkills(['Python', ' SQL ']), ['Python', 'SQL']);
  assert.deepEqual(parseSkills('["React","Node.js"]'), ['React', 'Node.js']);
  assert.deepEqual(parseSkills('Python, SQL'), ['Python', 'SQL']);
  assert.deepEqual(parseSkills(null), []);
});
