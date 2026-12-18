# 투두 플래너 — Cloudflare 무료 배포판

달력, 할 일, 주간 계획, 루틴 도장을 한곳에서 쓰는 개인 플래너예요. Cloudflare **무료 플랜**만으로 누구나 쓰는 공개 서비스로 운영해요.

- **가입 없음**: 처음엔 기록이 지금 쓰는 기기(브라우저)에만 저장돼요.
- **여러 기기에서 쓰기**: 설정에서 연결 코드를 만들면 PC와 휴대폰이 같은 기록을 써요. 기록은 기기 안에서 암호화된 뒤 서버에 올라가서, 서버와 운영자는 내용을 읽을 수 없어요.
- **오프라인**: 인터넷이 없어도 앱이 열리고 기록이 저장돼요. 연결되면 자동으로 맞춰요.
- **홈 화면 앱(PWA)**: 휴대폰 브라우저 메뉴의 “홈 화면에 추가”로 앱처럼 쓸 수 있어요.
- **v3.2 (2026-12-16)**: 시간을 정한 할 일은 하루 화면의 **시간표**에 놓이고 끌어서 옮기거나 길이를 바꿀 수 있어요(15분 단위, 키보드 Alt+↑↓). **반복 할 일**(매일·매주 요일·매월·매년, 회차별 완료·건너뛰기), 날짜 없이 먼저 적어 두는 **Inbox**, “내일 오후 3시 팀 회의 30분”처럼 한 줄로 적는 **빠른 추가**, 찾기의 **분류·중요도·상태 거르기**가 더해졌어요. (외부 피드백판 ‘PWA 3단계’의 기능을 옮겨 왔어요. 그 판의 구글 캘린더 연동은 아래 8번의 이유로 아직 넣지 않았어요.)
- **v3.2.1 (2026-12-17)**: 내려받은 HTML 파일이나 Claude 아티팩트로 열면(여러 기기 연동이 없는 곳) 하루 화면 위에 공개 주소로 가는 안내가 보여요. 주소는 `app/planner.html`의 `HOME_URL` 한 줄이에요. 다른 곳에 배포하면 이 값을 바꾸세요.
- **v3.3 (2026-12-18)**: 루틴 탭에서 루틴 이름을 눌러 펼치면 **위로·아래로**로 같은 시간대(아침·오후·저녁·언제든) 안의 순서를 바꿀 수 있어요. 바꾼 순서는 하루 화면·주간에도 같고 다른 기기에도 전달돼요. 하루 화면 루틴 줄의 ⋯ 창에 **루틴 삭제**를 넣었어요(알림에서 되돌리기). 펼친 루틴의 5주 기록 칸 글자색을 분류 색마다 대비 4.5:1 이상으로 고쳤어요.
- **v3.3.1 (2026-12-18)**: 하루 화면(휴대폰은 루틴 탭 맨 위 '오늘 도장'도)의 루틴 ⋯ 창에서 바로 **위로·아래로**로 순서를 바꿀 수 있어요. 그날 보이는 루틴끼리 자리를 맞바꾸고, 그날 안 하는 루틴(예: 주말만)은 제자리를 지켜요. 위로 한 번 → 아래로 한 번이면 처음 순서로 돌아와요.

---

## 1. 처음 배포하기 (한 번만)

데이터베이스(`todo-planner-db`, 아시아·태평양)는 이미 만들어져 있고, `wrangler.jsonc`에 연결돼 있어요. 아래 순서대로 누르면 돼요.

> 다른 Cloudflare 계정에 배포할 때는 그 계정의 **Storage & databases → D1**에서 `todo-planner-db`를 새로 만들고, `wrangler.jsonc`의 `database_id`를 새 데이터베이스의 ID로 바꿔야 해요. 데이터베이스가 없는 계정에서는 배포가 실패해요.

1. [Cloudflare 대시보드](https://dash.cloudflare.com) → **Workers & Pages** → **Create application**(애플리케이션 만들기)을 눌러요.
2. **Import a repository**(저장소 가져오기) 옆의 **Get started**를 누르고, Git 계정으로 **GitHub**를 골라요. 처음이면 “Cloudflare Workers and Pages” GitHub 앱을 설치하면서 저장소 `garethkim12/todo-planner`에 접근을 허락해요.
3. 저장소 목록에서 **todo-planner**를 골라요.
4. 설정 화면에서 아래처럼 둬요.

   | 항목 | 값 |
   |---|---|
   | Project name (Worker 이름) | `todo-planner` ← `wrangler.jsonc`의 `name`과 같아야 해요 |
   | Build command | 비워 둠 |
   | Deploy command | `npx wrangler deploy` (기본값) |
   | Root directory / Path | `/` (기본값) |

5. **Save and Deploy**(저장 및 배포)를 누르고 1~2분 기다려요. 주소는 `https://todo-planner.<내 하위 도메인>.workers.dev` 예요.

이제부터 GitHub의 `main` 브랜치에 바뀐 코드가 올라가면 Cloudflare가 자동으로 다시 배포해요.

## 2. 사람 확인(Turnstile) 켜기 — 권장

켜지 않아도 동작해요. 다만 그때는 자동 가입을 막기 위해 **새 연결 코드가 하루 50개까지만** 만들어져요. 켜면 하루 500개까지예요.

1. 대시보드 → **Turnstile** → **Add widget**을 눌러요.
2. Widget name은 `todo-planner`, **Hostname**은 1번에서 받은 주소의 호스트 이름(`todo-planner.<내 하위 도메인>.workers.dev`), **Widget mode**는 `Managed`로 정하고 **Create**를 눌러요.
3. 화면에 나온 **Site Key**와 **Secret Key**를 복사해요.
4. **Workers & Pages → todo-planner → Settings → Variables and Secrets**에서 **Add**를 눌러 아래 값을 넣고 **Deploy**를 눌러요.

   | 이름 | 종류 | 값 |
   |---|---|---|
   | `TURNSTILE_SITE_KEY` | Text | Site Key |
   | `TURNSTILE_SECRET` | **Secret** | Secret Key (비밀값. 다른 곳에 붙여 넣지 마세요) |
   | `OPERATOR_CONTACT` | Text | 문의 받을 이메일 (개인정보 처리방침 10번에 보여요) |

`wrangler.jsonc`의 `"keep_vars": true` 덕분에, 여기서 넣은 값은 다음 자동 배포 때도 지워지지 않아요.

## 3. 배포한 뒤 확인

- `https://…workers.dev/api/health` 를 열면 `{"ok":true,…}` 가 보여야 해요.
- 앱 → 설정 → **여러 기기에서 쓰기** → 이 기기에서 시작하기 → 연결 코드가 나오는지 확인해요.
- 휴대폰에서 같은 주소를 열고 **다른 기기의 코드로 연결**에 그 코드를 넣으면, PC의 기록이 휴대폰에 보여요.
- 예전 버전(Claude 아티팩트, 홈 화면 앱 압축 파일)에 있던 기록 옮기기: 예전 앱의 **설정 → 백업 파일 받기** → 새 주소의 **설정 → 백업 불러오기**.

---

## 4. 폴더 구조

| 경로 | 하는 일 |
|---|---|
| `app/planner.html` | **앱 원본** (한 파일짜리. Claude 아티팩트와 같은 코드) |
| `tools/build.py` | 원본 → `public/index.html`, `public/app.js`, `public/sw.js` 만들기 |
| `tools/sw.template.js` | 서비스 워커 틀 (버전·파일 목록은 build.py가 채움) |
| `public/` | 실제로 내보내는 화면 파일 (글꼴, 아이콘, 개인정보 처리방침, `_headers` 보안 머리글 등) |
| `src/worker.js` | Worker 시작 파일 (요청 받기, 매일 밤 정리) |
| `src/server.js` | 동기화 서버 본체 (`/api/*`) |
| `migrations/0001_init.sql` | 데이터베이스 표 구조 (Worker가 처음 요청 때 스스로도 만든다) |
| `wrangler.jsonc` | Cloudflare 설정 (이름, 데이터베이스, 요청 제한, 정리 일정) |
| `test/` | 자동 시험 (`npm test`): 서버 20개(`api`·`errors`) + 앱 계산 모듈 14개(`logic`, `app/planner.html`의 `[PL-BEGIN]`~`[PL-END]` 부분을 잘라 내어 시험) |
| `tools/e2e_two_devices.py` | 브라우저 두 대로 하는 전체 시험 (선택) |

## 5. 앱을 고칠 때

1. `app/planner.html`을 고쳐요. `public/app.js`는 직접 고치지 마세요. 다음 빌드 때 덮어써져요.
   시간 읽기·반복 회차·시간표 배치 같은 계산은 `[PL-BEGIN]`~`[PL-END]` 사이(계산 모듈 PL)에 있어요. 이 두 표시 줄은 시험이 찾는 자리이니 지우지 마세요.
2. `python3 tools/build.py`를 실행해 `public/`을 다시 만들어요.
3. 커밋하고 `main`에 올리면 자동 배포돼요.

로컬에서 먼저 확인하려면:

```bash
npm install          # wrangler 설치 (처음 한 번)
npm test             # 서버 시험 20개 + 앱 계산 시험 14개
npx wrangler dev     # http://localhost:8787 에서 앱 + 서버 + 로컬 데이터베이스
```

## 6. 무료 한도와 감당할 수 있는 사람 수

| 한도 (Workers 무료) | 값 | 이 앱에서 |
|---|---|---|
| Worker 요청 | 하루 10만 번 | 화면 파일은 세지 않고 `/api/*`만 세요. 하루 6시간 켜 두고 20번 고치는 사람이 약 106번 → **하루 약 900명** (가장 먼저 닿는 한도) |
| D1 쓰기 | 하루 10만 행 | 문서 하나 고치면 약 3행 → 하루 20번 고치는 사람 기준 약 1,600명 |
| D1 읽기 | 하루 500만 행 | 여유 많음 |
| D1 저장 | 데이터베이스당 500MB | 400MB를 넘으면 새 연결 코드를 받지 않아요 (지금 쓰는 사람 보호). 연결 코드 하나당 5MB |
| CPU | 요청당 10ms | 요청 크기를 1MB, 응답을 약 1MB로 나눠 처리 |

한도를 넘은 날에는 기록이 기기에만 저장되고, **한국 시간 오전 9시**(UTC 자정)가 지나면 자동으로 이어서 맞춰요. 돈이 나가는 일은 없어요(무료 플랜).

## 7. 운영 메모

- **매일 03:23(한국 시간) 정리 작업**: 1년 동안 안 쓴 계정 정리, 지운 계정의 남은 기록 지우기, 전체 저장량 세기.
- **로그**: 요청마다 남는 기록은 꺼 두었고(개인정보 최소화), 오류만 남아요. 대시보드 → todo-planner → Observability.
- **D1 콘솔**(대시보드 → D1 → todo-planner-db → Console)에서 쓸 만한 조회:
  ```sql
  SELECT COUNT(*) AS accounts, SUM(bytes) AS bytes FROM accounts;          -- 계정 수와 저장량
  SELECT id, bytes, docs, datetime(seen/1000,'unixepoch') FROM accounts ORDER BY bytes DESC LIMIT 20;  -- 큰 계정
  ```
  운영자도 기록 내용은 볼 수 없어요(암호문). 남용이 의심되는 계정은 `DELETE FROM accounts WHERE id = '…'`로 막을 수 있고, 남은 문서는 정리 작업이 지워요.

## 8. 알아 둘 점 (한계)

- **연결 코드를 잃어버리면 되찾을 수 없어요.** 서버는 코드를 모르기 때문이에요. 코드를 따로 적어 두고, 가끔 백업 파일도 받아 두세요.
- **같은 기록을 두 기기에서 동시에 고치면**: 루틴 도장은 날짜별로 모으고, 하루 메모는 두 글을 이어 붙이고, 분류는 모아요. 반복 할 일의 회차별 완료·건너뛰기는 두 기기 것을 모두 남기고, 그 밖의 할 일·주요 날짜 내용은 나중에 고친 쪽이 남아요.
- **같은 기기에서 여러 탭으로 열면** 한 탭에서만 쓸 수 있어요. 두 탭이 서로 덮어쓰는 것을 막기 위해서예요.
- **구글 캘린더 연동(외부 피드백판의 3단계)은 아직 넣지 않았어요.** 넣기 전에 정해야 할 것: ① 운영자가 구글 OAuth 클라이언트 하나를 등록하고 구글 검토를 받을지(‘테스트’ 상태로는 직접 등록한 100명까지만 써요), ② `public/_headers`의 보안 설정 완화(구글 로그인 스크립트·API 주소 허용, `Cross-Origin-Opener-Policy`를 `same-origin-allow-popups`로), ③ 기기마다 다른 연결 기록(보낸 일정 목록·동기화 토큰)을 기기 연결로 퍼지지 않는 곳에 두기, ④ 매월 29~31일 반복을 구글 규칙(BYMONTHDAY·BYSETPOS)으로 바꿔 보내기, ⑤ 개인정보 처리방침에 ‘구글로 보내는 내용’ 추가.
- `public/privacy.html`의 개인정보 처리방침은 이 앱의 실제 동작에 맞춰 쓴 **예시**예요. 법률 자문이 아니니 서비스를 넓게 알리기 전에 한 번 검토해 보세요.

## 9. 라이선스

- 앱·서버 코드: 저장소 소유자의 코드 (별도 라이선스를 정하지 않음)
- 함께 쓴 오픈소스: IBM Plex Sans KR·Archivo 글꼴(SIL OFL 1.1), qrcode-generator(MIT) → `public/licenses.txt`
