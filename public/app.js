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
   1-2. 계산 모듈(PL) — 화면(DOM)과 앱 상태(S)를 전혀 모르는 순수 함수만 모았다.
   그래서 Node 시험(test/logic.test.mjs)이 [PL-BEGIN]~[PL-END] 사이만 잘라 내어 그대로 돌린다. 이 두 표시 줄은 지우지 말 것.
   - 시각 읽기·쓰기 (14:00, 90분) · 빠른 추가 문장 해석 ("내일 오후 3시 팀 회의 30분 #업무 !!")
   - 시간표에서 겹친 일정을 나란히 놓는 계산 · 반복 규칙(RFC 5545의 일부)과 회차 계산 · 저장 형식 3 보정
   바탕: 외부 피드백판(PWA 3단계)의 js/logic.js. 구글 캘린더용 칸은 빼고, 시각과 떨어진 '저녁'·'아침'도 읽게 고쳤다.
   ===================================================================== */
/* [PL-BEGIN] */
const PL = (function (){
'use strict';
const SCHEMA = 3;                                  // 백업 파일의 형식 번호 (1·2는 그대로 불러온다)
const pad2 = n => String(n).padStart(2, '0');
const parseK = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtK = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const addK = (s, n) => { const d = parseK(s); d.setDate(d.getDate() + n); return fmtK(d); };
const isK = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && fmtK(parseK(v)) === v;
const wdOf = s => parseK(s).getDay();             // 0=일 … 6=토
const gapK = (a, b) => { const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number); return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 864e5); };

/* ---------- 시각 ---------- */
// 'HH:MM' → 0~1439분 (잘못된 값이면 null)
function clockToMin(s){
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(typeof s === 'string' ? s.trim() : '');
  return m ? +m[1] * 60 + +m[2] : null;
}
function fmtClock(min){
  const v = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(v / 60))}:${pad2(v % 60)}`;
}
function fmtDur(min){
  if (!(min > 0)) return '';
  if (min < 60) return `${min}분`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h}시간 ${m}분` : `${h}시간`;
}
// '14:00' + 90분 → '15:30' (자정을 넘으면 24:00에서 자른다)
function endClock(at, dur){
  const s = clockToMin(at);
  if (s === null) return '';
  const e = Math.min(s + (dur || 60), 1440);
  return e === 1440 ? '24:00' : fmtClock(e);
}

/* ---------- 빠른 추가 문장 해석 ----------
   입력: "내일 오후 3시 팀 회의 30분 #업무 !!"   출력: { title, at, dur, date, due, cat, prio, rrule }
   - 날짜 낱말·시각·길이·분류·중요도·반복은 '띄어쓰기로 구분된 덩어리'일 때만 읽는다 (제목 속 글자를 잘못 먹지 않게)
   - 오전·오후가 없는 1~6시는 오후로 본다 ("3시" → 15:00). 7~12시는 그대로
   - '저녁 약속 7시'처럼 오전·오후 낱말이 시각과 떨어져 있으면 그 낱말을 따르되, 낱말은 제목에 남긴다 */
const MER = /(\s)(오전|오후|아침|저녁|밤|새벽)(?=\s)/;
const PM = new Set(['오후', '저녁', '밤']);
function hourOf(h, mer){
  h = +h;
  if (PM.has(mer)){ if (h < 12) h += 12; }
  else if (mer === '오전' || mer === '아침' || mer === '새벽'){ if (h === 12) h = 0; }
  else if (h >= 1 && h <= 6) h += 12;
  return h;
}
const WDK = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 };
function parseQuick(raw, ctx){
  const today = ctx && isK(ctx.today) ? ctx.today : fmtK(new Date());
  const base = ctx && isK(ctx.base) ? ctx.base : today;          // 날짜를 안 적었을 때 쓸 날 (보고 있는 날)
  let s = ' ' + String(raw || '').replace(/\s+/g, ' ').trim() + ' ';
  const out = { title: '', at: '', dur: 0, date: '', due: '', cat: '', prio: '', rrule: '' };
  let rep = null;
  const hint = (MER.exec(s) || [])[2] || '';                       // 떨어져 있는 오전·오후 낱말
  const pmFix = m => PM.has(hint) && m < 720 ? m + 720 : m;        // '저녁 7:30'처럼 쓴 HH:MM
  const take = (re, fn) => { s = s.replace(re, (...a) => { const r = fn(...a); return r === null ? a[0] : ' '; }); };

  // 14:00-15:30 (시작-끝)
  take(/(\s)(\d{1,2}):(\d{2})\s*[-~–]\s*(\d{1,2}):(\d{2})(?=\s)/, (m, sp, h1, m1, h2, m2) => {
    let a = clockToMin(`${h1}:${m1}`), b = clockToMin(`${h2}:${m2}`);
    if (a === null || b === null) return null;
    a = pmFix(a); b = pmFix(b);
    if (b <= a) return null;
    out.at = fmtClock(a); out.dur = b - a; return true;
  });
  // 14:00
  if (!out.at) take(/(\s)(\d{1,2}):(\d{2})(?=\s)/, (m, sp, h, mi) => {
    const a = clockToMin(`${h}:${mi}`); if (a === null) return null;
    out.at = fmtClock(pmFix(a)); return true;
  });
  // 오후 3시 / 3시 30분 / 3시 반 / 14시
  if (!out.at) take(/(\s)(?:(오전|오후|아침|저녁|밤|새벽)\s*)?(\d{1,2})시(?:\s*(\d{1,2})분|\s*(반))?(?=\s)/, (m, sp, mer, h, mi, half) => {
    const hh = hourOf(h, mer || hint); if (hh > 23) return null;
    const mm = half ? 30 : (mi ? +mi : 0); if (mm > 59) return null;
    out.at = fmtClock(hh * 60 + mm); return true;
  });
  // 1시간 30분 / 2시간 / 1.5시간
  if (!out.dur) take(/(\s)(\d+(?:\.\d+)?)시간(?:\s*(\d{1,2})분)?(?=\s)/, (m, sp, h, mi) => {
    const v = Math.round(parseFloat(h) * 60 + (mi ? +mi : 0)); if (v < 5 || v > 1440) return null;
    out.dur = v; return true;
  });
  // 30분
  if (!out.dur) take(/(\s)(\d{1,3})분(?=\s)/, (m, sp, mi) => {
    const v = +mi; if (v < 5 || v > 1440) return null;
    out.dur = v; return true;
  });
  // 반복: 매일, 매주 (월요일|월·수·금), 매월 (25일), 매년
  take(/(\s)매일(?=\s)/, () => { rep = { freq: 'DAILY' }; return true; });
  take(/(\s)매주\s+((?:[일월화수목금토][·,]?)+)(?:요일)?(?=\s)/, (m, sp, ds) => {
    const days = [...new Set([...ds].filter(c => c in WDK).map(c => WDK[c]))];
    if (!days.length) return null;
    rep = { freq: 'WEEKLY', byday: days }; return true;
  });
  if (!rep) take(/(\s)매주(?=\s)/, () => { rep = { freq: 'WEEKLY', byday: [] }; return true; });
  take(/(\s)매월(?:\s+(\d{1,2})일)?(?=\s)/, (m, sp, da) => {
    if (da && (+da < 1 || +da > 31)) return null;
    rep = { freq: 'MONTHLY', day: da ? +da : 0 }; return true;
  });
  take(/(\s)매년(?=\s)/, () => { rep = { freq: 'YEARLY' }; return true; });
  // 날짜: 오늘 내일 모레 글피
  take(/(\s)(오늘|내일|모레|글피)(?=\s)/, (m, sp, w) => { out.date = addK(today, { 오늘: 0, 내일: 1, 모레: 2, 글피: 3 }[w]); return true; });
  // 날짜: 이번 주말(다가오는 토요일)
  take(/(\s)(?:이번\s*)?주말(?=\s)/, () => { out.date = addK(today, (6 - wdOf(today) + 7) % 7); return true; });
  // 날짜: (다음 주) 금요일
  take(/(\s)(다음\s*주\s*)?([일월화수목금토])요일(?=\s)/, (m, sp, nx, w) => {
    const target = WDK[w];
    if (nx){
      const toMon = ((1 - wdOf(today) + 7) % 7) || 7;             // 다음 월요일까지
      out.date = addK(today, toMon + ((target + 6) % 7));
    } else out.date = addK(today, ((target - wdOf(today) + 7) % 7) || 7);
    return true;
  });
  // 날짜: 12/25, 12월 25일 (지났으면 내년)
  const md = (mo, da) => {
    mo = +mo; da = +da;
    if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
    const y = +today.slice(0, 4);
    let k = `${y}-${pad2(mo)}-${pad2(da)}`;
    if (!isK(k)) return null;
    if (k < today) k = `${y + 1}-${pad2(mo)}-${pad2(da)}`;
    return isK(k) ? k : null;
  };
  take(/(\s)(\d{1,2})월\s*(\d{1,2})일(?=\s)/, (m, sp, mo, da) => { const k = md(mo, da); if (!k) return null; out.date = k; return true; });
  take(/(\s)(\d{1,2})\/(\d{1,2})(?=\s)/, (m, sp, mo, da) => { const k = md(mo, da); if (!k) return null; out.date = k; return true; });
  // ~12/10 또는 ~+3 (목표 일자: 시작일부터 며칠에 걸치는 할 일)
  take(/(\s)~(?:(\d{1,2})\/(\d{1,2})|\+(\d{1,3}))(?=\s)/, (m, sp, mo, da, plus) => {
    const k = plus ? addK(out.date || base, +plus) : md(mo, da);
    if (!k) return null; out.due = k; return true;
  });
  // #분류
  take(/(\s)#(\S+)(?=\s)/, (m, sp, name) => { out.cat = name.slice(0, 20); return true; });
  // !, !!, !!!, !높음 !보통 !낮음
  take(/(\s)(!{1,3}|!(?:높음|보통|낮음))(?=\s)/, (m, sp, ex) => {
    out.prio = /^!+$/.test(ex) ? ['l', 'm', 'h'][ex.length - 1] : { '!높음': 'h', '!보통': 'm', '!낮음': 'l' }[ex];
    return true;
  });
  if (rep){
    // 요일·일을 적었는데 날짜가 없으면, 그 요일·일이 처음 오는 날부터 시작한다
    if (!out.date && rep.freq === 'WEEKLY' && rep.byday.length){
      let k = base; for (let i = 0; i < 7 && !rep.byday.includes(wdOf(k)); i++) k = addK(k, 1);
      out.date = k;
    } else if (!out.date && rep.freq === 'MONTHLY' && rep.day){
      const [y, m] = base.split('-').map(Number);
      for (let i = 0; i < 14 && !out.date; i++){
        const idx = m - 1 + i, yy = y + Math.floor(idx / 12), mm = idx % 12, dim = new Date(yy, mm + 1, 0).getDate();
        const k = `${yy}-${pad2(mm + 1)}-${pad2(Math.min(rep.day, dim))}`;
        if (k >= base) out.date = k;
      }
    }
    out.rrule = buildRrule({ freq: rep.freq, interval: 1, byday: rep.byday || [] });
  }
  out.title = s.replace(/\s+/g, ' ').trim();
  if (out.at && !out.dur) out.dur = 60;
  if (out.date && out.due && out.due < out.date) out.due = out.date;
  return out;
}

/* ---------- 시간표: 겹친 일정을 나란히 ----------
   items: [{ id, s, e }] (분). 겹치는 덩어리마다 칸(col)과 칸 수(cols)를 정한다.
   너무 짧은 일정도 화면에서는 minMin(기본 30분) 높이를 차지하므로 그만큼으로 겹침을 판단한다. */
function layoutBlocks(items, minMin){
  const min = minMin || 30;
  const arr = items.map(i => ({ id: i.id, s: i.s, e: Math.max(i.e, i.s + min) })).sort((a, b) => a.s - b.s || b.e - a.e);
  const res = new Map();
  let group = [], gEnd = -1;
  const flush = () => {
    if (!group.length) return;
    const cols = [];
    for (const it of group){
      let c = cols.findIndex(end => end <= it.s);
      if (c < 0){ c = cols.length; cols.push(0); }
      cols[c] = it.e;
      res.set(it.id, { col: c, cols: 0 });
    }
    for (const it of group) res.get(it.id).cols = cols.length;
  };
  for (const it of arr){
    if (group.length && it.s >= gEnd){ flush(); group = []; gEnd = -1; }
    group.push(it);
    gEnd = Math.max(gEnd, it.e);
  }
  flush();
  return res;
}

/* ---------- 반복 규칙 (RFC 5545 중 쓰는 부분만) ----------
   저장 형태: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20261231"
   - 첫 회차는 할 일의 시작일. 몇 번째 회차든 시작일~목표 일자의 길이(며칠에 걸치는지)는 같다.
   - 매월 31일처럼 그 달에 없는 날은 그 달의 마지막 날로 당겨서 센다 (RFC는 건너뛰지만, 쓰는 사람 기대에 맞췄다).
     나중에 구글 캘린더로 보낼 때는 BYMONTHDAY=…;BYSETPOS=-1 로 바꿔 보내야 같은 날이 된다.
   - 매년 2월 29일은 윤년이 아닌 해에 2월 28일로 센다. */
const BYD = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const WD_KO = ['일', '월', '화', '수', '목', '금', '토'];
const mondayFirst = (a, b) => ((a + 6) % 7) - ((b + 6) % 7);
const RRULE_RE = /^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(;INTERVAL=\d{1,3})?(;BYDAY=(MO|TU|WE|TH|FR|SA|SU)(,(MO|TU|WE|TH|FR|SA|SU)){0,6})?(;UNTIL=\d{8})?$/;
function parseRrule(r){
  if (typeof r !== 'string' || !RRULE_RE.test(r)) return null;
  const o = { freq: '', interval: 1, byday: [], until: '' };
  for (const part of r.split(';')){
    const [k, v] = part.split('=');
    if (k === 'FREQ') o.freq = v;
    else if (k === 'INTERVAL') o.interval = Math.max(1, +v);
    else if (k === 'BYDAY') o.byday = v.split(',').map(x => BYD.indexOf(x));
    else if (k === 'UNTIL'){ const u = `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}`; if (isK(u)) o.until = u; }
  }
  return o;
}
function buildRrule(o){
  if (!o || !['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(o.freq)) return '';
  let s = 'FREQ=' + o.freq;
  const n = Math.round(Number(o.interval));
  if (n > 1 && n <= 999) s += ';INTERVAL=' + n;
  if (o.freq === 'WEEKLY' && Array.isArray(o.byday)){
    const d = [...new Set(o.byday.map(Number).filter(x => x >= 0 && x <= 6))].sort(mondayFirst);
    if (d.length) s += ';BYDAY=' + d.map(x => BYD[x]).join(',');
  }
  if (o.until && isK(o.until)) s += ';UNTIL=' + o.until.replace(/-/g, '');
  return RRULE_RE.test(s) ? s : '';
}
// task: { start, due, rrule } → [from, to]와 겹치는 회차의 시작일 목록 (오름차순)
function occurrences(task, from, to){
  const o = task && parseRrule(task.rrule);
  if (!o || !isK(task.start) || !isK(from) || !isK(to)) return [];
  const st = task.start, span = Math.max(0, gapK(st, isK(task.due) ? task.due : st));
  const lo = addK(from, -span), hi = o.until && o.until < to ? o.until : to;
  if (hi < st || hi < lo) return [];
  const out = [], push = k => { if (k >= st && k >= lo && k <= hi) out.push(k); };
  if (o.freq === 'DAILY'){
    const n = lo > st ? Math.ceil(gapK(st, lo) / o.interval) : 0;
    for (let k = addK(st, n * o.interval), i = 0; k <= hi && i < 4000; k = addK(k, o.interval), i++) push(k);
  } else if (o.freq === 'WEEKLY'){
    const days = (o.byday.length ? o.byday : [wdOf(st)]).slice().sort(mondayFirst);
    const w0 = addK(st, -((wdOf(st) + 6) % 7));                       // 시작일이 든 주의 월요일
    const g0 = lo > st ? Math.max(0, Math.floor(gapK(w0, lo) / 7 / o.interval)) : 0;
    for (let g = g0, i = 0; i < 2000; g++, i++){
      const ws = addK(w0, g * o.interval * 7);
      if (ws > hi) break;
      for (const d of days) push(addK(ws, (d + 6) % 7));
    }
  } else {
    const [y0, m0, d0] = st.split('-').map(Number), month = o.freq === 'MONTHLY';
    for (let n = 0; n < 1500; n++){
      const idx = month ? (m0 - 1) + n * o.interval : m0 - 1;
      const y = month ? y0 + Math.floor(idx / 12) : y0 + n * o.interval, m = month ? idx % 12 : m0 - 1;
      const k = `${y}-${pad2(m + 1)}-${pad2(Math.min(d0, new Date(y, m + 1, 0).getDate()))}`;
      if (k > hi) break;
      push(k);
    }
  }
  return out;
}
// 한국어 설명: "매주 월·수", "2주마다 금요일", "매월 11일", "매년 12월 11일 · 2027년 3월 1일까지"
function describeRrule(r, startK){
  const o = parseRrule(r);
  if (!o) return '';
  const n = o.interval, st = isK(startK) ? startK : '';
  let t = '';
  if (o.freq === 'DAILY') t = n === 1 ? '매일' : `${n}일마다`;
  else if (o.freq === 'WEEKLY'){
    const d = (o.byday.length ? o.byday : st ? [wdOf(st)] : []).slice().sort(mondayFirst), key = d.join();
    const names = key === '1,2,3,4,5' ? '평일' : key === '6,0' ? '주말' : d.length === 7 ? '' : d.length === 1 ? WD_KO[d[0]] + '요일' : d.map(x => WD_KO[x]).join('·');
    t = (n === 1 ? '매주' : `${n}주마다`) + (names ? ' ' + names : '');
    if (!names && n === 1) t = '매일';
  } else if (o.freq === 'MONTHLY') t = (n === 1 ? '매월' : `${n}개월마다`) + (st ? ` ${+st.slice(8)}일` : '');
  else t = (n === 1 ? '매년' : `${n}년마다`) + (st ? ` ${+st.slice(5, 7)}월 ${+st.slice(8)}일` : '');
  if (o.until) t += ` · ${+o.until.slice(0, 4) === +(st || o.until).slice(0, 4) ? '' : o.until.slice(0, 4) + '년 '}${+o.until.slice(5, 7)}월 ${+o.until.slice(8)}일까지`;
  return t;
}

/* ---------- 저장 형식 3: 할 일의 시간·반복·Inbox 칸 ----------
   예전 할 일(형식 1·2)에는 없던 칸을 채우고, 있는 값은 형식을 확인한다.
   remind(알림 분)는 지금 화면에서 쓰지 않지만, 외부판 백업을 불러올 때 잃지 않도록 보관한다. */
const dateMap = (v, max) => {
  const o = {};
  if (v && typeof v === 'object') for (const k of Object.keys(v).filter(k => isK(k) && v[k]).sort().slice(-max)) o[k] = true;
  return o;
};
function timeFields(v){
  v = v && typeof v === 'object' ? v : {};
  const rrule = typeof v.rrule === 'string' && RRULE_RE.test(v.rrule) ? v.rrule : '';
  const inbox = !!v.inbox && !rrule;               // Inbox(날짜 없음)와 반복은 함께 쓰지 않는다
  let at = clockToMin(v.at) === null || inbox ? '' : fmtClock(clockToMin(v.at));
  let dur = Math.round(Number(v.dur));
  dur = at && Number.isFinite(dur) && dur >= 5 && dur <= 1440 ? dur : (at ? 60 : 0);
  const remind = Array.isArray(v.remind) ? (v.remind.map(Number).includes(-1) ? [-1] : [...new Set(v.remind.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 10080))].sort((a, b) => a - b).slice(0, 3)) : [];
  return { at, dur, rrule, doneOn: dateMap(v.doneOn, 3000), skip: dateMap(v.skip, 1000), remind, inbox, updatedAt: Number(v.updatedAt) > 0 ? Number(v.updatedAt) : 0 };
}

/* ---------- 음력 (한국 음력: 브라우저에 들어 있는 Intl 'dangi' 달력) ----------
   표를 따로 넣지 않는다. 지원하지 않는 브라우저면 LUNAR_OK = false → 화면에서 음력 기능을 숨긴다.
   y: 음력 해(그해 설날이 든 양력 연도), m: 1~12, d: 1~30, leap: 윤달 */
let lunarFmt = null;
try {
  const f = new Intl.DateTimeFormat('ko-KR-u-ca-dangi', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });
  if (f.resolvedOptions().calendar === 'dangi') lunarFmt = f;
} catch (e){ lunarFmt = null; }
const LUN = new Map();                              // 'YYYY-MM-DD' → { y, m, d, leap }
function lunarOf(k){
  if (!lunarFmt || !isK(k)) return null;
  const hit = LUN.get(k);
  if (hit) return hit;
  const p = {};
  for (const x of lunarFmt.formatToParts(new Date(k + 'T00:00:00Z'))) p[x.type] = x.value;
  const ms = String(p.month || '');
  const v = { y: +(p.relatedYear || p.year), m: parseInt(ms.replace(/\D/g, ''), 10), d: parseInt(p.day, 10), leap: /윤|bis/i.test(ms) };
  if (!(v.m >= 1 && v.m <= 12 && v.d >= 1 && v.d <= 30 && v.y > 0)) return null;
  if (LUN.size > 6000) LUN.clear();
  LUN.set(k, v);
  return v;
}
// 브라우저가 dangi를 알고, 알려진 날(2026년 설날, 2025년 윤6월 1일)을 맞게 읽을 때만 쓴다
const LUNAR_OK = (() => {
  const a = lunarOf('2026-02-17'), b = lunarOf('2025-07-25');
  return !!(a && b && a.m === 1 && a.d === 1 && !a.leap && b.m === 6 && b.d === 1 && b.leap);
})();
const LY = new Map();
// 음력 해 Y의 달 목록 [{ m, leap, start(그달 1일의 양력), len(29|30) }]: 설날(양력 1월 21일~2월 20일)부터 다음 설날 전날까지
function lunarYear(Y){
  if (!LUNAR_OK || !(Y >= 1901 && Y <= 2099)) return [];
  if (LY.has(Y)) return LY.get(Y);
  let s = null;
  for (let k = `${Y}-01-21`, i = 0; i < 32; i++, k = addK(k, 1)){
    const l = lunarOf(k);
    if (l && l.m === 1 && l.d === 1 && !l.leap){ s = k; break; }
  }
  const out = [];
  while (s && out.length < 14){
    const a = lunarOf(s);
    let nx = addK(s, 29), b = lunarOf(nx);
    if (!b || b.d !== 1){ nx = addK(s, 30); b = lunarOf(nx); }
    if (!a || !b || b.d !== 1) break;
    out.push({ m: a.m, leap: a.leap, start: s, len: gapK(s, nx) });
    if (b.m === 1 && !b.leap) break;                 // 다음 해 설날에 닿음
    s = nx;
  }
  LY.set(Y, out);
  return out;
}
// 음력 → 양력 (실제로 어떻게 셌는지도): 그해에 그 윤달이 없으면 평달로, 그달이 29일까지면 29일로 센다
function solarInfo(Y, m, d, leap){
  const ms = lunarYear(Y);
  const lm = leap ? ms.find(x => x.m === m && x.leap) : null, mo = lm || ms.find(x => x.m === m && !x.leap);
  if (!mo || !(d >= 1 && d <= 30)) return null;
  return { date: addK(mo.start, Math.min(d, mo.len) - 1), leapMissing: !!leap && !lm, clamped: d > mo.len, len: mo.len };
}
const solarOf = (Y, m, d, leap) => { const i = solarInfo(Y, m, d, leap); return i ? i.date : null; };
const lunarLabel = l => l ? `${l.leap ? '윤' : ''}${l.m}.${l.d}` : '';          // 달력 칸: 11.12, 윤6.1
const lunarText = l => l ? `음력 ${l.leap ? '윤' : ''}${l.m}월 ${l.d}일` : '';   // 음력 11월 12일

/* ---------- 공휴일 ----------
   2026·2027년은 우주항공청 월력요항을 그대로 쓰고(선거일 포함), 2014~2099년의 다른 해는 규칙으로 계산한다.
   - 양력: 신정·삼일절·어린이날·현충일·광복절·개천절·한글날·성탄절, 2026년부터 노동절·제헌절
   - 음력(브라우저가 음력을 알 때만): 설날(전날·당일·다음 날), 부처님오신날(4월 8일), 추석(전날·당일·다음 날)
   - 대체공휴일: 설·추석 연휴가 일요일이나 다른 공휴일과 겹치면 연휴 다음의 첫 평일(2014~).
     어린이날(2014~), 삼일절·광복절·개천절·한글날(2021~), 부처님오신날·성탄절(2023~), 노동절·제헌절(2026~)은
     토·일요일이나 다른 공휴일과 겹치면 그다음 첫 평일. 같은 날 여러 공휴일이 겹쳐도 하루로 센다(2025년 5월 5일 → 6일 하루).
   - 선거일·임시공휴일은 규칙으로 알 수 없어서, 2014~2025년에 있었던 날만 따로 적어 둔다. */
const HOLI_OFFICIAL = {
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
const HOLI_EXTRA = {
  '2014-06-04':'지방선거', '2015-08-14':'임시공휴일', '2016-04-13':'국회의원선거', '2016-05-06':'임시공휴일',
  '2017-05-09':'대통령선거', '2017-10-02':'임시공휴일', '2018-06-13':'지방선거', '2020-04-15':'국회의원선거',
  '2020-08-17':'임시공휴일', '2022-03-09':'대통령선거', '2022-06-01':'지방선거', '2023-10-02':'임시공휴일',
  '2024-04-10':'국회의원선거', '2024-10-01':'임시공휴일', '2025-01-27':'임시공휴일', '2025-06-03':'대통령선거'
};
const HOLI_FIRST = 2014, HC = new Map();
function calcHolidays(Y, extra){
  const names = {};                                    // 날짜 → 이름 목록 (같은 날 겹칠 수 있음)
  const put = (k, n) => { if (k) (names[k] = names[k] || []).push(n); };
  const weekend = [];                                  // 토·일요일이나 다른 공휴일과 겹치면 대체하는 날
  const FIX = [['01-01', '신정'], ['03-01', '삼일절', 2021], ['05-05', '어린이날', 2014], ['06-06', '현충일'],
    ['08-15', '광복절', 2021], ['10-03', '개천절', 2021], ['10-09', '한글날', 2021], ['12-25', '성탄절', 2023]];
  if (Y >= 2026) FIX.push(['05-01', '노동절', 2026], ['07-17', '제헌절', 2026]);
  for (const [md, n, from] of FIX){ const k = `${Y}-${md}`; put(k, n); if (from && Y >= from) weekend.push(k); }
  const runs = [];                                     // 설·추석 연휴 [전날, 당일, 다음 날]
  if (LUNAR_OK){
    for (const [m, n] of [[1, '설날'], [8, '추석']]){
      const k = solarOf(Y, m, m === 1 ? 1 : 15, false);
      if (k){ const r = [addK(k, -1), k, addK(k, 1)]; put(r[0], `${n} 연휴`); put(r[1], n); put(r[2], `${n} 연휴`); runs.push(r); }
    }
    const b = solarOf(Y, 4, 8, false);
    if (b){ put(b, '부처님오신날'); if (Y >= 2023) weekend.push(b); }
  }
  for (const k of Object.keys(extra)) put(k, extra[k]);
  const trig = new Map();                              // 대체공휴일이 생기는 날 → 그다음 평일을 찾기 시작할 날
  const T = (k, after) => { if (!trig.has(k) || trig.get(k) < after) trig.set(k, after); };
  for (const r of runs) for (const k of r) if (wdOf(k) === 0 || names[k].length > 1) T(k, r[2]);
  for (const k of weekend){ const w = wdOf(k); if (w === 0 || w === 6 || names[k].length > 1) T(k, k); }
  const out = {};
  for (const k of Object.keys(names).sort()) out[k] = names[k].join('·');
  for (const k of [...trig.keys()].sort()){
    let x = addK(trig.get(k), 1);
    while (wdOf(x) === 0 || wdOf(x) === 6 || out[x]) x = addK(x, 1);
    out[x] = '대체공휴일';
  }
  return out;
}

/* ---------- 시간표: 빈 시간 접기 ----------
   items [{s, e}](분)와 꼭 보여야 할 시각(keep, 지금 시각)을 받아, h0~h1시를 칸으로 나눈다.
   일정이 없는 시간이 2시간 이상 이어지면(fold일 때) 한 줄 높이(gapPx)로 접는다. 1시간짜리 빈 시간은 숨 쉴 틈으로 남긴다.
   돌려주는 칸: [{a, b, y, h, gap}] — a·b는 분, y·h는 px. tlY(분 → px)·tlMin(px → 분)으로 서로 바꾼다(끌어 옮길 때도 씀). */
function tlSegments(items, keep, h0, h1, hourPx, gapPx, fold){
  const busy = new Set();
  for (const { s, e } of items){ const a = Math.floor(s / 60), b = Math.max(a + 1, Math.ceil(e / 60)); for (let k = a; k < b; k++) busy.add(k); }
  for (const m of keep) busy.add(Math.min(h1 - 1, Math.floor(m / 60)));
  const runs = [];                                        // [시작 시, 끝 시, 접음]
  for (let k = h0; k < h1;){
    let j = k + 1;
    if (!busy.has(k)) while (j < h1 && !busy.has(j)) j++;
    const gap = fold && !busy.has(k) && j - k >= 2;
    if (!gap) j = !fold || !busy.has(k) ? j : k + 1;
    const last = runs[runs.length - 1];
    if (!gap && last && !last[2]) last[1] = j; else runs.push([k, j, gap]);
    k = j;
  }
  let y = 0;
  return runs.map(([a, b, gap]) => { const h = gap ? gapPx : (b - a) * hourPx, g = { a: a * 60, b: b * 60, y, h, gap }; y += h; return g; });
}
function tlY(segs, m){
  for (const g of segs) if (m <= g.b) return g.y + Math.max(0, m - g.a) / (g.b - g.a) * g.h;
  const g = segs[segs.length - 1]; return g ? g.y + g.h : 0;
}
function tlMin(segs, y){
  for (const g of segs) if (y <= g.y + g.h) return g.a + Math.max(0, y - g.y) / g.h * (g.b - g.a);
  const g = segs[segs.length - 1]; return g ? g.b : 0;
}
// 그해 공휴일 { 'YYYY-MM-DD': 이름 } (해마다 한 번만 계산)
function holidaysOf(Y){
  Y = +Y;
  if (!(Y >= HOLI_FIRST && Y <= 2099)) return {};
  if (HC.has(Y)) return HC.get(Y);
  const pre = `${Y}-`, pick = t => Object.fromEntries(Object.entries(t).filter(([k]) => k.startsWith(pre)));
  const out = Y === 2026 || Y === 2027 ? pick(HOLI_OFFICIAL) : calcHolidays(Y, pick(HOLI_EXTRA));
  HC.set(Y, out);
  return out;
}

/* ---------- 공부 시간 (v3.7) ---------- */
// 루틴의 시작 시각 → 시간대: 12시 전 아침, 18시 전 오후, 그 뒤 저녁 (시각이 없으면 '')
function partOf(at){
  const m = clockToMin(at);
  return m === null ? '' : m < 720 ? 'am' : m < 1080 ? 'pm' : 'eve';
}
// 초 → '1시간 20분' (1분이 안 되면 '0분')
function fmtStudy(sec){
  const m = Math.floor(Math.max(0, Number(sec) || 0) / 60);
  return m ? fmtDur(m) : '0분';
}
// 초 → 잰 시간 글자 '0:05:07' (시각 12:05와 헷갈리지 않게 언제나 시:분:초)
function fmtClk(sec){
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, x = sec % 60;
  return `${h}:${pad2(m)}:${pad2(x)}`;
}
// 목표를 '이번에' 채웠나: 전에는 못 미쳤고 지금은 채움 (목표가 0이면 언제나 false)
const crossed = (before, after, goal) => goal > 0 && before < goal && after >= goal;

return { SCHEMA, addK, isK, wdOf, gapK, clockToMin, fmtClock, fmtDur, endClock, parseQuick, layoutBlocks, parseRrule, buildRrule, occurrences, describeRrule, timeFields, RRULE_RE,
  LUNAR_OK, lunarOf, lunarYear, solarInfo, solarOf, lunarLabel, lunarText, holidaysOf, calcHolidays, HOLI_OFFICIAL, tlSegments, tlY, tlMin,
  partOf, fmtStudy, fmtClk, crossed };
})();
/* [PL-END] */

/* =====================================================================
   2. 공휴일 — 계산 모듈의 PL.holidaysOf(해)를 쓴다
      2026·2027년은 우주항공청 월력요항 그대로, 그 밖의 해(2014~2099)는 규칙으로 계산
   ===================================================================== */
const holiday = s => S.set.holidays ? PL.holidaysOf(+s.slice(0, 4))[s] : undefined;

/* =====================================================================
   3. 기본값
   ===================================================================== */
const COLORS = ['파랑', '주황', '청록', '노랑', '분홍', '초록', '보라', '빨강'];
const EV_TYPES = { '기념일': 4, '시험': 6, '마감': 7, '약속': 5, '기타': -1 };   // 주요 날짜 종류 → 색 번호
const PRIO = { h: '높음', m: '보통', l: '낮음' };
const PRIO_ORDER = { h: 0, m: 1, l: 2, '': 3 };
const STATE_TXT = { done: '완료', late: '지연', doing: '진행 중', todo: '시작 전' };
const defaults = () => ({
  kind: 'settings', weekStart: 0, holidays: true, introDone: false, lastCat: 'work', stamp: 'check', lastBackup: '', vibrate: true, movedHide: false, lunar: true, motto: true, mottos: [],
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
// 추천 루틴: [묶음 이름, [[이름, 시간대, 하루 목표 횟수, 분류, 요일(없으면 매일)]]] — 묶음째 한 번에 넣을 수도 있다
const WEEKDAYS = [1, 2, 3, 4, 5];
const TEMPLATES = [
  ['시험 준비', [['핵심 개념 30분 복습', 'am', 1, 'study'], ['기출문제 20문제 풀기', 'pm', 1, 'study'], ['오답 노트 정리', 'eve', 1, 'study'], ['25분 집중하기', 'any', 4, 'study']]],
  ['취업 준비', [['채용 공고 확인하기', 'am', 1, 'work', WEEKDAYS], ['자기소개서 한 문단 쓰기', 'pm', 1, 'work', WEEKDAYS], ['면접 질문 하나 답해 보기', 'eve', 1, 'work', WEEKDAYS], ['지원 현황 정리', 'eve', 1, 'work', [5]]]],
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
  unfold: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  repeat: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 7V6.2A2.2 2.2 0 0 1 4.7 4H12M12 4L10.2 2.2M12 4l-1.8 1.8M13.5 9v.8A2.2 2.2 0 0 1 11.3 12H4M4 12l1.8 1.8M4 12l1.8-1.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  inbox: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13.5l2.2-7A2 2 0 0 1 8.1 5h7.8a2 2 0 0 1 1.9 1.5l2.2 7M4 13.5V18a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 18v-4.5M4 13.5h4.5a1.5 1.5 0 0 1 1.5 1.5 2 2 0 0 0 4 0 1.5 1.5 0 0 1 1.5-1.5H20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  timer: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13.5" r="7.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 13.5V9.6M9.5 2.8h5M12 2.8V6M18.4 6.6l1.4-1.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.6v12.8a.8.8 0 0 0 1.2.7l10.1-6.4a.8.8 0 0 0 0-1.4L9.2 4.9A.8.8 0 0 0 8 5.6z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="3.8" height="14" rx="1" fill="currentColor"/><rect x="13.7" y="5" width="3.8" height="14" rx="1" fill="currentColor"/></svg>',
  stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="6.5" width="11" height="11" rx="1.6" fill="currentColor"/></svg>',
  clock: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 4.6V8l2.4 1.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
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
    memo: str(v.memo, 5000), logs: {}, hist: {}, created: Number(v.created) || Date.now(), sample: !!v.sample,
    ...PL.timeFields(v)                        // 저장 형식 3: at(시각), dur(분), rrule(반복), doneOn·skip(회차별 완료·건너뛰기), inbox, updatedAt
  };
  t.due = isK(v.due) && v.due >= t.start ? v.due : t.start;
  if (t.rrule){ t.done = false; t.doneAt = null; t.steps = []; t.progress = 0; }   // 반복 할 일은 회차마다 따로 완료한다
  if (v.logs && typeof v.logs === 'object') for (const [k, x] of Object.entries(v.logs)) if (isK(k) && typeof x === 'string' && x) t.logs[k] = x.slice(0, 5000);
  if (v.hist && typeof v.hist === 'object') for (const [k, x] of Object.entries(v.hist)) if (isK(k) && Number.isFinite(+x)) t.hist[k] = clamp(+x, 0, 100);
  return t;
}
function normEvent(v){
  return {
    kind: 'event', id: str(v.id, 64) || uid(), title: str(v.title, 100) || '(이름 없음)',
    date: isK(v.date) ? v.date : S.today, type: Object.hasOwn(EV_TYPES, v.type) ? v.type : '기타',
    yearly: !!v.yearly, memo: str(v.memo, 2000), sample: !!v.sample,
    // 음력 주요 날짜: date는 첫 회(양력), lunar는 사람이 고른 음력 월·일·윤달 (지원 안 되는 기기를 거쳐도 지워지지 않게 늘 남긴다)
    cal: v.cal === 'lunar' && lunOk(v.lunar) ? 'lunar' : 'solar',
    lunar: v.cal === 'lunar' && lunOk(v.lunar) ? { m: +v.lunar.m, d: +v.lunar.d, leap: !!v.lunar.leap } : null
  };
}
const lunOk = l => !!l && Number.isInteger(+l.m) && +l.m >= 1 && +l.m <= 12 && Number.isInteger(+l.d) && +l.d >= 1 && +l.d <= 30;
const lunEvText = e => `음력 ${e.lunar.leap ? '윤' : ''}${e.lunar.m}월 ${e.lunar.d}일`;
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
  d.movedHide = !!v.movedHide;
  d.lunar = v.lunar !== false;
  d.motto = v.motto !== false;
  d.mottos = Array.isArray(v.mottos) ? [...new Set(v.mottos.map(x => str(x, 60).trim()).filter(Boolean))].slice(0, 20) : [];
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
    memo: str(v.memo, 1000), order: Number(v.order) || 0, created: Number(v.created) || Date.now(), sample: !!v.sample, log: {},
    // v3.7: 몇 시에(at, 'HH:MM' 또는 '') · 얼마나(mins, 분) — 얼마나는 시간표 블록의 길이이자 공부 타이머 목표
    at: PL.clockToMin(v.at) === null ? '' : PL.fmtClock(PL.clockToMin(v.at)), mins: clamp(Math.round(Number(v.mins) || 0), 0, 720)
  };
  if (!r.days.length) r.days = [0, 1, 2, 3, 4, 5, 6];
  if (v.log && typeof v.log === 'object'){
    for (const [k, x] of Object.entries(v.log)){
      if (!isK(k) || !x || typeof x !== 'object') continue;
      const e = { n: clamp(Math.round(Number(x.n) || 0), 0, 99), rest: !!x.rest, memo: str(x.memo, 300) };
      const sec = clamp(Math.round(Number(x.sec) || 0), 0, 86400);       // 그날 공부한 시간(초) — 있을 때만 적는다
      if (sec) e.sec = sec;
      if (e.n || e.rest || e.memo || e.sec) r.log[k] = e;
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
  tmLoop();                                     // 앱을 닫기 전에 켜 둔 타이머가 있으면 이어서 보여 준다
}

/* =====================================================================
   7. 계산 — 진척도, 상태, 계획 대비, 반복 기념일
   ===================================================================== */
/* ---- 반복 할 일 ----
   규칙(rrule)을 가진 할 일(마스터) 하나만 저장하고, 화면에는 보고 있는 기간의 '회차'로 펼쳐서 보여 준다.
   회차의 id는 '마스터id@날짜'. 완료(doneOn)와 건너뛰기(skip)는 회차마다 마스터에 날짜로 적어 둔다. */
const OCC = '@';
const isOcc = id => typeof id === 'string' && id.includes(OCC);
const occDate = id => id.slice(id.indexOf(OCC) + 1);
const baseTasks = () => S.sample ? [...S.tasks.values(), ...S.smp.tasks] : [...S.tasks.values()];
const masterOf = id => { const m = isOcc(id) ? id.slice(0, id.indexOf(OCC)) : id; return S.tasks.get(m) || (S.sample ? S.smp.tasks.find(t => t.id === m) : undefined); };
// 펼칠 기간: 오늘·보고 있는 달·고른 날을 모두 덮고 앞뒤로 100일 (최근 8주 그래프까지 들어간다)
function occRange(){ const a = [S.today, S.cursor, S.sel].sort(); return [addK(a[0], -100), addK(a[2], 100)]; }
function expandTask(m, from, to){
  const span = gap(m.start, m.due);
  return PL.occurrences(m, from, to).filter(d => !m.skip[d]).map(d => {
    const dn = !!m.doneOn[d];
    return Object.assign({}, m, { id: m.id + OCC + d, _m: m.id, _ms: m.start, start: d, due: addK(d, span), done: dn, doneAt: dn ? d : null, steps: [], progress: dn ? 100 : 0, hist: {}, logs: {} });
  });
}
// Inbox: 날짜 없이 먼저 적어 둔 할 일 (달력·시간표에는 올리지 않는다)
const inboxList = () => baseTasks().filter(t => t.inbox).sort((a, b) => (a.done - b.done) || (b.created - a.created));
const inboxLeft = () => inboxList().filter(t => !t.done).length;
// 화면에 그릴 할 일: Inbox는 빼고, 반복 할 일은 회차로 펼친다
function tasksAll(){
  const base = baseTasks().filter(t => !t.inbox);
  if (!base.some(t => t.rrule)) return base;
  const [a, b] = occRange(), out = [];
  for (const t of base){ if (t.rrule) out.push(...expandTask(t, a, b)); else out.push(t); }
  return out;
}
const eventsAll = () => S.sample ? [...S.events.values(), ...S.smp.events] : [...S.events.values()];
const findTask = id => {
  if (isOcc(id)){ const m = masterOf(id), d = occDate(id); return m && m.rrule ? expandTask(m, d, d).find(x => x.start === d) : undefined; }
  return S.tasks.get(id) || (S.sample ? S.smp.tasks.find(t => t.id === id) : undefined);
};
const findEvent = id => S.events.get(id) || (S.sample ? S.smp.events.find(e => e.id === id) : undefined);
// 진척도: 완료면 100, 세부 단계가 있으면 완료 비율, 없으면 직접 입력한 값
const pct = t => t.done ? 100 : t.steps.length ? Math.round(t.steps.filter(s => s.done).length / t.steps.length * 100) : t.progress;
const activeOn = (t, d) => t.start <= d && d <= t.due;
function stateOf(t){
  if (t.done) return 'done';
  if (t._m) return 'todo';                      // 반복 회차는 못 한 날이 '지연'으로 쌓이지 않게 한다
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
// 매년 반복: 양력은 같은 월·일, 음력은 그날의 음력 해에서 센 날(윤달·29일 처리 포함)과 같을 때
const lunarHit = (e, d) => { const l = PL.lunarOf(d); return !!l && l.m === e.lunar.m && PL.solarOf(l.y, e.lunar.m, e.lunar.d, e.lunar.leap) === d; };
const evOn = d => eventsAll().filter(e => e.date === d || (e.yearly && e.date < d && (e.cal === 'lunar' ? lunarHit(e, d) : e.date.slice(5) === d.slice(5))));
function nextOcc(e){
  if (!e.yearly || e.date >= S.today) return e.date;
  if (e.cal === 'lunar'){
    const l = PL.lunarOf(S.today);
    if (!l) return null;
    for (let y = l.y - 1; y < l.y + 9; y++){
      const k = PL.solarOf(y, e.lunar.m, e.lunar.d, e.lunar.leap);
      if (k && k >= S.today && k > e.date) return k;
    }
    return null;
  }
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
// 시각 순서 (시각이 없는 할 일은 뒤로)
const byTime = (a, b) => { const x = a.at || '~', y = b.at || '~'; return x < y ? -1 : x > y ? 1 : 0; };
const memoOf = d => S.memos.get(d) || (S.sample ? S.smp.memos.get(d) : undefined);

// ---- 루틴 계산 ----
const routinesAll = () => S.sample ? [...S.routines.values(), ...S.smp.routines] : [...S.routines.values()];
const findRoutine = id => S.routines.get(id) || (S.sample ? S.smp.routines.find(r => r.id === id) : undefined);
// 루틴 색: 분류 색, 분류가 없으면 표지의 파란색
const rColor = r => { const c = catOf(r.cat); return c ? catVar(c) : 'var(--cover)'; };
/* ---- 공부 타이머 (v3.7) ----
   도는 상태 { rid 루틴, d 기록할 날짜, t0 아직 저장 안 한 몫의 시작 시각(ms, 멈춤이면 0), s 쉬지 않고 돈 시작 시각 }은 이 기기에만 둔다(localStorage).
   시작 시각과 지금 시각의 차이로 재므로 화면이 꺼지거나 앱을 닫아도 시간이 맞다.
   멈추거나 끝낼 때 그 몫을 루틴의 그날 기록(log[날짜].sec)에 더해 저장한다 → 기록은 다른 기기에도 전달된다. */
const TM_KEY = 'todo-planner-timer', TM_LAST = 'todo-planner-tmlast', TM_WARN = 3 * 3600;
let TM = (() => {
  try {
    const o = JSON.parse(localStorage.getItem(TM_KEY) || 'null');
    if (o && typeof o.rid === 'string' && o.rid && isK(o.d) && Number.isFinite(o.t0) && o.t0 >= 0) return { rid: o.rid, d: o.d, t0: o.t0, s: Number.isFinite(o.s) && o.s > 0 ? o.s : o.t0 };
  } catch (e) {}
  return null;
})();
const tmSave = () => { try { if (TM) localStorage.setItem(TM_KEY, JSON.stringify(TM)); else localStorage.removeItem(TM_KEY); } catch (e) {} };
const tmRun = () => TM && TM.t0 ? Math.max(0, Math.floor((Date.now() - TM.t0) / 1000)) : 0;   // 지금 도는 몫(초, 아직 저장 전)
const tmFor = () => TM && TM.t0 ? Math.max(0, Math.floor((Date.now() - (TM.s || TM.t0)) / 1000)) : 0;   // 멈추지 않고 돈 시간 (3시간 알림용 — 중간 저장과 상관없이)
const tmOn = (rid, d) => !!TM && TM.rid === rid && (d === undefined || TM.d === d);
const secOf = (r, d) => (r.log[d] && r.log[d].sec) || 0;
// 그날 모든 루틴의 공부 시간 / 그 주(설정의 주 시작 요일 기준) 공부 시간 — 도는 몫 포함
const daySec = d => routinesAll().reduce((a, r) => a + secOf(r, d), 0) + (TM && TM.d === d ? tmRun() : 0);
const weekSec = d => { const ws = weekStartOf(d); let a = 0; for (let i = 0; i < 7; i++) a += daySec(addK(ws, i)); return a; };
const tmSumTxt = () => `오늘 전체 ${PL.fmtStudy(daySec(S.today))} · 이번 주 ${PL.fmtStudy(weekSec(S.today))}`;
// 도는 몫을 루틴 기록에 넣는다. keep이면 계속 돈다. 목표 시간을 이번에 채웠으면 도장도 찍는다 (찍었으면 true)
function tmCommit(keep){
  if (!TM || !TM.t0) return false;
  const r = findRoutine(TM.rid), add = tmRun();
  let stamped = false;
  if (r && add > 0){
    const e = logEntry(r, TM.d), before = e.sec || 0;
    e.sec = Math.min(86400, before + add);
    if (PL.crossed(before, e.sec, r.mins * 60) && e.n < r.goal){ e.n = r.goal; e.rest = false; stamped = true; }
    saveRoutine(r);                                   // 예시 루틴은 저장하지 않고 화면에서만 바뀐다
  }
  TM.t0 = keep ? TM.t0 + add * 1000 : 0;            // 1초가 안 되는 나머지는 버리지 않는다
  tmSave();
  return stamped;
}
function tmStart(rid){
  const r = findRoutine(rid);
  if (!r) return;
  if (TM && TM.rid === rid){ tmResume(); return; }
  const prev = TM && findRoutine(TM.rid);
  if (TM) tmCommit(false);
  const e = r.log[S.today];
  if (e && e.rest){ e.rest = false; cleanLog(r, S.today); saveRoutine(r); }   // 쉼으로 둔 날 공부를 시작하면 쉼을 푼다
  const now = Date.now();
  TM = { rid, d: S.today, t0: now, s: now };
  tmSave();
  try { localStorage.setItem(TM_LAST, rid); } catch (x) {}
  tmLoop(); render(true);
  toast(prev && prev !== r ? `‘${prev.title}’ 타이머를 멈추고 ‘${r.title}’ 시간을 재기 시작했어요.` : `‘${r.title}’ 시간을 재기 시작했어요. 화면이 꺼져도 시간은 계속 흘러요.`);
}
function tmPause(){
  if (!TM || !TM.t0) return;
  const r = findRoutine(TM.rid), stamped = tmCommit(false);
  tmLoop(); render(true);
  toast(stamped && r ? `목표를 채워 ‘${r.title}’에 도장을 찍었어요.` : '잠깐 멈췄어요. 지금까지 잰 시간은 저장했어요.');
}
function tmResume(){
  if (!TM || TM.t0) return;
  TM.d = S.today;                                   // 날짜가 바뀌었으면 오늘 기록으로 이어서 잰다
  TM.t0 = TM.s = Date.now();
  tmSave(); tmLoop(); render(true);
}
function tmStop(){
  if (!TM) return;
  const r = findRoutine(TM.rid), d = TM.d, stamped = tmCommit(false);
  TM = null;
  tmSave(); tmLoop(); render(true);
  if (r) toast(`${stamped ? '목표를 채워 도장을 찍었어요. ' : ''}‘${r.title}’ ${d === S.today ? '오늘' : md(d)} 공부 ${PL.fmtStudy(secOf(r, d))}.`);
}
// 화면이 보일 때만 1초마다 글자를 바꾼다 (화면 전체를 다시 그리지 않음)
let tmIv = 0;
function tmLoop(){
  clearInterval(tmIv); tmIv = 0;
  if (TM && TM.t0 && !document.hidden) tmIv = setInterval(tmTick, 1000);
  tmTick();
}
function tmTick(){
  if (!S.ready) return;
  const r = TM && findRoutine(TM.rid);
  if (TM && !r){ TM = null; tmSave(); tmLoop(); render(true); return; }   // 루틴이 지워졌거나 예시가 사라짐
  renderTmini();
  if (!r) return;
  const g = r.mins * 60;
  if (TM.t0 && g && PL.crossed(secOf(r, TM.d), secOf(r, TM.d) + tmRun(), g)){   // 목표를 넘기는 순간: 지금까지 저장하고 도장
    const stamped = tmCommit(true);
    render(true);
    if (stamped){ buzz(); toast(`목표 ${PL.fmtStudy(g)}을 채워 ‘${r.title}’에 도장을 찍었어요. 타이머는 계속 돌아요.`); }
    return;
  }
  const tot = secOf(r, TM.d) + tmRun(), run = tmFor(), w = g ? Math.min(100, tot / g * 100) : 0, k = CSS.escape(r.id);
  for (const el of $$('[data-tm=clock]')) el.textContent = PL.fmtClk(tot);
  for (const el of $$('[data-tm=bar]')) el.style.width = w + '%';
  for (const el of $$('[data-tm=sum]')) el.textContent = tmSumTxt();
  for (const el of $$('[data-tm=warn]')) el.hidden = run < TM_WARN;
  if (TM.d === S.sel || TM.d === S.today){
    for (const el of $$(`[data-tmr="${k}"]`)) el.textContent = PL.fmtStudy(tot);
    for (const el of $$(`[data-tmb="${k}"]`)) el.style.width = Math.round(w) + '%';
    for (const el of $$(`[data-tmp="${k}"]`)) el.style.setProperty('--p', rPct(r, TM.d));
  }
}
document.addEventListener('visibilitychange', () => { if (TM) tmLoop(); });
document.addEventListener('change', e => { if (e.target && e.target.id === 'tmSel') S.tmPick = e.target.value; });
// 보이지 않게 된 루틴(지움·예시 사라짐)의 타이머는 끈다 (기록을 다 불러온 뒤에만 판단)
function tmCheck(){ if (TM && S.ready && !findRoutine(TM.rid)){ TM = null; tmSave(); clearInterval(tmIv); tmIv = 0; } }
// 처음 고를 루틴: 지금 시간표 안에 든 루틴 → 마지막으로 잰 루틴 → 아직 목표를 못 채운 루틴 → 첫 루틴
function tmDefault(rs){
  if (S.tmPick){ const p = rs.find(r => r.id === S.tmPick); if (p) return p; }
  const now = nowMin();
  const slot = rs.find(r => r.at && PL.clockToMin(r.at) <= now && now < PL.clockToMin(r.at) + (r.mins || 60));
  if (slot) return slot;
  let last = '';
  try { last = localStorage.getItem(TM_LAST) || ''; } catch (e) {}
  return rs.find(r => r.id === last) || rs.find(r => r.mins && rState(r, S.today) !== 'done') || rs[0];
}
// 하루 화면 위쪽 카드: 도는 중이면 시계, 아니면 루틴 고르기 + 시작 (오늘을 볼 때만)
function timerHtml(d){
  const T = S.today;
  if (TM){
    const r = findRoutine(TM.rid);
    if (!r) return '';
    const run = tmFor(), tot = secOf(r, TM.d) + tmRun(), g = r.mins * 60, on = !!TM.t0, done = rState(r, TM.d) === 'done';
    return `<section class="tmr ${on ? 'on' : 'off'}" id="secTimer" aria-labelledby="tmrH">
      <div class="tmh"><h3 id="tmrH"><span class="tmi" aria-hidden="true">${IC.timer}</span><span>${esc(r.title)}</span></h3><span class="tmst">${on ? '<i class="tmdot" aria-hidden="true"></i>재는 중' : '멈춤'}${TM.d !== T ? ` · ${md(TM.d)} 기록` : ''}</span></div>
      <div class="tmbig"><span class="sr">공부한 시간 </span><b role="timer" data-tm="clock">${PL.fmtClk(tot)}</b>${g ? `<span class="tmg">목표 ${PL.fmtStudy(g)}${done ? ' · 달성' : ''}</span>` : ''}</div>
      ${g ? `<div class="tmbar" aria-hidden="true"><i data-tm="bar" style="width:${Math.min(100, tot / g * 100)}%"></i></div>` : ''}
      <p class="tms" data-tm="sum">${tmSumTxt()}</p>
      <p class="tmwarn" data-tm="warn"${run < TM_WARN ? ' hidden' : ''}>3시간 넘게 켜져 있어요. 쉬는 동안 켜 두었다면 끝내고 시간을 고쳐 주세요. <button type="button" class="link" data-act="tm-fix">끝내고 시간 고치기</button></p>
      <div class="tmrow">${on ? `<button class="btn" data-act="tm-pause">${IC.pause}멈춤</button>` : `<button class="btn primary" data-act="tm-resume">${IC.play}계속</button>`}<button class="btn" data-act="tm-stop">${IC.stop}끝내기</button></div>
    </section>`;
  }
  if (d !== T) return '';
  const rs = sortRoutines(routinesAll().filter(r => onDay(r, T)));
  if (!rs.length) return '';
  const def = tmDefault(rs);
  return `<section class="tmr idle" id="secTimer" aria-labelledby="tmrH">
    <div class="tmh"><h3 id="tmrH"><span class="tmi" aria-hidden="true">${IC.timer}</span><span>공부 타이머</span></h3><span class="tms">${tmSumTxt()}</span></div>
    <div class="tmrow"><label class="sr" for="tmSel">시간을 잴 루틴</label><select id="tmSel">${rs.map(r => `<option value="${esc(r.id)}"${r === def ? ' selected' : ''}>${esc(r.title)}${r.at ? ` (${rSlot(r)})` : r.mins ? ` (목표 ${PL.fmtStudy(r.mins * 60)})` : ''}</option>`).join('')}</select><button class="btn primary" data-act="tm-start">${IC.play}시작</button></div>
  </section>`;
}
// 휴대폰에서 하루 화면이 아닐 때: 아래쪽 작은 띠 (누르면 하루 화면으로)
function renderTmini(){
  const el = document.getElementById('tmini');
  if (!el) return;
  const r = TM && findRoutine(TM.rid), show = !!r && isPhone() && S.view !== 'day';
  document.body.classList.toggle('tm-on', show);
  if (!show){ if (!el.hidden){ el.hidden = true; el.innerHTML = ''; el.dataset.k = ''; } return; }
  const on = !!TM.t0, key = r.id + '|' + on + '|' + r.title;
  if (el.hidden || el.dataset.k !== key){
    el.dataset.k = key; el.hidden = false;
    el.innerHTML = `<button class="tmgo" data-act="tm-go"><span class="tmi" aria-hidden="true">${IC.timer}</span><span class="tmn">${esc(r.title)}</span><b data-tm="clock">${PL.fmtClk(secOf(r, TM.d) + tmRun())}</b><span class="sr">, 하루 화면에서 보기</span></button>`
      + (on ? `<button class="tmb" data-act="tm-pause" aria-label="멈춤">${IC.pause}</button>` : `<button class="tmb" data-act="tm-resume" aria-label="계속">${IC.play}</button>`);
  }
}
// 공부 시간 고치기 (루틴 ⋯ 창). 목표를 이번에 채웠으면 도장
function studyRoutine(id, d, sec){
  const r = findRoutine(id);
  if (!r) return;
  const e = logEntry(r, d), before = e.sec || 0;
  e.sec = clamp(Math.round(sec), 0, 86400);
  let stamped = false;
  if (PL.crossed(before, e.sec, r.mins * 60) && e.n < r.goal && !e.rest){ e.n = r.goal; stamped = true; }
  cleanLog(r, d);
  saveRoutine(r);
  render(true);
  toast(stamped ? `공부 시간을 ${PL.fmtStudy(sec)}으로 고치고, 목표를 채워 도장을 찍었어요.` : `공부 시간을 ${PL.fmtStudy(sec)}으로 고쳤어요.`);
}
// 그 색으로 칠한 칸 위의 글자색 (대비 4.5:1 이상): 표지색 → 흰색, 보라 → 밝은 화면 흰색·어두운 화면 검정, 나머지 → 검정
const rOn = r => { const c = catOf(r.cat); return !c ? '#fff' : c.c === 6 ? 'var(--o6)' : '#000'; };
const sortRoutines = list => list.sort((a, b) => (PART_ORDER[a.part] - PART_ORDER[b.part]) || (a.order - b.order) || (a.created - b.created));
// 루틴 탭 '내 루틴'의 같은 시간대 묶음 (그만둔 루틴은 빼고, 화면에 보이는 순서 그대로)
const routineGroup = r => sortRoutines(routinesAll().filter(x => x.part === r.part && (!x.end || x.end >= S.today)));
// 그 날 해야 하는 루틴인가: 시작일 이후, 그만둔 날 이전, 반복 요일에 해당
const onDay = (r, d) => r.start <= d && (!r.end || d <= r.end) && r.days.includes(wdOf(d));
// 그 날의 상태: done 달성 / part 하는 중 / rest 쉼 / miss 못 함 / todo 아직 / off 쉬는 요일
function rState(r, d){
  if (!onDay(r, d)) return 'off';
  const e = r.log[d];
  if (e && e.rest) return 'rest';
  const n = e ? e.n : 0;
  if (n >= r.goal) return 'done';
  if (n > 0 || (e && e.sec)) return 'part';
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
  t.updatedAt = Date.now();
  if (!t.rrule && !t.inbox) t.hist[S.today] = pct(t);   // 오늘 기준 진척도를 기록 (그래프용, 반복·Inbox는 빼고)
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
// 이미 있는 루틴인지: 띄어쓰기·가운뎃점은 무시하고 이름으로 본다 (그만둔 루틴은 없는 셈)
const normT = s => s.replace(/[\s·]/g, '').toLowerCase();
// 이미 있는 루틴 이름 — 예시 루틴은 첫 추가 때 사라지므로 세지 않는다 (진짜 루틴만)
const haveTitles = () => new Set([...S.routines.values()].filter(r => !r.end || r.end >= S.today).map(r => normT(r.title)));
function addPack(i){
  const [g, items] = TEMPLATES[i] || [];
  if (!g) return;
  markReal();                                        // 예시를 보고 있었다면 예시는 숨기고 진짜로 시작
  const have = haveTitles(), add = items.filter(([t]) => !have.has(normT(t)));
  if (!add.length){ toast(`‘${g}’ 루틴은 이미 모두 있어요.`); render(true); return; }
  const now = Date.now();
  const made = add.map(([title, part, goal, cat, days], k) => {
    const r = normRoutine({ id: uid(), created: now + k, order: now + k, title, part, goal, cat: catOf(cat) ? cat : '', days: days || [0, 1, 2, 3, 4, 5, 6], start: S.today });
    saveRoutine(r);
    return r;
  });
  render(true);
  toast(`‘${g}’ 루틴 ${made.length}개를 넣었어요.`, '되돌리기', () => { for (const r of made) removeRoutine(r); render(true); });
}
function removeRoutine(r){
  if (r.sample){ S.smp.routines = S.smp.routines.filter(x => x !== r); return; }
  S.routines.delete(r.id);
  persist('r_' + r.id, null);
}
const logEntry = (r, d) => r.log[d] || (r.log[d] = { n: 0, rest: false, memo: '' });
function cleanLog(r, d){ const e = r.log[d]; if (e && !e.sec) delete e.sec; if (e && !e.n && !e.rest && !e.memo && !e.sec) delete r.log[d]; }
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
// 같은 시간대 안에서 한 칸 위(-1)·아래(+1)로. 순서 값은 묶음 전체를 10, 20, 30…으로 다시 매기고, 바뀐 루틴만 저장(→ 다른 기기에도 전달)
// 순서 바꾸기의 핵심: 같은 시간대 묶음에서 한 칸 옮기고 10, 20, 30…으로 다시 매긴 뒤 바뀐 루틴만 저장(→ 다른 기기에도 전달)
// d(날짜)를 주면 그날 보이는 루틴끼리 자리를 맞바꾼다: 그날 안 하는 루틴(예: 주말만)은 건너뛰고 자기 자리를 그대로 지킨다
// (두 루틴의 자리만 바꾸므로, 위로 한 번 → 아래로 한 번 하면 처음과 똑같은 순서로 돌아온다)
function reorderRoutine(id, dir, d){
  const r = findRoutine(id);
  if (!r) return false;
  const g = routineGroup(r), vis = d ? g.filter(x => onDay(x, d)) : g, nb = vis[vis.indexOf(r) + dir];
  if (!vis.includes(r) || !nb) return false;
  const i = g.indexOf(r), j = g.indexOf(nb);
  [g[i], g[j]] = [g[j], g[i]];
  g.forEach((x, k) => { const o = (k + 1) * 10; if (x.order !== o){ x.order = o; saveRoutine(x); } });
  return true;
}
// 루틴 탭 '내 루틴'의 위로·아래로 (그만둔 루틴을 뺀 모든 루틴이 보이는 목록이라 바로 옆 루틴과 바꾼다)
function moveRoutine(id, dir){
  if (!reorderRoutine(id, dir)) return;
  S.openR = id;
  render(true);
  // 키보드로 누른 사람이 이어서 옮길 수 있게 같은 방향 단추에(끝에 닿았으면 반대쪽 단추에) 초점을 둔다
  const q = a => $(`#board [data-act="${a}"][data-id="${CSS.escape(id)}"]`);
  const b = q(dir < 0 ? 'r-up' : 'r-down'), c = q(dir < 0 ? 'r-down' : 'r-up');
  (b && !b.disabled ? b : c)?.focus();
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
// 빠른 추가: "내일 오후 3시 팀 회의 30분 #업무 !! ~12/10", "매주 월·수·금 7시 운동"
// → 날짜·시각·길이·반복·분류·중요도·목표 일자까지 읽는다 (문장 읽기는 PL.parseQuick, 날짜를 안 적으면 고른 날)
function quickState(raw){
  const p = PL.parseQuick(raw, { today: S.today, base: S.sel });
  const date = p.date || S.sel, due = p.due && p.due >= date ? p.due : date;
  let cat = S.set.lastCat && catOf(S.set.lastCat) ? S.set.lastCat : (S.set.cats[0]?.id || ''), catNew = '';
  if (p.cat){ const c = catByName(p.cat, false); if (c) cat = c.id; else { cat = ''; catNew = p.cat; } }
  const any = !!(p.date || p.due || p.at || p.rrule || p.cat || p.prio);
  return { title: p.title, at: p.at, dur: p.dur, date, due, cat, catNew, prio: p.prio, rrule: p.rrule, any };
}
const dateWord = d => { const n = gap(S.today, d); return n === 0 ? '오늘' : n === 1 ? '내일' : n === 2 ? '모레' : n === -1 ? '어제' : mdw(d); };
const QA_HINT = '예: 내일 오후 3시 팀 회의 30분 #업무 !! · 매주 월·수·금 7시 운동 · 보고서 초안 ~12/10';
// 입력하는 동안 '이렇게 추가돼요' 한 줄 (글자는 모두 esc)
function quickPreview(raw){
  if (!raw.trim()) return esc(QA_HINT);
  const st = quickState(raw), c = catOf(st.cat);
  const bits = [st.rrule ? PL.describeRrule(st.rrule, st.date) : dateWord(st.date) + (st.due !== st.date ? ` ~ ${md(st.due)}` : '')];
  if (st.at) bits.push(`${st.at}–${PL.endClock(st.at, st.dur)}`);
  bits.push(st.catNew ? `새 분류 ‘${st.catNew}’` : c ? c.name : '분류 없음');
  if (st.prio) bits.push(`중요도 ${PRIO[st.prio]}`);
  return `이렇게 추가돼요: <b>${esc(st.title || '(제목을 적어 주세요)')}</b> · ${esc(bits.join(' · '))}`;
}
function quickAdd(raw){
  if (!raw.trim()) return false;
  const st = quickState(raw);
  if (!st.title){ toast('무엇을 할지 함께 적어 주세요.'); return false; }
  const cat = st.catNew ? catByName(st.catNew, true).id : st.cat;
  const t = normTask({ id: uid(), title: st.title, cat, prio: st.prio, start: st.date, due: st.due, at: st.at, dur: st.dur, rrule: st.rrule, created: Date.now() });
  markReal();
  if (cat && cat !== S.set.lastCat){ S.set.lastCat = cat; saveSet(); }
  saveTask(t);
  const here = t.rrule ? PL.occurrences(t, S.sel, S.sel).length > 0 : activeOn(t, S.sel);
  if (st.any || !here){
    const where = t.rrule ? PL.describeRrule(t.rrule, t.start) : dateWord(t.start);
    toast(`추가했어요: ${where}${t.at ? ' ' + t.at : ''} ${t.title}`, here ? '' : '그날 보기', here ? null : () => select(t.start, false, false));
  }
  return true;
}
// '자세히'를 누르면 빠른 추가 칸에서 읽은 값을 가지고 할 일 창으로
function quickPre(raw){
  const st = quickState(raw);
  return { title: st.title, start: st.date, due: st.due, cat: st.cat, catNew: st.catNew, prio: st.prio, at: st.at, dur: st.dur, rrule: st.rrule };
}
function toggleDone(id){
  if (isOcc(id)){                              // 반복 회차: 그 날짜만 완료/취소
    const m = masterOf(id), d = occDate(id);
    if (!m) return;
    if (m.doneOn[d]) delete m.doneOn[d]; else m.doneOn[d] = true;
    saveTask(m);
    render(true);
    if (m.doneOn[d]) toast(`‘${m.title}’ ${md(d)} 완료!`, '되돌리기', () => toggleDone(id));
    return;
  }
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
  if (isOcc(id)) return;                      // 반복 회차는 단계·진척도·날짜 이동이 없다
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
  if (isOcc(id)) return;                      // 반복 회차는 단계·진척도·날짜 이동이 없다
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
  if (isOcc(id)) return;                      // 반복 회차는 단계·진척도·날짜 이동이 없다
  const t = findTask(id);
  if (!t || !t.steps[i]) return;
  t.steps.splice(i, 1);
  saveTask(t);
  render(true);
}
function setProgress(id, v){
  if (isOcc(id)) return;                      // 반복 회차는 단계·진척도·날짜 이동이 없다
  const t = findTask(id);
  if (!t) return;
  t.progress = clamp(v, 0, 100);
  if (t.progress >= 100 && !t.done){ t.done = true; t.doneAt = S.today; toast('진척도 100%라 완료로 표시했어요.'); }
  else if (t.progress < 100 && t.done){ t.done = false; t.doneAt = null; }
  saveTask(t);
  render(true);
}
function shiftTask(id, startK, dueK, msg){
  if (isOcc(id)) return;                      // 반복 회차는 단계·진척도·날짜 이동이 없다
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
  const t = isOcc(id) ? masterOf(id) : findTask(id);   // 반복 회차에서 지우면 반복 전체(마스터)를 지운다
  if (!t) return;
  const copy = clone(t);
  removeTask(t);
  if (S.open === id || (S.open && isOcc(S.open) && !masterOf(S.open))) S.open = null;
  render(true);
  toast(t.rrule ? `반복 할 일 ‘${t.title}’을 모두 삭제했어요.` : `‘${t.title}’ 삭제했어요.`, '되돌리기', () => {
    const r = normTask(copy);
    if (r.sample){ if (S.sample) S.smp.tasks.push(r); } else saveTask(r);
    render(true);
  });
}
// 반복 할 일의 한 회차만 건너뛰기 (그 날짜를 skip에 적는다)
function skipOcc(id){
  const m = masterOf(id), d = occDate(id);
  if (!m || !isOcc(id)) return;
  m.skip[d] = true;
  delete m.doneOn[d];
  saveTask(m);
  if (S.open === id) S.open = null;
  render(true);
  toast(`${mdw(d)} 한 번만 건너뛰었어요.`, '되돌리기', () => { delete m.skip[d]; saveTask(m); render(true); });
}
// Inbox → 날짜를 정해 달력으로 올린다
function scheduleInbox(id, d){
  const t = findTask(id);
  if (!t || !t.inbox || !isK(d)) return;
  t.inbox = false; t.start = t.due = d;
  saveTask(t);
  render(true);
  toast(`${dateWord(d)}(${md(d)})로 옮겼어요: ${t.title}`, '그날 보기', () => { closeInbox(); S.open = t.id; select(d, true, true); });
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
    mk({ id: 's2', title: '온라인 강의 3강 듣기', cat: 'study', prio: 'm', start: a(-1), due: a(2), progress: 35, at: '14:00', dur: 90,
      logs: { [a(-1)]: '1강을 듣고 요점을 노트에 정리했다.' }, hist: { [a(-1)]: 35 } }),
    mk({ id: 's3', title: '주 3회 운동하기', cat: 'health', start: ws, due: addK(ws, 6), steps: st(['1회차', '2회차', '3회차'], 1), hist: { [a(-1)]: 33 } }),
    mk({ id: 's4', title: '거래처 자료 정리', cat: 'work', prio: 'm', start: a(-5), due: a(-1), progress: 70, hist: { [a(-4)]: 40, [a(-1)]: 70 } }),
    mk({ id: 's5', title: '책 한 권 읽기', cat: 'life', prio: 'l', start: a(3), due: a(13) }),
    mk({ id: 's6', title: '사진 백업하기', cat: 'life', start: a(-3), due: a(-2), done: true, doneAt: a(-2), hist: { [a(-2)]: 100 } }),
    mk({ id: 's7', title: '회의 자료 준비', cat: 'work', start: a(-1), due: a(-1), done: true, doneAt: a(-1), hist: { [a(-1)]: 100 } }),
    mk({ id: 's8', title: '회의록 공유', cat: 'work', start: T, due: T }),
    // 시간을 정한 할 일 (하루 화면의 시간표에 놓인다), 반복 할 일, Inbox
    mk({ id: 's9', title: '팀 회의', cat: 'work', prio: 'm', start: T, due: T, at: '10:00', dur: 60 }),
    mk({ id: 's10', title: '치과 예약', cat: 'health', start: T, due: T, at: '17:30', dur: 45 }),
    mk({ id: 's11', title: '저녁 약속', cat: 'life', start: T, due: T, at: '19:00', dur: 120 }),
    mk({ id: 's12', title: '주간 정리', cat: 'life', start: a(-14), due: a(-14), rrule: PL.buildRrule({ freq: 'WEEKLY', byday: [wdOf(T)] }), doneOn: { [a(-14)]: true, [a(-7)]: true } }),
    mk({ id: 's13', title: '여권 사진 찍기', cat: 'life', start: T, due: T, inbox: true })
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
/* ---------- 표지 그림: 달마다 바뀌는 계절 그림 (viewBox 0 0 860 172) ----------
   PC: 그림 전체를 표지 오른쪽 아래에 붙인다 (xMaxYMax meet, 왼쪽 18%는 흐리게 사라짐).
   휴대폰: 아래쪽(y 104~172)만 표지 맨 아래에 얇은 띠로 깐다. 그래서 해·달·연 같은 주인공은 낮게 둔다.
   글자·단추가 지나가는 자리(오른쪽 위)에는 표지색보다 어두운 색(--k1~3)만 쓴다.
   밝은 색은 y>118 이거나, x<480 이거나, x<610 이면서 y>70 인 곳에만 둔다 (OK 함수와 같은 규칙). */
const COVER_ART = (() => {   // 달 번호 → 그 달 그림(SVG 조각)을 만드는 함수. 보는 달이 바뀔 때만 만든다
  const n1 = v => +(+v).toFixed(1);
  const V = n => `var(--${n})`;
  const OK = (x, y) => y > 118 || x < 480 || (x < 610 && y > 70);
  const circ = (x, y, r, f, o) => `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r)}" fill="${f}"${o ? ` opacity="${o}"` : ''}/>`;
  const path = (d, f, o) => `<path fill="${f}"${o ? ` opacity="${o}"` : ''} d="${d}"/>`;
  const line = (d, s, w, o) => `<path fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${o ? ` opacity="${o}"` : ''} d="${d}"/>`;
  const ell = (x, y, rx, ry, a, f, o) => `<ellipse cx="${n1(x)}" cy="${n1(y)}" rx="${n1(rx)}" ry="${n1(ry)}"${a ? ` transform="rotate(${a} ${n1(x)} ${n1(y)})"` : ''} fill="${f}"${o ? ` opacity="${o}"` : ''}/>`;
  const rect = (x, y, w, h, f, o) => `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" fill="${f}"${o ? ` opacity="${o}"` : ''}/>`;
  const dots = (list, f, o) => list.map(([x, y, r]) => circ(x, y, r, f, o)).join('');
  const pal = n => [V(n + '3'), V(n), V(n + '2')];   // 그늘·바탕·빛
  // 3겹 무더기: 아래로 비치는 그늘 → 바탕 → 위쪽 빛. 항목마다 [x, y, r, 색 이름?]
  const bloom = (list, base, pick = () => true) => {
    const p = c => pal(c[3] || base);
    return list.map(c => circ(c[0] + c[2] * .14, c[1] + c[2] * .26, c[2] * .92, p(c)[0])).join('')
      + list.map(c => circ(c[0], c[1], c[2], p(c)[1])).join('')
      + list.filter(pick).map(c => circ(c[0] - c[2] * .23, c[1] - c[2] * .27, c[2] * .58, p(c)[2])).join('');
  };
  const at = (x, y, s, list) => list.map(([dx, dy, r, c]) => [x + dx * s, y + dy * s, r * s, c]);
  const wave = (y, a, step, x0 = 0, x1 = 860) => { let d = `M${x0} 172V${y}Q${x0 + step / 2} ${y - a} ${x0 + step} ${y}`; for (let x = x0 + step * 2; x <= x1 + step; x += step) d += `T${x} ${y}`; return d + 'V172Z'; };
  // 소나무(눈 쌓인)
  const PINE = '<path d="M0-60 11-41H5L17-24H8.5L21-6H2.6V0h-5.2V-6H-21L-8.5-24H-17L-5-41H-11Z"/>';
  const SNOW = '<path d="M-11-41q5.5-3 11-1.6 5.5-1.4 11 1.6M-17-24q8.5-3.4 17-1.8 8.5-1.6 17 1.8M-21-6q10.5-3.6 21-2 10.5-1.6 21 2" fill="none" stroke-width="2.4" stroke-linecap="round"/>';
  const pine = ([x, s]) => `<g transform="translate(${x} 172) scale(${s})"><g fill="var(--k3)">${PINE}</g><g stroke="var(--w2)">${SNOW}</g></g>`;
  // 가지 셋으로 갈라지는 줄기 (벚나무·단풍나무)
  const trunk = (x, base, s) => { const P = (dx, dy) => `${n1(x + dx * s)} ${n1(base + dy * s)}`;
    return path(`M${P(-4, 0)}L${P(-2, -40)}L${P(-24, -58)}L${P(-19, -62)}L${P(0, -47)}L${P(1, -68)}L${P(6, -68)}L${P(6, -47)}L${P(23, -63)}L${P(27, -59)}L${P(5, -38)}L${P(4, 0)}Z`, V('k3')); };
  const CROWN = [[-46, -62, 22], [-26, -78, 26], [0, -86, 30], [26, -80, 27], [46, -64, 22], [-20, -56, 22], [18, -56, 24], [0, -66, 26]];
  const cherry = (x, base, s) => trunk(x, base, s) + bloom(at(x, base, s, CROWN), 'pink', c => c[1] < base - 62 * s);
  const maple = (x, base, s) => trunk(x, base, s) + bloom(at(x, base, s, CROWN.map((c, i) => [...c, ['red', 'orange', 'red', 'gold', 'red', 'orange', 'red', 'red'][i]])), 'red', c => c[1] < base - 62 * s);
  // 꽃잎 한 장, 다섯 잎 꽃, 해바라기, 국화, 수국 송이
  const petal = (c, o) => ([x, y, a]) => ell(x, y, 3.4, 1.8, a, V(c), o);
  const flower5 = (x, y, r, pc, cc) => [0, 1, 2, 3, 4].map(i => { const a = (i * 72 - 90) * Math.PI / 180; return circ(x + Math.cos(a) * r * .52, y + Math.sin(a) * r * .52, r * .5, pc); }).join('') + circ(x, y, r * .28, cc);
  const ray = (x, y, r, n, d, rx, ry, f) => Array.from({ length: n }, (_, i) => `<ellipse cx="${n1(x)}" cy="${n1(y - r * d)}" rx="${n1(r * rx)}" ry="${n1(r * ry)}" transform="rotate(${n1(i * 360 / n)} ${n1(x)} ${n1(y)})" fill="${f}"/>`).join('');
  const sunflower = (x, y, r) => ray(x, y, r, 12, .72, .2, .42, V('gold')) + circ(x, y, r * .5, V('brown')) + circ(x - r * .12, y - r * .12, r * .2, V('orange'), .55);
  const mum = (x, y, r, c, c2) => ray(x, y, r, 14, .52, .2, .48, V(c)) + circ(x, y, r * .36, V(c2));
  const hydr = (x, y, r, c) => { const [sh, b, hi] = pal(c);
    return circ(x + r * .1, y + r * .22, r * .95, sh) + circ(x, y, r, b) + Array.from({ length: 7 }, (_, i) => { const a = i * 51.4 * Math.PI / 180; return circ(x + Math.cos(a) * r * .56, y + Math.sin(a) * r * .56, r * .22, hi); }).join('') + circ(x, y, r * .22, hi); };
  const hydrBush = ([x, b, s, c]) => [[-22, -6, 12, 6, -20], [22, -6, 12, 6, 20], [-12, -2, 12, 6, -40], [12, -2, 12, 6, 40], [0, 0, 14, 6, 0]].map(([dx, dy, rx, ry, a]) => ell(x + dx * s, b + dy * s, rx * s, ry * s, a, V('leaf3'))).join('')
    + [[-14, -22, 13], [12, -24, 14], [0, -36, 13]].map(([dx, dy, r]) => hydr(x + dx * s, b + dy * s, r * s, c)).join('');
  // 단풍잎, 은행잎
  const mleaf = ([x, y, s, a, c]) => `<path fill="${V(c)}" transform="translate(${n1(x)} ${n1(y)}) rotate(${a}) scale(${s})" d="M0-7 1.6-2.6 6-3.8 3.4-.4 5.6 2.8 1.2 2.2 0 6-1.2 2.2-5.6 2.8-3.4-.4-6-3.8-1.6-2.6Z"/>`;
  const gleaf = ([x, y, s, a, c]) => `<path fill="${V(c || 'gold')}" transform="translate(${n1(x)} ${n1(y)}) rotate(${a}) scale(${s})" d="M-.6 6H.6V1.2C4 1 7-3 6-6Q3-7.5 0-5.5Q-3-7.5-6-6C-7-3-4 1-.6 1.2Z"/>`;
  // 억새 한 무더기: 한 뿌리에서 갈라진 줄기 끝에 바람에 누운 은빛 이삭
  const clump = ([x, h, lean]) => [[-14, .82], [-6, 1], [3, .92], [11, .78], [18, .64]].map(([dx, f]) => {
    const tx = n1(x + dx + lean * f), ty = n1(172 - h * f);
    return `<path d="M${n1(x + dx * .25)} 172Q${n1(x + dx * .55)} ${n1(172 - h * f * .55)} ${tx} ${ty}" fill="none" stroke="var(--k3)" stroke-width="1.6"/>`
      + `<path d="M${tx} ${ty}c4-3 12-2 17 5-6-1-12-2-17-5Zm1 2c3 0 9 1 12 6-5-1-9-3-12-6Z" fill="var(--w2)" opacity=".85"/>`;
  }).join('');
  // 구름: 밝은 구름(아래 그늘), 먹구름(어두운 색)
  const cloud = (list, base, shade, o) => list.map(([x, y, r]) => circ(x, y + r * .22, r, shade, o)).join('') + list.map(([x, y, r]) => circ(x, y, r, base, o)).join('');
  const bird = (x, y, s = 1) => `M${x} ${y}q${5 * s}-${5 * s} ${10 * s} 0 ${5 * s}-${5 * s} ${10 * s} 0`;
  const butterfly = (x, y, c) => ell(x - 3.2, y - 2, 3.6, 2.4, -30, V(c)) + ell(x + 3.2, y - 2, 3.6, 2.4, 30, V(c)) + ell(x - 2.4, y + 1.8, 2.2, 1.6, 20, V(c)) + ell(x + 2.4, y + 1.8, 2.2, 1.6, -20, V(c)) + line(`M${x} ${y - 3}V${y + 3}`, V('k3'), 1.2);
  // 집: 몸채 + 지붕 + 지붕에 쌓인 눈 + 불 켜진 창
  const house = ([x, w, h, roof]) => { const t = 172 - h, m = x + w / 2;
    return path(`M${x} 172V${t}H${x + w}V172Z`, V('k3')) + path(`M${x - 4} ${t + 1}L${m} ${t - roof}L${x + w + 4} ${t + 1}Z`, V('k2'))
      + path(`M${x - 5} ${t + 1.5}L${m} ${t - roof - 2}L${x + w + 5} ${t + 1.5}L${x + w + 1} ${t + 3}L${m} ${t - roof + 3.5}L${x - 1} ${t + 3}Z`, V('w2'))
      + rect(x + w * .2, t + h * .34, w * .2, h * .3, V('sun')) + (w > 44 ? rect(x + w * .58, t + h * .34, w * .2, h * .3, V('sun'), .75) : ''); };
  // 정해진 규칙으로 흩뿌리기 (같은 결과가 나오도록 난수 대신 나머지 연산)
  const scatter = (n, f) => Array.from({ length: n }, (_, i) => f(i)).filter(Boolean);
  return {
    // 1월: 첫 해돋이 — 눈 덮인 산골짜기 사이로 해가 오르고, 소나무에 눈이 쌓였다
    1: () => circ(318, 140, 80, V('w1'), .16) + circ(318, 140, 50, V('sun'), .2) + circ(318, 140, 26, V('sun'))
      + path('M0 172V146L58 116 96 128 168 64 218 102 262 90Q318 190 374 96L440 56 506 102 560 88 628 120 700 100 776 124 860 110V172Z', V('k1'))
      + path('M147.7 82 168 64 191.7 82 183 79 176 86 169 80 160 86 154 80ZM407 76 440 56 469 76 459 73 450 81 441 74 430 81 418 74ZM232 98 262 90 269.2 98 264 96 258 101 251 96 243 100ZM529 96 560 88 577 96 570 94 563 99 556 94 546 98 538 95Z', V('w2'))
      + path('M0 172V154Q110 140 220 152Q290 160 318 158Q350 156 440 150Q560 140 680 152T860 144V172Z', V('k2'))
      + [[36, .58], [70, .44], [204, .5], [420, .5], [520, 1.12], [560, .8], [628, .7], [668, .6], [722, .72], [790, .66], [838, .54]].map(pine).join('')
      + dots([[130, 40, 1.6], [210, 28, 2], [250, 14, 1.5], [300, 40, 1.8], [380, 22, 2.2], [470, 30, 1.6], [150, 18, 1.4], [96, 70, 1.4], [452, 62, 1.3], [60, 30, 1.6]], V('w2')),
    // 2월: 매화와 잔설 — 구불구불한 매화 가지에 흰 꽃이 피고, 눈 덮인 돌담과 녹다 만 눈
    2: () => dots([[120, 30, 1.6], [170, 58, 1.3], [236, 20, 1.8], [300, 46, 1.4], [352, 24, 1.6], [410, 52, 1.3], [452, 30, 1.5], [80, 64, 1.4], [200, 76, 1.2], [470, 70, 1.2]], V('w2'))
      + path('M0 172V134Q140 114 300 128T600 122Q730 122 860 128V172Z', V('k1'))
      + line('M96 127Q150 117 206 125', V('w2'), 3) + line('M680 126Q730 120 780 125', V('w2'), 2.6)
      + path('M592 172V148Q606 141 622 144T656 142T690 144T724 141T758 144T792 142T826 144T860 142V172Z', V('k3'))
      + [[600, 151, 20], [624, 150, 24], [652, 151, 18], [674, 150, 24], [702, 151, 20], [726, 150, 22], [752, 151, 20], [776, 150, 24], [804, 151, 20], [828, 150, 24], [612, 162, 22], [638, 163, 26], [668, 162, 20], [692, 163, 24], [720, 162, 22], [746, 163, 24], [774, 162, 22], [800, 163, 24], [828, 162, 26]].map(([x, y, w]) => `<rect x="${x}" y="${y}" width="${w}" height="8" rx="3.5" fill="var(--k2)"/>`).join('')
      + path('M590 149Q606 139 622 142T656 140T690 142T724 139T758 142T792 140T826 142T862 140V145Q826 148 792 146T724 147T656 146T590 152Z', V('w2'))
      + path('M0 172V156Q200 146 420 156Q520 161 600 157V172Z', V('k2'))
      + [[70, 161, 26, 2.8], [190, 158, 34, 3.2], [330, 163, 22, 2.4], [470, 160, 30, 3]].map(([x, y, rx, ry]) => ell(x, y, rx, ry, 0, V('w2'), .9)).join('')
      + '<g transform="translate(0 10)">'
      + line('M228 172C224 158 236 150 230 138C226 128 238 120 252 118', V('k3'), 7)
      + line('M252 118C282 114 300 106 330 108C356 110 380 100 410 102C430 103 446 96 462 92', V('k3'), 4)
      + line('M234 136C210 130 190 120 168 122C150 124 132 116 116 108', V('k3'), 4)
      + line('M252 118C258 104 254 92 262 80C268 70 266 62 272 54', V('k3'), 3)
      + line('M330 108L338 96M380 102L392 112M410 102L418 90M190 122L184 110M150 122L146 132M262 86L280 80M300 108L306 120', V('k3'), 2)
      + [[282, 112, 6], [306, 106, 5.5], [330, 108, 6.5], [352, 108, 5], [372, 102, 6], [396, 101, 5.5], [420, 100, 6], [444, 96, 5], [462, 92, 5.5], [338, 96, 4.5], [392, 112, 4.5], [418, 90, 4.5], [212, 128, 5.5], [190, 122, 6], [168, 122, 5.5], [146, 118, 5], [126, 112, 5], [184, 110, 4.5], [146, 132, 4.5], [258, 100, 5], [262, 82, 5.5], [272, 62, 5], [280, 80, 4.5], [240, 124, 5], [306, 120, 4.5]]
        .map(([x, y, r], i) => i % 4 === 1 ? flower5(x, y, r, V('pink2'), V('pink3')) : flower5(x, y, r, V('plum'), V('gold'))).join('')
      + dots([[316, 100, 2], [366, 96, 2], [430, 92, 2], [200, 116, 2], [158, 128, 2], [268, 72, 2], [452, 100, 2]], V('pink3'))
      + '</g>'
      + [[500, 96, 20], [540, 124, -30], [470, 140, 40], [600, 132, 10], [380, 150, -20]].map(petal('plum')).join(''),
    // 3월: 진달래 언덕 — 겹겹이 언덕마다 진달래가 피고, 나비가 난다
    3: () => line(bird(376, 44) + bird(398, 56, .8) + bird(356, 58, .8), V('k3'), 2.2)
      + cloud([[150, 48, 14], [168, 40, 18], [190, 46, 14]], V('w2'), V('w1'), .35) + cloud([[300, 30, 10], [314, 24, 13], [330, 30, 10]], V('w2'), V('w1'), .35)
      + path('M0 172V124Q130 98 280 114T560 108Q700 98 860 112V172Z', V('k1'))
      + [[[90, 122, 7], [104, 118, 8], [120, 122, 6]], [[210, 116, 7], [226, 112, 8], [242, 117, 6]], [[360, 120, 6], [374, 116, 7]], [[470, 116, 6], [486, 113, 7], [500, 117, 6]], [[660, 130, 6], [676, 127, 7], [692, 131, 6]], [[790, 129, 6], [806, 127, 7], [822, 130, 6]]].map(g => bloom(g, 'azalea', (c, i) => i === 1)).join('')
      + path('M0 172V144Q120 128 260 140T540 138Q700 126 860 142V172Z', V('k2'))
      + [[60, 146, 1], [170, 138, 1.2], [300, 142, 1.1], [430, 136, 1.3], [560, 140, 1.1], [700, 138, 1], [830, 142, 1]].map(([x, y, s]) => bloom(at(x, y, s, [[-14, 2, 8], [-5, -5, 10], [6, -4, 9], [14, 3, 7], [0, 4, 8]]), 'azalea', (c, i) => i % 2 === 1)).join('')
      + path('M0 172V160Q200 150 430 160T860 158V172Z', V('k3'))
      + [[120, 164, 1.5], [380, 162, 1.6], [620, 166, 1.4], [800, 164, 1.2]].map(([x, y, s]) => bloom(at(x, y, s, [[-14, 2, 8], [-5, -5, 10], [6, -4, 9], [14, 3, 7], [0, 4, 8]]), 'azalea', (c, i) => i % 2 === 1)).join('')
      + butterfly(330, 116, 'gold') + butterfly(520, 128, 'w2'),
    // 4월: 벚꽃 언덕 — 큰 벚나무 아래로 꽃잎이 흩날리고, 언덕 너머로 벚꽃 길이 이어진다
    4: () => path('M0 172V130Q120 108 260 120T520 116Q620 104 720 118T860 112V172Z', V('k1'))
      + bloom([[596, 150, 13], [622, 142, 17], [652, 146, 16], [682, 140, 18], [712, 145, 16], [742, 139, 18], [772, 145, 16], [802, 140, 18], [832, 146, 16], [860, 141, 17]], 'pink', (c, i) => i % 2 === 1)
      + path('M609 172V158h3v14ZM667 172V156h3v16ZM727 172V156h3v16ZM787 172V156h3v16ZM845 172V158h3v14Z', V('k3'))
      + cherry(460, 160, .55)
      + path('M0 172V154Q160 140 330 152T660 150Q760 144 860 152V172Z', V('k2'))
      + cherry(120, 172, .72) + cherry(262, 172, .9)
      + [[330, 62, 30], [372, 90, -20], [408, 40, 50], [452, 76, 10], [466, 50, -35], [476, 24, 25], [296, 104, -10], [420, 150, 40], [600, 128, -30], [680, 162, 15], [770, 128, 60], [220, 30, 20], [110, 54, -40], [560, 120, 70], [540, 96, 15], [380, 140, -50]].map(petal('pink')).join(''),
    // 5월: 신록과 연 — 초록 들판 위로 방패연이 낮게 날고, 연줄 끝에 아이가 서 있다
    5: () => cloud([[110, 44, 13], [128, 36, 17], [148, 42, 13]], V('w2'), V('w1'), .5) + cloud([[300, 26, 10], [316, 20, 13], [332, 26, 10]], V('w2'), V('w1'), .5)
      + path('M0 172V128Q150 112 320 122T640 118Q760 118 860 124V172Z', V('k1'))
      + path('M0 172V138Q140 122 300 132T620 130Q740 124 860 132V172Z', V('leaf3'))
      + [[150, 150, .9], [232, 152, 1.25], [520, 140, .7], [790, 150, .45]].map(([x, b, s]) => line(`M${x} ${b}V${n1(b - 30 * s)}`, V('k3'), n1(3 * s)) + bloom(at(x, b, s, [[-16, -36, 14], [0, -46, 18], [16, -36, 14], [-8, -28, 12], [10, -28, 12]]), 'leaf', (c, i) => i < 3)).join('')
      + path('M0 172V150Q200 138 430 148T860 146V172Z', V('leaf'))
      + line('M0 160Q200 150 430 158T860 156', V('leaf3'), 2, .5) + line('M0 168Q200 160 430 166T860 165', V('leaf3'), 2, .5)
      + line('M416 124Q350 150 246 150', V('k3'), 1, .8)
      + circ(240, 141, 3.2, V('k3')) + path('M236 156L238 145H243L245 156Z', V('k3')) + line('M242 147L248 143', V('k3'), 1.6)
      + '<g transform="translate(420 110) rotate(-12)">' + rect(-12, -15, 24, 30, V('w2')) + rect(-12, -15, 24, 7, V('red')) + circ(0, 2, 5.5, V('cover')) + line('M-12 -15L12 15M12 -15L-12 15M0 -15V15', V('k3'), .8, .45) + '</g>',
    // 6월: 수국과 장맛비 — 먹구름에서 비가 내리고, 보라·분홍 수국이 탐스럽다
    6: () => cloud([[150, 10, 20], [180, 0, 26], [214, 8, 20]], V('k1'), V('k2')) + cloud([[420, 14, 22], [456, 4, 28], [494, 12, 22], [530, 6, 20]], V('k1'), V('k2')) + cloud([[700, 10, 22], [736, 0, 28], [772, 10, 22], [808, 4, 20], [846, 12, 22]], V('k1'), V('k2'))
      + line(scatter(90, i => { const x = (i * 97 + 31) % 860, y = 34 + (i * 53 + 17) % 126; return OK(x, y) && OK(x - 4, y + 13) ? `M${x} ${y}L${x - 4} ${y + 13}` : ''; }).join(''), V('w1'), 1.6, .6)
      + path('M0 172V132Q160 118 330 128T660 124Q770 122 860 130V172Z', V('k1'))
      + path('M0 172V152Q220 142 440 152T860 150V172Z', V('k2'))
      + ell(600, 166, 44, 4.5, 0, V('w1'), .35) + `<ellipse cx="590" cy="166" rx="10" ry="1.8" fill="none" stroke="var(--w2)" stroke-width="1" opacity=".7"/><ellipse cx="616" cy="165" rx="6" ry="1.2" fill="none" stroke="var(--w2)" stroke-width="1" opacity=".7"/>`
      + [[120, 160, .8, 'violet'], [330, 158, 1.3, 'violet'], [470, 162, .9, 'pink'], [700, 164, .9, 'violet'], [820, 166, .75, 'pink']].map(hydrBush).join(''),
    // 7월: 바다와 파도 — 수평선에 돛단배, 바위 위 등대가 빛을 비추고, 파도가 말려 온다
    7: () => cloud([[130, 46, 12], [148, 38, 16], [168, 44, 12]], V('w2'), V('w1'), .45) + cloud([[372, 28, 10], [388, 22, 13], [404, 28, 10]], V('w2'), V('w1'), .45)
      + line(bird(290, 52) + bird(316, 66, .8) + bird(268, 70, .8), V('k3'), 2)
      + path('M0 172V121H860V172Z', V('k1')) + line('M0 121.5H860', V('w1'), 1.2, .5)
      + path('M240 121H266L261 126H245Z', V('k3')) + path('M254 120V97L270 118Z', V('w2')) + path('M251 119L240 106V119Z', V('w2'), .85)
      + line('M60 132h14M120 140h10M180 130h12M300 136h16M350 144h10M520 134h12M580 142h10M660 132h14M720 140h10M790 134h12', V('w2'), 1.6, .6)
      + path('M415 72L332 56V90Z', V('sun'), .22)
      + path('M360 172Q368 148 392 140Q418 130 446 136Q474 142 492 172Z', V('k3'))
      + path('M406 138L412 78H432L438 138Z', V('w2'))
      + path('M411.4 84H432.6L433.6 94H410.4ZM409.4 104H434.6L435.6 114H408.4ZM407.4 124H436.6L437.6 134H406.4ZM409 66L422 56L435 66Z', V('red'))
      + path('M412 78V66H432V78Z', V('k3')) + rect(415, 68.5, 14, 7, V('sun'))
      + path(wave(146, 7, 40), V('k2'))
      + line([20, 100, 180, 260, 340, 420, 500].map(x => `M${x - 8} 144q8-5 16 0`).join(''), V('w2'), 1.8, .8)
      + path('M560 172Q596 150 646 140Q700 130 732 144Q750 152 738 161Q728 167 717 159Q724 151 713 147Q690 140 668 151Q632 168 622 172Z', V('k2'))
      + line('M646 140Q700 129 733 145Q746 153 737 160', V('w2'), 2.6) + dots([[744, 138, 2], [754, 146, 1.6], [740, 130, 1.4], [760, 136, 1.2]], V('w2'))
      + path(wave(161, 5, 30), V('k3')),
    // 8월: 해바라기와 뭉게구름 — 커다란 뭉게구름 아래 해바라기 밭이 펼쳐진다
    8: () => cloud([[240, 80, 24], [280, 62, 30], [330, 50, 36], [380, 62, 30], [420, 78, 24], [300, 86, 22], [360, 88, 24]], V('w2'), V('w1'))
      + cloud([[540, 96, 10], [556, 88, 13], [574, 94, 10]], V('w2'), V('w1'))
      + path('M0 172V132Q150 120 320 128T640 126Q760 122 860 128V172Z', V('leaf3'))
      + scatter(15, i => { const x = 30 + i * 60 + (i % 3) * 6, y = 134 + (i % 2) * 3, r = 8 + (i % 3); return line(`M${x} ${y}V172`, V('leaf3'), 1.6) + sunflower(x, y, r); }).join('')
      + [[80, 150, 15], [210, 146, 17], [350, 150, 15], [490, 148, 16], [630, 152, 15], [770, 150, 17]].map(([x, y, r]) => line(`M${x} ${y + r}V172`, V('leaf3'), 2.6) + ell(x - 8, y + r + 6, 7, 3, -30, V('leaf3')) + ell(x + 8, y + r + 10, 7, 3, 30, V('leaf3')) + sunflower(x, y, r)).join('')
      + path('M0 172V163Q220 156 440 163T860 161V172Z', V('leaf3')),
    // 9월: 추석 — 언덕 위로 보름달이 크게 오르고, 억새 너머 한옥 창에 불이 켜졌다
    9: () => circ(300, 132, 62, V('w1'), .2) + circ(300, 132, 32, V('moon')) + circ(290, 122, 6, V('moon2')) + circ(311, 140, 4, V('moon2')) + circ(316, 117, 2.6, V('moon2'))
      + line(bird(380, 52) + bird(400, 64, .8) + bird(362, 66, .8), V('k3'), 2.2)
      + path('M0 172V136Q90 114 190 130Q250 142 300 146Q350 144 400 130Q480 112 560 128Q660 114 760 126Q820 118 860 124V172Z', V('k1'))
      + path('M0 172V156Q200 144 420 154T860 150V172Z', V('k2'))
      + path('M648 140Q668 149 692 148L716 134H764L788 148Q812 149 832 140Q826 154 806 155H674Q654 154 648 140ZM708 134Q712 129 719 130H761Q768 129 772 134ZM680 155h120v17H680Z', V('k3'))
      + rect(704, 159, 13, 9, V('sun')) + rect(728, 159, 13, 9, V('sun')) + rect(752, 159, 13, 9, V('sun'), .7)
      + [[52, 70, 6], [132, 84, 8], [206, 62, 5], [408, 58, 6], [476, 70, 8], [548, 54, 6], [624, 38, 4], [846, 40, 4]].map(clump).join(''),
    // 10월: 단풍 산 — 울긋불긋 물든 산자락, 산마루의 정자, 바람에 날리는 단풍잎
    10: () => path('M0 172V140L80 112 140 124 220 80 300 118 360 100 440 62 520 108 580 96 650 122 720 104 800 124 860 112V172Z', V('k1'))
      + path('M680 112Q690 116 700 115L708 106H732L740 115Q750 116 760 112Q756 120 746 120H694Q684 120 680 112ZM698 120h3v12h-3ZM739 120h3v12h-3ZM694 131h50v3h-50Z', V('k3'))
      + bloom([[80, 124, 'orange'], [150, 116, 'red'], [196, 98, 'gold'], [250, 104, 'red'], [330, 114, 'orange'], [390, 100, 'gold'], [430, 82, 'red'], [470, 96, 'orange'], [520, 112, 'gold'], [570, 108, 'red'], [650, 132, 'gold'], [700, 130, 'red'], [760, 130, 'orange'], [820, 131, 'red']].flatMap(([x, y, c]) => [[x - 6, y + 1, 6, c], [x, y - 3, 7, c], [x + 6, y + 1, 6, c]]), 'red', (c, i) => i % 3 === 1)
      + path('M0 172V148Q160 132 330 144T660 140Q760 134 860 144V172Z', V('k2'))
      + bloom(scatter(49, i => { const x = i * 18; return [x, 150 - 8 * Math.sin(x / 140) + (i * 7) % 6, 12 + (i * 5) % 5, ['red', 'orange', 'gold', 'red', 'orange', 'red', 'gold'][(i * 5) % 7]]; }), 'red', (c, i) => i % 2 === 0)
      + maple(300, 172, 1)
      + [[150, 40, 1, 20, 'red'], [220, 70, .9, -30, 'orange'], [372, 30, 1.1, 50, 'gold'], [410, 60, .8, -15, 'red'], [460, 34, .9, 35, 'orange'], [520, 96, .8, 10, 'gold'], [566, 128, .9, -40, 'red']].map(mleaf).join(''),
    // 11월: 낙엽길과 국화 — 노란 은행나무 길에 잎이 지고, 가로등 아래 국화 화분이 놓였다
    11: () => path('M0 172V134Q150 118 320 128T640 126Q760 120 860 128V172Z', V('k1'))
      + [[100, 160, .62], [190, 162, .8], [300, 164, .95], [410, 162, .85], [500, 160, .62]].map(([x, b, s]) => line(`M${x} ${b}V${n1(b - 44 * s)}M${x} ${n1(b - 30 * s)}l${n1(-8 * s)} ${n1(-8 * s)}M${x} ${n1(b - 36 * s)}l${n1(7 * s)} ${n1(-7 * s)}`, V('k3'), n1(4 * s)) + bloom(at(x, b, s, [[0, -96, 20], [-16, -82, 20, 'orange'], [16, -82, 20], [-22, -64, 19], [22, -64, 19, 'orange'], [0, -70, 22], [-12, -48, 17], [13, -48, 17]]), 'gold', c => c[1] < b - 70 * s)).join('')
      + path('M0 172V152Q220 146 440 152T860 150V172Z', V('k2'))
      + path('M0 172V162Q220 158 440 163T860 161V172Z', V('k3'))
      + scatter(34, i => ell((i * 67 + 13) % 860, 152 + (i * 29) % 18, 3, 1.6, (i * 47) % 180, V(['gold', 'orange', 'gold2'][i % 3]))).join('')
      + line('M560 172V100', V('k3'), 2.6) + path('M553 101H567L564 95H556Z', V('k3')) + circ(560, 104, 13, V('sun'), .22) + circ(560, 103, 3.2, V('sun'))
      + [[640, 'gold', 'gold3'], [710, 'w2', 'gold2'], [780, 'orange', 'gold2'], [846, 'gold', 'orange']].map(([c, f, f2]) => path(`M${c - 12} 156H${c + 12}L${c + 9} 172H${c - 9}Z`, V('k3')) + mum(c - 10, 151, 7, f, f2) + mum(c + 10, 151, 7, f, f2) + mum(c, 145, 10, f, f2)).join('')
      + [[140, 40, 1.2, 20], [210, 64, 1.1, -30], [300, 30, 1.2, 40], [380, 52, 1.1, -20], [450, 36, 1.2, 30], [520, 96, 1, 10], [600, 140, 1.1, -35], [700, 128, 1, 20]].map(gleaf).join(''),
    // 12월: 눈 내리는 밤 — 초승달과 눈송이, 눈 쌓인 지붕 아래 창마다 불이 켜지고, 눈사람과 트리
    12: () => circ(130, 40, 16, V('moon')) + circ(138, 35, 14, V('cover'))
      + dots([[200, 24, 1.4], [260, 44, 1.2], [330, 20, 1.6], [400, 40, 1.3], [450, 18, 1.4], [90, 70, 1.2]], V('w2'))
      + dots(scatter(46, i => { const x = (i * 89 + 23) % 860, y = 20 + (i * 41) % 140, r = 1.2 + (i % 3) * .5; return OK(x - r, y - r) && OK(x + r, y - r) ? [x, y, r] : null; }), V('w2'), .9)
      + path('M0 172V136Q140 120 300 130T620 128Q740 126 860 132V172Z', V('k1'))
      + line('M90 129Q140 121 196 127', V('w2'), 2.6) + line('M420 131Q470 125 530 130', V('w2'), 2.4)
      + [[30, 40, 26, 16], [86, 50, 34, 20], [150, 38, 22, 14], [200, 54, 40, 22], [488, 40, 24, 14], [620, 44, 26, 14], [680, 52, 30, 16], [750, 44, 26, 14], [810, 50, 30, 16]].map(house).join('')
      + path('M300 172V142H410V172Z', V('k3'))
      + path('M272 134Q292 143 316 142L338 124H372L394 142Q418 143 438 134Q432 148 412 149H298Q278 148 272 134Z', V('k2'))
      + path('M270 133Q292 141 316 140L338 121H372L394 140Q418 141 440 133L438 136.5Q418 145 394 144L372 126H338L316 144Q292 145 272 137Z', V('w2'))
      + rect(316, 152, 16, 12, V('sun')) + rect(347, 152, 16, 12, V('sun')) + rect(378, 152, 16, 12, V('sun'), .75)
      + line('M324 152V164M316 158H332M355 152V164M347 158H363M386 152V164M378 158H394', V('k3'), 1, .55)
      + `<g transform="translate(470 172) scale(.95)"><g fill="var(--k3)">${PINE}</g></g>`
      + dots([[462, 140, 1.6], [478, 134, 1.6], [466, 128, 1.4], [474, 150, 1.6], [458, 156, 1.6], [482, 160, 1.6], [470, 122, 1.4], [462, 166, 1.4]], V('sun'))
      + path('M470 107l1.6 3.4 3.6.4-2.7 2.5.8 3.6-3.3-1.9-3.3 1.9.8-3.6-2.7-2.5 3.6-.4Z', V('gold'))
      + circ(540, 160, 11, V('w2')) + circ(540, 144, 7.5, V('w2')) + dots([[537.5, 142.5, 1], [542.5, 142.5, 1]], V('k3')) + path('M540 145l6 1.2-6 1.2Z', V('orange')) + rect(533, 149, 14, 3, V('red'))
      + path('M0 172V163Q220 157 440 163T860 161V172Z', V('k2')) + line('M0 163Q220 157 440 163T860 161', V('w2'), 2)
      + [[60, 167, 18, 3], [250, 166, 22, 3], [600, 168, 20, 3]].map(([x, y, rx, ry]) => ell(x, y, rx, ry, 0, V('w2'), .9)).join('')
  };
})();
// 표지 그림 켜기/끄기는 기기마다 따로다(휴대폰에서 꺼도 PC는 그대로). 그래서 함께 맞추는 설정 문서가 아니라 이 기기에만 적는다
const ART_LS = 'todo-planner-art';
let artMem = null;   // 기기 저장이 안 되는 곳(사생활 보호 창 등)에서는 지금 열린 동안만 기억
const artOn = () => { if (artMem !== null) return artMem; try { return localStorage.getItem(ART_LS) !== '0'; } catch (e) { return true; } };
function setArtOn(on){ artMem = on; try { if (on) localStorage.removeItem(ART_LS); else localStorage.setItem(ART_LS, '0'); } catch (e) {} }
// 표지 그림 넣기: 달이나 PC↔휴대폰이 바뀔 때만 새로 그린다
function renderCoverArt(m){
  const el = $('#cvart'); if (!el) return;
  const on = artOn() && !!COVER_ART[m], ph = isPhone(), key = on ? m + (ph ? 'p' : '') : '';
  $('.cover').classList.toggle('art', on);
  if (el.dataset.k === key) return;
  el.dataset.k = key;
  el.innerHTML = on ? `<svg viewBox="${ph ? '0 104 860 68' : '0 0 860 172'}" preserveAspectRatio="${ph ? 'xMidYMax slice' : 'xMaxYMax meet'}" focusable="false">${COVER_ART[m]()}</svg>` : '';
}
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
  // 표지 그림은 보고 있는 달을 따른다: 하루(휴대폰)는 고른 날, 월간은 보는 달, 주간은 그 주의 달, 루틴은 이번 달
  renderCoverArt(v === 'day' ? +S.sel.slice(5, 7) : v === 'month' ? +S.cursor.slice(5, 7) : v === 'week' ? weekLabel(weekStartOf(S.cursor)).m : +S.today.slice(5, 7));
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
      .sort((a, b) => (a.t.done - b.t.done) || (PRIO_ORDER[a.t.prio] - PRIO_ORDER[b.t.prio]) || (a.s < b.s ? -1 : a.s > b.s ? 1 : 0) || (gap(b.s, b.e) - gap(a.s, a.e)) || byTime(a.t, b.t));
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
      const d = addK(ws, i), hol = holiday(d), evs = evOn(d), lu = S.set.lunar ? PL.lunarOf(d) : null;
      const cls = [d.slice(0, 7) !== first.slice(0, 7) && 'out', d === S.today && 'today', d === S.sel && 'sel', dayCls(d)].filter(Boolean).join(' ');
      const n = ts.filter(t => activeOn(t, d)).length, lt = dayLight(d);
      h += `<button class="cell ${cls}" style="grid-column:${i + 2}" data-act="sel" data-d="${d}" aria-label="${ariaDay(d, n, hol, evs, lt)}"></button>`;
      h += `<div class="hd ${cls}" style="grid-column:${i + 2}"><span class="nrow"><span class="num">${+d.slice(8)}</span>${lu ? `<span class="lun${lu.d === 1 ? ' l1' : ''}">${PL.lunarLabel(lu)}</span>` : ''}${hol ? `<span class="hn">${esc(hol)}</span>` : ''}${noteDays.has(d) ? '<i class="dot"></i>' : ''}</span>${lt && lt.k !== 'n' ? `<i class="lamp ${lt.k}"></i>` : ''}`
        + evs.slice(0, 2).map(e => `<span class="tape" style="--tc:${evColor(e)}" title="${esc(e.title)}">${esc(e.title)}</span>`).join('')
        + (evs.length > 2 ? `<span class="tmore">+${evs.length - 2}</span>` : '') + `</div>`;
    }
    for (const sg of segs){
      if (sg.lane >= MAXL) continue;
      const t = sg.t, span = gap(sg.s, sg.e) + 1;
      const cls = ['bar', t.start < ws && 'cl', t.due > we && 'cr', t.done && 'done', stateOf(t) === 'late' && 'late', S.open === t.id && 'open'].filter(Boolean).join(' ');
      const tip = `${t.title} (${t.start === t.due ? md(t.start) : `${md(t.start)}–${md(t.due)}`}${t.at ? ` ${t.at}–${PL.endClock(t.at, t.dur)}` : ''}, ${t._m ? `${PL.describeRrule(t.rrule, t._ms)} 반복${t.done ? ', 완료' : ''}` : `진척도 ${pct(t)}%`})`;
      h += `<div class="${cls}" style="grid-column:${gap(ws, sg.s) + 2} / span ${span};grid-row:${sg.lane + 2};--cc:${catVar(catOf(t.cat))}" draggable="${compact || t._m ? 'false' : 'true'}" data-act="bar" data-id="${esc(t.id)}" data-s="${sg.s}" data-span="${span}" title="${esc(tip)}">${t.at && span === 1 && !compact ? `<span class="bt">${t.at}</span>` : ''}${esc(t.title)}</div>`;
    }
    for (let i = 0; i < 7; i++){
      const d = addK(ws, i);
      const hidden = segs.filter(sg => sg.lane >= MAXL && sg.s <= d && d <= sg.e).length;
      if (hidden) h += `<div class="more" style="grid-column:${i + 2};grid-row:${shown + 2}">+${hidden}</div>`;
    }
    h += `</div>`;
  }
  h += `<div class="key" aria-hidden="true"><span><i class="kb"></i>할 일 기간</span><span><i class="tape kt"></i>주요 날짜</span><span><i class="kh"></i>오늘</span>${S.set.lunar && PL.LUNAR_OK ? '<span><b class="klun">11.1</b>음력 날짜 (1일은 진하게)</span>' : ''}<span><i class="lamp g"></i><i class="lamp y"></i><i class="lamp r"></i>루틴 신호등(다 함, 일부, 못 함)</span><span>왼쪽 주 번호를 누르면 주간 플랜이 펼쳐져요</span></div>`;
  $board.innerHTML = `<div class="month" role="group" aria-label="${y}년 ${m}월 달력">${h}</div>`;
}
function ariaDay(d, n, hol, evs, lt){
  let s = `${+d.slice(5, 7)}월 ${+d.slice(8)}일 ${WD[wdOf(d)]}요일`;
  if (d === S.today) s += ', 오늘';
  if (hol) s += ', ' + hol;
  if (S.set.lunar && PL.lunarOf(d)) s += ', ' + PL.lunarText(PL.lunarOf(d));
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
  const wtAll = all.filter(t => t.start <= we && t.due >= ws)
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0) || (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || byTime(a, b));
  // 진척도·마감·지연 통계는 반복 회차를 빼고 센다 (회차는 했다/안 했다뿐이라 평균을 흐린다)
  const wt = wtAll.filter(t => !t._m);
  const reps = new Map();                               // 반복 할 일: 마스터마다 이번 주 회차를 한 줄에
  for (const t of wtAll) if (t._m){ if (!reps.has(t._m)) reps.set(t._m, []); reps.get(t._m).push(t); }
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
  tl += [...reps.values()].map(list => {
    const m = list[0], go = list.find(t => !t.done && t.start >= T) || list[list.length - 1], cv = catVar(catOf(m.cat));
    const segs = list.map(t => {
      const s = t.start < ws ? ws : t.start, e = t.due > we ? we : t.due, lab = `${m.title} ${mdw(t.start)}${t.at ? ' ' + t.at : ''} ${t.done ? '완료' : '할 차례'}`;
      return `<div class="tlb occ${t.done ? ' dn' : ''}${t.start < ws ? ' cl' : ''}${t.due > we ? ' cr' : ''}" style="grid-column:${gap(ws, s) + 2} / span ${gap(s, e) + 1};--cc:${cv}" role="img" aria-label="${esc(lab)}" title="${esc(lab)}">${t.done ? IC.check : ''}</div>`;
    }).join('');
    return `<div class="tlr rep">${days.map((_, i) => `<i class="tc" style="grid-column:${i + 2}"></i>`).join('')}${tcol >= 0 ? `<i class="tdy" style="grid-column:${tcol + 2}"></i>` : ''}`
      + `<button class="tln" data-act="topen" data-id="${esc(go.id)}" data-d="${go.start}"><span class="rp" aria-hidden="true">${IC.repeat}</span><span>${esc(m.title)}</span></button>${segs}</div>`;
  }).join('');
  if (!wtAll.length) tl += `<p class="empty">이번 주에 걸친 할 일이 없어요. 날짜를 눌러 할 일을 추가해 보세요.</p>`;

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
    const due = all.filter(t => !t._m && t.due >= a && t.due <= lim);
    const ok = due.filter(t => t.done && t.doneAt && t.doneAt <= t.due).length;
    const v = due.length ? Math.round(ok / due.length * 100) : null;
    return { v, label: md(a), tip: v === null ? `${md(a)}–${md(b)} 주: 마감 없음` : `${md(a)}–${md(b)} 주: 마감 ${due.length}개 중 ${ok}개를 기한 안에 (${v}%)` };
  });

  // ⑥ 공부 시간 (v3.7): 타이머로 루틴에 쌓인 시간 — 요일별(그날 루틴 목표의 합과 함께) + 루틴별
  const rsAll = routinesAll();
  const sDays = days.map(d => {
    const v = daySec(d), goal = rsAll.filter(r => r.mins && onDay(r, d)).reduce((a, r) => a + r.mins * 60, 0);
    return { d, v, goal, label: WD[wdOf(d)], today: d === T, tip: `${mdw(d)} 공부 ${PL.fmtStudy(v)}${goal ? `, 목표 ${PL.fmtStudy(goal)}` : ''}` };
  });
  const sTot = sDays.reduce((a, x) => a + x.v, 0), sGoal = sDays.some(x => x.goal);
  const sByR = rsAll.map(r => ({ r, v: days.reduce((a, d) => a + rStudy(r, d), 0) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
  const sTop = sByR.length ? sByR[0].v : 1;
  const sPast = days.filter(d => d <= T).length;                    // 평균을 낼 날 수: 이번 주는 오늘까지, 지난 주는 7일, 다음 주는 0
  const studySec = !rsAll.length ? '' : `<section class="study"><div class="sh"><h2>공부 시간</h2><span class="shs">${sTot ? `이 주 ${PL.fmtStudy(sTot)}${sPast ? ` · 하루 평균 ${PL.fmtStudy(sTot / sPast)}` : ''}` : ''}</span></div>`
    + (sTot || sGoal
      ? `<p class="hint">하루 화면의 공부 타이머로 잰 시간이에요.${sGoal ? ' 점선은 그날 루틴 목표(얼마나)를 더한 시간이에요.' : ''}</p>`
        + `<div class="fig" id="figStudy"><svg role="img" aria-label="${esc('요일별 공부 시간: ' + sDays.map(x => x.tip).join(', '))}"></svg></div>`
        + `<h3 class="ssub">루틴별</h3>`
        + (sByR.length ? `<ul class="sbr">${sByR.map(x => `<li><span class="sn"><i class="sw" style="--cc:${rColor(x.r)}"></i><span>${esc(x.r.title)}</span></span><span class="sb" aria-hidden="true"><i style="width:${(x.v / sTop * 100).toFixed(1)}%"></i></span><b>${PL.fmtStudy(x.v)}<span class="sr">, 이 주 공부의 ${Math.round(x.v / sTot * 100)}%</span></b></li>`).join('')}</ul>` : '<p class="empty">이 주에 잰 공부 시간이 아직 없어요.</p>')
        + `<details class="tview"><summary>요일별 표로 보기</summary><table><thead><tr><th scope="col">날짜</th><th scope="col">공부</th>${sGoal ? '<th scope="col">목표</th>' : ''}</tr></thead><tbody>${sDays.map(x => `<tr><th scope="row">${mdw(x.d)}</th><td>${PL.fmtStudy(x.v)}</td>${sGoal ? `<td>${x.goal ? PL.fmtStudy(x.goal) : '–'}</td>` : ''}</tr>`).join('')}</tbody></table></details>`
      : '<p class="empty">하루 화면의 공부 타이머로 시간을 재면 요일별·루틴별 공부 시간이 여기에 나와요.</p>')
    + '</section>';

  // ⑤ 일별 작업 기록
  const spread = days.map(d => {
    const items = evOn(d).map(e => `<li><span class="tape" style="--tc:${evColor(e)}">${esc(e.title)}</span></li>`);
    for (const t of all){
      if (t.due === d && !t.done && !t._m) items.push(`<li class="sdue"><em>마감</em>${esc(t.title)}</li>`);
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
    ${studySec}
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
  mountFig($('#figStudy'), el => drawStudy(el, sDays));
}
// 요일별 공부 시간: 막대(그날 공부) + 짧은 점선(그날 목표) + 왼쪽 시간 눈금. 숫자는 가장 많이 한 날 하나만 (나머지는 눈금·툴팁·표)
function drawStudy(el, data){
  const W = el.clientWidth, H = el.clientHeight;
  if (!W || !H) return;
  const m = { l: 50, r: 8, t: 22, b: 28 }, iw = W - m.l - m.r, ih = H - m.t - m.b, step = iw / data.length;
  const bw = Math.min(24, step * 0.55);
  const top = Math.max(3600, ...data.map(x => Math.max(x.v, x.goal)));
  const unit = top <= 4 * 3600 ? 3600 : top <= 8 * 3600 ? 7200 : top <= 16 * 3600 ? 14400 : 21600;
  const max = Math.ceil(top * 1.06 / unit) * unit, Yv = v => m.t + ih * (1 - v / max);     // 맨 위 값이 눈금선에 붙지 않게 조금 여유
  let s = '';
  for (let v = 0; v <= max; v += unit) s += `<line class="${v ? 'grid' : 'axis'}" x1="${m.l}" x2="${W - m.r}" y1="${Yv(v)}" y2="${Yv(v)}"/><text class="yl" x="${m.l - 8}" y="${Yv(v) + 4}">${v ? v / 3600 + '시간' : '0'}</text>`;
  let best = -1;
  data.forEach((x, i) => { if (x.v > 0 && (best < 0 || x.v > data[best].v)) best = i; });
  data.forEach((x, i) => {
    const cx = m.l + step * (i + 0.5);
    if (x.v > 0) s += `<path class="col" d="${colPath(cx - bw / 2, Yv(x.v), bw, ih * x.v / max)}"/>`;
    if (x.goal) s += `<line class="gl" x1="${cx - step * 0.38}" x2="${cx + step * 0.38}" y1="${Yv(x.goal)}" y2="${Yv(x.goal)}"/>`;
    if (i === best){
      const edge = i === 0 ? ['start', cx - bw / 2] : i === data.length - 1 ? ['end', cx + bw / 2] : ['middle', cx];
      s += `<text class="val" style="text-anchor:${edge[0]}" x="${edge[1]}" y="${Math.max(12, Yv(x.v) - 7)}">${PL.fmtStudy(x.v)}</text>`;
    }
    s += `<text class="xl ${x.today ? 'tdy' : ''}" x="${cx}" y="${H - 8}">${x.label}</text>`;
    s += `<rect class="hit" x="${m.l + step * i}" y="${m.t - 18}" width="${step}" height="${ih + 18}" data-tip="${esc(x.tip)}" tabindex="0" role="img" aria-label="${esc(x.tip)}"/>`;
  });
  if (best < 0) s += `<text class="emp" x="${m.l + iw / 2}" y="${m.t + ih / 2}">이 주에 잰 공부 시간이 아직 없어요</text>`;
  el.querySelector('svg').innerHTML = s;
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
  const have = haveTitles();
  const tplSec = `<section><div class="sh"><h2>추천 루틴</h2></div><p class="hint">이름을 누르면 채워진 만들기 창이 열려요. ‘묶음으로 추가’는 아직 없는 루틴만 한 번에 넣어요.</p><div class="tplg">${TEMPLATES.map(([g, items], i) => {
    const left = items.filter(([t]) => !have.has(normT(t))).length;
    return `<div class="tph"><h3>${g}</h3>${left ? `<button class="btn sm" data-act="tpl-pack" data-i="${i}"><span class="sr">${g} </span>묶음으로 추가 <b>${left}</b><span class="sr">개</span></button>` : '<span class="tpok">모두 있음</span>'}</div>`
      + `<div class="tpl">${items.map(([t], j) => have.has(normT(t))
        ? `<button class="has" data-act="tpl-has" data-i="${i}" data-j="${j}" aria-label="${esc(t)}, 이미 있는 루틴">${IC.check}${esc(t)}</button>`
        : `<button data-act="tpl" data-i="${i}" data-j="${j}">${esc(t)}</button>`).join('')}</div>`;
  }).join('')}</div></section>`;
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
      <div class="rmeta"><span>${PART_NAME[r.part]}, ${schedText(r)}</span>${r.at ? `<span class="rtm">${IC.clock}${rSlot(r)}</span>` : ''}${r.mins ? `<span>목표 ${PL.fmtStudy(r.mins * 60)}</span>` : ''}${r.goal > 1 ? `<span>하루 ${r.goal}회</span>` : ''}<span>${esc(cat ? cat.name : '분류 없음')}</span>${r.end ? `<span>${md(r.end)}에 그만둠</span>` : ''}</div>
      <div class="days7" role="img" aria-label="${esc('최근 7일: ' + s7.map(d => `${mdw(d)} ${R_STATE_TXT[rState(r, d)]}`).join(', '))}">${s7.map(d => `<i class="${rState(r, d)}" style="--cc:${cv}" title="${mdw(d)} ${R_STATE_TXT[rState(r, d)]}"></i>`).join('')}</div>
    </div>
    <div class="rnums"><span><b>${streak(r)}</b>연속</span><span><b>${bestStreak(r)}</b>최고</span><span><b>${p7 === null ? '–' : p7 + '%'}</b>7일</span><span><b>${p30 === null ? '–' : p30 + '%'}</b>30일</span></div>
    ${open ? routineDetail(r, cv) : ''}
  </div>`;
}
// 같은 시간대에 루틴이 둘 이상일 때만 위로·아래로 (맨 위·맨 아래에서는 그쪽 단추를 끈다)
function moveBtns(r){
  const g = !r.end || r.end >= S.today ? routineGroup(r) : [], i = g.indexOf(r);
  if (g.length < 2 || i < 0) return '';
  const pos = `${PART_NAME[r.part]} ${i + 1}/${g.length}번째`;
  return `<button class="btn sm mv" data-act="r-up" data-id="${esc(r.id)}"${i === 0 ? ' disabled' : ''} aria-label="${esc(`${r.title} 위로 옮기기, 지금 ${pos}`)}">${IC.up}위로</button>`
    + `<button class="btn sm mv" data-act="r-down" data-id="${esc(r.id)}"${i === g.length - 1 ? ' disabled' : ''} aria-label="${esc(`${r.title} 아래로 옮기기, 지금 ${pos}`)}">${IC.down}아래로</button>`;
}
// 펼친 루틴: 최근 5주 히트맵 + 날짜별 메모 + 순서·수정·삭제
function routineDetail(r, cv){
  const T = S.today, end = addK(weekStartOf(T), 6), start = addK(end, -34);
  const heads = Array.from({ length: 7 }, (_, i) => `<em>${WD[(i + S.set.weekStart) % 7]}</em>`).join('');
  const cells = Array.from({ length: 35 }, (_, i) => {
    const d = addK(start, i), st = d > T ? 'fut' : rState(r, d);
    return `<span class="${st}${d === T ? ' now' : ''}" style="--cc:${cv}" title="${mdw(d)}${d > T ? '' : ' ' + R_STATE_TXT[st]}">${+d.slice(8)}</span>`;
  }).join('');
  const memos = Object.keys(r.log).filter(k => r.log[k].memo).sort().reverse().slice(0, 6);
  return `<div class="rdet">
    <div class="heat" role="img" aria-label="${esc(r.title)} 최근 5주 기록" style="--oc:${rOn(r)}">${heads}${cells}</div>
    <div>${r.memo ? `<p class="tmemo">${esc(r.memo)}</p>` : ''}
      ${memos.length ? `<ul class="rlog">${memos.map(k => `<li><b>${mdw(k)}</b>${esc(r.log[k].memo)}</li>`).join('')}</ul>` : '<p class="empty">하루 페이지에서 루틴 옆 ‘메모’를 누르면 그날의 짧은 기록이 여기 모여요.</p>'}
      <div class="tact" style="margin-top:12px">${moveBtns(r)}<button class="btn sm" data-act="r-edit" data-id="${esc(r.id)}">수정</button><button class="btn sm danger" data-act="r-del" data-id="${esc(r.id)}">삭제</button></div>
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

/* =====================================================================
   오늘의 한 줄 — 하루 화면 날짜 아래의 짧은 글귀
   새로 쓴 문장 + 옛 속담·고사성어 + 내 다짐(설정). 날짜로 고르니 같은 날엔 같은 문장이다.
   오늘이면 상황을 먼저 본다: 루틴을 다 함 → 축하, 주요 날짜가 0·1·2·3·7일 앞 → 그 날짜 이야기, 어제 루틴을 못 함 → 다시 시작
   ===================================================================== */
const MOTTO = {
  lines: ["오늘 할 일은 오늘의 나만큼만 하면 충분해요.", "작게 시작한 일이 결국 큰 차이를 만들어요.", "완벽한 하루보다 이어지는 하루가 더 힘이 세요.", "어제보다 한 걸음, 그거면 돼요.", "시작하기 전이 가장 무겁고, 시작하면 가벼워져요.", "지금 할 수 있는 가장 작은 일부터 해 봐요.", "쉬는 것도 계획의 한 부분이에요.", "오늘 못 한 일은 내일의 할 일로 옮기면 그만이에요.", "꾸준함은 재능을 이기는 가장 조용한 방법이에요.", "집중 25분, 쉬기 5분. 딱 한 번만 해 봐요.", "한 번에 하나씩, 끝까지.", "잘하려는 마음보다 해 보려는 마음이 먼저예요.", "기록은 기억보다 오래가요.", "오늘의 작은 체크 하나가 내일의 나를 도와요.", "느려도 멈추지 않으면 앞으로 가요.", "계획은 지도일 뿐, 길은 걸으며 고쳐도 돼요.", "힘들면 반만 해도 괜찮아요. 0보다는 반이 커요.", "오늘 배운 것 하나를 소리 내어 말해 봐요.", "틀린 문제가 가장 좋은 선생님이에요.", "어려운 일을 먼저, 쉬운 일은 나중에.", "해야 할 일을 적는 순간 마음이 가벼워져요.", "잘한 일 하나를 떠올리며 하루를 마무리해요.", "물 한 잔 마시고 다시 시작해요.", "휴대폰은 잠시 멀리, 할 일은 가까이.", "지금 이 한 시간이 오늘을 정해요.", "습관은 의지보다 반복이 만들어요.", "비교할 사람은 어제의 나 하나면 돼요.", "오늘도 여기까지 온 나를 칭찬해요.", "크게 생각하고, 작게 움직여요.", "끝까지 하는 사람이 결국 잘하는 사람이 돼요.", "막히면 잠깐 걷고 와요. 생각도 함께 걸어요.", "마감은 적이 아니라 출발 신호예요.", "오늘 하루를 세 줄로 남겨 봐요.", "하나를 끝내면 다음 하나가 쉬워져요.", "지친 날엔 루틴 하나만 지켜도 이긴 거예요.", "준비한 시간은 사라지지 않아요.", "아는 것과 할 수 있는 것 사이에는 연습이 있어요.", "미루고 싶은 일일수록 5분만 먼저 해 봐요.", "오늘의 나에게 친절하게.", "눈에 안 보여도 분명히 쌓이고 있어요.", "잘 자는 것도 실력이에요.", "계획대로 안 돼도 괜찮아요. 다시 계획하면 돼요.", "끝낸 일에 줄을 긋는 기분을 기억해요.", "좋은 하루는 아침 10분이 만들어요.", "같은 자리, 같은 시간. 그게 습관의 비밀이에요.", "쉬운 길보다 꾸준한 길이 빨라요.", "내일의 나를 위해 오늘 하나만 미리 해 둬요.", "실수는 적어 두고, 마음은 가볍게.", "오늘 할 일 가운데 가장 중요한 하나는 무엇인가요?", "한 문제 더, 한 쪽 더. 딱 그만큼만.", "시간이 없을수록 먼저 할 일이 보여요.", "마음이 복잡할 땐 할 일을 적어 보세요.", "끝낸 일을 세어 보면 생각보다 많아요.", "지금의 노력은 나중의 여유가 돼요.", "하기 싫은 날에도 펼치기만 하면 반은 한 거예요.", "몸이 먼저 움직이면 마음이 따라와요.", "오늘의 목표는 어제의 나보다 조금 더.", "오래 가려면 자주 쉬어요.", "내가 정한 약속을 지키는 하루.", "좋아하는 것 하나를 넣어 두면 하루가 버텨져요."],
  sayings: [["천 리 길도 한 걸음부터", "속담"], ["티끌 모아 태산", "속담"], ["시작이 반이다", "속담"], ["낙숫물이 댓돌을 뚫는다", "속담"], ["구슬이 서 말이라도 꿰어야 보배", "속담"], ["공든 탑이 무너지랴", "속담"], ["급할수록 돌아가라", "속담"], ["첫술에 배부르랴", "속담"], ["우물을 파도 한 우물을 파라", "속담"], ["아는 길도 물어 가라", "속담"], ["고생 끝에 낙이 온다", "속담"], ["수적천석(水滴穿石) — 물방울도 계속 떨어지면 돌을 뚫어요", "고사성어"], ["우공이산(愚公移山) — 꾸준히 하면 산도 옮겨요", "고사성어"], ["마부작침(磨斧作針) — 도끼를 갈아 바늘을 만들어요", "고사성어"], ["일취월장(日就月將) — 날마다 달마다 나아가요", "고사성어"], ["절차탁마(切磋琢磨) — 갈고닦아 빛을 내요", "고사성어"], ["대기만성(大器晩成) — 큰 그릇은 늦게 완성돼요", "고사성어"], ["칠전팔기(七顚八起) — 일곱 번 넘어져도 여덟 번 일어나요", "고사성어"], ["유비무환(有備無患) — 준비가 있으면 걱정이 없어요", "고사성어"], ["온고지신(溫故知新) — 옛것을 익혀 새것을 알아요", "고사성어"], ["형설지공(螢雪之功) — 어려워도 꾸준히 공부한 보람", "고사성어"], ["고진감래(苦盡甘來) — 쓴 것이 다하면 단 것이 와요", "고사성어"], ["적소성대(積小成大) — 작은 것이 쌓여 큰 것이 돼요", "고사성어"], ["지성감천(至誠感天) — 정성이 지극하면 하늘도 움직여요", "고사성어"], ["학이시습(學而時習) — 배우고 때때로 익혀요", "논어"]],
  done: ["오늘 루틴을 모두 해냈어요. 이 기분을 기억해요.", "모두 달성! 오늘의 나, 아주 잘했어요.", "루틴 완주. 남은 시간은 마음 편히 써요.", "약속한 일을 다 지킨 하루예요.", "오늘 도장이 다 찍혔어요. 내일도 이렇게.", "해낸 하루는 다음 하루를 쉽게 만들어요."],
  restart: ["어제는 어제고, 오늘은 새로 시작이에요.", "끊겨도 괜찮아요. 다시 이어 가면 그게 꾸준함이에요.", "오늘 하나만 해도 다시 시작한 거예요.", "쉬어 간 다음 날은 가볍게 하나부터.", "넘어진 자리에서 다시 시작하면 돼요.", "연속 기록보다 다시 돌아오는 힘이 더 중요해요."],
  dday: {"0": ["오늘은 {t}. 준비한 만큼이면 충분해요."], "1": ["내일은 {t}. 오늘은 미리 챙기고 푹 쉬어요."], "n": ["{t}까지 {n}일 남았어요. 오늘 할 몫만 차근차근.", "{t}까지 D-{n}. 미리 챙길 것 하나를 적어 둬요."]}
};
// 오늘이면 상황부터 본다 → { kind, list(문장 묶음), t(날짜 이름), n(남은 날) } 또는 null
function mottoCtx(d){
  if (d !== S.today) return null;
  const lt = dayLight(d);
  if (lt && lt.k === 'g') return { kind: 'done', list: MOTTO.done };
  const nx = upcoming(1)[0], n = nx ? gap(S.today, nx.d) : -1;
  if ([0, 1, 2, 3, 7].includes(n)) return { kind: 'dday', list: MOTTO.dday[n > 1 ? 'n' : String(n)], t: nx.e.title, n };
  const y = dayLight(addK(d, -1));
  if (y && y.k === 'r') return { kind: 'restart', list: MOTTO.restart };
  return null;
}
let mottoShift = 0, mottoKey = '';                  // '다른 글귀'를 누른 횟수 (저장하지 않음). 날짜나 상황이 바뀌면 처음부터
const dHash = d => { let h = 7; for (const c of d) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
function mottoFor(d){
  const ctx = mottoCtx(d), key = `${d}|${ctx ? ctx.kind + (ctx.n ?? '') : ''}`;
  if (key !== mottoKey){ mottoKey = key; mottoShift = 0; }
  const i = dHash(d) + mottoShift, pick = a => a[i % a.length];
  if (ctx && !mottoShift) return { t: pick(ctx.list).replace('{t}', ctx.t || '').replace('{n}', ctx.n), kind: ctx.kind };
  const mine = S.set.mottos;
  if (mine.length && i % 2 === 0) return { t: mine[Math.floor(i / 2) % mine.length], kind: 'mine', src: '내 다짐' };
  const j = i % (MOTTO.lines.length + MOTTO.sayings.length);
  if (j < MOTTO.lines.length) return { t: MOTTO.lines[j], kind: 'line' };
  const [t, src] = MOTTO.sayings[j - MOTTO.lines.length];
  return { t, src, kind: 'saying' };
}
const mottoHtml = d => {
  const m = mottoFor(d);
  return `<p class="motto"><span class="sr">오늘의 한 줄: </span><span class="mq" aria-hidden="true">“</span><span class="mt">${esc(m.t)}${m.src ? ` <small>${m.src}</small>` : ''}</span><button type="button" class="mnext" data-act="motto-next" aria-label="다른 글귀 보기" title="다른 글귀">${IC.repeat}</button></p>`;
};
// 내 다짐 넣기 (설정 창)
function addMine(){
  const inp = $('#sMineIn'), v = inp.value.trim().slice(0, 60);
  if (!v || S.set.mottos.length >= 20) return;
  if (S.set.mottos.includes(v)){ $('#sMsg').textContent = '이미 있는 문장이에요.'; return; }
  S.set.mottos.push(v); inp.value = '';
  saveSet(); renderSettings(); render();
  $('#sMsg').textContent = '내 다짐을 넣었어요. 하루 화면의 오늘의 한 줄에 섞여 나와요.';
  inp.focus();
}
function renderDay(force){
  // 글을 쓰는 중에는 다시 그리지 않는다 (커서가 날아가지 않게)
  if (!force && isTyping()){ dayStale = true; return; }
  dayStale = false;
  const d = S.sel, T = S.today, dd = gap(T, d), hol = holiday(d);
  const rel = dd === 0 ? '오늘' : dd === 1 ? '내일' : dd === -1 ? '어제' : dd > 0 ? `${dd}일 후` : `${-dd}일 전`;
  let h = `<header class="dh"><div class="dnum">${+d.slice(8)}</div><div><div class="dline">${+d.slice(0, 4)}년 ${+d.slice(5, 7)}월 ${WD[wdOf(d)]}요일</div><span class="rel ${dd === 0 ? 'is-today' : ''}">${rel}</span>${hol ? `<span class="hol">${esc(hol)}</span>` : ''}${PL.lunarOf(d) ? `<span class="dlun">${PL.lunarText(PL.lunarOf(d))}</span>` : ''}</div></header>`;
  if (!S.ready){ $day.innerHTML = h + '<p class="empty">저장된 기록을 불러오는 중이에요.</p>'; return; }
  if (S.set.motto) h += mottoHtml(d);
  h += timerHtml(d);
  if (S.sample) h += `<div class="banner"><p>지금 보이는 항목은 둘러보기용 예시예요. 할 일, 루틴, 주요 날짜를 직접 추가하면 예시는 사라지고, 그때부터 저장됩니다.</p><button class="btn sm" data-act="hide-sample">예시 지우고 시작</button></div>`;
  if (S.note) h += `<div class="banner note" role="status"><p>${esc(S.note)}</p>${S.noteAct === 'cloud' ? '<button class="btn sm" data-act="cloud">기기 연결 관리</button>' : S.noteAct === 'reload' ? '<button class="btn sm primary" data-act="reload">새로 고침</button>' : '<button class="btn sm" data-act="help">저장 방식 보기</button>'}</div>`;
  // 단독 파일·아티팩트: 여러 기기 연동이 되는 공개 주소로 안내 (닫으면 설정에서만 보인다)
  if (!CLOUD && !S.set.movedHide)
    h += `<div class="banner moved"><p>PC와 휴대폰에서 같은 기록을 쓰려면 <a href="${HOME_URL}" target="_blank" rel="noopener">새 주소</a>에서 여세요. 여기 적은 기록은 설정의 ‘백업 파일 저장’으로 받아 새 주소의 ‘백업 불러오기’로 옮길 수 있어요.</p><button class="btn sm" data-act="moved-hide" aria-label="새 주소 안내 닫기">닫기</button></div>`;
  // 기기에만 저장되는 경우: 7일마다 백업 알림
  if (isLocalKind() && !(CLOUD && Cloud.on && Cloud.state === 'ok') && !S.sample && (S.tasks.size || S.routines.size || S.memos.size) && (!S.set.lastBackup || gap(S.set.lastBackup, T) >= 7))
    h += `<div class="banner"><p>이 기기에만 저장되고 있어요. 휴대폰을 바꾸거나 브라우저 기록을 지우면 사라질 수 있으니 백업 파일을 받아 두세요. 마지막 백업: ${S.set.lastBackup ? mdw(S.set.lastBackup) : '없음'}</p><button class="btn sm" data-act="backup">지금 백업</button></div>`;

  // 한눈에: 이 날의 할 일·루틴·밀린 할 일·가까운 D-day 수와 그 묶음으로 바로 가기
  const list = tasksAll().filter(t => activeOn(t, d)).sort(dayOrder);
  const timed = list.filter(t => t.at);
  const late = d === T ? sortTasks(tasksAll().filter(t => !t.done && t.due < T && !t._m)) : [];
  const ib = inboxLeft();
  const lt = dayLight(d), up = upcoming(5), nx = d === T ? up[0] : null;
  h += `<nav class="glance" aria-label="이 날 한눈에">
    <button data-act="jump" data-to="secTask"><b>${list.filter(t => t.done).length}/${list.length}</b><span>할 일</span></button>
    ${lt ? `<button data-act="jump" data-to="secRoutine"><b><i class="lamp ${lt.k}"></i>${lt.done}/${lt.total}</b><span>루틴</span></button>` : ''}
    ${late.length ? `<button class="late" data-act="jump" data-to="secLate"><b>${late.length}</b><span>밀린 할 일</span></button>` : ''}
    ${nx ? `<button class="dd" data-act="jump" data-to="secDday" title="${esc(nx.e.title)}"><b>${gap(T, nx.d) === 0 ? 'D-day' : 'D-' + gap(T, nx.d)}</b><span>${esc(nx.e.title)}</span></button>` : ''}
  </nav>`;
  // 그날의 주요 날짜 (테이프)
  const evs = evOn(d);
  if (evs.length) h += `<section class="sec"><h3>주요 날짜<button class="link" data-act="ev-new">추가</button></h3><ul class="evl">${evs.map(e => `<li class="evr"><span class="tape" style="--tc:${evColor(e)}">${esc(e.title)}</span><span class="muted" style="font-size:14px">${esc(e.type)}${e.yearly ? ', 매년' : ''}${e.cal === 'lunar' ? ', ' + lunEvText(e) : ''}</span><button class="link" data-act="ev-edit" data-id="${esc(e.id)}">수정</button>${e.memo ? `<p>${esc(e.memo)}</p>` : ''}</li>`).join('')}</ul></section>`;

  h += routineBlock(d);

  // 시간표: 시간을 정한 할 일 + 시간을 정한 루틴(v3.7). 할 일 블록을 누르면 시간표 바로 아래에 그 할 일의 자세한 내용이 펼쳐진다
  const untimed = list.filter(t => !t.at), openTimed = timed.find(t => t.id === S.open);
  const rTimed = routinesAll().filter(r => r.at && onDay(r, d));
  if (timed.length || rTimed.length) h += `<section class="sec" id="secTime"><h3>시간표</h3>${timelineHtml(d, timed, rTimed)}${openTimed ? `<div class="tl tlsel">${taskRow(openTimed, d)}</div>` : ''}</section>`;
  // 할 일: 빠른 추가 칸 → 시간을 정하지 않은 할 일 목록 (시간을 정한 할 일은 위 시간표에만, 두 번 보여 주지 않는다)
  h += `<section class="sec" id="secTask"><h3>할 일 <span class="cnt">${list.filter(t => t.done).length}/${list.length} 완료</span><button class="link ibtn" data-act="inbox">${IC.inbox}Inbox${ib ? ` <b class="nb">${ib}</b>` : ''}</button></h3>
    <div class="qa"><input id="qa" autocomplete="off" enterkeyhint="done" placeholder="할 일 적고 Enter" aria-label="할 일 빠르게 추가" aria-describedby="qaP"><button class="btn" data-act="new">자세히</button></div>
    <p class="hint" id="qaP">${esc(QA_HINT)}</p>
    ${untimed.length ? `${timed.length ? '<p class="tlsub">시간을 정하지 않은 할 일</p>' : ''}<div class="tl">${untimed.map(t => taskRow(t, d)).join('')}</div>` : timed.length ? '<p class="hint">시간을 정한 할 일은 위 시간표에 있어요.</p>' : '<p class="empty">이 날 할 일이 없어요. 위 칸에 적고 Enter를 누르면 바로 추가돼요.</p>'}</section>`;

  if (late.length) h += `<section class="sec" id="secLate"><h3>밀린 할 일 <span class="cnt late">${late.length}개</span></h3><div class="tl">${late.map(t => taskRow(t, d)).join('')}</div></section>`;
  // 하루 메모 + 기분 (마이루틴의 기분 기록)
  const memo = memoOf(d) || { text: '', mood: 0 };
  h += `<section class="sec" id="secMemo"><h3><label for="memo">하루 메모</label></h3>
    <div class="moods" role="group" aria-label="오늘 기분">${MOODS.map(([v, name, c]) => `<button data-act="mood" data-m="${v}" data-d="${d}" aria-pressed="${memo.mood === v}" style="--mc:${c}"><i></i>${name}</button>`).join('')}</div>
    <textarea id="memo" data-d="${d}" rows="3" placeholder="오늘의 메모, 회고, 떠오른 생각">${esc(memo.text || '')}</textarea></section>`;
  h += `<section class="sec" id="secDday"><h3>다가오는 D-day<button class="link" data-act="ev-new">주요 날짜 추가</button></h3>${up.length ? `<ul class="dday">${up.map(x => {
    const n = gap(T, x.d);
    return `<li><button data-act="sel" data-d="${x.d}"><span class="dd">${n === 0 ? 'D-day' : 'D-' + n}</span><span class="tape" style="--tc:${evColor(x.e)}">${esc(x.e.title)}</span><span class="muted">${mdw(x.d)}${x.e.cal === 'lunar' ? ` · ${lunEvText(x.e)}` : ''}</span></button></li>`;
  }).join('')}</ul>` : '<p class="empty">기념일, 시험, 마감처럼 꼭 기억할 날을 추가하면 남은 날을 세어 드려요.</p>'}</section>`;
  $day.innerHTML = h;
}
// 시간표: 시간을 정한 할 일을 시각대로 놓는다 (겹치면 나란히). 블록은 15분 단위로 끌어 옮기고, 아래 손잡이로 길이를 바꾼다
const TL_H = 56;                                   // 시간표에서 한 시간의 높이(px)
const TL_GAP = 34;                                 // 접힌 빈 시간 한 줄의 높이(px)
// 시간표를 펼쳐 둘지, 끌기 안내를 이미 봤는지는 기기마다 따로 기억한다 (기기 저장이 안 되면 지금 열린 동안만)
const devFlag = (key, dflt) => { let mem = null; return { get: () => { if (mem !== null) return mem; try { const v = localStorage.getItem(key); return v === null ? dflt : v === '1'; } catch (e) { return dflt; } },
  set: on => { mem = on; try { if (on === dflt) localStorage.removeItem(key); else localStorage.setItem(key, on ? '1' : '0'); } catch (e) {} } }; };
const TL_FULL = devFlag('todo-planner-tlfull', false), TL_TIP = devFlag('todo-planner-tltip', true);
const nowMin = () => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };
// 시간표의 루틴 블록: 끌어 옮기지 않는다(오늘만인지 매일인지 헷갈리지 않게 시간은 루틴 창에서). 누르면 루틴 창, 동그라미는 도장
function rBlockTl(r, d, s, e, L, Y){
  const id = esc(r.id), st = rState(r, d), run = tmOn(r.id, d), live = run && !!TM.t0, tot = rStudy(r, d), g = r.mins * 60;
  const top = Y(s) + 1, hgt = Math.max(Y(e) - Y(s), 30) - 2, short = hgt < 46;
  const study = g || tot ? ` · <span data-tmr="${id}">${PL.fmtStudy(tot)}</span>${g ? ` / ${PL.fmtStudy(g)}` : ''}` : '';
  return `<div class="tb rtb ${st}${short ? ' short' : ''}${live ? ' run' : ''}" data-rid="${id}" style="--cc:${rColor(r)};--col:${L.col};--cols:${L.cols};top:${top}px;height:${hgt}px">`
    + `<button class="tk rk${st === 'done' ? ' on' : ''}" data-act="rtap" data-id="${id}" data-d="${d}" ${d > S.today ? 'disabled' : ''} aria-label="${esc(rTapLabel(r, d))}">${IC.check}</button>`
    + `<button class="tbb" data-act="rmore" data-id="${id}" data-d="${d}" aria-haspopup="dialog"><span class="tbt">${esc(r.title)}</span><span class="tbm"><span class="rtag">루틴</span> ${rSlot(r)}${study}${live ? ' · <b class="tbrun">재는 중</b>' : run ? ' · 멈춤' : ''}</span>${g && !short ? `<span class="tbp"><i data-tmb="${id}" style="width:${Math.min(100, Math.round(tot / g * 100))}%"></i></span>` : ''}<span class="sr">, 더 보기</span></button></div>`;
}
function timelineHtml(d, timed, rts = []){
  const T = S.today, isT = d === T, now = nowMin();
  const items = timed.map(t => { const s = PL.clockToMin(t.at); return { t, s, e: Math.min(s + (t.dur || 60), 1440) }; });
  const ritems = rts.map(r => { const s = PL.clockToMin(r.at); return { r, s, e: Math.min(s + (r.mins || 60), 1440) }; });
  const all = [...items, ...ritems];
  let h0 = Math.max(0, Math.floor(Math.min(...all.map(i => i.s)) / 60) - 1);
  let h1 = Math.min(24, Math.ceil(Math.max(...all.map(i => i.e)) / 60) + 1);
  if (h1 - h0 < 6){ h1 = Math.min(24, h0 + 6); h0 = Math.max(0, h1 - 6); }
  if (isT && now >= h0 * 60 - 60 && now <= h1 * 60 + 60){ h0 = Math.min(h0, Math.floor(now / 60)); h1 = Math.max(h1, Math.min(24, Math.ceil(now / 60))); }
  const lay = PL.layoutBlocks([...items.map(i => ({ id: i.t.id, s: i.s, e: i.e })), ...ritems.map(i => ({ id: 'r:' + i.r.id, s: i.s, e: i.e }))], 30);
  const keep = isT && now >= h0 * 60 && now <= h1 * 60 ? [now] : [];
  const folded = PL.tlSegments(all, keep, h0, h1, TL_H, TL_GAP, true), canFold = folded.some(x => x.gap);
  const segs = TL_FULL.get() ? PL.tlSegments(all, keep, h0, h1, TL_H, TL_GAP, false) : folded;
  const Y = m => PL.tlY(segs, m), last = segs[segs.length - 1], H = last.y + last.h;
  let g = '';
  for (const sg of segs){
    const a = sg.a / 60, b = sg.b / 60;
    if (sg.gap){
      g += `<button type="button" class="tlgap" data-act="tlfull" style="top:${sg.y + 3}px;height:${sg.h - 6}px"><b>${pad(a)}:00–${pad(b % 24)}:00</b> 비어 있음 · 펼치기</button>`;
      continue;
    }
    for (let k = a; k <= b; k++){
      const y = Y(k * 60);
      g += `<div class="hlx" style="top:${y}px"></div><span class="hxl" style="top:${y}px">${pad(k % 24)}:00</span>`;
      if (k < b) g += `<div class="hlx half" style="top:${y + TL_H / 2}px"></div>`;
    }
  }
  const order = [...items, ...ritems].sort((a, b) => a.s - b.s || (a.r ? 0 : 1) - (b.r ? 0 : 1));
  for (const it of order){
    if (it.r){ g += rBlockTl(it.r, d, it.s, it.e, lay.get('r:' + it.r.id) || { col: 0, cols: 1 }, Y); continue; }
    const { t, s, e } = it;
    const L = lay.get(t.id) || { col: 0, cols: 1 }, id = esc(t.id), open = S.open === t.id;
    const top = Y(s) + 1, hgt = Math.max(Y(e) - Y(s), 30) - 2;
    const late = !t.done && (t.due < T || (isT && e <= now)), short = hgt < 46, p = pct(t);
    g += `<div class="tb${t.done ? ' done' : ''}${late ? ' late' : ''}${short ? ' short' : ''}${open ? ' open' : ''}" data-id="${id}" data-s="${s}" data-dur="${e - s}" style="--cc:${catVar(catOf(t.cat))};--col:${L.col};--cols:${L.cols};top:${top}px;height:${hgt}px">`
      + `<button class="tk" role="checkbox" aria-checked="${t.done}" data-act="chk" data-id="${id}" aria-label="${esc(t.title)} 완료">${IC.check}</button>`
      + `<button class="tbb" data-act="tlopen" data-id="${id}" aria-expanded="${open}"><span class="tbt">${t._m ? `<span class="rp" aria-hidden="true">${IC.repeat}</span>` : ''}${esc(t.title)}</span><span class="tbm">${timeTxt(t)}${late ? ' · <b class="tbg">지남</b>' : ''}</span>${!short && !t._m && p > 0 && !t.done ? `<span class="tbp"><i style="width:${p}%"></i></span>` : ''}</button>`
      + `<span class="tbr" aria-hidden="true" title="끌어서 길이 바꾸기"></span></div>`;
  }
  if (keep.length) g += `<div class="nowl" style="top:${Y(now)}px"><span class="nowt">${PL.fmtClock(now)}</span></div>`;
  const tip = isPhone() ? '블록을 꾹 누른 채 끌면 시간이 옮겨지고, 아래 손잡이를 끌면 길이가 바뀌어요.' : '블록을 끌면 시간이 옮겨지고, 아래 가장자리를 끌면 길이가 바뀌어요. 키보드: Alt+↑↓ 옮기기, Alt+Shift+↑↓ 길이.';
  return `<div class="tlwrap">${items.length && TL_TIP.get() ? `<p class="hint tlhint">${tip}${ritems.length ? ' 루틴 블록의 시간은 루틴 창에서 바꿔요.' : ''} <button type="button" class="link" data-act="tltip">알겠어요</button></p>` : ''}${canFold ? `<div class="tlbar"><button type="button" class="link" data-act="${TL_FULL.get() ? 'tlfold' : 'tlfull'}" aria-pressed="${TL_FULL.get()}">${TL_FULL.get() ? '빈 시간 접기' : '빈 시간 펼치기'}</button></div>` : ''}<div class="tlg2" role="group" aria-label="${+d.slice(5, 7)}월 ${+d.slice(8)}일 시간표" data-h0="${h0}" data-h1="${h1}" data-seg="${esc(JSON.stringify(segs.map(x => [x.a, x.b, x.y, x.h, x.gap ? 1 : 0])))}" style="height:${H}px">${g}</div></div>`;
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
// 화면 읽기 프로그램용 도장 이름: 도장 안에 보이는 글자(3/8, 쉼)가 이름에 그대로 들어가게
function rTapLabel(r, d){
  const s = rState(r, d), e = r.log[d] || { n: 0 };
  return s === 'rest' ? `${r.title} 쉼, 누르면 쉼을 풀고 기록` : r.goal > 1 ? `${r.title} ${e.n}/${r.goal}, 누르면 1회 추가` : s === 'done' ? `${r.title} 달성함, 누르면 취소` : `${r.title}, 누르면 달성`;
}
// 그날 공부 시간(초): 저장된 몫 + 지금 도는 타이머 몫
const rStudy = (r, d) => ((r.log[d] && r.log[d].sec) || 0) + (tmOn(r.id, d) ? tmRun() : 0);
// 도장 고리 채움(%): 횟수와 공부 시간(목표가 있을 때) 중 더 많이 한 쪽
const rPct = (r, d) => { const e = r.log[d] || { n: 0 }, g = r.mins * 60; return Math.round(Math.min(1, Math.max(Math.min(e.n, r.goal) / r.goal, g ? rStudy(r, d) / g : 0)) * 100); };
const rSlot = r => r.at ? `${r.at}–${PL.endClock(r.at, r.mins || 60)}` : '';
function routineRow(r, d){
  const s = rState(r, d), e = r.log[d] || { n: 0, rest: false, memo: '' }, cv = rColor(r);
  const p = rPct(r, d), fut = d > S.today, st = streak(r), id = esc(r.id);
  const inner = s === 'done' ? stampSvg(S.set.stamp) : s === 'rest' ? '<span>쉼</span>' : r.goal > 1 ? `<span>${e.n}/${r.goal}</span>` : '';
  const run = tmOn(r.id, d), live = run && !!TM.t0, tot = rStudy(r, d), g = r.mins * 60;
  const study = g || tot ? `<span class="rsd${live ? ' run' : ''}">${live ? '재는 중 · ' : run ? '멈춤 · ' : ''}공부 <span data-tmr="${id}">${PL.fmtStudy(tot)}</span>${g ? ` / ${PL.fmtStudy(g)}` : ''}</span>` : '';
  return `<div class="rrow ${s}">
    <button class="stamp ${s === 'done' ? 'done' : s === 'rest' ? 'rest' : ''}" style="--cc:${cv};--p:${p}" data-act="rtap" data-id="${id}" data-d="${d}"${run ? ` data-tmp="${id}"` : ''} ${fut ? 'disabled' : ''} aria-label="${esc(rTapLabel(r, d))}"><b>${inner}</b></button>
    <div><div class="rname">${esc(r.title)}${r.sample ? ' <span class="smp">예시</span>' : ''}</div><div class="rmeta">${r.at ? `<span class="rtm">${IC.clock}${rSlot(r)}</span>` : ''}${study}${st >= 2 ? `<span class="streak">${st}일 연속</span>` : ''}${r.goal > 1 ? `<span>하루 ${r.goal}회</span>` : ''}${s === 'miss' ? '<span>못 함</span>' : ''}${e.memo ? `<span>${esc(e.memo)}</span>` : ''}</div></div>
    <div class="racts"><button class="rmore" data-act="rmore" data-id="${id}" data-d="${d}" aria-haspopup="dialog" aria-label="${esc(r.title)} 더 보기: ${d === S.today ? '타이머, ' : ''}쉼, ${r.goal > 1 ? '1회 빼기, ' : ''}순서, 공부한 시간, 메모, 고치기, 삭제">${IC.more}</button></div>
  </div>`;
}
// 하루 목록의 순서: 안 끝난 일 먼저 → 시각이 있는 일은 시각 순 → 나머지는 중요도·목표 일자 순
const dayOrder = (a, b) => (a.done - b.done) || (!!b.at - !!a.at) || byTime(a, b) || (PRIO_ORDER[a.prio] - PRIO_ORDER[b.prio]) || (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || (a.created - b.created);
const timeTxt = t => t.at ? `${t.at}–${PL.endClock(t.at, t.dur)}` : '';
function taskRow(t, d){
  const p = pct(t), st = stateOf(t), cat = catOf(t.cat), open = S.open === t.id, left = gap(S.today, t.due);
  const dueTxt = t.done ? '완료' : left === 0 ? '오늘 마감' : left > 0 ? `D-${left}` : `${-left}일 지남`;
  const sd = t.steps.filter(s => s.done).length;
  const tm = t.at ? `<span class="tmt">${IC.clock}${timeTxt(t)}</span>` : '';
  // 반복 할 일의 회차: 진척도 막대 대신 '반복 규칙'과 완료 여부만
  const meta = t._m
    ? `<span class="cat" style="--cc:${catVar(cat)}">${esc(cat ? cat.name : '분류 없음')}</span>${tm}<span class="rpt">${IC.repeat}${esc(PL.describeRrule(t.rrule, t._ms))}</span><span class="due ${t.done ? 'done' : ''}">${t.done ? '완료' : '할 차례'}</span>`
    : `<span class="cat" style="--cc:${catVar(cat)}">${esc(cat ? cat.name : '분류 없음')}</span>${tm}<span>${md(t.start)}${t.start !== t.due ? '–' + md(t.due) : ''}</span><span class="due ${st}">${dueTxt}</span>${t.steps.length ? `<span>단계 ${sd}/${t.steps.length}</span>` : ''}<span>${STATE_TXT[st]}</span>`;
  return `<div class="trow ${st} ${open ? 'open' : ''}${t._m ? ' occ' : ''}">
    <button class="chk" role="checkbox" aria-checked="${t.done}" data-act="chk" data-id="${esc(t.id)}" aria-label="${esc(t.title)} 완료">${IC.check}</button>
    <button class="tmain" data-act="open" data-id="${esc(t.id)}" aria-expanded="${open}">
      <span class="tt">${prioIcon(t.prio)}<span>${esc(t.title)}</span>${t.sample ? '<span class="smp">예시</span>' : ''}</span>
      <span class="meta">${meta}</span>
      ${t._m ? '' : `<span class="prog"><span class="pb"><i style="width:${p}%;--cc:${catVar(cat)}"></i></span><b>${p}%</b></span>`}
    </button>
    ${open ? taskDetail(t, d) : ''}
  </div>`;
}
function taskDetail(t, d){
  const id = esc(t.id);
  if (t._m){                                  // 반복 할 일의 한 회차: 단계·진척도 없이 완료·건너뛰기·수정만
    const m = masterOf(t.id);
    return `<div class="tdet">
    <p class="rpl">${IC.repeat}<span>${esc(PL.describeRrule(t.rrule, t._ms))} 반복${t.at ? ` · ${timeTxt(t)}` : ''}</span></p>
    ${t.memo ? `<p class="tmemo">${esc(t.memo)}</p>` : ''}
    <div class="tact">
      <button class="btn sm primary" data-act="chk" data-id="${id}">${t.done ? '완료 취소' : '이번 회차 완료'}</button>
      <button class="btn sm" data-act="skip" data-id="${id}">이번 한 번 건너뛰기</button>
      <button class="btn sm" data-act="edit" data-id="${id}">반복 전체 수정</button>
      <button class="btn sm danger" data-act="del" data-id="${id}">${m && m.sample ? '삭제' : '반복 모두 삭제'}</button>
    </div>
  </div>`;
  }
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
  tmCheck();
  renderHeader();
  renderBoard();
  renderDay(force);
  renderTmini();
  if ($('#idlg').open) renderInbox();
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
// ---- 할 일 창의 '시간' 칸 ----
const DURS = [15, 30, 45, 60, 90, 120, 180];
function fillDurs(cur){
  const list = DURS.includes(cur) || !cur ? DURS : [...DURS, cur].sort((a, b) => a - b);
  $('#fDurs').innerHTML = '<legend>걸리는 시간</legend>' + list.map(v => `<label><input type="radio" name="fDur" value="${v}" ${v === (cur || 60) ? 'checked' : ''}><span>${PL.fmtDur(v)}</span></label>`).join('');
}
function showEnd(){
  const at = $('#fAt').value, dur = +($('input[name=fDur]:checked') || { value: 60 }).value;
  $('#fEnd').textContent = $('#fTimed').checked && PL.clockToMin(at) !== null ? `${at}부터 ${PL.endClock(at, dur)}까지` : '';
}
function setTimed(on){ $('#fTimed').checked = on; $('#fTimeBox').hidden = !on; showEnd(); }
// ---- 할 일 창의 '반복' 칸 ----
const REP_UNIT = { DAILY: '일', WEEKLY: '주', MONTHLY: '개월', YEARLY: '년' };
function repState(){
  const freq = $('#fRep').value;
  if (!freq) return '';
  const n = clamp(Math.round(+$('#fRepN').value) || 1, 1, 99);
  const byday = $$('input[name=fRepD]:checked').map(x => +x.value);
  return PL.buildRrule({ freq, interval: n, byday: freq === 'WEEKLY' ? byday : [], until: $('#fRepEnd').checked ? $('#fUntil').value : '' });
}
function showRep(){
  const freq = $('#fRep').value;
  $('#fRepMore').hidden = !freq;
  $('#fRepU').textContent = REP_UNIT[freq] || '';
  $('#fRepDaysBox').hidden = freq !== 'WEEKLY';
  $('#fUntil').hidden = !$('#fRepEnd').checked;
  $('#fStepsL').hidden = !!freq && !$('#fInbox').checked;
  const r = repState(), st = $('#fStart').value;
  $('#fRepTxt').textContent = r ? `${PL.describeRrule(r, isK(st) ? st : S.sel)} 반복돼요. 첫 회차는 시작일이고, 회차마다 따로 완료해요.` : '';
}
function fillRep(rrule){
  const o = PL.parseRrule(rrule);
  $('#fRep').value = o ? o.freq : '';
  $('#fRepN').value = o ? o.interval : 1;
  for (const c of $$('input[name=fRepD]')) c.checked = !!o && o.byday.includes(+c.value);
  $('#fRepEnd').checked = !!(o && o.until);
  $('#fUntil').value = o && o.until ? o.until : '';
  showRep();
}
$('#fRepDays').innerHTML = [1, 2, 3, 4, 5, 6, 0].map(i => `<label><input type="checkbox" name="fRepD" value="${i}"><span>${WD[i]}</span></label>`).join('');
$('#fRep').addEventListener('change', () => {
  if ($('#fRep').value === 'WEEKLY' && !$$('input[name=fRepD]:checked').length){
    const st = $('#fStart').value, c = $(`input[name=fRepD][value="${isK(st) ? wdOf(st) : wdOf(S.sel)}"]`);
    if (c) c.checked = true;
  }
  showRep();
});
$('#fRepEnd').addEventListener('change', () => { if ($('#fRepEnd').checked && !$('#fUntil').value) $('#fUntil').value = addK($('#fStart').value || S.sel, 90); showRep(); });
for (const id of ['#fRepN', '#fUntil', '#fRepDays', '#fStart']) $(id).addEventListener('change', showRep);
$('#fRepN').addEventListener('input', showRep);
// ---- Inbox 칸: 켜면 날짜·시간·반복 칸을 숨긴다 ----
function showInbox(){ const on = $('#fInbox').checked; $('#fWhen').hidden = on; $('#fStepsL').hidden = !on && !!$('#fRep').value; }
$('#fInbox').addEventListener('change', showInbox);
$('#fTimed').addEventListener('change', e => setTimed(e.target.checked));
$('#fAt').addEventListener('input', showEnd);
$('#fDurs').addEventListener('change', showEnd);
// pre: 빠른 추가 칸에서 읽은 값 { title, start, due, cat, catNew, prio, at, dur, rrule }
function openTaskDlg(id, pre){
  const t = id ? (isOcc(id) ? masterOf(id) : findTask(id)) : null;      // 반복 회차에서 '수정'을 누르면 반복 전체(마스터)를 고친다
  const p = pre || {};
  S.editId = t ? t.id : null;
  $('#tdlgT').textContent = t ? (t.rrule ? '반복 할 일 수정' : '할 일 수정') : '할 일 추가';
  $('#fTitle').value = t ? t.title : (p.title || '');
  $('#fStart').value = t ? (t.inbox ? S.today : t.start) : (p.start || S.sel);
  $('#fDue').value = t ? (t.inbox ? S.today : t.due) : (p.due || p.start || S.sel);
  $('#fInbox').checked = t ? !!t.inbox : !!p.inbox;
  fillCats($('#fCat'), t ? t.cat : (p.cat !== undefined ? p.cat : S.set.lastCat));
  const nc = !t && p.catNew;                                          // 빠른 추가에 적은 새 분류 이름
  if (nc) $('#fCat').value = '__new';
  $('#fNewCatL').hidden = !nc;
  $('#fNewCat').value = nc ? p.catNew : '';
  for (const r of $$('input[name=fPrio]')) r.checked = r.value === (t ? t.prio : (p.prio || ''));
  const at = t ? t.at : (p.at || ''), dur = t ? t.dur : (p.dur || 0);
  fillDurs(dur);
  $('#fAt').value = at || '09:00';
  setTimed(!!at);
  $('#fSteps').value = t ? t.steps.map(s => s.t).join('\n') : '';
  fillRep(t ? t.rrule : (p.rrule || ''));
  showInbox();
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
  const inbox = $('#fInbox').checked;
  const title = $('#fTitle').value.trim(), start = inbox ? S.today : $('#fStart').value, due = inbox ? S.today : $('#fDue').value;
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
  const rrule = inbox ? '' : repState();
  if (rrule && $('#fRepEnd').checked && (!isK($('#fUntil').value) || $('#fUntil').value < start)) return err('끝나는 날은 시작일과 같거나 뒤여야 해요.');
  const timed = !inbox && $('#fTimed').checked, at = $('#fAt').value;
  if (timed && PL.clockToMin(at) === null) return err('시작 시각을 골라 주세요.');
  const dur = +($('input[name=fDur]:checked') || { value: 60 }).value;
  const lines = $('#fSteps').value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 50);
  const isNew = !S.editId;
  const t = isNew ? normTask({ id: uid(), created: Date.now() }) : findTask(S.editId);
  if (!t){ $('#tdlg').close(); return; }
  // 같은 이름의 단계는 완료 상태를 그대로 이어 받는다
  const old = new Map();
  for (const s of t.steps){ if (!old.has(s.t)) old.set(s.t, []); old.get(s.t).push(s.done); }
  const wasRep = !!t.rrule;
  Object.assign(t, { title: title.slice(0, 200), start, due, cat, prio, memo: $('#fMemo').value.slice(0, 5000),
    ...PL.timeFields({ ...t, inbox, at: timed ? at : '', dur: timed ? dur : 0, rrule }),
    steps: rrule ? [] : lines.map(x => ({ t: x.slice(0, 200), done: (old.get(x) || []).shift() || false })) });
  if (rrule){ t.done = false; t.doneAt = null; t.progress = 0; }                 // 반복 할 일의 완료는 회차마다 따로 적는다
  else {
    if (wasRep){ t.doneOn = {}; t.skip = {}; }                                // 반복을 끄면 회차 기록은 비운다
    if (t.steps.length && t.steps.every(s => s.done) && !t.done){ t.done = true; t.doneAt = S.today; }
  }
  if (isNew) markReal();
  if (cat && cat !== S.set.lastCat){ S.set.lastCat = cat; saveSet(); }
  saveTask(t);
  $('#tdlg').close();
  if (t.inbox){ S.open = null; render(true); toast(isNew ? `Inbox에 담았어요: ${t.title}` : '할 일을 고쳤어요.', 'Inbox 보기', openInbox); return; }
  if (t.rrule){
    // 고른 날에 회차가 있으면 그 회차를 펼치고, 없으면 오늘(또는 시작일) 뒤의 첫 회차로 간다
    const here = PL.occurrences(t, S.sel, S.sel).find(x => !t.skip[x]);
    const from = S.today > t.start ? S.today : t.start, next = here || PL.occurrences(t, from, addK(from, 400)).find(x => !t.skip[x]);
    S.open = next ? t.id + OCC + next : null;
    if (next) S.sel = next;
  } else {
    S.open = t.id;
    if (!activeOn(t, S.sel)) S.sel = clampK(S.sel, t.start, t.due);
  }
  if (bview() === 'month' && S.sel.slice(0, 7) !== S.cursor.slice(0, 7)) S.cursor = S.sel.slice(0, 8) + '01';
  render(true);
  toast(isNew ? '할 일을 추가했어요.' : t.rrule ? '반복 할 일을 고쳤어요.' : '할 일을 고쳤어요.');
});

$('#eTypes').insertAdjacentHTML('beforeend', Object.keys(EV_TYPES).map(k =>
  `<label><input type="radio" name="eType" value="${k}"><span><i style="--tc:${EV_TYPES[k] >= 0 ? `var(--c${EV_TYPES[k]})` : 'var(--cx)'}"></i>${k}</span></label>`).join(''));
$('#eLM').innerHTML = Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${i + 1}월</option>`).join('');
$('#eLD').innerHTML = Array.from({ length: 30 }, (_, i) => `<option value="${i + 1}">${i + 1}일</option>`).join('');
const evCal = () => PL.LUNAR_OK && ($('input[name=eCal]:checked') || {}).value === 'lunar' ? 'lunar' : 'solar';
const ymdw = k => `${+k.slice(0, 4)}년 ${+k.slice(5, 7)}월 ${+k.slice(8)}일(${WD[wdOf(k)]})`;
// 음력 칸 채우기 (양력 날짜 → 그날의 음력)
function evLunFill(k){
  const l = PL.lunarOf(isK(k) ? k : S.sel);
  if (!l) return;
  $('#eLY').value = l.y; $('#eLM').value = l.m; $('#eLD').value = l.d; $('#eLeap').checked = l.leap;
}
// 양력/음력에 따라 칸을 바꾸고, 음력이면 실제 양력 날짜와 셈 방식을 바로 보여 준다
function evLunState(){
  const lun = evCal() === 'lunar';
  $('#eDateL').hidden = lun;
  $('#eLunBox').hidden = !lun;
  $('#eYearlyT').textContent = lun ? '매년 반복 (음력 날짜로)' : '매년 반복 (생일, 기념일)';
  if (!lun) return;
  const Y = +$('#eLY').value, m = +$('#eLM').value, d = +$('#eLD').value, leap = $('#eLeap').checked;
  const inf = PL.solarInfo(Y, m, d, leap);
  if (!inf){ $('#eLunTxt').textContent = '음력 해를 1901~2099 사이로 적어 주세요.'; return; }
  let t = `양력 ${ymdw(inf.date)}`;
  if (inf.leapMissing) t += ` · ${Y}년엔 윤${m}월이 없어 ${m}월로 셌어요`;
  if (inf.clamped) t += ` · 그해 ${m}월은 ${inf.len}일까지라 ${inf.len}일로 셌어요`;
  if ($('#eYearly').checked){
    const nx = nextOcc({ date: inf.date, yearly: true, cal: 'lunar', lunar: { m, d, leap } });
    if (nx && nx !== inf.date) t += ` · 다음은 ${ymdw(nx)}`;
  }
  $('#eLunTxt').textContent = t;
}
for (const el of $$('input[name=eCal]')) el.addEventListener('change', () => {
  if (evCal() === 'lunar') evLunFill($('#eDate').value);
  else { const k = PL.solarOf(+$('#eLY').value, +$('#eLM').value, +$('#eLD').value, $('#eLeap').checked); if (k) $('#eDate').value = k; }
  evLunState();
});
for (const id of ['#eLY', '#eLM', '#eLD', '#eLeap', '#eYearly']) $(id).addEventListener(id === '#eLY' ? 'input' : 'change', evLunState);
function openEvDlg(id){
  const e = id ? findEvent(id) : null;
  S.editEv = e ? e.id : null;
  $('#edlgT').textContent = e ? '주요 날짜 수정' : '주요 날짜 추가';
  $('#eTitle').value = e ? e.title : '';
  $('#eDate').value = e ? e.date : S.sel;
  for (const r of $$('input[name=eType]')) r.checked = r.value === (e ? e.type : '기념일');
  $('#eYearly').checked = e ? e.yearly : false;
  $('#eCal').hidden = !PL.LUNAR_OK;
  const lun = PL.LUNAR_OK && !!e && e.cal === 'lunar';
  for (const r of $$('input[name=eCal]')) r.checked = r.value === (lun ? 'lunar' : 'solar');
  evLunFill($('#eDate').value);
  if (lun){ $('#eLM').value = e.lunar.m; $('#eLD').value = e.lunar.d; $('#eLeap').checked = e.lunar.leap; }
  evLunState();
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
  const title = $('#eTitle').value.trim(), lun = evCal() === 'lunar';
  let date = $('#eDate').value, lunar = null;
  if (!title){ $('#eErr').textContent = '이름을 적어 주세요.'; return; }
  if (lun){
    lunar = { m: +$('#eLM').value, d: +$('#eLD').value, leap: $('#eLeap').checked };
    date = PL.solarOf(+$('#eLY').value, lunar.m, lunar.d, lunar.leap);
    if (!date){ $('#eErr').textContent = '음력 해를 1901~2099 사이로 적어 주세요.'; return; }
  }
  if (!isK(date)){ $('#eErr').textContent = '날짜를 골라 주세요.'; return; }
  const isNew = !S.editEv;
  const e = isNew ? normEvent({ id: uid() }) : findEvent(S.editEv);
  if (!e){ $('#edlg').close(); return; }
  // 음력을 모르는 브라우저에서 고친 경우에도 음력 정보를 지우지 않는다
  const keep = !PL.LUNAR_OK && e.cal === 'lunar';
  Object.assign(e, { title: title.slice(0, 100), date, type: ($('input[name=eType]:checked') || { value: '기타' }).value, yearly: $('#eYearly').checked, memo: $('#eMemo').value.slice(0, 2000),
    cal: lun || keep ? 'lunar' : 'solar', lunar: lun ? lunar : keep ? e.lunar : null });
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
// '얼마나' 고르기 (분). 다른 기기에서 목록에 없는 값으로 정했으면 그 값도 넣어 보여 준다
const R_MINS = [0, 10, 15, 20, 30, 40, 45, 50, 60, 75, 90, 120, 150, 180, 210, 240, 300, 360, 420, 480];
function setMins(v){
  const list = R_MINS.includes(v) ? R_MINS : [...R_MINS, v].sort((a, b) => a - b);
  $('#rMins').innerHTML = list.map(m => `<option value="${m}">${m ? PL.fmtDur(m) : '정하지 않음'}</option>`).join('');
  $('#rMins').value = String(v);
}
// 몇 시에를 고르면 '언제 할까요'(아침·오후·저녁)도 그 시각에 맞춰 골라 둔다 (바꿀 수 있음)
$('#rAt').addEventListener('change', () => { const p = PL.partOf($('#rAt').value); if (p) for (const x of $$('input[name=rPart]')) x.checked = x.value === p; });
$('#rAtClr').addEventListener('click', () => { $('#rAt').value = ''; $('#rAt').focus(); });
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
  $('#rAt').value = r ? r.at : (p.at || '');
  setMins(r ? r.mins : (p.mins || 0));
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
  const atIn = $('#rAt').value, atMin = PL.clockToMin(atIn), mins = clamp(Math.round(Number($('#rMins').value) || 0), 0, 720);
  if (atIn && atMin === null) return err('몇 시에를 다시 골라 주세요. 비우려면 지우기를 누르세요.');
  const isNew = !S.editR;
  const r = isNew ? normRoutine({ id: uid(), created: Date.now(), order: Date.now() }) : findRoutine(S.editR);
  if (!r){ $('#rdlg').close(); return; }
  const stop = !isNew && $('#rStop').checked;
  const yday = addK(S.today, -1);
  Object.assign(r, {
    title: title.slice(0, 60), part: ($('input[name=rPart]:checked') || { value: 'any' }).value, days, goal,
    cat: $('#rCat').value, start, memo: $('#rMemo').value.slice(0, 1000), at: atMin === null ? '' : PL.fmtClock(atMin), mins,
    end: stop ? (r.end || (yday < start ? start : yday)) : ''      // 그만두면 어제까지만 해야 하는 날로 셈
  });
  if (isNew) markReal();
  saveRoutine(r);
  $('#rdlg').close();
  render(true);
  toast(isNew ? (r.at ? `‘${r.title}’ 루틴을 만들었어요. 하루 화면 시간표에도 나와요.` : `‘${r.title}’ 루틴을 만들었어요. 하루 화면에서 도장을 찍어 보세요.`) : stop ? '루틴을 그만두었어요. 기록은 루틴 화면 아래에 남아 있어요.' : '루틴을 고쳤어요.');
});

// ---- 버전 ----
const APP_VER = '투두 플래너 v3.7 · 2026-12-22';
// ---- 찾기: 할 일(제목·메모·일별 기록·세부 단계), 주요 날짜, 루틴, 하루 메모 ----
function openSearch(){
  $('#qIn').value = '';
  $('#qCat').innerHTML = '<option value="">전체</option>' + S.set.cats.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('') + '<option value="__none">분류 없음</option>';
  $('#qCat').value = $('#qPrio').value = $('#qSt').value = '';
  runSearch('');
  $('#qdlg').showModal();
  $('#qIn').focus();
}
// 거르기용 상태: 반복 할 일은 '반복', 날짜 없는 할 일은 'Inbox'로 따로 센다
const sState = t => t.rrule ? 'rep' : t.done ? 'done' : t.inbox ? 'inbox' : stateOf(t);
function hiMark(text, q){            // 찾은 말을 노란 표시로 (글자는 모두 esc로 안전하게)
  if (!q) return esc(text);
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
// 반복 할 일에서 찾아 갈 회차: 오늘 뒤의 첫 회차, 없으면 마지막 회차
function occToGo(t){
  const ok = x => !t.skip[x];
  return PL.occurrences(t, S.today, addK(S.today, 400)).find(ok) || PL.occurrences(t, addK(S.today, -400), S.today).filter(ok).pop() || '';
}
function runSearch(raw){
  const q = raw.trim().toLowerCase(), out = [];
  const fc = $('#qCat').value, fp = $('#qPrio').value, fs = $('#qSt').value, filt = !!(fc || fp || fs);
  const has = v => typeof v === 'string' && v.toLowerCase().includes(q);
  if (q || filt){
    // 할 일은 반복 회차로 펼치기 전의 원래 할 일(마스터)과 Inbox까지 찾는다
    for (const t of baseTasks()){
      if (fc === '__none' ? t.cat : fc && t.cat !== fc) continue;
      if (fp === 'none' ? t.prio : fp && t.prio !== fp) continue;
      if (fs && sState(t) !== fs) continue;
      const inLog = q ? Object.entries(t.logs).find(([, v]) => has(v)) : null, inStep = q ? t.steps.find(x => has(x.t)) : null;
      if (q && !(has(t.title) || has(t.memo) || inLog || inStep)) continue;
      const when = t.inbox ? '날짜 없음' : t.rrule ? `${PL.describeRrule(t.rrule, t.start)} 반복` : `${md(t.start)}${t.start !== t.due ? '–' + md(t.due) : ''}`;
      const sub = !q || has(t.title) ? `${when}${t.at ? ' ' + t.at : ''}${t.rrule ? '' : ` · ${t.done ? '완료' : t.inbox ? 'Inbox' : pct(t) + '%'}`}`
        : inLog ? `${md(inLog[0])} 기록: ${snippet(inLog[1], q)}` : inStep ? `세부 단계: ${inStep.t}` : `메모: ${snippet(t.memo, q)}`;
      let d = t.start <= S.today && S.today <= t.due ? S.today : t.due, id = t.id;
      if (t.rrule){ const nx = occToGo(t); d = nx || t.start; id = nx ? t.id + OCC + nx : ''; }
      out.push({ k: t.inbox ? 'Inbox' : t.rrule ? '반복' : '할 일', type: t.inbox ? 'inbox' : 'task', id, d, title: t.title, sub, sort: t.due });
    }
  }
  if (q && !filt){
    for (const e of eventsAll()) if (has(e.title) || has(e.memo)){
      const d = nextOcc(e) || e.date;
      out.push({ k: '주요 날짜', type: 'day', d, title: e.title, sub: `${mdw(d)}${e.yearly ? ' · 매년' : ''}${e.cal === 'lunar' ? ' · ' + lunEvText(e) : ''}`, sort: d });
    }
    for (const r of routinesAll()) if (has(r.title) || has(r.memo)){
      out.push({ k: '루틴', type: 'routine', id: r.id, title: r.title, sub: `${PART_NAME[r.part]} · ${schedText(r)}`, sort: '' });
    }
    const memos = new Map([...(S.sample ? S.smp.memos : []), ...S.memos]);
    for (const [d, m] of memos) if (m && has(m.text)) out.push({ k: '메모', type: 'day', d, title: snippet(m.text, q), sub: mdw(d), sort: d });
  }
  const shown = out.slice(0, 40);
  $('#qInfo').textContent = !q && !filt ? '할 일 제목, 일별 기록, 주요 날짜, 루틴, 하루 메모에서 찾아요. 분류·중요도·상태로 거를 수도 있어요.'
    : out.length ? `${out.length}개 찾았어요${out.length > shown.length ? ' (앞 40개만 보여요)' : ''}.` : filt ? '거르기에 맞는 할 일이 없어요. 거르기를 풀어 보세요.' : '찾는 말이 들어간 기록이 없어요.';
  $('#qRes').innerHTML = shown.map(x => `<li><button type="button" data-act="qgo" data-type="${x.type}" data-id="${esc(x.id || '')}" data-d="${esc(x.d || '')}"><span class="qk">${x.k}</span><span class="qt">${hiMark(x.title, q)}</span><span class="qs">${hiMark(x.sub, q)}</span></button></li>`).join('');
}
$('#qIn').addEventListener('input', e => runSearch(e.target.value));
for (const id of ['#qCat', '#qPrio', '#qSt']) $(id).addEventListener('change', () => runSearch($('#qIn').value));
// 찾기 칸의 Esc: 글자만 지워지는 대신 창을 닫는다
$('#qIn').addEventListener('keydown', e => { if (e.key === 'Escape'){ e.preventDefault(); $('#qdlg').close(); } });
$('#qform').addEventListener('submit', e => { e.preventDefault(); const b = $('#qRes button'); if (b && $('#qIn').value.trim() && document.activeElement === $('#qIn')) b.click(); else $('#qdlg').close(); });
function goResult(type, id, d){
  $('#qdlg').close();
  if (type === 'inbox'){ openInbox(); return; }
  if (type === 'routine'){ S.openR = id; setView('routine'); scrollTo(0, 0); return; }
  if (type === 'task') S.open = id || null;
  S.cursor = d;
  select(d, type === 'task', true);
  if (!isPhone()) $day.scrollIntoView({ block: 'start' });
}
// ---- Inbox: 날짜 없이 먼저 적어 두는 곳. 날짜를 고르면 달력으로 올라간다 ----
function openInbox(){ renderInbox(); if (!$('#idlg').open) $('#idlg').showModal(); if (!isPhone()) $('#iIn').focus(); }
function closeInbox(){ if ($('#idlg').open) $('#idlg').close(); }
function inboxDates(){
  const T = S.today, wk = addK(T, (6 - wdOf(T) + 7) % 7), o = [[T, '오늘'], [addK(T, 1), '내일']];
  if (wk > addK(T, 1)) o.push([wk, '이번 주말']);
  return o;
}
function renderInbox(){
  const list = inboxList();
  $('#iT').textContent = inboxLeft() ? `Inbox ${inboxLeft()}개` : 'Inbox';
  $('#iList').innerHTML = list.length ? list.map(t => {
    const c = catOf(t.cat), id = esc(t.id), nm = esc(t.title);
    return `<li class="ii${t.done ? ' done' : ''}" style="--cc:${catVar(c)}"><button type="button" class="chk" role="checkbox" aria-checked="${t.done}" data-act="chk" data-id="${id}" aria-label="${nm} 완료">${IC.check}</button>`
      + `<button type="button" class="iit" data-act="edit" data-id="${id}"><span>${nm}</span><small>${esc(c ? c.name : '분류 없음')}${t.prio ? ` · 중요도 ${PRIO[t.prio]}` : ''}${t.steps.length ? ` · 단계 ${t.steps.length}개` : ''}</small></button>`
      + (t.done ? '' : `<span class="igo">${inboxDates().map(([d, n]) => `<button type="button" data-act="inb-set" data-id="${id}" data-d="${d}" aria-label="${n}, ${nm} 옮기기">${n}</button>`).join('')}<input type="date" class="dpick" data-inbd="${id}" min="${S.today}" aria-label="${nm}, 날짜 골라 옮기기"></span>`)
      + '</li>';
  }).join('') : '<li class="iempty">Inbox가 비어 있어요. 위 칸에 떠오르는 것을 먼저 적어 두세요.</li>';
}
function addInbox(){
  const v = $('#iIn').value.trim();
  if (!v) return;
  const t = normTask({ id: uid(), title: v.slice(0, 200), cat: S.set.lastCat && catOf(S.set.lastCat) ? S.set.lastCat : (S.set.cats[0]?.id || ''), start: S.today, due: S.today, inbox: true, created: Date.now() });
  markReal();
  saveTask(t);
  $('#iIn').value = '';
  render(true);
  $('#iIn').focus();
}
$('#iAdd').addEventListener('click', addInbox);
$('#iIn').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229){ e.preventDefault(); addInbox(); } });
$('#iform').addEventListener('submit', e => { e.preventDefault(); closeInbox(); });
document.addEventListener('change', e => { const el = e.target; if (el.matches && el.matches('[data-inbd]') && isK(el.value)) scheduleInbox(el.dataset.inbd, el.value); });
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
  // 이 루틴 타이머가 도는 중이면 지금까지 몫을 먼저 저장해 둔다 (고칠 칸에 보이는 시간 = 타이머 시간)
  if (tmOn(id, d) && TM.t0 && tmCommit(true)) render(true);
  const e = r.log[d] || { n: 0, rest: false, memo: '' }, fut = d > S.today, sec = e.sec || 0, run = tmOn(id, d);
  S.ra = { id, d, memo: e.memo || '', sec };
  $('#raTimer').hidden = d !== S.today;
  $('#raTimerT').textContent = run && TM.t0 ? '타이머 멈춤' : run ? '타이머 계속' : '타이머 시작';
  $('#raStudy').hidden = fut;
  $('#raH').value = Math.floor(sec / 3600);
  $('#raM').value = Math.floor(sec / 60) % 60;
  $('#raStudyS').textContent = (r.mins ? `목표 ${PL.fmtStudy(r.mins * 60)}. ` : '') + (run && TM.t0 ? '타이머가 도는 중이에요. 고친 시간에 지금부터 잰 시간이 더해져요.' : '타이머로 잰 시간이 여기에 쌓여요. 잘못 쟀다면 고쳐 주세요.');
  $('#raT').textContent = r.title;
  $('#raD').textContent = longDate(d) + (d === S.today ? ', 오늘' : '') + (fut ? ' — 앞으로 올 날이라 기록은 그날 남길 수 있어요.' : '');
  $('#raRest').hidden = fut;
  $('#raRest').setAttribute('aria-pressed', String(!!e.rest));
  $('#raRestT').textContent = e.rest ? '쉼 취소' : d === S.today ? '오늘은 쉼' : '이 날은 쉼';
  $('#raMinus').hidden = fut || !(r.goal > 1 && e.n > 0);
  $('#raMinusS').textContent = `지금 ${e.n}/${r.goal}회`;
  $('#raMemoL').hidden = fut;
  $('#raMemo').value = e.memo || '';
  raMoveState();
  $('#radlg').showModal();
}
// ⋯ 창의 순서 줄: 그날 보이는 같은 시간대 루틴 가운데 몇 번째인지, 끝이면 그쪽 단추를 끈다 (혼자면 줄을 숨긴다)
function raMoveState(){
  const a = S.ra, r = a && findRoutine(a.id);
  const vis = r ? routineGroup(r).filter(x => onDay(x, a.d)) : [], i = r ? vis.indexOf(r) : -1;
  $('#raMove').hidden = vis.length < 2 || i < 0;
  if (i < 0) return;
  $('#raMoveS').textContent = `${PART_NAME[r.part]} ${i + 1}/${vis.length}번째`;
  $('#raUp').disabled = i === 0;
  $('#raDown').disabled = i === vis.length - 1;
}
// 창은 열어 둔 채 옮긴다 (여러 칸 옮길 수 있게). 끝에 닿아 단추가 꺼지면 반대쪽 단추로 초점
function raMove(dir){
  const a = S.ra;
  if (!a || !reorderRoutine(a.id, dir, a.d)) return;
  render(true);
  raMoveState();
  const b = $(dir < 0 ? '#raUp' : '#raDown'), c = $(dir < 0 ? '#raDown' : '#raUp');
  if (b.disabled && !c.disabled) c.focus();
}
$('#raUp').addEventListener('click', () => raMove(-1));
$('#raDown').addEventListener('click', () => raMove(1));
const closeRoutineActions = () => { if ($('#radlg').open) $('#radlg').close(); };
// 완료·Esc·뒤로 가기 어느 쪽으로 닫아도 바뀐 메모는 저장
$('#radlg').addEventListener('close', () => {
  const a = S.ra;
  S.ra = null;
  if (!a || a.d > S.today) return;
  // 공부한 시간: 분 단위로 달라졌을 때만 고친다 (초 단위 나머지는 그대로 두려고)
  const hv = Math.round(Number($('#raH').value)), mv = Math.round(Number($('#raM').value));
  const ns = (Number.isFinite(hv) ? clamp(hv, 0, 24) : 0) * 3600 + (Number.isFinite(mv) ? clamp(mv, 0, 59) : 0) * 60;
  if (Math.floor(ns / 60) !== Math.floor(a.sec / 60)) studyRoutine(a.id, a.d, Math.min(86400, ns));
  const v = $('#raMemo').value.trim().slice(0, 300);
  if (v !== a.memo.trim()){ memoRoutine(a.id, a.d, v); render(true); }
});
$('#raform').addEventListener('submit', e => { e.preventDefault(); closeRoutineActions(); });
$('#raRest').addEventListener('click', () => { const a = S.ra; if (a){ closeRoutineActions(); restRoutine(a.id, a.d); } });
$('#raTimer').addEventListener('click', () => { const a = S.ra; if (!a) return; closeRoutineActions(); if (tmOn(a.id) && TM.t0) tmPause(); else tmStart(a.id); });
$('#raMinus').addEventListener('click', () => { const a = S.ra; if (a){ closeRoutineActions(); minusRoutine(a.id, a.d); } });
$('#raEdit').addEventListener('click', () => { const a = S.ra; if (a){ closeRoutineActions(); openRoutineDlg(a.id); } });
// 삭제: 창이 닫히며 메모를 저장하지 않게 S.ra를 먼저 비운다 (지운 루틴이 메모 저장으로 되살아나지 않게)
$('#raDel').addEventListener('click', () => { const a = S.ra; if (!a) return; S.ra = null; closeRoutineActions(); delRoutine(a.id); });

function renderSettings(){
  for (const r of $$('input[name=sWs]')) r.checked = +r.value === S.set.weekStart;
  $('#sHol').checked = S.set.holidays;
  if (!PL.LUNAR_OK) $('#sHolS').textContent = '2026·2027년은 우주항공청 월력요항 기준. 이 브라우저는 음력을 몰라 다른 해에는 설·추석·부처님오신날이 빠져요';
  $('#sLun').checked = S.set.lunar && PL.LUNAR_OK;
  $('#sLun').disabled = !PL.LUNAR_OK;
  if (!PL.LUNAR_OK) $('#sLunS').textContent = '이 브라우저는 음력 계산을 지원하지 않아요';
  $('#sArt').checked = artOn();
  $('#sVib').checked = S.set.vibrate;
  $('#sMotto').checked = S.set.motto;
  $('#sMine').innerHTML = S.set.mottos.map((t, i) => `<li><span>${esc(t)}</span><button type="button" class="btn sm" data-mine-del="${i}" aria-label="‘${esc(t)}’ 지우기">지우기</button></li>`).join('') || '<li class="muted">아직 없어요.</li>';
  $('#sMineAdd').disabled = S.set.mottos.length >= 20;
  $('#sCats').innerHTML = S.set.cats.map(c => `<li><i class="sw" style="--cc:var(--c${c.c})"></i><input value="${esc(c.name)}" maxlength="20" data-cat-name="${esc(c.id)}" aria-label="분류 이름"><select data-cat-color="${esc(c.id)}" aria-label="${esc(c.name)} 색">${COLORS.map((n, i) => `<option value="${i}" ${i === c.c ? 'selected' : ''}>${n}</option>`).join('')}</select><button type="button" class="btn sm danger" data-cat-del="${esc(c.id)}">삭제</button></li>`).join('')
    || '<li class="muted" style="display:block;font-size:14px">분류가 없어요.</li>';
  $('#sStamp').innerHTML = '<legend>루틴을 마치면 찍히는 도장</legend>' + Object.keys(STAMPS).map(k =>
    `<label><input type="radio" name="sStamp" value="${k}" ${S.set.stamp === k ? 'checked' : ''}><span><b class="stampic">${stampSvg(k)}</b>${STAMP_NAME[k]}</span></label>`).join('');
  $('#sStore').textContent = storeText();
  if (CLOUD) $('#sCloudP').textContent = cloudStatusText();
  $('#sMoved').hidden = CLOUD;
  $('#sMovedA').href = HOME_URL;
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
  else if (el.id === 'sLun'){ S.set.lunar = el.checked; saveSet(); render(); }
  else if (el.id === 'sArt'){ setArtOn(el.checked); render(); }
  else if (el.id === 'sMotto'){ S.set.motto = el.checked; saveSet(); render(); }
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
  const md = e.target.closest('[data-mine-del]');
  if (md){
    S.set.mottos.splice(+md.dataset.mineDel, 1);
    saveSet(); renderSettings(); render();
    $('#sMsg').textContent = '내 다짐을 지웠어요.';
    $('#sMineIn').focus();
    return;
  }
  const del = e.target.closest('[data-cat-del]');
  if (del){
    S.set.cats = S.set.cats.filter(c => c.id !== del.dataset.catDel);
    saveSet(); renderSettings(); render();
    $('#sMsg').textContent = '분류를 지웠어요. 그 분류였던 할 일은 ‘분류 없음’으로 보여요.';
  }
});
$('#sMineAdd').addEventListener('click', addMine);
$('#sMineIn').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229){ e.preventDefault(); addMine(); } });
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
const backupText = () => JSON.stringify({ app: 'todo-planner', version: PL.SCHEMA, exportedAt: new Date().toISOString(), docs: currentDocs() }, null, 2);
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
  // 새 판이 배포되어 서비스 워커가 바뀌면(처음 설치는 빼고) 새로 고침을 권한다.
  // 오래 열어 둔 화면이 옛 판으로 기록을 고치면 새 판에서 생긴 항목(예: 루틴 시간)이 빠질 수 있어서다.
  const hadCtl = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadCtl || S.noteAct === 'reload') return;
    S.note = '새 판이 나왔어요. 새로 고침하면 바로 쓸 수 있어요. (열어 둔 옛 화면으로 고치면 새 기능의 기록이 빠질 수 있어요)';
    S.noteAct = 'reload';
    if (S.ready) render(true);
  });
  // 화면을 다시 볼 때 30분에 한 번 새 판이 있는지 물어본다 (브라우저가 스스로 확인하는 것보다 빠르게)
  let swAsked = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - swAsked < 30 * 60000) return;
    swAsked = Date.now();
    navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {});
  });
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
// 단독 파일·Claude 아티팩트로 열었을 때(여러 기기 연동이 없는 곳) 알려 줄 공개 주소. 다른 곳에 배포하면 이 값을 바꾼다
const HOME_URL = 'https://todo-planner.med-study.workers.dev';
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
  if (S.noteAct === 'reload'){ /* 새 판 알림이 먼저 — 덮지 않는다 */ }
  else if (CLOUD_NOTE[s]){ S.note = CLOUD_NOTE[s]; S.noteAct = 'cloud'; }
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
      if (x && y){
        const sec = Math.max(Number(x.sec) || 0, Number(y.sec) || 0);
        log[d] = { ...best, memo: best.memo || x.memo || y.memo || '' };
        if (sec) log[d].sec = sec; else delete log[d].sec;
      } else log[d] = best;
    }
    return { ...win, log };
  }
  if (key.startsWith('m_')){
    const a = String(win.text || ''), b = String(other.text || '');
    const text = !b || a.includes(b) ? a : !a || b.includes(a) ? b : b + '\n\n' + a;   // 먼저 쓴 글 → 나중 글
    return { ...win, text, mood: win.mood || other.mood || 0 };
  }
  // 반복 할 일: 두 기기가 서로 다른 회차를 완료하거나 건너뛰었을 수 있으니 날짜 기록은 합친다 (나머지는 나중에 고친 쪽)
  if (key.startsWith('t_') && win.rrule && other.rrule){
    const merge = (a, b) => { const o = {}; for (const m of [a, b]) if (m && typeof m === 'object') for (const k of Object.keys(m)) if (m[k]) o[k] = true; return o; };
    return { ...win, doneOn: merge(win.doneOn, other.doneOn), skip: merge(win.skip, other.skip) };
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
    case 'tlopen': {                       // 시간표의 블록: 시간표 바로 아래에 그 할 일을 펼치고 보이게
      S.open = S.open === id ? null : id;
      render(true);
      if (S.open) $day.querySelector('.trow.open')?.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
      break;
    }
    case 'skip': skipOcc(id); break;
    case 'inbox': openInbox(); break;
    case 'inb-set': scheduleInbox(id, d); break;
    case 'step': toggleStep(id, +el.dataset.i); break;
    case 'step-del': delStep(id, +el.dataset.i); break;
    case 'edit': openTaskDlg(id); break;
    case 'new': { const raw = $('#qa')?.value || ''; openTaskDlg(null, raw.trim() ? quickPre(raw) : null); break; }
    case 'del': delTask(id); break;
    case 'snooze': { const t = findTask(id); if (t) shiftTask(id, t.start, addK(t.due, 1), `목표 일자를 ${md(addK(t.due, 1))}로 하루 미뤘어요.`); break; }
    case 'to-today': { const t = findTask(id); if (t) shiftTask(id, t.start <= S.today ? t.start : S.today, S.today, '목표 일자를 오늘로 옮겼어요.'); break; }
    case 'ev-new': openEvDlg(null); break;
    case 'ev-edit': openEvDlg(id); break;
    case 'hide-sample': hideSample(); break;
    case 'tlfull': case 'tlfold': { TL_FULL.set(act === 'tlfull'); render(true); const b = $day.querySelector('.tlbar .link'); if (b) b.focus(); break; }
    case 'motto-next': mottoShift++; render(true); $day.querySelector('.mnext')?.focus(); break;
    case 'tm-start': { const sel = $('#tmSel'); if (sel && sel.value) tmStart(sel.value); $day.querySelector('[data-act=tm-pause]')?.focus(); break; }
    case 'tm-pause': { const mini = !!el.closest('#tmini'); tmPause(); (mini ? $('#tmini [data-act=tm-resume]') : $day.querySelector('[data-act=tm-resume]'))?.focus(); break; }
    case 'tm-resume': { const mini = !!el.closest('#tmini'); tmResume(); (mini ? $('#tmini [data-act=tm-pause]') : $day.querySelector('[data-act=tm-pause]'))?.focus(); break; }
    case 'tm-stop': tmStop(); $day.querySelector('#tmSel')?.focus(); break;
    case 'tm-go': S.sel = S.cursor = S.today; S.open = null; if (S.view !== 'day') setView('day'); else render(true); scrollTo(0, 0); $day.querySelector('#secTimer [data-act]')?.focus(); break;
    case 'tm-fix': { const a = TM ? { id: TM.rid, d: TM.d } : null; tmStop(); if (a && findRoutine(a.id)){ openRoutineActions(a.id, a.d); $('#raH').focus(); $('#raH').select(); } break; }
    case 'tltip': TL_TIP.set(false); render(true); toast('안내를 닫았어요. 사용법(?)에서 다시 볼 수 있어요.'); break;
    case 'moved-hide': S.set.movedHide = true; saveSet(); render(true); toast('안내를 닫았어요. 설정의 ‘여러 기기에서 쓰기’에서 다시 볼 수 있어요.'); break;
    case 'settings': openSettings(); break;
    case 'search': openSearch(); break;
    case 'help': openHelp(); break;
    case 'reload': location.reload(); break;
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
    case 'r-up': moveRoutine(id, -1); break;
    case 'r-down': moveRoutine(id, 1); break;
    case 'ropen':
      if (S.view !== 'routine'){ S.openR = id; S.view = 'routine'; try { localStorage.setItem('todo-planner-view', 'routine'); } catch (err) {} render(true); scrollTo(0, 0); }
      else { S.openR = S.openR === id ? null : id; renderBoard(); }
      break;
    case 'tpl': { const [title, part, goal, cat, days] = TEMPLATES[+el.dataset.i][1][+el.dataset.j]; openRoutineDlg(null, { title, part, goal, cat: catOf(cat) ? cat : '', days }); break; }
    case 'tpl-has': { const [title] = TEMPLATES[+el.dataset.i][1][+el.dataset.j]; toast(`‘${title}’ 루틴은 이미 있어요.`); break; }
    case 'tpl-pack': addPack(+el.dataset.i); break;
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
  } else if (el.id === 'qa'){
    const pv = $('#qaP'); if (pv) pv.innerHTML = quickPreview(el.value);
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

/* ---- 시간표에서 끌어 옮기기 · 아래쪽을 끌어 길이 조절 (15분 단위) ----
   - 마우스: 블록을 끌면 옮겨지고, 아래 가장자리를 끌면 길이가 바뀐다
   - 터치: 블록을 꾹 누른 뒤 끌면 옮겨지고(그냥 밀면 화면이 스크롤), 아래 손잡이는 바로 끌 수 있다
   - 키보드: 블록에 포커스를 두고 Alt+↑/↓ 로 옮기기, Alt+Shift+↑/↓ 로 길이 바꾸기
   바탕: 외부 피드백판의 같은 기능. 반복 회차를 옮기면 반복 전체의 시각이 바뀐다 (되돌리기 가능) */
const SNAP = 15;
let TD = null, tdEnd = 0;
const snap15 = v => Math.round(v / SNAP) * SNAP;
const clockOf = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
function setTimeOf(id, at, dur, say, canUndo){
  const t = isOcc(id) ? masterOf(id) : findTask(id);
  if (!t || !t.at) return;
  const old = { at: t.at, dur: t.dur || 60 };
  if (old.at === at && old.dur === dur){ render(true); return; }
  t.at = at; t.dur = dur;
  saveTask(t);
  render(true);
  const series = isOcc(id) ? '반복 전체의 시간을 ' : '';
  if (canUndo) toast(`${series}${say}`, '되돌리기', () => setTimeOf(id, old.at, old.dur, '되돌렸어요.', false));
  else toast(say);
}
// 끄는 동안 바꾸는 것은 transform(옮기기)·높이(길이)와 '떠 있는 시각 표시'뿐이다.
// 손가락이 닿은 블록 안의 글자를 바꾸면 브라우저가 터치를 스크롤로 가로채 버려서, 시각은 따로 띄운 표시에 적는다.
const segOf = g => { try { return JSON.parse(g.dataset.seg).map(([a, b, y, h, gap]) => ({ a, b, y, h, gap: !!gap })); } catch (e) { return [{ a: +g.dataset.h0 * 60, b: +g.dataset.h1 * 60, y: 0, h: (g.dataset.h1 - g.dataset.h0) * TL_H, gap: false }]; } };
function tdPreview(){
  const T = TD, g = T.g, h0 = +g.dataset.h0, h1 = +g.dataset.h1, sg = T.seg || (T.seg = segOf(g)), Y = m => PL.tlY(sg, m);
  let s = T.s0, d = T.d0;
  if (T.mode === 'move') s = clamp(snap15(PL.tlMin(sg, Y(T.s0) + T.dy)), h0 * 60, h1 * 60 - T.d0);
  else d = clamp(snap15(PL.tlMin(sg, Y(T.s0 + T.d0) + T.dy) - T.s0), SNAP, h1 * 60 - T.s0);
  T.s = s; T.d = d;
  const top0 = Y(T.s0) + 1;
  if (T.mode === 'move'){
    const off = Y(s) - Y(T.s0);
    T.el.style.transform = `translateY(${off}px)`;
    T.lab.style.top = Math.max(0, top0 + off - 30) + 'px';
  } else {
    const hh = Math.max(Y(T.s0 + d) - Y(T.s0), 30) - 2;
    T.el.style.height = hh + 'px';
    T.lab.style.top = (top0 + hh + 4) + 'px';
  }
  T.lab.firstChild.nodeValue = `${clockOf(s)}–${clockOf(s + d)} · ${PL.fmtDur(d)}`;
}
function tdActivate(){
  const T = TD;
  if (!T || T.active) return;
  T.active = true;
  T.el.classList.add('dragging');
  T.lab = document.createElement('div');
  T.lab.className = 'tdl';
  T.lab.setAttribute('aria-hidden', 'true');
  T.lab.appendChild(document.createTextNode(`${clockOf(T.s0)}–${clockOf(T.s0 + T.d0)}`));
  T.lab.style.top = Math.max(0, PL.tlY(T.seg || (T.seg = segOf(T.g)), T.s0) - 29) + 'px';
  T.g.appendChild(T.lab);
  try { T.el.setPointerCapture(T.pid); } catch (err) {}
  if (T.type !== 'mouse') buzz();
  document.body.classList.add('tdrag');
}
function tdStop(){
  if (!TD) return;
  clearTimeout(TD.timer);
  TD.el.classList.remove('dragging');
  TD.el.style.transform = '';
  if (TD.lab) TD.lab.remove();
  try { TD.el.releasePointerCapture(TD.pid); } catch (err) {}
  document.body.classList.remove('tdrag');
  TD = null;
}
document.addEventListener('pointerdown', e => {
  if (TD || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const blk = e.target.closest && e.target.closest('.tb');
  if (!blk || e.target.closest('.tk')) return;
  if (blk.classList.contains('rtb')){ rtbHold(e); return; }
  const g = blk.closest('.tlg2');
  if (!g) return;
  const grip = !!e.target.closest('.tbr');
  TD = { id: blk.dataset.id, el: blk, g, mode: grip ? 'size' : 'move', y0: e.clientY, x0: e.clientX, dy: 0, pid: e.pointerId, type: e.pointerType, s0: +blk.dataset.s, d0: +blk.dataset.dur, s: +blk.dataset.s, d: +blk.dataset.dur, active: false, t0: Date.now() };
  if (grip) tdActivate();                                                    // 아래 가장자리는 바로 끌 수 있다
  else if (e.pointerType !== 'mouse') TD.timer = setTimeout(tdActivate, 380);  // 터치는 꾹 눌러야 옮기기 시작
});
// 루틴 블록을 꾹 누르거나(터치) 끌려고 하면(마우스) 한 번 알려 준다
let RH = null;
function rtbHold(e){
  clearTimeout(RH && RH.t);
  RH = { pid: e.pointerId, x: e.clientX, y: e.clientY, mouse: e.pointerType === 'mouse', t: e.pointerType === 'mouse' ? 0 : setTimeout(rtbTell, 450) };
}
function rtbTell(){ RH = null; toast('루틴 블록은 끌어서 옮기지 않아요. 시간은 루틴 창(눌러서 고치기)에서 바꿔요.'); }
document.addEventListener('pointermove', e => {
  if (!RH || e.pointerId !== RH.pid) return;
  const dist = Math.hypot(e.clientX - RH.x, e.clientY - RH.y);
  if (RH.mouse && dist > 6){ rtbTell(); tdEnd = Date.now(); }                // 끌었으면 뒤따르는 click(창 열기)은 무시
  else if (!RH.mouse && dist > 8){ clearTimeout(RH.t); RH = null; }          // 손가락이 움직이면 스크롤
});
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, e => { if (RH && e.pointerId === RH.pid){ clearTimeout(RH.t); RH = null; } });
document.addEventListener('pointermove', e => {
  if (!TD || e.pointerId !== TD.pid) return;
  const dy = e.clientY - TD.y0, dist = Math.hypot(e.clientX - TD.x0, dy);
  if (!TD.active){
    if (TD.type === 'mouse'){ if (dist > 4) tdActivate(); else return; }
    else { if (dist > 8) tdStop(); return; }                                // 꾹 누르기 전에 손가락이 움직이면 스크롤
  }
  TD.dy = dy;
  tdPreview();
});
document.addEventListener('touchmove', e => { if (TD && TD.active) e.preventDefault(); }, { passive: false });
document.addEventListener('pointerup', e => {
  if (!TD || e.pointerId !== TD.pid) return;
  const T = TD, moved = T.active && (T.s !== T.s0 || T.d !== T.d0), tap = T.mode === 'size' && T.active && Math.abs(T.dy) < 4 && Date.now() - T.t0 < 400;
  tdStop();
  if (tap){ const b = $('.tbb', T.el); if (b) b.click(); return; }       // 아래 가장자리를 그냥 눌렀다 뗀 것은 '열기'
  if (!T.active) return;
  tdEnd = Date.now();                                                       // 끌기 직후의 click(열기)은 무시
  if (!moved){ render(true); return; }
  TL_TIP.set(false);
  setTimeOf(T.id, clockOf(T.s), T.d, T.mode === 'move' ? `${clockOf(T.s)}–${clockOf(T.s + T.d)}로 옮겼어요.` : `${clockOf(T.s)}–${clockOf(T.s + T.d)}(${PL.fmtDur(T.d)})로 바꿨어요.`, true);
});
document.addEventListener('pointercancel', e => { if (TD && e.pointerId === TD.pid){ const was = TD.active; tdStop(); if (was) render(true); } });
document.addEventListener('click', e => { if (Date.now() - tdEnd < 350){ e.stopImmediatePropagation(); e.preventDefault(); } }, true);
document.addEventListener('contextmenu', e => { if (TD && TD.active) e.preventDefault(); });
document.addEventListener('keydown', e => {
  if (!e.altKey || e.metaKey || e.ctrlKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  const b = e.target.closest && e.target.closest('.tb .tbb');
  if (!b) return;
  const blk = b.closest('.tb'), g = blk.closest('.tlg2');
  if (blk.classList.contains('rtb')){ e.preventDefault(); toast('루틴 블록의 시간은 루틴 창에서 바꿔요.'); return; }
  if (!g) return;
  e.preventDefault();
  const s = +blk.dataset.s, d = +blk.dataset.dur, dir = e.key === 'ArrowUp' ? -SNAP : SNAP, h0 = +g.dataset.h0, h1 = +g.dataset.h1;
  const id = blk.dataset.id;
  let ns = s, nd = d;
  if (e.shiftKey) nd = clamp(d + dir, SNAP, h1 * 60 - s); else ns = clamp(s + dir, h0 * 60, h1 * 60 - d);
  if (ns === s && nd === d) return;
  TL_TIP.set(false);
  setTimeOf(id, clockOf(ns), nd, `${clockOf(ns)}–${clockOf(ns + nd)}로 ${e.shiftKey ? '바꿨어요' : '옮겼어요'}.`, true);
  const nb = $day.querySelector(`.tb[data-id="${CSS.escape(id)}"] .tbb`);
  if (nb) nb.focus();
});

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
  else if (e.code === 'KeyI'){ e.preventDefault(); openInbox(); }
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
  if (!tg.closest || !tg.closest('#board,#day') || tg.closest('input,textarea,select,.fig,.scroll,.tlg2')) return;
  swipe = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
}, { passive: true });
document.addEventListener('touchend', e => {
  if (!swipe) return;
  const t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y, dt = Date.now() - swipe.t;
  swipe = null;
  if (dt > 700 || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.6 || S.view === 'routine') return;
  move(dx < 0 ? 1 : -1);
}, { passive: true });
// 1분마다 시간표의 '지금' 선과 '지남' 표시를 갱신 (하루 화면에서 무언가를 누르거나 쓰는 중이면 건드리지 않는다)
setInterval(() => {
  if (!S.ready || S.sel !== S.today || document.hidden || TD || !$day.querySelector('.tlg2')) return;
  const a = document.activeElement;
  if (a && a !== document.body && $day.contains(a)) return;
  renderDay(false);
}, 60000);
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
