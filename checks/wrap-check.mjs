// 원본: 사내 저장소 remake_site/server/scripts/ops/wrap-check.mjs (공개본에 맞게 줄임)
// 여러 줄 글 줄 수·꺾임 점검 — 읽기·알림만
//   생긴 까닭: 개념 카드 풀이 글이 Figma 글 칸 336px 에 우리 글꼴로 잰 첫 줄이 337px 남짓이라 실행 화면에서 낱말이 글자 단위로 꺾여(「많/은」) Figma 3줄이 4줄이 됨.
//   자리·크기 대조(figma-layout-audit)는 칸이 Figma 와 같으니 못 잡음 → 실행 화면에서 글 위젯의 실제 줄 수를 재어 Figma 줄 수와 견준다.
//
// 쓰는 법(미리보기 서버 node runtime/serve.mjs 켜 둠): node checks/wrap-check.mjs <차시ID> [--pages=4,5] [--courses=samples/courses] [--json] [--all] [--set-w=이름:폭,…] [--base=http://localhost:5180] [--headed]
//   짝: 쪽 ↔ Figma 화면 프레임(Snn)과 글 위젯 ↔ Figma TEXT 는 figma-layout-audit.mjs 의 짝 짓기 그대로(pageFrames·textScore) — 글(빈칸 뺀)·글자 크기(±1)가 같은 것만, 상태 프레임 중 가장 가까운 것.
//   Figma 줄 수: design json 노드의 lines(가짜 Figma 는 줄 수를 바로 적음). 없으면 원본처럼 — 높이 맞춤 글 = 높이 ÷ 줄 높이, 고정 칸 글 = 그린 글 높이로 어림.
//     둘 다 글 안 줄바꿈 수 + 1 보다 작으면 그것.
//   우리 줄 수: 미리보기에서 쪽마다 열고, 실행 창 안 그 위젯 div 를 사본으로 떠서(숨은 위젯·확대 연출과 상관없게) 같은 자리·폭에 놓고 잼 — 글 높이 ÷ 줄 높이.
//     낱말 꺾임 = 한 줄 끝 글자와 다음 줄 첫 글자가 둘 다 글자·숫자이고 그 사이에 빈칸·줄바꿈이 없음(「많/은」).
//   ⚠ = 우리 줄 수 > Figma 줄 수, 또는 낱말 꺾임. 같은 쪽 이름·위젯·글이 여러 쪽이면 한 줄로(쪽 목록).
//   재는 화면 = 1920×1400 창(실행 화면 배율 1 — --vw·--vh 로 바꿈). 배율이 1이 아니면 요약에 적음(몇 px 차이 글은 배율에 따라 꺾임이 달라짐).
//   --all = ⚠ 없는 짝도 줄마다 적음, --set-w=TXT_DESC:336 = 그 위젯 폭을 실행 창 안에서만 바꿔 잼(옛 판 재현 — course.json 은 그대로).
//   끝 코드: 0(⚠ 있어도 — 알림만), 실행 실패 2. 문서를 저장하지 않는다. 주소 막기·Playwright 찾기는 click-smoke.mjs 와 같음.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { pageFrames, figmaUnits, textScore, norm, W_CHROME, builtDoc, loadFigma } from './figma-layout-audit.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):5180(\/|$)/;
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

const argv = process.argv.slice(2);
const opt = Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => { const i = a.indexOf('='); return i < 0 ? [a.slice(2), true] : [a.slice(2, i), a.slice(i + 1)]; }));
const course = (argv.find((a) => !a.startsWith('--')) || '').toUpperCase();
function die(msg) { console.log(opt.json ? JSON.stringify({ ok: false, course, error: msg }) : `✗ ${course} 실행 실패 — ${msg}`); process.exit(2); }
if (!/^[A-Z0-9]+-[A-Z]{2}-\d+$/.test(course)) die('차시ID 가 필요합니다 (예 DEMO-KO-001)');
const COURSES = path.resolve(ROOT, String(opt.courses || 'samples/courses'));
const base = String(opt.base || 'http://localhost:5180').replace(/\/$/, '');
if (!LOCAL.test(base + '/')) die(`로컬 주소(localhost:5180)만 됩니다: ${base}`);
const onlyPages = opt.pages ? String(opt.pages).split(',').map(Number).filter(Boolean) : null;
const setW = Object.fromEntries(String(opt['set-w'] || '').split(',').filter(Boolean).map((s) => { const [k, v] = s.split(':'); return [k, Number(v)]; }));

// ── Figma·짝 ──
/** Figma 글 줄 수 */
function figLines(t) {
  const nl = String(t.t).split('\n').length;
  const lh = Number(t.lh) || (t.fs ?? 30) * 1.2;
  let n;
  if (Number(t.lines) > 0) n = Number(t.lines); // design json 이 적은 줄 수
  else if (t.ar === 'HEIGHT' || t.ar === 'WIDTH_AND_HEIGHT') n = Math.round(t.fh / lh);
  else if (t.frh) n = 1 + Math.round(Math.max(0, t.frh - 0.8 * (t.fs ?? 30)) / lh); // 고정 칸 — 그린 글 높이 ≈ (줄-1)·줄 높이 + 글자 높이(0.8em)
  else n = nl;
  return Math.max(n, nl);
}

const t0 = Date.now();
const fg = loadFigma(course);
if (!fg) die('design 폴더 없음(samples/courses/<ID>/design/<쪽>.json)');
const bd = await builtDoc(course);
if (bd.err) die(bd.err);
const plan = []; // 쪽마다 { n, pid, fab, items: [{ k, q, fig, node, frame }] }
for (const p of pageFrames(fg.snap, bd.doc)) {
  if (onlyPages && !onlyPages.includes(p.n)) continue;
  if (!p.key) continue;
  const items = [];
  const fu = p.fr.map((fr) => ({ fr, texts: figmaUnits(fr).texts }));
  for (const w of p.W) {
    if (w.img || w.chrome || W_CHROME.test(w.k) || !w.k || !norm(w.q)) continue;
    let best = null;
    for (const { fr, texts } of fu) for (const t of texts) {
      if (norm(t.t) !== norm(w.q)) continue; // 글이 똑같은 것만
      if (w.fs && t.fs && Math.abs(w.fs - t.fs) > 1) continue; // 글자 크기도 같은 것(같은 글이 녹음 창 26px 한 줄·카드 30px 두 줄로 함께 있는 쪽이 있었음)
      const s = textScore(w, t);
      if (s < 1e8 && (!best || s < best.s)) best = { s, t, fr };
    }
    if (!best) continue;
    items.push({ k: w.k, q: w.q, fig: figLines(best.t), node: best.t.id, nodeName: best.t.name, frame: best.fr.name, figW: Math.round(best.t.w), ourW: Math.round(w.w) });
  }
  if (items.length) plan.push({ n: p.n, pid: p.pid, fab: p.fab, items });
}

// ── 실행 창에서 재기 ──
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
function frameInit() {
  if (window !== window.top) return;
  window.__wc = { pages: [] };
  window.addEventListener('message', (ev) => {
    const c = ev.data;
    if (c && c.cp === 'pageRun') window.__wc.pages.push(String(c.pid));
  });
}
/** 실행 창 안: 위젯 사본을 떠서 줄 수·낱말 꺾임을 잰다 */
async function measure(arg) {
  const { keys, setW, pid } = arg;
  const F = window.courseFile;
  const stage = document.getElementById('stage') || document.body;
  const k = 1920 / (stage.getBoundingClientRect().width || 1920);
  const divs = {};
  for (const d of document.querySelectorAll('div.w[data-oid]')) divs[d.dataset.oid] = d;
  const byKey = {};
  // 지금 쪽(그다음 공통 부품)만 — 앞서 연 쪽의 같은 이름 위젯 div 가 DOM 에 남아 있음
  for (const objs of [(F.pages && F.pages[pid] && F.pages[pid].objects) || {}, (F.common && F.common.objects) || {}]) for (const [id, o] of Object.entries(objs)) {
    const name = o && o.name;
    if (name && keys.includes(name) && divs[id] && !byKey[name]) byKey[name] = divs[id];
  }
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;overflow:visible;visibility:hidden;pointer-events:none;';
  stage.appendChild(host);
  const jobs = [];
  for (const name of keys) {
    const d = byKey[name];
    if (!d) { jobs.push({ name, miss: true }); continue; }
    const c = d.cloneNode(true);
    c.style.display = 'block';
    c.style.visibility = 'hidden';
    c.style.transform = 'none';
    c.style.height = 'auto';
    if (setW[name]) c.style.width = `${setW[name] / k}px`;
    host.appendChild(c);
    // 글이 든 가장 안쪽 칸(바깥 div 안 pre-wrap div)
    const all = [c, ...c.querySelectorAll('*')].filter((e) => !/^(BR|SPAN|FONT|B|I|U|STRONG|EM)$/.test(e.tagName));
    const txt = c.textContent.trim();
    let inner = c;
    for (const e of all) if (e.textContent.trim() === txt) inner = e;
    inner.style.height = 'auto';
    jobs.push({ name, c, inner });
  }
  // 글꼴(그 글자 조각)까지 받은 뒤 잼
  void host.offsetHeight;
  await Promise.all(jobs.filter((j) => j.inner).map((j) => { const cs = getComputedStyle(j.inner); return document.fonts.load(`${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, j.inner.textContent).catch(() => {}); }));
  await document.fonts.ready;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const out = {};
  for (const j of jobs) {
    if (j.miss) { out[j.name] = { miss: true }; continue; }
    const cs = getComputedStyle(j.inner);
    const sc = j.c.getBoundingClientRect().width / (j.c.offsetWidth || 1) || 1;
    const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
    // 글자마다 줄(top) — 낱말 꺾임과 줄 글
    const chars = [];
    const tw = document.createTreeWalker(j.inner, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let node;
    while ((node = tw.nextNode())) {
      if (node.nodeType === 1) { if (node.tagName === 'BR') chars.push({ ch: '\n', br: true }); continue; }
      const s = node.nodeValue;
      for (let i = 0; i < s.length; i++) {
        const r = document.createRange();
        r.setStart(node, i);
        r.setEnd(node, i + 1);
        const rc = [...r.getClientRects()].filter((x) => x.width > 0 || x.height > 0);
        chars.push({ ch: s[i], top: rc.length ? rc[0].top : null });
      }
    }
    const lines = [];
    let cur = null, lastTop = null;
    const breaks = [];
    for (let i = 0; i < chars.length; i++) {
      const x = chars[i];
      if (x.br || x.ch === '\n') { if (cur) lines.push(cur); cur = null; lastTop = null; continue; }
      if (x.top == null) { if (cur) cur.t += x.ch; continue; }
      if (lastTop == null || x.top > lastTop + (lh * sc) / 2) {
        // 줄바꿈 없이 넘어감 = 저절로 꺾임 — 앞 글자와 이 글자가 둘 다 글자·숫자면 낱말 꺾임
        const prev = chars[i - 1];
        if (cur && prev && !prev.br && /[\p{L}\p{N}]/u.test(prev.ch) && /[\p{L}\p{N}]/u.test(x.ch)) breaks.push(`${cur.t.trim().split(/\s+/).pop()}/${chars.slice(i).map((c) => c.ch).join('').split(/[\s\n]/)[0]}`);
        if (cur) lines.push(cur);
        cur = { t: '' };
        lastTop = x.top;
      }
      cur.t += x.ch;
    }
    if (cur) lines.push(cur);
    const hLines = Math.round(j.inner.getBoundingClientRect().height / sc / lh);
    out[j.name] = { lines: Math.max(hLines, lines.length), byChar: lines.length, breaks, text: lines.map((l) => l.t.trim()).join(' / '), w: Math.round(j.c.offsetWidth * k), fs: Math.round(parseFloat(cs.fontSize) * k * 10) / 10 };
  }
  host.remove();
  return { k, out };
}

const res = { ok: true, course, figma: fg.file, pairs: 0, warn: [], miss: 0, changed: 0, rows: [] };
if (plan.length) {
  const { chromium } = findPlaywright();
  let browser;
  try {
    try { browser = await chromium.launch({ channel: 'chrome', headless: !opt.headed, args: ['--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }); }
    catch { browser = await chromium.launch({ headless: !opt.headed, args: ['--autoplay-policy=no-user-gesture-required'] }); }
    const ctx = await browser.newContext({ viewport: { width: Number(opt.vw || 1920), height: Number(opt.vh || 1400) } }); // 실행 화면이 1920 그대로(배율 1)가 되게 — 배율이 다르면 경계 글(몇 px 차이)의 꺾임이 달라짐(0.96배에서는 안 꺾이던 글이 있었음)
    await ctx.route('**/*', (r) => {
      const u = r.request().url();
      if (LOCAL.test(u)) return r.continue();
      if (/^(data|blob):/.test(u)) return r.continue();
      if (FONTS.test(u) && r.request().method() === 'GET') return r.continue();
      return r.abort('blockedbyclient');
    });
    await ctx.addInitScript(frameInit);
    const page = await ctx.newPage();
    await page.goto(`${base}/?course=${course}&page=1`).catch(() => { throw new Error(`미리보기 서버가 응답 없음(${base}) — node runtime/serve.mjs 를 켜고 다시`); });
    await page.waitForSelector('#pv-page option', { state: 'attached', timeout: 30000 }).catch(() => { throw new Error(`${course} 미리보기가 안 열림(차시가 없거나 서버 오류)`); });
    const options = await page.$$eval('#pv-page option', (o) => o.map((x) => x.value));
    const frame = () => page.frames().find((f) => /stage\.html/.test(f.url()));
    const curPid = () => page.$eval('#pv-page', (s) => s.value).catch(() => null);
    const wc = () => page.evaluate(() => window.__wc);
    for (const pl of plan) {
      const v = options.includes(String(pl.pid)) ? String(pl.pid) : options[pl.n - 1];
      let from = (await wc()).pages.length;
      if ((await curPid()) !== v) await page.selectOption('#pv-page', v);
      else from = 0; // 처음 열린 쪽 그대로
      const end = Date.now() + 15000;
      while (Date.now() < end && !(await wc()).pages.slice(from).includes(v)) await page.waitForTimeout(150);
      if (!(await wc()).pages.slice(from).includes(v)) throw new Error(`쪽 ${pl.n} 이 안 열림`);
      await page.waitForTimeout(500);
      const f = frame();
      if (!f) throw new Error('실행 창이 없음');
      const m = await f.evaluate(measure, { keys: [...new Set(pl.items.map((x) => x.k))], setW, pid: v });
      res.k = Math.round(m.k * 1000) / 1000;
      for (const it of pl.items) {
        const r = m.out[it.k];
        res.pairs++;
        if (!r || r.miss) { res.miss++; continue; }
        if (norm(r.text.replace(/ \/ /g, '')) !== norm(it.q)) { res.changed++; continue; } // 실행 때 글이 바뀐 위젯(스크립트가 넣음)
        const why = [];
        if (r.lines > it.fig) why.push(`우리 ${r.lines}줄 > Figma ${it.fig}줄`);
        if (r.breaks.length) why.push(`낱말 꺾임 ${r.breaks.map((b) => `「${b}」`).join(' ')}`);
        const row = { page: pl.n, fab: pl.fab, k: it.k, ours: r.lines, fig: it.fig, breaks: r.breaks, text: r.text, w: r.w, figW: it.figW, fs: r.fs, node: it.node, nodeName: it.nodeName, frame: it.frame, why };
        res.rows.push(row);
      }
    }
  } catch (e) {
    await browser?.close().catch(() => {});
    die(String(e?.message ?? e).split('\n')[0]);
  }
  await browser?.close().catch(() => {});
}
// 같은 쪽 이름·위젯·글은 한 줄로
{
  const seen = new Map();
  res.rows = res.rows.filter((r) => {
    const key = [r.fab, r.k, r.text, r.why.join()].join('|');
    const h = seen.get(key);
    if (h) { (h.also ??= []).push(r.page); return false; }
    seen.set(key, r);
    return true;
  });
}
res.warn = res.rows.filter((r) => r.why.length).map((r) => `${r.page}쪽${r.also ? `(+${r.also.join(',')})` : ''} ${r.fab} ${r.k} — ${r.why.join(' · ')} (칸 ${r.w}·Figma ${r.figW}, ${r.fs}px, 「${r.text.slice(0, 40)}」)`);
res.sec = Math.round((Date.now() - t0) / 100) / 10;
res.summary = `줄 점검 짝 ${res.pairs}(쪽 ${plan.length}) · ⚠ ${res.warn.length}${res.k && Math.abs(res.k - 1) > 0.01 ? ` · 배율 ${res.k}(1 아님 — 경계 글은 다를 수 있음)` : ''}${res.miss ? ` · 못 잼 ${res.miss}` : ''}${res.changed ? ` · 실행 때 글 바뀜 ${res.changed}` : ''} · ${res.sec}초 (${fg.file})`;
if (opt.json) console.log(JSON.stringify(res));
else {
  console.log(`${res.warn.length ? '' : '✓ '}${course} ${res.summary}`);
  for (const l of res.warn) console.log(`  ⚠ ${l}`);
  if (opt.all) for (const r of res.rows.filter((x) => !x.why.length)) console.log(`  ✓ ${r.page}쪽 ${r.fab} ${r.k} 우리 ${r.ours} = Figma ${r.fig}줄 「${r.text.slice(0, 40)}」`);
}
process.exit(0);
