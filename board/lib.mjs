// 원본: 사내 PC 도구 sub-board/lib.mjs (공개본에 맞게 줄임)
// 현황판·실행기 공용 도우미 (의존성 없음)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const BOARD_DIR = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(BOARD_DIR, '..');            // 저장소 맨 위
// 일 폴더(지시문·상태·대화 기록·결과). 기본은 예시 일이 든 board/sample-jobs
export const SUB_DIR = path.resolve(process.env.BOARD_JOBS_DIR || path.join(BOARD_DIR, 'sample-jobs'));
// 일꾼 claude 가 일할 폴더. 기본은 저장소 맨 위
export const WORK_DIR = path.resolve(process.env.BOARD_WORK_DIR || ROOT);

// 계정마다 claude 설정 폴더(CLAUDE_CONFIG_DIR)를 따로 둠. 메인은 기본 설정 폴더(~/.claude)
export const ACCOUNTS = {
  main: { label: '메인', title: '메인', configDir: path.join(os.homedir(), '.claude'), opener: path.join(BOARD_DIR, 'open-main.cmd') },
  subA: { label: 'A', title: '보조 계정 A', configDir: path.resolve(process.env.BOARD_CONFIG_A || path.join(BOARD_DIR, '.claude-a')), opener: path.join(BOARD_DIR, 'open-account-a.cmd') },
  subB: { label: 'B', title: '보조 계정 B', configDir: path.resolve(process.env.BOARD_CONFIG_B || path.join(BOARD_DIR, '.claude-b')), opener: path.join(BOARD_DIR, 'open-account-b.cmd') },
};
// 로그인 안 된 계정은 없는 셈 — 설정 폴더에 .credentials.json 이 있어야 켜짐(로그인하면 저절로 쓰임)
export function loggedIn(k) {
  const a = ACCOUNTS[k];
  return !!a && fs.existsSync(path.join(a.configDir, '.credentials.json'));
}

// 늘 붙는 옵션 — 바꿀 수 없음 (금지 도구는 늘 붙음)
const BASE_TOOLS = 'Bash,Read,Write,Edit,Grep,Glob';
// 일꾼이 저장소 밖으로 내보내는 명령(올리기·배포·원격 접속)은 막음. 프로젝트에 맞게 더할 것
const DENY_ARGS = ['--disallowedTools', 'Bash(git push:*)', 'Bash(*git *push*)', 'Bash(*deploy.sh*)', 'Bash(*ssh *)', 'Bash(*scp *)', 'Bash(*rsync *)'];
export const MCP_FILE = path.join(BOARD_DIR, 'mcp.json');   // 다른 계정이 만듦 — 여기서는 읽기만

// board/mcp.json 이 있으면 --mcp-config 를 붙이고 그 서버들의 도구(mcp__<서버>)를 허용 목록에 더함
export function mcpServers() {
  if (process.env.BOARD_NO_MCP || !fs.existsSync(MCP_FILE)) return null;   // BOARD_NO_MCP=1 = mcp.json 무시(시험용)
  const j = readJson(MCP_FILE);
  return Object.keys(j?.mcpServers || {}).filter((n) => /^[A-Za-z0-9_-]+$/.test(n));
}
// mcpFile: 일마다 만든 임시 설정(브라우저 칸 경로가 들어감) — 없으면 mcp.json 그대로, false 면 브라우저 도구 없이
// model: 일마다 고름 — 지시문 첫머리 「모델: haiku|sonnet|opus」 또는 --model=, 없으면 opus
// 토큰 줄이기: 실을 도구를 이것만(도구 설명 66k 에서 39k 로, Agent·Skill·Web 등 빠짐 — 스킬은 SKILL.md 를 Read),
// 계정에 붙은 claude.ai 커넥터는 --strict-mcp-config 로 뺌, 공통 규칙 <일 폴더>/일꾼_공통.md 를 시스템 글 끝에 붙임
const LOAD_TOOLS = BASE_TOOLS + ',ToolSearch';
const HEADER_FILE = path.join(SUB_DIR, '일꾼_공통.md');
const WORKER_SETTINGS = path.join(BOARD_DIR, 'worker-settings.json');
function headerArgs() {
  try { const t = fs.readFileSync(HEADER_FILE, 'utf8').trim(); return t ? ['--append-system-prompt', t] : []; } catch { return []; }
}
export function fixedArgs(mcpFile, model = 'opus') {
  const mcp = mcpFile === false ? null : mcpServers();
  const tools = [BASE_TOOLS, ...(mcp || []).map((n) => `mcp__${n}`)].join(',');
  return [
    '--model', model,
    ...(model === 'haiku' ? [] : ['--effort', model === 'opus' ? 'high' : 'medium']),
    '--permission-mode', 'acceptEdits',
    '--output-format', 'stream-json', '--verbose',
    '--tools', LOAD_TOOLS,
    '--strict-mcp-config',
    // 메인용 CLAUDE.local.md 를 일꾼에게 싣지 않음 — 일꾼이 지킬 로컬 규칙은 일꾼_공통.md 에,
    // 로컬 settings 의 막기 규칙은 worker-settings.json 으로 따로 줌
    '--setting-sources', 'user,project',
    ...(fs.existsSync(WORKER_SETTINGS) ? ['--settings', WORKER_SETTINGS] : []),
    ...headerArgs(),
    ...(mcp ? ['--mcp-config', mcpFile || MCP_FILE] : []),
    '--allowedTools', tools,
    ...DENY_ARGS,
  ];
}

// ── 일 줄 (<일 폴더>/queue.json) ──
export const QUEUE_FILE = path.join(SUB_DIR, 'queue.json');
export const SETTINGS_FILE = path.join(BOARD_DIR, 'settings.json');   // { autoDequeue: false }
export const QUEUE_ACCOUNTS = [...Object.keys(ACCOUNTS), 'any'];
export const validNewJobName = (n) => typeof n === 'string' && /^[A-Za-z0-9][A-Za-z0-9-]{0,79}$/.test(n);
export function normDue(d) {
  if (!d) return null;
  const m = String(d).trim().match(/^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})$/);
  if (!m) return undefined;   // 잘못된 값
  return `${m[1]}.${m[2].padStart(2, '0')}.${m[3].padStart(2, '0')}`;
}
export function readQueue() { const q = readJson(QUEUE_FILE); return Array.isArray(q) ? q : []; }
export function writeQueue(q) { writeJson(QUEUE_FILE, q); }
// 납품일 가까운 순 → 넣은 순 자리에 끼움 (납품일 없는 일은 맨 뒤)
export function insertByDue(q, item) {
  const key = (x) => x.due || '9999.99.99';
  let i = q.length;
  while (i > 0 && key(q[i - 1]) > key(item)) i--;
  q.splice(i, 0, item);
  return q;
}
export function enqueue({ name, account, due, added_by }) {
  if (!validNewJobName(name)) throw new Error('일 이름은 영문·숫자·- 만');
  if (!QUEUE_ACCOUNTS.includes(account)) throw new Error(`계정은 ${QUEUE_ACCOUNTS.join('·')}`);
  const d = normDue(due); if (d === undefined) throw new Error('납품일은 YYYY.MM.DD');
  if (!fs.existsSync(jobPaths(name).md)) throw new Error(`지시문 ${name}.md 가 일 폴더에 없음`);
  if (readJson(jobPaths(name).json)) throw new Error(`이미 있는 일: ${name}`);
  const q = readQueue();
  if (q.some((x) => x.name === name)) throw new Error(`이미 줄에 있음: ${name}`);
  insertByDue(q, { name, account, due: d, added_at: new Date().toISOString(), added_by });
  writeQueue(q);
  return q;
}
const SUB_SLASH = SUB_DIR.split(path.sep).join('/');
export const firstMessage = (name) => `${SUB_SLASH}/${name}.md 를 읽고 그대로 해 줘. 결과는 ${SUB_SLASH}/${name}_결과.md`;
export function readSettings() { return { autoDequeue: false, ...(readJson(SETTINGS_FILE) || {}) }; }
export function writeSettings(s) { writeJson(SETTINGS_FILE, { ...readSettings(), ...s }); }

export function validJobName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 120 &&
    !/[\\/:*?"<>|\x00-\x1f]/.test(name) && !name.startsWith('.') && name.trim() === name;
}

export const jobPaths = (name) => ({
  md: path.join(SUB_DIR, `${name}.md`),
  json: path.join(SUB_DIR, `${name}.json`),
  jsonl: path.join(SUB_DIR, `${name}.jsonl`),
  log: path.join(SUB_DIR, `${name}_로그.txt`),
  result: path.join(SUB_DIR, `${name}_결과.md`),
});

// ── 사람이 읽는 일 제목: 지시문 첫 줄 「# 할 일: …」 에서 저절로 뽑음 (json 의 title 이 있으면 그것) ──
const SUBJ = { KO: '국어', MA: '수학', SO: '사회', SC: '과학', EN: '영어' };
const titleCache = new Map();   // 파일 → { mtimeMs, title }
export function titleFromLine(line) {
  let t = String(line || '').replace(/^﻿/, '').trim();
  if (!t || t.includes('�')) return null;
  t = t.replace(/^#+\s*/, '').replace(/^(할 일|이어서|일)\s*[:：]\s*/, '');
  let parts = t.split(/\s+[—–]\s+/);
  // 「# demo-ko-001-finish — 한국어 제목」처럼 일 이름(영문 슬러그)이 앞이면 뒤의 한국어를 제목으로
  if (parts.length > 1 && /^[a-z0-9]+(-[a-z0-9]+)+$/i.test(parts[0])) parts = parts.slice(1);
  let head = parts[0];
  const tail = parts.slice(1).join(' — ');
  const subj = tail.match(/^과목\s+([^\s(]+)/)?.[1];
  head = head.replace(/\s*\([^)]*\)/g, '').replace(/\s*\([^)]*$/, '').replace(/`/g, '')
    .replace(/학년군/g, '').replace(/공통 정책/g, '정책').replace(/검수 오기 전에/g, '검수 전')
    .replace(/\s+/g, ' ').trim();
  if (subj) head = `${subj} ${head}`;
  else {
    const m = head.match(/\b[A-Z]+\d*-(KO|MA|SO|SC|EN)-\d+/);
    if (m && !head.includes(SUBJ[m[1]])) head = `${SUBJ[m[1]]} ${head}`;
  }
  if (!head) return null;
  return head.length > 44 ? head.slice(0, 43) + '…' : head;
}
export function jobTitle(name, meta) {
  if (meta?.title) return String(meta.title);
  const f = jobPaths(name).md;
  let s; try { s = fs.statSync(f); } catch { return name; }
  const c = titleCache.get(f);
  if (c && c.mtimeMs === s.mtimeMs) return c.title;
  let title = name;
  try {
    const fd = fs.openSync(f, 'r'); const b = Buffer.alloc(Math.min(s.size, 4096));
    fs.readSync(fd, b, 0, b.length, 0); fs.closeSync(fd);
    const first = b.toString('utf8').split(/\r?\n/).find((l) => l.trim() && !/^\s*모델\s*[:：]/.test(l));
    title = titleFromLine(first) || name;
  } catch { }
  titleCache.set(f, { mtimeMs: s.mtimeMs, title });
  return title;
}

export function readJson(file) {
  for (let i = 0; i < 3; i++) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return null; }
  }
  return null;
}

export function writeJson(file, obj) {
  const text = JSON.stringify(obj, null, 2);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  for (let i = 0; i < 10; i++) {
    try { fs.renameSync(tmp, file); return; } catch { /* 읽는 중이면 잠깐 뒤 다시 */ }
    const t = Date.now(); while (Date.now() - t < 30) { /* busy wait */ }
  }
  fs.writeFileSync(file, text);
  try { fs.unlinkSync(tmp); } catch { }
}

export function pidAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

export function findClaude() {
  if (process.env.CLAUDE_BIN && fs.existsSync(process.env.CLAUDE_BIN)) return process.env.CLAUDE_BIN;
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const d of dirs) {
    const exe = path.join(d, 'claude.exe');
    if (fs.existsSync(exe)) return exe;
  }
  for (const d of dirs) {
    if (fs.existsSync(path.join(d, 'claude.cmd'))) {
      const exe = path.join(d, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
      if (fs.existsSync(exe)) return exe;
    }
  }
  if (process.platform !== 'win32') {
    for (const d of dirs) { const p = path.join(d, 'claude'); if (fs.existsSync(p)) return p; }
  }
  throw new Error('claude 실행 파일을 찾지 못함 (CLAUDE_BIN 환경 변수로 지정 가능)');
}

// ── 브라우저 프로필 칸 (한 계정으로 일을 여럿 동시에 돌려도 미리보기 브라우저가 겹치지 않게) ──
// 칸 1 = .browser-sub(사용자가 로그인한 원본), 2·3 = 칸 1 을 로그인 채로 복사해 만듦.
// 칸 잡기 = 프로필 폴더 안 board-slot.lock 에 run-job pid(죽은 pid 면 풀림). 크롬이 쓰는 중(lockfile 열림)이어도 빈 칸 아님.
export const BROWSER_SLOTS = [path.join(BOARD_DIR, '.browser-sub'), path.join(BOARD_DIR, '.browser-sub-2'), path.join(BOARD_DIR, '.browser-sub-3')];
const SLOT_LOCK = 'board-slot.lock';
// 복사에서 뺄 것(캐시·잠금·지표 — 로그인과 상관없음)
const COPY_SKIP = new Set(['lockfile', SLOT_LOCK, 'Cache', 'Code Cache', 'GPUCache', 'GrShaderCache', 'ShaderCache', 'GraphiteDawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'Crashpad', 'BrowserMetrics', 'BrowserMetrics-spare.pma', 'component_crx_cache', 'Service Worker']);

// 크롬이 이 프로필을 쓰는 중인가 (윈도: lockfile 이 열려 있으면 EBUSY)
export function chromeUsing(dir) {
  const f = path.join(dir, 'lockfile');
  if (!fs.existsSync(f)) return false;
  try { fs.closeSync(fs.openSync(f, 'r+')); return false; } catch (e) { return e.code === 'EBUSY' || e.code === 'EPERM'; }
}
function slotOwner(dir) {
  try { return Number(fs.readFileSync(path.join(dir, SLOT_LOCK), 'utf8').trim()) || null; } catch { return null; }
}
// 칸 잡기 시도 — 잡으면 true
function tryLock(dir, pid) {
  const f = path.join(dir, SLOT_LOCK);
  for (let i = 0; i < 2; i++) {
    try { const fd = fs.openSync(f, 'wx'); fs.writeSync(fd, String(pid)); fs.closeSync(fd); return true; }
    catch (e) {
      if (e.code !== 'EEXIST') return false;
      const o = slotOwner(dir);
      if (o && (o === pid || pidAlive(o))) return o === pid;
      try { fs.unlinkSync(f); } catch { return false; }   // 죽은 pid → 풀고 다시
    }
  }
  return false;
}
export function releaseSlot(dir, pid) {
  if (dir && slotOwner(dir) === pid) { try { fs.unlinkSync(path.join(dir, SLOT_LOCK)); } catch {} }
}
// 칸 1 을 dest 로 복사(칸 1 을 잠근 채 — 크롬이 꺼져 있을 때만). 성공하면 true
export function cloneSlot1(dest, pid) {
  const src = BROWSER_SLOTS[0];
  if (!fs.existsSync(src) || chromeUsing(src) || !tryLock(src, pid)) return false;
  const tmp = `${dest}.copying-${pid}`;
  try {
    if (chromeUsing(src)) return false;
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.cpSync(src, tmp, { recursive: true, filter: (s) => !COPY_SKIP.has(path.basename(s)) });
    fs.renameSync(tmp, dest);
    return true;
  } catch { fs.rmSync(tmp, { recursive: true, force: true }); return false; }
  finally { releaseSlot(src, pid); }
}
// 빈 칸 하나를 잡아 경로를 돌려줌(없으면 null). 칸 2·3 이 없으면 칸 1 이 쉬고 있을 때 복사해 만듦
export function acquireBrowserSlot(pid) {
  for (const dir of BROWSER_SLOTS) {
    if (!fs.existsSync(dir) && !cloneSlot1(dir, pid)) continue;
    if (chromeUsing(dir)) continue;
    if (!tryLock(dir, pid)) continue;
    if (chromeUsing(dir)) { releaseSlot(dir, pid); continue; }
    return dir;
  }
  return null;
}
// 그 칸 경로로 바꾼 mcp 설정을 임시 폴더에 쓰고 경로를 돌려줌
export function writeJobMcp(name, pid, slotDir) {
  const j = readJson(MCP_FILE);
  if (!j?.mcpServers) return null;
  for (const s of Object.values(j.mcpServers)) {
    const a = s.args || [];
    const i = a.indexOf('--user-data-dir');
    if (i >= 0) a[i + 1] = slotDir.split(path.sep).join('/');
  }
  const dir = path.join(os.tmpdir(), 'board-mcp');
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, `${name}-${pid}.json`);
  fs.writeFileSync(f, JSON.stringify(j, null, 2));
  return f;
}
