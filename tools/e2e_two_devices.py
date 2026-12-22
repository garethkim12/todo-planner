# 기기 연결 전체 시험 (선택): wrangler dev(로컬 Cloudflare)를 띄우고, 브라우저 두 대(PC·휴대폰)로 실제 화면을 눌러 본다
#   준비: npm install · pip install playwright · python -m playwright install chromium
#   실행: python tools/e2e_two_devices.py      (설치된 크롬을 쓰려면 CHROME=/경로/chrome 을 함께)
import datetime, glob, json, os, pathlib, re, base64, signal, sqlite3, subprocess, sys, tempfile, time, urllib.request, urllib.error
from playwright.sync_api import sync_playwright

ROOT = str(pathlib.Path(__file__).resolve().parent.parent)
PORT = 8787
BASE = f'http://localhost:{PORT}'
state = tempfile.mkdtemp(prefix='wstate-')
results, errs, foreign = [], [], set()

def check(name, cond, detail=''):
    results.append((name, bool(cond)))
    print(('✔ ' if cond else '✖ ') + name + (f'  [{detail}]' if detail else ''), flush=True)

# ---- 로컬 서버 ----
env = dict(os.environ, WRANGLER_SEND_METRICS='false', NO_PROXY='localhost,127.0.0.1')
dev = subprocess.Popen(['npx', 'wrangler', 'dev', '--port', str(PORT), '--ip', '127.0.0.1', '--persist-to', state,
                        '--var', 'TURNSTILE_SITE_KEY:test-site-key', '--var', 'OPERATOR_CONTACT:owner@example.com'],
                       cwd=ROOT, env=env, stdout=open('/tmp/e2e_wrangler.log', 'w'), stderr=subprocess.STDOUT, start_new_session=True)
# 이미 다른 서버가 그 포트를 쓰고 있으면 시험이 엉뚱한 서버를 보게 된다 → 먼저 확인
try:
    urllib.request.urlopen(f'http://127.0.0.1:{PORT}/api/health', timeout=2); sys.exit('port busy: another dev server is running')
except urllib.error.URLError: pass
for _ in range(60):
    try:
        if json.load(urllib.request.urlopen(f'http://127.0.0.1:{PORT}/api/health', timeout=2)).get('ok'): break
    except Exception: time.sleep(1)
else:
    dev.kill(); sys.exit('wrangler dev did not start')

def db_rows(sql, *args):
    files = glob.glob(os.path.join(state, 'v3', 'd1', '**', '*.sqlite'), recursive=True)
    out = []
    for f in files:
        con = sqlite3.connect(f'file:{f}?mode=ro', uri=True)
        try: out += con.execute(sql, args).fetchall()
        except sqlite3.OperationalError: pass
        con.close()
    return out

FAKE_TURNSTILE = """
window.turnstile = {
  render(el, o){ const b = document.createElement('button'); b.type = 'button'; b.id = 'fakeTs'; b.textContent = '사람입니다';
    b.addEventListener('click', () => o.callback('fake-token')); el.append(b); window.__tsSize = o.size; return 'w1'; },
  reset(){}, remove(){}
};"""

def new_device(b, mobile):
    vp = {'width': 390, 'height': 844} if mobile else {'width': 1280, 'height': 860}
    ctx = b.new_context(viewport=vp, locale='ko-KR', timezone_id='Asia/Seoul', is_mobile=mobile, has_touch=mobile,
                        permissions=['clipboard-read', 'clipboard-write'])
    ctx.route('https://challenges.cloudflare.com/**', lambda r: r.fulfill(status=200, content_type='text/javascript', body=FAKE_TURNSTILE))
    return ctx

def page(ctx, url=BASE):
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' else None)
    pg.on('request', lambda r: foreign.add(r.url.split('?')[0]) if not r.url.startswith(BASE) and not r.url.startswith('data:') else None)
    pg.goto(url); pg.wait_for_timeout(900)
    return pg

def open_cloud(pg):
    pg.click('[data-act="settings"]'); pg.wait_for_timeout(250)
    pg.click('#sdlg [data-act="cloud"]'); pg.wait_for_timeout(350)

def close_cloud(pg):
    if pg.evaluate("document.getElementById('cdlg').open"):
        pg.click('#cform button[type=submit]'); pg.wait_for_timeout(200)

def day_text(pg): return pg.inner_text('#day')

def sync_now(pg, timeout=10000):
    with pg.expect_response(lambda r: '/api/sync' in r.url and r.request.method == 'POST', timeout=timeout):
        pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    pg.wait_for_timeout(600)

def wait_push(pg, action, timeout=10000):
    with pg.expect_response(lambda r: '/api/sync' in r.url and r.request.method == 'POST', timeout=timeout):
        action()
    pg.wait_for_timeout(600)

def add_task(pg, title):
    pg.fill('#qa', title); pg.keyboard.press('Enter'); pg.wait_for_timeout(350)

def label(pg): return pg.inner_text('#sync').strip()

def blur(pg):
    pg.evaluate('document.activeElement && document.activeElement.blur()'); pg.wait_for_timeout(250)

def idb_doc(pg, key):
    return pg.evaluate('''key => new Promise(res => { const r = indexedDB.open('todo-planner'); r.onsuccess = () => {
      const g = r.result.transaction('kv').objectStore('kv').get('docs'); g.onsuccess = () => res((g.result || {})[key] || null); }; })''', key)

try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
        A_ctx, B_ctx = new_device(b, False), new_device(b, True)
        A = page(A_ctx); B = page(B_ctx)

        # ---------- 1. 처음 상태 ----------
        check('PC: 처음엔 이 기기에 저장', '이 기기' in label(A), label(A))
        A.click('[data-act="settings"]'); A.wait_for_timeout(250)
        check('설정에 여러 기기에서 쓰기 칸이 보인다', A.is_visible('#sCloud'))
        check('저장 설명에 기기 연결 안내', '연결 코드' in A.inner_text('#sStore'), A.inner_text('#sStore')[:40])
        A.keyboard.press('Escape'); A.wait_for_timeout(200)
        add_task(A, '회의 준비하기'); add_task(A, '보고서 쓰기')
        check('PC에 할 일 두 개', '회의 준비하기' in day_text(A) and '보고서 쓰기' in day_text(A))
        check('연결 전: "이 기기에만 저장" 백업 알림', '이 기기에만 저장되고 있어요' in day_text(A))

        # ---------- 2. PC에서 연결 코드 만들기 (사람 확인·동의 전에는 버튼이 꺼져 있다) ----------
        open_cloud(A)
        check('연결 창: 처음 안내', A.is_visible('[data-c="go-create"]') and A.is_visible('[data-c="go-join"]'))
        A.click('[data-c="go-create"]'); A.wait_for_timeout(700)
        check('만들기 버튼: 동의·확인 전 꺼짐', A.is_disabled('#cGo'))
        A.check('#cAgree'); A.wait_for_timeout(150)
        check('만들기 버튼: 동의만으로는 아직 꺼짐 (사람 확인 필요)', A.is_disabled('#cGo'))
        A.click('#fakeTs'); A.wait_for_timeout(150)
        check('만들기 버튼: 둘 다 하면 켜짐', A.is_enabled('#cGo'))
        A.click('#cGo')
        A.wait_for_selector('#cCode', timeout=15000); A.wait_for_timeout(800)
        code = A.inner_text('#cCode').strip()
        check('연결 코드 모양: 4자리 7묶음', re.fullmatch(r'([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}', code) is not None, code)
        check('QR 코드 그림', A.locator('#cQr svg').count() == 1)
        A.click('[data-c="copy-code"]'); A.wait_for_timeout(200)
        check('코드 복사', A.evaluate('navigator.clipboard.readText()') == code)
        close_cloud(A)
        check('PC: 모든 기기에 저장', label(A) == '모든 기기에 저장', label(A))
        check('연결 후: 백업 알림이 사라짐', '이 기기에만 저장되고 있어요' not in day_text(A))

        # 서버(D1)에는 암호문만
        accts = db_rows('SELECT id FROM accounts')
        docs = db_rows('SELECT kid, blob FROM docs')
        plain = False
        for kid, blob in docs:
            if kid.startswith(('t_', 'm_', 'r_', 'e_', 'settings')): plain = True
            if blob:
                raw = base64.b64decode(blob)
                if '회의'.encode() in raw or b'"title"' in raw: plain = True
        check('서버에 계정 1개·문서 저장됨', len(accts) == 1 and len(docs) >= 2, f'docs={len(docs)}')
        check('서버 문서에 할 일 이름·키가 그대로 없음 (암호화됨)', not plain)

        # ---------- 3. 휴대폰에서 코드로 연결 (이 기기에만 있던 기록도 합쳐짐) ----------
        add_task(B, '휴대폰에서 만든 할 일')
        open_cloud(B); B.click('[data-c="go-join"]'); B.wait_for_timeout(300)
        B.fill('#cIn', code.lower().replace('-', ' '))
        check('휴대폰: 이 기기 기록이 있으면 "내가 만든 코드" 확인', B.locator('#cMine').count() == 1)
        B.click('#cGo'); B.wait_for_timeout(500)
        check('확인 안 하면 연결 안 됨', 'cMine' in (B.evaluate('document.activeElement.id') or '') or '표시해' in B.inner_text('#cMsg'))
        B.check('#cMine'); B.click('#cGo')
        B.wait_for_selector('#cStat', timeout=15000); B.wait_for_timeout(1200)
        close_cloud(B)
        t = day_text(B)
        check('휴대폰: PC 할 일을 받음', '회의 준비하기' in t and '보고서 쓰기' in t)
        check('휴대폰: 자기 할 일도 남음', '휴대폰에서 만든 할 일' in t)
        check('휴대폰: 모든 기기에 저장', label(B) == '모든 기기에 저장', label(B))
        sync_now(A)
        check('PC: 휴대폰 할 일을 받음', '휴대폰에서 만든 할 일' in day_text(A))

        # ---------- 4. 고치기·완료·지우기 전파 ----------
        wait_push(A, lambda: A.click('[data-act="chk"][aria-label="회의 준비하기 완료"]'))
        sync_now(B)
        check('PC에서 완료 → 휴대폰도 완료', B.get_attribute('[data-act="chk"][aria-label="회의 준비하기 완료"]', 'aria-checked') == 'true')
        B.click('[data-act="open"]:has-text("보고서 쓰기")'); B.wait_for_timeout(300)
        wait_push(B, lambda: B.click('[data-act="del"]'))
        sync_now(A)
        check('휴대폰에서 삭제 → PC에서도 사라짐', '보고서 쓰기' not in day_text(A))

        # ---------- 5. 오프라인 + 같은 날 메모를 두 기기에서 따로 → 합쳐짐 ----------
        B_ctx.set_offline(True)
        B.fill('#memo', '휴대폰에서 쓴 메모'); B.wait_for_timeout(3600)
        check('휴대폰 오프라인 표시', '오프라인' in label(B), label(B))
        wait_push(A, lambda: A.fill('#memo', 'PC에서 쓴 메모'))
        with B.expect_response(lambda r: '/api/sync' in r.url, timeout=10000):
            B_ctx.set_offline(False)
        B.wait_for_timeout(3500)
        sync_now(A)
        ma, mb = A.input_value('#memo'), B.input_value('#memo')
        check('메모 합치기: 쓰던 칸에도 두 글이 모두 보임 (PC)', '휴대폰에서 쓴 메모' in ma and 'PC에서 쓴 메모' in ma, ma.replace('\n', '⏎'))
        check('메모 합치기: 두 기기가 같음', ma == mb, mb.replace('\n', '⏎'))
        import datetime
        today = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).strftime('%Y-%m-%d')
        da, dbb = idb_doc(A, 'm_' + today), idb_doc(B, 'm_' + today)
        check('메모 합치기: 기기 저장소(IndexedDB)도 같음', da and dbb and da['text'] == dbb['text'] == ma, str(da)[:80])
        check('휴대폰 다시 모든 기기에 저장', label(B) == '모든 기기에 저장', label(B))
        blur(A); blur(B)

        # ---------- 5-2. 반복 할 일(v3.2): 두 기기가 서로 다른 회차를 완료 → 둘 다 남음 / 시간표에서 옮긴 시각도 전파 ----------
        tomorrow = (datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))) + datetime.timedelta(days=1)).strftime('%Y-%m-%d')
        wait_push(A, lambda: add_task(A, '매일 스트레칭 7시'))
        sync_now(B)
        rid = A.evaluate("[...document.querySelectorAll('#day .tb')].find(b => b.textContent.includes('스트레칭'))?.dataset.id || ''")
        mid = rid.split('@')[0]
        check('반복 할 일 전파: 휴대폰 시간표에 오늘 회차', B.locator('#day .tb:has-text("스트레칭")').count() == 1, rid)
        B_ctx.set_offline(True)
        B.click('#day .tb:has-text("스트레칭") .tk'); B.wait_for_timeout(600)
        blur(A); A.keyboard.press('ArrowRight'); A.wait_for_timeout(400)          # PC는 내일로
        wait_push(A, lambda: A.click('#day .tb:has-text("스트레칭") .tk'))
        with B.expect_response(lambda r: '/api/sync' in r.url, timeout=10000):
            B_ctx.set_offline(False)
        B.wait_for_timeout(3500)
        sync_now(A)
        ra, rb = idb_doc(A, 't_' + mid) or {}, idb_doc(B, 't_' + mid) or {}
        check('반복 회차 합치기: 두 기기 모두 오늘·내일 완료', set(ra.get('doneOn', {})) == {today, tomorrow} == set(rb.get('doneOn', {})), f"A={sorted(ra.get('doneOn', {}))} B={sorted(rb.get('doneOn', {}))}")
        A.keyboard.press('ArrowLeft'); A.wait_for_timeout(400)
        check('PC 오늘 화면: 휴대폰에서 한 완료가 보임', A.get_attribute('#day .tb:has-text("스트레칭") .tk', 'aria-checked') == 'true')
        A.focus('#day .tb:has-text("스트레칭") .tbb')
        wait_push(A, lambda: A.keyboard.press('Alt+ArrowDown'))
        sync_now(B)
        check('시간표에서 옮긴 시각 전파 (07:15)', '07:15' in B.inner_text('#day .tb:has-text("스트레칭") .tbm'), B.inner_text('#day .tb:has-text("스트레칭") .tbm'))
        blur(A); blur(B)

        # ---------- 5-3. 루틴 순서·삭제(v3.3): PC에서 위로 옮긴 순서와 ⋯ 창에서 지운 것이 휴대폰에도 ----------
        def new_routine(pg, title):
            pg.locator('[data-act="view"][data-v="routine"]:visible').first.click(); pg.wait_for_timeout(250)
            pg.click('#board [data-act="r-new"]'); pg.wait_for_timeout(200)
            pg.fill('#rTitle', title); pg.click('#rParts label:has(input[value="am"])')
            pg.click('#rform button[type=submit]'); pg.wait_for_timeout(300)
        def day_routines(pg): return [t.strip() for t in pg.locator('#day #secRoutine .rname').all_inner_texts()]
        def routine_id(pg, title): return pg.evaluate("t => [...document.querySelectorAll('#board .rtitle')].find(b => b.textContent.trim() === t)?.dataset.id || ''", title)
        new_routine(A, '물 마시기')
        wait_push(A, lambda: new_routine(A, '책 읽기'))
        sync_now(B)
        check('루틴 전파: 휴대폰 순서 = 만든 순서', day_routines(B)[:2] == ['물 마시기', '책 읽기'], day_routines(B))
        bk, wt = routine_id(A, '책 읽기'), routine_id(A, '물 마시기')
        A.click(f'#board .rtitle[data-id="{bk}"]'); A.wait_for_timeout(250)
        wait_push(A, lambda: A.click(f'#board [data-act="r-up"][data-id="{bk}"]'))
        sync_now(B)
        check('루틴 순서 전파: 휴대폰도 책 읽기가 위', day_routines(B)[:2] == ['책 읽기', '물 마시기'], day_routines(B))
        A.click(f'#day [data-act="rmore"][data-id="{wt}"]'); A.wait_for_timeout(250)
        wait_push(A, lambda: A.click('#raDel'))
        sync_now(B)
        check('루틴 삭제 전파: 휴대폰에서도 사라짐', '물 마시기' not in day_routines(B) and '책 읽기' in day_routines(B), day_routines(B))
        check('루틴 삭제: 서버에도 남지 않음(두 기기 저장소 모두 없음)', idb_doc(A, 'r_' + wt) is None and idb_doc(B, 'r_' + wt) is None)
        blur(A); blur(B)

        # ---------- 5-4. 루틴 시간·공부 시간(v3.7): PC에서 정한 시간이 휴대폰 시간표에 / 같은 날 기록을 따로 고치면 도장은 많이 한 쪽, 공부 시간은 큰 쪽 ----------
        A.click(f'#board .rtitle[data-id="{bk}"]'); A.wait_for_timeout(250)
        A.click(f'#board [data-act="r-edit"][data-id="{bk}"]'); A.wait_for_timeout(250)
        A.fill('#rAt', '20:00'); A.select_option('#rMins', '60')
        wait_push(A, lambda: A.click('#rform button[type=submit]'))
        sync_now(B)
        rb = idb_doc(B, 'r_' + bk) or {}
        check('루틴 시간 전파: 휴대폰 저장소에 20:00·60분', rb.get('at') == '20:00' and rb.get('mins') == 60, f"{rb.get('at')} {rb.get('mins')}")
        check('루틴 시간 전파: 휴대폰 하루 시간표에 루틴 블록', '책 읽기' in ' '.join(B.locator('#day #secTime .rtb').all_inner_texts()))
        today = A.evaluate("() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }")
        A_ctx.set_offline(True); B_ctx.set_offline(True); A.wait_for_timeout(300)
        A.click(f'#day #secRoutine [data-act="rmore"][data-id="{bk}"]'); A.wait_for_timeout(250)
        A.fill('#raH', '0'); A.fill('#raM', '40'); A.click('#raform button[type=submit]'); A.wait_for_timeout(400)
        B.click(f'#day #secRoutine [data-act="rtap"][data-id="{bk}"]'); B.wait_for_timeout(400)
        la, lb = (idb_doc(A, 'r_' + bk) or {}).get('log', {}).get(today, {}), (idb_doc(B, 'r_' + bk) or {}).get('log', {}).get(today, {})
        check('따로 고친 뒤: PC는 공부 40분·도장 없음, 휴대폰은 도장만', la.get('sec') == 2400 and not la.get('n') and lb.get('n') == 1 and not lb.get('sec'), f'{la} / {lb}')
        A_ctx.set_offline(False); B_ctx.set_offline(False); A.wait_for_timeout(1500)
        sync_now(A); sync_now(B); sync_now(A)
        la, lb = (idb_doc(A, 'r_' + bk) or {}).get('log', {}).get(today, {}), (idb_doc(B, 'r_' + bk) or {}).get('log', {}).get(today, {})
        check('합친 뒤 두 기기 같음: 도장 1번 + 공부 40분', la.get('n') == 1 and la.get('sec') == 2400 and lb.get('n') == 1 and lb.get('sec') == 2400, f'{la} / {lb}')
        blur(A); blur(B)

        # ---------- 6. 연결 링크(#join=)로 열기: 묻기만 하고 자동 연결 안 함 ----------
        C_ctx = new_device(b, True)
        C = page(C_ctx, BASE + '/#join=' + code)
        check('연결 링크: 연결 창이 열리고 코드가 채워짐', C.evaluate("document.getElementById('cdlg').open") and C.input_value('#cIn') == code)
        check('연결 링크: 주소에서 코드가 지워짐', C.evaluate('location.hash') == '')
        check('연결 링크: 누르기 전엔 연결 안 됨', '이 기기' in label(C), label(C))
        C_ctx.close()

        # ---------- 7. 코드 바꾸기 → 다른 기기는 끊김 → 새 코드로 다시 연결 ----------
        open_cloud(A); A.click('[data-c="go-rotate"]'); A.wait_for_timeout(700)
        A.click('#fakeTs'); A.click('#cGo')
        A.wait_for_selector('#cCode', timeout=15000); A.wait_for_timeout(1500)
        code2 = A.inner_text('#cCode').strip()
        check('새 코드가 다름', code2 != code and len(code2) == 34, code2)
        close_cloud(A)
        check('예전 계정은 지워짐', len(db_rows('SELECT id FROM accounts')) == 1)
        sync_now(B)
        check('휴대폰: 연결 끊김 표시', '멈춤' in label(B) and B.locator('#day .banner.note [data-act="cloud"]').count() == 1, label(B))
        B.click('#day .banner.note [data-act="cloud"]'); B.wait_for_timeout(300)
        B.click('[data-c="relink"]'); B.wait_for_timeout(300)
        B.fill('#cIn', code2)
        if B.locator('#cMine').count(): B.check('#cMine')
        B.click('#cGo'); B.wait_for_selector('#cStat', timeout=15000); B.wait_for_timeout(1000)
        close_cloud(B)
        check('휴대폰: 새 코드로 다시 연결', label(B) == '모든 기기에 저장' and '회의 준비하기' in day_text(B), label(B))

        # ---------- 8. 같은 기기에서 두 번째 탭 ----------
        A2 = page(A_ctx)
        check('두 번째 탭: 다른 탭에서 열려 있다는 안내', A2.evaluate("document.getElementById('tabdlg').open") and '다른 탭' in A2.inner_text('#tabT'))
        A2.click('#tabGo'); A2.wait_for_timeout(1500)
        check('두 번째 탭: 여기서 쓰기 → 앱이 열림', not A2.evaluate("document.getElementById('tabdlg').open") and '회의 준비하기' in day_text(A2))
        A.wait_for_timeout(300)
        check('첫 번째 탭: 멈췄다는 안내', A.evaluate("document.getElementById('tabdlg').open") and '쓰기 시작' in A.inner_text('#tabT'))
        A2.close(); A.wait_for_timeout(300)
        A.click('#tabGo'); A.wait_for_timeout(1500)
        check('첫 번째 탭: 새로고침하면 다시 씀', not A.evaluate("document.getElementById('tabdlg').open") and label(A) == '모든 기기에 저장', label(A))

        # ---------- 9. 오프라인으로 새로고침해도 앱이 열린다 (서비스 워커) ----------
        check('서비스 워커가 화면을 맡음', A.evaluate('!!navigator.serviceWorker.controller'))
        A_ctx.set_offline(True)
        A.reload(); A.wait_for_timeout(1500)
        check('오프라인 새로고침: 앱이 열리고 기록이 보임', '회의 준비하기' in day_text(A))
        A_ctx.set_offline(False); A.wait_for_timeout(1500)

        # ---------- 10. 서버 기록 모두 지우기 → 휴대폰은 끊김, 기록은 각 기기에 남음 ----------
        open_cloud(A); A.click('[data-c="go-erase"]'); A.wait_for_timeout(200)
        check('지우기 버튼: 동의 전 꺼짐', A.is_disabled('#cGo'))
        A.check('#cSure'); A.click('#cGo'); A.wait_for_timeout(1500)
        close_cloud(A)
        check('PC: 다시 이 기기에 저장, 기록은 남음', '이 기기' in label(A) and '회의 준비하기' in day_text(A), label(A))
        check('서버: 계정·문서 모두 사라짐', len(db_rows('SELECT id FROM accounts')) == 0 and len(db_rows('SELECT kid FROM docs')) == 0)
        sync_now(B)
        check('휴대폰: 연결 끊김', '멈춤' in label(B), label(B))

        # ---------- 11. 이 기기 연결 끊기 + 이 기기 기록도 지우기 ----------
        open_cloud(B); B.click('[data-c="go-unlink"]'); B.wait_for_timeout(200)
        B.check('#cWipe'); B.click('[data-c="unlink"]'); B.wait_for_timeout(800)
        close_cloud(B)
        check('휴대폰: 연결 끊고 기록도 지움', '이 기기' in label(B) and '회의 준비하기' not in day_text(B), label(B))

        # ---------- 12. 개인정보 처리방침 ----------
        P = page(A_ctx, BASE + '/privacy.html'); P.wait_for_timeout(600)
        check('처리방침: 주소 정리(/privacy)와 운영자 연락처', P.url.endswith('/privacy') and P.inner_text('#contactBox') == 'owner@example.com', P.url)
        P.close()

        # ---------- 13. 휴대폰 좁은 화면에서 사람 확인 창은 작은 크기 ----------
        D_ctx = b.new_context(viewport={'width': 320, 'height': 640}, locale='ko-KR', is_mobile=True, has_touch=True)
        D_ctx.route('https://challenges.cloudflare.com/**', lambda r: r.fulfill(status=200, content_type='text/javascript', body=FAKE_TURNSTILE))
        D = page(D_ctx); open_cloud(D); D.click('[data-c="go-create"]'); D.wait_for_timeout(800)
        check('320px 화면: Turnstile compact', D.evaluate('window.__tsSize') == 'compact', D.evaluate('window.__tsSize'))
        overflow = D.evaluate("document.getElementById('cdlg').scrollWidth > document.getElementById('cdlg').clientWidth + 1")
        check('320px 화면: 연결 창이 옆으로 넘치지 않음', not overflow)
        D_ctx.close()
        b.close()
finally:
    os.killpg(dev.pid, signal.SIGTERM)   # npx → wrangler → workerd 모두 끄기
    try: dev.wait(10)
    except Exception: os.killpg(dev.pid, signal.SIGKILL)

bad_foreign = sorted(u for u in foreign if 'challenges.cloudflare.com' not in u)
check('외부 요청 없음 (Google Fonts 등)', not bad_foreign, ', '.join(bad_foreign)[:200])
csp = [e for e in errs if 'Content Security Policy' in e or 'Refused to' in e]
check('CSP 위반 없음', not csp, ' | '.join(csp)[:300])
other = [e for e in errs if e not in csp and 'Failed to load resource' not in e]
check('스크립트 오류 없음', not other, ' | '.join(other)[:400])
print(f'\n{sum(ok for _, ok in results)}/{len(results)} 통과')
