import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';

const execute = promisify(execFile);
const valid = () => ({
  workerName: 'classgyeol-test-worker', databaseName: 'classgyeol-test-records',
  databaseId: '12345678-1234-4234-8234-123456789abc', bucketName: 'classgyeol-test-backups',
  teacherEmail: 'teacher@example.invalid', origin: 'https://classgyeol-test.example.workers.dev',
  googleClientId: '123456789012-fixtureonly.apps.googleusercontent.com', teacherSignupMode: 'open',
});
async function fixture(t, changes = {}, omit = []) {
  const root = await mkdtemp(path.join(tmpdir(), 'classgyeol-config-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await Promise.all(['scripts', 'deployment', 'dist/server', 'dist/client', 'drizzle'].map(dir => mkdir(path.join(root, dir), { recursive: true })));
  const settings = { ...valid(), ...changes }; for (const key of omit) delete settings[key];
  await copyFile(new URL('../scripts/prepare-cloudflare.mjs', import.meta.url), path.join(root, 'scripts/prepare-cloudflare.mjs'));
  await writeFile(path.join(root, 'deployment/settings.json'), JSON.stringify(settings));
  const build = { compatibility_date: '2026-05-15', compatibility_flags: ['nodejs_compat'], rules: [{ type: 'ESModule', globs: ['**/*.js', '**/*.mjs'] }] };
  await writeFile(path.join(root, 'dist/server/wrangler.json'), JSON.stringify(build));
  const configPath = path.join(root, 'deployment/wrangler.json');
  return { root, settings, build, configPath,
    async run(...args) {
      try { return { ok: true, ...await execute(process.execPath, [path.join(root, 'scripts/prepare-cloudflare.mjs'), ...args], { cwd: tmpdir() }) }; }
      catch (error) { return { ok: false, stdout: error.stdout, stderr: error.stderr, code: error.code }; }
    },
    async config() { return JSON.parse(await readFile(configPath, 'utf8')); },
  };
}

test('normal preparation uses real supplied fields, build settings and deployment-relative paths', async t => {
  const f = await fixture(t), result = await f.run();
  assert.equal(result.ok, true, result.stderr);
  const config = await f.config();
  assert.equal(config.workers_dev, true); assert.equal(config.preview_urls, false); assert.equal(config.no_bundle, true);
  assert.equal(config.vars.GOOGLE_CLIENT_ID, f.settings.googleClientId);
  assert.equal(config.vars.APP_ORIGIN, f.settings.origin);
  assert.equal(config.vars.TEACHER_SIGNUP_MODE, 'open');
  assert.equal(config.vars.BACKUP_MODE, 'r2'); assert.equal(config.vars.BACKUP_RETENTION_DAYS, '30');
  assert.equal(config.vars.AI_STUDENT_ENABLED, 'false'); assert.equal(config.vars.AI_GLOBAL_DAILY_LIMIT, '2000');
  assert.deepEqual(config.triggers,{crons:["0 15 * * *"]});
  assert.deepEqual(config.compatibility_flags, f.build.compatibility_flags); assert.deepEqual(config.rules, f.build.rules);
  assert.equal(path.resolve(path.dirname(f.configPath), config.main), path.join(f.root, 'dist/server/index.js'));
  assert.equal(path.resolve(path.dirname(f.configPath), config.assets.directory), path.join(f.root, 'dist/client'));
  assert.equal(path.resolve(path.dirname(f.configPath), config.d1_databases[0].migrations_dir), path.join(f.root, 'drizzle'));
  assert.equal(config.d1_databases[0].database_id, f.settings.databaseId); assert.equal(config.r2_buckets[0].binding, 'BUCKET');
});

test('bootstrap omits absent Google ID and origin rather than inventing placeholder values', async t => {
  for (const absent of ['omitted', 'empty']) {
    const f = absent === 'omitted' ? await fixture(t, {}, ['origin', 'googleClientId']) : await fixture(t, { origin: '', googleClientId: '' });
    const result = await f.run('--bootstrap'); assert.equal(result.ok, true, result.stderr);
    const config = await f.config();
    assert.ok(!Object.hasOwn(config.vars, 'GOOGLE_CLIENT_ID'));
    assert.ok(!Object.hasOwn(config.vars, 'APP_ORIGIN'));
    assert.doesNotMatch(JSON.stringify(config), /fixtureonly|placeholder|00000000-0000/);
    assert.match(result.stdout, /교사 로그인은 열리지 않습니다/);
    assert.equal(config.d1_databases[0].database_id, f.settings.databaseId);
  }
});

test('normal preparation requires both fields and validation failure preserves an existing config', async t => {
  for (const omit of [['origin'], ['googleClientId'], ['origin', 'googleClientId']]) {
    const f = await fixture(t, {}, omit), previous = '{"existing":"do not replace"}\n';
    await writeFile(f.configPath, previous);
    const result = await f.run(); assert.equal(result.ok, false); assert.match(result.stderr, /--bootstrap/);
    assert.equal(await readFile(f.configPath, 'utf8'), previous);
  }
});

test('bootstrap still rejects a provided invalid origin or Google ID', async t => {
  for (const changes of [{ origin: 'http://example.com' }, { origin: 'https://example.com/classgyeol/' }, { origin: 'https://example.com/' }, { origin: null }, { googleClientId: 'placeholder' }, { googleClientId: ' ' }, { googleClientId: null }]) {
    const f = await fixture(t, changes), result = await f.run('--bootstrap');
    assert.equal(result.ok, false, JSON.stringify(changes));
    await assert.rejects(readFile(f.configPath, 'utf8'), { code: 'ENOENT' });
  }
});

test('bootstrap validates names, real database UUID, signup mode and spending limit', async t => {
  for (const changes of [{ workerName: 'invalid worker' }, { workerName: undefined }, { bucketName: 'Invalid Bucket' }, { databaseId: 'placeholder' }, { databaseId: '00000000-0000-4000-8000-000000000000' }, { databaseId: '00000000-0000-0000-0000-000000000000' }, { teacherSignupMode: 'anyone' }, { aiGlobalDailyLimit: 0 }]) {
    const f = await fixture(t, changes, ['origin', 'googleClientId']), result = await f.run('--bootstrap');
    assert.equal(result.ok, false, JSON.stringify(changes));
    await assert.rejects(readFile(f.configPath, 'utf8'), { code: 'ENOENT' });
  }
});

test('bootstrap retains any valid supplied value and rejects unsupported CLI flags', async t => {
  const idOnly = await fixture(t, {}, ['origin']); assert.equal((await idOnly.run('--bootstrap')).ok, true);
  assert.equal((await idOnly.config()).vars.GOOGLE_CLIENT_ID, idOnly.settings.googleClientId);
  assert.ok(!Object.hasOwn((await idOnly.config()).vars, 'APP_ORIGIN'));
  const originOnly = await fixture(t, {}, ['googleClientId']); assert.equal((await originOnly.run('--bootstrap')).ok, true);
  assert.equal((await originOnly.config()).vars.APP_ORIGIN, originOnly.settings.origin);
  assert.ok(!Object.hasOwn((await originOnly.config()).vars, 'GOOGLE_CLIENT_ID'));
  const unknown = await fixture(t); assert.equal((await unknown.run('--bootstrap=true')).ok, false);
  await assert.rejects(readFile(unknown.configPath, 'utf8'), { code: 'ENOENT' });
});

test('D1 Time Travel needs no bucket or R2 binding and keeps bootstrap login closed', async t => {
  const f = await fixture(t, { backupMode: 'd1-time-travel' }, ['bucketName', 'origin', 'googleClientId']);
  const result = await f.run('--bootstrap'); assert.equal(result.ok, true, result.stderr);
  const config = await f.config();
  assert.ok(!Object.hasOwn(config, 'r2_buckets'));
  assert.equal(config.vars.BACKUP_MODE, 'd1-time-travel'); assert.equal(config.vars.BACKUP_RETENTION_DAYS, '7');
  assert.equal(config.d1_databases[0].binding, 'DB');
  assert.ok(!Object.hasOwn(config.vars, 'GOOGLE_CLIENT_ID'));
  assert.ok(!Object.hasOwn(config, 'limits')); assert.ok(!Object.hasOwn(config, 'usage_model'));
  assert.ok(!Object.hasOwn(config, 'cpu_ms'));
});

test('D1 Time Travel normal preparation retains Google configuration without any R2 setting', async t => {
  const f = await fixture(t, { backupMode: 'd1-time-travel', bucketName: 'unused bucket field' });
  assert.equal((await f.run()).ok, true);
  const config = await f.config();
  assert.equal(config.vars.GOOGLE_CLIENT_ID, f.settings.googleClientId);
  assert.equal(config.vars.APP_ORIGIN, f.settings.origin);
  assert.ok(!JSON.stringify(config).includes('unused bucket field'));
  assert.ok(!Object.hasOwn(config, 'r2_buckets'));
});

test('an explicit R2 mode keeps its bucket requirement, while unknown backup modes are rejected', async t => {
  const r2 = await fixture(t, { backupMode: 'r2' });
  assert.equal((await r2.run()).ok, true); assert.equal((await r2.config()).r2_buckets[0].bucket_name, r2.settings.bucketName);
  const missing = await fixture(t, { backupMode: 'r2' }, ['bucketName']);
  assert.equal((await missing.run('--bootstrap')).ok, false);
  for (const backupMode of ['free', '', 'R2', false, 7, null]) {
    const f = await fixture(t, { backupMode }, ['bucketName']);
    assert.equal((await f.run('--bootstrap')).ok, false, String(backupMode));
    await assert.rejects(readFile(f.configPath, 'utf8'), { code: 'ENOENT' });
  }
});

test('the new deployment example explicitly chooses D1-only bootstrap and leaves paid AI unconfigured', async () => {
  const example = JSON.parse(await readFile(new URL('../deployment/settings.example.json', import.meta.url), 'utf8'));
  assert.equal(example.backupMode, 'd1-time-travel');
  assert.ok(!Object.hasOwn(example, 'bucketName'));
  assert.equal(example.googleClientId, ''); assert.equal(example.origin, '');
  assert.equal(example.studentAiEnabled, false);
  assert.ok(!Object.keys(example).some(key => /api.?key|secret|billing|subscription/i.test(key)));
});
