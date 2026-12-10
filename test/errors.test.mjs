// 무료 한도를 넘었을 때 같은, 실제로 만들기 어려운 오류를 응답으로 잘 바꾸는지 확인한다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle, errorResponse, HttpError, LIMITS, SCHEMA } from '../src/server.js';
import worker from '../src/worker.js';

test('D1 하루 한도 오류 → 503 daily_limit + 다시 시도할 시각', async () => {
  for (const msg of [
    "D1_ERROR: Your account has exceeded D1's free tier daily row read limit. Upgrade to a paid plan or wait until tomorrow (midnight UTC) to continue.",
    "D1_ERROR: Your account has exceeded D1's free tier daily row write limit. Upgrade to a paid plan or wait until tomorrow (midnight UTC) to continue.",
  ]){
    const r = errorResponse(new Error(msg));
    assert.equal(r.status, 503);
    const body = await r.json();
    assert.equal(body.error, 'daily_limit');
    const ra = Number(r.headers.get('retry-after'));
    assert.ok(ra >= 60 && ra <= 86400);
  }
});

test('D1 용량 오류 → 507, 그 밖의 오류 → 500 (내용은 숨김)', async () => {
  assert.equal(errorResponse(new Error('D1_ERROR: Exceeded maximum DB size')).status, 507);
  const r = errorResponse(new Error('something secret broke'));
  assert.equal(r.status, 500);
  assert.doesNotMatch(await r.text(), /secret/);
  const h = errorResponse(new HttpError(418, 'tea', '차', { 'x-a': '1' }));
  assert.equal(h.status, 418);
  assert.equal(h.headers.get('x-a'), '1');
});

test('데이터베이스가 연결되지 않았을 때', async () => {
  const r = await worker.fetch(new Request('http://localhost/api/sync', { method: 'POST' }), {}, {});
  assert.equal(r.status, 500);
  assert.equal((await r.json()).error, 'no_db');
});

test('한도 값이 서로 맞다', () => {
  assert.ok(LIMITS.pushItems * 1 <= 150);
  assert.ok(LIMITS.blobChars < LIMITS.bodyBytes);
  assert.ok(LIMITS.staleBytes < LIMITS.pullBytes);
  assert.ok(LIMITS.serverBytes < 500 * 1024 * 1024);
  assert.equal(SCHEMA.length, 6);
});
