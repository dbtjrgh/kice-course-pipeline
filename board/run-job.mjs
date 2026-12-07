#!/usr/bin/env node
// 원본: 사내 PC 도구 sub-board/run-job.mjs (공개본에 맞게 줄임)
// 보조 계정에 일 맡기기
//   node run-job.mjs <subA|subB|main> <일 이름> [--resume] [--from user] [--bg] "<할 말>"
// 출력: <일 폴더>/<일>.jsonl (한 줄 JSON 덧붙임), 상태: <일 폴더>/<일>.json
// 종료 코드: 0 끝, 1 오류, 2 잘못된 인자, 3 이미 실행 중
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { ACCOUNTS, fixedArgs, WORK_DIR, SUB_DIR, validJobName, jobPaths, readJson, writeJson, pidAlive, findClaude, enqueue, normDue, readSettings, writeSettings, mcpServers, acquireBrowserSlot, releaseSlot, writeJobMcp, BROWSER_SLOTS, chromeUsing, loggedIn } from './lib.mjs';

function usage(msg) {
  if (msg) console.error(`오류: ${msg}`);
  console.error('쓰는 법: node run-job.mjs <subA|subB|main> <일 이름> [--resume] [--from user] [--due=YYYY.MM.DD] [--model=haiku|sonnet|opus] [--bg] "<할 말>"');
  console.error('   줄에 넣기: node run-job.mjs queue <subA|subB|any> <일 이름> [--due=YYYY.MM.DD]   (지시문 <일 폴더>/<일>.md 미리)');
  console.error('   저절로 꺼내기: node run-job.mjs auto <on|off>');
  console.error('   보조 브라우저 칸 로그인 창: node run-job.mjs login   (하루 시작·멈췄다 이을 때 먼저)');
  process.exit(2);
}

const argv = process.argv.slice(2);

// ── 줄에 넣기 / 저절로 꺼내기 켜고 끄기 ──
if (argv[0] === 'queue') {
  const rest = argv.slice(1);
  const due = rest.find((a) => a.startsWith('--due='))?.slice(6) || null;
  const fi = rest.indexOf('--from');
  const by = fi >= 0 && rest[fi + 1] === 'user' ? '사용자' : '메인';
  const [acc, nm] = rest.filter((a, i) => !a.startsWith('--') && !(fi >= 0 && i === fi + 1));
  try {
    const q = enqueue({ name: nm, account: acc, due, added_by: by });
    console.log(`줄에 넣음: ${nm} (${acc}${due ? ` · 납품 ${due}` : ''}) — 지금 줄 ${q.length}개, 저절로 꺼내기 ${readSettings().autoDequeue ? '켜짐' : '꺼짐'}`);
    process.exit(0);
  } catch (e) { usage(e.message); }
}
// ── 보조 브라우저 칸 로그인 창 ──
//   로컬 에디터 로그인은 12시간 안 쓰면 풀림 → 하루 시작·멈췄다 이을 때 칸 3개에 로그인 창을 한꺼번에 띄움
//   칸마다 프로필이 달라 동시에 떠도 됨. 보조 계정이 쓰는 칸은 비는 대로 창을 띄우는 기다리기 프로세스를 뒤에 남김
if (argv[0] === 'login') {
  const CHROME = process.env.CHROME_BIN || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const LOGIN_URL = process.env.BOARD_LOGIN_URL || 'http://localhost:5180/';
  const open = (dir) => spawn(CHROME, [`--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--new-window', LOGIN_URL], { detached: true, stdio: 'ignore' }).unref();
  if (argv[1] === '--wait-one') {   // 뒤에서: 그 칸이 빌 때까지 기다렸다 창 하나
    const dir = argv[2];
    const until = Date.now() + 8 * 3600 * 1000;   // 8시간 넘게 안 비면 그만
    await new Promise((done) => { const t = setInterval(() => { if (!chromeUsing(dir)) { clearInterval(t); open(dir); done(); } else if (Date.now() > until) { clearInterval(t); done(); } }, 10000); });
    process.exit(0);
  } else {
    for (const dir of BROWSER_SLOTS) {
      const nm = path.basename(dir);
      if (!fs.existsSync(dir)) { console.log(`${nm}: 아직 없는 칸 — 건너뜀(처음 쓸 때 칸 1을 베껴 만듦)`); continue; }
      if (chromeUsing(dir)) {
        spawn(process.execPath, [fileURLToPath(import.meta.url), 'login', '--wait-one', dir], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
        console.log(`${nm}: 보조 계정이 쓰는 중 — 비는 대로 로그인 창이 뜸`);
      } else { open(dir); console.log(`${nm}: 로그인 창 띄움`); }
    }
    console.log('창마다 로그인하고 닫아 주세요(창이 열려 있는 동안 그 칸은 보조 계정이 못 씀).');
    process.exit(0);
  }
}
if (argv[0] === 'auto') {
  if (!['on', 'off'].includes(argv[1])) usage('auto on 또는 auto off');
  writeSettings({ autoDequeue: argv[1] === 'on' });
  console.log(`저절로 꺼내기 ${argv[1] === 'on' ? '켜짐' : '꺼짐'} (현황판 서버가 켜져 있어야 돕니다)`);
  process.exit(0);
}

let resume = false, bg = false, from = 'main', due = null, modelArg = null;
const pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--resume') resume = true;
  else if (a === '--bg') bg = true;
  else if (a === '--from') from = argv[++i] === 'user' ? 'user' : 'main';
  else if (a.startsWith('--due=')) due = normDue(a.slice(6)) || null;
  else if (/^--model=(haiku|sonnet|opus)$/.test(a)) modelArg = a.slice(8);
  else pos.push(a);
}
const [account, name, ...rest] = pos;
const message = rest.join(' ').trim();
if (!ACCOUNTS[account]) usage(`계정은 ${Object.keys(ACCOUNTS).join(' · ')}`);
if (!loggedIn(account)) usage(`${ACCOUNTS[account].title}은 로그인 전 — ${path.basename(ACCOUNTS[account].opener)} 를 열고 /login`);
if (!validJobName(name)) usage('일 이름이 올바르지 않음');
if (!message) usage('할 말이 비어 있음');

const P = jobPaths(name);
fs.mkdirSync(SUB_DIR, { recursive: true });
const prev = readJson(P.json);

if (prev && prev.status === 'running' && pidAlive(prev.runner_pid) && prev.runner_pid !== process.pid) {
  console.error(`이미 실행 중: ${name} (pid ${prev.runner_pid}) — 끝난 뒤 다시 보내세요`);
  process.exit(3);
}
if (resume) {
  if (!prev || !prev.session_id) usage(`이어 말할 세션이 없음 (${name}.json 에 session_id 없음)`);
  if (prev.account !== account) usage(`이 일은 ${prev.account} 계정 일입니다 (같은 계정으로만 이어 말하기)`);
} else if (prev && prev.session_id) {
  usage(`이미 있는 일입니다: ${name} — 이어 말하려면 --resume`);
}

// --bg: 자기 자신을 떼어 내 돌리고 바로 0 으로 끝남
if (bg) {
  const args = [fileURLToPath(import.meta.url), account, name, ...(resume ? ['--resume'] : []), '--from', from, ...(due ? [`--due=${due}`] : []), ...(modelArg ? [`--model=${modelArg}`] : []), message];
  const child = spawn(process.execPath, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  console.log(`백그라운드 시작: ${name} (${account}) pid ${child.pid}, 기록 ${P.jsonl}`);
  process.exit(0);
}

const now = () => new Date().toISOString();
const out = fs.openSync(P.jsonl, 'a');
const append = (obj) => fs.writeSync(out, JSON.stringify(obj) + '\n');

let meta = {
  ...(prev || {}),
  name, account,
  session_id: prev?.session_id || null,
  started_at: prev?.started_at || now(),
  run_started_at: now(),
  status: 'running',
  last_line_at: now(),
  runner_pid: process.pid,
  claude_pid: null,
  stop_requested: false,
  runs: (prev?.runs || 0) + 1,
  ...(due ? { due } : {}),
};
writeJson(P.json, meta);
append({ type: 'board', role: from, text: message, account, resume, ts: now() });

let claudeBin, timer = null;
try { claudeBin = findClaude(); } catch (e) { finish('error', e.message); }

// 브라우저 프로필 칸 잡기 — 일마다 빈 칸(.browser-sub / -2 / -3)을 골라 그 칸 경로로 임시 mcp 설정을 만듦
let slotDir = null, jobMcp;
if (mcpServers()) {
  slotDir = acquireBrowserSlot(process.pid);
  if (slotDir) {
    jobMcp = writeJobMcp(name, process.pid, slotDir) || undefined;
    meta.browser_slot = path.basename(slotDir);
    append({ type: 'board_status', status: 'running', text: `브라우저 프로필 칸: ${path.basename(slotDir)}`, ts: now() });
  } else {
    jobMcp = false;
    meta.browser_slot = null;
    append({ type: 'board_status', status: 'running', text: '빈 브라우저 프로필 칸이 없어 브라우저 도구 없이 시작', ts: now() });
  }
  writeJson(P.json, meta);
}
function releaseBrowser() {
  if (slotDir) { releaseSlot(slotDir, process.pid); slotDir = null; }
  if (jobMcp) { try { fs.unlinkSync(jobMcp); } catch {} jobMcp = undefined; }
}
process.on('exit', releaseBrowser);

// 모델: --model= > 이어 하기면 처음 고른 것 > 지시문 「모델: …」 줄 > opus
let model = modelArg || (resume && prev?.model) || null;
if (!model) { try { model = (fs.readFileSync(P.md, 'utf8').match(/^모델:\s*(haiku|sonnet|opus)\b/m) || [])[1] || null; } catch {} }
meta.model = model || 'opus';
writeJson(P.json, meta);
const args = ['-p', message, ...(resume ? ['--resume', meta.session_id] : []), ...fixedArgs(jobMcp, meta.model)];
const child = spawn(claudeBin, args, {
  cwd: WORK_DIR,
  env: { ...process.env, CLAUDE_CONFIG_DIR: ACCOUNTS[account].configDir },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
meta.claude_pid = child.pid;
writeJson(P.json, meta);

let lastSave = 0, dirty = false, graceT = null, finished = false;
function save(force) {
  const t = Date.now();
  if (!force && t - lastSave < 1000) { dirty = true; return; }
  lastSave = t; dirty = false;
  const cur = readJson(P.json) || {};
  meta.stop_requested = !!cur.stop_requested;
  writeJson(P.json, meta);
}
timer = setInterval(() => dirty && save(true), 1000);

function onLine(line) {
  line = line.trim();
  if (!line) return;
  let ev;
  try { ev = JSON.parse(line); } catch { ev = { type: 'board_raw', text: line }; }
  if (ev && typeof ev === 'object' && !ev.ts) ev._ts = now();
  append(ev);
  meta.last_line_at = now();
  // 결과 줄 뒤에 새 줄이 오면(배경 작업 알림으로 claude 가 다시 일함 — 이것을 몰라 마무리 도중 끊긴 일이 있었음) 90초 끝내기를 거둔다
  if (ev.type !== 'result' && graceT) { clearTimeout(graceT); graceT = null; }
  if (ev.type === 'system' && ev.subtype === 'init' && ev.session_id) { meta.session_id = ev.session_id; save(true); return; }
  if (ev.type === 'result') {
    if (ev.session_id) meta.session_id = ev.session_id;
    meta.last_result = {
      at: now(), is_error: !!ev.is_error, subtype: ev.subtype,
      cost_usd: ev.total_cost_usd ?? null, num_turns: ev.num_turns ?? null,
      duration_ms: ev.duration_ms ?? null, usage: ev.usage ?? null,
    };
    save(true);
    // 결과 줄 뒤에도 claude 가 안 끝나면(일꾼이 백그라운드로 띄운 서버 등이 붙잡음) 90초 뒤 claude 만 끝내고 끝남 처리(한 시간 넘게 「돌고 있음」으로 남은 일이 있었음)
    clearTimeout(graceT);
    graceT = setTimeout(() => {
      append({ type: 'board_status', status: 'running', text: '결과 줄 뒤 90초가 지나도 claude 가 안 끝나 claude 만 끝냄(띄운 서버 등은 그대로)', ts: now() });
      try { child.kill(); } catch { }
      finish(meta.last_result?.is_error ? 'error' : 'done', null);
    }, 90000);
    return;
  }
  if (typeof ev.type === 'string' && ev.type.includes('rate_limit')) { meta.rate_limit = { at: now(), info: ev.rate_limit_info ?? ev }; save(true); return; }
  save(false);
}

let buf = '';
child.stdout.setEncoding('utf8');
child.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i)); buf = buf.slice(i + 1); } });
let errBuf = '';
child.stderr.setEncoding('utf8');
child.stderr.on('data', (d) => { errBuf += d; });

child.on('error', (e) => finish('error', `claude 실행 실패: ${e.message}`));
child.on('close', (code) => {
  if (buf.trim()) onLine(buf);
  if (errBuf.trim()) append({ type: 'board_stderr', text: errBuf.trim().slice(-4000), ts: now() });
  const cur = readJson(P.json) || {};
  if (cur.stop_requested) return finish('stopped', '사용자가 멈춤');
  const bad = code !== 0 || meta.last_result?.is_error;
  finish(bad ? 'error' : 'done', bad ? `종료 코드 ${code}` : null);
});

function finish(status, note) {
  if (finished) return;
  finished = true;
  clearTimeout(graceT);
  clearInterval(timer);
  meta.status = status;
  meta.ended_at = now();
  meta.last_line_at = now();
  meta.claude_pid = null;
  meta.note = note || null;
  meta.stop_requested = false;
  if (note) append({ type: 'board_status', status, text: note, ts: now() });
  writeJson(P.json, meta);
  fs.closeSync(out);
  console.log(`${name}: ${status}${note ? ` (${note})` : ''}`);
  process.exit(status === 'done' ? 0 : 1);
}
