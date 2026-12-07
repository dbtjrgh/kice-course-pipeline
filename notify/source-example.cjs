// 원본: 사내 PC 도구 알림/remote.js (공개본에 맞게 줄임)
// 변경 목록 JSON 을 만드는 예시. 작업 서버 쪽에서 돌려 표준 출력으로 냄 (읽기만)
//   DATA_DIR/<storyboards|designs>/<id>/index.json 의 current 와, DB 의 검수 기록 가운데 SINCE 보다 큰 id
//   watch.mjs 에서 쓰기: NOTIFY_SOURCE="cmd:node notify/source-example.cjs"
// node:sqlite 를 쓰므로 Node 22.5 이상. 테이블 이름은 예시이므로 실제 스키마에 맞게 바꿀 것
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const since = Number(process.env.SINCE || 0);
const DATA_DIR = process.env.DATA_DIR || '/data';
const DB_FILE = process.env.DB_FILE || path.join(DATA_DIR, 'app.db');
const out = { boards: {}, events: [], maxId: 0 };
for (const kind of ['storyboards', 'designs']) {
  const dir = path.join(DATA_DIR, kind);
  let ids = [];
  try { ids = fs.readdirSync(dir); } catch (e) {}
  for (const id of ids) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, id, 'index.json'), 'utf8'));
      const c = j.current || {};
      out.boards[kind + '/' + id] = { at: c.at || '', by: c.byName || c.by || '', name: c.name || c.note || '' };
    } catch (e) {}
  }
}
if (!fs.existsSync(DB_FILE)) { process.stdout.write(JSON.stringify(out)); process.exit(0); }   // DB 가 없으면 boards 만
const db = new DatabaseSync(DB_FILE, { readOnly: true });
out.maxId = db.prepare('SELECT COALESCE(max(id),0) m FROM review_events').get().m;
out.events = db.prepare("SELECT e.id, e.kind, e.at, e.by_id, e.by_name, r.content_id, r.page_no FROM review_events e LEFT JOIN reviews r ON r.id = e.review_id WHERE e.id > ? ORDER BY e.id").all(since);
process.stdout.write(JSON.stringify(out));
