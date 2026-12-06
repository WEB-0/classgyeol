/** Google teacher identity and opaque, server-side classroom sessions. */
export interface AuthEnv {
  DB: D1Database;
  GOOGLE_CLIENT_ID?: string;
  TEACHER_EMAILS?: string;
  TEACHER_SIGNUP_MODE?: string;
}

export type AuthRole = "teacher" | "student";
export interface AuthUser {
  role: AuthRole;
  id: string;
  name: string;
  email?: string;
  studentId?: string;
  classroomId?: string;
  seat?: number;
}
export interface Session {
  idHash: string;
  role: AuthRole;
  teacherId: string | null;
  studentId: string | null;
  classroomId: string | null;
  studentCodeVersion: number | null;
  expiresAt: number;
  csrfToken: string;
  createdAt: number;
  user: AuthUser;
}
interface SessionRow extends Omit<Session, "user"> {}
interface GoogleIdentity {
  sub: string;
  email: string;
  name: string;
}
interface TeacherRow extends Omit<GoogleIdentity, "sub"> {
  id: string;
  status: string;
  registrationType: string;
  registeredAt: number | null;
  consentVersion: string | null;
}
export const ACCOUNT_CONSENT_VERSION = "2026-11-22";
export class AuthError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
    this.name = "AuthError";
  }
}

const GOOGLE_JWKS = "https://www.googleapis.com/oauth2/v3/certs";
const encoder = new TextEncoder();
let cachedKeys: { keys: JsonWebKeyWithKid[]; expiresAt: number } | undefined;
interface JsonWebKeyWithKid extends JsonWebKey { kid?: string }

export async function getAuthEnv(): Promise<AuthEnv> {
  const { env } = await import("cloudflare:workers");
  const result = env as unknown as AuthEnv;
  if (!result.DB) throw new AuthError(503, "서버 저장소를 연결하는 중입니다. 잠시 뒤 다시 시도해 주세요.");
  return result;
}

export function jsonResponse(value: unknown, status = 200, headers: HeadersInit = {}): Response {
  const output = new Headers(headers);
  output.set("Content-Type", "application/json; charset=utf-8");
  output.set("Cache-Control", "no-store, private");
  output.set("Pragma", "no-cache");
  output.set("Vary", "Cookie");
  output.set("X-Content-Type-Options", "nosniff");
  return new Response(JSON.stringify(value), { status, headers: output });
}

export function jsonError(error: unknown): Response {
  if (error instanceof AuthError) return jsonResponse({ error: error.message, ...(error.code ? { code: error.code } : {}) }, error.status);
  // Provider responses, credentials and database details must never reach the browser.
  console.error("Auth request failed:", error instanceof Error ? error.name : "UnknownError");
  return jsonResponse({ error: "요청을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요." }, 500);
}

export function teacherEmails(env: AuthEnv): Set<string> {
  return new Set((env.TEACHER_EMAILS || "").split(/[\s,;]+/).map(v => v.trim().toLowerCase()).filter(Boolean));
}
function signupEnabled(env: AuthEnv): boolean { return env.TEACHER_SIGNUP_MODE === "open"; }
function teacherAllowed(teacher: TeacherRow, env: AuthEnv, email = teacher.email): boolean {
  return teacher.status === "active" && (teacher.registrationType === "self_signup"
    || teacher.registrationType === "allowlist" && teacherEmails(env).has(email.toLowerCase()));
}
function teacherById(env: AuthEnv, id: string): Promise<TeacherRow | null> {
  return env.DB.prepare('SELECT id, email, name, status, registrationType, registeredAt, consentVersion FROM teachers WHERE id = ?')
    .bind(id).first<TeacherRow>();
}
async function classroomOwnerAllowed(env: AuthEnv, classroomId: string): Promise<boolean> {
  const teacher = await env.DB.prepare('SELECT t.id, t.email, t.name, t.status, t.registrationType, t.registeredAt, t.consentVersion FROM classrooms c JOIN teachers t ON t.id = c.teacherId WHERE c.id = ?')
    .bind(classroomId).first<TeacherRow>();
  return !!teacher && teacherAllowed(teacher, env);
}
function membershipError(): AuthError {
  return new AuthError(403, "이 교사 계정으로는 현재 접속할 수 없습니다. 운영자에게 문의해 주세요.");
}
function identityConflict(error: unknown): never {
  if (/UNIQUE constraint failed: teachers\.(?:email|id)|SQLITE_CONSTRAINT_(?:UNIQUE|PRIMARYKEY)/i.test(String(error))) {
    throw new AuthError(409, "기존 계정과 구글 계정 정보를 확인해야 합니다. 운영자에게 문의해 주세요.", "ACCOUNT_CONFLICT");
  }
  throw error;
}

function randomToken(bytes = 32): string {
  const value = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function hashToken(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function equalToken(a: string, b: string): boolean {
  const left = encoder.encode(a), right = encoder.encode(b);
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
  return difference === 0;
}

function isLoopback(request: Request): boolean {
  return ["localhost", "127.0.0.1", "[::1]", "::1"].includes(new URL(request.url).hostname);
}
function cookieName(request: Request, purpose: "session" | "login"): string {
  return `${isLoopback(request) ? "" : "__Host-"}cg_${purpose}`;
}
function cookie(request: Request, purpose: "session" | "login", value: string, maxAge: number): string {
  return `${cookieName(request, purpose)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isLoopback(request) ? "" : "; Secure"}`;
}
function readCookie(request: Request, purpose: "session" | "login"): string {
  const name = cookieName(request, purpose);
  const parts = (request.headers.get("Cookie") || "").split(";").map(v => v.trim().split("="));
  return parts.find(([key]) => key === name)?.slice(1).join("=") || "";
}

export function assertSameOrigin(request: Request): void {
  const expected = new URL(request.url).origin;
  if (request.headers.get("Origin") !== expected) throw new AuthError(403, "이 사이트에서 시작한 요청만 처리합니다.");
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite && !["same-origin", "none"].includes(fetchSite)) throw new AuthError(403, "다른 사이트에서 보낸 요청은 처리하지 않습니다.");
}

export function assertMutation(request: Request, session: Session): void {
  assertSameOrigin(request);
  const token = request.headers.get("X-CSRF-Token") || "";
  if (!token || !equalToken(token, session.csrfToken)) throw new AuthError(403, "접속 확인 정보가 만료됐습니다. 새로고침해 주세요.");
}

export async function readJson(request: Request, maximum = 20_000): Promise<Record<string, unknown>> {
  if (!(request.headers.get("Content-Type") || "").toLowerCase().startsWith("application/json")) {
    throw new AuthError(415, "JSON 형식으로 요청해 주세요.");
  }
  const size = Number(request.headers.get("Content-Length") || 0);
  if (size > maximum) throw new AuthError(413, "요청 내용이 너무 큽니다.");
  const chunks: Uint8Array[] = []; let total = 0;
  const reader = request.body?.getReader();
  if (reader) {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximum) { await reader.cancel(); throw new AuthError(413, "요청 내용이 너무 큽니다."); }
      chunks.push(value);
    }
  }
  const buffer = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const value = JSON.parse(new TextDecoder().decode(buffer));
    if (!value || Array.isArray(value) || typeof value !== "object") throw new Error("NotObject");
    return value;
  } catch { throw new AuthError(400, "요청 내용을 확인해 주세요."); }
}

export async function createAuthConfig(request: Request, providedEnv?: AuthEnv): Promise<Response> {
  const env = providedEnv || await getAuthEnv();
  const now = Date.now(), challenge = randomToken(), nonce = randomToken();
  const ip = request.headers.get("CF-Connecting-IP") || "local-preview";
  await recordAttempt(env, `login-challenge:${await hashToken(ip)}`, 600, now);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM authChallenges WHERE expiresAt < ?').bind(now),
    env.DB.prepare('INSERT INTO authChallenges (idHash, nonce, expiresAt) VALUES (?, ?, ?)').bind(await hashToken(challenge), nonce, now + 5 * 60_000),
  ]);
  const allowed = teacherEmails(env);
  return jsonResponse({
    googleClientId: env.GOOGLE_CLIENT_ID || "",
    // Existing self-signup accounts may still log in after new registrations close.
    googleReady: Boolean(env.GOOGLE_CLIENT_ID?.trim()),
    teacherConfigured: allowed.size > 0 || signupEnabled(env),
    signupEnabled: signupEnabled(env),
    consentVersion: ACCOUNT_CONSENT_VERSION,
    nonce,
    csrfToken: await hashToken(`login-csrf:${challenge}`),
  }, 200, { "Set-Cookie": cookie(request, "login", challenge, 300) });
}

async function consumeChallenge(request: Request, body: Record<string, unknown>, env: AuthEnv): Promise<string> {
  assertSameOrigin(request);
  const challenge = readCookie(request, "login");
  const token = typeof body.csrfToken === "string" ? body.csrfToken : "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge) || !token || !equalToken(token, await hashToken(`login-csrf:${challenge}`))) {
    throw new AuthError(403, "로그인 화면을 새로고침한 뒤 다시 접속해 주세요.");
  }
  // DELETE RETURNING consumes the challenge atomically: a replay cannot create another session.
  const row = await env.DB.prepare('DELETE FROM authChallenges WHERE idHash = ? AND expiresAt > ? RETURNING nonce')
    .bind(await hashToken(challenge), Date.now()).first<{ nonce: string }>();
  if (!row) throw new AuthError(403, "로그인 확인 시간이 지났습니다. 다시 시도해 주세요.");
  return row.nonce;
}

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new AuthError(401, "구글 로그인 정보를 확인하지 못했습니다.");
  try {
    const input = value.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = atob(input + "=".repeat((4 - input.length % 4) % 4));
    return Uint8Array.from(decoded, char => char.charCodeAt(0));
  } catch { throw new AuthError(401, "구글 로그인 정보를 확인하지 못했습니다."); }
}
function decodeJwtPart(value: string): Record<string, unknown> {
  try {
    const result = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(decodeBase64Url(value)));
    if (!result || Array.isArray(result) || typeof result !== "object") throw new Error("InvalidPart");
    return result;
  } catch { throw new AuthError(401, "구글 로그인 정보를 확인하지 못했습니다."); }
}

async function googleKeys(fetcher: typeof fetch, now: number, force = false): Promise<JsonWebKeyWithKid[]> {
  const useCache = fetcher === fetch;
  if (useCache && !force && cachedKeys && cachedKeys.expiresAt > now) return cachedKeys.keys;
  let response: Response;
  try { response = await fetcher(GOOGLE_JWKS, { signal: AbortSignal.timeout(8_000), redirect: "manual" }); }
  catch { throw new AuthError(503, "구글 로그인 확인에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요."); }
  if (!response.ok) throw new AuthError(503, "구글 로그인 확인이 지연되고 있습니다.");
  const result = await response.json() as { keys?: JsonWebKeyWithKid[] };
  const keys = (result.keys || []).filter(key => key.kty === "RSA" && key.n && key.e && key.kid && (!key.alg || key.alg === "RS256") && (!key.use || key.use === "sig"));
  if (!keys.length) throw new AuthError(503, "구글 로그인 확인 정보를 불러오지 못했습니다.");
  const seconds = Math.max(60, Math.min(86_400, Number(/max-age=(\d+)/i.exec(response.headers.get("Cache-Control") || "")?.[1] || 3600)));
  if (useCache) cachedKeys = { keys, expiresAt: now + seconds * 1_000 };
  return keys;
}

/** Pure verifier options support generated-key unit tests, never a request-controlled bypass. */
export async function verifyGoogleIdToken(token: string, options: { clientId: string; nonce: string; now?: number; fetcher?: typeof fetch }): Promise<GoogleIdentity> {
  if (!options.clientId) throw new AuthError(503, "구글 로그인 연결 설정이 필요합니다.");
  if (typeof token !== "string" || token.length > 16_000) throw new AuthError(401, "구글 로그인 정보를 확인하지 못했습니다.");
  const parts = token.split(".");
  if (parts.length !== 3) throw new AuthError(401, "구글 로그인 정보를 확인하지 못했습니다.");
  const header = decodeJwtPart(parts[0]), claims = decodeJwtPart(parts[1]);
  if (header.alg !== "RS256" || typeof header.kid !== "string" || header.kid.length > 200 || header.crit || (header.typ && header.typ !== "JWT")) {
    throw new AuthError(401, "구글 로그인 서명을 확인하지 못했습니다.");
  }
  const now = options.now ?? Date.now(), fetcher = options.fetcher || fetch;
  let keys = await googleKeys(fetcher, now);
  let jwk = keys.find(key => key.kid === header.kid);
  if (!jwk) { keys = await googleKeys(fetcher, now, true); jwk = keys.find(key => key.kid === header.kid); }
  if (!jwk) throw new AuthError(401, "구글 로그인 서명을 확인하지 못했습니다.");
  let verified = false;
  try {
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    verified = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, decodeBase64Url(parts[2]), encoder.encode(`${parts[0]}.${parts[1]}`));
  } catch { throw new AuthError(401, "구글 로그인 서명을 확인하지 못했습니다."); }
  if (!verified) throw new AuthError(401, "구글 로그인 서명을 확인하지 못했습니다.");
  const seconds = Math.floor(now / 1_000);
  const audience = claims.aud === options.clientId || Array.isArray(claims.aud) && claims.aud.includes(options.clientId);
  if (!audience || (claims.azp !== undefined && claims.azp !== options.clientId)
      || (Array.isArray(claims.aud) && claims.aud.length > 1 && claims.azp !== options.clientId)
      || !["https://accounts.google.com", "accounts.google.com"].includes(String(claims.iss))) {
    throw new AuthError(401, "이 웹앱의 구글 로그인 정보가 아닙니다.");
  }
  if (!Number.isInteger(claims.exp) || Number(claims.exp) <= seconds || !Number.isInteger(claims.iat) || Number(claims.iat) > seconds + 60 || Number(claims.iat) < seconds - 86_400 || (typeof claims.nbf === "number" && claims.nbf > seconds + 60)) {
    throw new AuthError(401, "구글 로그인 시간이 만료됐습니다. 다시 로그인해 주세요.");
  }
  if (typeof claims.nonce !== "string" || !equalToken(claims.nonce, options.nonce) || claims.email_verified !== true || typeof claims.sub !== "string" || !/^[A-Za-z0-9:_-]{1,255}$/.test(claims.sub) || typeof claims.email !== "string" || claims.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(claims.email)) {
    throw new AuthError(401, "구글 계정과 로그인 요청을 확인하지 못했습니다.");
  }
  return { sub: claims.sub, email: claims.email.toLowerCase(), name: typeof claims.name === "string" ? claims.name.slice(0, 100) : claims.email.split("@")[0] };
}

export async function readSession(request: Request, providedEnv?: AuthEnv): Promise<Session | null> {
  const token = readCookie(request, "session");
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const env = providedEnv || await getAuthEnv();
  const row = await env.DB.prepare('SELECT * FROM sessions WHERE idHash = ?').bind(await hashToken(token)).first<SessionRow>();
  if (!row || row.expiresAt <= Date.now()) return null;
  if (row.role === "teacher" && row.teacherId) {
    const teacher = await teacherById(env, row.teacherId);
    if (!teacher || !teacherAllowed(teacher, env)) return null;
    return { ...row, user: { role: "teacher", id: teacher.id, email: teacher.email, name: teacher.name } };
  }
  if (row.role === "student" && row.studentId && row.classroomId) {
    const student = await env.DB.prepare('SELECT id, classroomId, seat, name, codeVersion, active FROM students WHERE id = ?').bind(row.studentId).first<{ id: string; classroomId: string; seat: number; name: string; codeVersion: number; active: number }>();
    if (!student || !student.active || student.classroomId !== row.classroomId || student.codeVersion !== row.studentCodeVersion
      || !await classroomOwnerAllowed(env, row.classroomId)) return null;
    return { ...row, user: { role: "student", id: student.id, studentId: student.id, classroomId: student.classroomId, seat: student.seat, name: student.name } };
  }
  return null;
}

export async function requireSession(request: Request, env?: AuthEnv): Promise<Session> {
  const session = await readSession(request, env);
  if (!session) throw new AuthError(401, "먼저 로그인해 주세요.");
  return session;
}
export async function requireTeacher(request: Request, env?: AuthEnv): Promise<Session> {
  const session = await requireSession(request, env);
  if (session.role !== "teacher") throw new AuthError(403, "담당 선생님만 사용할 수 있습니다.");
  return session;
}

export async function issueSession(request: Request, identity: { role: AuthRole; teacherId?: string; studentId?: string; classroomId?: string; studentCodeVersion?: number }, providedEnv?: AuthEnv): Promise<{ session: Session; cookie: string }> {
  const env = providedEnv || await getAuthEnv(), now = Date.now();
  const token = randomToken(), idHash = await hashToken(token), csrfToken = randomToken();
  const maxAge = identity.role === "teacher" ? 8 * 60 * 60 : 12 * 60 * 60;
  const previous = readCookie(request, "session");
  const queries = [env.DB.prepare('DELETE FROM sessions WHERE expiresAt < ?').bind(now)];
  if (previous) queries.push(env.DB.prepare('DELETE FROM sessions WHERE idHash = ?').bind(await hashToken(previous)));
  queries.push(env.DB.prepare('INSERT INTO sessions (idHash, role, teacherId, studentId, classroomId, studentCodeVersion, expiresAt, csrfToken, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(idHash, identity.role, identity.teacherId || null, identity.studentId || null, identity.classroomId || null, identity.studentCodeVersion ?? null, now + maxAge * 1000, csrfToken, now));
  await env.DB.batch(queries);
  const headers = new Headers(request.headers); headers.set("Cookie", `${cookieName(request, "session")}=${token}`);
  const session = await readSession(new Request(request.url, { headers }), env);
  if (!session) {
    await env.DB.prepare('DELETE FROM sessions WHERE idHash = ?').bind(idHash).run();
    throw new AuthError(401, "접속 정보가 변경됐습니다. 다시 로그인해 주세요.");
  }
  return { session, cookie: cookie(request, "session", token, maxAge) };
}

export async function clearSession(request: Request, providedEnv?: AuthEnv): Promise<string> {
  const token = readCookie(request, "session");
  if (token) {
    const env = providedEnv || await getAuthEnv();
    await env.DB.prepare('DELETE FROM sessions WHERE idHash = ?').bind(await hashToken(token)).run();
  }
  return cookie(request, "session", "", 0);
}

function sessionPayload(session: Session) {
  return { authenticated: true, user: session.user, csrfToken: session.csrfToken };
}

export async function googleLogin(request: Request, providedEnv?: AuthEnv): Promise<Response> {
  const env = providedEnv || await getAuthEnv();
  if (!env.GOOGLE_CLIENT_ID?.trim()) throw new AuthError(503, "교사용 구글 로그인 연결 설정이 필요합니다.");
  const body = await readJson(request);
  const nonce = await consumeChallenge(request, body, env);
  const ip = request.headers.get("CF-Connecting-IP") || "local-preview";
  await recordAttempt(env, `google-login:${await hashToken(ip)}`, 30, Date.now());
  if (typeof body.credential !== "string") throw new AuthError(400, "구글 로그인 정보를 확인해 주세요.");
  const identity = await verifyGoogleIdToken(body.credential, { clientId: env.GOOGLE_CLIENT_ID.trim(), nonce });
  let teacher = await teacherById(env, identity.sub);
  if (!teacher) {
    const invited = teacherEmails(env).has(identity.email);
    if (!invited) {
      if (!signupEnabled(env)) throw membershipError();
      if (body.intent !== "signup") throw new AuthError(409, "처음 사용하는 구글 계정입니다. 교사 회원가입 안내를 확인해 주세요.", "SIGNUP_REQUIRED");
      if (body.acceptAccountCreation !== true || body.consentVersion !== ACCOUNT_CONSENT_VERSION) {
        throw new AuthError(400, "교사 계정 생성 안내를 확인하고 동의한 뒤 가입해 주세요.", "CONSENT_REQUIRED");
      }
    }
    const now = Date.now();
    try {
      // The immutable Google subject is the only conflict target. Never merge users by email.
      // A simultaneous first signup can win; reread its current status before issuing a session.
      await env.DB.prepare('INSERT INTO teachers (id, email, name, createdAt, status, registrationType, registeredAt, consentVersion) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING')
        .bind(identity.sub, identity.email, identity.name, now, "active", invited ? "allowlist" : "self_signup", invited ? null : now, invited ? null : ACCOUNT_CONSENT_VERSION).run();
    } catch (error) { identityConflict(error); }
    teacher = await teacherById(env, identity.sub);
  }
  if (!teacher || !teacherAllowed(teacher, env, identity.email)) throw membershipError();
  try {
    // Login only refreshes verified profile fields; it cannot reactivate or promote an account.
    await env.DB.prepare('UPDATE teachers SET email = ?, name = ? WHERE id = ? AND status = ?')
      .bind(identity.email, identity.name, identity.sub, "active").run();
  } catch (error) { identityConflict(error); }
  const issued = await issueSession(request, { role: "teacher", teacherId: identity.sub }, env);
  const headers = new Headers(); headers.append("Set-Cookie", issued.cookie); headers.append("Set-Cookie", cookie(request, "login", "", 0));
  return jsonResponse(sessionPayload(issued.session), 200, headers);
}

export function normalizeAccessCode(value: string): string { return value.toUpperCase().replace(/[\s-]/g, ""); }
async function attemptKeys(request: Request, code: string): Promise<string[]> {
  // Cloudflare overwrites CF-Connecting-IP. A missing local preview IP shares a conservative bucket.
  const ip = request.headers.get("CF-Connecting-IP") || "local-preview";
  return [`student-ip:${await hashToken(ip)}`, `student-code:${await hashToken(code)}`];
}
async function recordAttempt(env: AuthEnv, key: string, limit: number, now: number): Promise<void> {
  const windowStart = now - 15 * 60_000;
  const result = await env.DB.prepare(`INSERT INTO loginAttempts (key, count, windowStart, blockedUntil) VALUES (?, 1, ?, 0)
    ON CONFLICT(key) DO UPDATE SET
    count = CASE WHEN loginAttempts.windowStart < ? THEN 1 ELSE loginAttempts.count + 1 END,
    blockedUntil = CASE WHEN loginAttempts.blockedUntil > ? THEN loginAttempts.blockedUntil
      WHEN loginAttempts.windowStart >= ? AND loginAttempts.count + 1 > ? THEN ? ELSE 0 END,
    windowStart = CASE WHEN loginAttempts.windowStart < ? THEN ? ELSE loginAttempts.windowStart END
    RETURNING count, blockedUntil`).bind(key, now, windowStart, now, windowStart, limit, now + 15 * 60_000, windowStart, now)
    .first<{ count: number; blockedUntil: number }>();
  if (result && result.blockedUntil > now) throw new AuthError(429, "접속 시도가 많습니다. 15분 뒤 다시 시도하거나 선생님께 문의해 주세요.");
}

export async function studentLogin(request: Request, providedEnv?: AuthEnv): Promise<Response> {
  const env = providedEnv || await getAuthEnv(), body = await readJson(request, 4_000);
  await consumeChallenge(request, body, env);
  const code = normalizeAccessCode(typeof body.accessCode === "string" ? body.accessCode : "");
  const keys = await attemptKeys(request, code.slice(0, 100)), now = Date.now();
  // Count attempts before lookup. Per-IP allowance supports a whole class behind one school NAT.
  await recordAttempt(env, keys[0], 300, now);
  await recordAttempt(env, keys[1], 10, now);
  if (!/^[A-Z0-9]{12}$/.test(code)) throw new AuthError(401, "개인 접속 코드를 확인해 주세요.");
  const codeHash = await hashToken(code);
  const student = await env.DB.prepare('SELECT id, classroomId, codeVersion FROM students WHERE codeHash = ? AND active = 1').bind(codeHash)
    .first<{ id: string; classroomId: string; codeVersion: number }>();
  if (!student) throw new AuthError(401, "개인 접속 코드를 확인해 주세요.");
  const issued = await issueSession(request, { role: "student", studentId: student.id, classroomId: student.classroomId, studentCodeVersion: student.codeVersion }, env);
  // Successful use must not eventually lock a class out after normal repeated daily sign-ins.
  await env.DB.prepare('DELETE FROM loginAttempts WHERE key = ?').bind(keys[1]).run();
  const headers = new Headers(); headers.append("Set-Cookie", issued.cookie); headers.append("Set-Cookie", cookie(request, "login", "", 0));
  return jsonResponse(sessionPayload(issued.session), 200, headers);
}

export async function sessionResponse(request: Request, env?: AuthEnv): Promise<Response> {
  const session = await readSession(request, env);
  return jsonResponse(session ? sessionPayload(session) : { authenticated: false, user: null, csrfToken: null });
}
export async function logout(request: Request, env?: AuthEnv): Promise<Response> {
  const session = await requireSession(request, env); assertMutation(request, session);
  return jsonResponse({ authenticated: false, user: null, csrfToken: null }, 200, { "Set-Cookie": await clearSession(request, env) });
}
