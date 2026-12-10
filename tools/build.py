#!/usr/bin/env python3
"""투두 플래너 배포본 만들기

app/planner.html (한 파일짜리 앱 원본) → public/index.html, public/app.js, public/sw.js

  python3 tools/build.py

하는 일
  1. 원본 안의 <script> 하나를 public/app.js로 꺼낸다.
     (보안 머리글 CSP가 '이 사이트의 파일로 된 스크립트만' 허용하기 때문)
  2. Google Fonts 대신 이 사이트의 글꼴(/fonts/fonts.css)을 쓰게 바꾼다.
  3. 홈 화면 앱 설정과 '기기 연결 켜기' 표시(<meta name="planner-cloud">)를 넣는다.
  4. 파일 내용으로 버전값(해시)을 만들어 app.js?v=… 와 sw.js에 넣는다.
     내용이 바뀌면 주소가 바뀌어, 브라우저가 예전 파일을 쓰는 일이 없다.
public/ 안의 다른 파일(글꼴, 아이콘, 개인정보 처리방침 등)은 직접 고치는 파일이라 건드리지 않는다.
"""
import hashlib
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'app' / 'planner.html'
PUB = ROOT / 'public'
SW_TEMPLATE = ROOT / 'tools' / 'sw.template.js'


def short_hash(*parts: bytes, n: int = 10) -> str:
    """여러 내용을 합쳐 SHA-256 → 앞 n자리 (버전값으로 쓴다)"""
    h = hashlib.sha256()
    for p in parts:
        h.update(p)
    return h.hexdigest()[:n]


def main() -> int:
    html = SRC.read_text(encoding='utf-8')

    # 1) 스크립트 꺼내기: 원본에는 <script>가 딱 하나 있어야 한다
    if html.count('<script') != 1:
        sys.exit('원본에 <script>가 하나가 아니에요. build.py를 고쳐야 해요.')
    m = re.search(r'<script>\n?(.*?)</script>', html, re.S)
    if not m:
        sys.exit('<script> … </script>를 찾지 못했어요.')
    js = m.group(1)
    if re.search(r'\son[a-z]+="', html.replace(m.group(0), '')):
        sys.exit('HTML에 onclick= 같은 인라인 이벤트가 있어요. CSP 때문에 동작하지 않으니 스크립트로 옮겨 주세요.')

    # 2) 글꼴: Google Fonts 세 줄 → 이 사이트의 글꼴
    google = re.compile(
        r'<link rel="preconnect" href="https://fonts\.googleapis\.com">\n'
        r'<link rel="preconnect" href="https://fonts\.gstatic\.com" crossorigin>\n'
        r'<link rel="stylesheet" href="https://fonts\.googleapis\.com/css2\?[^"]+">')
    if len(google.findall(html)) != 1:
        sys.exit('Google Fonts 줄을 찾지 못했어요.')
    fonts_css = (PUB / 'fonts' / 'fonts.css').read_bytes()
    v_css = short_hash(fonts_css)
    html = google.sub(f'<link rel="stylesheet" href="/fonts/fonts.css?v={v_css}">', html)

    # 3) 머리 부분: 설명, 기기 연결 켜기, 홈 화면 앱 설정
    head = '''<title>투두 플래너</title>
<meta name="description" content="달력, 할 일, 주간 계획, 루틴 도장을 한곳에서. 가입 없이 무료로 쓰고, 연결 코드로 PC와 휴대폰이 같은 기록을 써요.">
<meta property="og:type" content="website">
<meta property="og:title" content="투두 플래너">
<meta property="og:description" content="달력, 할 일, 주간 계획, 루틴 도장을 한곳에서. 가입 없이 무료로 쓰는 플래너.">
<!-- 이 표시가 있으면 '여러 기기에서 쓰기(기기 연결)'가 켜진다 -->
<meta name="planner-cloud" content="1">
<!-- 홈 화면 앱(PWA) 설정: 설치 정보, 아이콘, 아이폰 전용 설정 -->
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="투두 플래너">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">'''
    if html.count('<title>투두 플래너</title>') != 1:
        sys.exit('<title>을 찾지 못했어요.')
    html = html.replace('<title>투두 플래너</title>', head)

    # 4) 스크립트 자리에 파일 주소 (버전값 포함)
    js_bytes = js.encode('utf-8')
    v_js = short_hash(js_bytes)
    html = html.replace(m.group(0), f'<script src="/app.js?v={v_js}"></script>')

    (PUB / 'index.html').write_text(html, encoding='utf-8')
    (PUB / 'app.js').write_text(js, encoding='utf-8')

    # 5) 서비스 워커: 미리 보관할 파일 목록과 버전
    files = ['/', f'/app.js?v={v_js}', f'/fonts/fonts.css?v={v_css}', '/manifest.webmanifest',
             '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png', '/icons/apple-touch-icon.png',
             '/privacy', '/privacy.js', '/qr.js']
    for f in files[3:]:
        p = PUB / (f.lstrip('/') + ('.html' if f == '/privacy' else ''))
        if not p.exists():
            sys.exit(f'public/에 {p.name} 파일이 없어요.')
    extra = b''.join((PUB / name).read_bytes() for name in ('privacy.html', 'privacy.js', 'qr.js', 'manifest.webmanifest'))
    ver = short_hash(html.encode('utf-8'), js_bytes, fonts_css, extra)
    sw = SW_TEMPLATE.read_text(encoding='utf-8')
    sw = sw.replace('__VER__', ver).replace('__FILES__', json.dumps(files, ensure_ascii=False))
    (PUB / 'sw.js').write_text(sw, encoding='utf-8')

    print(f'index.html {len(html):,}B · app.js {len(js_bytes):,}B (v={v_js}) · fonts.css v={v_css} · sw.js VER={ver}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
