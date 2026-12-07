// 원본: 사내 저장소 remake_site/server/scripts/ops/preview-check.mjs (공개본에 맞게 줄임)
// 미리보기 확인 한 호출 — headless Chrome 으로 미리보기(runtime/)를 열어 쪽·누를 차례를 돌리고 소리 기록·위젯 값을 모아 낸다.
// 쓰는 법: node checks/preview-check.mjs <차시ID> [--page=<쪽 번호> | --pages=<쪽 번호>] [--steps='<JSON 배열>' | --steps-file=<파일> | --walk(samples/courses/<ID>/walk/<쪽>.json)]
//                                       [--read=이름,이름] [--shot=<png>] [--expect=<파일.json>] [--fail-shots=<폴더>] [--courses=samples/courses]
//                                       [--base=http://localhost:5180] [--headed] [--json]
//   step: {"click":"이름"|{"x":960,"y":540}} · {"drag":"이름","to":"이름"|{x,y}[,"hold":true — 끄는 중에 멈춤(떼지 않음)]} · {"wait":ms} · {"waitSound":true|ms}(도는 소리가 다 끝나 0.8초 조용할 때까지, 한도 30초)
//         · {"eval":"실행 창 안 JS 식"}(값을 돌려줌) · {"goto":쪽 번호[,"fresh":true — 그 쪽을 처음 상태로(PLAYER.nav.reset)][,"title":"쪽 이름에 든 글"]}
//         · {"expect":{"sound":false,"grow":false,"vis":{"이름":true},"box":{"이름":{x,y,w,h}}},"wait":ms,"tag":"이름표"}(기대 — 마지막 누르기 뒤 낭독 남·안 남, 누른 위젯 커짐, 보임·자리.
//           다르면 그 step 실패, --fail-shots=<폴더> 면 그때만 그림)
//         · {"next":true|false}(기대 — 다음 단추 열림·닫힘, 아니면 그 step 실패. 열림은 5초까지 기다림) · 어느 step 이든 "read":true 면 그 뒤 --read 값을 같이 적음. 좌표는 실행 화면 1920×1080 기준.
//   출력: 쪽마다 소리(w 위젯·n 파일·p play·e ended ms — 앞 소리가 도는 중 다음 play 면 ov), 다음 단추(nav.state), --read 위젯(보임·x,y,w,h·글), step 성공/실패, 콘솔 오류(알려진 것은 수만)
//   summary = 「소리 확인 n/m」(ended 까지 온 소리 수/전체) · --expect 다름 수. ended 가 없는 소리는 confirmed:false + why(소리 안 나는 환경·한도 시간 넘음·멈춤)
//   --expect=<파일.json> {"위젯 이름": {"x":..,"y":..,"w":..,"h":..,"vis":true,"text":"글"}}(보임·글 열쇠도 됨, 적은 것만 비교) — 끝 상태의 실행 DOM 값과 비교해
//         다른 것만 expect.diff 에 줄로(위치·크기 허용 ±2px, 글은 빈칸을 모아 비교). 문서 값을 실행기가 덮었는지 잡는 용도.
//   기본 출력은 줄 머리 ✓(모두 됨)·✗(step 실패·기대와 다름)·⚠(끝까지 확인 못 한 소리) — --json 이면 원래대로 JSON 하나.
//   끝 코드: 0 = 모두 됨, 1 = step 실패·기대와 다름, 2 = 점검 못 함(서버 꺼짐·미리보기 안 열림·인자 잘못).
//   주소: 로컬 미리보기(localhost:5180)만 열고 바깥 주소는 막는다(막은 수는 출력 blocked). 문서를 저장하지 않는다. 브라우저 프로필은 OS 임시 폴더.
//   Playwright: 저장소에 없으면 npx 캐시(playwright-core)를 찾아 쓰고, 브라우저는 설치된 Chrome(없으면 Playwright Chromium).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):5180(\/|$)/;

// ── 인자 ──
const argv = process.argv.slice(2);
const opt = Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => { const i = a.indexOf('='); return i < 0 ? [a.slice(2), true] : [a.slice(2, i), a.slice(i + 1)]; }));
const course = (argv.find((a) => !a.startsWith('--')) || '').toUpperCase();
function die(msg) { console.log(opt.json ? JSON.stringify({ ok: false, error: msg }) : `✗ ${course} 점검 못 함 — ${msg}`); process.exit(2); }
if (!/^[A-Z0-9]+-[A-Z]{2}-\d+$/.test(course)) die('차시ID 가 필요합니다 (예 DEMO-KO-001)');
const base = String(opt.base || 'http://localhost:5180').replace(/\/$/, '');
if (!LOCAL.test(base + '/')) die(`로컬 주소(localhost:5180)만 됩니다: ${base}`);
const COURSES = path.resolve(ROOT, String(opt.courses || 'samples/courses'));
// --walk-all: walk/<쪽>.json 을 모두(--pages 가 있으면 그 쪽만) 한 쪽씩 --page=<쪽> --walk 로 돌리고 끝 코드는 가장 나쁜 것 (make.ts 의 walk 게이트가 부름)
if (opt['walk-all']) {
  const { spawnSync } = await import('node:child_process');
  const dir = path.join(COURSES, course, 'walk');
  const only = String(opt.pages || '').split(',').map(Number).filter((n) => n > 0);
  const pages = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).map((n) => /^(\d+)\.json$/.exec(n)?.[1]).filter(Boolean).map(Number)
    .filter((n) => !only.length || only.includes(n)).sort((a, b) => a - b);
  if (fs.existsSync(path.join(COURSES, course, 'review-checks.json'))) console.log('⚠ review-checks.json 은 공개본 preview-check 가 아직 돌리지 않음');
  let code = 0;
  for (const p of pages) {
    const pass = argv.filter((a) => a !== '--walk-all' && !a.startsWith('--pages=') && !a.startsWith('--page='));
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...pass, `--page=${p}`, '--walk'], { encoding: 'utf8', maxBuffer: 64 << 20 });
    process.stdout.write(`${r.stdout ?? ''}${r.stderr ?? ''}`);
    code = Math.max(code, r.status ?? 2);
  }
  if (!pages.length) console.log(`✓ ${course} walk 없음`);
  process.exit(code);
}
const startPage =Number(opt.page || String(opt.pages || '').split(',')[0] || 1);
let steps = [];
try {
  const walk = opt.walk ? path.join(COURSES, course, 'walk', `${startPage}.json`) : null;
  const file = opt['steps-file'] ? String(opt['steps-file']) : walk;
  steps = file ? JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')) : opt.steps ? JSON.parse(String(opt.steps)) : [];
} catch (e) { die(`steps JSON 을 못 읽음: ${e.message}`); }
if (!Array.isArray(steps)) die('steps 는 배열이어야 합니다');
const readNames = opt.read ? String(opt.read).split(',').map((s) => s.trim()).filter(Boolean) : [];
let expect = null;
if (opt.expect) {
  try { expect = JSON.parse(fs.readFileSync(String(opt.expect), 'utf8').replace(/^﻿/, '')); } catch (e) { die(`--expect JSON 을 못 읽음: ${e.message}`); }
  if (!expect || typeof expect !== 'object' || Array.isArray(expect)) die('--expect 는 {위젯 이름: {x,y,w,h,vis,text}} 꼴이어야 합니다');
}

// ── Playwright 찾기 (package.json 은 고치지 않음) ──
function findPlaywright() {
  const req = createRequire(import.meta.url);
  for (const m of ['playwright-core', 'playwright']) try { return req(m); } catch { /* 다음 */ }
  const roots = [process.env.PLAYWRIGHT_CORE_DIR, path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData/Local'), 'npm-cache/_npx'), path.join(os.homedir(), '.npm/_npx')].filter(Boolean);
  for (const r of roots) {
    if (!fs.existsSync(r)) continue;
    const dirs = fs.existsSync(path.join(r, 'package.json')) ? [r] : fs.readdirSync(r).map((d) => path.join(r, d, 'node_modules')).filter((d) => fs.existsSync(path.join(d, 'playwright-core/package.json')));
    dirs.sort((a, b) => fs.statSync(path.join(b, 'playwright-core/package.json')).mtimeMs - fs.statSync(path.join(a, 'playwright-core/package.json')).mtimeMs);
    for (const d of dirs) try { return createRequire(path.join(d, 'x.js'))('playwright-core'); } catch { /* 다음 */ }
  }
  die('playwright 를 못 찾음 — `npm i` 로 받거나 `npx -y playwright@1 --version` 을 한 번 돌려 npx 캐시에 받아 두세요');
}
const { chromium } = findPlaywright();

// ── 실행 창(stage.html) 안에 미리 심는 것: 소리 기록 → 바깥 창(top)의 __pc 에 (실행 창이 다시 떠도 이어짐) ──
function frameInit() {
  if (!/stage\.html/.test(location.pathname)) {
    if (window === window.top) {
      const pc = (window.__pc = { snd: [], pages: [] });
      window.addEventListener('message', (ev) => {
        const c = ev.data;
        if (c && c.cp === 'pageRun') pc.pages.push([Date.now(), String(c.pid)]);
      });
    }
    return;
  }
  const top = window.top;
  const ids = new WeakMap();
  function wname(el) {
    for (let d = el; d; d = d.parentNode) if (d.dataset && d.dataset.oid) return d.dataset.name || d.dataset.oid;
    return '';
  }
  function log(el, t) {
    if (!top.__pc) return;
    // 번호는 top 에서 — 실행 창이 다시 떠도 겹치지 않게. 끝에 상태(재생 위치·오류)를 보려고 요소도 top 에 둔다
    if (!ids.has(el)) { const id = (top.__pc.seq = (top.__pc.seq || 0) + 1); ids.set(el, id); (top.__pcEls ??= new Map()).set(id, el); }
    const src = (el.currentSrc || el.src || '').split('/').pop().split('?')[0];
    top.__pc.snd.push({ t: Date.now(), k: t, id: ids.get(el), n: src, w: wname(el), ct: el.currentTime, dur: el.duration });
  }
  const seen = new WeakSet();
  function hook(el) {
    if (seen.has(el)) return;
    seen.add(el);
    for (const t of ['play', 'ended', 'pause', 'error']) el.addEventListener(t, () => log(el, t));
  }
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { hook(this); return play.apply(this, arguments); };
  for (const t of ['play', 'ended', 'pause', 'error']) document.addEventListener(t, (e) => { if (e.target instanceof HTMLMediaElement && !seen.has(e.target)) { hook(e.target); log(e.target, t); } }, true);
}

// ── 실행 창 안에서 위젯 찾기·읽기 ──
function inFrame(arg) {
  const { names, pid, full } = arg;
  const F = window.courseFile;
  const st = document.getElementById('stage');
  const sr = st ? st.getBoundingClientRect() : { left: 0, top: 0, width: 1920 };
  const k = 1920 / (sr.width || 1920);
  const divs = {};
  for (const d of document.querySelectorAll('div[data-oid]')) divs[d.dataset.oid] = d;
  const out = {};
  for (const n of names) {
    let id = null;
    for (const objs of [F && F.pages[pid] && F.pages[pid].objects, F && F.common && F.common.objects]) {
      if (!objs) continue;
      id = Object.keys(objs).find((o) => objs[o].name === n && divs[o]);
      if (id) break;
    }
    const d = id && divs[id];
    if (!d) { out[n] = null; continue; }
    const r = d.getBoundingClientRect();
    const cs = getComputedStyle(d);
    let op = 1;
    for (let e = d; e && e !== document.body; e = e.parentElement) op *= Number(getComputedStyle(e).opacity || 1);
    const vis = !!(r.width && r.height && cs.visibility !== 'hidden' && (d.checkVisibility ? d.checkVisibility() : d.offsetParent));
    out[n] = { vis, x: Math.round((r.left - sr.left) * k), y: Math.round((r.top - sr.top) * k), w: Math.round(r.width * k), h: Math.round(r.height * k), cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    if (op < 0.99) out[n].op = Math.round(op * 100) / 100;
    const tx = (d.innerText || '').replace(/\s+/g, ' ').trim();
    if (tx) out[n].text = full ? tx : tx.slice(0, 40);
  }
  return { out, sl: sr.left, st: sr.top, k };
}

const t0 = Date.now();
const res = { summary: '', ok: true, course, pages: {}, steps: [], console: { errors: [], known: 0 }, blocked: { n: 0, hosts: [] } };
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const KNOWN = /ERR_FAILED|ERR_BLOCKED|net::ERR_ABORTED|fonts\.(googleapis|gstatic)|Failed to load resource/;

let browser;
try {
  try { browser = await chromium.launch({ channel: 'chrome', headless: !opt.headed, args: ['--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] }); }
  catch { browser = await chromium.launch({ headless: !opt.headed, args: ['--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }); }
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  // 로컬 주소만 연다. 바깥 주소는 막는다(보내지 않음) — 글꼴 두 곳(GET)만 엶(실제 화면과 같은 글꼴로 찍히게)
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (LOCAL.test(u) || /^(data|blob):/.test(u)) return r.continue();
    if (FONTS.test(u) && r.request().method() === 'GET') return r.continue();
    res.blocked.n++;
    const h = (/^\w+:\/\/([^/]+)/.exec(u) || [])[1] || u.slice(0, 40);
    if (!res.blocked.hosts.includes(h) && res.blocked.hosts.length < 6) res.blocked.hosts.push(h);
    return r.abort('blockedbyclient');
  });
  await ctx.addInitScript(frameInit);
  const page = await ctx.newPage();
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (KNOWN.test(t)) res.console.known++;
    else if (res.console.errors.length < 6) res.console.errors.push(t.slice(0, 160));
  });
  page.on('pageerror', (e) => { if (res.console.errors.length < 6) res.console.errors.push(('pageerror ' + e.message).slice(0, 160)); });

  try {
    await page.goto(`${base}/?course=${course}&page=${startPage}`);
    await page.waitForSelector('#pv-page option', { state: 'attached', timeout: 30000 });
  } catch (e) { const er = new Error(`${course} 미리보기가 안 열림(서버 꺼짐·차시 없음) — ${String(e.message || e).split('\n')[0]}`); er.fatal = true; throw er; }
  const options = await page.$$eval('#pv-page option', (o) => o.map((x) => ({ v: x.value, t: (x.textContent || '').trim() })));
  const frame = () => page.frames().find((f) => /stage\.html/.test(f.url()));
  const curPid = () => page.$eval('#pv-page', (s) => s.value).catch(() => null);
  const pc = () => page.evaluate(() => window.__pc);

  // 그 쪽의 열림(pageRun)을 기다려 그 시각을 돌려줌(from = 그 뒤 기록만 봄)
  async function settle(pid, from, ms = 15000) {
    const end = Date.now() + ms;
    let at = null;
    while (Date.now() < end && at === null) {
      const hit = (await pc()).pages.slice(from).find((x) => x[1] === pid);
      if (hit) at = hit[0];
      else await page.waitForTimeout(150);
    }
    if (at === null) throw new Error(`쪽 ${pid} 이 안 열림`);
    await page.waitForTimeout(400);
    return at;
  }
  async function gotoNo(no, first, fresh = false) {
    const o = options[no - 1];
    if (!o) throw new Error(`쪽 ${no} 없음(1~${options.length})`);
    const from = first ? 0 : (await pc()).pages.length;
    let at = null;
    if ((await curPid()) !== o.v) { await page.selectOption('#pv-page', o.v); at = await settle(o.v, from); }
    else if (first) at = await settle(o.v, from);
    else if (!fresh) return o.v;
    if (fresh && !first) {
      // 그 쪽을 처음 상태로 — 이 실행기는 쪽을 떠났다 와도 하던 차례를 이어서, 옆 쪽에 다녀오는 대신 PLAYER.nav.reset 으로 기억을 지우고 다시 엶
      const f0 = (await pc()).pages.length;
      await frame().evaluate((pid) => window.PLAYER.nav.reset(pid), o.v);
      at = await settle(o.v, f0);
    }
    res.pages[o.v] ??= { no, title: o.t, from: at - t0 };
    return o.v;
  }
  let pid = await gotoNo(startPage, true);
  const sndFrom = res.pages[pid].from + t0;

  async function locate(names, full = false) {
    const f = frame();
    if (!f) throw new Error('실행 창이 없음');
    return f.evaluate(inFrame, { names, pid: await curPid(), full });
  }
  async function frameBox() { return page.locator('iframe.pv-frame').boundingBox(); }
  async function point(target) {
    const fb = await frameBox();
    if (typeof target === 'string') {
      const r = await locate([target]);
      const w = r.out[target];
      if (!w) throw new Error(`위젯 ${target} 없음`);
      if (!w.vis) throw new Error(`위젯 ${target} 안 보임`);
      return { x: fb.x + w.cx, y: fb.y + w.cy };
    }
    if (target && typeof target.x === 'number') {
      const r = await locate([]);
      return { x: fb.x + r.sl + target.x / r.k, y: fb.y + r.st + target.y / r.k };
    }
    throw new Error('누를 곳(이름 또는 {x,y})이 없음');
  }
  async function waitSound(limit) {
    const end = Date.now() + limit;
    let quietSince = Date.now();
    while (Date.now() < end) {
      const s = (await pc()).snd;
      const on = new Set();
      for (const e of s) if (e.k === 'play') on.add(e.id); else on.delete(e.id);
      if (on.size) quietSince = Date.now();
      else if (Date.now() - quietSince >= 800) return true;
      await page.waitForTimeout(150);
    }
    throw new Error(`소리가 ${limit}ms 안에 안 끝남`);
  }
  async function readNow() { if (!readNames.length) return undefined; const r = await locate(readNames); return Object.fromEntries(Object.entries(r.out).map(([n, w]) => [n, w && (({ cx, cy, ...rest }) => rest)(w)])); }

  // 마지막 누르기·끌기(expect 가 봄): 시각·소리 기록 자리·누른 위젯 크기
  let lastAct = null;
  async function markAct(target) {
    const sndN = (await pc()).snd.length;
    let w0 = null;
    if (typeof target === 'string') { const r = await locate([target]).catch(() => null); const w = r && r.out[target]; if (w) w0 = { w: w.w, h: w.h }; }
    lastAct = { t: Date.now(), sndN, name: typeof target === 'string' ? target : null, w0 };
  }
  // 기대 확인(고친 동작이 되풀이 안 되는지): 적은 것만 보고 다른 것을 줄로 — 하나라도 있으면 그 step 실패
  //   {"expect":{"sound":false|true, "grow":false|true, "vis":{"이름":true}, "box":{"이름":{x,y,w,h}}}, "wait":1500, "tag":"이름표"}
  //   sound = 마지막 누르기 뒤 낭독이 났는지(효과음 = 위젯 이름에 SFX 가 든 소리는 뺌, "soundIgnore":"정규식"으로 더 뺌) · grow = 마지막에 누른 위젯이 1% 넘게 커졌는지(wait 동안 0.15초마다 잼)
  async function expectStep(s) {
    const want = s.expect || {};
    const wait = Number(s.wait ?? 1500);
    const diff = [];
    let maxW = 0;
    const end = Date.now() + wait;
    do {
      if (want.grow !== undefined && lastAct && lastAct.name) { const r = await locate([lastAct.name]).catch(() => null); const w = r && r.out[lastAct.name]; if (w && w.vis) maxW = Math.max(maxW, w.w); }
      await page.waitForTimeout(150);
    } while (Date.now() < end);
    if (want.sound !== undefined) {
      if (!lastAct) diff.push('sound: 앞에 누르기·끌기 step 이 없음');
      else {
        const ign = s.soundIgnore ? new RegExp(String(s.soundIgnore)) : null;
        const plays = (await pc()).snd.slice(lastAct.sndN).filter((e) => e.k === 'play' && !/SFX/i.test(e.w || '') && !(ign && ign.test(`${e.w} ${e.n}`)));
        const got = plays.length > 0;
        if (got !== !!want.sound) diff.push(`소리 기대 ${want.sound ? '남' : '안 남'} · 실제 ${got ? `남(${[...new Set(plays.map((e) => e.w || e.n))].join(',').slice(0, 60)})` : '안 남'}`);
      }
    }
    if (want.grow !== undefined) {
      if (!lastAct || !lastAct.name || !lastAct.w0) diff.push('grow: 앞에 이름으로 누른 step 이 없음');
      else { const got = maxW > lastAct.w0.w * 1.01; if (got !== !!want.grow) diff.push(`${lastAct.name} 커짐 기대 ${want.grow ? '커짐' : '안 커짐'} · 실제 ${got ? `커짐(폭 ${lastAct.w0.w}→${maxW})` : '안 커짐'}`); }
    }
    const names = [...new Set([...Object.keys(want.vis || {}), ...Object.keys(want.box || {})])];
    if (names.length) {
      const r = await locate(names);
      for (const n of Object.keys(want.vis || {})) { const got = !!(r.out[n] && r.out[n].vis && (r.out[n].op ?? 1) > 0.05); if (got !== !!want.vis[n]) diff.push(`${n} 보임 기대 ${!!want.vis[n]} · 실제 ${r.out[n] ? got : '위젯 없음'}`); }
      for (const [n, b] of Object.entries(want.box || {})) {
        const g = r.out[n];
        if (!g) { diff.push(`${n} 없음`); continue; }
        for (const k of ['x', 'y', 'w', 'h']) if (typeof b[k] === 'number' && Math.abs(g[k] - b[k]) > 2) diff.push(`${n} ${k} 기대 ${b[k]} · 실제 ${g[k]}`);
      }
    }
    if (diff.length) {
      if (opt['fail-shots']) {
        const dir = path.resolve(String(opt['fail-shots']));
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, `${String(s.tag || 'step').replace(/[^\w가-힣-]+/g, '_').replace(/^_+|_+$/g, '') || 'step'}.png`);
        await page.locator('iframe.pv-frame').screenshot({ path: file }).catch(() => {});
        (res.failShots ??= []).push(file);
      }
      throw new Error(diff.join(' / '));
    }
  }

  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const rec = { i, k: Object.keys(s).find((x) => !['read', 'to', 'tag', 'wait', 'fresh', 'title', 'soundIgnore'].includes(x)) || (s.wait !== undefined ? 'wait' : '?'), ok: true, at: Date.now() - t0 };
    if (s.tag) rec.tag = s.tag;
    try {
      if (s.expect !== undefined) await expectStep(s);
      else if (s.click !== undefined) { await markAct(s.click); const p = await point(s.click); await page.mouse.click(p.x, p.y); await page.waitForTimeout(200); }
      else if (s.drag !== undefined) {
        await markAct(s.drag);
        const a = await point(s.drag); const b = await point(s.to);
        await page.mouse.move(a.x, a.y); await page.mouse.down();
        for (let n = 1; n <= 12; n++) { await page.mouse.move(a.x + ((b.x - a.x) * n) / 12, a.y + ((b.y - a.y) * n) / 12); await page.waitForTimeout(25); }
        if (s.hold) await page.waitForTimeout(300); // hold = 손을 떼지 않음(끄는 중 상태·그림)
        else { await page.mouse.up(); await page.waitForTimeout(200); }
      } else if (s.wait !== undefined) await page.waitForTimeout(Number(s.wait));
      else if (s.waitSound !== undefined) await waitSound(typeof s.waitSound === 'number' ? s.waitSound : 30000);
      else if (s.eval !== undefined) { const v = await frame().evaluate(String(s.eval)); rec.val = v === undefined ? null : JSON.stringify(v).slice(0, 200); }
      else if (s.goto !== undefined) {
        pid = await gotoNo(Number(s.goto), false, !!s.fresh);
        // title = 그 쪽 이름에 들어 있어야 할 글(쪽 차례가 바뀌어 엉뚱한 쪽을 보는 일을 막음)
        const t = (options.find((x) => x.v === pid) || {}).t || '';
        if (s.title && !t.includes(String(s.title))) throw new Error(`쪽 ${s.goto} 이름 「${t}」에 「${s.title}」 없음 — 쪽 차례가 바뀌었으면 쪽 번호를 고치세요`);
      }
      else if (s.next !== undefined) {
        // 기대 — 다음 단추가 열림(true)·닫힘(false)인지(walk 끝 줄). 열림 기대는 5초까지 기다림
        const want = !!s.next;
        const end = Date.now() + (want ? 5000 : 0);
        let st;
        for (;;) {
          st = await frame().evaluate(() => { try { const x = window.PLAYER.nav.state(); return { next: !!x.next, done: !!x.done }; } catch (e) { return { error: String(e) }; } });
          if (st.error || st.next === want || Date.now() >= end) break;
          await page.waitForTimeout(200);
        }
        rec.val = JSON.stringify(st);
        if (st.error) throw new Error(`다음 단추 상태를 못 읽음: ${st.error}`);
        if (st.next !== want) throw new Error(`다음 단추 기대 ${want ? '열림' : '닫힘'} · 실제 ${st.next ? '열림' : '닫힘'}`);
      } else throw new Error('모르는 step');
      if (s.read) rec.read = await readNow();
    } catch (e) { rec.ok = false; rec.err = String(e.message || e).split('\n')[0].slice(0, 140); res.ok = false; }
    rec.ms = Date.now() - t0 - rec.at;
    res.steps.push(rec);
  }

  // 마지막 상태: 지금 쪽의 --read · 다음 단추 · 그림
  pid = (await curPid()) || pid; // 다음 단추 등으로 옮겨 갔으면 그 쪽
  const lo = options.find((x) => x.v === pid);
  const last = (res.pages[pid] ??= { no: options.indexOf(lo) + 1, title: lo ? lo.t : pid });
  last.end = true;
  last.read = await readNow().catch((e) => ({ error: e.message }));
  last.next = await frame().evaluate(() => { try { const s = window.PLAYER.nav.state(); return { done: s.done, next: s.next, last: s.last }; } catch (e) { return { error: String(e) }; } }).catch(() => null);
  if (last.next) { const r = await locate(['NAV_NEXT', 'NAV_NEXT_GO']).catch(() => null); if (r) last.next.btn = Object.entries(r.out).filter(([, w]) => w && w.vis).map(([n, w]) => n + (w.op ? '@' + w.op : '')).join(',') || 'none'; }
  if (expect) {
    // 끝 상태의 실행 DOM 값과 기대 값 비교 — 다른 것만 줄로
    const names = Object.keys(expect);
    const r = await locate(names, true).catch((e) => ({ error: e.message }));
    const diff = [];
    if (r.error) diff.push(`읽기 실패: ${r.error}`);
    else for (const n of names) {
      const want = expect[n] || {};
      const got = r.out[n];
      if (!got) { diff.push(`${n}: 실행 화면에 없음`); continue; }
      for (const k of ['x', 'y', 'w', 'h']) if (typeof want[k] === 'number' && Math.abs(got[k] - want[k]) > 2) diff.push(`${n} ${k}: 기대 ${want[k]} · 실행 ${got[k]}`);
      const wv = want.vis ?? want['보임'];
      if (typeof wv === 'boolean' && wv !== got.vis) diff.push(`${n} 보임: 기대 ${wv} · 실행 ${got.vis}`);
      const wt = want.text ?? want['글'];
      const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
      if (wt !== undefined && norm(wt) !== norm(got.text)) diff.push(`${n} 글: 기대 「${norm(wt).slice(0, 40)}」 · 실행 「${norm(got.text).slice(0, 40)}」`);
    }
    res.expect = { page: last.no, checked: names.length, diff };
    if (diff.length) res.ok = false;
  }
  if (opt.shot) { await page.locator('iframe.pv-frame').screenshot({ path: path.resolve(String(opt.shot)) }); res.shot = path.resolve(String(opt.shot)); }

  // 끝날 때 각 소리 요소 상태(ended 가 없는 소리의 까닭을 가리는 데)
  // 0.4초 사이 두 번 재서 재생 위치가 움직이는지(도는 중 = 한도 시간 넘음, 안 움직임 = 소리 안 나는 환경)
  const snap = () => page.evaluate(() => [...(window.__pcEls || new Map())].map(([id, el]) => [id, { ct: el.currentTime, dur: el.duration, paused: el.paused, ended: el.ended, rs: el.readyState, err: el.error ? el.error.code : 0, conn: el.isConnected }])).catch(() => []);
  const tEnd = Date.now();
  const els = Object.fromEntries(await snap());
  await page.waitForTimeout(400);
  for (const [id, s] of await snap()) if (els[id]) els[id].moving = s.ct > els[id].ct;

  // 소리 기록을 쪽별로 — 쪽은 pageRun 시각으로 나눔
  const p = await pc();
  const pageAt = (t) => { let cur = null; for (const v of p.pages) if (v[0] <= t) cur = v[1]; return cur; };
  const open = new Map();
  const all = [];
  for (const e of p.snd) {
    if (e.t < sndFrom) continue; // 고른 쪽이 열리기 전 것은 뺌
    // 끝까지 돌면 pause → ended 차례로 온다 — 끝자리 pause 는 멈춤이 아님
    if (e.k === 'pause' && e.dur && e.ct >= e.dur - 0.05) continue;
    const pg = pageAt(e.t);
    const o = options.find((x) => x.v === pg);
    const bucket = res.pages[pg] ?? (res.pages[pg] = { no: options.indexOf(o) + 1, title: o ? o.t : pg });
    bucket.snd ??= [];
    if (e.k === 'play') {
      const row = e.w ? { w: e.w, p: e.t - t0, e: null } : { n: e.n, p: e.t - t0, e: null };
      const others = [...open.values()].filter((o) => o.id !== e.id);
      if (others.length) row.ov = others.map((o) => o.row.w || o.row.n).join(',');
      bucket.snd.push(row);
      open.set(e.id, { id: e.id, row });
      all.push({ id: e.id, row, t: e.t });
    } else {
      const o = open.get(e.id);
      if (o) { if (e.k === 'ended') o.row.e = e.t - t0; else o.row[e.k === 'pause' ? 'stop' : 'err'] = e.t - t0; open.delete(e.id); }
    }
  }
  // ended 까지 온 소리만 확인됨. 아니면 confirmed:false + 까닭
  for (const { id, row, t } of all) {
    if (row.e !== null) continue;
    row.confirmed = false;
    const st = els[id];
    const left = st && Number.isFinite(st.dur) ? ` ${st.ct.toFixed(1)}/${st.dur.toFixed(1)}초` : '';
    if (row.err !== undefined || (st && st.err)) row.why = '소리 안 나는 환경(재생 오류)';
    else if (row.stop !== undefined) row.why = '멈춤(쪽 이동·다른 소리·누름)';
    else if (!st) row.why = '소리 안 나는 환경(요소 상태 모름)';
    else if (!st.conn) row.why = '멈춤(실행 창이 다시 뜸)';
    else if (!st.paused && !st.ended && st.moving) row.why = `한도 시간 넘음(끝날 때 도는 중${left} — wait·waitSound 를 늘리세요)`;
    else if (!st.paused && !st.ended && tEnd - t < 1500) row.why = `한도 시간 넘음(끝나기 ${tEnd - t}ms 전에 시작 — 아직 불러오는 중)`;
    else row.why = `소리 안 나는 환경(재생 위치가 안 움직임${left})`;
  }
  const okSnd = all.filter((x) => x.row.e !== null).length;
  res.summary = `소리 확인 ${okSnd}/${all.length}`;
  for (const b of Object.values(res.pages)) if (b.snd) { b.overlap = b.snd.some((r) => r.ov); if (b.snd.length > 14) b.snd = [...b.snd.slice(0, 14), `…(+${b.snd.length - 14})`]; }
} catch (e) {
  res.ok = false;
  res.error = String(e.message || e).split('\n')[0];
  if (e.fatal || !res.steps.length) res.fatal = true;
} finally {
  if (browser) await browser.close().catch(() => {});
}

if (!res.summary) res.summary = '소리 확인 -(실행 실패)';
if (res.expect) res.summary += res.expect.diff.length ? ` · 기대와 다름 ${res.expect.diff.length}줄` : ` · 기대와 같음 ${res.expect.checked}개`;
if (!res.ok) res.summary += ' · 실패 있음';
const code = res.fatal ? 2 : res.ok ? 0 : 1;

// ── 출력(짧게 — 한 줄에 한 덩어리) ──
function fmt(v, d = 0) {
  const one = JSON.stringify(v);
  if (one === undefined) return 'null';
  if (d >= 3 || one.length < 110 || v === null || typeof v !== 'object') return one;
  const pad = ' '.repeat(d + 1);
  if (Array.isArray(v)) return '[\n' + v.map((x) => pad + fmt(x, d + 1)).join(',\n') + '\n' + ' '.repeat(d) + ']';
  return '{\n' + Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${pad}${JSON.stringify(k)}: ${fmt(x, d + 1)}`).join(',\n') + '\n' + ' '.repeat(d) + '}';
}
if (opt.json) console.log(fmt(res).replace(/^\{\n\s*("summary": )/, '{$1')); // summary 를 첫 줄에 (JSON 그대로 읽히게)
else {
  if (res.error) console.log(`✗ ${course} ${res.fatal ? '점검 못 함' : '실행 실패'} — ${res.error}`);
  else console.log(`${res.ok ? '✓' : '✗'} ${course} 미리보기 확인 ${startPage}쪽 — ${res.summary} · step ${res.steps.filter((s) => s.ok).length}/${res.steps.length}`);
  for (const s of res.steps) if (!s.ok) console.log(`✗ step ${s.i}(${s.k}${s.tag ? ' ' + s.tag : ''}) — ${s.err}`);
  for (const l of (res.expect && res.expect.diff) || []) console.log(`✗ 기대와 다름 ${l}`);
  for (const b of Object.values(res.pages)) {
    const snd = (b.snd || []).filter((r) => typeof r === 'object');
    console.log(`  ${b.title || b.no} — 소리 ${snd.length}${b.next ? ` · 다음 단추 ${b.next.next ? '열림' : '닫힘'}(${b.next.btn || ''})` : ''}${b.overlap ? ' · 소리 겹침' : ''}`);
    for (const r of snd) if (r.confirmed === false) console.log(`⚠ ${b.title || b.no} 소리 ${r.w || r.n} 끝까지 확인 못 함 — ${r.why}`);
  }
  for (const t of res.console.errors) console.log(`⚠ 콘솔 오류 ${t}`);
}
process.exit(code);
