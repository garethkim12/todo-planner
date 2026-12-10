-- 투두 플래너 동기화 데이터베이스 (Cloudflare D1 = SQLite)
-- src/worker.js의 SCHEMA와 같은 내용이다. Worker가 처음 요청을 받을 때 스스로 만들므로
-- 이 파일을 따로 실행하지 않아도 된다. (직접 만들 때: npx wrangler d1 migrations apply todo-planner-db --remote)

-- 계정: 연결 코드 하나 = 계정 하나. 서버는 연결 코드를 모른다.
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,               -- 계정 번호 (연결 코드에서 계산한 22자)
  auth TEXT NOT NULL,                -- 인증값의 SHA-256 (인증값 자체는 저장하지 않는다)
  seq INTEGER NOT NULL DEFAULT 0,    -- 이 계정에서 마지막으로 나눠 준 변경 번호
  bytes INTEGER NOT NULL DEFAULT 0,  -- 저장한 암호문 크기 합
  docs INTEGER NOT NULL DEFAULT 0,   -- 문서 수 (지움 표시 포함)
  created INTEGER NOT NULL,          -- 만든 시각 (밀리초)
  seen INTEGER NOT NULL              -- 마지막으로 쓴 시각 (밀리초)
) WITHOUT ROWID;

-- 문서: 할 일·루틴·메모 하나가 한 줄. 내용(blob)은 기기에서 암호화한 것이다.
CREATE TABLE IF NOT EXISTS docs (
  acct TEXT NOT NULL,                -- 어느 계정의 문서인지
  kid TEXT NOT NULL,                 -- 문서 번호 (원래 이름을 알 수 없게 바꾼 22자)
  seq INTEGER NOT NULL,              -- 이 문서가 마지막으로 바뀐 변경 번호
  t INTEGER NOT NULL,                -- 기기가 정한 수정 시각 (나중 것이 이긴다)
  del INTEGER NOT NULL DEFAULT 0,    -- 1이면 지운 문서 (지움 표시)
  dev TEXT NOT NULL DEFAULT '',      -- 마지막으로 쓴 기기 번호
  size INTEGER NOT NULL DEFAULT 0,   -- 암호문 길이
  blob TEXT NOT NULL DEFAULT '',     -- 암호문 (base64)
  PRIMARY KEY (acct, kid)
) WITHOUT ROWID;

-- "이 번호 다음에 바뀐 문서" 찾기용 색인. dev, size까지 담아 두면 표를 다시 읽지 않고 색인만으로 고를 수 있다.
CREATE INDEX IF NOT EXISTS docs_by_seq ON docs (acct, seq, dev, size);

-- 하루에 새로 만든 계정 수 (자동 가입 막기)
CREATE TABLE IF NOT EXISTS daily (
  day TEXT PRIMARY KEY,              -- UTC 날짜 (2026-12-10)
  created INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

-- 지운 계정: 문서가 아주 많은 계정은 매일 밤 정리 작업이 조금씩 지운다
CREATE TABLE IF NOT EXISTS trash (
  acct TEXT PRIMARY KEY,             -- 지운 계정 번호
  at INTEGER NOT NULL                -- 지운 시각 (밀리초)
) WITHOUT ROWID;

-- 서버 전체 값 (매일 밤 셈): total_bytes = 모든 계정의 저장량 합
CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
