{
'use strict';
/* =====================================================================
   0. 기본 도구
   ===================================================================== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
// 사용자가 입력한 글자는 HTML로 해석되지 않게 바꿔서 넣는다 (보안)
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// 스크립트가 실행됐으니 '미리보기라 실행 안 됨' 안내를 지운다
document.getElementById('nojs')?.remove();

/* =====================================================================
   1. 날짜 도구 — 날짜는 'YYYY-MM-DD' 문자열(키)로 다룬다
   ===================================================================== */
const pad = n => String(n).padStart(2, '0');
const fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addK = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return fmt(d); };
const gap = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);   // b - a (일 수)
const todayK = () => fmt(new Date());
const isK = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && fmt(parse(v)) === v;
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const wdOf = s => parse(s).getDay();
const md = s => `${+s.slice(5, 7)}.${+s.slice(8)}`;
const mdw = s => `${md(s)}(${WD[wdOf(s)]})`;
const clampK = (d, a, b) => d < a ? a : d > b ? b : d;
// 설정한 '한 주의 시작 요일'에 맞춰 그 주의 첫날을 구한다
const weekStartOf = s => addK(s, -((wdOf(s) - S.set.weekStart + 7) % 7));
// 그 주가 몇 월 몇째 주인지 (주의 가운데 날짜가 속한 달 기준)
function weekLabel(ws){
  const mid = addK(ws, 3);
  const n = gap(weekStartOf(mid.slice(0, 8) + '01'), ws) / 7 + 1;
  return { y: +mid.slice(0, 4), m: +mid.slice(5, 7), n };
}

/* =====================================================================
   2. 공휴일 — 우주항공청 월력요항 기준 (2026·2027년)
   ===================================================================== */
const HOLI = {
  '2026-01-01':'신정', '2026-02-16':'설날 연휴', '2026-02-17':'설날', '2026-02-18':'설날 연휴',
  '2026-03-01':'삼일절', '2026-03-02':'대체공휴일', '2026-05-01':'노동절', '2026-05-05':'어린이날',
  '2026-05-24':'부처님오신날', '2026-05-25':'대체공휴일', '2026-06-03':'지방선거', '2026-06-06':'현충일',
  '2026-07-17':'제헌절', '2026-08-15':'광복절', '2026-08-17':'대체공휴일', '2026-09-24':'추석 연휴',
  '2026-09-25':'추석', '2026-09-26':'추석 연휴', '2026-10-03':'개천절', '2026-10-05':'대체공휴일',
  '2026-10-09':'한글날', '2026-12-25':'성탄절',
  '2027-01-01':'신정', '2027-02-06':'설날 연휴', '2027-02-07':'설날', '2027-02-08':'설날 연휴',
  '2027-02-09':'대체공휴일', '2027-03-01':'삼일절', '2027-05-01':'노동절', '2027-05-03':'대체공휴일',
  '2027-05-05':'어린이날', '2027-05-13':'부처님오신날', '2027-06-06':'현충일', '2027-07-17':'제헌절',
  '2027-07-19':'대체공휴일', '2027-08-15':'광복절', '2027-08-16':'대체공휴일', '2027-09-14':'추석 연휴',
  '2027-09-15':'추석', '2027-09-16':'추석 연휴', '2027-10-03':'개천절', '2027-10-04':'대체공휴일',
  '2027-10-09':'한글날', '2027-10-11':'대체공휴일', '2027-12-25':'성탄절', '2027-12-27':'대체공휴일'
};
const holiday = s => S.set.holidays ? HOLI[s] : undefined;

/* =====================================================================
   3. 기본값
   ===================================================================== */
const COLORS = ['파랑', '주황', '청록', '노랑', '분홍', '초록', '보라', '빨강'];
const EV_TYPES = { '기념일': 4, '시험': 6, '마감': 7, '약속': 5, '기타': -1 };   // 주요 날짜 종류 → 색 번호
const PRIO = { h: '높음', m: '보통', l: '낮음' };
const PRIO_ORDER = { h: 0, m: 1, l: 2, '': 3 };
const STATE_TXT = { done: '완료', late: '지연', doing: '진행 중', todo: '시작 전' };
const defaults = () => ({
  kind: 'settings', weekStart: 0, holidays: true, introDone: false, lastCat: 'work', stamp: 'check', lastBackup: '', vibrate: true,
  cats: [{ id: 'work', name: '업무', c: 0 }, { id: 'study', name: '공부', c: 1 }, { id: 'life', name: '개인', c: 2 }, { id: 'health', name: '건강', c: 3 }]
});
// ---- 루틴 (마이루틴 벤치마킹) ----
const PARTS = [['am', '아침'], ['pm', '오후'], ['eve', '저녁'], ['any', '언제든']];
const PART_NAME = Object.fromEntries(PARTS);
const PART_ORDER = { am: 0, pm: 1, eve: 2, any: 3 };
const R_STATE_TXT = { done: '달성', part: '하는 중', rest: '쉼', miss: '못 함', todo: '아직', off: '쉬는 요일' };
const MOODS = [[1, '최악', 'var(--late)'], [2, '별로', 'var(--c1)'], [3, '보통', 'var(--cx)'], [4, '좋음', 'var(--c2)'], [5, '최고', 'var(--ok)']];
// 루틴을 마치면 찍히는 도장 모양 (설정에서 고름)
const STAMPS = {
  check: '<path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.6 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" fill="currentColor"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.8z" fill="currentColor"/>',
  flower: '<g fill="currentColor"><circle cx="12" cy="6.6" r="3.3"/><circle cx="17.1" cy="10.3" r="3.3"/><circle cx="15.2" cy="16.3" r="3.3"/><circle cx="8.8" cy="16.3" r="3.3"/><circle cx="6.9" cy="10.3" r="3.3"/></g><circle cx="12" cy="12" r="2.7" fill="#fff" opacity=".55"/>',
  smile: '<circle cx="12" cy="12" r="8.4" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="9" cy="10" r="1.4" fill="currentColor"/><circle cx="15" cy="10" r="1.4" fill="currentColor"/><path d="M8.3 14.1c1.9 2.3 5.5 2.3 7.4 0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'
};
const STAMP_NAME = { check: '체크', heart: '하트', star: '별', flower: '꽃', smile: '웃음' };
const stampSvg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${STAMPS[Object.hasOwn(STAMPS, k) ? k : 'check']}</svg>`;
// 추천 루틴: [묶음 이름, [[이름, 시간대, 하루 목표 횟수, 분류]]]
const TEMPLATES = [
  ['하루를 여는 루틴', [['물 한 잔 마시기', 'am', 1, 'health'], ['이불 정리하기', 'am', 1, 'life'], ['스트레칭 5분', 'am', 1, 'health'], ['오늘 할 일 확인하기', 'am', 1, 'work']]],
  ['건강', [['물 8잔 마시기', 'any', 8, 'health'], ['걷기 30분', 'any', 1, 'health'], ['영양제 챙겨 먹기', 'am', 1, 'health'], ['운동 30분', 'eve', 1, 'health']]],
  ['공부와 성장', [['영어 단어 30개', 'pm', 1, 'study'], ['책 20쪽 읽기', 'eve', 1, 'study'], ['강의 1강 듣기', 'pm', 1, 'study']]],
  ['마음 챙김', [['감사 일기 3줄', 'eve', 1, 'life'], ['명상 5분', 'am', 1, 'life'], ['자기 전 휴대폰 멀리 두기', 'eve', 1, 'life']]],
  ['하루 마무리', [['하루 돌아보기', 'eve', 1, 'life'], ['내일 계획 세우기', 'eve', 1, 'work']]]
];
const IC = {
  more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="2.1" fill="currentColor"/><circle cx="12" cy="12" r="2.1" fill="currentColor"/><circle cx="19" cy="12" r="2.1" fill="currentColor"/></svg>',
  check: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 8.6l3 3 6.6-7.4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  flag: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 14.5V2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M4.6 2.6h8l-2 3 2 3h-8z" fill="currentColor"/></svg>',
  up: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1.5l4.5 7h-9z" fill="currentColor"/></svg>',
  down: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 10.5l-4.5-7h9z" fill="currentColor"/></svg>',
  unfold: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};

/* =====================================================================
   4. 앱 상태 — 화면은 언제나 이 상태(S)를 보고 다시 그린다
   ===================================================================== */
const S = {
  view: 'month',          // 'day'(휴대폰 하루) | 'month' | 'week' | 'routine'
  today: todayK(),
  cursor: todayK(),       // 보고 있는 달·주의 기준 날짜
  sel: todayK(),          // 선택한 날짜 (하루 페이지)
  open: null,             // 펼친 할 일 id
  openR: null,            // 루틴 화면에서 펼친 루틴 id
  ra: null,               // 루틴 '⋯' 창에서 다루는 { id, d, memo }
  tasks: new Map(), events: new Map(), memos: new Map(), routines: new Map(),
  set: defaults(),
  sample: false, smp: { tasks: [], events: [], routines: [], memos: new Map() },
  ready: false, note: '', noteAct: '', tabLost: false, tabBlocked: false, editId: null, editEv: null, editR: null, drag: null, install: null, bip: null, persistAsked: false
};
// 휴대폰인지 (하단 탭 화면) — CSS의 @media(max-width:700px)와 같은 기준
const PHONE_MQ = '(max-width: 700px)';
const isPhone = () => matchMedia(PHONE_MQ).matches;
try {
  const v = localStorage.getItem('todo-planner-view');
  if (['day', 'month', 'week', 'routine'].includes(v)) S.view = v;
  else if (isPhone()) S.view = 'day';
} catch (e) { if (isPhone()) S.view = 'day'; }
// 넓은 화면에는 '하루' 탭이 없으니(오른쪽에 늘 보임) 달력에는 월간을 그린다
const bview = () => S.view === 'day' && !isPhone() ? 'month' : S.view;

/* =====================================================================
   5. 데이터 정리 — 저장소에서 온 값은 형식을 확인하고 쓴다
   ===================================================================== */
const str = (v, max) => typeof v === 'string' ? v.slice(0, max) : '';
function normTask(v){
  const t = {
    kind: 'task', id: str(v.id, 64) || uid(), title: str(v.title, 200) || '(제목 없음)',
    cat: str(v.cat, 64), prio: ['h', 'm', 'l'].includes(v.prio) ? v.prio : '',
    start: isK(v.start) ? v.start : S.today, due: '',
    steps: Array.isArray(v.steps) ? v.steps.filter(x => x && typeof x === 'object').slice(0, 50).map(x => ({ t: str(x.t, 200), done: !!x.done })) : [],
    progress: clamp(Math.round(Number(v.progress) || 0), 0, 100),
    done: !!v.done, doneAt: isK(v.doneAt) ? v.doneAt : null,
    memo: str(v.memo, 5000), logs: {}, hist: {}, created: Number(v.created) || Date.now(), sample: !!v.sample
  };
  t.due = isK(v.due) && v.due >= t.start ? v.due : t.start;
  if (v.logs && typeof v.logs === 'object') for (const [k, x] of Object.entries(v.logs)) if (isK(k) && typeof x === 'string' && x) t.logs[k] = x.slice(0, 5000);
  if (v.hist && typeof v.hist === 'object') for (const [k, x] of Object.entries(v.hist)) if (isK(k) && Number.isFinite(+x)) t.hist[k] = clamp(+x, 0, 100);
  return t;
}
function normEvent(v){
  return {
    kind: 'event', id: str(v.id, 64) || uid(), title: str(v.title, 100) || '(이름 없음)',
    date: isK(v.date) ? v.date : S.today, type: Object.hasOwn(EV_TYPES, v.type) ? v.type : '기타',
    yearly: !!v.yearly, memo: str(v.memo, 2000), sample: !!v.sample
  };
}
function normSet(v){
  const d = defaults();
  if (!v || typeof v !== 'object') return d;
  d.weekStart = v.weekStart === 1 ? 1 : 0;
  d.holidays = v.holidays !== false;
  d.introDone = !!v.introDone;
  if (Array.isArray(v.cats)) d.cats = v.cats.filter(c => c && typeof c === 'object' && str(c.id, 64) && str(c.name, 20))
    .slice(0, 30).map(c => ({ id: str(c.id, 64), name: str(c.name, 20), c: Number.isInteger(c.c) && c.c >= 0 && c.c < 8 ? c.c : 0 }));
  d.lastCat = str(v.lastCat, 64);
  d.stamp = Object.hasOwn(STAMPS, v.stamp) ? v.stamp : 'check';
  d.lastBackup = isK(v.lastBackup) ? v.lastBackup : '';
  d.vibrate = v.vibrate !== false;
  return d;
}
// 루틴: log는 날짜별 기록 { n: 한 횟수, rest: 쉼, memo: 짧은 메모 }
function normRoutine(v){
  const r = {
    kind: 'routine', id: str(v.id, 64) || uid(), title: str(v.title, 60) || '(이름 없음)',
    part: Object.hasOwn(PART_NAME, v.part) ? v.part : 'any',
    days: Array.isArray(v.days) ? [...new Set(v.days.filter(x => Number.isInteger(x) && x >= 0 && x <= 6))].sort((a, b) => a - b) : [],
    goal: clamp(Math.round(Number(v.goal) || 1), 1, 20), cat: str(v.cat, 64),
    start: isK(v.start) ? v.start : S.today, end: isK(v.end) ? v.end : '',
    memo: str(v.memo, 1000), order: Number(v.order) || 0, created: Number(v.created) || Date.now(), sample: !!v.sample, log: {}
  };
  if (!r.days.length) r.days = [0, 1, 2, 3, 4, 5, 6];
  if (v.log && typeof v.log === 'object'){
    for (const [k, x] of Object.entries(v.log)){
      if (!isK(k) || !x || typeof x !== 'object') continue;
      const e = { n: clamp(Math.round(Number(x.n) || 0), 0, 99), rest: !!x.rest, memo: str(x.memo, 300) };
      if (e.n || e.rest || e.memo) r.log[k] = e;
    }
  }
  return r;
}
const normMemo = v => ({ kind: 'memo', date: v.date, text: str(v.text, 5000), mood: [1, 2, 3, 4, 5].includes(v.mood) ? v.mood : 0 });

/* =====================================================================
   6. 저장소 — ① Claude 아티팩트 DB(로그인 계정별 개인 공간)
                ② 안 되면 이 기기의 IndexedDB (홈 화면 앱·내려받은 파일로 열 때)
                ③ 그것도 안 되면 localStorage, 마지막은 메모리(새로고침 시 사라짐)
   ===================================================================== */
const LS_KEY = 'todo-planner-v1';
const Store = { kind: 'loading', col: null, unsub: null, local: {}, dl: null };
const pend = new Map();          // 아직 DB에 쓰지 않은 변경: 키 → 문서(null이면 삭제)
let pumping = false, lsTimer = 0;
const SYNC_TXT = { loading: '불러오는 중', db: '자동 저장', slow: '연결 확인 중', idb: '이 기기에 저장', local: '이 브라우저에 저장', memory: '저장 안 됨' };
const isLocalKind = () => ['idb', 'local', 'memory'].includes(Store.kind);
function setSync(k){
  const el = $('#sync');
  let s = k, txt = SYNC_TXT[k];
  if (CLOUD && Cloud.on && (k === 'idb' || k === 'local')){
    [s, txt] = {
      offline: ['cloudoff', '오프라인 · 기기에 저장'], limit: ['cloudoff', '오늘은 기기에만 저장'], error: ['cloudoff', '다시 맞추는 중'],
      unauth: ['cloudstop', '기기 연결 멈춤'], quota: ['cloudstop', '서버 공간 가득'], full: ['cloudstop', '서버 공간 가득']
    }[Cloud.state] || ['cloud', '모든 기기에 저장'];
  }
  el.dataset.s = s;
  if (el.textContent !== txt) el.textContent = txt;
}

// ---- IndexedDB: 기기 안의 저장소. localStorage보다 넉넉하고, 홈 화면 앱(PWA)에서 오래 유지된다 ----
const IDB = { db: null };
IDB.open = () => new Promise((res, rej) => {
  if (!('indexedDB' in window)) return rej(new Error('IndexedDB 없음'));
  const q = indexedDB.open('todo-planner', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('kv');
  q.onsuccess = () => { IDB.db = q.result; res(IDB.db); };
  q.onerror = () => rej(q.error);
  q.onblocked = () => rej(new Error('blocked'));
});
IDB.get = key => new Promise((res, rej) => {
  const q = IDB.db.transaction('kv', 'readonly').objectStore('kv').get(key);
  q.onsuccess = () => res(q.result);
  q.onerror = () => rej(q.error);
});
IDB.set = (key, val) => new Promise((res, rej) => {
  const tx = IDB.db.transaction('kv', 'readwrite');
  tx.objectStore('kv').put(val, key);
  tx.oncomplete = () => res();
  tx.onerror = () => rej(tx.error);
  tx.onabort = () => rej(tx.error);
});
// 여러 값을 한 묶음(트랜잭션)으로: 기록과 연결 정보가 함께 저장되거나 함께 실패한다
IDB.setMany = entries => new Promise((res, rej) => {
  const tx = IDB.db.transaction('kv', 'readwrite');
  const os = tx.objectStore('kv');
  for (const [k, v] of entries) os.put(v, k);
  tx.oncomplete = () => res();
  tx.onerror = () => rej(tx.error);
  tx.onabort = () => rej(tx.error);
});
IDB.del = key => new Promise((res, rej) => {
  const tx = IDB.db.transaction('kv', 'readwrite');
  tx.objectStore('kv').delete(key);
  tx.oncomplete = () => res();
  tx.onerror = () => rej(tx.error);
});
const lsWorks = () => { try { localStorage.setItem('todo-planner-test', '1'); localStorage.removeItem('todo-planner-test'); return true; } catch (e) { return false; } };
function lsRead(){
  try { const raw = localStorage.getItem(LS_KEY); if (raw){ const v = JSON.parse(raw); if (v && typeof v === 'object' && !Array.isArray(v)) return v; } } catch (e) {}
  return null;
}
// 기기 안 저장소 열기: IndexedDB → localStorage → 메모리 순으로 시도
async function openLocalStore(){
  try {
    await IDB.open();
    let data = await IDB.get('docs');
    if (!data){ data = lsRead(); if (data) await IDB.set('docs', data); }   // 예전 버전(localStorage) 데이터 옮기기
    return { kind: 'idb', data: data || {} };
  } catch (e) { IDB.db = null; }
  if (lsWorks()) return { kind: 'local', data: lsRead() || {} };
  return { kind: 'memory', data: {} };
}

function persist(key, obj){
  if (Store.kind === 'db'){
    pend.delete(key);
    pend.set(key, obj ? clone(obj) : null);
    pump();
  } else if (Store.kind === 'idb' || Store.kind === 'local'){
    if (obj) Store.local[key] = clone(obj); else delete Store.local[key];
    if (CLOUD) cloudMark(key);
    clearTimeout(lsTimer);
    lsTimer = setTimeout(saveLocal, 250);
  }
}
async function saveLocal(){
  lsTimer = 0;
  if (S.tabLost) return;                       // 다른 탭이 쓰기 시작했으면 이 탭은 저장하지 않는다
  try {
    const withCloud = CLOUD && Cloud.on;
    if (Store.kind === 'idb') await IDB.setMany(withCloud ? [['docs', Store.local], ['cloud', cloudMeta()]] : [['docs', Store.local]]);
    else {
      localStorage.setItem(LS_KEY, JSON.stringify(Store.local));
      if (withCloud) localStorage.setItem(CLOUD_LS, JSON.stringify(cloudMeta()));
    }
    askPersist();
  } catch (e) {
    toast('이 기기 저장 공간에 쓰지 못했어요. 설정에서 백업 파일을 저장해 주세요.');
  }
}
// 브라우저가 저장소를 함부로 지우지 않도록 '영구 저장'을 한 번 요청 (지원하는 브라우저만)
function askPersist(){
  if (S.persistAsked || !navigator.storage || !navigator.storage.persist) return;
  S.persistAsked = true;
  navigator.storage.persisted().then(p => p || navigator.storage.persist()).catch(() => {});
}
// DB 쓰기는 한 번에 하나씩, 같은 문서는 마지막 내용만 보낸다
async function pump(){
  if (pumping) return;
  pumping = true;
  let retried = false;
  while (pend.size && Store.kind === 'db'){
    const [key, obj] = pend.entries().next().value;
    try {
      const ref = Store.col.doc(key);
      if (obj) await ref.set(obj); else await ref.delete();
      retried = false;
      if (pend.get(key) === obj) pend.delete(key);
    } catch (e){
      const code = e && e.code;
      if (code === 'unavailable' && !retried){ retried = true; await sleep(500 + Math.random() * 1000); continue; }
      retried = false;
      if (['invalid_argument', 'revoked', 'not_granted', 'capability_disabled', 'capability_removed', 'transform_error'].includes(code)){
        fallbackLocal('계정 저장소에 쓸 수 없어 이 기기에 저장하도록 바꿨어요.');
        break;
      }
      if (pend.get(key) === obj) pend.delete(key);
      toast(code === 'quota_exceeded' ? '저장 공간이 가득 찼어요. 지난 할 일이나 기록을 지우면 다시 저장돼요.' : '저장하지 못한 변경이 있어요. 잠시 뒤 다시 시도해 주세요.');
    }
  }
  pumping = false;
}
async function initStore(){
  const c = window.claude;
  if (c && typeof c.use === 'function'){
    c.use('downloads').then(d => { Store.dl = d; }, () => {});
    initDesktop(c);
    try {
      const [db, user] = await Promise.all([c.use('db'), c.use('user')]);
      const id = db && user ? await user.id() : null;
      if (db && id){ startDb(db, id); return; }
    } catch (e) {}
    startLocal('Claude 계정 저장소에 연결되지 않아 이 기기에만 저장돼요. 보통 Claude에 로그인하지 않은 채 열었을 때 이렇게 돼요. 로그인한 뒤 다시 열면 PC와 휴대폰이 같은 기록을 써요.');
  } else {
    startLocal('');
  }
}
function startDb(db, id){
  Store.kind = 'db';
  Store.col = db.collection('data/users/' + id);    // 이 계정만 읽고 쓰는 개인 공간
  let first = true, fresh = false;
  const timer = setTimeout(() => {
    if (fresh) return;
    setSync('slow');
    if (first){ first = false; ingest([]); boot(); }
  }, 10000);
  Store.unsub = Store.col.onSnapshot(snap => {
    ingest(snap.docs.filter(d => d.exists).map(d => [d.id, d.data()]));
    if (!snap.metadata.fromCache && !fresh){ fresh = true; clearTimeout(timer); setSync('db'); }
    if (first){ first = false; boot(); } else render();
  }, () => {
    clearTimeout(timer);
    if (first){ first = false; Store.unsub = null; startLocal('계정 저장소에 연결하지 못해 이 기기에 저장합니다.'); return; }
    fallbackLocal('계정 저장소 연결이 끊겨 이 기기에 저장하도록 바꿨어요.');
  });
}
async function startLocal(note){
  await tabLock();                             // 다른 탭에서 쓰는 중이면 여기서 기다린다 (17-2 끝부분)
  const { kind, data } = await openLocalStore();
  Store.kind = kind;
  Store.local = data;
  S.note = kind === 'memory' ? '이 화면에서는 저장할 수 없어요. 새로고침하면 사라지니 설정에서 백업을 받아 두세요.' : note;
  ingest(Object.entries(data));
  setSync(Store.kind);
  boot();
  if (CLOUD) cloudInit();
}
async function fallbackLocal(msg){
  if (Store.unsub){ try { Store.unsub(); } catch (e) {} Store.unsub = null; }
  Store.kind = 'loading';                      // 옮기는 동안 DB 쓰기 중단
  const docs = currentDocs();
  pend.clear();
  const { kind } = await openLocalStore();
  Store.kind = kind;
  Store.local = docs;
  if (kind !== 'memory') saveLocal();
  S.note = msg;
  setSync(Store.kind);
  toast(msg);
  render();
}
// 저장소 문서들 → 앱 상태. 아직 쓰는 중인 변경(pend)이 있으면 그것을 우선한다
function ingest(entries){
  const docs = new Map(entries);
  for (const [k, v] of pend) v ? docs.set(k, v) : docs.delete(k);
  S.tasks.clear(); S.events.clear(); S.memos.clear(); S.routines.clear();
  let set = null;
  for (const [k, v] of docs){
    if (!v || typeof v !== 'object') continue;
    if (v.kind === 'task' && k === 't_' + v.id) S.tasks.set(v.id, normTask(v));
    else if (v.kind === 'event' && k === 'e_' + v.id) S.events.set(v.id, normEvent(v));
    else if (v.kind === 'routine' && k === 'r_' + v.id) S.routines.set(v.id, normRoutine(v));
    else if (v.kind === 'memo' && isK(v.date) && k === 'm_' + v.date) S.memos.set(v.date, normMemo(v));
    else if (k === 'settings') set = v;
  }
  S.set = normSet(set);
  // 아무 기록도 없는 첫 방문이면 체험용 예시를 보여 준다 (저장하지 않음)
  S.sample = !S.set.introDone && !S.tasks.size && !S.events.size && !S.memos.size && !S.routines.size;
  if (S.sample && !S.smp.tasks.length) makeSamples();
}
function currentDocs(){
  const o = {};
  for (const t of S.tasks.values()) o['t_' + t.id] = clone(t);
  for (const e of S.events.values()) o['e_' + e.id] = clone(e);
  for (const r of S.routines.values()) o['r_' + r.id] = clone(r);
  for (const m of S.memos.values()) o['m_' + m.date] = clone(m);
  o.settings = clone(S.set);
  return o;
}
function boot(){
  S.ready = true;
  render(true);
}

/* =====================================================================
   7. 계산 — 진척도, 상태, 계획 대비, 반복 기념일
   ===================================================================== */
const tasksAll = () => S.sample ? [...S.tasks.values(), ...S.smp.tasks] : [...S.tasks.values()];
const eventsAll = () => S.sample ? [...S.events.values(), ...S.smp.events] : [...S.events.values()];
const findTask = id => S.tasks.get(id) || (S.sample ? S.smp.tasks.find(t => t.id === id) : undefined);
const findEvent = id => S.events.get(id) || (S.sample ? S.smp.events.find(e => e.id === id) : undefined);
// 진척도: 완료면 100, 세부 단계가 있으면 완료 비율, 없으면 직접 입력한 값
const pct = t => t.done ? 100 : t.steps.length ? Math.round(t.steps.filter(s => s.done).length / t.steps.length * 100) : t.progress;
const activeOn = (t, d) => t.start <= d && d <= t.due;
function stateOf(t){
  if (t.done) return 'done';
  if (t.due < S.today) return 'late';
  return pct(t) > 0 ? 'doing' : 'todo';
}
// 계획 진척도: 시작일~목표 일자 중 ref 날짜까지 지난 날의 비율
// (오늘은 아직 진행 중이라 빼고 센다. 지난 날짜가 기준이면 그날까지 포함)
function expectedPct(t, ref){
  const total = gap(t.start, t.due) + 1;
  const passed = clamp(gap(t.start, ref) + (ref < S.today ? 1 : 0), 0, total);
  return Math.round(passed / total * 100);
}
// 그 날짜 기준 진척도 (변경할 때마다 남긴 기록 hist에서 찾음)
function pctAt(t, d){
  if (t.done && t.doneAt && t.doneAt <= d) return 100;
  let best = null;
  for (const k in t.hist) if (k <= d && (best === null || k > best)) best = k;
  return best ? t.hist[best] : 0;
}
function lastBelow100(t){
  const keys = Object.keys(t.hist).sort().reverse();
  for (const k of keys) if (t.hist[k] < 100) return t.hist[k];
  return 0;
}
const catOf = id => S.set.cats.find(c => c.id === id);
const catVar = c => c ? `var(--c${c.c})` : 'var(--cx)';
const evColor = e => EV_TYPES[e.type] >= 0 ? `var(--c${EV_TYPES[e.type]})` : 'var(--cx)';
const evOn = d => eventsAll().filter(e => e.date === d || (e.yearly && e.date < d && e.date.slice(5) === d.slice(5)));
function nextOcc(e){
  if (!e.yearly || e.date >= S.today) return e.date;
  for (let y = +S.today.slice(0, 4); y < +S.today.slice(0, 4) + 9; y++){
    const k = y + e.date.slice(4);
    if (isK(k) && k >= S.today) return k;
  }
  return null;
}
function upcoming(n){
  return eventsAll().map(e => ({ e, d: nextOcc(e) })).filter(x => x.d && x.d >= S.today)
    .sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0).slice(0, n);
}
const sortTasks = list => list.sort((a, b) => (a.done - b.done) || (PRIO_ORDER[a.prio] - PRIO_ORDER[b.prio]) || (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || (a.created - b.created));
const memoOf = d => S.memos.get(d) || (S.sample ? S.smp.memos.get(d) : undefined);

// ---- 루틴 계산 ----
const routinesAll = () => S.sample ? [...S.routines.values(), ...S.smp.routines] : [...S.routines.values()];
const findRoutine = id => S.routines.get(id) || (S.sample ? S.smp.routines.find(r => r.id === id) : undefined);
// 루틴 색: 분류 색, 분류가 없으면 표지의 파란색
const rColor = r => { const c = catOf(r.cat); return c ? catVar(c) : 'var(--cover)'; };
const sortRoutines = list => list.sort((a, b) => (PART_ORDER[a.part] - PART_ORDER[b.part]) || (a.order - b.order) || (a.created - b.created));
// 그 날 해야 하는 루틴인가: 시작일 이후, 그만둔 날 이전, 반복 요일에 해당
const onDay = (r, d) => r.start <= d && (!r.end || d <= r.end) && r.days.includes(wdOf(d));
// 그 날의 상태: done 달성 / part 하는 중 / rest 쉼 / miss 못 함 / todo 아직 / off 쉬는 요일
function rState(r, d){
  if (!onDay(r, d)) return 'off';
  const e = r.log[d];
  if (e && e.rest) return 'rest';
  const n = e ? e.n : 0;
  if (n >= r.goal) return 'done';
  if (n > 0) return 'part';
  return d < S.today ? 'miss' : 'todo';
}
// 루틴 신호등: g 다 함 / y 일부 / r 못 함 / s 모두 쉼 / n 아직(오늘) / null 루틴 없음·미래
function dayLight(d){
  if (d > S.today) return null;
  const rs = routinesAll().filter(r => onDay(r, d));
  if (!rs.length) return null;
  let done = 0, rest = 0, part = 0;
  for (const r of rs){ const s = rState(r, d); if (s === 'done') done++; else if (s === 'rest') rest++; else if (s === 'part') part++; }
  const total = rs.length - rest;
  if (!total) return { k: 's', done, total, txt: '모두 쉼' };
  if (done === total) return { k: 'g', done, total, txt: '다 함' };
  if (done || part) return { k: 'y', done, total, txt: '일부 함' };
  return d < S.today ? { k: 'r', done, total, txt: '못 함' } : { k: 'n', done, total, txt: '아직' };
}
// 연속 달성: 오늘부터 거꾸로 '해야 하는 날'만 센다. 쉼과 쉬는 요일은 건너뛰고, 오늘 아직이면 어제부터
function streak(r){
  let n = 0, d = S.today, guard = 0;
  if (rState(r, d) !== 'done') d = addK(d, -1);
  while (d >= r.start && guard++ < 1000){
    const s = rState(r, d);
    if (s === 'done') n++;
    else if (s !== 'off' && s !== 'rest') break;
    d = addK(d, -1);
  }
  return n;
}
function bestStreak(r){
  let best = 0, cur = 0, guard = 0;
  const end = r.end && r.end < S.today ? r.end : S.today;
  let d = gap(r.start, end) > 1200 ? addK(end, -1200) : r.start;
  while (d <= end && guard++ < 1300){
    const s = rState(r, d);
    if (s === 'done'){ cur++; if (cur > best) best = cur; }
    else if (s !== 'off' && s !== 'rest' && d !== S.today) cur = 0;   // 오늘은 아직 진행 중이라 끊지 않음
    d = addK(d, 1);
  }
  return best;
}
// 최근 N일 달성: [달성한 날, 해야 했던 날] (쉼은 빼고, 오늘은 달성했을 때만 셈)
function rateParts(r, days){
  let ok = 0, all = 0;
  for (let i = 0; i < days; i++){
    const d = addK(S.today, -i);
    if (d < r.start) break;
    const s = rState(r, d);
    if (s === 'off' || s === 'rest' || (d === S.today && s !== 'done')) continue;
    all++;
    if (s === 'done') ok++;
  }
  return [ok, all];
}
const pctOf = ([ok, all]) => all ? Math.round(ok / all * 100) : null;
function rateAll(days){
  let ok = 0, all = 0;
  for (const r of routinesAll()){ const [a, b] = rateParts(r, days); ok += a; all += b; }
  return pctOf([ok, all]);
}
// 신호등이 초록(다 함)인 날이 며칠 이어졌는지. 루틴 없는 날과 '모두 쉼'인 날은 건너뜀
function dayStreak(){
  const first = routinesAll().reduce((m, r) => r.start < m ? r.start : m, S.today);
  let n = 0, d = S.today, guard = 0;
  const t = dayLight(d);
  if (!t || t.k !== 'g') d = addK(d, -1);
  while (d >= first && guard++ < 1000){
    const l = dayLight(d);
    if (l && l.k !== 'g' && l.k !== 's') break;
    if (l && l.k === 'g') n++;
    d = addK(d, -1);
  }
  return n;
}
function schedText(r){
  const k = r.days.join('');
  if (k === '0123456') return '매일';
  if (k === '12345') return '평일';
  if (k === '06') return '주말';
  return r.days.map(i => WD[i]).join(', ');
}

/* =====================================================================
   8. 변경 — 상태를 바꾸고 저장소에 기록
   ===================================================================== */
function saveTask(t){
  t.hist[S.today] = pct(t);                    // 오늘 기준 진척도를 기록 (그래프용)
  if (t.sample) return;                        // 예시는 저장하지 않음
  S.tasks.set(t.id, t);
  persist('t_' + t.id, t);
}
function removeTask(t){
  if (t.sample){ S.smp.tasks = S.smp.tasks.filter(x => x !== t); return; }
  S.tasks.delete(t.id);
  persist('t_' + t.id, null);
}
function saveEvent(e){ if (e.sample) return; S.events.set(e.id, e); persist('e_' + e.id, e); }
function removeEvent(e){
  if (e.sample){ S.smp.events = S.smp.events.filter(x => x !== e); return; }
  S.events.delete(e.id);
  persist('e_' + e.id, null);
}
// 하루 메모와 기분 점수(1~5)를 함께 저장. text나 mood를 생략하면 기존 값을 그대로 둔다
function saveMemo(date, text, mood){
  const cur = S.memos.get(date) || { text: '', mood: 0 };
  const m = { kind: 'memo', date, text: (text ?? cur.text).slice(0, 5000), mood: mood ?? cur.mood };
  if (m.text.trim() || m.mood){
    S.memos.set(date, m);
    persist('m_' + date, m);
    markReal();
  } else if (S.memos.has(date)){
    S.memos.delete(date);
    persist('m_' + date, null);
  }
}
// ---- 루틴 변경 ----
function saveRoutine(r){ if (r.sample) return; S.routines.set(r.id, r); persist('r_' + r.id, r); }
function removeRoutine(r){
  if (r.sample){ S.smp.routines = S.smp.routines.filter(x => x !== r); return; }
  S.routines.delete(r.id);
  persist('r_' + r.id, null);
}
const logEntry = (r, d) => r.log[d] || (r.log[d] = { n: 0, rest: false, memo: '' });
function cleanLog(r, d){ const e = r.log[d]; if (e && !e.n && !e.rest && !e.memo) delete r.log[d]; }
// 휴대폰 진동 (안드로이드 크롬 등에서만 동작, 아이폰은 조용히 무시)
function buzz(){ try { if (S.set.vibrate && isPhone() && navigator.vibrate) navigator.vibrate(18); } catch (e) {} }
function noFuture(d){ if (d > S.today){ toast('앞으로 올 날짜는 미리 체크할 수 없어요.'); return true; } return false; }
// 도장 누르기: 하루 1회 루틴은 달성↔취소, 여러 번 루틴은 +1 (목표를 채운 뒤 누르면 처음부터)
function tapRoutine(id, d){
  const r = findRoutine(id);
  if (!r || noFuture(d)) return;
  const e = logEntry(r, d);
  e.rest = false;
  e.n = e.n >= r.goal ? 0 : e.n + 1;
  cleanLog(r, d);
  saveRoutine(r);
  render(true);
  if (e.n >= r.goal){
    buzz();
    const s = streak(r);
    toast(s >= 2 ? `‘${r.title}’ 달성! ${s}일 연속이에요.` : `‘${r.title}’ 달성!`);
  }
}
function minusRoutine(id, d){
  const r = findRoutine(id), e = r && r.log[d];
  if (!e || !e.n) return;
  e.n--;
  cleanLog(r, d);
  saveRoutine(r);
  render(true);
}
// 쉼: 아프거나 쉬는 날처럼 일부러 건너뛴 날. 연속 달성이 끊기지 않는다
function restRoutine(id, d){
  const r = findRoutine(id);
  if (!r || noFuture(d)) return;
  const e = logEntry(r, d);
  e.rest = !e.rest;
  if (e.rest) e.n = 0;
  cleanLog(r, d);
  saveRoutine(r);
  render(true);
}
function memoRoutine(id, d, text){
  const r = findRoutine(id);
  if (!r) return;
  const e = logEntry(r, d);
  e.memo = text.trim().slice(0, 300);
  cleanLog(r, d);
  saveRoutine(r);
}
function delRoutine(id){
  const r = findRoutine(id);
  if (!r) return;
  const copy = clone(r);
  removeRoutine(r);
  S.openR = null;
  render(true);
  toast(`‘${r.title}’ 루틴을 삭제했어요.`, '되돌리기', () => {
    const x = normRoutine(copy);
    if (x.sample){ if (S.sample) S.smp.routines.push(x); } else saveRoutine(x);
    render(true);
  });
}
const saveSet = () => persist('settings', S.set);
// 사용자가 처음 직접 기록하면 예시를 숨기고, 다음부터 예시를 보이지 않게 저장
function markReal(){
  if (S.set.introDone) return;
  S.set.introDone = true;
  saveSet();
  if (S.sample){ S.sample = false; toast('직접 적은 내용부터 저장돼요. 체험용 예시는 숨겼어요.'); }
}
function catByName(name, create){
  const nm = name.trim().slice(0, 20);
  let c = S.set.cats.find(x => x.name.toLowerCase() === nm.toLowerCase());
  if (!c && create && nm){
    c = { id: uid(), name: nm, c: S.set.cats.length % 8 };
    S.set.cats.push(c);
    saveSet();
  }
  return c;
}
function resolveMD(m, d){
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const y = +S.sel.slice(0, 4);
  let k = `${y}-${pad(m)}-${pad(d)}`;
  if (!isK(k)) return null;
  if (k < S.sel) k = `${y + 1}-${pad(m)}-${pad(d)}`;
  return isK(k) ? k : null;
}
// 빠른 추가: "보고서 초안 #업무 !! ~12/10" → 분류·중요도·목표 일자까지 읽는다
function quickAdd(raw){
  let title = raw.trim();
  if (!title) return false;
  let cat = S.set.lastCat && catOf(S.set.lastCat) ? S.set.lastCat : (S.set.cats[0]?.id || '');
  let prio = '', due = null;
  const parsed = [];
  title = title.replace(/(^|\s)#(\S+)/g, (_, sp, name) => { const c = catByName(name, true); if (c){ cat = c.id; parsed.push('분류 ' + c.name); } return sp; });
  title = title.replace(/(^|\s)(!{1,3})(?=\s|$)/g, (_, sp, ex) => { prio = ['l', 'm', 'h'][ex.length - 1]; parsed.push('중요도 ' + PRIO[prio]); return sp; });
  title = title.replace(/(^|\s)~(?:(\d{1,2})\/(\d{1,2})|\+(\d{1,3}))(?=\s|$)/g, (_, sp, mm, dd, plus) => {
    const k = plus ? addK(S.sel, +plus) : resolveMD(+mm, +dd);
    if (k){ due = k; parsed.push('목표 ' + md(k)); }
    return sp;
  });
  title = title.replace(/\s+/g, ' ').trim() || '새 할 일';
  const t = normTask({ id: uid(), title, cat, prio, start: S.sel, due: due || S.sel, created: Date.now() });
  markReal();
  if (cat !== S.set.lastCat){ S.set.lastCat = cat; saveSet(); }
  saveTask(t);
  if (parsed.length) toast(`추가했어요: ${parsed.join(', ')}`);
  return true;
}
function toggleDone(id){
  const t = findTask(id);
  if (!t) return;
  t.done = !t.done;
  t.doneAt = t.done ? S.today : null;
  if (!t.done){
    // 완료를 취소하면 진척도도 100% 아래로 되돌린다
    if (t.steps.length && t.steps.every(s => s.done)) t.steps[t.steps.length - 1].done = false;
    else if (!t.steps.length && t.progress >= 100) t.progress = lastBelow100(t);
  }
  saveTask(t);
  render(true);
  if (t.done) toast(`‘${t.title}’ 완료!`, '되돌리기', () => toggleDone(id));
}
function toggleStep(id, i){
  const t = findTask(id);
  if (!t || !t.steps[i]) return;
  t.steps[i].done = !t.steps[i].done;
  const all = t.steps.every(s => s.done);
  if (all && !t.done){ t.done = true; t.doneAt = S.today; toast('모든 단계를 마쳐서 완료로 표시했어요.'); }
  else if (!all && t.done){ t.done = false; t.doneAt = null; }
  saveTask(t);
  render(true);
}
function addStep(id, text){
  const t = findTask(id), v = text.trim();
  if (!t || !v) return;
  if (t.steps.length >= 50){ toast('세부 단계는 50개까지 만들 수 있어요.'); return; }
  t.steps.push({ t: v.slice(0, 200), done: false });
  if (t.done){ t.done = false; t.doneAt = null; }
  saveTask(t);
  render(true);
  $('#stepAdd')?.focus();
}
function delStep(id, i){
  const t = findTask(id);
  if (!t || !t.steps[i]) return;
  t.steps.splice(i, 1);
  saveTask(t);
  render(true);
}
function setProgress(id, v){
  const t = findTask(id);
  if (!t) return;
  t.progress = clamp(v, 0, 100);
  if (t.progress >= 100 && !t.done){ t.done = true; t.doneAt = S.today; toast('진척도 100%라 완료로 표시했어요.'); }
  else if (t.progress < 100 && t.done){ t.done = false; t.doneAt = null; }
  saveTask(t);
  render(true);
}
function shiftTask(id, startK, dueK, msg){
  const t = findTask(id);
  if (!t) return;
  const prev = { start: t.start, due: t.due };
  t.start = startK; t.due = dueK;
  saveTask(t);
  render(true);
  toast(msg || `‘${t.title}’ 일정을 ${md(t.start)}–${md(t.due)}로 옮겼어요.`, '되돌리기', () => {
    const cur = findTask(id);
    if (!cur) return;
    cur.start = prev.start; cur.due = prev.due;
    saveTask(cur);
    render(true);
  });
}
function delTask(id){
  const t = findTask(id);
  if (!t) return;
  const copy = clone(t);
  removeTask(t);
  if (S.open === id) S.open = null;
  render(true);
  toast(`‘${t.title}’ 삭제했어요.`, '되돌리기', () => {
    const r = normTask(copy);
    if (r.sample){ if (S.sample) S.smp.tasks.push(r); } else saveTask(r);
    render(true);
  });
}
function delEvent(id){
  const e = findEvent(id);
  if (!e) return;
  const copy = clone(e);
  removeEvent(e);
  render(true);
  toast(`‘${e.title}’ 삭제했어요.`, '되돌리기', () => {
    const r = normEvent(copy);
    if (r.sample){ if (S.sample) S.smp.events.push(r); } else saveEvent(r);
    render(true);
  });
}
function hideSample(){
  S.sample = false;
  S.set.introDone = true;
  saveSet();
  S.open = null;
  render(true);
}

/* =====================================================================
   9. 체험용 예시 데이터 (오늘 날짜 기준으로 만든다)
   ===================================================================== */
function makeSamples(){
  const T = S.today, a = n => addK(T, n), ws = weekStartOf(T);
  const mk = o => normTask({ created: Date.now(), ...o, sample: true });
  const st = (names, n) => names.map((x, i) => ({ t: x, done: i < n }));
  const tasks = [
    mk({ id: 's1', title: '분기 보고서 초안 작성', cat: 'work', prio: 'h', start: a(-2), due: a(5),
      steps: st(['지난 분기 자료 모으기', '목차 잡기', '본문 쓰기', '그래프 정리', '팀 검토 요청'], 2), memo: '분량은 5쪽 이내로.',
      logs: { [a(-2)]: '부서별 실적 자료를 모았다.', [a(-1)]: '목차를 확정했다. 그래프는 내일 오전에 정리하기로.' }, hist: { [a(-2)]: 20, [a(-1)]: 40 } }),
    mk({ id: 's2', title: '온라인 강의 3강 듣기', cat: 'study', prio: 'm', start: a(-1), due: a(2), progress: 35,
      logs: { [a(-1)]: '1강을 듣고 요점을 노트에 정리했다.' }, hist: { [a(-1)]: 35 } }),
    mk({ id: 's3', title: '주 3회 운동하기', cat: 'health', start: ws, due: addK(ws, 6), steps: st(['1회차', '2회차', '3회차'], 1), hist: { [a(-1)]: 33 } }),
    mk({ id: 's4', title: '거래처 자료 정리', cat: 'work', prio: 'm', start: a(-5), due: a(-1), progress: 70, hist: { [a(-4)]: 40, [a(-1)]: 70 } }),
    mk({ id: 's5', title: '책 한 권 읽기', cat: 'life', prio: 'l', start: a(3), due: a(13) }),
    mk({ id: 's6', title: '사진 백업하기', cat: 'life', start: a(-3), due: a(-2), done: true, doneAt: a(-2), hist: { [a(-2)]: 100 } }),
    mk({ id: 's7', title: '회의 자료 준비', cat: 'work', start: a(-1), due: a(-1), done: true, doneAt: a(-1), hist: { [a(-1)]: 100 } }),
    mk({ id: 's8', title: '회의록 공유', cat: 'work', start: T, due: T })
  ];
  // 지난 7주 기록 (주간 '마감 달성률' 그래프용): [마감 수, 기한 안에 끝낸 수]
  const pattern = [[3, 2], [2, 1], [4, 3], [3, 3], [2, 1], [4, 3], [3, 2]];
  const names = ['주간 회고 쓰기', '메일함 정리', '장보기 목록 정리', '블로그 글 초안', '가계부 정리', '책상 정리'];
  const cats = ['work', 'life', 'study', 'health'];
  pattern.forEach(([n, ok], w) => {
    const wk = addK(ws, -7 * (7 - w));
    for (let i = 0; i < n; i++){
      const due = addK(wk, 1 + i * 2), doneAt = i < ok ? due : addK(due, 2);
      tasks.push(mk({ id: `sp${w}${i}`, title: names[(w + i) % names.length], cat: cats[(w + i) % 4], start: due, due, done: true, doneAt, hist: { [doneAt]: 100 } }));
    }
  });
  const events = [
    { id: 'se1', title: '친구 생일', type: '기념일', date: a(9), yearly: true },
    { id: 'se2', title: '자격증 시험', type: '시험', date: a(17) },
    { id: 'se3', title: '보고서 제출', type: '마감', date: a(5) }
  ].map(e => normEvent({ ...e, sample: true }));
  // 루틴 예시: 최근 14일 기록. 글자 하나가 하루(왼쪽이 13일 전, 오른쪽 끝이 오늘)
  //   d = 달성, s = 쉼, . = 안 함, 숫자 = 한 횟수
  const mkLog = (goal, marks) => {
    const log = {};
    [...marks].forEach((c, i) => {
      const d = addK(T, i - (marks.length - 1));
      if (c === 'd') log[d] = { n: goal, rest: false, memo: '' };
      else if (c === 's') log[d] = { n: 0, rest: true, memo: '' };
      else if (c >= '1' && c <= '9') log[d] = { n: +c, rest: false, memo: '' };
    });
    return log;
  };
  const rt = (id, title, part, days, goal, cat, marks, extra) => normRoutine({ id, title, part, days, goal, cat, start: a(-13), created: Date.now(), sample: true, log: mkLog(goal, marks), ...extra });
  const every = [0, 1, 2, 3, 4, 5, 6];
  const routines = [
    rt('sr1', '스트레칭 5분', 'am', every, 1, 'health', 'ddd.dddsdddddd'),
    rt('sr2', '물 8잔 마시기', 'any', every, 8, 'health', 'dd6ddd7dd5ddd3'),
    rt('sr3', '영어 단어 30개', 'pm', [1, 2, 3, 4, 5], 1, 'study', 'dd.ddddd.dddd.'),
    rt('sr4', '운동 30분', 'eve', [1, 3, 5], 1, 'health', 'ddddsdddddddd.'),
    rt('sr5', '하루 돌아보기', 'eve', every, 1, 'life', 'd.dd.ddd.dd.d.')
  ];
  routines[3].log[a(-1)] = { n: 1, rest: false, memo: '하체 위주로 40분' };
  // 기분 기록 예시 (최근 12일)
  const memos = new Map();
  [4, 3, 4, 5, 2, 3, 4, 4, 5, 3, 4, 4].forEach((m, i) => {
    const d = addK(T, i - 12);
    memos.set(d, { kind: 'memo', date: d, text: i === 4 ? '잠을 설쳐서 하루 종일 피곤했다.' : i === 8 ? '운동하고 나니 개운했다.' : '', mood: m, sample: true });
  });
  S.smp = { tasks, events, routines, memos };
}

/* =====================================================================
   10. 그리기 — 머리말
   ===================================================================== */
const $board = $('#board'), $day = $('#day');
function renderHeader(){
  const tt = $('#ttl'), v = S.view === 'day' && isPhone() ? 'day' : bview();
  if (v === 'day'){
    const d = S.sel, dd = gap(S.today, d), hol = holiday(d);
    const rel = dd === 0 ? '오늘' : dd === 1 ? '내일' : dd === -1 ? '어제' : dd > 0 ? `${dd}일 후` : `${-dd}일 전`;
    tt.innerHTML = `<span class="mm">${+d.slice(5, 7)}<small>월</small> ${+d.slice(8)}<small>일</small></span><span class="yy">${WD[wdOf(d)]}요일, ${rel}${hol ? `, ${esc(hol)}` : ''}</span>`;
  } else if (v === 'month'){
    const [y, m] = S.cursor.split('-').map(Number);
    tt.innerHTML = `<span class="mm">${m}<small>월</small></span><span class="yy">${y}년</span>`;
  } else if (v === 'week'){
    const ws = weekStartOf(S.cursor), w = weekLabel(ws);
    tt.innerHTML = `<span class="mm">${w.m}<small>월</small> ${w.n}<small>주</small></span><span class="yy">${w.y}년 ${md(ws)} – ${md(addK(ws, 6))}</span>`;
  } else {
    // '연속'은 루틴 하나의 기록(9일 연속)에만 쓰고, 모든 루틴을 다 한 날이 이어진 것은 '모두 달성 N일째'로 부른다
    const l = dayLight(S.today), ds = dayStreak();
    tt.innerHTML = `<span class="mm" style="font-family:inherit">루틴</span><span class="yy">${l ? `오늘 ${l.done}/${l.total} 달성` : '오늘 할 루틴 없음'}${ds ? `, 모두 달성 ${ds}일째` : ''}</span>`;
  }
  const unit = { day: '날', month: '달', week: '주' }[v];
  $('#prev').hidden = $('#next').hidden = !unit;
  if (unit){ $('#prev').setAttribute('aria-label', `이전 ${unit}`); $('#next').setAttribute('aria-label', `다음 ${unit}`); }
  for (const b of $$('.tab')) b.setAttribute('aria-pressed', String(b.dataset.v === bview()));
  for (const b of $$('.btabs button')) b.setAttribute('aria-pressed', String(b.dataset.v === S.view));
}
const dayCls = d => { const w = wdOf(d); return [w === 0 && 'sun', w === 6 && 'sat', holiday(d) && 'holi'].filter(Boolean).join(' '); };
const prioIcon = p => p ? `<span class="pf p-${p}" role="img" aria-label="중요도 ${PRIO[p]}">${IC.flag}</span>` : '';
const isCompact = () => $board.clientWidth < 560;

/* =====================================================================
   11. 그리기 — 월간 달력
   ===================================================================== */
function renderMonth(){
  const [y, m] = S.cursor.split('-').map(Number);
  const first = `${y}-${pad(m)}-01`, last = fmt(new Date(y, m, 0));
  const g0 = weekStartOf(first);
  const weeks = Math.ceil((gap(g0, last) + 1) / 7);
  const compact = isCompact(), MAXL = compact ? 4 : 3;
  const ts = tasksAll();
  const noteDays = new Set([...S.memos.keys(), ...(S.sample ? S.smp.memos.keys() : [])]);
  for (const t of ts) for (const k in t.logs) noteDays.add(k);

  let h = `<div class="wd" aria-hidden="true"><span></span>${[0, 1, 2, 3, 4, 5, 6].map(i => {
    const w = (i + S.set.weekStart) % 7;
    return `<span class="${w === 0 ? 'sun' : w === 6 ? 'sat' : ''}">${WD[w]}</span>`;
  }).join('')}</div>`;

  for (let w = 0; w < weeks; w++){
    const ws = addK(g0, w * 7), we = addK(ws, 6);
    // 이 주에 걸친 할 일을 '막대 조각'으로 자르고, 겹치지 않게 줄(lane)을 배정
    // 순서: 안 끝난 일 → 중요도 높은 일 → 먼저 시작하는 일 → 긴 일 (자리가 모자라면 뒤쪽이 +N으로 숨음)
    const segs = ts.filter(t => t.start <= we && t.due >= ws)
      .map(t => ({ t, s: t.start < ws ? ws : t.start, e: t.due > we ? we : t.due }))
      .sort((a, b) => (a.t.done - b.t.done) || (PRIO_ORDER[a.t.prio] - PRIO_ORDER[b.t.prio]) || (a.s < b.s ? -1 : a.s > b.s ? 1 : 0) || (gap(b.s, b.e) - gap(a.s, a.e)));
    const lanes = [];                                   // lanes[i] = 그 줄에 이미 놓인 [시작, 끝] 목록
    for (const sg of segs){
      let i = lanes.findIndex(lane => lane.every(([s, e]) => sg.e < s || sg.s > e));
      if (i < 0){ i = lanes.length; lanes.push([]); }
      lanes[i].push([sg.s, sg.e]);
      sg.lane = i;
    }
    const shown = Math.min(lanes.length, MAXL);
    h += `<div class="wk" style="grid-template-rows:auto repeat(${shown},var(--lh)) minmax(var(--lh),1fr)">`;
    h += `<button class="wl" data-act="week" data-d="${ws}" title="이 주를 주간 플랜으로 펼치기" aria-label="${w + 1}주 주간 플랜 펼치기">${w + 1}주${IC.unfold}</button>`;
    for (let i = 0; i < 7; i++){
      const d = addK(ws, i), hol = holiday(d), evs = evOn(d);
      const cls = [d.slice(0, 7) !== first.slice(0, 7) && 'out', d === S.today && 'today', d === S.sel && 'sel', dayCls(d)].filter(Boolean).join(' ');
      const n = ts.filter(t => activeOn(t, d)).length, lt = dayLight(d);
      h += `<button class="cell ${cls}" style="grid-column:${i + 2}" data-act="sel" data-d="${d}" aria-label="${ariaDay(d, n, hol, evs, lt)}"></button>`;
      h += `<div class="hd ${cls}" style="grid-column:${i + 2}"><span class="nrow"><span class="num">${+d.slice(8)}</span>${hol ? `<span class="hn">${esc(hol)}</span>` : ''}${noteDays.has(d) ? '<i class="dot"></i>' : ''}</span>${lt && lt.k !== 'n' ? `<i class="lamp ${lt.k}"></i>` : ''}`
        + evs.slice(0, 2).map(e => `<span class="tape" style="--tc:${evColor(e)}" title="${esc(e.title)}">${esc(e.title)}</span>`).join('')
        + (evs.length > 2 ? `<span class="tmore">+${evs.length - 2}</span>` : '') + `</div>`;
    }
    for (const sg of segs){
      if (sg.lane >= MAXL) continue;
      const t = sg.t, span = gap(sg.s, sg.e) + 1;
      const cls = ['bar', t.start < ws && 'cl', t.due > we && 'cr', t.done && 'done', stateOf(t) === 'late' && 'late', S.open === t.id && 'open'].filter(Boolean).join(' ');
      h += `<div class="${cls}" style="grid-column:${gap(ws, sg.s) + 2} / span ${span};grid-row:${sg.lane + 2};--cc:${catVar(catOf(t.cat))}" draggable="${compact ? 'false' : 'true'}" data-act="bar" data-id="${esc(t.id)}" data-s="${sg.s}" data-span="${span}" title="${esc(t.title)} (${md(t.start)}–${md(t.due)}, 진척도 ${pct(t)}%)">${esc(t.title)}</div>`;
    }
    for (let i = 0; i < 7; i++){
      const d = addK(ws, i);
      const hidden = segs.filter(sg => sg.lane >= MAXL && sg.s <= d && d <= sg.e).length;
      if (hidden) h += `<div class="more" style="grid-column:${i + 2};grid-row:${shown + 2}">+${hidden}</div>`;
    }
    h += `</div>`;
  }
  h += `<div class="key" aria-hidden="true"><span><i class="kb"></i>할 일 기간</span><span><i class="tape kt"></i>주요 날짜</span><span><i class="kh"></i>오늘</span><span><i class="lamp g"></i><i class="lamp y"></i><i class="lamp r"></i>루틴 신호등(다 함, 일부, 못 함)</span><span>왼쪽 주 번호를 누르면 주간 플랜이 펼쳐져요</span></div>`;
  $board.innerHTML = `<div class="month" role="group" aria-label="${y}년 ${m}월 달력">${h}</div>`;
}
function ariaDay(d, n, hol, evs, lt){
  let s = `${+d.slice(5, 7)}월 ${+d.slice(8)}일 ${WD[wdOf(d)]}요일`;
  if (d === S.today) s += ', 오늘';
  if (hol) s += ', ' + hol;
  if (evs.length) s += ', 주요 날짜 ' + evs.map(e => e.title).join(', ');
  s += n ? `, 할 일 ${n}개` : ', 할 일 없음';
  if (lt) s += `, 루틴 ${lt.txt} ${lt.done}/${lt.total}`;
  return esc(s);
}

/* =====================================================================
   12. 그리기 — 주간 플랜 + 진척도 그래프
   ===================================================================== */
const drawers = new Map();
const RO = new ResizeObserver(list => { for (const en of list){ const f = drawers.get(en.target); if (f) f(en.target); } });
function mountFig(el, fn){ if (!el) return; drawers.set(el, fn); RO.observe(el); }
function resetFigs(){ for (const el of drawers.keys()) RO.unobserve(el); drawers.clear(); }
function ring(p){
  const r = 42, c = 2 * Math.PI * r;
  return `<svg class="ring" viewBox="0 0 100 100" aria-hidden="true"><circle class="rt" cx="50" cy="50" r="${r}"/>${p > 0 ? `<circle class="rf" cx="50" cy="50" r="${r}" stroke-dasharray="${(c * p / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 50 50)"/>` : ''}</svg>`;
}
function renderWeek(){
  const ws = weekStartOf(S.cursor), we = addK(ws, 6), T = S.today;
  const days = Array.from({ length: 7 }, (_, i) => addK(ws, i));
  const ref = T < ws ? null : (T > we ? we : T);        // 계획 대비를 따질 기준일 (미래 주는 없음)
  const all = tasksAll();
  const wt = all.filter(t => t.start <= we && t.due >= ws)
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0) || (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  const now = t => !ref || ref === T ? pct(t) : pctAt(t, ref);
  const avg = wt.length ? Math.round(wt.reduce((s, t) => s + now(t), 0) / wt.length) : 0;
  const delta = ref && wt.length ? Math.round(wt.reduce((s, t) => s + now(t) - pctAt(t, addK(ws, -1)), 0) / wt.length) : null;
  const dueIn = wt.filter(t => t.due >= ws && t.due <= we);
  const lateN = wt.filter(t => stateOf(t) === 'late').length;
  const logDays = days.filter(d => memoOf(d) || all.some(t => t.logs[d])).length;
  const tcol = days.indexOf(T);
  // 루틴 체크표: 이번 주에 해야 하는 날이 하루라도 있는 루틴
  const wr = sortRoutines(routinesAll().filter(r => days.some(d => onDay(r, d))));
  let rOk = 0, rAll = 0;
  for (const r of wr) for (const d of days){ const st = rState(r, d); if (st === 'off' || st === 'rest' || d > T || (d === T && st !== 'done')) continue; rAll++; if (st === 'done') rOk++; }
  const rgrid = `<div class="tlh"><span class="tlc0">루틴</span>${days.map((d, i) => `<button class="tld ${dayCls(d)} ${d === T ? 'today' : ''} ${d === S.sel ? 'sel' : ''}" style="grid-column:${i + 2}" data-act="sel" data-d="${d}" aria-label="${WD[wdOf(d)]} ${+d.slice(8)}, ${+d.slice(5, 7)}월 ${+d.slice(8)}일 선택">${WD[wdOf(d)]} <b>${+d.slice(8)}</b></button>`).join('')}</div>`
    + wr.map(r => `<div class="tlr">${days.map((_, i) => `<i class="tc" style="grid-column:${i + 2}"></i>`).join('')}${tcol >= 0 ? `<i class="tdy" style="grid-column:${tcol + 2}"></i>` : ''}`
      + `<button class="tln" data-act="ropen" data-id="${esc(r.id)}"><span>${esc(r.title)}</span></button>`
      + days.map((d, i) => { const st = rState(r, d); return `<span class="rg" style="grid-column:${i + 2}"><i class="${st}" style="--cc:${rColor(r)}" title="${esc(r.title)} ${mdw(d)} ${R_STATE_TXT[st]}" role="img" aria-label="${esc(r.title)} ${mdw(d)} ${R_STATE_TXT[st]}">${st === 'done' ? stampSvg(S.set.stamp) : ''}</i></span>`; }).join('') + `</div>`).join('');

  // ① 이번 주 플랜 (타임라인)
  let tl = `<div class="tlh"><span class="tlc0">할 일</span>${days.map(d =>
    `<button class="tld ${dayCls(d)} ${d === T ? 'today' : ''} ${d === S.sel ? 'sel' : ''}" style="grid-column:${days.indexOf(d) + 2}" data-act="sel" data-d="${d}" aria-label="${WD[wdOf(d)]} ${+d.slice(8)}, ${+d.slice(5, 7)}월 ${+d.slice(8)}일 선택">${WD[wdOf(d)]} <b>${+d.slice(8)}</b></button>`).join('')}</div>`;
  tl += wt.map(t => {
    const s = t.start < ws ? ws : t.start, e = t.due > we ? we : t.due, p = pct(t);
    return `<div class="tlr ${stateOf(t)}">${days.map((_, i) => `<i class="tc" style="grid-column:${i + 2}"></i>`).join('')}${tcol >= 0 ? `<i class="tdy" style="grid-column:${tcol + 2}"></i>` : ''}`
      + `<button class="tln" data-act="topen" data-id="${esc(t.id)}" data-d="${clampK(T, s, e)}">${prioIcon(t.prio)}<span>${esc(t.title)}</span></button>`
      + `<div class="tlb ${t.start < ws ? 'cl' : ''} ${t.due > we ? 'cr' : ''}" style="grid-column:${gap(ws, s) + 2} / span ${gap(s, e) + 1};--cc:${catVar(catOf(t.cat))}" title="${esc(t.title)} (${md(t.start)}–${md(t.due)}, 진척도 ${p}%)"><i style="width:${p}%"></i><span>${p}%</span></div></div>`;
  }).join('');
  if (!wt.length) tl += `<p class="empty">이번 주에 걸친 할 일이 없어요. 날짜를 눌러 할 일을 추가해 보세요.</p>`;

  // ② 할 일별 진척도 (계획 대비)
  const prog = wt.map(t => {
    const p = now(t), cv = catVar(catOf(t.cat));
    const ex = ref && !t.done ? (ref < t.start ? 0 : expectedPct(t, ref)) : null;
    let st = '시작 전', cls = '', ic = '';
    if (t.done){ st = '완료'; cls = 'ahead'; ic = IC.check; }
    else if (ex !== null){
      const df = p - ex;
      if (df >= 5){ st = `계획보다 ${df}%p 앞섬`; cls = 'ahead'; ic = IC.up; }
      else if (df <= -5){ st = `계획보다 ${-df}%p 늦음`; cls = 'behind'; ic = IC.down; }
      else st = ex === 0 && p === 0 ? '시작 전' : '계획대로';
    }
    return `<div class="pr"><button class="prn" data-act="topen" data-id="${esc(t.id)}" data-d="${clampK(T, t.start < ws ? ws : t.start, t.due > we ? we : t.due)}"><i class="sw" style="--cc:${cv}"></i><span>${esc(t.title)}</span></button>`
      + `<span class="prt" role="img" aria-label="진척도 ${p}%${ex !== null ? `, 계획 ${ex}%` : ''}"><i class="prf" style="width:${p}%;--cc:${cv}"></i>${ex !== null ? `<i class="prx" style="left:${ex}%"></i>` : ''}</span>`
      + `<b class="prv">${p}%</b><span class="prs ${cls}">${ic}${st}</span></div>`;
  }).join('');

  // ③ 요일별 완료 / ④ 최근 8주 마감 달성률
  const dayData = days.map(d => { const v = all.filter(t => t.done && t.doneAt === d).length; return { v, label: WD[wdOf(d)], today: d === T, tip: `${mdw(d)} 완료 ${v}개` }; });
  const trend = Array.from({ length: 8 }, (_, i) => {
    const a = addK(ws, -7 * (7 - i)), b = addK(a, 6), lim = b < T ? b : T;
    const due = all.filter(t => t.due >= a && t.due <= lim);
    const ok = due.filter(t => t.done && t.doneAt && t.doneAt <= t.due).length;
    const v = due.length ? Math.round(ok / due.length * 100) : null;
    return { v, label: md(a), tip: v === null ? `${md(a)}–${md(b)} 주: 마감 없음` : `${md(a)}–${md(b)} 주: 마감 ${due.length}개 중 ${ok}개를 기한 안에 (${v}%)` };
  });

  // ⑤ 일별 작업 기록
  const spread = days.map(d => {
    const items = evOn(d).map(e => `<li><span class="tape" style="--tc:${evColor(e)}">${esc(e.title)}</span></li>`);
    for (const t of all){
      if (t.due === d && !t.done) items.push(`<li class="sdue"><em>마감</em>${esc(t.title)}</li>`);
      if (t.done && t.doneAt === d) items.push(`<li class="sdid">${IC.check}<span>${esc(t.title)}</span></li>`);
      if (t.logs[d]) items.push(`<li><b>${esc(t.title)}</b><p>${esc(t.logs[d])}</p></li>`);
    }
    const memo = memoOf(d);
    if (memo && (memo.text || memo.mood)) items.push(`<li class="smemo">${memo.mood ? `<b>기분 ${MOODS[memo.mood - 1][1]}</b>` : ''}${memo.text ? `<p>${esc(memo.text)}</p>` : ''}</li>`);
    return `<div class="sp ${d === T ? 'today' : ''} ${d === S.sel ? 'sel' : ''}"><button class="sph ${dayCls(d)}" data-act="sel" data-d="${d}">${WD[wdOf(d)]}<b>${+d.slice(8)}</b>${holiday(d) ? `<small>${esc(holiday(d))}</small>` : ''}</button>${items.length ? `<ul>${items.join('')}</ul>` : '<p class="empty">기록 없음</p>'}</div>`;
  }).join('');

  resetFigs();
  $board.innerHTML = `<div class="wv">
    <div class="stats">
      <div class="stat hero">${ring(avg)}<div><b>${avg}%</b><span>이번 주 할 일 평균 진척도</span>${delta !== null ? `<span class="delta ${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? IC.up : IC.down}이번 주 ${delta >= 0 ? '+' : ''}${delta}%p</span>` : ''}</div></div>
      <div class="stat"><b>${dueIn.filter(t => t.done).length}<small>/${dueIn.length}</small></b><span>이번 주 마감 완료</span></div>
      <div class="stat"><b class="${lateN ? 'late' : ''}">${lateN}</b><span>지연된 할 일</span></div>
      <div class="stat"><b>${rAll ? Math.round(rOk / rAll * 100) + '%' : '–'}</b><span>루틴 달성률${rAll ? ` (${rOk}/${rAll})` : ''}</span></div>
      <div class="stat"><b>${logDays}<small>/7</small></b><span>기록을 남긴 날</span></div>
    </div>
    <section><div class="sh"><h2>이번 주 플랜</h2><button class="btn sm" data-act="view" data-v="month">월간으로 접기</button></div><div class="tlg">${tl}</div></section>
    ${wr.length ? `<section><div class="sh"><h2>루틴 체크표</h2><button class="btn sm" data-act="view" data-v="routine">루틴 화면</button></div><div class="tlg rgrid">${rgrid}</div>`
      + `<div class="legend" aria-hidden="true"><span><i class="done" style="background:var(--c0)"></i>달성</span><span><i class="part" style="--cc:var(--c0)"></i>하는 중</span><span><i style="background:repeating-linear-gradient(-45deg,var(--rule2) 0 3px,var(--paper) 3px 6px)"></i>쉼</span><span><i style="box-shadow:inset 0 0 0 2px var(--late)"></i>못 함</span><span><i style="box-shadow:inset 0 0 0 1.5px var(--rule)"></i>쉬는 요일</span></div></section>` : ''}
    <div class="wcols">
      <section><div class="sh"><h2>할 일별 진척도</h2></div><p class="hint">막대 위 세로선은 일정대로라면 지금쯤 와 있어야 할 진척도예요. 오늘 하루는 아직 진행 중이라 빼고 계산해요.</p><div class="prl">${prog || '<p class="empty">표시할 할 일이 없어요.</p>'}</div></section>
      <section>
        <div class="sh"><h2>요일별 완료한 할 일</h2></div><div class="fig" id="figDays"><svg role="img" aria-label="${esc(dayData.map(x => x.tip).join(', '))}"></svg></div>
        <div class="sh"><h2>최근 8주 마감 달성률</h2></div><p class="hint">그 주에 마감인 할 일 중 기한 안에 끝낸 비율</p><div class="fig" id="figTrend"><svg role="img" aria-label="${esc(trend.map(x => x.tip).join(', '))}"></svg></div>
      </section>
    </div>
    <section><div class="sh"><h2>일별 작업 기록</h2></div><div class="spread">${spread}</div></section>
  </div>`;
  mountFig($('#figDays'), el => drawCols(el, dayData));
  mountFig($('#figTrend'), el => drawLine(el, trend));
}
const colPath = (x, y, w, h) => { const r = Math.min(4, h, w / 2); return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`; };
// 세로 막대 그래프 (실제 픽셀 크기로 그림)
function drawCols(el, data){
  const W = el.clientWidth, H = el.clientHeight;
  if (!W || !H) return;
  const m = { l: 6, r: 6, t: 24, b: 28 }, iw = W - m.l - m.r, ih = H - m.t - m.b, step = iw / data.length;
  const bw = Math.min(24, step * 0.55), max = Math.max(1, ...data.map(x => x.v));
  let s = `<line class="axis" x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}"/>`;
  data.forEach((x, i) => {
    const cx = m.l + step * (i + 0.5), h = ih * x.v / max, y = H - m.b - h;
    if (x.v) s += `<path class="col" d="${colPath(cx - bw / 2, y, bw, h)}"/><text class="val" x="${cx}" y="${y - 7}">${x.v}</text>`;
    s += `<text class="xl ${x.today ? 'tdy' : ''}" x="${cx}" y="${H - 8}">${x.label}</text>`;
    s += `<rect class="hit" x="${m.l + step * i}" y="${m.t - 18}" width="${step}" height="${ih + 18}" data-tip="${esc(x.tip)}" tabindex="0" role="img" aria-label="${esc(x.tip)}"/>`;
  });
  if (!data.some(x => x.v)) s += `<text class="emp" x="${W / 2}" y="${(m.t + H - m.b) / 2}">이번 주에 완료한 할 일이 아직 없어요</text>`;
  el.querySelector('svg').innerHTML = s;
}
// 꺾은선 그래프 (값이 없는 주는 선을 끊는다)
function drawLine(el, data){
  const W = el.clientWidth, H = el.clientHeight;
  if (!W || !H) return;
  const m = { l: 44, r: 46, t: 14, b: 28 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
  const X = i => m.l + iw * i / (data.length - 1), Y = v => m.t + ih * (1 - v / 100);
  let s = '';
  for (const g of [0, 50, 100]) s += `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Y(g)}" y2="${Y(g)}"/><text class="yl" x="${m.l - 8}" y="${Y(g) + 4}">${g}%</text>`;
  let d = '', pen = false;
  data.forEach((x, i) => { if (x.v === null){ pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)},${Y(x.v).toFixed(1)}`; pen = true; });
  if (d) s += `<path class="ln" d="${d}"/>`;
  const narrow = W < 520;
  data.forEach((x, i) => {
    if (x.v !== null) s += `<circle class="pt" cx="${X(i)}" cy="${Y(x.v)}" r="4"/>`;
    if (!narrow || i % 2 === 1) s += `<text class="xl" x="${X(i)}" y="${H - 8}">${x.label}</text>`;
  });
  let li = -1;
  data.forEach((x, i) => { if (x.v !== null) li = i; });
  if (li >= 0) s += `<text class="val end" x="${X(li) + 9}" y="${Y(data[li].v) + 4}">${data[li].v}%</text>`;
  else s += `<text class="emp" x="${m.l + iw / 2}" y="${Y(75)}">마감일이 지난 할 일이 생기면 주별 달성률이 그려져요</text>`;
  s += `<line class="xh" x1="0" x2="0" y1="${m.t}" y2="${H - m.b}" visibility="hidden"/>`;
  const step = iw / (data.length - 1);
  data.forEach((x, i) => { s += `<rect class="hit" x="${X(i) - step / 2}" y="${m.t}" width="${step}" height="${ih}" data-tip="${esc(x.tip)}" data-x="${X(i)}" tabindex="0" role="img" aria-label="${esc(x.tip)}"/>`; });
  el.querySelector('svg').innerHTML = s;
}

/* =====================================================================
   12-2. 그리기 — 루틴 화면 (마이루틴 벤치마킹: 연속 달성, 최근 7·30일, 히트맵, 추천 루틴, 기분)
   ===================================================================== */
function renderRoutine(){
  resetFigs();
  const T = S.today, all = sortRoutines(routinesAll());
  const act = all.filter(r => !r.end || r.end >= T), stopped = all.filter(r => r.end && r.end < T);
  const l = dayLight(T), r7 = rateAll(7), r30 = rateAll(30), ds = dayStreak();
  const pctTxt = v => v === null ? '–' : `${v}<small>%</small>`;
  // 휴대폰에서는 오른쪽 하루 페이지가 안 보이니, 루틴 화면 맨 위에서 바로 도장을 찍게 한다
  let h = `<div class="rv">${isPhone() && act.length ? routineBlock(T, '오늘 도장') : ''}
    <div class="stats">
      <div class="stat hero">${ring(l && l.total ? Math.round(l.done / l.total * 100) : 0)}<div><b>${l ? `${l.done}/${l.total}` : '–'}</b><span>오늘 루틴 ${l ? l.txt : '없음'}</span></div></div>
      <div class="stat"><b>${ds}<small>${ds ? '일째' : '일'}</small></b><span>모두 달성</span></div>
      <div class="stat"><b>${pctTxt(r7)}</b><span>최근 7일 달성률</span></div>
      <div class="stat"><b>${pctTxt(r30)}</b><span>최근 30일 달성률</span></div>
      <div class="stat"><b>${act.length}</b><span>진행 중인 루틴</span></div>
    </div>
    <section><div class="sh"><h2>내 루틴</h2><button class="btn sm primary" data-act="r-new">루틴 만들기</button></div>`;
  if (!act.length) h += '<p class="empty">아직 루틴이 없어요. 아래 추천 루틴을 누르거나 ‘루틴 만들기’로 시작해 보세요.</p>';
  else {
    h += '<div class="rlist">';
    for (const [pk, pn] of PARTS){
      const list = act.filter(r => r.part === pk);
      if (list.length) h += `<p class="rpart">${pn}</p>` + list.map(routineItem).join('');
    }
    h += '</div><p class="hint">달성률은 해야 하는 날 가운데 달성한 날의 비율이에요. 쉼으로 표시한 날은 빼고, 오늘은 달성했을 때만 셉니다.</p>';
  }
  h += '</section>';
  const tplSec = `<section><div class="sh"><h2>추천 루틴</h2></div><p class="hint">누르면 이름, 시간대, 하루 횟수가 채워진 만들기 창이 열려요.</p><div class="tplg">${TEMPLATES.map(([g, items], i) =>
    `<h3>${g}</h3><div class="tpl">${items.map(([t], j) => `<button data-act="tpl" data-i="${i}" data-j="${j}">${esc(t)}</button>`).join('')}</div>`).join('')}</div></section>`;
  if (act.length < 3) h += tplSec;      // 루틴이 적으면 추천을 먼저
  const moodData = Array.from({ length: 30 }, (_, i) => { const d = addK(T, i - 29), m = memoOf(d); return { d, v: m && m.mood ? m.mood : null }; });
  const hasMood = moodData.some(x => x.v);
  h += `<section><div class="sh"><h2>최근 30일 기분</h2></div><p class="hint">하루 페이지의 하루 메모에서 기분을 고르면 여기에 쌓여요.</p>${hasMood ? '<div class="fig" id="figMood"><svg role="img" aria-label="최근 30일 기분 점수 그래프"></svg></div>' : '<p class="empty">아직 기분 기록이 없어요.</p>'}</section>`;
  if (act.length >= 3) h += tplSec;
  if (stopped.length) h += `<details class="past"><summary>그만둔 루틴 ${stopped.length}개</summary><div class="rlist">${stopped.map(routineItem).join('')}</div></details>`;
  $board.innerHTML = h + '</div>';
  if (hasMood) mountFig($('#figMood'), el => drawMood(el, moodData));
}
function routineItem(r){
  const T = S.today, cat = catOf(r.cat), cv = rColor(r), open = S.openR === r.id;
  const s7 = Array.from({ length: 7 }, (_, i) => addK(T, i - 6));
  const p7 = pctOf(rateParts(r, 7)), p30 = pctOf(rateParts(r, 30));
  return `<div class="ritem">
    <div>
      <button class="rtitle" data-act="ropen" data-id="${esc(r.id)}" aria-expanded="${open}"><i class="sw" style="--cc:${cv}"></i>${esc(r.title)}${r.sample ? '<span class="smp">예시</span>' : ''}</button>
      <div class="rmeta"><span>${PART_NAME[r.part]}, ${schedText(r)}</span>${r.goal > 1 ? `<span>하루 ${r.goal}회</span>` : ''}<span>${esc(cat ? cat.name : '분류 없음')}</span>${r.end ? `<span>${md(r.end)}에 그만둠</span>` : ''}</div>
      <div class="days7" role="img" aria-label="${esc('최근 7일: ' + s7.map(d => `${mdw(d)} ${R_STATE_TXT[rState(r, d)]}`).join(', '))}">${s7.map(d => `<i class="${rState(r, d)}" style="--cc:${cv}" title="${mdw(d)} ${R_STATE_TXT[rState(r, d)]}"></i>`).join('')}</div>
    </div>
    <div class="rnums"><span><b>${streak(r)}</b>연속</span><span><b>${bestStreak(r)}</b>최고</span><span><b>${p7 === null ? '–' : p7 + '%'}</b>7일</span><span><b>${p30 === null ? '–' : p30 + '%'}</b>30일</span></div>
    ${open ? routineDetail(r, cv) : ''}
  </div>`;
}
// 펼친 루틴: 최근 5주 히트맵 + 날짜별 메모 + 수정·삭제
function routineDetail(r, cv){
  const T = S.today, end = addK(weekStartOf(T), 6), start = addK(end, -34);
  const heads = Array.from({ length: 7 }, (_, i) => `<em>${WD[(i + S.set.weekStart) % 7]}</em>`).join('');
  const cells = Array.from({ length: 35 }, (_, i) => {
    const d = addK(start, i), st = d > T ? 'fut' : rState(r, d);
    return `<span class="${st}${d === T ? ' now' : ''}" style="--cc:${cv}" title="${mdw(d)}${d > T ? '' : ' ' + R_STATE_TXT[st]}">${+d.slice(8)}</span>`;
  }).join('');
  const memos = Object.keys(r.log).filter(k => r.log[k].memo).sort().reverse().slice(0, 6);
  return `<div class="rdet">
    <div class="heat" role="img" aria-label="${esc(r.title)} 최근 5주 기록">${heads}${cells}</div>
    <div>${r.memo ? `<p class="tmemo">${esc(r.memo)}</p>` : ''}
      ${memos.length ? `<ul class="rlog">${memos.map(k => `<li><b>${mdw(k)}</b>${esc(r.log[k].memo)}</li>`).join('')}</ul>` : '<p class="empty">하루 페이지에서 루틴 옆 ‘메모’를 누르면 그날의 짧은 기록이 여기 모여요.</p>'}
      <div class="tact" style="margin-top:12px"><button class="btn sm" data-act="r-edit" data-id="${esc(r.id)}">수정</button><button class="btn sm danger" data-act="r-del" data-id="${esc(r.id)}">삭제</button></div>
    </div>
  </div>`;
}
// 기분 꺾은선 (1 최악 ~ 5 최고). 기록 없는 날은 선을 끊는다
function drawMood(el, data){
  const W = el.clientWidth, H = el.clientHeight;
  if (!W || !H) return;
  const m = { l: 46, r: 16, t: 14, b: 28 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
  const X = i => m.l + iw * i / (data.length - 1), Y = v => m.t + ih * (1 - (v - 1) / 4);
  let s = '';
  for (const [v, name] of [[1, '최악'], [3, '보통'], [5, '최고']]) s += `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/><text class="yl" x="${m.l - 8}" y="${Y(v) + 4}">${name}</text>`;
  let d = '', pen = false;
  data.forEach((x, i) => { if (x.v === null){ pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)},${Y(x.v).toFixed(1)}`; pen = true; });
  if (d) s += `<path class="ln" d="${d}"/>`;
  data.forEach((x, i) => { if (x.v !== null) s += `<circle class="pt" cx="${X(i)}" cy="${Y(x.v)}" r="4"/>`; });
  const every = Math.ceil(data.length / (W < 520 ? 4 : 6));
  data.forEach((x, i) => { if ((data.length - 1 - i) % every === 0) s += `<text class="xl" x="${X(i)}" y="${H - 8}">${md(x.d)}</text>`; });
  s += `<line class="xh" x1="0" x2="0" y1="${m.t}" y2="${H - m.b}" visibility="hidden"/>`;
  const sw = iw / (data.length - 1);
  data.forEach((x, i) => { s += `<rect class="hit" x="${X(i) - sw / 2}" y="${m.t}" width="${sw}" height="${ih}" data-tip="${mdw(x.d)} 기분 ${x.v ? MOODS[x.v - 1][1] : '기록 없음'}" data-x="${X(i)}"/>`; });
  el.querySelector('svg').innerHTML = s;
}

/* =====================================================================
   13. 그리기 — 오른쪽 하루 페이지
   ===================================================================== */
let dayStale = false;
const isTyping = () => { const a = document.activeElement; return !!(a && $day.contains(a) && a.matches('input:not([type=range]):not([type=checkbox]),textarea,select')); };
function renderDay(force){
  // 글을 쓰는 중에는 다시 그리지 않는다 (커서가 날아가지 않게)
  if (!force && isTyping()){ dayStale = true; return; }
  dayStale = false;
  const d = S.sel, T = S.today, dd = gap(T, d), hol = holiday(d);
  const rel = dd === 0 ? '오늘' : dd === 1 ? '내일' : dd === -1 ? '어제' : dd > 0 ? `${dd}일 후` : `${-dd}일 전`;
  let h = `<header class="dh"><div class="dnum">${+d.slice(8)}</div><div><div class="dline">${+d.slice(0, 4)}년 ${+d.slice(5, 7)}월 ${WD[wdOf(d)]}요일</div><span class="rel ${dd === 0 ? 'is-today' : ''}">${rel}</span>${hol ? `<span class="hol">${esc(hol)}</span>` : ''}</div></header>`;
  if (!S.ready){ $day.innerHTML = h + '<p class="empty">저장된 기록을 불러오는 중이에요.</p>'; return; }
  if (S.sample) h += `<div class="banner"><p>지금 보이는 항목은 둘러보기용 예시예요. 할 일, 루틴, 주요 날짜를 직접 추가하면 예시는 사라지고, 그때부터 저장됩니다.</p><button class="btn sm" data-act="hide-sample">예시 지우고 시작</button></div>`;
  if (S.note) h += `<div class="banner note" role="status"><p>${esc(S.note)}</p>${S.noteAct === 'cloud' ? '<button class="btn sm" data-act="cloud">기기 연결 관리</button>' : '<button class="btn sm" data-act="help">저장 방식 보기</button>'}</div>`;
  // 기기에만 저장되는 경우: 7일마다 백업 알림
  if (isLocalKind() && !(CLOUD && Cloud.on && Cloud.state === 'ok') && !S.sample && (S.tasks.size || S.routines.size || S.memos.size) && (!S.set.lastBackup || gap(S.set.lastBackup, T) >= 7))
    h += `<div class="banner"><p>이 기기에만 저장되고 있어요. 휴대폰을 바꾸거나 브라우저 기록을 지우면 사라질 수 있으니 백업 파일을 받아 두세요. 마지막 백업: ${S.set.lastBackup ? mdw(S.set.lastBackup) : '없음'}</p><button class="btn sm" data-act="backup">지금 백업</button></div>`;

  // 한눈에: 이 날의 할 일·루틴·밀린 할 일·가까운 D-day 수와 그 묶음으로 바로 가기
  const list = sortTasks(tasksAll().filter(t => activeOn(t, d)));
  const late = d === T ? sortTasks(tasksAll().filter(t => !t.done && t.due < T)) : [];
  const lt = dayLight(d), up = upcoming(5), nx = d === T ? up[0] : null;
  h += `<nav class="glance" aria-label="이 날 한눈에">
    <button data-act="jump" data-to="secTask"><b>${list.filter(t => t.done).length}/${list.length}</b><span>할 일</span></button>
    ${lt ? `<button data-act="jump" data-to="secRoutine"><b><i class="lamp ${lt.k}"></i>${lt.done}/${lt.total}</b><span>루틴</span></button>` : ''}
    ${late.length ? `<button class="late" data-act="jump" data-to="secLate"><b>${late.length}</b><span>밀린 할 일</span></button>` : ''}
    ${nx ? `<button class="dd" data-act="jump" data-to="secDday" title="${esc(nx.e.title)}"><b>${gap(T, nx.d) === 0 ? 'D-day' : 'D-' + gap(T, nx.d)}</b><span>${esc(nx.e.title)}</span></button>` : ''}
  </nav>`;
  // 그날의 주요 날짜 (테이프)
  const evs = evOn(d);
  if (evs.length) h += `<section class="sec"><h3>주요 날짜<button class="link" data-act="ev-new">추가</button></h3><ul class="evl">${evs.map(e => `<li class="evr"><span class="tape" style="--tc:${evColor(e)}">${esc(e.title)}</span><span class="muted" style="font-size:14px">${esc(e.type)}${e.yearly ? ', 매년' : ''}</span><button class="link" data-act="ev-edit" data-id="${esc(e.id)}">수정</button>${e.memo ? `<p>${esc(e.memo)}</p>` : ''}</li>`).join('')}</ul></section>`;

  h += routineBlock(d);

  h += `<section class="sec" id="secTask"><h3>할 일 <span class="cnt">${list.filter(t => t.done).length}/${list.length} 완료</span></h3>
    <div class="qa"><input id="qa" autocomplete="off" enterkeyhint="done" placeholder="할 일 적고 Enter" aria-label="할 일 빠르게 추가"><button class="btn" data-act="new">자세히</button></div>
    <p class="hint">#분류 !중요도(! ~ !!!) ~목표일 을 함께 적을 수 있어요. 예: 보고서 초안 #업무 !! ~12/10</p>
    ${list.length ? `<div class="tl">${list.map(t => taskRow(t, d)).join('')}</div>` : '<p class="empty">이 날 할 일이 없어요. 위 칸에 적고 Enter를 누르면 바로 추가돼요.</p>'}</section>`;

  if (late.length) h += `<section class="sec" id="secLate"><h3>밀린 할 일 <span class="cnt late">${late.length}개</span></h3><div class="tl">${late.map(t => taskRow(t, d)).join('')}</div></section>`;
  // 하루 메모 + 기분 (마이루틴의 기분 기록)
  const memo = memoOf(d) || { text: '', mood: 0 };
  h += `<section class="sec" id="secMemo"><h3><label for="memo">하루 메모</label></h3>
    <div class="moods" role="group" aria-label="오늘 기분">${MOODS.map(([v, name, c]) => `<button data-act="mood" data-m="${v}" data-d="${d}" aria-pressed="${memo.mood === v}" style="--mc:${c}"><i></i>${name}</button>`).join('')}</div>
    <textarea id="memo" data-d="${d}" rows="3" placeholder="오늘의 메모, 회고, 떠오른 생각">${esc(memo.text || '')}</textarea></section>`;
  h += `<section class="sec" id="secDday"><h3>다가오는 D-day<button class="link" data-act="ev-new">주요 날짜 추가</button></h3>${up.length ? `<ul class="dday">${up.map(x => {
    const n = gap(T, x.d);
    return `<li><button data-act="sel" data-d="${x.d}"><span class="dd">${n === 0 ? 'D-day' : 'D-' + n}</span><span class="tape" style="--tc:${evColor(x.e)}">${esc(x.e.title)}</span><span class="muted">${mdw(x.d)}</span></button></li>`;
  }).join('')}</ul>` : '<p class="empty">기념일, 시험, 마감처럼 꼭 기억할 날을 추가하면 남은 날을 세어 드려요.</p>'}</section>`;
  $day.innerHTML = h;
}
// 그 날의 루틴 묶음: 아침·오후·저녁·언제든으로 나눠 도장 찍기 (하루 페이지와 휴대폰 루틴 화면에서 함께 씀)
function routineBlock(d, title){
  const rs = sortRoutines(routinesAll().filter(r => onDay(r, d)));
  const lt = dayLight(d);
  let h = `<section class="sec" id="${title ? 'secRToday' : 'secRoutine'}"><h3>${title || '루틴'} ${lt ? `<span class="lt"><i class="lamp ${lt.k}"></i>${lt.txt} ${lt.done}/${lt.total}</span>` : ''}<button class="link" data-act="r-new">추가</button></h3>`;
  if (rs.length){
    if (d > S.today) h += '<p class="hint" style="margin:0">앞으로 올 날이라 미리 보기만 할 수 있어요.</p>';
    for (const [pk, pn] of PARTS){
      const list = rs.filter(r => r.part === pk);
      if (list.length) h += `<p class="rpart">${pn}</p>` + list.map(r => routineRow(r, d)).join('');
    }
  } else {
    h += `<p class="empty">${routinesAll().length ? '이 날 할 루틴이 없어요.' : '물 마시기, 스트레칭처럼 매일 반복할 습관을 루틴으로 만들면 여기서 도장을 찍을 수 있어요.'}</p>`
      + (routinesAll().length ? '' : '<div class="cta"><button class="btn sm" data-act="view" data-v="routine">추천 루틴 보기</button><button class="btn sm primary" data-act="r-new">루틴 만들기</button></div>');
  }
  return h + '</section>';
}
// 루틴 한 줄: 도장 버튼 + 이름·연속 기록 + '⋯'(쉼·1회 빼기·고치기·메모)
function routineRow(r, d){
  const s = rState(r, d), e = r.log[d] || { n: 0, rest: false, memo: '' }, cv = rColor(r);
  const p = Math.round(Math.min(e.n, r.goal) / r.goal * 100), fut = d > S.today, st = streak(r), id = esc(r.id);
  const inner = s === 'done' ? stampSvg(S.set.stamp) : s === 'rest' ? '<span>쉼</span>' : r.goal > 1 ? `<span>${e.n}/${r.goal}</span>` : '';
  // 화면 읽기 프로그램용 이름: 도장 안에 보이는 글자(3/8, 쉼)가 이름에 그대로 들어가게
  const label = s === 'rest' ? `${r.title} 쉼, 누르면 쉼을 풀고 기록` : r.goal > 1 ? `${r.title} ${e.n}/${r.goal}, 누르면 1회 추가` : s === 'done' ? `${r.title} 달성함, 누르면 취소` : `${r.title}, 누르면 달성`;
  return `<div class="rrow ${s}">
    <button class="stamp ${s === 'done' ? 'done' : s === 'rest' ? 'rest' : ''}" style="--cc:${cv};--p:${p}" data-act="rtap" data-id="${id}" data-d="${d}" ${fut ? 'disabled' : ''} aria-label="${esc(label)}"><b>${inner}</b></button>
    <div><div class="rname">${esc(r.title)}${r.sample ? ' <span class="smp">예시</span>' : ''}</div><div class="rmeta">${st >= 2 ? `<span class="streak">${st}일 연속</span>` : ''}${r.goal > 1 ? `<span>하루 ${r.goal}회</span>` : ''}${s === 'miss' ? '<span>못 함</span>' : ''}${e.memo ? `<span>${esc(e.memo)}</span>` : ''}</div></div>
    <div class="racts"><button class="rmore" data-act="rmore" data-id="${id}" data-d="${d}" aria-haspopup="dialog" aria-label="${esc(r.title)} 더 보기: 쉼, ${r.goal > 1 ? '1회 빼기, ' : ''}메모, 고치기">${IC.more}</button></div>
  </div>`;
}
function taskRow(t, d){
  const p = pct(t), st = stateOf(t), cat = catOf(t.cat), open = S.open === t.id, left = gap(S.today, t.due);
  const dueTxt = t.done ? '완료' : left === 0 ? '오늘 마감' : left > 0 ? `D-${left}` : `${-left}일 지남`;
  const sd = t.steps.filter(s => s.done).length;
  return `<div class="trow ${st} ${open ? 'open' : ''}">
    <button class="chk" role="checkbox" aria-checked="${t.done}" data-act="chk" data-id="${esc(t.id)}" aria-label="${esc(t.title)} 완료">${IC.check}</button>
    <button class="tmain" data-act="open" data-id="${esc(t.id)}" aria-expanded="${open}">
      <span class="tt">${prioIcon(t.prio)}<span>${esc(t.title)}</span>${t.sample ? '<span class="smp">예시</span>' : ''}</span>
      <span class="meta"><span class="cat" style="--cc:${catVar(cat)}">${esc(cat ? cat.name : '분류 없음')}</span><span>${md(t.start)}${t.start !== t.due ? '–' + md(t.due) : ''}</span><span class="due ${st}">${dueTxt}</span>${t.steps.length ? `<span>단계 ${sd}/${t.steps.length}</span>` : ''}<span>${STATE_TXT[st]}</span></span>
      <span class="prog"><span class="pb"><i style="width:${p}%;--cc:${catVar(cat)}"></i></span><b>${p}%</b></span>
    </button>
    ${open ? taskDetail(t, d) : ''}
  </div>`;
}
function taskDetail(t, d){
  const id = esc(t.id);
  const past = Object.keys(t.logs).filter(k => k !== d).sort().reverse();
  const logDay = activeOn(t, d) ? d : (S.today <= t.due ? S.today : t.due);
  return `<div class="tdet">
    ${t.steps.length ? `<ul class="steps">${t.steps.map((s, i) => `<li><button class="sbox" role="checkbox" aria-checked="${s.done}" data-act="step" data-id="${id}" data-i="${i}" aria-label="${esc(s.t)}">${IC.check}</button><span class="${s.done ? 'sdone' : ''}">${esc(s.t)}</span><button class="x" data-act="step-del" data-id="${id}" data-i="${i}" aria-label="${esc(s.t)} 단계 삭제">×</button></li>`).join('')}</ul>` : ''}
    <input id="stepAdd" data-id="${id}" autocomplete="off" enterkeyhint="enter" placeholder="세부 단계 추가 후 Enter" aria-label="세부 단계 추가">
    ${t.steps.length ? '<p class="hint" style="margin:0">진척도는 세부 단계 완료 비율로 자동 계산돼요.</p>'
      : `<label class="rng"><span>진척도 <b id="rv">${t.done ? 100 : t.progress}%</b></span><input type="range" min="0" max="100" step="5" value="${t.done ? 100 : t.progress}" data-prog="${id}"></label>`}
    <label class="logl" for="log">${mdw(logDay)} 작업 기록${t.hist[logDay] != null ? `<span class="muted">이 날 진척도 ${t.hist[logDay]}%</span>` : ''}</label>
    <textarea id="log" rows="3" data-log="${id}" data-d="${logDay}" placeholder="이 날 한 작업, 막힌 점, 다음에 할 일">${esc(t.logs[logDay] || '')}</textarea>
    ${past.length ? `<details class="past"><summary>지난 작업 기록 ${past.length}개</summary><ul>${past.map(k => `<li><b>${mdw(k)}</b>${t.hist[k] != null ? ` <span class="muted">진척도 ${t.hist[k]}%</span>` : ''}<p>${esc(t.logs[k])}</p></li>`).join('')}</ul></details>` : ''}
    ${t.memo ? `<p class="tmemo">${esc(t.memo)}</p>` : ''}
    <div class="tact">
      <button class="btn sm" data-act="edit" data-id="${id}">수정</button>
      ${!t.done ? `<button class="btn sm" data-act="snooze" data-id="${id}">목표일 하루 미루기</button>` : ''}
      ${!t.done && t.due < S.today ? `<button class="btn sm" data-act="to-today" data-id="${id}">오늘로 옮기기</button>` : ''}
      <button class="btn sm danger" data-act="del" data-id="${id}">삭제</button>
    </div>
  </div>`;
}

/* =====================================================================
   14. 전체 그리기와 이동
   ===================================================================== */
const $sheet = $('.sheet');
function render(force){
  $sheet.dataset.v = S.view;                    // 휴대폰에서는 이 값으로 한 화면만 보여 준다 (CSS)
  renderHeader();
  renderBoard();
  renderDay(force);
  syncHistory();
}
function renderBoard(){
  const v = bview();
  if (v === 'month') renderMonth(); else if (v === 'week') renderWeek(); else if (v === 'routine') renderRoutine();
}
// fromBoard: 달력·주간 화면에서 날짜를 눌렀는지 (휴대폰에서는 그 날의 하루 화면으로 넘어간다)
function select(d, keepOpen, fromBoard){
  S.sel = d;
  if (!keepOpen) S.open = null;
  const phoneJump = fromBoard && isPhone();
  if (phoneJump) S.view = 'day';
  const v = bview();
  if ((v === 'month' || v === 'day') && d.slice(0, 7) !== S.cursor.slice(0, 7)) S.cursor = d.slice(0, 8) + '01';
  if (v === 'week' && weekStartOf(d) !== weekStartOf(S.cursor)) S.cursor = d;
  render(true);
  if (phoneJump){ scrollTo(0, 0); return; }
  // 화면이 좁아 하루 페이지가 아래에 있으면, 안 보일 때만 그쪽으로 스크롤
  if (!isPhone() && innerWidth <= 1020){
    const r = $day.getBoundingClientRect();
    if (r.top > innerHeight - 60) $day.scrollIntoView({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' });
  }
}
function move(n){
  const v = S.view === 'day' && isPhone() ? 'day' : bview();
  if (v === 'day'){ S.sel = S.cursor = addK(S.sel, n); S.open = null; render(true); }
  else if (v === 'month'){ const d = parse(S.cursor); S.cursor = fmt(new Date(d.getFullYear(), d.getMonth() + n, 1)); render(); }
  else if (v === 'week'){ S.cursor = addK(S.cursor, 7 * n); S.sel = addK(S.sel, 7 * n); render(true); }
}
function goToday(){ S.cursor = S.sel = S.today; S.open = null; render(true); }
function setView(v){
  if (v === S.view) return;
  S.view = v;
  S.cursor = S.sel;
  S.openR = null;
  try { localStorage.setItem('todo-planner-view', v); } catch (e) {}
  render(true);
  if (isPhone()) scrollTo(0, 0);
}
// 월간 달력의 한 주를 눌렀을 때: 그 줄에서 주간 플랜이 펼쳐지듯 열린다
function openWeek(ws, btn){
  const row = btn && btn.closest('.wk');
  let from = null;
  if (row && !reduced() && $board.animate){
    const br = $board.getBoundingClientRect(), rr = row.getBoundingClientRect();
    from = { top: rr.top - br.top, h: rr.height };
  }
  S.view = 'week';
  S.cursor = ws;
  const we = addK(ws, 6);
  if (!(S.sel >= ws && S.sel <= we)) S.sel = S.today >= ws && S.today <= we ? S.today : ws;
  try { localStorage.setItem('todo-planner-view', 'week'); } catch (e) {}
  render(true);
  if (from){
    const H = $board.getBoundingClientRect().height;
    $board.animate([{ clipPath: `inset(${from.top}px 0 ${Math.max(0, H - from.top - from.h)}px 0)` }, { clipPath: 'inset(0 0 0 0)' }], { duration: 420, easing: 'cubic-bezier(.2,.7,.2,1)' });
  }
}

/* =====================================================================
   15. 대화상자 — 할 일 / 주요 날짜 / 설정
   ===================================================================== */
function fillCats(sel, cur, allowNew = true){
  sel.innerHTML = S.set.cats.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('') + '<option value="">분류 없음</option>' + (allowNew ? '<option value="__new">새 분류 만들기</option>' : '');
  sel.value = S.set.cats.some(c => c.id === cur) ? cur : '';
}
function openTaskDlg(id){
  const t = id ? findTask(id) : null;
  S.editId = t ? t.id : null;
  $('#tdlgT').textContent = t ? '할 일 수정' : '할 일 추가';
  $('#fTitle').value = t ? t.title : ($('#qa')?.value.trim() || '');
  $('#fStart').value = t ? t.start : S.sel;
  $('#fDue').value = t ? t.due : S.sel;
  fillCats($('#fCat'), t ? t.cat : S.set.lastCat);
  $('#fNewCatL').hidden = true;
  $('#fNewCat').value = '';
  for (const r of $$('input[name=fPrio]')) r.checked = r.value === (t ? t.prio : '');
  $('#fSteps').value = t ? t.steps.map(s => s.t).join('\n') : '';
  $('#fMemo').value = t ? t.memo : '';
  $('#fErr').textContent = '';
  $('#fDel').hidden = !t;
  $('#tdlg').showModal();
  $('#fTitle').focus();
}
$('#fCat').addEventListener('change', e => { const nw = e.target.value === '__new'; $('#fNewCatL').hidden = !nw; if (nw) $('#fNewCat').focus(); });
$('#fStart').addEventListener('change', () => { if ($('#fDue').value < $('#fStart').value) $('#fDue').value = $('#fStart').value; });
$('#fCancel').addEventListener('click', () => $('#tdlg').close());
$('#fDel').addEventListener('click', () => { const id = S.editId; $('#tdlg').close(); delTask(id); });
$('#tform').addEventListener('submit', e => {
  e.preventDefault();
  const err = m => { $('#fErr').textContent = m; };
  const title = $('#fTitle').value.trim(), start = $('#fStart').value, due = $('#fDue').value;
  if (!title) return err('제목을 적어 주세요.');
  if (!isK(start) || !isK(due)) return err('시작일과 목표 일자를 골라 주세요.');
  if (due < start) return err('목표 일자는 시작일보다 빠를 수 없어요.');
  let cat = $('#fCat').value;
  if (cat === '__new'){
    const nm = $('#fNewCat').value.trim();
    if (!nm) return err('새 분류 이름을 적어 주세요.');
    cat = catByName(nm, true).id;
  }
  const prio = ($('input[name=fPrio]:checked') || { value: '' }).value;
  const lines = $('#fSteps').value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 50);
  const isNew = !S.editId;
  const t = isNew ? normTask({ id: uid(), created: Date.now() }) : findTask(S.editId);
  if (!t){ $('#tdlg').close(); return; }
  // 같은 이름의 단계는 완료 상태를 그대로 이어 받는다
  const old = new Map();
  for (const s of t.steps){ if (!old.has(s.t)) old.set(s.t, []); old.get(s.t).push(s.done); }
  Object.assign(t, { title: title.slice(0, 200), start, due, cat, prio, memo: $('#fMemo').value.slice(0, 5000),
    steps: lines.map(x => ({ t: x.slice(0, 200), done: (old.get(x) || []).shift() || false })) });
  if (t.steps.length && t.steps.every(s => s.done) && !t.done){ t.done = true; t.doneAt = S.today; }
  if (isNew) markReal();
  if (cat && cat !== S.set.lastCat){ S.set.lastCat = cat; saveSet(); }
  saveTask(t);
  $('#tdlg').close();
  S.open = t.id;
  if (!activeOn(t, S.sel)) S.sel = clampK(S.sel, t.start, t.due);
  render(true);
  toast(isNew ? '할 일을 추가했어요.' : '할 일을 고쳤어요.');
});

$('#eTypes').insertAdjacentHTML('beforeend', Object.keys(EV_TYPES).map(k =>
  `<label><input type="radio" name="eType" value="${k}"><span><i style="--tc:${EV_TYPES[k] >= 0 ? `var(--c${EV_TYPES[k]})` : 'var(--cx)'}"></i>${k}</span></label>`).join(''));
function openEvDlg(id){
  const e = id ? findEvent(id) : null;
  S.editEv = e ? e.id : null;
  $('#edlgT').textContent = e ? '주요 날짜 수정' : '주요 날짜 추가';
  $('#eTitle').value = e ? e.title : '';
  $('#eDate').value = e ? e.date : S.sel;
  for (const r of $$('input[name=eType]')) r.checked = r.value === (e ? e.type : '기념일');
  $('#eYearly').checked = e ? e.yearly : false;
  $('#eMemo').value = e ? e.memo : '';
  $('#eErr').textContent = '';
  $('#eDel').hidden = !e;
  $('#edlg').showModal();
  $('#eTitle').focus();
}
$('#eCancel').addEventListener('click', () => $('#edlg').close());
$('#eDel').addEventListener('click', () => { const id = S.editEv; $('#edlg').close(); delEvent(id); });
$('#eform').addEventListener('submit', ev => {
  ev.preventDefault();
  const title = $('#eTitle').value.trim(), date = $('#eDate').value;
  if (!title){ $('#eErr').textContent = '이름을 적어 주세요.'; return; }
  if (!isK(date)){ $('#eErr').textContent = '날짜를 골라 주세요.'; return; }
  const isNew = !S.editEv;
  const e = isNew ? normEvent({ id: uid() }) : findEvent(S.editEv);
  if (!e){ $('#edlg').close(); return; }
  Object.assign(e, { title: title.slice(0, 100), date, type: ($('input[name=eType]:checked') || { value: '기타' }).value, yearly: $('#eYearly').checked, memo: $('#eMemo').value.slice(0, 2000) });
  if (isNew) markReal();
  saveEvent(e);
  $('#edlg').close();
  S.sel = date;
  if (S.view === 'month') S.cursor = date; else if (weekStartOf(date) !== weekStartOf(S.cursor)) S.cursor = date;
  render(true);
  toast(isNew ? `‘${e.title}’ 날짜를 표시했어요.` : '주요 날짜를 고쳤어요.');
});

// ---- 루틴 만들기·수정 창 ----
$('#rParts').insertAdjacentHTML('beforeend', PARTS.map(([k, n]) => `<label><input type="radio" name="rPart" value="${k}"><span>${n}</span></label>`).join(''));
$('#rDays').insertAdjacentHTML('beforeend', [0, 1, 2, 3, 4, 5, 6].map(i => `<label><input type="checkbox" name="rDay" value="${i}"><span>${WD[i]}</span></label>`).join(''));
function openRoutineDlg(id, preset){
  const r = id ? findRoutine(id) : null, p = preset || {};
  S.editR = r ? r.id : null;
  $('#rdlgT').textContent = r ? '루틴 수정' : '루틴 만들기';
  $('#rTitle').value = r ? r.title : (p.title || '');
  const part = r ? r.part : (p.part || 'any');
  for (const x of $$('input[name=rPart]')) x.checked = x.value === part;
  const days = r ? r.days : (p.days || [0, 1, 2, 3, 4, 5, 6]);
  for (const x of $$('input[name=rDay]')) x.checked = days.includes(+x.value);
  $('#rGoal').value = r ? r.goal : (p.goal || 1);
  fillCats($('#rCat'), r ? r.cat : (p.cat || ''), false);
  $('#rStart').value = r ? r.start : S.today;
  $('#rMemo').value = r ? r.memo : '';
  $('#rStopL').hidden = !r;
  $('#rStop').checked = !!(r && r.end);
  $('#rErr').textContent = '';
  $('#rDel').hidden = !r;
  $('#rdlg').showModal();
  (p.title ? $('#rGoal') : $('#rTitle')).focus();
}
$('#rform').addEventListener('click', e => {
  const b = e.target.closest('[data-days]');
  if (b) for (const x of $$('input[name=rDay]')) x.checked = b.dataset.days.includes(x.value);
});
$('#rCancel').addEventListener('click', () => $('#rdlg').close());
$('#rDel').addEventListener('click', () => { const id = S.editR; $('#rdlg').close(); delRoutine(id); });
$('#rform').addEventListener('submit', e => {
  e.preventDefault();
  const err = m => { $('#rErr').textContent = m; };
  const title = $('#rTitle').value.trim(), start = $('#rStart').value;
  const days = $$('input[name=rDay]:checked').map(x => +x.value).sort((a, b) => a - b);
  const goal = Math.round(Number($('#rGoal').value));
  if (!title) return err('루틴 이름을 적어 주세요.');
  if (!days.length) return err('반복할 요일을 하루 이상 골라 주세요.');
  if (!(goal >= 1 && goal <= 20)) return err('하루 목표 횟수는 1부터 20 사이로 적어 주세요.');
  if (!isK(start)) return err('시작일을 골라 주세요.');
  const isNew = !S.editR;
  const r = isNew ? normRoutine({ id: uid(), created: Date.now(), order: Date.now() }) : findRoutine(S.editR);
  if (!r){ $('#rdlg').close(); return; }
  const stop = !isNew && $('#rStop').checked;
  const yday = addK(S.today, -1);
  Object.assign(r, {
    title: title.slice(0, 60), part: ($('input[name=rPart]:checked') || { value: 'any' }).value, days, goal,
    cat: $('#rCat').value, start, memo: $('#rMemo').value.slice(0, 1000),
    end: stop ? (r.end || (yday < start ? start : yday)) : ''      // 그만두면 어제까지만 해야 하는 날로 셈
  });
  if (isNew) markReal();
  saveRoutine(r);
  $('#rdlg').close();
  render(true);
  toast(isNew ? `‘${r.title}’ 루틴을 만들었어요. 하루 화면에서 도장을 찍어 보세요.` : stop ? '루틴을 그만두었어요. 기록은 루틴 화면 아래에 남아 있어요.' : '루틴을 고쳤어요.');
});

// ---- 버전 ----
const APP_VER = '투두 플래너 v3.1 · 2026-12-10';
// ---- 찾기: 할 일(제목·메모·일별 기록·세부 단계), 주요 날짜, 루틴, 하루 메모 ----
function openSearch(){ $('#qIn').value = ''; runSearch(''); $('#qdlg').showModal(); $('#qIn').focus(); }
function hiMark(text, q){            // 찾은 말을 노란 표시로 (글자는 모두 esc로 안전하게)
  const i = text.toLowerCase().indexOf(q);
  if (i < 0) return esc(text);
  return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length));
}
function snippet(text, q){           // 긴 글에서 찾은 말 앞뒤만
  const i = text.toLowerCase().indexOf(q);
  if (i < 0) return text.slice(0, 60);
  const a = Math.max(0, i - 18);
  return (a ? '…' : '') + text.slice(a, i + q.length + 36).replace(/\s+/g, ' ');
}
function runSearch(raw){
  const q = raw.trim().toLowerCase(), out = [];
  if (q){
    const has = v => typeof v === 'string' && v.toLowerCase().includes(q);
    for (const t of tasksAll()){
      const inLog = Object.entries(t.logs).find(([, v]) => has(v)), inStep = t.steps.find(x => has(x.t));
      if (has(t.title) || has(t.memo) || inLog || inStep){
        const sub = has(t.title) ? `${md(t.start)}${t.start !== t.due ? '–' + md(t.due) : ''} · ${t.done ? '완료' : pct(t) + '%'}`
          : inLog ? `${md(inLog[0])} 기록: ${snippet(inLog[1], q)}` : inStep ? `세부 단계: ${inStep.t}` : `메모: ${snippet(t.memo, q)}`;
        out.push({ k: '할 일', type: 'task', id: t.id, d: t.start <= S.today && S.today <= t.due ? S.today : t.due, title: t.title, sub, sort: t.due });
      }
    }
    for (const e of eventsAll()) if (has(e.title) || has(e.memo)){
      const d = nextOcc(e) || e.date;
      out.push({ k: '주요 날짜', type: 'day', d, title: e.title, sub: `${mdw(d)}${e.yearly ? ' · 매년' : ''}`, sort: d });
    }
    for (const r of routinesAll()) if (has(r.title) || has(r.memo)){
      out.push({ k: '루틴', type: 'routine', id: r.id, title: r.title, sub: `${PART_NAME[r.part]} · ${schedText(r)}`, sort: '' });
    }
    const memos = new Map([...(S.sample ? S.smp.memos : []), ...S.memos]);
    for (const [d, m] of memos) if (m && has(m.text)) out.push({ k: '메모', type: 'day', d, title: snippet(m.text, q), sub: mdw(d), sort: d });
  }
  const shown = out.slice(0, 40);
  $('#qInfo').textContent = !q ? '할 일 제목, 일별 기록, 주요 날짜, 루틴, 하루 메모에서 찾아요.' : out.length ? `${out.length}개 찾았어요${out.length > shown.length ? ' (앞 40개만 보여요)' : ''}.` : '찾는 말이 들어간 기록이 없어요.';
  $('#qRes').innerHTML = shown.map(x => `<li><button type="button" data-act="qgo" data-type="${x.type}" data-id="${esc(x.id || '')}" data-d="${esc(x.d || '')}"><span class="qk">${x.k}</span><span class="qt">${hiMark(x.title, q)}</span><span class="qs">${hiMark(x.sub, q)}</span></button></li>`).join('');
}
$('#qIn').addEventListener('input', e => runSearch(e.target.value));
// 찾기 칸의 Esc: 글자만 지워지는 대신 창을 닫는다
$('#qIn').addEventListener('keydown', e => { if (e.key === 'Escape'){ e.preventDefault(); $('#qdlg').close(); } });
$('#qform').addEventListener('submit', e => { e.preventDefault(); const b = $('#qRes button'); if (b && $('#qIn').value.trim() && document.activeElement === $('#qIn')) b.click(); else $('#qdlg').close(); });
function goResult(type, id, d){
  $('#qdlg').close();
  if (type === 'routine'){ S.openR = id; setView('routine'); scrollTo(0, 0); return; }
  if (type === 'task') S.open = id;
  S.cursor = d;
  select(d, type === 'task', true);
  if (!isPhone()) $day.scrollIntoView({ block: 'start' });
}
// ---- 사용법 ----
function openHelp(){
  $('#hStore').textContent = storeText();
  $('#hVer').textContent = APP_VER;
  $('#hdlg').showModal();
}
$('#hform').addEventListener('submit', e => { e.preventDefault(); $('#hdlg').close(); });
$('#sHelp').addEventListener('click', () => { $('#sdlg').close(); openHelp(); });

// ---- 루틴 '⋯' 창: 쉼, 1회 빼기, 고치기, 이 날의 메모 ----
const longDate = d => `${+d.slice(5, 7)}월 ${+d.slice(8)}일 ${WD[wdOf(d)]}요일`;
function openRoutineActions(id, d){
  const r = findRoutine(id);
  if (!r) return;
  const e = r.log[d] || { n: 0, rest: false, memo: '' }, fut = d > S.today;
  S.ra = { id, d, memo: e.memo || '' };
  $('#raT').textContent = r.title;
  $('#raD').textContent = longDate(d) + (d === S.today ? ', 오늘' : '') + (fut ? ' — 앞으로 올 날이라 기록은 그날 남길 수 있어요.' : '');
  $('#raRest').hidden = fut;
  $('#raRest').setAttribute('aria-pressed', String(!!e.rest));
  $('#raRestT').textContent = e.rest ? '쉼 취소' : d === S.today ? '오늘은 쉼' : '이 날은 쉼';
  $('#raMinus').hidden = fut || !(r.goal > 1 && e.n > 0);
  $('#raMinusS').textContent = `지금 ${e.n}/${r.goal}회`;
  $('#raMemoL').hidden = fut;
  $('#raMemo').value = e.memo || '';
  $('#radlg').showModal();
}
const closeRoutineActions = () => { if ($('#radlg').open) $('#radlg').close(); };
// 완료·Esc·뒤로 가기 어느 쪽으로 닫아도 바뀐 메모는 저장
$('#radlg').addEventListener('close', () => {
  const a = S.ra;
  S.ra = null;
  if (!a || a.d > S.today) return;
  const v = $('#raMemo').value.trim().slice(0, 300);
  if (v !== a.memo.trim()){ memoRoutine(a.id, a.d, v); render(true); }
});
$('#raform').addEventListener('submit', e => { e.preventDefault(); closeRoutineActions(); });
$('#raRest').addEventListener('click', () => { const a = S.ra; if (a){ closeRoutineActions(); restRoutine(a.id, a.d); } });
$('#raMinus').addEventListener('click', () => { const a = S.ra; if (a){ closeRoutineActions(); minusRoutine(a.id, a.d); } });
$('#raEdit').addEventListener('click', () => { const a = S.ra; if (a){ closeRoutineActions(); openRoutineDlg(a.id); } });

function renderSettings(){
  for (const r of $$('input[name=sWs]')) r.checked = +r.value === S.set.weekStart;
  $('#sHol').checked = S.set.holidays;
  $('#sVib').checked = S.set.vibrate;
  $('#sCats').innerHTML = S.set.cats.map(c => `<li><i class="sw" style="--cc:var(--c${c.c})"></i><input value="${esc(c.name)}" maxlength="20" data-cat-name="${esc(c.id)}" aria-label="분류 이름"><select data-cat-color="${esc(c.id)}" aria-label="${esc(c.name)} 색">${COLORS.map((n, i) => `<option value="${i}" ${i === c.c ? 'selected' : ''}>${n}</option>`).join('')}</select><button type="button" class="btn sm danger" data-cat-del="${esc(c.id)}">삭제</button></li>`).join('')
    || '<li class="muted" style="display:block;font-size:14px">분류가 없어요.</li>';
  $('#sStamp').innerHTML = '<legend>루틴을 마치면 찍히는 도장</legend>' + Object.keys(STAMPS).map(k =>
    `<label><input type="radio" name="sStamp" value="${k}" ${S.set.stamp === k ? 'checked' : ''}><span><b class="stampic">${stampSvg(k)}</b>${STAMP_NAME[k]}</span></label>`).join('');
  $('#sStore').textContent = storeText();
  if (CLOUD) $('#sCloudP').textContent = cloudStatusText();
  $('#sVer').textContent = APP_VER;
  $('#sBackup').textContent = `마지막 백업: ${S.set.lastBackup ? mdw(S.set.lastBackup) : '없음'}`;
  $('#sMsg').textContent = '';
  $('#sDump').hidden = true;
  // 설치: ① Claude 데스크톱 앱 ② 안드로이드 크롬 홈 화면 설치 ③ 아이폰은 방법 안내
  const ins = S.install, hosted = /^https?:$/.test(location.protocol) && !window.claude;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let mode = '';
  if (ins && (ins.state === 'available' || (ins.state === 'installed' && ins.desk.install.open))) mode = 'desk';
  else if (S.bip) mode = 'pwa';
  else if (hosted && ios && !standalone) mode = 'ios';
  $('#sInstall').hidden = !mode;
  $('#sInstallBtn').hidden = mode === 'ios';
  if (mode === 'desk'){
    $('#sInstallT').textContent = '데스크톱 앱';
    $('#sInstallP').textContent = 'Claude 데스크톱 앱에서 별도 창과 아이콘을 가진 앱으로 설치할 수 있어요.';
    $('#sInstallBtn').textContent = ins.state === 'available' ? '데스크톱 앱으로 설치' : '설치한 앱 열기';
  } else if (mode === 'pwa'){
    $('#sInstallT').textContent = '홈 화면 앱';
    $('#sInstallP').textContent = '휴대폰 홈 화면에 아이콘으로 설치하면 앱처럼 열리고, 인터넷이 없어도 쓸 수 있어요.';
    $('#sInstallBtn').textContent = '홈 화면에 설치';
  } else if (mode === 'ios'){
    $('#sInstallT').textContent = '홈 화면 앱';
    $('#sInstallP').textContent = '사파리 아래쪽의 공유 버튼을 누르고 ‘홈 화면에 추가’를 고르면 앱처럼 설치돼요. 홈 화면 앱으로 쓰면 기록이 더 오래 유지됩니다.';
  }
}
function openSettings(){ renderSettings(); $('#sdlg').showModal(); }
function storeText(){
  if (CLOUD && Cloud.on) return '이 기기에 먼저 저장하고, 연결 코드로 이은 다른 기기들과 서버를 거쳐 맞춰요. 서버에는 이 기기에서 암호화한 내용만 올라가서 운영자도 읽을 수 없어요. 인터넷이 없으면 기기에 저장해 두었다가 연결되면 올려요.';
  if (CLOUD && canStoreHere()) return '지금은 이 기기의 브라우저 저장소에만 저장돼요. 설정의 ‘여러 기기에서 쓰기’에서 연결 코드를 만들면 PC와 휴대폰이 같은 기록을 써요. 연결하지 않는다면 가끔 백업 파일을 받아 두세요.';
  return {
    db: 'Claude 계정의 개인 저장 공간에 자동 저장돼요. 다른 사람은 볼 수 없고, 같은 계정이면 휴대폰과 PC에서 이어서 쓸 수 있어요.',
    idb: '이 기기의 브라우저 저장소(IndexedDB)에 저장돼요. 홈 화면 앱으로 설치해 쓰면 오래 유지되지만, 기기를 바꾸면 옮겨지지 않으니 가끔 백업 파일을 받아 두세요.',
    local: '이 브라우저에만 저장돼요. 브라우저 기록을 지우면 사라지니 가끔 백업 파일을 받아 두세요.',
    memory: '지금은 저장되지 않아요. 창을 닫기 전에 백업 파일을 받아 두세요.',
    slow: '계정 저장소 응답을 기다리는 중이에요.',
    loading: '불러오는 중이에요.'
  }[Store.kind] || '';
}
$('#sform').addEventListener('submit', e => { e.preventDefault(); $('#sdlg').close(); });
$('#sform').addEventListener('change', e => {
  const el = e.target;
  if (el.name === 'sWs'){ S.set.weekStart = +el.value; saveSet(); render(); }
  else if (el.name === 'sStamp'){ S.set.stamp = el.value; saveSet(); render(); }
  else if (el.id === 'sHol'){ S.set.holidays = el.checked; saveSet(); render(); }
  else if (el.id === 'sVib'){ S.set.vibrate = el.checked; saveSet(); if (el.checked) buzz(); }
  else if (el.dataset.catName){
    const c = catOf(el.dataset.catName), v = el.value.trim().slice(0, 20);
    if (c && v){ c.name = v; saveSet(); render(); } else if (c) el.value = c.name;
  } else if (el.dataset.catColor){
    const c = catOf(el.dataset.catColor);
    if (c){ c.c = +el.value; saveSet(); render(); el.closest('li').querySelector('.sw').style.setProperty('--cc', `var(--c${c.c})`); }
  }
});
$('#sform').addEventListener('click', e => {
  const del = e.target.closest('[data-cat-del]');
  if (del){
    S.set.cats = S.set.cats.filter(c => c.id !== del.dataset.catDel);
    saveSet(); renderSettings(); render();
    $('#sMsg').textContent = '분류를 지웠어요. 그 분류였던 할 일은 ‘분류 없음’으로 보여요.';
  }
});
$('#sAddCat').addEventListener('click', () => {
  if (S.set.cats.length >= 30) return;
  S.set.cats.push({ id: uid(), name: '새 분류', c: S.set.cats.length % 8 });
  saveSet(); renderSettings(); render();
  const inputs = $$('#sCats input');
  inputs[inputs.length - 1]?.select();
});

/* =====================================================================
   16. 백업 저장·복사·불러오기
   ===================================================================== */
const backupText = () => JSON.stringify({ app: 'todo-planner', version: 2, exportedAt: new Date().toISOString(), docs: currentDocs() }, null, 2);
function markBackup(){ S.set.lastBackup = S.today; saveSet(); }
// 백업 파일 저장. 결과 문구를 돌려준다 (설정 창·하루 페이지 알림에서 함께 사용)
async function exportBackup(){
  const data = backupText(), name = `투두플래너-백업-${S.today}.json`;
  if (Store.dl){
    try { await Store.dl.save({ filename: name, data }); markBackup(); return '백업 파일을 저장했어요.'; }
    catch (err){ return err && err.code === 'declined' ? '저장을 취소했어요.' : '여기서는 파일로 저장할 수 없어요. 설정의 ‘백업 내용 복사’를 이용해 주세요.'; }
  }
  if (!window.claude){
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    markBackup();
    return '백업 파일을 저장했어요. 다운로드 폴더를 확인하세요.';
  }
  return '여기서는 파일로 저장할 수 없어요. 설정의 ‘백업 내용 복사’를 이용해 주세요.';
}
$('#sExport').addEventListener('click', async () => { const msg = await exportBackup(); renderSettings(); $('#sMsg').textContent = msg; render(); });
$('#sCopy').addEventListener('click', async () => {
  const data = backupText();
  try { await navigator.clipboard.writeText(data); markBackup(); $('#sBackup').textContent = `마지막 백업: ${mdw(S.today)}`; $('#sMsg').textContent = '백업 내용을 복사했어요. 메모장 등에 붙여 넣어 보관하세요.'; }
  catch (e){ const ta = $('#sDump'); ta.hidden = false; ta.value = data; ta.focus(); ta.select(); $('#sMsg').textContent = '자동 복사가 막혀 있어요. 아래 내용을 모두 선택해 복사하세요.'; }
});
$('#sImport').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  let obj;
  try { obj = JSON.parse(await f.text()); } catch (err){ $('#sMsg').textContent = '백업 파일을 읽지 못했어요. 이 앱에서 저장한 .json 파일인지 확인해 주세요.'; return; }
  const docs = obj && typeof obj === 'object' ? (obj.docs && typeof obj.docs === 'object' ? obj.docs : obj) : {};
  let nt = 0, ne = 0, nm = 0, nr = 0;
  for (const [k, v] of Object.entries(docs)){
    if (!v || typeof v !== 'object') continue;
    if (v.kind === 'task'){ const t = normTask({ ...v, sample: false }); S.tasks.set(t.id, t); persist('t_' + t.id, t); nt++; }
    else if (v.kind === 'event'){ const ev = normEvent({ ...v, sample: false }); S.events.set(ev.id, ev); persist('e_' + ev.id, ev); ne++; }
    else if (v.kind === 'routine'){ const r = normRoutine({ ...v, sample: false }); S.routines.set(r.id, r); persist('r_' + r.id, r); nr++; }
    else if (v.kind === 'memo' && isK(v.date)){ const m = normMemo(v); S.memos.set(m.date, m); persist('m_' + m.date, m); nm++; }
    else if (k === 'settings'){ for (const c of normSet(v).cats) if (!S.set.cats.some(x => x.id === c.id)) S.set.cats.push(c); }
  }
  if (nt + ne + nm + nr === 0){ $('#sMsg').textContent = '불러올 내용이 없는 파일이에요.'; return; }
  S.set.introDone = true; S.sample = false;
  saveSet(); renderSettings(); render(true);
  $('#sMsg').textContent = `할 일 ${nt}개, 루틴 ${nr}개, 주요 날짜 ${ne}개, 메모 ${nm}개를 불러왔어요.`;
});

/* =====================================================================
   17. 앱 설치 — Claude 데스크톱 앱 / 홈 화면 앱(PWA)
   ===================================================================== */
async function initDesktop(c){
  let desk = null;
  try { desk = await c.use('desktop'); } catch (e) {}
  if (!desk) return;
  if (desk.app && desk.app.dock){ desk.app.dock.setIcon(drawIcon()).catch(() => {}); return; }   // 설치된 앱 창 안
  if (desk.install){
    try { S.install = { desk, state: await desk.install.state() }; } catch (e) {}
  }
}
$('#sInstallBtn').addEventListener('click', async () => {
  const ins = S.install;
  let msg = '지금은 설치할 수 없어요.';
  try {
    if (ins && (ins.state === 'available' || ins.state === 'installed')){
      const r = ins.state === 'available' ? await ins.desk.install.request() : await ins.desk.install.open();
      msg = { installed: '설치를 시작했어요. 설치가 끝나면 앱 목록에서 열 수 있어요.', opened: '앱을 열었어요.', cancelled: '취소했어요.' }[r] || msg;
      ins.state = await ins.desk.install.state();
    } else if (S.bip){
      S.bip.prompt();
      const c = await S.bip.userChoice;
      S.bip = null;
      msg = c && c.outcome === 'accepted' ? '홈 화면에 설치했어요.' : '설치를 취소했어요.';
    }
  } catch (e) {}
  renderSettings();
  $('#sMsg').textContent = msg;
});
// 안드로이드 크롬 등에서 '홈 화면에 설치'가 가능해지면 알려 주는 이벤트 (웹에 올린 홈 화면 앱에서만)
addEventListener('beforeinstallprompt', e => { S.bip = e; });
addEventListener('appinstalled', () => { S.bip = null; toast('홈 화면에 설치했어요. 이제 아이콘으로 열 수 있어요.'); });
// 웹에 올린 홈 화면 앱(PWA) 배포본에서만 서비스 워커를 등록한다.
// 서비스 워커(sw.js)가 앱 파일을 기기에 보관해 두어, 인터넷이 없어도 앱이 열린다.
// manifest 링크가 없는 아티팩트·내려받은 파일에서는 아무 일도 하지 않는다.
const SW_OK = 'serviceWorker' in navigator && document.querySelector('link[rel="manifest"]') &&
  (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1');
if (SW_OK){
  const reg = () => navigator.serviceWorker.register('sw.js').catch(() => {});
  if (document.readyState === 'complete') reg(); else addEventListener('load', reg);
}
function drawIcon(){
  // 아이콘 '달력 + 체크 도장': 가운데가 (0,0)인 512칸 좌표로 그린다.
  // 머리말 로고(SVG), 파비콘, 홈 화면 앱 아이콘(PNG)도 같은 숫자를 쓴다.
  const S = 256, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const rr = (x, y, w, h, r) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); };
  g.fillStyle = '#2a3fd6'; g.fillRect(0, 0, S, S);
  g.translate(S / 2, S / 2); g.scale(S / 512, S / 512);
  g.fillStyle = '#ffffff'; rr(-170, -118, 300, 280, 40); g.fill();                     // 달력 종이
  g.save(); rr(-170, -118, 300, 280, 40); g.clip();
  g.fillStyle = '#1c1d24'; g.fillRect(-170, -118, 300, 74); g.restore();               // 머리 띠
  g.fillStyle = '#ffffff'; rr(-108, -156, 32, 70, 16); g.fill(); rr(42, -156, 32, 70, 16); g.fill();   // 고리 두 개
  g.fillStyle = '#c9cdd9'; rr(-130, -14, 150, 22, 11); g.fill(); rr(-130, 36, 96, 22, 11); g.fill();   // 할 일 줄
  g.fillStyle = '#ffe14a'; g.strokeStyle = '#2a3fd6'; g.lineWidth = 22;
  g.beginPath(); g.arc(96, 96, 104, 0, Math.PI * 2); g.fill(); g.stroke();             // 체크 도장 (파란 테두리로 종이와 띄움)
  g.strokeStyle = '#1c1d24'; g.lineWidth = 34; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(48, 98); g.lineTo(84, 134); g.lineTo(148, 66); g.stroke();   // 체크 표시
  return cv.toDataURL('image/png');
}

/* =====================================================================
   17-2. 기기 연결 — 연결 코드 하나로 여러 기기가 같은 기록을 쓴다
         (Cloudflare에 올린 배포본에서만 켜진다: <meta name="planner-cloud" content="1">)
   - 연결 코드(16바이트 난수)에서 HKDF로 네 가지 값을 만든다.
       계정 번호·인증값 → 서버로 보낸다 (서버는 인증값의 SHA-256만 저장)
       암호화 열쇠(AES-GCM)·문서 번호 열쇠(HMAC) → 이 기기 밖으로 나가지 않는다
   - 문서는 이 기기에서 암호화해 올린다. 서버는 내용도, 원래 문서 이름(t_…, m_2026-…)도 모른다.
   - 먼저 이 기기(IndexedDB)에 저장하고, 바뀐 문서만 모아 서버와 맞춘다.
     같은 문서를 두 기기에서 고치면 나중에 고친 쪽이 남는다. 루틴 도장·하루 메모·분류는 합친다.
   ===================================================================== */
const CLOUD = !window.claude && /^https?:$/.test(location.protocol) && document.querySelector('meta[name="planner-cloud"]')?.content === '1';
const CLOUD_LS = 'todo-planner-cloud';
const utf8 = new TextEncoder(), utf8d = new TextDecoder();
const Cloud = {
  on: false, code: '', keys: null, dev: '', cursor: 0,
  out: {},        // 아직 서버에 올리지 않은 문서: 키 → 고친 시각
  base: {},       // 올릴 문서마다 '고치기 전에 본 서버 시각'. 서버는 그 사이 다른 기기가 고쳤는지 이것으로 안다
  ts: {},         // 문서마다 이 기기가 알고 있는 마지막 시각 (나중에 고친 쪽을 가릴 때 씀)
  skew: 0, last: 0, usage: null, oldAuth: null,
  state: 'off', busy: false, again: false, timer: 0, fails: 0, cfg: null, tooBig: false, view: '',
  kidCache: new Map(), byKid: new Map(), tsWidget: null, tsToken: '', tsLoad: null
};
// 문서 키 모양 (할 일 t_, 주요 날짜 e_, 루틴 r_, 메모 m_날짜, 설정). 이 밖의 키는 받지 않는다
const DOC_KEY = /^(?:[ter]_[\w.:-]{1,64}|m_\d{4}-\d{2}-\d{2}|settings)$/;
const canStoreHere = () => Store.kind === 'idb' || Store.kind === 'local';

// ---- 연결 코드: Crockford Base32 26자(128비트) + 오타 확인 2자 → 4자씩 7묶음 ----
const CB32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function b32enc(bytes){
  let val = 0, bits = 0, out = '';
  for (const b of bytes){
    val = (val << 8) | b; bits += 8;
    while (bits >= 5){ out += CB32[(val >>> (bits - 5)) & 31]; bits -= 5; }
    val &= (1 << bits) - 1;
  }
  if (bits) out += CB32[(val << (5 - bits)) & 31];
  return out;
}
function b32dec(str, n){
  let val = 0, bits = 0;
  const out = [];
  for (const ch of str){
    const v = CB32.indexOf(ch);
    if (v < 0) return null;
    val = (val << 5) | v; bits += 5;
    if (bits >= 8){ out.push((val >>> (bits - 8)) & 255); bits -= 8; val &= (1 << bits) - 1; }
  }
  return out.length === n && val === 0 ? new Uint8Array(out) : null;
}
function b64(bytes){
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const b64url = bytes => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function unb64(str){
  const s = atob(str), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
async function codeCheck(bytes){
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return CB32[d[0] >> 3] + CB32[((d[0] & 7) << 2) | (d[1] >> 6)];
}
const fmtCode = s => s.match(/.{1,4}/g).join('-');
async function newCode(){
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return { bytes, code: fmtCode(b32enc(bytes) + await codeCheck(bytes)) };
}
// 사람이 적은 코드 읽기: 소문자·빈칸·붙임표 상관없음, O→0, I·L→1. 틀리면 null
async function parseCode(input){
  const s = String(input || '').toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (!/^[0-9A-HJKMNP-TV-Z]{28}$/.test(s)) return null;
  const bytes = b32dec(s.slice(0, 26), 16);
  if (!bytes || await codeCheck(bytes) !== s.slice(26)) return null;
  return { bytes, code: fmtCode(s) };
}
// 코드 하나에서 네 가지 값 만들기 (HKDF-SHA256, 같은 코드면 언제나 같은 값)
async function cloudKeys(bytes){
  const base = await crypto.subtle.importKey('raw', bytes, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const salt = utf8.encode('todo-planner/sync/v1');
  const p = info => ({ name: 'HKDF', hash: 'SHA-256', salt, info: utf8.encode(info) });
  const bits = async (info, n) => new Uint8Array(await crypto.subtle.deriveBits(p(info), base, n));
  return {
    id: b64url(await bits('account-id', 128)),      // 22자, 서버의 계정 번호
    auth: b64url(await bits('auth-token', 256)),    // 43자, 서버 인증값
    enc: await crypto.subtle.deriveKey(p('doc-encrypt'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
    mac: await crypto.subtle.deriveKey(p('doc-id'), base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign'])
  };
}
// 문서 키(t_abc…) → 서버에서 쓰는 문서 번호. 원래 이름을 서버가 알 수 없게 HMAC으로 바꾼다
async function kidOf(key){
  let k = Cloud.kidCache.get(key);
  if (!k){
    k = b64url(new Uint8Array(await crypto.subtle.sign('HMAC', Cloud.keys.mac, utf8.encode(key))).subarray(0, 16));
    Cloud.kidCache.set(key, k);
    Cloud.byKid.set(k, key);
  }
  return k;
}
// 암호화: [12바이트 iv][AES-GCM 암호문]. 문서 번호를 함께 묶어(AAD) 다른 자리로 옮겨 붙일 수 없게 한다
async function seal(kid, key, doc){
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8.encode(kid) }, Cloud.keys.enc, utf8.encode(JSON.stringify({ k: key, v: doc }))));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return b64(out);
}
async function unseal(kid, blob){
  const raw = unb64(blob);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12), additionalData: utf8.encode(kid) }, Cloud.keys.enc, raw.subarray(12));
  const o = JSON.parse(utf8d.decode(pt));
  if (!o || typeof o.k !== 'string' || !DOC_KEY.test(o.k) || await kidOf(o.k) !== kid) throw new Error('mismatch');
  return o;
}

// ---- 서버 부르기 ----
async function cloudApi(method, path, body, keys){
  const headers = {};
  const text = body ? JSON.stringify(body) : undefined;
  if (text) headers['content-type'] = 'application/json';
  if (keys) headers.authorization = `Bearer ${keys.id}.${keys.auth}`;
  // 화면을 떠나는 중이면 keepalive로 보낸다 (작은 요청만 가능)
  const keepalive = document.visibilityState === 'hidden' && (!text || text.length < 60000);
  let res;
  try { res = await fetch(path, { method, headers, body: text, cache: 'no-store', keepalive }); }
  catch (e){ throw Object.assign(new Error('인터넷에 연결되지 않았어요.'), { code: 'offline', status: 0 }); }
  let data = null;
  try { data = await res.json(); } catch (e) {}
  if (!res.ok || !data || data.ok === false){
    throw Object.assign(new Error((data && data.message) || `서버 응답 ${res.status}`), {
      code: (data && data.error) || 'http', status: res.status, retry: +res.headers.get('retry-after') || 0
    });
  }
  return data;
}
async function cloudConfig(){
  if (Cloud.cfg) return Cloud.cfg;
  try { Cloud.cfg = await cloudApi('GET', '/api/config'); } catch (e) { return { turnstileSiteKey: '', limits: {} }; }
  return Cloud.cfg;
}

// ---- 이 기기에 연결 정보 보관 (기록과 같은 IndexedDB에. 기록과 함께 저장할 때는 saveLocal이 한 묶음으로 쓴다) ----
const cloudMeta = () => ({ v: 1, code: Cloud.code, dev: Cloud.dev, cursor: Cloud.cursor, out: Cloud.out, base: Cloud.base, ts: Cloud.ts, skew: Cloud.skew, last: Cloud.last, oldAuth: Cloud.oldAuth });
async function loadCloudMeta(){
  try {
    if (Store.kind === 'idb') return await IDB.get('cloud');
    if (Store.kind === 'local') return JSON.parse(localStorage.getItem(CLOUD_LS) || 'null');
  } catch (e) {}
  return null;
}
async function saveCloudMeta(){
  if (S.tabLost) return;
  try {
    if (Store.kind === 'idb') await IDB.set('cloud', cloudMeta());
    else if (Store.kind === 'local') localStorage.setItem(CLOUD_LS, JSON.stringify(cloudMeta()));
  } catch (e) {}
}
async function dropCloudMeta(){
  try { if (Store.kind === 'idb') await IDB.del('cloud'); else localStorage.removeItem(CLOUD_LS); } catch (e) {}
}
const newDev = () => b64url(crypto.getRandomValues(new Uint8Array(12)));
// 새 시각: 서버 시계에 맞추고, 그 문서의 지난 시각보다는 언제나 크게 (시계가 틀린 기기 대비)
const cloudStamp = key => Math.max(Date.now() + Cloud.skew, (Cloud.ts[key] || 0) + 1);
// persist()가 부른다: 이 문서를 다음 동기화 때 올리도록 표시
function cloudMark(key){
  if (!Cloud.on) return;
  if (!(key in Cloud.out)) Cloud.base[key] = Cloud.ts[key] || 0;   // 처음 고칠 때의 서버 시각을 기억
  const t = cloudStamp(key);
  Cloud.out[key] = t; Cloud.ts[key] = t;
  cloudKick(2500);
}

// ---- 상태 표시 ----
const CLOUD_NOTE = {
  unauth: '기기 연결이 끊겼어요. 다른 기기에서 연결 코드를 바꿨거나 서버 기록을 지웠을 수 있어요. 기록은 이 기기에 그대로 있어요.',
  quota: '이 연결 코드의 서버 저장 공간(5MB)이 가득 차서 새 기록이 다른 기기로 가지 않아요. 지난 기록을 지우면 다시 맞춰져요.',
  full: '서버 전체 저장 공간이 가득 차서 새 기록이 다른 기기로 가지 않아요. 기록은 이 기기에 저장돼요.'
};
function cloudState(s){
  const was = Cloud.state, before = S.note;
  Cloud.state = s;
  if (CLOUD_NOTE[s]){ S.note = CLOUD_NOTE[s]; S.noteAct = 'cloud'; }
  else if (S.noteAct === 'cloud'){ S.note = ''; S.noteAct = ''; }
  setSync(Store.kind);
  // 안내 띠·백업 알림이 연결 상태에 따라 달라지므로 상태가 바뀌면 다시 그린다
  if (S.ready && (before !== S.note || was !== s)) render();
}
function cloudBusy(on){
  Cloud.busy = on;
  $('#sync').classList.toggle('busy', on && Cloud.on);
}
function cloudKick(ms){
  if (!Cloud.on || Cloud.state === 'unauth' || S.tabLost) return;
  clearTimeout(Cloud.timer);
  Cloud.timer = setTimeout(cloudSync, ms);
}

// ---- 같은 문서를 두 기기가 따로 고쳤을 때: 나중에 고친 쪽을 바탕으로 하되, 모을 수 있는 것은 모은다 ----
//  루틴: 날짜별 도장 기록을 모은다(같은 날이면 더 많이 한 쪽) / 하루 메모: 글이 다르면 이어 붙인다 / 설정: 분류를 모은다
//  할 일·주요 날짜: 나중에 고친 쪽
function cloudMerge(key, theirs, mine, mineNewer){
  const win = mineNewer ? mine : theirs, other = mineNewer ? theirs : mine;
  if (key.startsWith('r_')){
    const a = win.log && typeof win.log === 'object' ? win.log : {}, b = other.log && typeof other.log === 'object' ? other.log : {};
    const log = {};
    for (const d of new Set([...Object.keys(a), ...Object.keys(b)])){
      const x = a[d], y = b[d];
      const best = !x ? y : !y ? x : (Number(y.n) || 0) > (Number(x.n) || 0) ? y : x;
      log[d] = x && y ? { ...best, memo: best.memo || x.memo || y.memo || '' } : best;
    }
    return { ...win, log };
  }
  if (key.startsWith('m_')){
    const a = String(win.text || ''), b = String(other.text || '');
    const text = !b || a.includes(b) ? a : !a || b.includes(a) ? b : b + '\n\n' + a;   // 먼저 쓴 글 → 나중 글
    return { ...win, text, mood: win.mood || other.mood || 0 };
  }
  if (key === 'settings'){
    const cats = Array.isArray(win.cats) ? [...win.cats] : [];
    for (const c of Array.isArray(other.cats) ? other.cats : []) if (c && c.id && !cats.some(x => x && x.id === c.id)) cats.push(c);
    return { ...win, cats };
  }
  return win;
}

// ---- 맞추기: 바뀐 문서 올리기 + 다른 기기의 변경 받기 (한 번에 최대 150개·400KB씩) ----
async function cloudBatch(onlyDeletes){
  const lim = (Cloud.cfg && Cloud.cfg.limits) || {};
  const maxItems = Math.min(150, lim.pushItems || 150), maxBlob = lim.blobChars || 262144;
  const push = [], sent = [];
  let size = 0;
  for (const key of Object.keys(Cloud.out)){
    if (push.length >= maxItems || size > 400000) break;
    const t = Cloud.out[key], doc = Store.local[key], bt = Cloud.base[key] || 0;
    if (doc && onlyDeletes) continue;
    const k = await kidOf(key);
    if (doc){
      const b = await seal(k, key, doc);
      if (b.length > maxBlob){ delete Cloud.out[key]; Cloud.tooBig = true; continue; }   // 너무 큰 문서는 이 기기에만 둔다
      push.push({ k, t, bt, d: 0, b }); size += b.length;
    } else push.push({ k, t, bt, d: 1 });
    sent.push([key, t, k]);
  }
  return { push, sent };
}
// 받은 문서 적용. lost: 이 기기가 올렸지만 서버가 받지 않은 문서 번호들 (그 사이 다른 기기가 고쳤거나 서버 것이 더 나중)
async function cloudApply(rows, lost){
  let changed = false;
  for (const r of rows){
    let key, doc = null;
    if (r.d || !r.b){
      key = Cloud.byKid.get(r.k);
      if (!key) continue;                       // 이 기기에 없던 문서의 '지움' 표시
    } else {
      try { const o = await unseal(r.k, r.b); key = o.k; doc = o.v; }
      catch (e){ continue; }                    // 다른 코드로 잠긴 것·손상된 것은 건너뛴다
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) continue;
    }
    Cloud.ts[key] = Math.max(Cloud.ts[key] || 0, r.t);
    const mine = Cloud.out[key];
    if (!mine && !(lost && lost.has(r.k))){       // 이 기기에서 안 고친 문서 → 서버 것을 그대로
      if (doc){ Store.local[key] = doc; changed = true; }
      else if (key in Store.local){ delete Store.local[key]; changed = true; }
      continue;
    }
    // 이 기기에서도 고쳤다 → 둘을 맞춘다
    const local = key in Store.local ? Store.local[key] : null;
    let result;
    if (!r.d && !r.b) result = local;                                  // 서버가 내용을 다 보내지 못함(아주 큼) → 이 기기 것
    else if (doc && local) result = cloudMerge(key, doc, local, (mine || 0) > r.t);
    else result = (mine || 0) > r.t ? local : doc;                       // 한쪽이 지웠다 → 나중 쪽
    if ((r.d || r.b) && JSON.stringify(result ?? null) === JSON.stringify(doc)){   // 서버 것과 같아졌다(둘 다 지움 포함) → 더 올릴 것 없음
      delete Cloud.out[key]; delete Cloud.base[key];
      if (doc) Store.local[key] = doc; else delete Store.local[key];
      changed = true;
      continue;
    }
    if (JSON.stringify(result ?? null) !== JSON.stringify(local)){ if (result) Store.local[key] = result; else delete Store.local[key]; changed = true; }
    Cloud.base[key] = r.t;                       // 이제 서버 것(r.t)을 보고 고친 셈 → 다음에 올리면 받아 준다
    const t = Math.max(Date.now() + Cloud.skew, Cloud.ts[key] + 1);
    Cloud.out[key] = t; Cloud.ts[key] = t;
  }
  return changed;
}
// 기기 시계가 하루 넘게 앞서 있으면 서버가 받지 않는다 → 서버 시계에 맞춰 시각을 다시 매긴다
async function cloudFixClock(){
  const h = await cloudApi('GET', '/api/health');
  Cloud.skew = h.now - Date.now();
  const now = Date.now() + Cloud.skew;
  for (const k of Object.keys(Cloud.ts)) if (Cloud.ts[k] > now) Cloud.ts[k] = now;
  for (const k of Object.keys(Cloud.out)){ Cloud.out[k] = now; Cloud.ts[k] = now; }
}
async function cloudSync(){
  if (!Cloud.on || !Cloud.keys || Cloud.state === 'unauth' || S.tabLost) return;
  if (Cloud.busy){ Cloud.again = true; return; }
  clearTimeout(Cloud.timer);
  if (navigator.onLine === false){ cloudState('offline'); return; }
  cloudBusy(true);
  flushDebounce();                             // 쓰고 있던 메모가 있으면 먼저 저장해서 함께 올린다
  let changed = false, mode = 'all', rounds = 0, ok = false, clockFixed = false;
  try {
    while (rounds++ < 40){
      const { push, sent } = await cloudBatch(mode === 'deletes');
      let res;
      try { res = await cloudApi('POST', '/api/sync', { dev: Cloud.dev, since: Cloud.cursor, push }, Cloud.keys); }
      catch (e){
        // 저장 공간이 찼으면: 지우기만 올리고 받기는 계속한다 (지우면 공간이 다시 생긴다)
        if ((e.code === 'quota' || e.code === 'storage_full') && mode === 'all'){ mode = 'deletes'; cloudState(e.code === 'quota' ? 'quota' : 'full'); continue; }
        if (e.code === 'bad_time' && !clockFixed){ clockFixed = true; await cloudFixClock(); continue; }
        throw e;
      }
      Cloud.skew = Math.round(Cloud.last ? Cloud.skew * 0.7 + (res.now - Date.now()) * 0.3 : res.now - Date.now());
      const lost = new Set((res.stale || []).map(s => s.k));
      for (const [key, t, k] of sent){
        if (lost.has(k)) continue;                                   // 받아 주지 않은 문서는 cloudApply가 맞춘다
        if (Cloud.out[key] === t){ delete Cloud.out[key]; delete Cloud.base[key]; }
        else Cloud.base[key] = t;                                    // 보내는 사이 또 고쳤다 → 다음 기준은 방금 올린 것
      }
      if (await cloudApply([...(res.stale || []), ...(res.pull || [])], lost)) changed = true;
      Cloud.cursor = res.cursor;
      Cloud.usage = res.usage || Cloud.usage;
      Cloud.last = Date.now();
      if (!res.more && (!push.length || mode === 'deletes' || !Object.keys(Cloud.out).length)) break;
    }
    ok = true;
    Cloud.fails = 0;
    if (mode === 'all') cloudState('ok');
    if (Cloud.oldAuth && !Object.keys(Cloud.out).length) await cloudFinishRotate();
  } catch (e){
    Cloud.fails++;
    if (e.status === 401) cloudState('unauth');
    else if (e.code === 'offline') cloudState('offline');
    else if (e.code === 'daily_limit' || e.status === 429 || e.code === 'busy') cloudState('limit');
    else cloudState('error');
    if (e.status !== 401){
      // 다시 시도: 서버가 알려 준 시간 또는 15초부터 두 배씩, 최대 10분
      const wait = e.retry ? Math.min(e.retry, 3600) * 1000 : Math.min(15000 * 2 ** (Cloud.fails - 1), 600000);
      cloudKick(wait);
    }
  } finally {
    if (changed){ ingest(Object.entries(Store.local)); render(); refreshTypingMemo(); }
    if (Cloud.on){
      if (changed || lsTimer){ clearTimeout(lsTimer); saveLocal(); }   // 기록과 연결 정보를 한 묶음으로
      else saveCloudMeta();                                            // 받은 것이 없으면 연결 정보만
    }
    cloudBusy(false);
    if (Cloud.tooBig){ Cloud.tooBig = false; toast('아주 큰 기록이 있어 그 기록은 이 기기에만 저장했어요.'); }
    if (Cloud.again){ Cloud.again = false; cloudKick(400); }
    else if (ok && mode === 'all' && Object.keys(Cloud.out).length) cloudKick(1500);   // 아직 올릴 것이 남았다
    if ($('#cStat')) $('#cStat').textContent = cloudStatusText();
    if ($('#cUse') && Cloud.usage) $('#cUse').textContent = cloudUseText();
  }
}

// 하루 메모를 쓰는 중이라 다시 그리지 않은 칸에도, 다른 기기와 합친 글을 넣어 준다
// (지금 막 친 글이 아직 저장 전이면 건드리지 않는다. 그 글이 저장되면 다음 맞추기에서 다시 합친다)
function refreshTypingMemo(){
  const el = $('#memo');
  if (!el || document.activeElement !== el || timers.has('memo')) return;
  const m = memoOf(el.dataset.d), text = (m && m.text) || '';
  if (el.value === text) return;
  const a = el.selectionStart, b = el.selectionEnd;
  el.value = text;
  el.setSelectionRange(Math.min(a, text.length), Math.min(b, text.length));
}

// ---- 연결 시작 / 끊기 / 코드 바꾸기 ----
async function cloudAttach(p, m){            // 저장해 둔 연결 정보로 다시 붙기 (앱을 열 때)
  Cloud.keys = await cloudKeys(p.bytes);
  Object.assign(Cloud, {
    on: true, code: p.code, dev: m.dev || newDev(), cursor: m.cursor || 0, out: m.out || {}, base: m.base || {}, ts: m.ts || {},
    skew: m.skew || 0, last: m.last || 0, oldAuth: m.oldAuth || null, fails: 0
  });
  Cloud.kidCache.clear(); Cloud.byKid.clear();
  for (const key of new Set([...Object.keys(Store.local), ...Object.keys(Cloud.ts)])) await kidOf(key);
  cloudState('ok');
}
async function cloudStartWith(p, keys){      // 새 계정에 이 기기 기록을 모두 올리기 (시작하기·코드 바꾸기)
  Object.assign(Cloud, { keys, on: true, code: p.code, dev: newDev(), cursor: 0, out: {}, base: {}, ts: {}, last: 0, fails: 0 });
  Cloud.kidCache.clear(); Cloud.byKid.clear();
  for (const key of Object.keys(Store.local)){
    await kidOf(key);
    const t = cloudStamp(key);
    Cloud.out[key] = t; Cloud.ts[key] = t;
  }
  cloudState('ok');
  await saveLocal();
  await cloudSync();
}
async function cloudCreate(token){
  const fresh = await newCode(), keys = await cloudKeys(fresh.bytes);
  await cloudApi('POST', '/api/account', { id: keys.id, auth: keys.auth, turnstile: token || undefined });
  await cloudStartWith(fresh, keys);
}
// 다른 기기의 코드로 연결: 서버 기록을 먼저 다 받아 본 뒤(코드 확인), 이 기기 기록과 합친다
async function cloudJoin(p){
  const keys = await cloudKeys(p.bytes), dev = newDev();
  const rows = [];
  let cursor = 0;
  for (let i = 0; i < 400; i++){
    const res = await cloudApi('POST', '/api/sync', { dev, since: cursor, push: [] }, keys);   // 코드가 틀리면 401
    for (const r of res.pull) rows.push(r);
    cursor = res.cursor;
    if (!res.more) break;
  }
  const before = { ...Store.local };
  Object.assign(Cloud, { keys, on: true, code: p.code, dev, cursor, out: {}, base: {}, ts: {}, last: Date.now(), fails: 0 });
  Cloud.kidCache.clear(); Cloud.byKid.clear();
  for (const key of Object.keys(before)) await kidOf(key);
  await cloudApply(rows);
  for (const [key, mine] of Object.entries(before)){
    if (!(key in Cloud.ts)){ Store.local[key] = mine; cloudMark(key); continue; }   // 서버에 없던 기록 → 올린다
    const theirs = Store.local[key];
    if (!theirs) continue;                                                       // 다른 기기에서 지운 것
    const merged = cloudMerge(key, theirs, mine, false);                         // 같은 날 메모·설정: 모아서 올린다
    if (JSON.stringify(merged) !== JSON.stringify(theirs)){ Store.local[key] = merged; cloudMark(key); }
  }
  ingest(Object.entries(Store.local));
  cloudState('ok');
  await saveLocal();
  render(true);
  await cloudSync();
}
function cloudOff(){
  clearTimeout(Cloud.timer);
  Object.assign(Cloud, { on: false, code: '', keys: null, cursor: 0, out: {}, base: {}, ts: {}, last: 0, usage: null, oldAuth: null, fails: 0 });
  Cloud.kidCache.clear(); Cloud.byKid.clear();
  cloudState('off');
}
async function cloudUnlink(wipe){
  cloudOff();
  await dropCloudMeta();
  if (wipe){ Store.local = {}; await saveLocal(); ingest([]); }
  render(true);
}
async function cloudErase(){
  await cloudApi('DELETE', '/api/account', null, Cloud.keys);
  await cloudUnlink(false);
}
async function cloudRotate(token){
  const old = { id: Cloud.keys.id, auth: Cloud.keys.auth };
  const fresh = await newCode(), keys = await cloudKeys(fresh.bytes);
  await cloudApi('POST', '/api/account', { id: keys.id, auth: keys.auth, turnstile: token || undefined });
  Cloud.oldAuth = old;                        // 새 코드로 다 옮긴 뒤 예전 계정을 지운다
  await cloudStartWith(fresh, keys);
}
async function cloudFinishRotate(){
  try { await cloudApi('DELETE', '/api/account', null, Cloud.oldAuth); }
  catch (e){ if (e.status !== 401) return; }   // 이미 지워졌으면(401) 끝난 것으로 본다
  Cloud.oldAuth = null;
}

// ---- 시작할 때 ----
async function cloudInit(){
  if (!CLOUD) return;
  $('#sCloud').hidden = false;
  if (canStoreHere()){
    const m = await loadCloudMeta();
    const p = m && m.code ? await parseCode(m.code) : null;
    if (p){ await cloudAttach(p, m); cloudKick(300); }
  }
  addEventListener('online', () => cloudKick(300));
  addEventListener('offline', () => { if (Cloud.on) cloudState('offline'); });
  document.addEventListener('visibilitychange', () => {
    if (!Cloud.on) return;
    if (document.visibilityState === 'visible') cloudKick(300);
    else if (Object.keys(Cloud.out).length) cloudSync();     // 화면을 떠날 때 남은 변경을 바로 올린다
  });
  // 화면을 보고 있는 동안 4분 30초마다 다른 기기의 변경을 받는다
  setInterval(() => { if (Cloud.on && document.visibilityState === 'visible' && Date.now() - Cloud.last > 270000) cloudKick(0); }, 60000);
  // 연결 링크(#join=코드)로 열었으면 확인 창을 띄운다. 묻지 않고 연결하지는 않는다
  const j = /^#join=([0-9A-Za-z-]{20,40})$/.exec(location.hash);
  if (j){
    history.replaceState(history.state, '', location.pathname + location.search);
    openCloud(Cloud.on ? 'manage' : 'join', j[1]);
  }
}

// ---- 화면: 기기 연결 창 ----
const kb = n => n < 1024 ? `${n}B` : n < 1048576 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)}KB` : `${(n / 1048576).toFixed(1)}MB`;
const realCount = () => Object.keys(Store.local).filter(k => k !== 'settings').length;
const cloudUseText = () => Cloud.usage ? `서버 사용량 ${kb(Cloud.usage.bytes)} / ${kb(Cloud.usage.maxBytes)} · 문서 ${Cloud.usage.docs}개` : '';
function cloudWhen(){
  if (!Cloud.last) return '아직 맞추지 않았어요';
  const m = Math.round((Date.now() - Cloud.last) / 60000);
  return m < 1 ? '방금 맞췄어요' : m < 60 ? `${m}분 전에 맞췄어요` : `${new Date(Cloud.last).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}에 맞췄어요`;
}
function cloudStatusText(){
  if (!Cloud.on) return '지금은 이 기기에만 저장돼요. 연결 코드 하나로 PC와 휴대폰이 같은 기록을 쓸 수 있어요.';
  return {
    unauth: '연결이 끊겼어요. 기록은 이 기기에 그대로 있어요.',
    quota: '이 연결 코드의 서버 저장 공간이 가득 찼어요.',
    full: '서버 전체 저장 공간이 가득 찼어요.',
    offline: '오프라인이에요. 기기에 저장해 두었다가 연결되면 맞춰요.',
    limit: '오늘 서버 무료 사용량을 다 썼어요. 오전 9시 이후에 다시 맞춰요.',
    error: '맞추지 못했어요. 잠시 뒤 다시 시도해요.'
  }[Cloud.state] || `연결됨 · ${cloudWhen()}`;
}
const PRIVACY = '<a href="/privacy" target="_blank" rel="noopener">개인정보 처리방침·이용 안내</a>';
async function openCloud(view, arg){
  if ($('#sdlg').open) $('#sdlg').close();
  if (!$('#cdlg').open) $('#cdlg').showModal();
  renderCloud(view || (Cloud.on ? 'manage' : 'intro'), arg);
}
function cloudMsg(text){ $('#cMsg').textContent = text || ''; }
function renderCloud(view, arg){
  if (!canStoreHere() && !Cloud.on) view = 'nostore';
  Cloud.view = view;
  if (Cloud.tsWidget != null){ try { window.turnstile.remove(Cloud.tsWidget); } catch (e) {} Cloud.tsWidget = null; }
  const n = realCount();
  let h = '';
  if (view === 'nostore'){
    h = `<p>이 브라우저 창에서는 기록을 저장할 수 없어서(개인정보 보호 모드 등) 기기 연결을 쓸 수 없어요. 일반 창에서 열어 주세요.</p>`;
  } else if (view === 'intro'){
    h = `<p>연결 코드 하나로 PC와 휴대폰이 같은 기록을 써요. 가입, 이메일, 비밀번호는 필요 없어요.</p>
      <p class="muted">기록은 이 기기에서 암호화된 뒤 서버에 올라가요. 서버와 운영자도 내용을 읽을 수 없어요. 그래서 코드를 잃어버리면 아무도 되찾아 줄 수 없으니, 코드를 따로 적어 두세요.</p>
      <div class="copt">
        <button type="button" data-c="go-create"><b>이 기기에서 시작하기</b><span>새 연결 코드를 만들고, 이 기기의 기록을 올려요.</span></button>
        <button type="button" data-c="go-join"><b>다른 기기의 코드로 연결</b><span>이미 쓰고 있는 기기의 설정에서 코드를 확인해 입력해요.</span></button>
      </div><p class="hint">${PRIVACY}</p>`;
  } else if (view === 'create'){
    h = `<p>새 연결 코드를 만들고 이 기기의 기록 ${n}개를 암호화해서 올려요.</p>
      <label class="ck"><input type="checkbox" id="cAgree"><span><a href="/privacy" target="_blank" rel="noopener">개인정보 처리방침</a>을 읽었고 동의해요. 만 14세 이상이에요. (필수)</span></label>
      <div id="cTs" class="cts" hidden></div>
      <div class="row"><button type="button" class="btn primary" data-c="create" id="cGo" disabled>연결 코드 만들기</button></div>`;
  } else if (view === 'code'){
    h = `<p>다른 기기에서 이 주소를 열고 <b>설정 → 여러 기기에서 쓰기 → 다른 기기의 코드로 연결</b>을 눌러 이 코드를 입력하세요. 휴대폰이라면 카메라로 아래 QR 코드를 찍어도 돼요.</p>
      <div class="ccode" id="cCode">${esc(Cloud.code)}</div>
      <div class="row"><button type="button" class="btn sm" data-c="copy-code">코드 복사</button><button type="button" class="btn sm" data-c="copy-link">연결 링크 복사</button></div>
      <div class="cqr" id="cQr" role="img" aria-label="연결 링크를 담은 QR 코드"></div>
      <p class="cwarn">이 코드는 비밀번호와 같아요. 코드를 가진 사람은 기록을 모두 볼 수 있으니 다른 사람에게 보여 주지 마세요. 새어 나갔다면 ‘코드 바꾸기’를 누르세요.</p>`;
  } else if (view === 'join'){
    h = `<label for="cIn"><b>연결 코드</b></label>
      <input id="cIn" class="ccode cin" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="40" enterkeyhint="go" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" aria-describedby="cInH" value="${esc(arg || '')}">
      <p class="hint" id="cInH">연결된 기기의 설정에 있는 4자리 7묶음 코드예요. 대소문자와 붙임표(-)는 신경 쓰지 않아도 돼요.</p>
      ${n ? `<p class="cwarn">이 기기에만 있는 기록 ${n}개는 이 코드의 계정에 더해져요. 다른 사람이 준 코드로 연결하면 내 기록이 그 사람에게 보일 수 있어요.</p>
      <label class="ck"><input type="checkbox" id="cMine"><span>내가 만든 코드가 맞아요</span></label>` : ''}
      <div class="row"><button type="button" class="btn primary" data-c="join" id="cGo">이 기기 연결</button></div>`;
  } else if (view === 'manage'){
    h = `<p><b id="cStat">${esc(cloudStatusText())}</b></p>
      <p class="muted" id="cUse">${esc(cloudUseText())}</p>
      ${Cloud.state === 'unauth' ? `<p>다른 기기에서 코드를 바꿨다면 새 코드로 다시 연결하세요.</p>
      <div class="row"><button type="button" class="btn primary" data-c="relink">새 코드로 다시 연결</button><button type="button" class="btn" data-c="go-unlink">연결 정보 지우기</button></div>`
      : `<div class="row"><button type="button" class="btn sm" data-c="show-code">연결 코드 보기</button><button type="button" class="btn sm" data-c="sync-now">지금 맞추기</button></div>
      <div class="cdanger"><h3>연결 관리</h3>
        <div class="row"><button type="button" class="btn sm" data-c="go-unlink">이 기기 연결 끊기</button><button type="button" class="btn sm" data-c="go-rotate">코드 바꾸기</button><button type="button" class="btn sm danger" data-c="go-erase">서버 기록 모두 지우기</button></div>
      </div>`}
      <p class="hint">${PRIVACY}</p>`;
  } else if (view === 'unlink'){
    const left = Object.keys(Cloud.out).length;
    h = `<p>이 기기는 더 이상 다른 기기와 맞추지 않아요. 서버와 다른 기기의 기록은 그대로 남아요.</p>
      ${left && Cloud.state !== 'unauth' ? `<p class="cwarn">아직 서버에 올리지 못한 변경이 ${left}개 있어요. 먼저 ‘지금 맞추기’를 하는 게 좋아요.</p>` : ''}
      <label class="ck"><input type="checkbox" id="cWipe"><span>이 기기에 저장된 기록도 지우기 (다른 사람과 같이 쓰는 기기일 때)</span></label>
      <div class="row"><button type="button" class="btn primary" data-c="unlink">연결 끊기</button></div>`;
  } else if (view === 'rotate'){
    h = `<p>새 코드를 만들어 기록을 옮긴 뒤 예전 코드의 서버 기록은 지워요. 다른 기기들은 연결이 끊기니 새 코드로 다시 연결해야 해요. 코드가 새어 나갔을 때 쓰세요.</p>
      <div id="cTs" class="cts" hidden></div>
      <div class="row"><button type="button" class="btn primary" data-c="rotate" id="cGo">코드 바꾸기</button></div>`;
  } else if (view === 'erase'){
    h = `<p>서버에 있는 이 계정의 기록을 모두 지우고 이 기기의 연결을 끊어요. 이 기기에 저장된 기록은 남아요. 서버 기록은 되돌릴 수 없어요.</p>
      <label class="ck"><input type="checkbox" id="cSure"><span>서버 기록을 지우는 데 동의해요</span></label>
      <div class="row"><button type="button" class="btn danger" data-c="erase" id="cGo" disabled>서버 기록 모두 지우기</button></div>`;
  }
  $('#cBody').innerHTML = h;
  $('#cBack').hidden = ['intro', 'manage', 'nostore'].includes(view);
  cloudMsg('');
  if (view === 'code') drawQr();
  if (view === 'create' || view === 'rotate') mountTurnstile();
  const focus = view === 'join' ? $('#cIn') : $('#cT');
  focus && focus.focus();
}
// 동의·사람 확인이 끝나야 버튼이 켜진다
function cloudGate(){
  const go = $('#cGo');
  if (!go) return;
  const v = Cloud.view, needTs = !!(Cloud.cfg && Cloud.cfg.turnstileSiteKey);
  if (v === 'create') go.disabled = !($('#cAgree')?.checked && (!needTs || Cloud.tsToken));
  else if (v === 'rotate') go.disabled = needTs && !Cloud.tsToken;
  else if (v === 'erase') go.disabled = !$('#cSure')?.checked;
}
// Turnstile(사람 확인) 위젯: 운영자가 키를 넣어 둔 경우에만
function loadTurnstile(){
  return Cloud.tsLoad || (Cloud.tsLoad = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => window.turnstile ? res(window.turnstile) : rej(new Error('turnstile'));
    s.onerror = () => { Cloud.tsLoad = null; s.remove(); rej(new Error('turnstile')); };
    document.head.append(s);
  }));
}
async function mountTurnstile(){
  Cloud.tsToken = '';
  cloudGate();
  const box = $('#cTs');
  if (!box || box.dataset.on) return;
  box.dataset.on = '1';
  const cfg = await cloudConfig();
  cloudGate();
  if (!cfg.turnstileSiteKey || !document.body.contains(box)) return;
  box.hidden = false;
  try {
    const ts = await loadTurnstile();
    if (!document.body.contains(box)) return;
    Cloud.tsWidget = ts.render(box, {
      sitekey: cfg.turnstileSiteKey, action: 'create', language: 'ko', theme: 'auto',
      size: box.clientWidth && box.clientWidth < 300 ? 'compact' : 'normal',
      callback: tok => { Cloud.tsToken = tok; cloudGate(); },
      'expired-callback': () => { Cloud.tsToken = ''; cloudGate(); },
      'error-callback': () => { Cloud.tsToken = ''; cloudGate(); cloudMsg('사람 확인을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.'); }
    });
  } catch (e){ cloudMsg('사람 확인을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'); }
}
function resetTurnstile(){
  Cloud.tsToken = '';
  try { if (Cloud.tsWidget != null) window.turnstile.reset(Cloud.tsWidget); } catch (e) {}
  cloudGate();
}
let qrLoad = null;
async function drawQr(){
  const box = $('#cQr');
  if (!box) return;
  try {
    if (!window.qrcode) await (qrLoad || (qrLoad = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = '/qr.js'; s.onload = res; s.onerror = () => { qrLoad = null; rej(new Error('qr')); };
      document.head.append(s);
    })));
    const q = window.qrcode(0, 'M');
    q.addData(`${location.origin}/#join=${Cloud.code}`);
    q.make();
    box.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  } catch (e){ box.hidden = true; }
}
async function copyText(text, ok){
  try { await navigator.clipboard.writeText(text); cloudMsg(ok); }
  catch (e){ cloudMsg('복사하지 못했어요. 코드를 길게 눌러 직접 복사해 주세요.'); }
}
// 버튼 하나를 누르는 동안 다른 버튼은 잠근다. 실패하면 이유를 보여 준다
async function cloudRun(label, fn){
  const btns = $$('#cform button');
  btns.forEach(b => b.disabled = true);
  cloudMsg(label);
  let ok = true, msg = '';
  try { await fn(); }
  catch (e){
    ok = false;
    msg = e.status === 401 ? '연결 코드가 맞지 않거나, 그 코드의 서버 기록이 지워졌어요.' : e.message || '문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.';
    if (e.code === 'turnstile') Cloud.cfg = null;
  } finally {
    btns.forEach(b => b.disabled = false);
  }
  if (!ok){
    if (Cloud.view === 'create' || Cloud.view === 'rotate'){ const agreed = $('#cAgree')?.checked; renderCloud(Cloud.view); if (agreed) $('#cAgree').checked = true; }
    cloudMsg(msg);
  }
  cloudGate();
  return ok;
}
$('#cform').addEventListener('submit', e => { e.preventDefault(); $('#cdlg').close(); });
$('#cBack').addEventListener('click', () => renderCloud(Cloud.on ? 'manage' : 'intro'));
$('#cform').addEventListener('change', cloudGate);
$('#cform').addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'cIn' && !e.isComposing){ e.preventDefault(); $('#cGo')?.click(); }
});
$('#cform').addEventListener('click', async e => {
  const b = e.target.closest('[data-c]');
  if (!b || b.disabled) return;
  const c = b.dataset.c;
  if (c === 'go-create') renderCloud('create');
  else if (c === 'go-join') renderCloud('join');
  else if (c === 'go-unlink') renderCloud('unlink');
  else if (c === 'go-rotate') renderCloud('rotate');
  else if (c === 'go-erase') renderCloud('erase');
  else if (c === 'show-code') renderCloud('code');
  else if (c === 'copy-code') copyText(Cloud.code, '코드를 복사했어요. 다른 곳에 붙여 넣은 뒤에는 지워 두세요.');
  else if (c === 'copy-link') copyText(`${location.origin}/#join=${Cloud.code}`, '연결 링크를 복사했어요. 내 다른 기기에서만 여세요.');
  else if (c === 'sync-now'){ cloudMsg('맞추는 중이에요…'); await cloudSync(); cloudMsg(Cloud.state === 'ok' ? '다 맞췄어요.' : cloudStatusText()); }
  else if (c === 'relink'){ await cloudUnlink(false); renderCloud('join'); }
  else if (c === 'create'){
    if (await cloudRun('연결 코드를 만들고 기록을 올리는 중이에요…', () => cloudCreate(Cloud.tsToken))){ renderCloud('code'); cloudMsg('연결했어요. 이 코드를 다른 기기에서 입력하세요.'); }
  } else if (c === 'join'){
    const p = await parseCode($('#cIn').value);
    if (!p){ cloudMsg('코드가 올바르지 않아요. 7묶음 28자를 다시 확인해 주세요.'); $('#cIn').focus(); return; }
    if ($('#cMine') && !$('#cMine').checked){ cloudMsg('‘내가 만든 코드가 맞아요’에 표시해 주세요.'); $('#cMine').focus(); return; }
    if (await cloudRun('연결하고 기록을 받는 중이에요…', () => cloudJoin(p))){ renderCloud('manage'); cloudMsg('연결했어요. 이제 이 기기도 같은 기록을 써요.'); }
  } else if (c === 'unlink'){
    const wipe = $('#cWipe').checked;
    await cloudUnlink(wipe);
    renderCloud('intro');
    cloudMsg(wipe ? '연결을 끊고 이 기기의 기록을 지웠어요.' : '연결을 끊었어요. 기록은 이 기기에 남아 있어요.');
  } else if (c === 'rotate'){
    if (await cloudRun('새 코드로 기록을 옮기는 중이에요…', () => cloudRotate(Cloud.tsToken))){ renderCloud('code'); cloudMsg('코드를 바꿨어요. 다른 기기들은 새 코드로 다시 연결하세요.'); }
  } else if (c === 'erase'){
    if (await cloudRun('서버 기록을 지우는 중이에요…', cloudErase)){ renderCloud('intro'); cloudMsg('서버 기록을 지우고 연결을 끊었어요. 이 기기의 기록은 남아 있어요.'); }
  }
});

/* ---- 같은 기기에서 앱을 여러 탭·창으로 열었을 때: 한 곳에서만 쓰게 한다 ----
   두 탭이 함께 저장하면 한쪽이 다른 쪽 기록을 덮어쓸 수 있다. 브라우저의 잠금(Web Locks)으로 '쓰는 탭'을 하나로 정한다.
   - 처음 연 탭이 씀. 나중에 연 탭은 안내 창을 띄우고 기다린다 (먼저 연 탭을 닫으면 이어서 열린다)
   - 나중 탭에서 '여기서 쓰기'를 누르면 그 탭이 쓰고, 먼저 탭은 멈춘다 */
const TAB_LOCK = 'todo-planner-tab';
const holdForever = () => new Promise(() => {});
function showTabBlock(mode, onGo){
  S.tabBlocked = true;
  const lost = mode === 'lost';
  $('#tabT').textContent = lost ? '다른 탭에서 쓰기 시작했어요' : '다른 탭에서 열려 있어요';
  $('#tabP').textContent = lost
    ? '같은 기록을 두 곳에서 고치면 엇갈릴 수 있어서 이 탭은 멈췄어요. 이 탭에서 계속 쓰려면 새로고침하세요.'
    : '투두 플래너가 이 기기의 다른 탭이나 창에서 열려 있어요. 기록이 엇갈리지 않도록 한 곳에서만 쓸 수 있어요.';
  $('#tabH').hidden = lost;
  $('#tabGo').textContent = lost ? '새로고침' : '여기서 쓰기';
  $('#tabGo').onclick = lost ? () => location.reload() : onGo;
  if (!$('#tabdlg').open) $('#tabdlg').showModal();
}
function hideTabBlock(){
  S.tabBlocked = false;
  if ($('#tabdlg').open) $('#tabdlg').close();
}
$('#tabdlg').addEventListener('cancel', e => e.preventDefault());
$('#tabdlg').addEventListener('close', () => { if (S.tabBlocked) $('#tabdlg').showModal(); });
function tabLost(){
  if (S.tabLost) return;
  S.tabLost = true;
  clearTimeout(lsTimer); lsTimer = 0;
  clearTimeout(Cloud.timer);
  for (const d of $$('dialog[open]')) if (d.id !== 'tabdlg') d.close();
  showTabBlock('lost');
}
// 이 탭이 '쓰는 탭'이 되면 끝나는 약속. 잠금 기능이 없는 브라우저면 바로 끝난다
function tabLock(){
  return new Promise(resolve => {
    if (!navigator.locks || typeof navigator.locks.request !== 'function'){ resolve(); return; }
    let via = '', wait = null;
    const won = how => { if (via) return; via = how; if (how !== 'wait' && wait) wait.abort(); hideTabBlock(); resolve(); };
    const lost = how => () => { if (via === how) tabLost(); };
    try {
      navigator.locks.request(TAB_LOCK, { ifAvailable: true }, lock => {
        if (lock){ won('first'); return holdForever(); }
        wait = new AbortController();
        navigator.locks.request(TAB_LOCK, { signal: wait.signal }, () => { won('wait'); return holdForever(); }).catch(lost('wait'));
        showTabBlock('busy', () => {
          if (wait) wait.abort();
          navigator.locks.request(TAB_LOCK, { steal: true }, () => { won('steal'); return holdForever(); }).catch(lost('steal'));
        });
      }).catch(e => { if (via === 'first') tabLost(); else if (!via) resolve(); });
    } catch (e){ resolve(); }
  });
}

/* =====================================================================
   18. 알림(토스트)과 툴팁
   ===================================================================== */
let toastT = 0;
function toast(msg, label, fn){
  const el = $('#toast');
  el.textContent = '';
  const span = document.createElement('span');
  span.textContent = msg;
  el.append(span);
  if (label){
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('click', () => { el.classList.remove('show'); fn(); });
    el.append(b);
  }
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('show'), label ? 6000 : 3200);
}
function showTip(text, x, y){
  const tip = $('#tip');
  tip.textContent = text;
  tip.hidden = false;
  tip.style.left = clamp(x, 150, innerWidth - 150) + 'px';
  tip.style.top = Math.max(y, 60) + 'px';
}
function hideTip(){
  $('#tip').hidden = true;
  for (const l of $$('.xh')) l.setAttribute('visibility', 'hidden');
}
$board.addEventListener('pointermove', e => {
  const h = e.target.closest && e.target.closest('[data-tip]');
  if (!h){ hideTip(); return; }
  showTip(h.dataset.tip, e.clientX, e.clientY);
  const xh = h.ownerSVGElement && h.ownerSVGElement.querySelector('.xh');
  if (xh && h.dataset.x){ xh.setAttribute('x1', h.dataset.x); xh.setAttribute('x2', h.dataset.x); xh.setAttribute('visibility', 'visible'); }
});
$board.addEventListener('pointerleave', hideTip);
$board.addEventListener('focusin', e => {
  const h = e.target.closest && e.target.closest('[data-tip]');
  if (h){ const r = h.getBoundingClientRect(); showTip(h.dataset.tip, r.left + r.width / 2, r.top + 10); }
});
$board.addEventListener('focusout', hideTip);

/* =====================================================================
   19. 이벤트 연결 — 클릭은 data-act 하나로 모아서 처리
   ===================================================================== */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const { act, d, id } = el.dataset;
  switch (act){
    case 'sel': select(d, false, $board.contains(el)); break;
    case 'week': openWeek(d, el); break;
    case 'bar': {
      // 막대를 누른 위치의 날짜를 고르고 그 할 일을 펼친다
      const r = el.getBoundingClientRect(), span = +el.dataset.span;
      const off = clamp(Math.floor((e.clientX - r.left) / (r.width / span)), 0, span - 1);
      S.open = id;
      select(addK(el.dataset.s, off), true, true);
      break;
    }
    case 'topen': S.open = id; select(d, true, true); break;
    case 'prev': move(-1); break;
    case 'next': move(1); break;
    case 'today': goToday(); break;
    case 'view': setView(el.dataset.v); break;
    case 'chk': toggleDone(id); break;
    case 'open': S.open = S.open === id ? null : id; render(true); break;
    case 'step': toggleStep(id, +el.dataset.i); break;
    case 'step-del': delStep(id, +el.dataset.i); break;
    case 'edit': openTaskDlg(id); break;
    case 'new': openTaskDlg(null); break;
    case 'del': delTask(id); break;
    case 'snooze': { const t = findTask(id); if (t) shiftTask(id, t.start, addK(t.due, 1), `목표 일자를 ${md(addK(t.due, 1))}로 하루 미뤘어요.`); break; }
    case 'to-today': { const t = findTask(id); if (t) shiftTask(id, t.start <= S.today ? t.start : S.today, S.today, '목표 일자를 오늘로 옮겼어요.'); break; }
    case 'ev-new': openEvDlg(null); break;
    case 'ev-edit': openEvDlg(id); break;
    case 'hide-sample': hideSample(); break;
    case 'settings': openSettings(); break;
    case 'search': openSearch(); break;
    case 'help': openHelp(); break;
    case 'cloud': openCloud(); break;
    case 'qgo': goResult(el.dataset.type, id, d); break;
    // ---- 루틴 ----
    case 'rtap': tapRoutine(id, d); break;
    case 'rminus': minusRoutine(id, d); break;
    case 'rrest': restRoutine(id, d); break;
    case 'rmore': openRoutineActions(id, d); break;
    case 'jump': $('#' + el.dataset.to)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); break;
    case 'r-new': openRoutineDlg(null); break;
    case 'r-edit': openRoutineDlg(id); break;
    case 'r-del': delRoutine(id); break;
    case 'ropen':
      if (S.view !== 'routine'){ S.openR = id; S.view = 'routine'; try { localStorage.setItem('todo-planner-view', 'routine'); } catch (err) {} render(true); scrollTo(0, 0); }
      else { S.openR = S.openR === id ? null : id; renderBoard(); }
      break;
    case 'tpl': { const [title, part, goal, cat] = TEMPLATES[+el.dataset.i][1][+el.dataset.j]; openRoutineDlg(null, { title, part, goal, cat: catOf(cat) ? cat : '' }); break; }
    case 'mood': { const m = +el.dataset.m, cur = (S.memos.get(d) || {}).mood; saveMemo(d, undefined, cur === m ? 0 : m); render(true); break; }
    case 'backup': exportBackup().then(msg => { toast(msg); render(true); }); break;
  }
});
// 글 입력: 잠깐 멈추면 저장 (디바운스)
const timers = new Map();
function debounce(key, fn, ms){
  const o = timers.get(key);
  if (o) clearTimeout(o.t);
  timers.set(key, { fn, t: setTimeout(() => { timers.delete(key); fn(); }, ms) });
}
// 기다리는 저장(메모·진행 기록 입력)을 지금 바로 한다. 기기 연결이 서버와 맞추기 전에 부른다
function flushDebounce(){
  for (const [key, o] of [...timers]){ clearTimeout(o.t); timers.delete(key); o.fn(); }
}
// 화면을 떠날 때: 입력 대기 중인 저장과 기기 저장을 기다리지 않고 바로 실행
function flushAll(){
  for (const [k, o] of timers){ clearTimeout(o.t); timers.delete(k); o.fn(); }
  if (lsTimer){ clearTimeout(lsTimer); saveLocal(); }
}
$day.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.log){
    const id = el.dataset.log, d = el.dataset.d;
    debounce('log', () => {
      const t = findTask(id);
      if (!t) return;
      const v = el.value.trim() ? el.value.slice(0, 5000) : '';
      if ((t.logs[d] || '') === v) return;
      if (v) t.logs[d] = v; else delete t.logs[d];
      saveTask(t);
      renderBoard();
    }, 700);
  } else if (el.id === 'memo'){
    const d = el.dataset.d;
    debounce('memo', () => { saveMemo(d, el.value); renderBoard(); }, 700);
  } else if (el.dataset.prog){
    const rv = $('#rv'); if (rv) rv.textContent = el.value + '%';
  }
});
$day.addEventListener('change', e => { if (e.target.dataset.prog) setProgress(e.target.dataset.prog, +e.target.value); });
$day.addEventListener('keydown', e => {
  // 한글 입력 중(조합 중) Enter는 무시해야 글자가 두 번 들어가지 않는다
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
  const el = e.target;
  if (el.id === 'qa'){
    e.preventDefault();
    if (quickAdd(el.value)){ render(true); $('#qa')?.focus(); }
  } else if (el.id === 'stepAdd'){
    e.preventDefault();
    addStep(el.dataset.id, el.value);
  }
});
$day.addEventListener('focusout', () => {
  flushAll();
  setTimeout(() => { if (dayStale && !isTyping()) renderDay(true); }, 0);
});
addEventListener('pagehide', flushAll);
document.addEventListener('visibilitychange', () => { if (document.hidden) flushAll(); });

// 끌어다 놓기: 월간 달력의 막대를 다른 날짜로 옮기면 기간이 통째로 이동
const cellAt = (x, y) => document.elementsFromPoint(x, y).find(el => el.classList && el.classList.contains('cell'));
$board.addEventListener('dragstart', e => {
  const bar = e.target.closest && e.target.closest('.bar');
  if (!bar){ return; }
  const r = bar.getBoundingClientRect(), span = +bar.dataset.span;
  const off = clamp(Math.floor((e.clientX - r.left) / (r.width / span)), 0, span - 1);
  S.drag = { id: bar.dataset.id, grab: addK(bar.dataset.s, off) };
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', bar.dataset.id);
});
$board.addEventListener('dragover', e => {
  if (!S.drag) return;
  const c = cellAt(e.clientX, e.clientY);
  for (const x of $$('.cell.drop')) if (x !== c) x.classList.remove('drop');
  if (!c) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  c.classList.add('drop');
});
$board.addEventListener('drop', e => {
  if (!S.drag) return;
  e.preventDefault();
  const c = cellAt(e.clientX, e.clientY), dr = S.drag;
  S.drag = null;
  const t = findTask(dr.id);
  if (!c || !t) return;
  const delta = gap(dr.grab, c.dataset.d);
  if (!delta){ render(); return; }
  S.sel = c.dataset.d;
  S.open = t.id;
  shiftTask(t.id, addK(t.start, delta), addK(t.due, delta));
});
$board.addEventListener('dragend', () => { S.drag = null; for (const x of $$('.cell.drop')) x.classList.remove('drop'); });

// 키보드 단축키
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  if (document.querySelector('dialog[open]')) return;
  const tg = e.target;
  if (tg.closest && tg.closest('input,textarea,select,[contenteditable]')) return;
  const arrows = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
  if (arrows[e.key] !== undefined){
    const onCell = tg === document.body || (tg.classList && (tg.classList.contains('cell') || tg.classList.contains('tld')));
    if (!onCell) return;
    e.preventDefault();
    select(addK(S.sel, arrows[e.key]));
    if (tg !== document.body) ($board.querySelector(`.cell[data-d="${S.sel}"]`) || $board.querySelector(`.tld[data-d="${S.sel}"]`))?.focus();
    return;
  }
  if (e.code === 'KeyT') goToday();
  else if (e.code === 'KeyN'){ e.preventDefault(); $('#qa')?.focus(); }
  else if (e.code === 'KeyW') setView(bview() === 'week' ? 'month' : 'week');
  else if (e.code === 'KeyR') setView('routine');
  else if (e.key === '/'){ e.preventDefault(); openSearch(); }
  else if (e.key === '?'){ e.preventDefault(); openHelp(); }
  else if (e.key === 'Escape' && S.open){ S.open = null; render(true); }
});

// 넓은 화면에서 두 단 중 짧은 쪽이 화면에 붙어 따라오도록 sticky 위치 계산
function fitSticky(){
  for (const el of [$board, $day]) el.style.top = innerWidth > 1020 ? Math.min(0, innerHeight - el.offsetHeight) + 'px' : '';
}
// 화면 너비가 바뀌어 달력이 촘촘한 모드로 바뀌면 다시 그림
let lastCompact = null;
const layoutRO = new ResizeObserver(() => {
  const c = isCompact();
  if (lastCompact !== null && c !== lastCompact && S.view === 'month') renderMonth();
  lastCompact = c;
  fitSticky();
});
layoutRO.observe($board);
layoutRO.observe($day);
addEventListener('resize', fitSticky);
// 휴대폰 ↔ 넓은 화면 기준(700px)을 넘나들면 화면 구성을 다시 그림
matchMedia(PHONE_MQ).addEventListener('change', () => render(true));
// 휴대폰에서 글을 쓰는 동안(화면 키보드가 열린 동안) body에 typing 표시 → 아래 탭을 숨긴다 (CSS)
const TEXTY = 'input:not([type]),input[type=text],input[type=search],input[type=number],textarea';
document.addEventListener('focusin', e => { if (e.target.matches && e.target.matches(TEXTY)) document.body.classList.add('typing'); });
document.addEventListener('focusout', () => setTimeout(() => {
  const a = document.activeElement;
  if (!a || !a.matches || !a.matches(TEXTY)) document.body.classList.remove('typing');
}, 80));
// 안드로이드 뒤로 가기: 휴대폰에서 하루 화면이 아닌 보기(달력·주간·루틴)에 있을 때 뒤로 가기를 누르면 하루 화면으로.
// 다른 페이지 안에 들어 있을 때(Claude 아티팩트 보기 등)는 그 페이지의 뒤로 가기를 건드리지 않는다.
const TOP = (() => { try { return window.top === window; } catch (e) { return false; } })();
let histAway = false;          // 하루 화면 위에 기록 칸을 하나 쌓아 두었는지
function syncHistory(){
  if (!TOP) return;
  const away = isPhone() && S.view !== 'day';
  if (away && !histAway){ histAway = true; try { history.pushState({ planner: 'away' }, ''); } catch (e) { histAway = false; } }
  else if (!away && histAway){ histAway = false; try { history.back(); } catch (e) {} }
}
addEventListener('popstate', () => {
  if (!histAway) return;       // 위에서 직접 되돌린 경우
  histAway = false;
  if (S.view !== 'day') setView('day');
});
// 휴대폰에서 좌우로 밀기: 하루·달·주 이동
let swipe = null;
document.addEventListener('touchstart', e => {
  swipe = null;
  if (!isPhone() || e.touches.length !== 1 || document.querySelector('dialog[open]')) return;
  const tg = e.target;
  if (!tg.closest || !tg.closest('#board,#day') || tg.closest('input,textarea,select,.fig,.scroll')) return;
  swipe = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
}, { passive: true });
document.addEventListener('touchend', e => {
  if (!swipe) return;
  const t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y, dt = Date.now() - swipe.t;
  swipe = null;
  if (dt > 700 || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.6 || S.view === 'routine') return;
  move(dx < 0 ? 1 : -1);
}, { passive: true });
// 자정이 지나면 '오늘'을 갱신
setInterval(() => {
  const t = todayK();
  if (t === S.today) return;
  const wasToday = S.sel === S.today;
  S.today = t;
  if (wasToday){ S.sel = t; S.cursor = t; }
  render();
}, 60000);

/* =====================================================================
   20. 시작
   ===================================================================== */
render(true);
setSync('loading');
initStore();
}
