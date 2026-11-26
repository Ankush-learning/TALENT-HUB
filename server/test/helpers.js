const fs = require('fs');
const os = require('os');
const path = require('path');

function parseSetCookies(setCookieHeaders = []) {
  const jar = {};
  for (const header of setCookieHeaders) {
    const [pair] = header.split(';');
    const eqIndex = pair.indexOf('=');
    if (eqIndex > 0) {
      const name = pair.slice(0, eqIndex).trim();
      const value = pair.slice(eqIndex + 1).trim();
      jar[name] = value;
    }
  }
  return jar;
}

class TestClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = {};
    this.csrfToken = '';
  }

  cookieHeader() {
    return Object.entries(this.cookies)
      .filter(([, value]) => value !== '')
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');
  }

  mergeSetCookies(res) {
    const raw =
      typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    const parsed = parseSetCookies(raw);
    for (const [key, val] of Object.entries(parsed)) {
      if (val === '') {
        delete this.cookies[key];
      } else {
        this.cookies[key] = val;
      }
    }
    return raw;
  }

  async refreshCsrf() {
    const res = await this.request('GET', '/api/auth/csrf');
    this.csrfToken = res.body?.csrfToken || '';
    return this.csrfToken;
  }

  async request(method, urlPath, { body, headers = {}, includeCsrf = true } = {}) {
    const upper = method.toUpperCase();
    const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(upper);

    if (isMutating && includeCsrf && !this.csrfToken) {
      await this.refreshCsrf();
    }

    const reqHeaders = {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(this.cookieHeader() ? { Cookie: this.cookieHeader() } : {}),
      ...(isMutating && includeCsrf && this.csrfToken
        ? { 'X-CSRF-Token': this.csrfToken }
        : {}),
      ...headers,
    };

    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      method: upper,
      headers: reqHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const setCookies = this.mergeSetCookies(res);
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }

    return {
      status: res.status,
      headers: res.headers,
      setCookies,
      body: json,
    };
  }

  async login(email, password) {
    await this.refreshCsrf();
    const res = await this.request('POST', '/api/auth/login', {
      body: { email, password },
    });
    if (res.status === 200) {
      await this.refreshCsrf();
    }
    return res;
  }

  async logout() {
    const res = await this.request('POST', '/api/auth/logout');
    await this.refreshCsrf();
    return res;
  }
}

async function startTestServer() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'talenthub-test-'));
  const sqlitePath = path.join(tempDir, 'test.db');

  process.env.NODE_ENV = 'test';
  process.env.DB_CLIENT = 'sqlite';
  process.env.SQLITE_PATH = sqlitePath;
  process.env.JWT_SECRET = 'test_jwt_secret_0123456789abcdef0123456789abcdef';
  process.env.CSRF_SECRET = 'test_csrf_secret_fedcba9876543210fedcba9876543210';
  process.env.COOKIE_SECURE = 'false';

  const db = require('../src/db');
  await db.closeDb();

  const { initializeDatabase } = require('../src/db-init');
  const seeded = await initializeDatabase({ bcryptRounds: 4 });

  const { createApp } = require('../src/app');
  const app = createApp();

  const server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  process.env.CLIENT_ORIGIN = baseUrl;

  return {
    baseUrl,
    seeded,
    createClient: () => new TestClient(baseUrl),
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await db.closeDb();
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

module.exports = { startTestServer, TestClient };
