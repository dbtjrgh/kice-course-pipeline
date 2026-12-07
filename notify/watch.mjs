// 원본: 사내 PC 도구 알림/watch.mjs (공개본에 맞게 줄임)
// 작업 서버 새 판 알림. 10분마다 윈도 작업 스케줄러가 run.vbs 로 돌림. 원본은 읽기만.
// 알리는 것: 스토리보드·디자인이 새로 올라옴(boards 의 at 이 바뀜), 다른 사람의 검수 새 건·연결 수정 요청.
// 처음 한 번은 지금 상태만 저장하고 알리지 않음. 기록: log.txt
//
// 변경 목록 JSON 을 어디서 받을지 NOTIFY_SOURCE(또는 --source=)로 정함
//   파일 경로            예) notify/sample-source.json
//   http(s) 주소         ?since=<마지막 id> 를 붙여 GET
//   cmd:<명령>           명령을 돌려 표준 출력을 읽음. 환경 변수 SINCE 로 마지막 id 를 줌
// JSON 꼴: { "boards": { "storyboards/<id>": { "at", "by", "name" }, "designs/<id>": {…} },
//           "events": [ { "id", "kind", "at", "by_id", "by_name", "content_id", "page_no" } ], "maxId": <수> }
// --dry: 윈도 알림을 띄우지 않고 알릴 줄만 출력 (상태는 저장함)
import { spawnSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const DRY = process.argv.includes('--dry');
const STATE = process.env.NOTIFY_STATE || path.join(HERE, 'state.json');
const LOG = process.env.NOTIFY_LOG || path.join(HERE, 'log.txt');
const SOURCE = arg('source') || process.env.NOTIFY_SOURCE;
const ME = process.env.NOTIFY_ME || ''; // 내 계정이 한 검수 기록은 알리지 않음 (검수 기록의 by_id)
const TITLE = process.env.NOTIFY_TITLE || '작업 서버에 새로 올라옴';
// (디자인 링크를 고쳐도 at 은 그대로라 알리지 않음)

const log = (s) => { const line = `${new Date().toLocaleString('ko-KR')} ${s}`; fs.appendFileSync(LOG, line + '\n'); console.log(line); };
const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : null;
const since = state?.maxId ?? 0;

async function readSource() {
  if (!SOURCE) throw new Error('NOTIFY_SOURCE 가 비어 있음 (파일 경로, http 주소, cmd:<명령> 가운데 하나)');
  if (/^https?:\/\//.test(SOURCE)) {
    const u = new URL(SOURCE); u.searchParams.set('since', String(since));
    const res = await fetch(u, { signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  }
  if (SOURCE.startsWith('cmd:')) {
    return execSync(SOURCE.slice(4), { encoding: 'utf8', timeout: 60000, windowsHide: true, env: { ...process.env, SINCE: String(since) } });
  }
  return fs.readFileSync(path.resolve(SOURCE), 'utf8');
}
let now;
try {
  now = JSON.parse(await readSource());
} catch (e) {
  log(`원본을 못 읽음: ${String(e.message || e).trim().slice(0, 200)}`);
  process.exit(0);
}
now.boards ||= {};
// 원본이 since 로 걸러 주지 않는 경우(파일 등)를 위해 여기서도 거름
now.events = (now.events || []).filter((e) => Number(e.id) > since);
now.maxId = Math.max(since, Number(now.maxId) || 0, ...now.events.map((e) => Number(e.id) || 0));

const lines = [];
if (state) {
  const sb = [], ds = [];
  for (const [k, v] of Object.entries(now.boards)) {
    const old = state.boards?.[k];
    if (old && old.at === v.at) continue;
    const [kind, id] = k.split('/');
    (kind === 'storyboards' ? sb : ds).push(`${id}${v.by ? `(${v.by})` : ''}`);
  }
  if (sb.length) lines.push(`스토리보드 ${sb.length}: ${sb.join(', ')}`);
  if (ds.length) lines.push(`디자인 ${ds.length}: ${ds.join(', ')}`);
  const ev = now.events.filter((e) => (!ME || e.by_id !== ME) && (e.kind === 'create' || e.kind === 'link'));
  if (ev.length) {
    const by = {};
    for (const e of ev) by[e.content_id || '?'] = (by[e.content_id || '?'] || 0) + 1;
    lines.push(`검수 새 건 ${ev.length}: ${Object.entries(by).map(([c, n]) => `${c} ${n}`).join(', ')}`);
  }
}
fs.writeFileSync(STATE, JSON.stringify({ boards: now.boards, maxId: now.maxId, checkedAt: new Date().toISOString() }, null, 1));

if (!state) { log('처음 — 지금 상태 저장, 알림 없음'); process.exit(0); }
if (!lines.length) { log('바뀐 것 없음'); process.exit(0); }
log(`알림: ${lines.join(' / ')}`);
if (DRY) { console.log('--dry: 윈도 알림은 띄우지 않음'); process.exit(0); }

const esc = (s) => s.replace(/'/g, "''");
const ps = `
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
$t = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$x = $t.GetElementsByTagName('text')
$x.Item(0).AppendChild($t.CreateTextNode('${esc(TITLE)}')) | Out-Null
$x.Item(1).AppendChild($t.CreateTextNode('${esc(lines.join('\n'))}')) | Out-Null
$n = [Windows.UI.Notifications.ToastNotification]::new($t)
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show($n)
`;
spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { windowsHide: true });
