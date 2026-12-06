import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('../lib/auth.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const auth = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));
const {
  AuthError, verifyGoogleIdToken, hashToken, createAuthConfig, studentLogin,
  readSession, requireTeacher, issueSession, assertMutation, logout,
  normalizeAccessCode, jsonError, readJson, googleLogin, ACCOUNT_CONSENT_VERSION,
} = auth;

function dbFixture() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(`
    CREATE TABLE teachers(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,createdAt INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'active',registrationType TEXT NOT NULL DEFAULT 'allowlist',registeredAt INTEGER,consentVersion TEXT);
    CREATE TABLE sessions(idHash TEXT PRIMARY KEY,role TEXT NOT NULL,teacherId TEXT,studentId TEXT,classroomId TEXT,studentCodeVersion INTEGER,expiresAt INTEGER NOT NULL,csrfToken TEXT NOT NULL,createdAt INTEGER NOT NULL);
    CREATE TABLE authChallenges(idHash TEXT PRIMARY KEY,nonce TEXT NOT NULL,expiresAt INTEGER NOT NULL);
    CREATE TABLE loginAttempts(key TEXT PRIMARY KEY,count INTEGER NOT NULL,windowStart INTEGER NOT NULL,blockedUntil INTEGER NOT NULL);
    CREATE TABLE classrooms(id TEXT PRIMARY KEY,teacherId TEXT NOT NULL);
    CREATE TABLE students(id TEXT PRIMARY KEY,classroomId TEXT NOT NULL,seat INTEGER NOT NULL,name TEXT NOT NULL,codeHash TEXT NOT NULL,codeVersion INTEGER NOT NULL,active INTEGER NOT NULL,createdAt INTEGER NOT NULL,updatedAt INTEGER NOT NULL);
  `);
  function prepare(query) {
    let args = [];
    return {
      bind(...values) { args = values; return this; },
      async first() { return sql.prepare(query).get(...args) || null; },
      async run() { return sql.prepare(query).run(...args); },
      async all() { return { results: sql.prepare(query).all(...args) }; },
    };
  }
  let batchTail = Promise.resolve();
  return { sql, DB: { prepare, async batch(items) {
    const run = async () => { const result = []; sql.exec('BEGIN'); try { for (const item of items) result.push(await item.run()); sql.exec('COMMIT'); } catch (error) { sql.exec('ROLLBACK'); throw error; } return result; };
    const result = batchTail.then(run, run); batchTail = result.catch(() => {}); return result;
  } } };
}
const url = 'https://classroom.example';
const configRequest = () => new Request(url + '/api/auth/config');
function post(path, body, cookie = '', extra = {}) {
  return new Request(url + path, { method: 'POST', headers: { Origin: url, 'Content-Type': 'application/json', Cookie: cookie, ...extra }, body: JSON.stringify(body) });
}
function cookies(response) { return response.headers.getSetCookie().map(v => v.split(';')[0]).join('; '); }
async function challenge(env) {
  const response = await createAuthConfig(configRequest(), env);
  return { body: await response.json(), cookie: cookies(response), response };
}
async function studentEnv() {
  const fixture = dbFixture(), code = 'ABCD1234EFGH';
  fixture.sql.prepare('INSERT INTO teachers (id,email,name,createdAt) VALUES (?,?,?,?)').run('google-sub-a', 'teacher@example.com', '가상 교사', Date.now());
  fixture.sql.prepare('INSERT INTO classrooms (id,teacherId) VALUES (?,?)').run('class-a', 'google-sub-a');
  fixture.sql.prepare('INSERT INTO students VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run('student-a', 'class-a', 1, '가상 학생', await hashToken(code), 1, 1, Date.now(), Date.now());
  return { ...fixture, code, env: { DB: fixture.DB, TEACHER_EMAILS: 'teacher@example.com', GOOGLE_CLIENT_ID: 'client-a' } };
}
function teacherEnv() {
  const fixture = dbFixture();
  return { ...fixture, env: { DB: fixture.DB, TEACHER_EMAILS: 'teacher@example.com', GOOGLE_CLIENT_ID: 'client-a' } };
}
const keyPair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const publicKey = { ...await crypto.subtle.exportKey('jwk', keyPair.publicKey), kid: 'test-google-key', use: 'sig', alg: 'RS256' };
const testFetcher = async (input, init) => {
  assert.equal(input, 'https://www.googleapis.com/oauth2/v3/certs');
  assert.equal(init.redirect, 'manual');
  return new Response(JSON.stringify({ keys: [publicKey] }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=3600' } });
};
const now = Date.now();
const claims = { aud: 'client-a', iss: 'https://accounts.google.com', exp: Math.floor(now / 1000) + 3600, iat: Math.floor(now / 1000), nonce: 'expected-nonce', sub: 'google-sub-a', email: 'teacher@example.com', email_verified: true, name: '가상 교사' };
function b64(object) { return Buffer.from(JSON.stringify(object)).toString('base64url'); }
async function token(overrides = {}, header = {}) {
  const input = b64({ alg: 'RS256', typ: 'JWT', kid: publicKey.kid, ...header }) + '.' + b64({ ...claims, ...overrides });
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey, new TextEncoder().encode(input));
  return input + '.' + Buffer.from(signature).toString('base64url');
}
const options = { clientId: 'client-a', nonce: 'expected-nonce', now, fetcher: testFetcher };
const isStatus = status => error => error instanceof AuthError && error.status === status;
async function googleRequest(env, profile = {}, fields = {}) {
  const login = await challenge(env);
  return post('/api/auth/google', { credential: await token({ sub: 'new-google-sub', email: 'new@example.com', ...profile, nonce: login.body.nonce }), csrfToken: login.body.csrfToken, ...fields }, login.cookie);
}
const signupFields = () => ({ intent: 'signup', acceptAccountCreation: true, consentVersion: ACCOUNT_CONSENT_VERSION });
async function withGoogleKeys(run) { const previous = globalThis.fetch; globalThis.fetch = testFetcher; try { await run(); } finally { globalThis.fetch = previous; } }

test('Google verifier accepts genuine generated RS256 signature and binds subject, audience and nonce', async () => {
  const identity = await verifyGoogleIdToken(await token(), options);
  assert.equal(identity.sub, claims.sub); assert.equal(identity.email, claims.email);
});
test('Google verifier rejects tampering, algorithm substitution, wrong client, issuer, expiry, nonce and unverified email', async () => {
  const valid = await token();
  const tampered = valid.split('.'); tampered[1] = b64({ ...claims, sub: 'attacker' });
  await assert.rejects(() => verifyGoogleIdToken(tampered.join('.'), options), isStatus(401));
  for (const change of [{ aud: 'another-app' }, { aud: ['client-a', 'another-app'] }, { azp: 'another-app' }, { iss: 'https://attacker.example' }, { exp: Math.floor(now / 1000) - 1 }, { iat: Math.floor(now / 1000) + 600 }, { nonce: 'other-nonce' }, { email_verified: false }]) {
    await assert.rejects(() => token(change).then(value => verifyGoogleIdToken(value, options)), isStatus(401));
  }
  await assert.rejects(() => token({}, { alg: 'HS256' }).then(value => verifyGoogleIdToken(value, options)), isStatus(401));
});
test('Google key fetch failure never turns into authentication success', async () => {
  await assert.rejects(() => token().then(value => verifyGoogleIdToken(value, { ...options, fetcher: async () => new Response('failed', { status: 503 }) })), isStatus(503));
});
test('Google key redirects are rejected without following an alternate key server', async () => {
  let calls = 0;
  const redirecting = async (input, init) => {
    calls++; assert.equal(input, 'https://www.googleapis.com/oauth2/v3/certs'); assert.equal(init.redirect, 'manual');
    return new Response(null, { status: 302, headers: { Location: 'https://untrusted.example.invalid/keys' } });
  };
  await assert.rejects(() => token().then(value => verifyGoogleIdToken(value, { ...options, fetcher: redirecting })), isStatus(503));
  assert.equal(calls, 1);
});
test('Google login creates allowlisted teacher session and rejects another verified email', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = testFetcher;
  try {
    const { env } = teacherEnv(), login = await challenge(env);
    const response = await googleLogin(post('/api/auth/google', { credential: await token({ nonce: login.body.nonce }), csrfToken: login.body.csrfToken }, login.cookie), env);
    const payload = await response.json();
    assert.equal(payload.user.id, 'google-sub-a'); assert.equal(payload.user.role, 'teacher');
    const session = await readSession(new Request(url + '/api/state', { headers: { Cookie: cookies(response) } }), env);
    assert.equal(session.teacherId, 'google-sub-a'); assert.equal(session.user.email, 'teacher@example.com');
    const otherLogin = await challenge(env);
    await assert.rejects(() => token({ nonce: otherLogin.body.nonce, sub: 'other-google-sub', email: 'other@example.com' }).then(credential => googleLogin(post('/api/auth/google', { credential, csrfToken: otherLogin.body.csrfToken }, otherLogin.cookie), env)), isStatus(403));
    await assert.rejects(() => googleLogin(post('/api/auth/google', {}, ''), { ...env, GOOGLE_CLIENT_ID: '' }), isStatus(503));
  } finally { globalThis.fetch = originalFetch; }
});
test('open registration configuration works without invitations and ordinary login does not silently sign up', async () => {
  await withGoogleKeys(async () => {
    const { env: base, sql } = teacherEnv(), env = { ...base, TEACHER_EMAILS: '', TEACHER_SIGNUP_MODE: 'open' };
    const config = await challenge(env);
    assert.equal(config.body.googleReady, true); assert.equal(config.body.signupEnabled, true);
    assert.equal(config.body.consentVersion, ACCOUNT_CONSENT_VERSION);
    const request = await googleRequest(env);
    let rejected;
    try { await googleLogin(request, env); } catch (error) { rejected = error; }
    assert.equal(rejected.status, 409); assert.equal(rejected.code, 'SIGNUP_REQUIRED');
    assert.equal((await jsonError(rejected).json()).code, 'SIGNUP_REQUIRED');
    assert.equal(sql.prepare('SELECT count(*) AS count FROM teachers').get().count, 0);
    assert.equal(sql.prepare('SELECT count(*) AS count FROM sessions').get().count, 0);
  });
});
test('self signup requires explicit intent, boolean agreement and current consent version', async () => {
  await withGoogleKeys(async () => {
    const { env: base, sql } = teacherEnv(), env = { ...base, TEACHER_SIGNUP_MODE: 'open' };
    for (const fields of [{ intent: 'signup' }, { intent: 'signup', acceptAccountCreation: 'true', consentVersion: ACCOUNT_CONSENT_VERSION }, { intent: 'signup', acceptAccountCreation: true, consentVersion: 'old-version' }]) {
      await assert.rejects(() => googleRequest(env, {}, fields).then(request => googleLogin(request, env)), error => isStatus(400)(error) && error.code === 'CONSENT_REQUIRED');
    }
    assert.equal(sql.prepare('SELECT count(*) AS count FROM teachers').get().count, 0);
    const response = await googleLogin(await googleRequest(env, {}, { ...signupFields(), role: 'admin', status: 'suspended', registrationType: 'allowlist' }), env);
    const payload = await response.json(), teacher = sql.prepare('SELECT * FROM teachers').get();
    assert.equal(payload.user.role, 'teacher'); assert.equal(payload.user.id, 'new-google-sub');
    assert.equal(payload.user.status, undefined); assert.equal(payload.user.registrationType, undefined);
    assert.equal(teacher.status, 'active'); assert.equal(teacher.registrationType, 'self_signup');
    assert.equal(teacher.consentVersion, ACCOUNT_CONSENT_VERSION); assert.ok(teacher.registeredAt > 0);
  });
});
test('closed signup rejects new unlisted users but does not lock out existing self-signup teachers', async () => {
  await withGoogleKeys(async () => {
    const { env: base, sql } = teacherEnv(), open = { ...base, TEACHER_EMAILS: '', TEACHER_SIGNUP_MODE: 'open' }, closed = { ...base, TEACHER_EMAILS: '', TEACHER_SIGNUP_MODE: 'closed' };
    await assert.rejects(() => googleRequest(closed, {}, signupFields()).then(request => googleLogin(request, closed)), isStatus(403));
    const created = await googleLogin(await googleRequest(open, {}, signupFields()), open);
    const registration = sql.prepare('SELECT registrationType,registeredAt,consentVersion FROM teachers').get();
    const sessionRequest = new Request(url + '/api/state', { headers: { Cookie: cookies(created) } });
    assert.equal((await readSession(sessionRequest, closed)).teacherId, 'new-google-sub');
    const loggedIn = await googleLogin(await googleRequest(closed, { name: '갱신된 이름', email: 'changed@example.com' }, { intent: 'login', status: 'admin' }), closed);
    assert.equal((await loggedIn.json()).user.name, '갱신된 이름');
    assert.deepEqual(sql.prepare('SELECT registrationType,registeredAt,consentVersion FROM teachers').get(), registration);
    assert.equal(sql.prepare('SELECT status,email FROM teachers').get().status, 'active');
    const config = await challenge(closed); assert.equal(config.body.signupEnabled, false); assert.equal(config.body.googleReady, true);
  });
});
test('suspension blocks Google login and previously issued teacher sessions even when explicitly invited', async () => {
  await withGoogleKeys(async () => {
    const { env: base, sql } = teacherEnv(), env = { ...base, TEACHER_SIGNUP_MODE: 'open' };
    const created = await googleLogin(await googleRequest(env, {}, signupFields()), env);
    sql.prepare("UPDATE teachers SET status='suspended' WHERE id=?").run('new-google-sub');
    const invited = { ...env, TEACHER_EMAILS: 'new@example.com' };
    const request = new Request(url, { headers: { Cookie: cookies(created) } });
    assert.equal(await readSession(request, invited), null);
    await assert.rejects(() => googleRequest(invited, {}, signupFields()).then(value => googleLogin(value, invited)), isStatus(403));
    assert.equal(sql.prepare('SELECT status FROM teachers').get().status, 'suspended');
  });
});
test('open registration cannot promote a removed allowlist account and signup still binds origin and one-time nonce', async () => {
  await withGoogleKeys(async () => {
    const { env: base, sql } = teacherEnv();
    sql.prepare('INSERT INTO teachers (id,email,name,createdAt) VALUES (?,?,?,?)').run('new-google-sub', 'new@example.com', '기존 초대 계정', Date.now());
    const open = { ...base, TEACHER_SIGNUP_MODE: 'open', TEACHER_EMAILS: '' };
    await assert.rejects(() => googleRequest(open, {}, signupFields()).then(request => googleLogin(request, open)), isStatus(403));
    assert.equal(sql.prepare('SELECT registrationType FROM teachers').get().registrationType, 'allowlist');
    const login = await challenge(open), credential = await token({ sub: 'second-sub', email: 'second@example.com', nonce: login.body.nonce });
    const body = { credential, csrfToken: login.body.csrfToken, ...signupFields() };
    await assert.rejects(() => googleLogin(post('/api/auth/google', body, login.cookie, { Origin: 'https://attacker.example' }), open), isStatus(403));
    const response = await googleLogin(post('/api/auth/google', body, login.cookie), open);
    assert.equal(response.status, 200);
    await assert.rejects(() => googleLogin(post('/api/auth/google', body, login.cookie), open), isStatus(403));
    assert.equal(sql.prepare("SELECT count(*) AS count FROM teachers WHERE id='second-sub'").get().count, 1);
  });
});
test('parallel first signups are idempotent by Google subject and never merge a different subject by email', async () => {
  await withGoogleKeys(async () => {
    const { env: base, sql } = teacherEnv(), env = { ...base, TEACHER_SIGNUP_MODE: 'open' };
    const [one, two] = await Promise.all([googleRequest(env, {}, signupFields()), googleRequest(env, {}, signupFields())]);
    const responses = await Promise.all([googleLogin(one, env), googleLogin(two, env)]);
    assert.ok(responses.every(response => response.status === 200));
    assert.equal(sql.prepare('SELECT count(*) AS count FROM teachers').get().count, 1);
    assert.equal(sql.prepare('SELECT registrationType FROM teachers').get().registrationType, 'self_signup');
    let conflict;
    try { await googleLogin(await googleRequest(env, { sub: 'different-subject' }, signupFields()), env); } catch (error) { conflict = error; }
    assert.equal(conflict.status, 409); assert.equal(conflict.code, 'ACCOUNT_CONFLICT');
    assert.equal(sql.prepare('SELECT id FROM teachers').get().id, 'new-google-sub');
    assert.equal(sql.prepare("SELECT count(*) AS count FROM teachers WHERE id='different-subject'").get().count, 0);
    assert.doesNotMatch(await jsonError(conflict).text(), /UNIQUE|new@example\.com|different-subject/);
  });
});
test('student code normalization and login challenge are one-time and cookie-bound', async () => {
  const { env, code } = await studentEnv(), login = await challenge(env);
  assert.equal(normalizeAccessCode('abcd-1234 efgh'), code);
  assert.match(login.response.headers.get('Set-Cookie'), /__Host-cg_login=.*HttpOnly.*SameSite=Lax.*Secure/);
  const request = post('/api/auth/student', { accessCode: 'abcd-1234-efgh', csrfToken: login.body.csrfToken }, login.cookie);
  const response = await studentLogin(request, env), payload = await response.json();
  assert.equal(payload.user.studentId, 'student-a'); assert.equal(payload.user.seat, 1);
  assert.equal(payload.user.email, undefined); assert.equal(payload.user.teacherId, undefined);
  const session = await readSession(new Request(url + '/api/state', { headers: { Cookie: cookies(response) } }), env);
  assert.equal(session.role, 'student');
  await assert.rejects(() => studentLogin(post('/api/auth/student', { accessCode: code, csrfToken: login.body.csrfToken }, login.cookie), env), isStatus(403));
});
test('login rejects cross-origin, missing cookie and wrong CSRF before student lookup', async () => {
  const { env, code } = await studentEnv();
  for (const mode of ['origin', 'cookie', 'csrf']) {
    const login = await challenge(env);
    await assert.rejects(() => studentLogin(post('/api/auth/student', { accessCode: code, csrfToken: mode === 'csrf' ? 'wrong' : login.body.csrfToken }, mode === 'cookie' ? '' : login.cookie, mode === 'origin' ? { Origin: 'https://attacker.example' } : {}), env), isStatus(403));
  }
});
test('student access follows owner suspension and allowlist revocation while closed registration keeps existing self-signup classes open', async () => {
  const { env, sql, code } = await studentEnv();
  const issued = await issueSession(new Request(url), { role: 'student', studentId: 'student-a', classroomId: 'class-a', studentCodeVersion: 1 }, env);
  const request = new Request(url + '/api/state', { headers: { Cookie: issued.cookie.split(';')[0] } });
  assert.equal((await readSession(request, env)).studentId, 'student-a');
  sql.prepare("UPDATE teachers SET status='suspended' WHERE id=?").run('google-sub-a');
  assert.equal(await readSession(request, env), null);
  let login = await challenge(env);
  await assert.rejects(() => studentLogin(post('/api/auth/student', { accessCode: code, csrfToken: login.body.csrfToken }, login.cookie), env), isStatus(401));
  sql.prepare("UPDATE teachers SET status='active' WHERE id=?").run('google-sub-a');
  const closed = { ...env, TEACHER_EMAILS: '', TEACHER_SIGNUP_MODE: 'closed' };
  assert.equal(await readSession(request, closed), null);
  login = await challenge(closed);
  await assert.rejects(() => studentLogin(post('/api/auth/student', { accessCode: code, csrfToken: login.body.csrfToken }, login.cookie), closed), isStatus(401));
  sql.prepare("UPDATE teachers SET registrationType='self_signup',registeredAt=?,consentVersion=? WHERE id=?").run(Date.now(), ACCOUNT_CONSENT_VERSION, 'google-sub-a');
  assert.equal((await readSession(request, closed)).studentId, 'student-a');
  login = await challenge(closed);
  assert.equal((await studentLogin(post('/api/auth/student', { accessCode: code, csrfToken: login.body.csrfToken }, login.cookie), closed)).status, 200);
});
test('student code rotation, deactivation and session expiry each revoke access', async () => {
  const { env, sql } = await studentEnv();
  const identity = { role: 'student', studentId: 'student-a', classroomId: 'class-a', studentCodeVersion: 1 };
  const issued = await issueSession(new Request(url), identity, env);
  const request = new Request(url + '/api/state', { headers: { Cookie: issued.cookie.split(';')[0] } });
  sql.prepare('UPDATE students SET codeVersion = 2 WHERE id = ?').run('student-a');
  assert.equal(await readSession(request, env), null);
  sql.prepare('UPDATE students SET codeVersion = 1, active = 0 WHERE id = ?').run('student-a');
  assert.equal(await readSession(request, env), null);
  sql.prepare('UPDATE students SET active = 1 WHERE id = ?').run('student-a');
  sql.prepare('UPDATE sessions SET expiresAt = ?').run(Date.now() - 1000);
  assert.equal(await readSession(request, env), null);
});
test('student cannot use teacher helpers; mutation requires CSRF plus same origin; logout revokes server token', async () => {
  const { env } = await studentEnv();
  const issued = await issueSession(new Request(url), { role: 'student', studentId: 'student-a', classroomId: 'class-a', studentCodeVersion: 1 }, env);
  const cookie = issued.cookie.split(';')[0];
  await assert.rejects(() => requireTeacher(new Request(url, { headers: { Cookie: cookie } }), env), isStatus(403));
  assert.throws(() => assertMutation(post('/api/state', {}, cookie), issued.session), isStatus(403));
  assert.doesNotThrow(() => assertMutation(post('/api/state', {}, cookie, { 'X-CSRF-Token': issued.session.csrfToken }), issued.session));
  await logout(post('/api/auth/logout', {}, cookie, { 'X-CSRF-Token': issued.session.csrfToken }), env);
  assert.equal(await readSession(new Request(url, { headers: { Cookie: cookie } }), env), null);
});
test('teacher allowlist is checked on every session read, not just at initial login', async () => {
  const { env, sql } = await studentEnv();
  const issued = await issueSession(new Request(url), { role: 'teacher', teacherId: 'google-sub-a' }, env);
  const request = new Request(url, { headers: { Cookie: issued.cookie.split(';')[0] } });
  assert.equal((await readSession(request, env)).role, 'teacher');
  assert.equal(await readSession(request, { ...env, TEACHER_EMAILS: 'different@example.com' }), null);
  assert.equal(await readSession(request, { ...env, TEACHER_EMAILS: '' }), null);
});
test('repeated invalid student code guesses receive a server-side lockout', async () => {
  const { env } = await studentEnv();
  for (let i = 0; i < 10; i++) {
    const login = await challenge(env);
    await assert.rejects(() => studentLogin(post('/api/auth/student', { accessCode: 'BAD000000000', csrfToken: login.body.csrfToken }, login.cookie), env), isStatus(401));
  }
  const login = await challenge(env);
  await assert.rejects(() => studentLogin(post('/api/auth/student', { accessCode: 'BAD000000000', csrfToken: login.body.csrfToken }, login.cookie), env), isStatus(429));
});
test('streamed oversized JSON is cut off and private errors are not returned to browser', async () => {
  await assert.rejects(() => readJson(post('/api/auth/student', { text: 'x'.repeat(100) }), 40), isStatus(413));
  const response = jsonError(new Error('secret-value-should-not-appear'));
  assert.equal(response.status, 500); assert.doesNotMatch(await response.text(), /secret-value/);
});
