// 앱 화면 파일(app/planner.html) 안의 계산 모듈(PL)을 잘라 내어 시험한다.
// 실행: npm test  (또는 node --test test/logic.test.mjs)
// 바탕: 외부 피드백판(PWA 3단계)의 tests/logic.test.mjs. 구글 캘린더용 칸은 빼고, 이번에 고친 부분의 시험을 더했다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../app/planner.html', import.meta.url), 'utf8');
const a = html.indexOf('/* [PL-BEGIN] */'), b = html.indexOf('/* [PL-END] */');
assert.ok(a > 0 && b > a, 'planner.html 안에서 [PL-BEGIN]~[PL-END] 표시를 찾지 못했어요');
const L = new Function(html.slice(a, b) + '\nreturn PL;')();

const T = '2026-12-11';   // 금요일

test('시각 읽기·쓰기', () => {
  assert.equal(L.clockToMin('14:30'), 870);
  assert.equal(L.clockToMin('9:05'), 545);
  assert.equal(L.clockToMin('24:00'), null);
  assert.equal(L.clockToMin('abc'), null);
  assert.equal(L.fmtClock(545), '09:05');
  assert.equal(L.fmtDur(90), '1시간 30분');
  assert.equal(L.fmtDur(45), '45분');
  assert.equal(L.endClock('23:30', 90), '24:00');
  assert.equal(L.endClock('13:30', 90), '15:00');
});

test('빠른 추가: 시각', () => {
  const q = s => L.parseQuick(s, { today: T });
  assert.deepEqual([q('회의 14:00').title, q('회의 14:00').at, q('회의 14:00').dur], ['회의', '14:00', 60]);
  assert.equal(q('팀 회의 오후 3시').at, '15:00');
  assert.equal(q('팀 회의 3시').at, '15:00');           // 오전/오후가 없으면 1~6시는 오후
  assert.equal(q('아침 운동 7시').at, '07:00');
  assert.equal(q('오전 11시 치과').at, '11:00');
  assert.equal(q('미팅 3시 30분').at, '15:30');
  assert.equal(q('미팅 3시 반').at, '15:30');
  assert.equal(q('점심 오후 12시').at, '12:00');
  assert.equal(q('심야 오전 12시').at, '00:00');
  const r = q('회의 14:00-15:30');
  assert.deepEqual([r.at, r.dur, r.title], ['14:00', 90, '회의']);
});

test('빠른 추가: 떨어져 있는 아침·저녁 낱말도 따른다 (이번에 고침)', () => {
  const q = s => L.parseQuick(s, { today: T });
  let r = q('저녁 약속 7시');
  assert.deepEqual([r.at, r.title], ['19:00', '저녁 약속']);           // 낱말은 제목에 남긴다
  r = q('아침 운동 6시');
  assert.deepEqual([r.at, r.title], ['06:00', '아침 운동']);
  r = q('저녁 7시 약속');                                               // 붙어 있으면 예전처럼 시각과 함께 읽는다
  assert.deepEqual([r.at, r.title], ['19:00', '약속']);
  assert.equal(q('저녁 7:30 약속').at, '19:30');
  assert.equal(q('오후 반차 13:00').at, '13:00');
  assert.equal(q('6시 기상').at, '18:00');                              // 낱말이 없으면 1~6시는 오후 (미리보기로 확인)
  assert.equal(q('오늘의집 장보기').title, '오늘의집 장보기');           // 낱말 안의 '오늘'은 날짜가 아니다
});

test('빠른 추가: 길이는 시각과 구분', () => {
  const q = s => L.parseQuick(s, { today: T });
  const a = q('3시간 공부');
  assert.equal(a.at, ''); assert.equal(a.dur, 180); assert.equal(a.title, '공부');
  const b = q('운동 30분');
  assert.equal(b.at, ''); assert.equal(b.dur, 30);
  assert.equal(q('발표 준비 1시간 30분').dur, 90);
  const d = q('코딩 오후 2시 2시간');
  assert.deepEqual([d.at, d.dur, d.title], ['14:00', 120, '코딩']);
});

test('빠른 추가: 날짜', () => {
  const q = s => L.parseQuick(s, { today: T });
  assert.equal(q('내일 장보기').date, '2026-12-12');
  assert.equal(q('모레 병원').date, '2026-12-13');
  assert.equal(q('오늘 청소').date, T);
  assert.equal(q('주말 청소').date, '2026-12-12');      // 이번 토요일
  assert.equal(q('월요일 보고').date, '2026-12-14');
  assert.equal(q('금요일 보고').date, '2026-12-18');    // 오늘이 금요일이면 다음 주
  assert.equal(q('다음주 수요일 회의').date, '2026-12-16');
  assert.equal(q('12/25 파티').date, '2026-12-25');
  assert.equal(q('1월 5일 시험').date, '2027-01-05');   // 지났으면 내년
  assert.equal(q('12월 11일 마감').date, T);
  assert.equal(q('13/45 이상한').date, '');
  assert.equal(q('보고서 ~12/20').due, '2026-12-20');
  assert.equal(q('보고서 내일 ~+3').due, '2026-12-15');
  assert.equal(q('보고서 ~+2', ).due, '2026-12-13');    // 날짜를 안 적으면 base(없으면 오늘)부터
  assert.equal(L.parseQuick('보고서 ~+2', { today: T, base: '2026-12-20' }).due, '2026-12-22');
});

test('빠른 추가: 분류·중요도·제목 보존', () => {
  const q = s => L.parseQuick(s, { today: T });
  const a = q('내일 오전 10시 팀 회의 30분 #업무 !높음');
  assert.deepEqual([a.title, a.at, a.dur, a.date, a.cat, a.prio], ['팀 회의', '10:00', 30, '2026-12-12', '업무', 'h']);
  assert.equal(q('보고서 !!').prio, 'm');
  assert.equal(q('보고서 !').prio, 'l');
  assert.equal(q('보고서 !!!').prio, 'h');
  assert.equal(q('3시간 공부 후 3시에 만나기').title.includes('만나기'), true);
  assert.equal(L.parseQuick('내일모레 3월 계획').title, '내일모레 3월 계획');   // 제목 안의 글자는 건드리지 않는다
  assert.equal(q('').title, '');
  assert.equal(q('  띄어쓰기   여러   번  ').title, '띄어쓰기 여러 번');
});

test('빠른 추가: 반복', () => {
  const q = s => L.parseQuick(s, { today: T });
  let r = q('매일 영어 단어');
  assert.equal(r.rrule, 'FREQ=DAILY'); assert.equal(r.title, '영어 단어');
  r = q('매주 월요일 주간 회의 10:00');
  assert.equal(r.rrule, 'FREQ=WEEKLY;BYDAY=MO'); assert.equal(r.title, '주간 회의'); assert.equal(r.at, '10:00'); assert.equal(r.date, '2026-12-14');
  r = q('매주 월·수·금 운동');
  assert.equal(r.rrule, 'FREQ=WEEKLY;BYDAY=MO,WE,FR'); assert.equal(r.date, '2026-12-11');       // 오늘이 금요일이라 오늘부터
  r = q('매주 보고서 제출');
  assert.equal(r.rrule, 'FREQ=WEEKLY'); assert.equal(r.title, '보고서 제출'); assert.equal(r.date, '');
  r = q('매주 수학 공부');                                                                       // '수학'의 수를 요일로 읽지 않는다
  assert.equal(r.rrule, 'FREQ=WEEKLY'); assert.equal(r.title, '수학 공부');
  r = q('매월 25일 월세 이체');
  assert.equal(r.rrule, 'FREQ=MONTHLY'); assert.equal(r.date, '2026-12-25'); assert.equal(r.title, '월세 이체');
  assert.equal(q('매월 5일 카드값').date, '2027-01-05');                                         // 이번 달 5일은 지났으니 다음 달
  r = q('매년 엄마 생신 3/1');
  assert.equal(r.rrule, 'FREQ=YEARLY'); assert.equal(r.date, '2027-03-01');
  assert.equal(q('회의 오늘').rrule, '');
});

test('시간표: 겹친 일정 나란히', () => {
  const m = L.layoutBlocks([
    { id: 'a', s: 540, e: 630 }, { id: 'b', s: 600, e: 660 }, { id: 'c', s: 700, e: 730 }, { id: 'd', s: 540, e: 600 }
  ]);
  assert.equal(m.get('a').cols, 2);
  assert.deepEqual([m.get('c').col, m.get('c').cols], [0, 1]);   // 겹치지 않으면 혼자
  assert.notEqual(m.get('a').col, m.get('b').col);
  const s = L.layoutBlocks([{ id: 'x', s: 600, e: 615 }, { id: 'y', s: 620, e: 650 }]);   // 15분짜리도 30분 높이를 차지
  assert.equal(s.get('x').cols, 2);
});

test('반복: 규칙 읽기·만들기', () => {
  assert.deepEqual(L.parseRrule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20261231'), { freq: 'WEEKLY', interval: 2, byday: [1, 3], until: '2026-12-31' });
  assert.equal(L.parseRrule('FREQ=HOURLY'), null);
  assert.equal(L.buildRrule({ freq: 'WEEKLY', interval: 2, byday: [3, 1], until: '2026-12-31' }), 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20261231');
  assert.equal(L.buildRrule({ freq: 'WEEKLY', interval: 1, byday: [0, 6, 1] }), 'FREQ=WEEKLY;BYDAY=MO,SA,SU');   // 월요일부터 센다
  assert.equal(L.buildRrule({ freq: 'DAILY', interval: 1 }), 'FREQ=DAILY');
  assert.equal(L.buildRrule({ freq: 'NOPE' }), '');
});

test('반복: 회차 펼치기', () => {
  const occ = (t, a, b) => L.occurrences(t, a, b);
  assert.deepEqual(occ({ start: '2026-12-10', due: '2026-12-10', rrule: 'FREQ=DAILY' }, '2026-12-09', '2026-12-13'), ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
  assert.deepEqual(occ({ start: '2026-12-01', due: '2026-12-01', rrule: 'FREQ=DAILY;INTERVAL=3' }, '2026-12-10', '2026-12-20'), ['2026-12-10', '2026-12-13', '2026-12-16', '2026-12-19']);
  assert.deepEqual(occ({ start: '2026-12-09', due: '2026-12-09', rrule: 'FREQ=WEEKLY;BYDAY=MO,WE' }, '2026-12-01', '2026-12-23'), ['2026-12-09', '2026-12-14', '2026-12-16', '2026-12-21', '2026-12-23']);
  assert.deepEqual(occ({ start: '2026-12-11', due: '2026-12-11', rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR' }, '2026-12-01', '2027-01-10'), ['2026-12-11', '2026-12-25', '2027-01-08']);
  assert.deepEqual(occ({ start: '2026-12-11', due: '2026-12-11', rrule: 'FREQ=WEEKLY' }, '2026-12-12', '2027-01-02'), ['2026-12-18', '2026-12-25', '2027-01-01']);
  assert.deepEqual(occ({ start: '2026-12-11', due: '2026-12-11', rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR' }, '2027-03-01', '2027-03-31'), ['2027-03-05', '2027-03-19']);
  // 매월 31일: 짧은 달은 그 달 마지막 날 (2028은 윤년). 구글로 보낼 때는 BYSETPOS로 바꿔야 같아진다 (README '구글 캘린더' 참고)
  assert.deepEqual(occ({ start: '2028-01-31', due: '2028-01-31', rrule: 'FREQ=MONTHLY' }, '2028-01-01', '2028-04-30'), ['2028-01-31', '2028-02-29', '2028-03-31', '2028-04-30']);
  assert.deepEqual(occ({ start: '2028-02-29', due: '2028-02-29', rrule: 'FREQ=YEARLY' }, '2028-01-01', '2030-12-31'), ['2028-02-29', '2029-02-28', '2030-02-28']);
  assert.deepEqual(occ({ start: '2026-12-10', due: '2026-12-10', rrule: 'FREQ=DAILY;UNTIL=20261212' }, '2026-12-01', '2026-12-31'), ['2026-12-10', '2026-12-11', '2026-12-12']);
  assert.deepEqual(occ({ start: '2026-12-07', due: '2026-12-09', rrule: 'FREQ=WEEKLY' }, '2026-12-15', '2026-12-15'), ['2026-12-14']);
  assert.deepEqual(occ({ start: '2026-12-07', due: '2026-12-09', rrule: '' }, '2026-12-01', '2026-12-31'), []);
});

test('반복: 한국어 설명', () => {
  const d = L.describeRrule;
  assert.equal(d('FREQ=DAILY'), '매일');
  assert.equal(d('FREQ=DAILY;INTERVAL=3'), '3일마다');
  assert.equal(d('FREQ=WEEKLY;BYDAY=MO', '2026-12-07'), '매주 월요일');
  assert.equal(d('FREQ=WEEKLY;BYDAY=MO,WE,FR'), '매주 월·수·금');
  assert.equal(d('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'), '매주 평일');
  assert.equal(d('FREQ=WEEKLY;BYDAY=SA,SU'), '매주 주말');
  assert.equal(d('FREQ=WEEKLY;INTERVAL=2;BYDAY=FR'), '2주마다 금요일');
  assert.equal(d('FREQ=WEEKLY', '2026-12-11'), '매주 금요일');
  assert.equal(d('FREQ=MONTHLY', '2026-12-11'), '매월 11일');
  assert.equal(d('FREQ=YEARLY', '2026-12-11'), '매년 12월 11일');
  assert.equal(d('FREQ=WEEKLY;BYDAY=MO;UNTIL=20270301', '2026-12-07'), '매주 월요일 · 2027년 3월 1일까지');
  assert.equal(d('nope'), '');
});

test('저장 형식 3: 예전 할 일에도 새 칸이 채워진다', () => {
  const old = { kind: 'task', id: 't1', title: '예전 할 일', start: '2026-12-01', due: '2026-12-03' };
  assert.deepEqual(L.timeFields(old), { at: '', dur: 0, rrule: '', doneOn: {}, skip: {}, remind: [], inbox: false, updatedAt: 0 });
});

test('저장 형식 3: 이상한 값은 걸러낸다', () => {
  const f = L.timeFields({ at: '9:5', dur: 'x', rrule: 'FREQ=HOURLY', doneOn: { '2026-12-01': 1, bad: 1, '2026-13-01': 1 }, remind: [10, 10, -5, 99999, 30, 60, 120] });
  assert.equal(f.at, ''); assert.equal(f.dur, 0); assert.equal(f.rrule, '');
  assert.deepEqual(f.doneOn, { '2026-12-01': true });
  assert.deepEqual(L.timeFields({ skip: { '2026-12-02': true, nope: true } }).skip, { '2026-12-02': true });
  assert.deepEqual(f.remind, [10, 30, 60]);
  assert.deepEqual(L.timeFields({ remind: [10, -1, 30] }).remind, [-1]);             // -1은 '알림 없음'
  const g = L.timeFields({ at: '9:30', rrule: 'FREQ=WEEKLY;BYDAY=MO,WE' });
  assert.deepEqual([g.at, g.dur, g.rrule], ['09:30', 60, 'FREQ=WEEKLY;BYDAY=MO,WE']);
  assert.equal('gcal' in g, false);                                                 // 구글 캘린더 칸은 이번 판에서 쓰지 않는다
});

test('저장 형식 3: 칸끼리 어긋난 값을 바로잡는다 (이번에 고침)', () => {
  assert.equal(L.timeFields({ dur: 90 }).dur, 0);                                    // 시각이 없으면 길이도 없다
  const ib = L.timeFields({ inbox: true, at: '10:00', dur: 30 });
  assert.deepEqual([ib.inbox, ib.at, ib.dur], [true, '', 0]);                         // Inbox는 날짜·시각이 없다
  const rr = L.timeFields({ inbox: true, rrule: 'FREQ=DAILY' });
  assert.deepEqual([rr.inbox, rr.rrule], [false, 'FREQ=DAILY']);                      // 반복이면 Inbox가 아니다
  const many = {};
  for (let i = 0; i < 3100; i++) many[L.addK('2020-01-01', i)] = true;
  const kept = Object.keys(L.timeFields({ doneOn: many }).doneOn);
  assert.equal(kept.length, 3000);                                                   // 너무 많으면 최근 3000개만
  assert.equal(kept.includes(L.addK('2020-01-01', 3099)), true);
  assert.equal(kept.includes('2020-01-01'), false);
});

// ---------- 음력 (v3.4) ----------
// 2020~2030년 설날·부처님오신날·추석 (월력요항 날짜) — 음력 1/1, 4/8, 8/15와 맞아야 한다
const LUNAR_KNOWN = {
  '1/1': ['2020-01-25', '2021-02-12', '2022-02-01', '2023-01-22', '2024-02-10', '2025-01-29', '2026-02-17', '2027-02-07', '2028-01-27', '2029-02-13', '2030-02-03'],
  '4/8': ['2020-04-30', '2021-05-19', '2022-05-08', '2023-05-27', '2024-05-15', '2025-05-05', '2026-05-24', '2027-05-13', '2028-05-02', '2029-05-20', '2030-05-09'],
  '8/15': ['2020-10-01', '2021-09-21', '2022-09-10', '2023-09-29', '2024-09-17', '2025-10-06', '2026-09-25', '2027-09-15', '2028-10-03', '2029-09-22', '2030-09-12']
};

test('음력: 이 Node에서 쓸 수 있고, 설날·부처님오신날·추석 33개가 맞다', () => {
  assert.equal(L.LUNAR_OK, true);
  for (const [md, ds] of Object.entries(LUNAR_KNOWN)) for (const d of ds){
    const l = L.lunarOf(d);
    assert.equal(`${l.m}/${l.d}`, md, d);
    assert.equal(l.leap, false, d);
    assert.equal(l.y, +d.slice(0, 4), d);
  }
  assert.equal(L.lunarOf('2027-02-06').m, 12);                                       // 2027년 설날 전날은 음력 12월 30일
  assert.equal(L.lunarOf('2027-02-06').d, 30);
  assert.equal(L.lunarOf('2027-02-06').y, 2026);                                     // 아직 2026 음력 해
});

test('음력: 윤달 (2023 윤2월, 2025 윤6월, 2028 윤5월)과 글자', () => {
  assert.deepEqual(L.lunarOf('2023-03-22'), { y: 2023, m: 2, d: 1, leap: true });
  assert.deepEqual(L.lunarOf('2025-07-25'), { y: 2025, m: 6, d: 1, leap: true });
  assert.deepEqual(L.lunarOf('2028-06-23'), { y: 2028, m: 5, d: 1, leap: true });
  assert.equal(L.lunarLabel(L.lunarOf('2025-07-25')), '윤6.1');
  assert.equal(L.lunarText(L.lunarOf('2026-12-20')), '음력 11월 12일');
  assert.equal(L.lunarOf('2026-02-30'), null);                                       // 없는 날
});

test('음력 해의 달 목록: 12~13달, 29·30일, 354일 안팎', () => {
  for (let y = 2020; y <= 2030; y++){
    const ms = L.lunarYear(y);
    const days = ms.reduce((s, x) => s + x.len, 0);
    const leaps = ms.filter(x => x.leap).length;
    assert.ok(ms.length === 12 + leaps && leaps <= 1, `${y}: ${ms.length}달`);
    assert.ok(ms.every(x => x.len === 29 || x.len === 30), `${y}`);
    assert.ok(leaps ? days >= 383 && days <= 385 : days >= 353 && days <= 356, `${y}: ${days}일`);
    assert.equal(ms[0].start, LUNAR_KNOWN['1/1'][y - 2020]);                           // 첫 달 1일 = 그해 설날
  }
  assert.deepEqual(L.lunarYear(2025).filter(x => x.leap).map(x => x.m), [6]);
});

test('음력 → 양력: 되돌리기, 윤달 없는 해는 평달, 29일까지인 달은 29일', () => {
  // 2025~2027년 모든 날: 양력 → 음력 → 양력이 제자리
  for (let k = '2025-01-01'; k <= '2027-12-31'; k = L.addK(k, 1)){
    const l = L.lunarOf(k);
    assert.equal(L.solarOf(l.y, l.m, l.d, l.leap), k, k);
  }
  assert.equal(L.solarOf(2026, 1, 1, false), '2026-02-17');
  assert.equal(L.solarOf(2025, 6, 1, true), '2025-07-25');                          // 윤6월 1일
  const i = L.solarInfo(2026, 6, 1, true);                                          // 2026년엔 윤6월이 없다 → 평달 6월
  assert.equal(i.leapMissing, true);
  assert.equal(i.date, L.solarOf(2026, 6, 1, false));
  const m29 = L.lunarYear(2026).find(x => x.len === 29 && !x.leap);                  // 29일까지인 달의 30일 → 29일
  const c = L.solarInfo(2026, m29.m, 30, false);
  assert.equal(c.clamped, true);
  assert.equal(c.date, L.addK(m29.start, 28));
  assert.equal(L.solarOf(1900, 1, 1, false), null);                                 // 범위 밖
});

test('공휴일: 2026·2027년은 규칙으로 계산해도 우주항공청 월력요항과 같다 (선거일만 빼고)', () => {
  for (const Y of [2026, 2027]){
    const off = Object.fromEntries(Object.entries(L.HOLI_OFFICIAL).filter(([k, v]) => k.startsWith(`${Y}-`) && !/선거/.test(v)));
    assert.deepEqual(Object.fromEntries(Object.entries(L.calcHolidays(Y, {})).sort()), Object.fromEntries(Object.entries(off).sort()), `${Y}`);
  }
  assert.equal(L.holidaysOf(2026)['2026-06-03'], '지방선거');                         // 실제 쓰는 값은 월력요항 그대로
});

test('공휴일: 2014~2025년 실제 대체공휴일 21번을 맞히고, 없던 대체공휴일은 만들지 않는다', () => {
  const SUBS = ['2014-09-10', '2015-09-29', '2016-02-10', '2017-01-30', '2017-10-06', '2018-05-07', '2018-09-26', '2019-05-06',
    '2020-01-27', '2021-08-16', '2021-10-04', '2021-10-11', '2022-09-12', '2022-10-10', '2023-01-24', '2023-05-29',
    '2024-02-12', '2024-05-06', '2025-03-03', '2025-05-06', '2025-10-08'];
  const got = [];
  for (let Y = 2014; Y <= 2025; Y++) for (const [k, v] of Object.entries(L.holidaysOf(Y))) if (v === '대체공휴일') got.push(k);
  assert.deepEqual(got.sort(), SUBS);
  assert.equal(L.holidaysOf(2025)['2025-05-05'], '어린이날·부처님오신날');              // 같은 날 겹치면 이름을 함께, 대체는 하루(5/6)
  assert.equal(L.holidaysOf(2021)['2021-12-25'], '성탄절');                              // 성탄절 대체는 2023년부터
  assert.equal(L.holidaysOf(2022)['2022-12-26'], undefined);
  assert.equal(L.holidaysOf(2025)['2025-01-27'], '임시공휴일');                           // 지난 임시공휴일·선거일은 따로 적어 둠
  assert.equal(L.holidaysOf(2024)['2024-04-10'], '국회의원선거');
});

test('공휴일: 2028년 이후도 계산 — 설날·추석·부처님오신날과 대체공휴일', () => {
  const h = L.holidaysOf(2028);
  assert.equal(h['2028-01-27'], '설날');                                                  // 한국 시간으로 1월 27일 (중국 설날은 26일)
  assert.equal(h['2028-10-03'], '개천절·추석');
  assert.equal(h['2028-10-05'], '대체공휴일');                                            // 추석 연휴가 개천절과 겹쳐 연휴 다음 평일
  assert.equal(h['2028-05-02'], '부처님오신날');
  assert.equal(Object.keys(h).length, 17);
  const h29 = L.holidaysOf(2029);                                                         // 어린이날 토 → 5/7, 부처님오신날 일 → 5/21, 추석 일 → 9/24
  assert.deepEqual(Object.keys(h29).filter(k => h29[k] === '대체공휴일').sort(), ['2029-05-07', '2029-05-21', '2029-09-24']);
  assert.equal(L.holidaysOf(2033)['2033-07-18'], '대체공휴일');                          // 제헌절(일) 대체
  assert.deepEqual(L.holidaysOf(2013), {});                                               // 범위 밖
  assert.deepEqual(L.holidaysOf(2100), {});
  assert.equal(L.holidaysOf(2030), L.holidaysOf('2030'));                                 // 해마다 한 번만 계산(같은 객체)
});

test('시간표 접기: 2시간 넘게 빈 시간은 한 줄로, 1시간 빈 시간과 지금 시각은 그대로', () => {
  const items = [[600, 660], [840, 930], [1050, 1095], [1140, 1260]].map(([s, e]) => ({ s, e }));   // 10–11, 14–15:30, 17:30–18:15, 19–21
  const sg = L.tlSegments(items, [570], 9, 22, 56, 34, true);                                         // 지금 9:30
  assert.deepEqual(sg.map(g => [g.a, g.b, g.gap]), [[540, 660, false], [660, 840, true], [840, 1320, false]]);   // 11–14시만 접힘, 16시대는 남김
  assert.equal(sg[2].y + sg[2].h, 112 + 34 + 448);                                                    // 728px → 594px
  for (const m of [540, 600, 660, 700, 840, 1000, 1260, 1320]) assert.ok(Math.abs(L.tlMin(sg, L.tlY(sg, m)) - m) < 1e-9, `${m}`);
  assert.equal(L.tlY(sg, 840), 146);                                                                  // 접힌 칸 바로 아래가 14:00
  const full = L.tlSegments(items, [570], 9, 22, 56, 34, false);                                      // 펼치면 한 칸
  assert.deepEqual(full.map(g => [g.a, g.b, g.h]), [[540, 1320, 728]]);
  const keepNow = L.tlSegments(items, [750], 9, 22, 56, 34, true);                                    // 지금이 12:30이면 12시대는 접지 않음
  assert.ok(!keepNow.some(g => g.gap && g.a <= 750 && 750 < g.b));
  assert.equal(L.tlSegments([{ s: 600, e: 1260 }], [], 9, 22, 56, 34, true).some(g => g.gap), false); // 빈 시간이 없으면 접을 것도 없음
});

test('공부 시간(v3.7): 시각 → 시간대, 글자 모양', () => {
  assert.equal(L.partOf('06:30'), 'am');
  assert.equal(L.partOf('11:59'), 'am');
  assert.equal(L.partOf('12:00'), 'pm');                 // 정오부터 오후
  assert.equal(L.partOf('17:59'), 'pm');
  assert.equal(L.partOf('18:00'), 'eve');                // 18시부터 저녁
  assert.equal(L.partOf(''), '');
  assert.equal(L.partOf('25:00'), '');
  assert.equal(L.fmtStudy(0), '0분');
  assert.equal(L.fmtStudy(59), '0분');                   // 1분이 안 되면 0분
  assert.equal(L.fmtStudy(60), '1분');
  assert.equal(L.fmtStudy(4523), '1시간 15분');           // 초는 버림
  assert.equal(L.fmtStudy(3 * 3600), '3시간');
  assert.equal(L.fmtStudy(-5), '0분');
  assert.equal(L.fmtClk(0), '0:00:00');
  assert.equal(L.fmtClk(307), '0:05:07');                // 시각(5:07)과 헷갈리지 않게 언제나 시:분:초
  assert.equal(L.fmtClk(3600), '1:00:00');
  assert.equal(L.fmtClk(4523.9), '1:15:23');            // 소수점 아래는 버림
  assert.equal(L.fmtClk(36000 + 61), '10:01:01');
});

test('공부 시간(v3.7): 목표를 "이번에" 채웠을 때만 도장', () => {
  const g = 3 * 3600;
  assert.equal(L.crossed(3599 * 3, 3 * 3600, g), true);   // 못 미침 → 채움
  assert.equal(L.crossed(0, g + 50, g), true);
  assert.equal(L.crossed(g, g + 600, g), false);          // 이미 채운 뒤 더 공부: 다시 찍지 않음
  assert.equal(L.crossed(100, g - 1, g), false);          // 아직 못 채움
  assert.equal(L.crossed(0, 99999, 0), false);            // 목표가 없으면 도장 없음
});
