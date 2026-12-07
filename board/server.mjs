#!/usr/bin/env node
// 원본: 사내 PC 도구 sub-board/server.mjs (공개본에 맞게 줄임)
// AI 일꾼 현황판 — http://localhost:4300 (localhost 전용)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import os from 'node:os';
import { findClaude, ACCOUNTS, BOARD_DIR, SUB_DIR, validJobName, jobPaths, readJson, writeJson, pidAlive,
  readQueue, writeQueue, enqueue, validNewJobName, normDue, firstMessage, readSettings, writeSettings, QUEUE_ACCOUNTS, mcpServers, jobTitle, loggedIn } from './lib.mjs';

const PORT = Number(process.env.BOARD_PORT) || 4300;
const HOST = '127.0.0.1';
const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const RUN_JOB = path.join(BOARD_DIR, 'run-job.mjs');
const queues = new Map();   // 일 이름 → [보낼 말 …] (실행 중이면 줄 세움)

const stat = (f) => { try { return fs.statSync(f); } catch { return null; } };
const readText = (f, max = 2_000_000) => {
  const s = stat(f); if (!s) return null;
  if (s.size <= max) return fs.readFileSync(f, 'utf8');
  const fd = fs.openSync(f, 'r'); const b = Buffer.alloc(max);
  fs.readSync(fd, b, 0, max, s.size - max); fs.closeSync(fd);
  return '…(앞부분 생략)…\n' + b.toString('utf8');
};

function effectiveStatus(meta) {
  if (!meta) return null;
  // 현황판 실행기로 돈 일인데 실행기가 사라졌으면 오류. 현황판 전에 맡긴 일(runner_pid 없음)은 적힌 상태 그대로
  if (meta.status === 'running' && meta.runner_pid && !pidAlive(meta.runner_pid)) return 'error';
  return meta.status;
}

function listJobs() {
  let files = [];
  try { files = fs.readdirSync(SUB_DIR); } catch { }
  // <일 폴더>/*.json 에 계정이 적힌 일만 (현황판 전에 맡긴 일도 메인이 json 을 만들어 둠)
  const jobs = [];
  for (const f of files) {
    const name = f.match(/^(.+)\.json$/)?.[1];
    if (!name || !validJobName(name)) continue;
    const P = jobPaths(name);
    const meta = readJson(P.json);
    if (!meta || !ACCOUNTS[meta.account]) continue;  // 다른 용도의 json
    if (!meta.status && !meta.started_at) continue;    // 사용량 파일(usage-*.json) 등 일이 아닌 것
    const times = [P.json, P.jsonl, P.log, P.result].map(stat).filter(Boolean).map((s) => s.mtimeMs);
    const lastMove = times.length ? new Date(Math.max(...times)).toISOString() : null;
    const lastAt = [meta.last_line_at, lastMove].filter(Boolean).sort().pop() || null;
    const status = effectiveStatus(meta), queued = (queues.get(name) || []).length;
    const userAt = jsonlInfo(P.jsonl).lastUser;
    jobs.push({
      name, title: jobTitle(name, meta), account: meta.account, status,
      started_at: meta.started_at, ended_at: meta.ended_at || null, last_at: lastAt, can_resume: !!meta.session_id,
      queued, archived: meta.archived ?? null, user_at: userAt,
      folded: isFolded({ status, queued, archived: meta.archived, userAt, hasResult: !!stat(P.result), lastAt }),
    });
  }
  jobs.sort((a, b) => String(b.last_at).localeCompare(String(a.last_at)));
  return jobs;
}

// ── 접힌 「끝난 일」 칸으로 갈지 ──
// 위에 남김: 실행 중·보낼 말 대기 중·되살린 일(archived:false)·24시간 안에 사용자가 말을 건 일·아직 안 끝난 일·막 끝나 결과 파일이 아직 없는 일(30분)
// 접음: 보관한 일(archived:true), 끝·오류·멈춤 가운데 결과 파일이 있거나 30분 넘은 일. 파일은 지우지 않음
const FRESH_MS = 30 * 60 * 1000, USER_KEEP_MS = 24 * 3600 * 1000;
const FINISHED = new Set(['done', 'error', 'stopped']);
function isFolded({ status, queued, archived, userAt, hasResult, lastAt }) {
  if (status === 'running' || queued > 0) return false;
  if (archived === true) return true;
  if (archived === false) return false;
  // 말을 건 일도 결과 파일이 나오면 접음 (메인이 현황판으로 보낸 말도 「말을 건 일」로 잡혀 끝난 일이 24시간 위에 남던 것을 고침)
  if (userAt && !hasResult && Date.now() - new Date(userAt) < USER_KEEP_MS) return false;
  if (!FINISHED.has(status)) return false;
  return hasResult || !lastAt || Date.now() - new Date(lastAt) > FRESH_MS;
}
function setArchived(name, on) {
  const P = jobPaths(name); const meta = readJson(P.json);
  if (!meta || !ACCOUNTS[meta.account]) return false;
  if (on && effectiveStatus(meta) === 'running') return false;
  writeJson(P.json, { ...meta, archived: !!on, archived_at: new Date().toISOString() });
  return true;
}

function jobDetail(name, offset) {
  const P = jobPaths(name);
  const meta = readJson(P.json);
  const out = {
    name, title: jobTitle(name, meta), meta: meta && { ...meta, status: effectiveStatus(meta) },
    queued: queues.get(name) || [],
    md: readText(P.md), result: readText(P.result),
    log: stat(P.jsonl) ? null : readText(P.log, 300_000),   // 대화 기록이 없으면 로그를 대신 보여 줌
    lines: [], offset: 0,
  };
  const s = stat(P.jsonl);
  if (s) {
    let start = Number.isFinite(offset) && offset >= 0 && offset <= s.size ? offset : 0;
    const len = Math.min(s.size - start, 5_000_000);
    if (len > 0) {
      const fd = fs.openSync(P.jsonl, 'r'); const b = Buffer.alloc(len);
      fs.readSync(fd, b, 0, len, start); fs.closeSync(fd);
      const lastNl = b.lastIndexOf(0x0a);           // 다 쓴 줄까지만
      const used = lastNl + 1;
      for (const line of b.subarray(0, used).toString('utf8').split('\n')) {
        if (!line.trim()) continue;
        try { out.lines.push(JSON.parse(line)); } catch { out.lines.push({ type: 'board_raw', text: line }); }
      }
      out.offset = start + used;
    } else out.offset = start;
  }
  return out;
}

// ── 사용량 ──
// 보조 두 계정: claude stream-json 의 rate_limit_event(5시간·7일 사용률)와 result 줄 usage 를 jsonl 에서 모음
// 메인: 메인 Claude 가 <일 폴더>/usage-main.json 에 써 주는 값
const localDay = (iso) => new Date(iso).toLocaleDateString('sv-SE');   // YYYY-MM-DD (이 PC 시간대)
const jsonlCache = new Map();   // 파일 → { mtimeMs, size, days: { 날짜: { tokens, runs } }, lastUser }
function jsonlDays(file) { return jsonlInfo(file).days; }
function jsonlInfo(file) {
  const s = stat(file); if (!s) return { days: {}, lastUser: null };
  const c = jsonlCache.get(file);
  if (c && c.mtimeMs === s.mtimeMs && c.size === s.size) return c;
  const days = {}; let lastUser = null;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    const ts = e.ts || e._ts; if (!ts) continue;
    const d = (days[localDay(ts)] ||= { tokens: 0, runs: 0 });
    if (e.type === 'board') { d.runs++; if (e.role === 'user' && (!lastUser || ts > lastUser)) lastUser = ts; }
    else if (e.type === 'result' && e.usage) d.tokens += (e.usage.input_tokens || 0) + (e.usage.output_tokens || 0) + (e.usage.cache_read_input_tokens || 0);
  }
  const info = { mtimeMs: s.mtimeMs, size: s.size, days, lastUser };
  jsonlCache.set(file, info);
  return info;
}
const pct = (u) => (typeof u === 'number' ? Math.round(u * 100) : null);
const isoFromEpoch = (t) => (typeof t === 'number' ? new Date(t * 1000).toISOString() : null);

function usageByAccount() {
  const today = localDay(new Date().toISOString());
  const res = {};
  for (const k of Object.keys(ACCOUNTS)) res[k] = { at: null, fiveHour: null, weekly: null, todayTokens: 0, todayRuns: 0 };
  let files = []; try { files = fs.readdirSync(SUB_DIR).filter((f) => f.endsWith('.json')); } catch { }
  for (const f of files) {
    const m = readJson(path.join(SUB_DIR, f));
    if (!m || !ACCOUNTS[m.account]) continue;
    const r = res[m.account];
    const day = jsonlDays(path.join(SUB_DIR, f.replace(/\.json$/, '.jsonl')))[today];
    if (day) { r.todayTokens += day.tokens; r.todayRuns += day.runs; }
    const rl = m.rate_limit;
    if (rl && (!r.at || rl.at > r.at)) {
      const w = rl.info?.unifiedWindows || {};
      r.at = rl.at;
      r.fiveHour = w.five_hour ? { percent: pct(w.five_hour.utilization), resetsAt: isoFromEpoch(w.five_hour.resetsAt) } : null;
      r.weekly = w.seven_day ? { percent: pct(w.seven_day.utilization), resetsAt: isoFromEpoch(w.seven_day.resetsAt) } : null;
      r.limitStatus = rl.info?.status || null;
    }
  }
  // [갱신] 단추로 받은 값 (<일 폴더>/usage-<계정>.json) — 일에서 받은 값보다 나중이면 이것
  for (const k of Object.keys(ACCOUNTS)) {
    const u = readJson(usageFile(k)); const r = res[k];
    if (u?.at && (!r.at || u.at > r.at)) Object.assign(r, rateToUsage(u));
    r.refreshing = refreshing.has(k); r.refreshedAt = u?.at || null; r.refreshError = refreshErr.get(k) || null;
  }
  const main = readJson(path.join(SUB_DIR, 'usage-main.json'));
  res.main = { at: main?.at || null, fiveHour: main?.fiveHour || null, weekly: main?.weekly || null, limitStatus: main?.limitStatus || null };
  res.main.refreshing = refreshing.has('main'); res.main.refreshedAt = main?.at || null; res.main.refreshError = refreshErr.get('main') || null;
  return res;
}

// ── 사용량 [갱신] ──
const usageFile = (k) => path.join(SUB_DIR, `usage-${k}.json`);
const MAIN_REQ = path.join(SUB_DIR, 'usage-main-request.json');
const refreshing = new Set(), refreshErr = new Map();
function rateToUsage(rl) {
  const w = rl.info?.unifiedWindows || {};
  return {
    at: rl.at,
    fiveHour: w.five_hour ? { percent: pct(w.five_hour.utilization), resetsAt: isoFromEpoch(w.five_hour.resetsAt) } : null,
    weekly: w.seven_day ? { percent: pct(w.seven_day.utilization), resetsAt: isoFromEpoch(w.seven_day.resetsAt) } : null,
    limitStatus: rl.info?.status || null,
  };
}
// 그 계정으로 아주 짧은 호출(도구 없음·세션 안 남김) → rate_limit_event 만 받음
function refreshUsage(k) {
  if (refreshing.has(k)) return false;
  if (k !== 'main' && !loggedIn(k)) { refreshErr.set(k, `로그인 전 — ${path.basename(ACCOUNTS[k].opener)} 를 열고 /login`); return false; }
  refreshing.add(k); refreshErr.delete(k);
  let info = null, buf = '', err = '', timer = null;
  const done = (msg) => {
    if (!refreshing.has(k)) return;
    refreshing.delete(k); clearTimeout(timer);
    if (info && k === 'main') writeJson(path.join(SUB_DIR, 'usage-main.json'), rateToUsage({ at: new Date().toISOString(), info }));
    else if (info) writeJson(usageFile(k), { at: new Date().toISOString(), account: k, info });
    else refreshErr.set(k, msg || '사용량 정보를 받지 못함');
  };
  let child;
  try {
    child = spawn(findClaude(), ['-p', "'됨'이라고만 답해", '--output-format', 'stream-json', '--verbose',
      '--tools', '', '--allowedTools', '', '--strict-mcp-config', '--no-session-persistence'], {
      cwd: os.tmpdir(), env: k === 'main' ? (({ CLAUDE_CONFIG_DIR, ...e }) => e)(process.env) : { ...process.env, CLAUDE_CONFIG_DIR: ACCOUNTS[k].configDir }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
  } catch (e) { done(e.message); return true; }
  timer = setTimeout(() => { try { child.kill(); } catch { } done('시간 넘음(90초)'); }, 90000);
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      try { const e = JSON.parse(line); if (e.type === 'rate_limit_event' && e.rate_limit_info) info = e.rate_limit_info; } catch { }
    }
  });
  child.stderr.setEncoding('utf8'); child.stderr.on('data', (d) => { err += d; });
  child.on('error', (e) => done(e.message));
  child.on('close', () => done(err.trim().split('\n').pop()));
  return true;
}

function startRun(name, text) {
  const meta = readJson(jobPaths(name).json);
  const child = spawn(process.execPath, [RUN_JOB, meta.account, name, '--resume', '--from', 'user', text], {
    detached: true, stdio: 'ignore', windowsHide: true,
  });
  child.unref();
}

function isRunning(name) {
  const meta = readJson(jobPaths(name).json);
  return !!meta && meta.status === 'running' && pidAlive(meta.runner_pid);
}

// 줄 선 말 보내기 (실행이 끝나면 다음 것)
const starting = new Map();
setInterval(() => {
  for (const [name, q] of queues) {
    if (!q.length) { queues.delete(name); continue; }
    if (isRunning(name) || (starting.get(name) || 0) > Date.now()) continue;
    starting.set(name, Date.now() + 5000);   // 실행기가 json 을 쓸 틈
    startRun(name, q.shift());
  }
}, 1000);

// ── 일 줄: 계정이 비면 맨 앞 일을 꺼내 돌림 ──
const accountCooldown = new Map();   // 계정 → 이 시각까지 새로 시작 안 함(실행기가 json 을 쓸 틈)
// 계정마다 동시에 돌릴 일 수 — settings.json 「parallel」로 바꿈. 기본 보조 계정 A 3개, 보조 계정 B 1개
const PARALLEL_DEFAULT = { subA: 3, subB: 1 };
function parallelOf(acc) { const p = readSettings().parallel || {}; return Math.max(1, Number(p[acc] ?? PARALLEL_DEFAULT[acc] ?? 1)); }
function runningCount(acc) {
  let files = []; try { files = fs.readdirSync(SUB_DIR).filter((f) => f.endsWith('.json')); } catch { }
  let n = 0;
  for (const f of files) {
    const m = readJson(path.join(SUB_DIR, f));
    if (m && m.account === acc && m.status === 'running' && m.runner_pid && pidAlive(m.runner_pid)) n++;
  }
  return n;
}
// 꽉 참 = 동시 일 수만큼 돌고 있음(또는 막 시작해 실행기가 json 을 쓸 틈)
function accountBusy(acc) {
  if ((accountCooldown.get(acc) || 0) > Date.now()) return true;
  return runningCount(acc) >= parallelOf(acc);
}
function fiveHourPercent(acc, usage) {
  const w = (usage || usageByAccount())[acc]?.fiveHour;
  if (!w || w.percent == null) return null;
  if (w.resetsAt && new Date(w.resetsAt) < new Date()) return null;   // 이미 다시 찼으면 모름
  return w.percent;
}
function startNew(name, acc, by, due) {
  accountCooldown.set(acc, Date.now() + 15000);
  const args = [RUN_JOB, acc, name, '--from', by === '사용자' ? 'user' : 'main', ...(due ? [`--due=${due}`] : []), firstMessage(name)];
  spawn(process.execPath, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  console.log(`${new Date().toLocaleTimeString()} 시작: ${name} → ${ACCOUNTS[acc].title}`);
}
// 이 계정이 지금 꺼낼 수 있는 맨 앞 일
function pickFor(acc, q) { return q.findIndex((x) => x.account === acc || x.account === 'any'); }
let lastAutoNote = null;
function autoDequeue() {
  if (!readSettings().autoDequeue) return;
  const q = readQueue(); if (!q.length) return;
  const usage = usageByAccount();
  let changed = false;
  for (const acc of Object.keys(ACCOUNTS)) {          // ACCOUNTS 차례대로
    if (!loggedIn(acc) || accountBusy(acc)) continue;   // 로그인 전 계정은 없는 셈
    const p = fiveHourPercent(acc, usage);
    if (p != null && p >= 90) continue;
    const i = pickFor(acc, q); if (i < 0) continue;
    const [it] = q.splice(i, 1); changed = true;
    if (readJson(jobPaths(it.name).json) || !fs.existsSync(jobPaths(it.name).md)) { lastAutoNote = `${it.name}: 지시문이 없거나 이미 있는 일이라 줄에서 뺌`; continue; }
    startNew(it.name, acc, it.added_by, it.due);
  }
  if (changed) writeQueue(q);
}
setInterval(() => { try { autoDequeue(); } catch (e) { console.error('꺼내기 오류:', e.message); } }, 10000);

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let d = ''; req.setEncoding('utf8');
    req.on('data', (c) => { d += c; if (d.length > 200_000) { reject(new Error('너무 큼')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch (e) { reject(e); } });
  });
}

const server = http.createServer(async (req, res) => {
  try {
    if (!ALLOWED_HOSTS.has(req.headers.host || '')) return send(res, 403, { error: 'host' });
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method === 'GET') {
      if (url.pathname === '/') return send(res, 200, fs.readFileSync(path.join(BOARD_DIR, 'index.html')), 'text/html; charset=utf-8');
      if (url.pathname === '/api/ping') return send(res, 200, { app: 'sub-board' });
      if (url.pathname === '/api/jobs') return send(res, 200, { jobs: listJobs(), usage: usageByAccount(), queue: readQueue().map((x) => ({ ...x, title: jobTitle(x.name) })), auto: readSettings().autoDequeue, autoNote: lastAutoNote, mcp: mcpServers(), busy: Object.fromEntries(Object.keys(ACCOUNTS).map((k) => [k, accountBusy(k)])), accounts: Object.fromEntries(Object.entries(ACCOUNTS).map(([k, v]) => [k, { label: v.label, title: v.title, loggedIn: loggedIn(k), opener: path.basename(v.opener) }])) });
      if (url.pathname === '/api/job') {
        const name = url.searchParams.get('name');
        if (!validJobName(name)) return send(res, 400, { error: '일 이름' });
        return send(res, 200, jobDetail(name, Number(url.searchParams.get('offset') || 0)));
      }
      return send(res, 404, { error: 'not found' });
    }
    if (req.method === 'POST') {
      const origin = req.headers.origin;
      if (!origin || !ALLOWED_HOSTS.has(origin.replace(/^http:\/\//, ''))) return send(res, 403, { error: 'origin' });
      if (!(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 415, { error: 'json 만' });
      const body = await readBody(req);
      if (url.pathname === '/api/send') {
        const { name } = body; const text = String(body.text || '').trim();
        if (!validJobName(name) || !text) return send(res, 400, { error: '일 이름·내용 필요' });
        const meta = readJson(jobPaths(name).json);
        if (!meta || !meta.session_id || !ACCOUNTS[meta.account]) return send(res, 400, { error: '이 일은 이어 말할 수 없어요(현황판 전에 맡긴 일)' });
        if (meta.archived && !isRunning(name)) setArchived(name, false);   // 말을 걸면 다시 위로
        if (!queues.has(name)) queues.set(name, []);
        queues.get(name).push(text);
        return send(res, 200, { ok: true, queued: isRunning(name) });
      }
      if (url.pathname === '/api/assign') {
        const name = String(body.name || '').trim(), acc = body.account, text = String(body.text || '').replace(/\r\n/g, '\n').trim();
        const due = normDue(body.due);
        if (!validNewJobName(name)) return send(res, 400, { error: '일 이름은 영문·숫자·- 만' });
        if (!QUEUE_ACCOUNTS.includes(acc)) return send(res, 400, { error: '계정을 고르세요' });
        if (acc !== 'any' && !loggedIn(acc)) return send(res, 400, { error: `${ACCOUNTS[acc].title}은 로그인 전 — ${path.basename(ACCOUNTS[acc].opener)} 를 열고 /login` });
        if (!text) return send(res, 400, { error: '지시문이 비어 있음' });
        if (text.includes('�')) return send(res, 400, { error: '지시문 글자가 깨져 있음(UTF-8 아님)' });
        if (due === undefined) return send(res, 400, { error: '납품일은 2026.12.31 꼴로' });
        const P = jobPaths(name);
        if (fs.existsSync(P.md) || readJson(P.json) || readQueue().some((x) => x.name === name)) return send(res, 400, { error: `이미 있는 일 이름: ${name}` });
        fs.writeFileSync(P.md, text + '\n');
        if (body.mode === 'now') {
          const usage = usageByAccount();
          const cands = acc === 'any' ? Object.keys(ACCOUNTS).filter(loggedIn) : [acc];
          const free = cands.find((k) => !accountBusy(k) && !((fiveHourPercent(k, usage) ?? 0) >= 90)) || (acc !== 'any' && !accountBusy(acc) ? acc : null);
          if (free) { startNew(name, free, '사용자', due); return send(res, 200, { ok: true, started: free }); }
        }
        enqueue({ name, account: acc, due, added_by: '사용자' });
        return send(res, 200, { ok: true, queued: true });
      }
      if (url.pathname === '/api/queue') {
        const q = readQueue(); const i = q.findIndex((x) => x.name === body.name);
        if (i < 0) return send(res, 404, { error: '줄에 없음' });
        if (body.op === 'up' && i > 0) [q[i - 1], q[i]] = [q[i], q[i - 1]];
        else if (body.op === 'down' && i < q.length - 1) [q[i + 1], q[i]] = [q[i], q[i + 1]];
        else if (body.op === 'remove') q.splice(i, 1);
        writeQueue(q);
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/usage-refresh') {
        const k = body.account;
        if (k !== 'main' && !ACCOUNTS[k]) return send(res, 400, { error: '계정' });
        return send(res, 200, { ok: true, started: refreshUsage(k) });
      }
      if (url.pathname === '/api/archive') {   // { name, on } 하나 · { all: true } 끝난 일 모두 보관
        if (body.all) {
          const names = listJobs().filter((j) => FINISHED.has(j.status) && j.queued === 0 && j.archived !== true).map((j) => j.name);
          let n = 0; for (const nm of names) if (setArchived(nm, true)) n++;
          return send(res, 200, { ok: true, count: n });
        }
        if (!validJobName(body.name)) return send(res, 400, { error: '일 이름' });
        if (!setArchived(body.name, !!body.on)) return send(res, 400, { error: body.on ? '실행 중인 일은 보관할 수 없어요' : '없는 일' });
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/auto') {
        writeSettings({ autoDequeue: !!body.on });
        if (body.on) autoDequeue();
        return send(res, 200, { ok: true, auto: !!body.on });
      }
      if (url.pathname === '/api/unqueue') {
        const q = queues.get(body.name); if (q) q.splice(Number(body.index), 1);
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/stop') {
        const { name } = body;
        if (!validJobName(name)) return send(res, 400, { error: '일 이름' });
        const P = jobPaths(name); const meta = readJson(P.json);
        if (!meta || meta.status !== 'running' || !meta.claude_pid || !pidAlive(meta.claude_pid)) return send(res, 400, { error: '실행 중이 아님' });
        writeJson(P.json, { ...meta, stop_requested: true });
        queues.delete(name);
        const pid = String(Number(meta.claude_pid));
        if (process.platform === 'win32') execFile('taskkill', ['/PID', pid, '/T', '/F'], { windowsHide: true }, () => { });
        else try { process.kill(Number(pid), 'SIGTERM'); } catch { }
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/terminal') {
        const acc = ACCOUNTS[body.account];
        if (!acc) return send(res, 400, { error: '계정' });
        if (!fs.existsSync(acc.opener)) return send(res, 404, { error: `${path.basename(acc.opener)} 없음` });
        spawn('cmd.exe', ['/c', 'start', '""', acc.opener], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'not found' });
    }
    send(res, 405, { error: 'method' });
  } catch (e) {
    send(res, 500, { error: String(e.message || e) });
  }
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`포트 ${PORT} 이(가) 이미 쓰이고 있습니다. 다른 포트로 바꾸지 않고 멈춥니다. (이미 켜진 현황판이면 http://localhost:${PORT} 를 여세요)`);
  } else console.error('서버 오류:', e.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => console.log(`현황판: http://localhost:${PORT}  (끄려면 이 창을 닫거나 Ctrl+C)`));
