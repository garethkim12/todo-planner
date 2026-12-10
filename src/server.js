/* =====================================================================
   투두 플래너 동기화 서버 — 실제 처리 코드 (src/worker.js가 이 파일을 불러 쓴다)
   이 파일을 나눈 까닭: Workers의 시작 파일(worker.js)은 default 하나만 내보내야 한다.
   시험(test/)에서 한도 값·오류 처리 함수를 직접 불러 쓰려고 여기에 모았다.

   - 화면 파일(public/ 폴더)은 Cloudflare가 바로 내보낸다. 이 코드는 /api/* 요청만 맡는다.
     (wrangler.jsonc의 assets.run_worker_first = ["/api/*"])
   - 서버에는 기기에서 암호화한 기록만 저장된다. 서버는 연결 코드를 받지 않으므로
     기록 내용을 읽을 수 없다. 서버가 아는 것은 계정 번호, 문서 번호, 수정 시각, 크기뿐이다.
   - 무료 플랜 한도: 요청 하루 10만 번, 요청당 CPU 10ms, D1 하루 읽기 500만 행·쓰기 10만 행,
     D1 데이터베이스 하나 500MB. 아래 LIMITS는 이 한도 안에서 여러 사람이 나눠 쓰도록 정한 값이다.

   API
     GET    /api/health   살아 있는지 확인
     GET    /api/config   화면이 쓸 설정(Turnstile 사이트 키, 한도, 운영자 연락처)
     POST   /api/account  새 계정 만들기  { id, auth, turnstile? }
     DELETE /api/account  내 계정과 서버 기록 모두 지우기 (인증 필요)
     POST   /api/sync     올리기 + 내려받기를 한 번에  { dev, since, push: [{ k, t, bt, d, b }] } (인증 필요)
                          k 문서 번호, t 고친 시각, bt 고치기 전에 본 서버 시각, d 지움(1), b 암호문
   ===================================================================== */

export const VERSION = '1.0.0 (2026-12-10)';

export const LIMITS = {
  bodyBytes: 1024 * 1024,           // 요청 본문 최대 1MB (JSON 해석이 CPU 10ms 안에 끝나도록)
  pushItems: 150,                   // 한 번에 올리는 문서 수
  blobChars: 256 * 1024,            // 문서 하나(암호문 base64) 최대 길이. 몇 년 치 루틴 기록도 들어간다
  accountBytes: 5 * 1024 * 1024,    // 계정 하나의 저장 용량 5MB
  accountDocs: 20000,               // 계정 하나의 문서 수(지움 표시 포함)
  pullRows: 300,                    // 한 번에 내려 주는 문서 수
  pullBytes: 1024 * 1024,           // 한 번에 내려 주는 암호문 크기 합 (응답을 만드는 CPU 시간 줄이기)
  staleBytes: 512 * 1024,           // '서버 것이 더 최신'이라 돌려주는 문서의 크기 합
  newAccountsPerDay: 500,           // 하루 새 계정 수 (Turnstile을 켰을 때)
  newAccountsPerDayNoCheck: 50,     // 하루 새 계정 수 (Turnstile을 아직 안 켰을 때)
  serverBytes: 400 * 1024 * 1024,   // 서버 전체 저장량이 이만큼 넘으면 새 계정을 받지 않는다 (D1 한도 500MB)
  inactiveDays: 365,                // 이 기간 동안 한 번도 동기화하지 않은 계정은 지운다
  purgeRows: 5000,                  // 지운 계정의 문서를 한 번에 지우는 최대 개수 (하루 쓰기 한도 아끼기)
};

const DAY = 86400000;
const ID_RE = /^[A-Za-z0-9_-]{22}$/;      // 계정 번호, 문서 번호: 16바이트를 base64url로 적은 22자
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;   // 인증값: 32바이트를 base64url로 적은 43자
const DEV_RE = /^[A-Za-z0-9_-]{8,32}$/;   // 기기 번호
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;  // 암호문(base64)

// ---- 데이터베이스 모양 (처음 요청 때 한 번 만든다. migrations/0001_init.sql과 같다) ----
// WITHOUT ROWID: 기본 키가 곧 저장 순서라 따로 번호 열을 두지 않는다
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS accounts (
     id TEXT PRIMARY KEY,
     auth TEXT NOT NULL,
     seq INTEGER NOT NULL DEFAULT 0,
     bytes INTEGER NOT NULL DEFAULT 0,
     docs INTEGER NOT NULL DEFAULT 0,
     created INTEGER NOT NULL,
     seen INTEGER NOT NULL
   ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS docs (
     acct TEXT NOT NULL,
     kid TEXT NOT NULL,
     seq INTEGER NOT NULL,
     t INTEGER NOT NULL,
     del INTEGER NOT NULL DEFAULT 0,
     dev TEXT NOT NULL DEFAULT '',
     size INTEGER NOT NULL DEFAULT 0,
     blob TEXT NOT NULL DEFAULT '',
     PRIMARY KEY (acct, kid)
   ) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS docs_by_seq ON docs (acct, seq, dev, size)`,
  `CREATE TABLE IF NOT EXISTS daily (
     day TEXT PRIMARY KEY,
     created INTEGER NOT NULL DEFAULT 0
   ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS trash (
     acct TEXT PRIMARY KEY,
     at INTEGER NOT NULL
   ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS meta (
     k TEXT PRIMARY KEY,
     v INTEGER NOT NULL DEFAULT 0
   ) WITHOUT ROWID`,
];

// 문서 쓰기: ① 새 시각(t)이 서버 것보다 늦고 ② 기기가 고치기 전에 본 시각(bt)이 지금 서버 것과 같을 때만 덮어쓴다.
// ②가 다르면 그 사이 다른 기기가 고친 것이다 → 덮어쓰지 않고 서버 것을 돌려준다(기기가 합친 뒤 다시 올린다)
// seq는 계정마다 늘어나는 번호. 같은 묶음(트랜잭션) 맨 앞에서 seq를 n만큼 올려 두고, 문서마다 하나씩 나눠 준다
const UPSERT = `INSERT INTO docs (acct, kid, seq, t, del, dev, size, blob)
  VALUES (?1, ?2, (SELECT seq FROM accounts WHERE id = ?1) - ?3, ?4, ?5, ?6, ?7, ?8)
  ON CONFLICT (acct, kid) DO UPDATE SET
    seq = excluded.seq, t = excluded.t, del = excluded.del, dev = excluded.dev, size = excluded.size, blob = excluded.blob
  WHERE excluded.t > docs.t AND (?9 IS NULL OR docs.t = ?9)`;

let schemaReady = null;
function ensureSchema(env){
  if (!schemaReady){
    schemaReady = env.DB.batch(SCHEMA.map(s => env.DB.prepare(s))).catch(e => { schemaReady = null; throw e; });
  }
  return schemaReady;
}

// ---- 작은 도구들 ----
export class HttpError extends Error {
  constructor(status, code, message, headers){ super(message); this.status = status; this.code = code; this.headers = headers || {}; }
}
const te = new TextEncoder();

function json(status, body, headers = {}){
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      ...headers,
    },
  });
}
const fail = (status, error, message, headers) => json(status, { ok: false, error, message }, headers);

async function sha256hex(text){
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(text)));
  let s = '';
  for (const b of d) s += b.toString(16).padStart(2, '0');
  return s;
}
// 두 값이 같은지 비교할 때 걸리는 시간이 내용과 상관없게 (인증값 추측 방지)
function sameText(a, b){
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  const x = te.encode(a), y = te.encode(b);
  if (crypto.subtle.timingSafeEqual) return crypto.subtle.timingSafeEqual(x, y);
  let r = 0;
  for (let i = 0; i < x.length; i++) r |= x[i] ^ y[i];
  return r === 0;
}
const ipOf = req => req.headers.get('cf-connecting-ip') || 'local';
const utcDay = ms => new Date(ms).toISOString().slice(0, 10);
const secondsToUtcMidnight = () => Math.max(60, Math.ceil((DAY - (Date.now() % DAY)) / 1000));

async function readJson(req){
  if (!/^application\/json\b/i.test(req.headers.get('content-type') || '')) throw new HttpError(415, 'bad_request', '요청 형식이 올바르지 않아요.');
  const declared = Number(req.headers.get('content-length') || 0);
  if (declared > LIMITS.bodyBytes) throw new HttpError(413, 'too_large', '한 번에 보내는 양이 너무 커요.');
  const text = await req.text();
  if (text.length > LIMITS.bodyBytes) throw new HttpError(413, 'too_large', '한 번에 보내는 양이 너무 커요.');
  let v;
  try { v = JSON.parse(text); } catch (e) { v = null; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'bad_request', '요청 형식이 올바르지 않아요.');
  return v;
}

// 같은 사람(IP)·같은 계정이 너무 자주 부르면 잠시 막는다. 바인딩이 없으면(로컬 시험) 통과
async function allow(limiter, key){
  if (!limiter || typeof limiter.limit !== 'function') return true;
  try { const { success } = await limiter.limit({ key }); return success; } catch (e) { return true; }
}

// "Bearer <계정 번호>.<인증값>" 확인. 서버에는 인증값 자체가 아니라 SHA-256 값만 저장되어 있다
async function authenticate(req, env){
  const m = /^Bearer ([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/.exec(req.headers.get('authorization') || '');
  if (!m) throw new HttpError(401, 'unauthorized', '연결 코드가 맞지 않아요.');
  const [row, hash] = await Promise.all([
    env.DB.prepare('SELECT auth, seq, bytes, docs, seen FROM accounts WHERE id = ?').bind(m[1]).first(),
    sha256hex(m[2]),
  ]);
  if (!row || !sameText(row.auth, hash)) throw new HttpError(401, 'unauthorized', '연결 코드가 맞지 않거나, 서버 기록이 지워졌어요.');
  return { id: m[1], seq: row.seq, bytes: row.bytes, docs: row.docs, seen: row.seen };
}

// Turnstile: 사람이 누른 것인지 Cloudflare에 확인 (자동 가입 막기)
export async function verifyTurnstile(env, req, token){
  if (typeof token !== 'string' || !token || token.length > 4096) return false;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ipOf(req) }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) return false;
    const v = await r.json();
    const host = new URL(req.url).hostname;
    return v.success === true && (!v.hostname || v.hostname === host) && (!v.action || v.action === 'create');
  } catch (e) {
    return false;
  }
}

/* ---------------------------------------------------------------------
   새 계정 만들기. 계정 번호와 인증값은 기기가 연결 코드에서 계산해 보낸다.
   서버는 인증값의 SHA-256만 저장하므로, 데이터베이스가 새어 나가도 인증값을 알 수 없다.
   --------------------------------------------------------------------- */
async function createAccount(req, env){
  if (!await allow(env.RL_CREATE, 'create:' + ipOf(req))) throw new HttpError(429, 'rate_limited', '잠시 뒤 다시 시도해 주세요.', { 'retry-after': '60' });
  const body = await readJson(req);
  if (!ID_RE.test(body.id || '') || !TOKEN_RE.test(body.auth || '')) throw new HttpError(400, 'bad_request', '요청 형식이 올바르지 않아요.');
  const checked = !!env.TURNSTILE_SECRET;
  if (checked && !await verifyTurnstile(env, req, body.turnstile)) throw new HttpError(403, 'turnstile', '사람 확인이 끝나지 않았어요. 다시 시도해 주세요.');
  // 서버 전체 저장량(하루 한 번 셈)이 한도에 가까우면 새 계정을 받지 않는다. 지금 쓰는 사람들의 공간을 지키기 위해서다
  const total = await env.DB.prepare("SELECT v FROM meta WHERE k = 'total_bytes'").first();
  if (total && total.v > LIMITS.serverBytes){
    throw new HttpError(503, 'full', '서버 저장 공간이 거의 찼어요. 지금은 새로 시작할 수 없어요. 기록은 이 기기에 계속 저장돼요.');
  }
  const cap = checked ? Number(env.NEW_ACCOUNTS_PER_DAY || LIMITS.newAccountsPerDay) : LIMITS.newAccountsPerDayNoCheck;
  const now = Date.now(), day = utcDay(now);
  const [, counted] = await env.DB.batch([
    env.DB.prepare('INSERT INTO daily (day, created) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET created = created + 1').bind(day),
    env.DB.prepare('SELECT created FROM daily WHERE day = ?').bind(day),
  ]);
  if ((counted.results[0]?.created || 0) > cap){
    throw new HttpError(503, 'busy', '오늘은 새로 시작한 사람이 많아 더 받을 수 없어요. 내일 다시 시도해 주세요.', { 'retry-after': String(secondsToUtcMidnight()) });
  }
  try {
    await env.DB.prepare('INSERT INTO accounts (id, auth, seq, bytes, docs, created, seen) VALUES (?, ?, 0, 0, 0, ?, ?)')
      .bind(body.id, await sha256hex(body.auth), now, now).run();
  } catch (e) {
    if (/UNIQUE|constraint/i.test(String(e && e.message || e))) throw new HttpError(409, 'exists', '이미 있는 계정이에요.');
    throw e;
  }
  return json(201, { ok: true, now });
}

// 지운 계정의 문서를 최대 limit개 지운다. 다 지웠으면 true
async function purge(env, acct, limit){
  const r = await env.DB.prepare('DELETE FROM docs WHERE acct = ?1 AND kid IN (SELECT kid FROM docs WHERE acct = ?1 LIMIT ?2)').bind(acct, limit).run();
  const n = (r.meta && r.meta.changes) || 0;
  if (n < limit){
    await env.DB.prepare('DELETE FROM trash WHERE acct = ?').bind(acct).run();
    return { done: true, n };
  }
  return { done: false, n };
}

// 계정 지우기: 계정 줄을 지우는 순간부터 아무도 이 계정에 접근할 수 없다.
// 문서가 아주 많으면(3000개 넘게) 나머지는 매일 밤 정리 작업이 이어서 지운다 (하루 쓰기 한도를 한 번에 쓰지 않도록)
async function deleteAccount(req, env){
  const a = await authenticate(req, env);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(a.id),
    env.DB.prepare('INSERT INTO trash (acct, at) VALUES (?, ?) ON CONFLICT (acct) DO NOTHING').bind(a.id, Date.now()),
  ]);
  const p = await purge(env, a.id, 3000);
  return json(200, { ok: true, done: p.done });
}

/* ---------------------------------------------------------------------
   동기화: 기기가 바뀐 문서를 올리고(push), 다른 기기가 바꾼 문서를 받아 간다(pull).
   - 문서마다 시각 t를 비교해 더 늦은 쪽을 남긴다. 기기가 진 문서는 서버 것을 stale로 돌려준다.
   - since는 이 기기가 지난번까지 받은 seq. 그 뒤에 바뀐 것 중 이 기기가 쓰지 않은 것만 내려준다.
   --------------------------------------------------------------------- */
async function sync(req, env){
  const a = await authenticate(req, env);
  if (!await allow(env.RL_SYNC, 'sync:' + a.id)) throw new HttpError(429, 'rate_limited', '잠시 뒤 다시 시도해 주세요.', { 'retry-after': '60' });
  const body = await readJson(req);
  const dev = DEV_RE.test(body.dev || '') ? body.dev : '';
  let since = Number.isSafeInteger(body.since) && body.since >= 0 ? body.since : 0;
  const push = body.push === undefined ? [] : body.push;
  if (!Array.isArray(push)) throw new HttpError(400, 'bad_request', '요청 형식이 올바르지 않아요.');
  if (push.length > LIMITS.pushItems) throw new HttpError(413, 'too_large', '한 번에 보내는 양이 너무 커요.');
  const now = Date.now();

  // 1) 올라온 문서 검사 (같은 문서가 두 번 오면 더 늦은 것만)
  const items = new Map();
  for (const p of push){
    if (!p || typeof p !== 'object' || !ID_RE.test(p.k || '')) throw new HttpError(400, 'bad_request', '요청 형식이 올바르지 않아요.');
    if (!Number.isSafeInteger(p.t) || p.t < 1) throw new HttpError(400, 'bad_request', '요청 형식이 올바르지 않아요.');
    if (p.t > now + DAY) throw new HttpError(400, 'bad_time', '기기 시계가 많이 틀려요. 날짜와 시간을 확인해 주세요.');
    const d = p.d === 1 ? 1 : 0;
    const b = d ? '' : p.b;
    if (!d && (typeof b !== 'string' || !b || b.length > LIMITS.blobChars || !B64_RE.test(b))) {
      throw new HttpError(typeof b === 'string' && b.length > LIMITS.blobChars ? 413 : 400, 'bad_request', '문서 하나가 너무 크거나 형식이 올바르지 않아요.');
    }
    const bt = Number.isSafeInteger(p.bt) && p.bt >= 0 ? p.bt : null;   // 기기가 고치기 전에 본 서버 시각 (0 = 처음 만든 문서)
    const prev = items.get(p.k);
    if (!prev || p.t > prev.t) items.set(p.k, { k: p.k, t: p.t, d, b, bt });
  }
  const list = [...items.values()];

  // 2) 서버에 있는 같은 문서의 시각·크기 (한 쿼리에 묶을 수 있는 값이 100개라 90개씩)
  const byKids = async (cols, kids) => {
    const found = new Map();
    for (let i = 0; i < kids.length; i += 90){
      const part = kids.slice(i, i + 90);
      const q = `SELECT ${cols} FROM docs WHERE acct = ? AND kid IN (${part.map(() => '?').join(',')})`;
      for (const row of (await env.DB.prepare(q).bind(a.id, ...part).all()).results) found.set(row.kid, row);
    }
    return found;
  };
  const existing = await byKids('kid, t, size', list.map(p => p.k));
  const win = [], lost = [];
  let dBytes = 0, dDocs = 0;
  for (const p of list){
    const ex = existing.get(p.k);
    // 서버 것이 더 늦거나, 기기가 본 뒤에 다른 기기가 고쳤다 → 이번에는 쓰지 않고 서버 것을 돌려준다
    if (ex && (ex.t >= p.t || (p.bt !== null && ex.t !== p.bt))){ lost.push(p.k); continue; }
    win.push(p);
    dBytes += p.b.length - (ex ? ex.size : 0);
    if (!ex) dDocs += 1;
  }
  // 용량 확인: 늘어나는 쪽만 막는다 (지우기·줄이기는 언제나 된다)
  if ((dBytes > 0 && a.bytes + dBytes > LIMITS.accountBytes) || (dDocs > 0 && a.docs + dDocs > LIMITS.accountDocs)){
    throw new HttpError(413, 'quota', '이 계정의 서버 저장 공간(5MB)이 가득 찼어요. 지난 기록을 정리하면 다시 저장돼요.');
  }
  // 3) 쓰기: 계정 줄 갱신 + 문서들을 한 묶음(트랜잭션)으로
  let top = a.seq, bytes = a.bytes, docs = a.docs;
  if (win.length){
    const n = win.length;
    const stmts = [env.DB.prepare('UPDATE accounts SET seq = seq + ?, bytes = MAX(0, bytes + ?), docs = MAX(0, docs + ?), seen = ? WHERE id = ?').bind(n, dBytes, dDocs, now, a.id)];
    win.forEach((p, i) => stmts.push(env.DB.prepare(UPSERT).bind(a.id, p.k, n - 1 - i, p.t, p.d, dev, p.b.length, p.b, p.bt)));
    stmts.push(env.DB.prepare('SELECT seq, bytes, docs FROM accounts WHERE id = ?').bind(a.id));
    const res = await env.DB.batch(stmts);
    const acc = res[res.length - 1].results[0];
    top = acc.seq; bytes = acc.bytes; docs = acc.docs;
    // 확인한 순간과 쓰는 순간 사이에 다른 기기가 먼저 쓴 문서(드묾)는 쓰이지 않았다 → 진 문서로 돌려준다
    win.forEach((p, i) => { const m = res[i + 1].meta; if (m && m.changes === 0) lost.push(p.k); });
  } else if (now - a.seen > DAY){
    // 아무것도 안 올렸으면 '마지막으로 쓴 날'만 하루에 한 번 갱신 (쓰기 행 수 아끼기)
    await env.DB.prepare('UPDATE accounts SET seen = ? WHERE id = ?').bind(now, a.id).run();
  }

  // 진 문서는 서버에 있는 것을 돌려준다. 너무 크면 내용 없이 시각만 (기기가 자기 것을 다시 올려 맞춘다)
  let staleBytes = 0;
  const stale = [];
  if (lost.length){
    for (const r of (await byKids('kid, t, del, blob', lost)).values()){
      if (r.del || staleBytes + r.blob.length <= LIMITS.staleBytes){ stale.push({ k: r.kid, t: r.t, d: r.del, b: r.blob }); staleBytes += r.blob.length; }
      else stale.push({ k: r.kid, t: r.t, d: 0 });
    }
  }

  // 4) 내려받기: since 다음부터 top까지, 이 기기가 쓴 것은 빼고.
  //    먼저 색인만 읽어 크기를 보고 어디까지 보낼지 정한 뒤(①), 그 범위의 내용을 읽는다(②)
  if (since > top) since = 0;                       // 기기가 서버보다 앞선 번호를 가졌다면(서버 기록이 바뀐 경우) 처음부터
  const pick = (await env.DB.prepare('SELECT seq, size FROM docs WHERE acct = ? AND seq > ? AND seq <= ? AND dev <> ? ORDER BY seq LIMIT ?')
    .bind(a.id, since, top, dev, LIMITS.pullRows + 1).all()).results;
  const budget = Math.max(LIMITS.pullBytes - staleBytes, 64 * 1024);
  let n = 0, sum = 0;
  for (const r of pick){
    if (n >= LIMITS.pullRows || (n > 0 && sum + r.size > budget)) break;
    sum += r.size; n++;
  }
  const more = n < pick.length;
  let rows = [];
  if (n){
    rows = (await env.DB.prepare('SELECT kid, seq, t, del, blob FROM docs WHERE acct = ? AND seq > ? AND seq <= ? AND dev <> ? ORDER BY seq')
      .bind(a.id, since, pick[n - 1].seq, dev).all()).results;
  }
  const cursor = more ? pick[n - 1].seq : Math.max(top, since);
  return json(200, {
    ok: true, now, cursor, more,
    pull: rows.map(r => ({ k: r.kid, s: r.seq, t: r.t, d: r.del, b: r.blob })),
    stale,
    usage: { bytes, docs, maxBytes: LIMITS.accountBytes, maxDocs: LIMITS.accountDocs },
  });
}

function config(env){
  return json(200, {
    ok: true,
    version: VERSION,
    turnstileSiteKey: env.TURNSTILE_SITE_KEY || '',
    contact: env.OPERATOR_CONTACT || '',
    inactiveDays: LIMITS.inactiveDays,
    limits: { pushItems: LIMITS.pushItems, blobChars: LIMITS.blobChars, accountBytes: LIMITS.accountBytes, accountDocs: LIMITS.accountDocs, bodyBytes: LIMITS.bodyBytes },
  }, { 'cache-control': 'public, max-age=300' });
}

/* ---------------------------------------------------------------------
   매일 밤 정리 (03:23 한국 시간, wrangler.jsonc의 triggers.crons)
   ① 1년 넘게 쓰지 않은 계정을 지움 목록(trash)으로  ② 지움 목록의 문서를 하루 5000개까지 지우기
   ③ 서버 전체 저장량 세기  ④ 일요일에만: 최근 쓴 계정의 사용량 다시 세기  ⑤ 지난 날짜 카운터 지우기
   --------------------------------------------------------------------- */
export async function cleanup(env, now = Date.now()){
  await ensureSchema(env);
  const cutoff = now - LIMITS.inactiveDays * DAY;
  const old = (await env.DB.prepare('SELECT id FROM accounts WHERE seen < ? LIMIT 50').bind(cutoff).all()).results;
  if (old.length){
    const stmts = [];
    for (const r of old){
      stmts.push(env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(r.id));
      stmts.push(env.DB.prepare('INSERT INTO trash (acct, at) VALUES (?, ?) ON CONFLICT (acct) DO NOTHING').bind(r.id, now));
    }
    await env.DB.batch(stmts);
  }
  let budget = LIMITS.purgeRows, purged = 0;
  const bins = (await env.DB.prepare('SELECT acct FROM trash ORDER BY at LIMIT 20').all()).results;
  for (const b of bins){
    if (budget <= 0) break;
    const p = await purge(env, b.acct, budget);
    budget -= p.n; purged += p.n;
  }
  const tot = await env.DB.prepare('SELECT COALESCE(SUM(bytes), 0) AS b, COUNT(*) AS n FROM accounts').first();
  await env.DB.prepare("INSERT INTO meta (k, v) VALUES ('total_bytes', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(tot.b).run();
  if (new Date(now).getUTCDay() === 0){
    await env.DB.prepare(`UPDATE accounts SET
        bytes = (SELECT COALESCE(SUM(size), 0) FROM docs WHERE acct = accounts.id),
        docs = (SELECT COUNT(*) FROM docs WHERE acct = accounts.id)
      WHERE seen > ?`).bind(now - 8 * DAY).run();
  }
  await env.DB.prepare('DELETE FROM daily WHERE day < ?').bind(utcDay(now - 30 * DAY)).run();
  return { expired: old.length, purged, accounts: tot.n, totalBytes: tot.b };
}

// 오류 → 응답. 무료 한도를 넘긴 경우는 '언제 다시 되는지'까지 알려 준다
export function errorResponse(e){
  if (e instanceof HttpError) return fail(e.status, e.code, e.message, e.headers);
  const msg = String(e && e.message || e);
  if (/daily row (read|write) limit|free tier daily/i.test(msg)){
    return fail(503, 'daily_limit', '오늘 서버 무료 사용량을 다 썼어요. 기록은 이 기기에 저장되고, 오전 9시(한국 시간)가 지나면 자동으로 이어서 맞춰요.', { 'retry-after': String(secondsToUtcMidnight()) });
  }
  if (/maximum (DB|database) size|database is full|account storage limit|SQLITE_FULL/i.test(msg)){
    return fail(507, 'storage_full', '서버 저장 공간이 가득 찼어요. 기록은 이 기기에 계속 저장돼요.');
  }
  console.error('server error:', msg);
  return fail(500, 'server', '서버에서 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.');
}

// 요청 하나 처리: /api/* 주소마다 알맞은 함수로 보낸다
export async function handle(req, env){
  const url = new URL(req.url);
  if (!url.pathname.startsWith('/api/')){
    // run_worker_first 설정상 여기로 오지 않지만, 혹시 오면 화면 파일로 넘긴다
    return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Not found', { status: 404 });
  }
  try {
    // 다른 사이트의 페이지가 이 API를 부르지 못하게 (같은 주소에서 온 요청만)
    const origin = req.headers.get('origin');
    if (origin && origin !== url.origin) return fail(403, 'origin', '다른 사이트에서 온 요청은 받지 않아요.');
    const route = req.method + ' ' + url.pathname;
    if (route === 'GET /api/health') return json(200, { ok: true, version: VERSION, now: Date.now() });
    if (route === 'GET /api/config') return config(env);
    if (!env.DB) return fail(500, 'no_db', '데이터베이스가 연결되지 않았어요. wrangler.jsonc의 d1_databases 설정을 확인해 주세요.');
    await ensureSchema(env);
    if (route === 'POST /api/sync') return await sync(req, env);
    if (route === 'POST /api/account') return await createAccount(req, env);
    if (route === 'DELETE /api/account') return await deleteAccount(req, env);
    return fail(404, 'not_found', '없는 주소예요.');
  } catch (e) {
    return errorResponse(e);
  }
}
