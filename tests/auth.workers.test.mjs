import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Miniflare } from 'miniflare';
import ts from 'typescript';

const source = await readFile(new URL('../lib/auth.ts', import.meta.url), 'utf8');
// Only the test fetch handler is a Worker entrypoint; auth's named exports stay
// ordinary module declarations inside this in-memory test bundle.
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText.replace(/^export\s+/gm, '');
const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...await crypto.subtle.exportKey('jwk', pair.publicKey), kid: 'workers-test-key', alg: 'RS256', use: 'sig' };
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const input = b64({ alg: 'RS256', typ: 'JWT', kid: jwk.kid }) + '.' + b64({ sub: 'workers-test-user', email: 'test@example.invalid', email_verified: true, iss: 'https://accounts.google.com', aud: 'workers-test-client', nonce: 'workers-test-nonce', iat: now, exp: now + 3600 });
const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(input));
const fixture = { token: input + '.' + Buffer.from(signature).toString('base64url'), jwk };

test('real Workers Request construction supports the verifier fetch policy and redirects stay rejected', async () => {
  const mf = new Miniflare({ modules: true, compatibilityDate: '2026-05-15', script: compiled + `
    export default { async fetch(request) {
      const fixture = await request.json(); let calls = 0;
      try {
        const identity = await verifyGoogleIdToken(fixture.token, {
          clientId: 'workers-test-client', nonce: 'workers-test-nonce',
          fetcher: async (input, init) => {
            calls++;
            // This is the actual workerd Request constructor. The previous
            // redirect:'error' implementation throws before any network I/O.
            const outgoing = new Request(input, init);
            if (outgoing.redirect !== 'manual') throw new Error('Unexpected redirect policy');
            return fixture.redirect
              ? new Response(null, {status:302,headers:{Location:'https://unused.example.invalid/keys'}})
              : Response.json({keys:[fixture.jwk]});
          }
        });
        return Response.json({ok:true,sub:identity.sub,calls});
      } catch (error) { return Response.json({ok:false,status:error.status||500,calls}); }
    }};
  ` });
  try {
    const accepted = await mf.dispatchFetch('http://auth.unit.test/', { method: 'POST', body: JSON.stringify(fixture) });
    assert.deepEqual(await accepted.json(), { ok: true, sub: 'workers-test-user', calls: 1 });
    const redirected = await mf.dispatchFetch('http://auth.unit.test/', { method: 'POST', body: JSON.stringify({ ...fixture, redirect: true }) });
    assert.deepEqual(await redirected.json(), { ok: false, status: 503, calls: 1 });
  } finally { await mf.dispose(); }
});
