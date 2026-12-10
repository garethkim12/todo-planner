// 동기화 서버(src/worker.js) 시험 — Cloudflare의 로컬 실행기(Miniflare)로 실제와 같은 D1·요청 제한을 써서 확인한다
// 실행: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { webcrypto as crypto, randomBytes } from 'node:crypto';

const DAY = 86400000;
let mf, mfOpen, verifyCalls = [];

// Turnstile 확인 요청을 가짜로 받는다: 토큰 이름에 따라 결과를 정한다
async function fakeOutbound(req){
  const u = new URL(req.url);
  if (u.hostname === 'challenges.cloudflare.com' && u.pathname === '/turnstile/v0/siteverify'){
    const f = new URLSearchParams(await req.text());
    verifyCalls.push(Object.fromEntries(f));
    const tok = f.get('response');
    const body = tok === 'good' ? { success: true, hostname: 'localhost', action: 'create' }
      : tok === 'otherhost' ? { success: true, hostname: 'evil.example', action: 'create' }
      : tok === 'otheraction' ? { success: true, hostname: 'localhost', action: 'login' }
      : { success: false, 'error-codes': ['invalid-input-response'] };
    return Response.json(body);
  }
  return new Response('blocked in test', { status: 599 });
}
// wrangler.jsonc와 같은 바인딩(DB, RL_CREATE, RL_SYNC)으로 Worker 하나를 띄운다
// (Miniflare 5는 설정 모양이 바뀌어, 익숙한 예전 모양을 convertV4MiniflareOptions로 바꿔 넘긴다)
const worker = (dbName, bindings) => convertV4MiniflareOptions({
  // 시작 파일(worker.js)과 그 파일이 불러 쓰는 server.js를 함께 올린다 (wrangler deploy가 하는 일과 같다)
  modulesRoot: '.',
  modules: [
    { type: 'ESModule', path: 'src/worker.js' },
    { type: 'ESModule', path: 'src/server.js' },
  ],
  compatibilityDate: '2026-12-01',
  d1Databases: { DB: dbName },
  ratelimits: {
    RL_CREATE: { namespace_id: '1', simple: { limit: 5, period: 60 } },
    RL_SYNC: { namespace_id: '2', simple: { limit: 90, period: 60 } },
  },
  outboundService: fakeOutbound,
  bindings,
});

before(async () => {
  mf = new Miniflare(worker('db-' + Math.random().toString(36).slice(2), { TURNSTILE_SECRET: 'test-secret', TURNSTILE_SITE_KEY: 'test-site-key', OPERATOR_CONTACT: 'owner@example.com' }));
  mfOpen = new Miniflare(worker('db2-' + Math.random().toString(36).slice(2), {}));
  await mf.ready; await mfOpen.ready;
});
after(async () => { await mf?.dispose(); await mfOpen?.dispose(); });

// ---- 도우미 ----
const b64url = b => Buffer.from(b).toString('base64url');
const rand = n => crypto.getRandomValues(new Uint8Array(n));
const newKeys = () => ({ id: b64url(rand(16)), auth: b64url(rand(32)) });
const kid = () => b64url(rand(16));
// 길이 n(4의 배수)인 base64 문자열 = 암호문 흉내
const blob = n => randomBytes(Math.floor(n / 4) * 3).toString('base64');
let ipSeq = 0;
async function api(m, method, path, body, keys, extra = {}){
  const headers = { ...extra };
  if (body !== undefined && !('content-type' in headers)) headers['content-type'] = 'application/json';
  if (keys) headers.authorization = `Bearer ${keys.id}.${keys.auth}`;
  const res = await m.dispatchFetch('http://localhost' + path, { method, headers, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
  let data = null;
  try { data = await res.json(); } catch (e) {}
  return { status: res.status, data, headers: res.headers };
}
async function account(m = mf){
  const k = newKeys();
  const r = await api(m, 'POST', '/api/account', { ...k, turnstile: 'good' }, null, { 'cf-connecting-ip': '10.0.' + (ipSeq++ % 250) + '.1' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return k;
}
const sync = (k, dev, since, push, m = mf) => api(m, 'POST', '/api/sync', { dev, since, push }, k);
const db = m => m.getD1Database('DB');   // Promise → (await db(mf)).prepare(...)

test('살아 있음·설정', async () => {
  const h = await api(mf, 'GET', '/api/health');
  assert.equal(h.status, 200);
  assert.equal(h.data.ok, true);
  const c = await api(mf, 'GET', '/api/config');
  assert.equal(c.status, 200);
  assert.equal(c.data.turnstileSiteKey, 'test-site-key');
  assert.equal(c.data.contact, 'owner@example.com');
  assert.equal(c.data.limits.pushItems, 150);
  assert.match(c.headers.get('cache-control'), /max-age=300/);
  const nf = await api(mf, 'GET', '/api/nothing');
  assert.equal(nf.status, 404);
});

test('계정 만들기: Turnstile 확인', async () => {
  const k = newKeys();
  const ip = { 'cf-connecting-ip': '10.9.9.1' };
  assert.equal((await api(mf, 'POST', '/api/account', k, null, ip)).status, 403);
  assert.equal((await api(mf, 'POST', '/api/account', { ...k, turnstile: 'bad' }, null, ip)).data.error, 'turnstile');
  assert.equal((await api(mf, 'POST', '/api/account', { ...k, turnstile: 'otherhost' }, null, ip)).status, 403);
  assert.equal((await api(mf, 'POST', '/api/account', { ...k, turnstile: 'otheraction' }, null, ip)).status, 403);
  const ok = await api(mf, 'POST', '/api/account', { ...k, turnstile: 'good' }, null, { 'cf-connecting-ip': '10.9.9.2' });
  assert.equal(ok.status, 201);
  assert.equal(verifyCalls.at(-1).secret, 'test-secret');
  const dup = await api(mf, 'POST', '/api/account', { ...k, turnstile: 'good' }, null, { 'cf-connecting-ip': '10.9.9.3' });
  assert.equal(dup.status, 409);
  // 서버에는 인증값 대신 SHA-256만 있다
  const row = await (await db(mf)).prepare('SELECT auth FROM accounts WHERE id = ?').bind(k.id).first();
  assert.notEqual(row.auth, k.auth);
  assert.match(row.auth, /^[0-9a-f]{64}$/);
  // 형식이 틀린 계정 번호
  assert.equal((await api(mf, 'POST', '/api/account', { id: 'short', auth: k.auth, turnstile: 'good' }, null, { 'cf-connecting-ip': '10.9.9.4' })).status, 400);
});

test('요청 형식 검사: content-type, 크기, Origin', async () => {
  const k = await account();
  assert.equal((await api(mf, 'POST', '/api/sync', { dev: 'devAAAAAAAA', since: 0 }, k, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await api(mf, 'POST', '/api/sync', 'not json', k)).status, 400);
  assert.equal((await api(mf, 'POST', '/api/sync', { dev: 'devAAAAAAAA', since: 0 }, k, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await api(mf, 'POST', '/api/sync', { dev: 'devAAAAAAAA', since: 0 }, k, { origin: 'http://localhost' })).status, 200);
  const big = 'x'.repeat(1024 * 1024 + 10);
  assert.equal((await api(mf, 'POST', '/api/sync', JSON.stringify({ dev: 'devAAAAAAAA', pad: big }), k)).status, 413);
  const many = Array.from({ length: 151 }, () => ({ k: kid(), t: Date.now(), b: 'AA==' }));
  assert.equal((await sync(k, 'devAAAAAAAA', 0, many)).status, 413);
  assert.equal((await sync(k, 'devAAAAAAAA', 0, [{ k: kid(), t: Date.now(), b: 'not base64!' }])).status, 400);
  assert.equal((await sync(k, 'devAAAAAAAA', 0, [{ k: 'bad', t: Date.now(), b: 'AA==' }])).status, 400);
  const future = await sync(k, 'devAAAAAAAA', 0, [{ k: kid(), t: Date.now() + 2 * DAY, b: 'AA==' }]);
  assert.equal(future.status, 400);
  assert.equal(future.data.error, 'bad_time');
});

test('인증: 틀린 코드는 401', async () => {
  const k = await account();
  assert.equal((await sync({ id: k.id, auth: newKeys().auth }, 'devAAAAAAAA', 0, [])).status, 401);
  assert.equal((await sync(newKeys(), 'devAAAAAAAA', 0, [])).status, 401);
  assert.equal((await api(mf, 'POST', '/api/sync', { dev: 'x' }, null, { authorization: 'Bearer nope' })).status, 401);
});

test('두 기기: 올리기·받기·자기 것 제외·지움 표시', async () => {
  const k = await account();
  const A = 'devA' + 'a'.repeat(10), B = 'devB' + 'b'.repeat(10);
  const k1 = kid(), k2 = kid(), k3 = kid();
  const t = Date.now();
  const r1 = await sync(k, A, 0, [{ k: k1, t, b: 'AAAA' }, { k: k2, t, b: 'BBBB' }, { k: k3, t, b: 'CCCC' }]);
  assert.equal(r1.status, 200);
  assert.equal(r1.data.pull.length, 0, 'A는 자기 것을 받지 않는다');
  assert.equal(r1.data.cursor, 3);
  assert.equal(r1.data.usage.docs, 3);
  const r2 = await sync(k, B, 0, []);
  assert.deepEqual(r2.data.pull.map(p => p.k).sort(), [k1, k2, k3].sort());
  assert.equal(r2.data.cursor, 3);
  assert.equal(r2.data.more, false);
  // B가 k2를 지운다
  const r3 = await sync(k, B, r2.data.cursor, [{ k: k2, t: t + 10, d: 1 }]);
  assert.equal(r3.status, 200);
  assert.equal(r3.data.usage.docs, 3, '지움 표시도 한 줄로 센다');
  const r4 = await sync(k, A, r1.data.cursor, []);
  assert.equal(r4.data.pull.length, 1);
  assert.equal(r4.data.pull[0].k, k2);
  assert.equal(r4.data.pull[0].d, 1);
  assert.equal(r4.data.pull[0].b, '');
  // 같은 요청에 같은 문서가 두 번: 더 늦은 것만
  const k4 = kid();
  await sync(k, A, r4.data.cursor, [{ k: k4, t: t + 5, b: 'OLD0' }, { k: k4, t: t + 9, b: 'NEW0' }, { k: k4, t: t + 7, b: 'MID0' }]);
  const r5 = await sync(k, B, r3.data.cursor, []);
  assert.equal(r5.data.pull.find(p => p.k === k4).b, 'NEW0');
});

test('나중에 고친 쪽이 남는다 (서버 것이 더 최신이면 stale로 돌려준다)', async () => {
  const k = await account();
  const A = 'devAAAAAAAAAA', B = 'devBBBBBBBBBB';
  const x = kid(), t = Date.now();
  await sync(k, A, 0, [{ k: x, t: t, b: 'QUFB' }]);
  const lose = await sync(k, B, 0, [{ k: x, t: t - 1000, b: 'QkJC' }]);
  assert.equal(lose.data.stale.length, 1);
  assert.equal(lose.data.stale[0].b, 'QUFB');
  assert.equal(lose.data.stale[0].t, t);
  const same = await sync(k, B, 0, [{ k: x, t: t, b: 'QkJC' }]);
  assert.equal(same.data.stale.length, 1, '같은 시각이면 서버 것을 남긴다');
  const win = await sync(k, B, 0, [{ k: x, t: t + 1000, b: 'Q0ND' }]);
  assert.equal(win.data.stale.length, 0);
  const a2 = await sync(k, A, 0, []);
  assert.equal(a2.data.pull.find(p => p.k === x).b, 'Q0ND');
});

test('그 사이 다른 기기가 고쳤으면(기준 시각 bt가 다르면) 덮어쓰지 않는다', async () => {
  const k = await account();
  const A = 'devAAAAAAAAAA', B = 'devBBBBBBBBBB';
  const x = kid(), t = Date.now() - 10000;
  await sync(k, A, 0, [{ k: x, t, bt: 0, b: 'QUFB' }]);                        // A가 처음 만듦
  const b1 = await sync(k, B, 0, [{ k: x, t: t + 5000, bt: 0, b: 'QkJC' }]);   // B는 A 것을 못 본 채 더 늦게 고침
  assert.equal(b1.data.stale.length, 1, '더 늦게 고쳤어도 기준이 다르면 진다');
  assert.equal(b1.data.stale[0].b, 'QUFB');
  assert.equal(b1.data.stale[0].t, t);
  const b2 = await sync(k, B, 0, [{ k: x, t: t + 6000, bt: t, b: 'Q0ND' }]);   // 합친 뒤 기준 t로 다시 올림
  assert.equal(b2.data.stale.length, 0);
  const a2 = await sync(k, A, 0, []);
  assert.equal(a2.data.pull.find(p => p.k === x).b, 'Q0ND');
  const b3 = await sync(k, B, 0, [{ k: x, t: t + 7000, b: 'RERE' }]);           // bt 없이(예전 방식) 보내면 시각만 비교
  assert.equal(b3.data.stale.length, 0);
  const a3 = await sync(k, A, 0, [{ k: x, t: t + 8000, bt: t + 7000, d: 1 }]);  // 지우기도 같은 규칙
  assert.equal(a3.data.stale.length, 0);
});

test('여러 번에 나눠 받기: 300개씩, 그리고 크기 1MB씩', async () => {
  const k = await account();
  const A = 'devAAAAAAAAAA', B = 'devBBBBBBBBBB';
  let t = Date.now() - 100000, cur = 0;
  for (let i = 0; i < 5; i++){
    const push = Array.from({ length: 140 }, () => ({ k: kid(), t: t++, b: 'AAAA' }));
    const r = await sync(k, A, cur, push);
    assert.equal(r.status, 200);
    cur = r.data.cursor;
  }
  let since = 0, got = 0, pages = 0, more = true;
  while (more){
    const r = await sync(k, B, since, []);
    got += r.data.pull.length; pages++;
    assert.ok(r.data.pull.length <= 300);
    if (r.data.pull.length) assert.equal(r.data.cursor, r.data.pull.at(-1).s);
    since = r.data.cursor; more = r.data.more;
  }
  assert.equal(got, 700);
  assert.equal(pages, 3);
  // 큰 문서(200KB) 10개 → 한 번에 1MB 안쪽(5개)만
  const k2 = await account();
  const big = blob(200 * 1024);
  for (let i = 0; i < 10; i += 4){
    const push = Array.from({ length: Math.min(4, 10 - i) }, () => ({ k: kid(), t: t++, b: big }));
    assert.equal((await sync(k2, A, 0, push)).status, 200);
  }
  const p1 = await sync(k2, B, 0, []);
  assert.equal(p1.data.pull.length, 5);
  assert.equal(p1.data.more, true);
  const p2 = await sync(k2, B, p1.data.cursor, []);
  assert.equal(p2.data.pull.length, 5);
  assert.equal(p2.data.more, false);
});

test('진 문서가 아주 크면 내용 없이 시각만 돌려준다', async () => {
  const k = await account();
  const A = 'devAAAAAAAAAA', B = 'devBBBBBBBBBB';
  const kids = [kid(), kid(), kid(), kid()], t = Date.now(), big = blob(200 * 1024);
  await sync(k, A, 0, kids.map(x => ({ k: x, t, b: big })));
  const r = await sync(k, B, 0, kids.map(x => ({ k: x, t: t - 5000, b: 'AAAA' })));
  assert.equal(r.data.stale.length, 4);
  assert.equal(r.data.stale.filter(s => s.b).length, 2, '512KB까지만 내용을 담는다');
  assert.ok(r.data.stale.filter(s => !s.b).every(s => s.t === t && s.d === 0));
});

test('계정 용량 5MB: 늘어나는 쪽만 막고, 지우기는 된다', async () => {
  const k = await account();
  const A = 'devAAAAAAAAAA';
  const big = blob(250 * 1024);
  let t = Date.now() - 100000, quota = null;
  const mine = [];
  for (let i = 0; i < 30 && !quota; i++){
    const push = Array.from({ length: 3 }, () => { const x = kid(); mine.push(x); return { k: x, t: t++, b: big }; });
    const r = await sync(k, A, 0, push);
    if (r.status !== 200) quota = r;
  }
  assert.ok(quota, '용량을 넘으면 막혀야 한다');
  assert.equal(quota.status, 413);
  assert.equal(quota.data.error, 'quota');
  const del = await sync(k, A, 0, [{ k: mine[0], t: t++, d: 1 }]);
  assert.equal(del.status, 200);
  assert.ok(del.data.usage.bytes <= 5 * 1024 * 1024);
  // 문서 하나 256KB 넘으면 거절
  assert.equal((await sync(k, A, 0, [{ k: kid(), t: t++, b: blob(256 * 1024 + 4) }])).status, 413);
});

test('기기 번호가 서버보다 앞서 있으면 처음부터 다시 받는다', async () => {
  const k = await account();
  await sync(k, 'devAAAAAAAAAA', 0, [{ k: kid(), t: Date.now(), b: 'AAAA' }]);
  const r = await sync(k, 'devBBBBBBBBBB', 999, []);
  assert.equal(r.data.pull.length, 1);
  assert.equal(r.data.cursor, 1);
});

test('계정 지우기: 바로 접근 불가, 문서도 지움', async () => {
  const k = await account();
  const push = Array.from({ length: 50 }, (_, i) => ({ k: kid(), t: Date.now() - i, b: 'AAAA' }));
  await sync(k, 'devAAAAAAAAAA', 0, push);
  const d = await api(mf, 'DELETE', '/api/account', undefined, k);
  assert.equal(d.status, 200);
  assert.equal(d.data.done, true);
  assert.equal((await sync(k, 'devAAAAAAAAAA', 0, [])).status, 401);
  const left = await (await db(mf)).prepare('SELECT COUNT(*) AS n FROM docs WHERE acct = ?').bind(k.id).first();
  assert.equal(left.n, 0);
  const tr = await (await db(mf)).prepare('SELECT COUNT(*) AS n FROM trash WHERE acct = ?').bind(k.id).first();
  assert.equal(tr.n, 0);
  assert.equal((await api(mf, 'DELETE', '/api/account', undefined, k)).status, 401, '두 번 지우면 401');
});

test('문서가 많은 계정 지우기는 밤 정리로 이어서 + 오래 안 쓴 계정 정리 + 전체 용량 세기', async () => {
  const k = await account();
  let t = Date.now() - 1000000;
  for (let i = 0; i < 24; i++){
    const push = Array.from({ length: 150 }, () => ({ k: kid(), t: t++, b: 'AA==' }));
    assert.equal((await sync(k, 'devAAAAAAAAAA', 0, push)).status, 200);
  }
  const d = await api(mf, 'DELETE', '/api/account', undefined, k);
  assert.equal(d.data.done, false, '3600개라 남는다');
  const left1 = await (await db(mf)).prepare('SELECT COUNT(*) AS n FROM docs WHERE acct = ?').bind(k.id).first();
  assert.equal(left1.n, 600);
  // 오래 안 쓴 계정
  const old = await account();
  await sync(old, 'devAAAAAAAAAA', 0, [{ k: kid(), t: Date.now(), b: 'AAAA' }]);
  await (await db(mf)).prepare('UPDATE accounts SET seen = ? WHERE id = ?').bind(Date.now() - 400 * DAY, old.id).run();
  const w = await mf.getWorker();
  await w.scheduled({ cron: '23 18 * * *', scheduledTime: new Date() });
  await new Promise(r => setTimeout(r, 300));
  const left2 = await (await db(mf)).prepare('SELECT COUNT(*) AS n FROM docs WHERE acct IN (?, ?)').bind(k.id, old.id).first();
  assert.equal(left2.n, 0);
  assert.equal((await (await db(mf)).prepare('SELECT COUNT(*) AS n FROM trash').first()).n, 0);
  assert.equal((await sync(old, 'devAAAAAAAAAA', 0, [])).status, 401);
  const meta = await (await db(mf)).prepare("SELECT v FROM meta WHERE k = 'total_bytes'").first();
  assert.ok(meta && meta.v > 0);
});

test('서버 전체 용량이 한도에 가까우면 새 계정을 받지 않는다', async () => {
  await (await db(mf)).prepare("INSERT INTO meta (k, v) VALUES ('total_bytes', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(401 * 1024 * 1024).run();
  const r = await api(mf, 'POST', '/api/account', { ...newKeys(), turnstile: 'good' }, null, { 'cf-connecting-ip': '10.200.0.1' });
  assert.equal(r.status, 503);
  assert.equal(r.data.error, 'full');
  await (await db(mf)).prepare("UPDATE meta SET v = 0 WHERE k = 'total_bytes'").run();
});

test('Turnstile을 안 켰을 때: 하루 50개, 같은 IP 1분 5개', async () => {
  const ip = { 'cf-connecting-ip': '10.50.0.1' };
  const res = [];
  for (let i = 0; i < 6; i++) res.push((await api(mfOpen, 'POST', '/api/account', newKeys(), null, ip)).status);
  assert.deepEqual(res.slice(0, 5), [201, 201, 201, 201, 201]);
  assert.equal(res[5], 429);
  let last = null, n = 5;
  for (let i = 0; i < 60 && (!last || last.status === 201); i++){
    last = await api(mfOpen, 'POST', '/api/account', newKeys(), null, { 'cf-connecting-ip': '10.60.' + i + '.1' });
    if (last.status === 201) n++;
  }
  assert.equal(n, 50);
  assert.equal(last.status, 503);
  assert.equal(last.data.error, 'busy');
  assert.ok(Number(last.headers.get('retry-after')) > 0);
});

test('같은 계정 동기화는 1분에 90번까지', async () => {
  const k = await account();
  let blocked = null;
  for (let i = 0; i < 95 && !blocked; i++){
    const r = await sync(k, 'devAAAAAAAAAA', 0, []);
    if (r.status === 429) blocked = { i, r };
  }
  assert.ok(blocked, '막혀야 한다');
  assert.equal(blocked.i, 90);
  assert.equal(blocked.r.data.error, 'rate_limited');
});
