// 원본: 사내 저장소 remake_site/server/scripts/ops/solve-walk.mjs (공개본에 맞게 줄임)
// 끝까지 풀기 점검 — headless Chrome 으로 미리보기(runtime/)에서 차시의 쪽마다 끌기·누르기를 저절로 해 보며 그 쪽이 완료(다음 단추 열림)되는지 본다.
//   (생긴 까닭: 세 칸을 다 맞혀도 다음 단추가 안 열리는 쪽이 있었는데, 누르기 점검(click-smoke)은 콘솔 오류만 봐서 못 잡았음)
// 쓰는 법: node checks/solve-walk.mjs <차시ID> [--pages=5,7] [--courses=samples/courses] [--json] [--progress] [--activity(활동 쪽만)] [--skip=2,5(뺄 쪽)]
//            [--names(누른·끈 차례, stderr)] [--shots=<폴더 — 막힌 쪽 끝 화면 그림>] [--state-shots=<폴더 — 조작 뒤 가라앉은 화면마다 <쪽>_<차례>.png·.json,
//            화면 대 Figma 픽셀 대조(fig-pixel-check --states)가 씀>] [--page-sec=150] [--all-sec=1500] [--base=http://localhost:5180] [--headed]
//   풀이(정답을 모름 — 모든 갈래를 시도): 쪽을 열고 소리를 16배속으로 틀어 조용해질 때까지 → 바퀴마다 ① 열린 창 닫기(…CLOSE·…_X) ② 끌 카드(실행 중 끌기가 켜진 위젯 — data-drag="on")를
//     놓을 곳 후보(칸 이름 SLOT·BLANK·DROP·ZONE·BOX… 먼저, 그다음 그 쪽의 보이는 위젯 가운데)마다 끌어 놓아 보고, 카드가 제자리로 안 돌아오면(끌기 꺼짐·숨음·자리 바뀜) 맞음으로 셈
//     ③ 누를 위젯(click-smoke 와 같은 규칙 — 도움말·다시 하기·전체 화면 단추는 뺌)을 한 번씩 ④ 영상은 끝 0.3초 앞으로 ⑤ 쪽 안 넘김: 다음 단추가 흐리지 않으면 눌러 다음 화면으로.
//     조작마다 PLAYER.nav.state().done(쪽 완료)을 보고 켜지면 「통과」. 바퀴 8번(한 바퀴 동안 화면이 안 바뀌면 그만)·쪽 시간 한도(--page-sec)까지 안 켜지면 3초 더 기다린 뒤
//     「막힘」 = 끌어 놓은 카드가 있고 끌 카드가 모두 놓였는데 완료가 안 켜짐(확실한 학습 막힘, 끝 코드 1)
//     「못 풂」 = 그 밖 — 이 도구가 정답을 못 찾는 조작(화살표로 글자 돌리기·가린 단추·정한 차례 누르기 등)이거나 누르기만 하는 쪽의 막힘. preview-check 사람 차례로 가린다.
//   쪽을 떠나는 누름(쪽 안 다음 단추 등)은 「통과(쪽 떠남)」. 마지막 쪽은 done 으로만 봄.
//   issues.md(samples/courses/<ID>/issues.md)의 「끝까지 점검 확인됨: <쪽>쪽 — <까닭>」 줄이 있으면 그 쪽의 막힘은 멈춤에서 뺀다(⚠ 로 적음).
//   출력: 맨 앞 줄 요약 + 막힘은 「✗ 」, 못 풂·뺀 것은 「⚠ 」 줄. --json 이면 JSON 하나. 끝 코드: 막힘 1, 실행 실패 2, 없으면 0. 문서를 저장하지 않는다(미리보기만).
//   주소 막기·Playwright 찾기는 preview-check.mjs·click-smoke.mjs 와 같음.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):5180(\/|$)/;

const argv = process.argv.slice(2);
const opt = Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => { const i = a.indexOf('='); return i < 0 ? [a.slice(2), true] : [a.slice(2, i), a.slice(i + 1)]; }));
const course = (argv.find((a) => !a.startsWith('--')) || '').toUpperCase();
function die(msg) { console.log(opt.json ? JSON.stringify({ ok: false, course, error: msg }) : `✗ ${course} 실행 실패 — ${msg}`); process.exit(2); }
if (!/^[A-Z0-9]+-[A-Z]{2}-\d+$/.test(course)) die('차시ID 가 필요합니다 (예 DEMO-MA-002)');
const base = String(opt.base || 'http://localhost:5180').replace(/\/$/, '');
if (!LOCAL.test(base + '/')) die(`로컬 주소(localhost:5180)만 됩니다: ${base}`);
const onlyPages = opt.pages ? String(opt.pages).split(',').map(Number).filter(Boolean) : null;
const skipPages = opt.skip ? String(opt.skip).split(',').map(Number).filter(Boolean) : []; // 사람 차례(walk)가 있는 쪽 등
const PAGE_SEC = Number(opt['page-sec'] || 150);
const ALL_SEC = Number(opt['all-sec'] || 1500);
const ROUNDS = 8; // 바퀴 한도 — 한 바퀴 동안 화면이 안 바뀌면 거기서 멈춤
const COURSES = path.resolve(ROOT, String(opt.courses || 'samples/courses'));
const ISSUES = (() => { try { return fs.readFileSync(path.join(COURSES, course, 'issues.md'), 'utf8'); } catch { return ''; } })();
const solveOk = new Set([...ISSUES.matchAll(/끝까지 점검 확인됨\s*[:：]\s*(\d+)\s*쪽/g)].map((m) => Number(m[1])));
// --state-shots: 조작 뒤 가라앉을 때마다 화면이 바뀌었으면 실행 화면(1920×1080 — 기기 배율 1.2, 배치는 그대로)을 찍어 둠.
//   화면 안 함수(domBoxes·stateSig·scaledList·pageState)는 Figma 점검과 같이 쓰는 checks/fig-pixel-lib.mjs 에서 — 이 옵션을 줄 때만 불러옴
const STATE_SHOTS = opt['state-shots'] ? path.resolve(String(opt['state-shots'])) : null;
const lib = STATE_SHOTS ? await import('./fig-pixel-lib.mjs').catch((e) => die(`--state-shots 에는 checks/fig-pixel-lib.mjs 가 있어야 합니다 — ${e.message}`)) : null;
const W_CHROME_SRC = '^(GNB_|NAV_|PAGE_DOT|AFFORDANCE|QBAR_|POPUP_|HINT_|TAB_|LOCK_|INNING_|K_|NOTE_|SFX_|V_)'; // 공통 부품 이름(그림 비교에서 뺌)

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

// 실행 창 안: 소리 16배속 + 도는 소리 수를 top 에 (click-smoke 와 같음 — 늘 빠르게)
function frameInit() {
  if (window === window.top) {
    window.__sw = { pages: [], on: 0 };
    window.addEventListener('message', (ev) => {
      const c = ev.data;
      if (c && c.cp === 'pageRun') window.__sw.pages.push(String(c.pid));
    });
    return;
  }
  if (!/stage\.html/.test(location.pathname)) return;
  const top = window.top;
  const on = new Set();
  const fast = (el) => { if (el.tagName !== 'AUDIO') return; try { el.playbackRate = 16; } catch { /* 그대로 */ } };
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    fast(this);
    if (!this.__sw) {
      this.__sw = 1;
      this.addEventListener('ratechange', () => { if (this.tagName === 'AUDIO' && this.playbackRate !== 16) fast(this); });
      this.addEventListener('playing', () => { if (this.tagName === 'AUDIO') on.add(this); top.__sw && (top.__sw.on = on.size); });
      for (const t of ['pause', 'ended', 'error', 'emptied']) this.addEventListener(t, () => { on.delete(this); top.__sw && (top.__sw.on = on.size); });
    }
    return play.apply(this, arguments);
  };
  window.addEventListener('pagehide', () => { on.clear(); top.__sw && (top.__sw.on = 0); });
}

// 실행 창 안: 그 쪽 위젯 목록 — 누를 것·끌 것·놓을 곳 후보·닫기·쪽 완료
function scan(pid) {
  const F = window.courseFile;
  const pg = F && F.pages[pid];
  if (!pg) return { err: `쪽 ${pid} 문서 없음` };
  const code = String(pg.script || '');
  const lits = new Set();
  for (const m of code.matchAll(/(['"`])([A-Za-z][A-Za-z0-9_]*)\1/g)) lits.add(m[2]);
  const res = [];
  for (const m of code.matchAll(/\/(\^(?:\\.|\[(?:\\.|[^\]\n])*\]|[^/\\\n[])+)\/[gimsuy]*/g)) { try { res.push(new RegExp(m[1])); } catch { /* 정규식 아님 */ } }
  const CHROME = /^(GNB_|NAV_|DOT|DOTS_|PAGE_DOT|PGDOT|INN_|CP_|AFF_|HAND|LOCK_TIP|QBAR_|V_|SFX_|K_|BGM)/;
  const SKIP = /^BTN_HELP|RETRY|RESET|AGAIN|REDO|(^|_)FS(_|$)|FULL/i; // 도움말 창·다시 하기·전체 화면은 누르지 않음
  const CLOSE = /CLOSE|(^|_)X(_B)?$/;
  const divs = {};
  for (const d of document.querySelectorAll('div[data-oid]')) divs[d.dataset.oid] = d;
  const st = document.getElementById('stage');
  const sr = st ? st.getBoundingClientRect() : { left: 0, top: 0, width: 1920 };
  const k = 1920 / (sr.width || 1920);
  function box(d) {
    const r = d.getBoundingClientRect();
    const cs = getComputedStyle(d);
    let op = 1;
    for (let e = d; e && e !== document.body; e = e.parentElement) op *= Number(getComputedStyle(e).opacity || 1);
    const x = (r.left - sr.left) * k, y = (r.top - sr.top) * k, w = r.width * k, h = r.height * k;
    const inside = x + w > 0 && y + h > 0 && x < 1920 && y < 1080;
    const vis = !!(r.width >= 4 && r.height >= 4 && cs.visibility !== 'hidden' && op > 0.05 && inside && (d.checkVisibility ? d.checkVisibility() : d.offsetParent));
    // 누를 점 = 맨 위에 이 위젯(또는 그 안)이 닿는 자리 — 가운데부터 3×3 점, 그다음 가장자리 띠(겹쳐 끝만 보이는 카드도 사람은 누름). 다 덮였으면 cov(사람도 못 누름)
    let cx = r.left + r.width / 2, cy = r.top + r.height / 2, cov = false;
    if (vis) {
      cov = true;
      for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75], [0.5, 0.2], [0.5, 0.8], [0.2, 0.5], [0.8, 0.5], [0.06, 0.5], [0.94, 0.5], [0.5, 0.06], [0.5, 0.94], [0.06, 0.25], [0.06, 0.75], [0.94, 0.25], [0.94, 0.75]]) {
        const px = r.left + r.width * fx, py = r.top + r.height * fy;
        const el = document.elementFromPoint(px, py);
        if (el && (el === d || d.contains(el))) { cx = px; cy = py; cov = false; break; }
      }
    }
    return { vis, op, cov, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), cx, cy };
  }
  // 끌기 켜짐 = 실행기가 위젯 div 에 다는 data-drag="on"(낭독이 끝나 잠금이 풀린 뒤 켜지고, 맞게 놓으면 꺼짐)
  const dragOn = (d) => d.dataset.drag === 'on';
  const click = [], drag = [], spots = [], close = [];
  for (const [p, objs] of [[pid, pg.objects || {}], ['common', (F.common || {}).objects || {}]]) {
    for (const id of Object.keys(objs)) {
      const o = objs[id];
      const lb = o.name || '';
      const d = divs[id];
      if (!lb || !d) continue;
      const b = box(d);
      if (!b.vis) continue;
      const prefab = p !== pid;
      if (CLOSE.test(lb) && !/^(GNB_|NAV_)/.test(lb)) { close.push({ id, lb, ...b }); continue; }
      if (prefab) continue;
      if (dragOn(d)) { drag.push({ id, lb, ...b }); continue; } // 끌 카드(K_1 같은 이름도)
      if (CHROME.test(lb) && !/^K_\d/.test(lb)) continue; // 공통 부품·소리·숨긴 설정 — K_1 같은 카드 이름은 남김
      if (d.querySelector('audio,video')) continue;
      const own = (o.events || []).some((e) => /click|tap/i.test(e));
      const named = lits.has(lb) || res.some((r) => r.test(lb));
      if ((own || named) && !SKIP.test(lb) && !b.cov) click.push({ id, lb, ...b, tx: (d.innerText || '').replace(/\s+/g, ' ').slice(0, 40) });
      // 놓을 곳 후보: 화면 30% 보다 작은 보이는 위젯
      if (b.w * b.h >= 900 && b.w * b.h < 1920 * 1080 * 0.3) spots.push({ lb, x: b.x, y: b.y, w: b.w, h: b.h, cx: b.cx, cy: b.cy, q: /[?？]/.test(d.innerText || ''), named });
    }
  }
  click.sort((a, b) => a.y - b.y || a.x - b.x);
  let nav = null;
  try { const s = window.PLAYER.nav.state(); nav = { done: !!s.done, next: !!s.next, last: !!s.last }; } catch (e) { nav = { error: String(e) }; }
  // 끝나지 않은 영상(길이를 아직 못 읽은 것도 — 불러오는 중)
  const vids = [...document.querySelectorAll('video')].filter((v) => (v.currentSrc || v.src) && !v.ended && !(Number.isFinite(v.duration) && v.currentTime >= v.duration - 1)).length;
  return { click, drag, spots, close, nav, vids, sl: sr.left, st: sr.top, k };
}

const KNOWN = /ERR_FAILED|ERR_BLOCKED|net::ERR_ABORTED|fonts\.(googleapis|gstatic)|Failed to load resource|blockedbyclient/;
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const SLOTISH = /SLOT|BLANK|DROP|ZONE|BOX|HOLE|BIN|BASKET|TARGET|CELL|GAP|PLACE|SPOT|CUT|ANS|빈|칸/i;
/** 놓을 곳 차례 — 칸 이름 → 「?」 글(빈칸) → 쪽 스크립트에 나오는 이름 → 나머지 */
const pri = (p) => (SLOTISH.test(p.lb) ? 0 : p.q ? 1 : p.named ? 2 : 3);
const t0 = Date.now();
const res = { ok: true, course, pages: [], pass: 0, stuck: 0 };
let browser;
try {
  try { browser = await chromium.launch({ channel: 'chrome', headless: !opt.headed, args: ['--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] }); }
  catch { browser = await chromium.launch({ headless: !opt.headed, args: ['--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }); }
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, ...(STATE_SHOTS ? { deviceScaleFactor: 1.2 } : {}) });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (LOCAL.test(u) || /^(data|blob):/.test(u)) return r.continue();
    if (FONTS.test(u) && r.request().method() === 'GET') return r.continue();
    return r.abort('blockedbyclient');
  });
  await ctx.addInitScript(frameInit);
  let page;
  let cur = null;
  async function boot() {
    if (page) await page.close({ runBeforeUnload: false }).catch(() => {});
    page = await ctx.newPage();
    page.on('pageerror', (e) => { if (cur && cur.errors.length < 3) cur.errors.push(String(e.message || e).slice(0, 160)); });
    page.on('console', (m) => { if (m.type() === 'error' && !KNOWN.test(m.text()) && cur && cur.errors.length < 3) cur.errors.push(m.text().slice(0, 160)); });
    await page.goto(`${base}/?course=${course}&page=1`);
    await page.waitForSelector('#pv-page option', { state: 'attached', timeout: 30000 }).catch(() => { throw new Error(`${course} 미리보기가 안 열림(차시가 없거나 서버 오류)`); });
    return page.$$eval('#pv-page option', (o) => o.map((x) => ({ v: x.value, t: (x.textContent || '').trim() })));
  }
  const options = await boot();
  const frame = () => page.frames().find((f) => /stage\.html/.test(f.url()));
  const curPid = () => page.$eval('#pv-page', (s) => s.value).catch(() => null);
  const sw = () => page.evaluate(() => window.__sw);

  async function open(no) {
    const o = options[no - 1];
    const from = (await sw()).pages.length;
    if ((await curPid()) === o.v) { // 같은 쪽 다시 — 다른 쪽을 거쳐 다시 엶
      const other = options[no === 1 ? 1 : 0];
      if (other) { await page.selectOption('#pv-page', other.v); await page.waitForTimeout(300); }
    }
    await page.selectOption('#pv-page', o.v);
    const end = Date.now() + 15000;
    while (Date.now() < end && !(await sw()).pages.slice(from).includes(o.v)) await page.waitForTimeout(150);
    if (!(await sw()).pages.slice(from).includes(o.v)) throw new Error(`쪽 ${no} 이 안 열림`);
    await page.waitForTimeout(400);
  }
  async function quiet(limit = 4000) {
    const end = Date.now() + limit;
    let since = Date.now();
    while (Date.now() < end) {
      if ((await sw()).on) since = Date.now();
      else if (Date.now() - since >= 350) return;
      await page.waitForTimeout(100);
    }
  }
  /** 조작 뒤 가라앉기 — 소리가 조용해지고 연출이 끝날 만큼 */
  async function settle(ms = 500) { await page.waitForTimeout(250); await quiet(); await page.waitForTimeout(ms); if (STATE_SHOTS) await stateShot(); }
  /** --state-shots: 지금 화면이 앞 장과 다르면 실행 화면 그림 + 위젯 상자(1920 좌표)·작은 확대 목록 */
  let stSig = null, stSeq = 0, stNo = 0, stLast = null; // stLast = 앞 장 { base, meta } — 그림이 같아도 실행 상태가 바뀌면 그 장 rsl 에 더함(완료 표시처럼 화면 밖 상태가 늦게 켜짐)
  async function stateShot() {
    try {
      const f = frame();
      if (!f || !cur) return;
      if (stNo !== cur.no) { stNo = cur.no; stSig = null; stSeq = 0; stLast = null; }
      if (stSeq >= 24) return;
      const sig = await f.evaluate(lib.stateSig, { pid: cur.pid, chrome: W_CHROME_SRC });
      if (!sig) return;
      if (sig === stSig) {
        if (!stLast) return;
        const rs = await f.evaluate(lib.pageState, cur.pid).catch(() => '');
        if (rs && !stLast.meta.rsl.includes(rs) && stLast.meta.rsl.length < 8) { stLast.meta.rsl.push(rs); fs.writeFileSync(`${stLast.base}.json`, JSON.stringify(stLast.meta)); }
        return;
      }
      stSig = sig;
      const fb = await page.locator('iframe.pv-frame').boundingBox();
      const st = await f.evaluate(() => { const b = document.getElementById('stage').getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
      const buf = await page.screenshot({ clip: { x: fb.x + st.x, y: fb.y + st.y, width: st.w, height: st.h } });
      const dom = await f.evaluate(lib.domBoxes, cur.pid);
      const scaled = await f.evaluate(lib.scaledList, { chrome: W_CHROME_SRC });
      const rs = await f.evaluate(lib.pageState, cur.pid).catch(() => ''); // 쪽 실행 상태(PLAYER.state)
      fs.mkdirSync(STATE_SHOTS, { recursive: true });
      const base = path.join(STATE_SHOTS, `${cur.no}_${++stSeq}`);
      fs.writeFileSync(`${base}.png`, buf);
      const meta = { out: dom.out, scaled, rs, rsl: rs ? [rs] : [], t: Date.now() };
      fs.writeFileSync(`${base}.json`, JSON.stringify(meta));
      stLast = { base, meta };
    } catch { /* 그림 못 찍어도 풀기는 그대로 */ }
  }

  // --activity = 활동 쪽만(차시소개·마무리평가·차시정리 뺌)
  const nos = options.map((_, i) => i + 1).filter((n) => (!onlyPages || onlyPages.includes(n)) && !skipPages.includes(n) && (!opt.activity || !/차시소개|마무리평가|차시정리/.test(options[n - 1].t)));
  for (const no of nos) {
    const o = options[no - 1];
    cur = { no, pid: o.v, title: o.t.replace(/^\d+\s*·\s*/, ''), result: '', acts: 0, drops: 0, clicks: 0, errors: [], names: [] };
    res.pages.push(cur);
    const pt0 = Date.now();
    if (pt0 - t0 > ALL_SEC * 1000) { cur.result = '안 봄'; cur.why = '차시 전체 시간 한도'; continue; }
    const pEnd = pt0 + PAGE_SEC * 1000;
    let hung = false;
    try {
      await Promise.race([pageRun(), new Promise((_, rej) => setTimeout(() => { hung = true; rej(new Error(`쪽이 ${PAGE_SEC + 60}초 안에 안 끝남(실행 창 응답 없음)`)); }, (PAGE_SEC + 60) * 1000))]);
      // --state-shots: 끝난 뒤 늦게 켜지는 완료 상태도 남김 — 그 쪽에 그대로 있을 때만
      if (STATE_SHOTS && (await curPid()) === o.v) { await quiet(3000); await page.waitForTimeout(1200); await stateShot(); }
    } catch (e) {
      cur.result = '도구 오류';
      cur.why = String(e.message || e).split('\n')[0].slice(0, 160);
    }
    if (hung) await boot();
    cur.sec = Math.round((Date.now() - pt0) / 1000);
    if (cur.result === '통과' || cur.result === '통과(쪽 떠남)') res.pass++;
    else if (cur.result === '막힘') { if (solveOk.has(no)) cur.confirmed = true; else res.stuck++; }
    else res.unsolved = (res.unsolved || 0) + 1;
    if (opt.progress) process.stderr.write(`  ${no}쪽 ${cur.result} ${cur.sec}초 끌기 ${cur.drops} 누름 ${cur.clicks}${cur.why ? ' — ' + cur.why : ''}\n`);

    async function pageRun() {
      await open(no);
      await settle(300);
      const fb = await page.locator('iframe.pv-frame').boundingBox();
      const look = async () => { const f = frame(); if (!f) throw new Error('실행 창이 없음'); const s = await f.evaluate(scan, o.v); if (s.err) throw new Error(s.err); return s; };
      const at = (s, w) => ({ x: fb.x + w.cx, y: fb.y + w.cy });
      const left = async () => (await curPid()) !== o.v;
      /** 끝났나 — 완료면 true(cur.result 를 채움) */
      async function done() {
        if (await left()) { cur.result = '통과(쪽 떠남)'; return true; }
        const s = await look();
        if (s.nav && s.nav.done) { cur.result = '통과'; return true; }
        return false;
      }
      if (await done()) { cur.how = '조작 없이'; return; }
      let lastSig = '';
      let idle = 0;
      for (let round = 0; round < ROUNDS && Date.now() < pEnd; round++) {
        let did = 0;
        // ① 열린 창 닫기
        for (const c of (await look()).close) {
          await page.mouse.click(at(null, c).x, at(null, c).y); cur.acts++; did++;
          await settle(300);
          if (await done()) return;
        }
        // ④ 영상은 끝 앞으로
        if ((await look()).vids) {
          // 길이를 읽을 때까지 5초 기다린 뒤 끝 0.3초 앞으로(못 읽으면 16배속으로 틂)
          await frame().evaluate(async () => {
            for (const v of document.querySelectorAll('video')) {
              if (v.ended || !(v.currentSrc || v.src)) continue;
              for (let i = 0; i < 25 && !Number.isFinite(v.duration); i++) await new Promise((r) => setTimeout(r, 200));
              try { if (Number.isFinite(v.duration) && v.duration > 1) v.currentTime = v.duration - 0.3; else v.playbackRate = 16; v.play(); } catch { /* 그대로 */ }
            }
          });
          did++;
          await settle(1200);
          if (await done()) return;
        }
        // ② 끌 카드마다 놓을 곳 후보를 차례로
        //   쓴 칸·해 본 카드 기억은 바퀴마다, 그리고 카드가 새로 깔리면(문장 1 → 문장 2 처럼 끌 카드 수가 늘면) 비움
        let s = await look();
        const tried = new Set();
        const usedSpot = new Set();
        while (Date.now() < pEnd) {
          const card = s.drag.find((d) => !tried.has(d.id));
          if (!card) break;
          tried.add(card.id);
          const kids = new RegExp('^(GH_)?' + card.lb.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(_|$)');
          const dragNames = new Set(s.drag.map((d) => d.lb));
          const seen = [];
          const spots = s.spots
            .filter((p) => !kids.test(p.lb) && !dragNames.has(p.lb) && !usedSpot.has(p.lb))
            .filter((p) => Math.hypot(p.cx - card.cx, p.cy - card.cy) > 25)
            .sort((a, b) => pri(a) - pri(b))
            .filter((p) => { if (seen.some((q) => Math.hypot(q.cx - p.cx, q.cy - p.cy) < 24)) return false; seen.push(p); return true; })
            .slice(0, 40);
          for (const spot of spots) {
            if (Date.now() > pEnd) break;
            const now = (await look()).drag.find((d) => d.id === card.id);
            if (!now) break; // 앞 놓기로 끌기가 꺼짐(맞음)
            const a = at(null, now), b = at(null, spot);
            await page.mouse.move(a.x, a.y); await page.mouse.down();
            for (let n = 1; n <= 10; n++) { await page.mouse.move(a.x + ((b.x - a.x) * n) / 10, a.y + ((b.y - a.y) * n) / 10); await page.waitForTimeout(20); }
            await page.mouse.up();
            cur.drops++; cur.acts++; did++;
            if (cur.names.length < 120) cur.names.push(`${card.lb}→${spot.lb}`);
            await settle(400);
            if (await done()) { cur.how = `끌기 ${cur.drops}·누름 ${cur.clicks}`; return; }
            const after = await look();
            const me = after.drag.find((d) => d.id === card.id);
            // 맞음 = 끌기 꺼짐·숨음, 또는 처음 자리에서 30 넘게 옮겨 머묾
            if (!me || Math.hypot(me.cx - card.cx, me.cy - card.cy) > 30) {
              usedSpot.add(spot.lb);
              // 열린 창(정답 팝업 등) 닫기
              for (const c of after.close) { await page.mouse.click(at(null, c).x, at(null, c).y); cur.acts++; await settle(300); if (await done()) return; }
              await page.waitForTimeout(800);
              if ((await look()).drag.length > s.drag.length) { tried.clear(); usedSpot.clear(); }
              break;
            }
            // 오답으로 열린 창 닫기
            for (const c of after.close) { await page.mouse.click(at(null, c).x, at(null, c).y); cur.acts++; await settle(300); if (await done()) return; }
          }
          s = await look();
        }
        // ③ 누를 위젯 한 번씩 — 누른 뒤 새로 보이게 된 것은 곧바로 이어 누름
        //   (새로 보임 = 누르기 바로 앞에 안 보이던 것·글이나 흐림이 바뀐 것 — 같은 창 위젯을 다시 쓰는 쪽도 있어 「처음 본 것」으로 세지 않음)
        const queue = [...(await look()).click];
        let roundClicks = 0;
        while (queue.length && Date.now() < pEnd && roundClicks < 90) {
          const w0 = queue.shift();
          const all = (await look()).click;
          const before = new Map(all.map((w) => [w.id, `${w.tx}|${Math.round(w.op * 10)}`]));
          const now = all.find((w) => w.id === w0.id);
          if (!now) continue;
          roundClicks++;
          await page.mouse.click(at(null, now).x, at(null, now).y);
          cur.clicks++; cur.acts++; did++;
          if (cur.names.length < 120) cur.names.push(now.lb);
          await settle(300);
          if (await done()) { cur.how = `끌기 ${cur.drops}·누름 ${cur.clicks}`; return; }
          for (const c of (await look()).close) { await page.mouse.click(at(null, c).x, at(null, c).y); cur.acts++; await settle(300); if (await done()) return; }
          // 새로 보인 것, 또는 글·흐림이 바뀐 것(같은 단추를 다른 내용으로 다시 씀)
          const fresh = (await look()).click.filter((w) => w.id !== now.id && before.get(w.id) !== `${w.tx}|${Math.round(w.op * 10)}`);
          queue.unshift(...fresh);
        }
        // ⑤ 쪽 안 넘김 — 다음 단추가 흐리지 않으면 누름
        const nx = await frame().evaluate(() => {
          for (const lb of ['NAV_NEXT', 'NAV_NEXT_GO']) {
            const d = document.querySelector(`div[data-oid="common:${lb}"]`);
            if (!d) continue;
            const r = d.getBoundingClientRect();
            let op = 1;
            for (let e = d; e && e !== document.body; e = e.parentElement) op *= Number(getComputedStyle(e).opacity || 1);
            if (r.width > 4 && op > 0.9 && getComputedStyle(d).visibility !== 'hidden' && (d.checkVisibility ? d.checkVisibility() : d.offsetParent)) return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
          }
          return null;
        }).catch(() => null);
        if (nx) { await page.mouse.click(fb.x + nx.cx, fb.y + nx.cy); cur.acts++; did++; await settle(500); if (await done()) { cur.how = '쪽 안 넘김'; return; } }
        // 할 일이 없으면 — 낭독 사이 쉼을 조용함으로 봐 끌기·단추가 켜지기 전일 수 있어 2.5초씩 열 번까지 더 기다림(단추를 잠근 연출 동안의 누름은 버려짐)
        //   한 바퀴 동안 화면이 안 바뀐 때도 같음(단추를 누른 뒤 긴 연출을 기다려야 하는 쪽)
        const sig = JSON.stringify(await look().then((x) => [x.click.map((w) => [w.lb, w.x, w.y, Math.round(w.op * 10)]), x.drag.map((w) => [w.lb, w.x, w.y])]));
        const same = sig === lastSig;
        lastSig = sig;
        if (!did || same) { if (idle++ < 10) { round--; await page.waitForTimeout(2500); await quiet(); if (await done()) { cur.how = '기다림'; return; } continue; } break; }
      }
      await page.waitForTimeout(3000); // 늦게 끝나는 연출(선 차오름 등)을 더 기다림
      if (await done()) { cur.how = `끌기 ${cur.drops}·누름 ${cur.clicks}·늦게`; return; }
      const s = await look();
      // 막힘(확실) = 끌어 놓은 카드가 있고 끌 카드가 모두 놓였는데(남음 0) 쪽 완료가 안 켜짐.
      // 못 풂 = 그 밖(화살표로 글자 돌리기·가린 단추·정한 차례 누르기 등 정답을 찾는 조작) — 사람 차례(walk)로 가림
      cur.result = cur.drops > 0 && !s.drag.length && Date.now() <= pEnd ? '막힘' : '못 풂';
      if (opt.shots) { const f = path.resolve(String(opt.shots), `${course}-${no}.png`); fs.mkdirSync(path.dirname(f), { recursive: true }); await page.locator('iframe.pv-frame').screenshot({ path: f }).catch(() => {}); cur.shot = f; }
      cur.why = `끌기 ${cur.drops}·누름 ${cur.clicks}·끌 카드 남음 ${s.drag.length}·누를 것 ${s.click.length}${s.vids ? `·영상 ${s.vids}` : ''} · done ${s.nav && s.nav.done}${Date.now() > pEnd ? ' · 쪽 시간 한도' : ''}`;
    }
  }
} catch (e) {
  res.ok = false;
  res.error = String(e.message || e).split('\n')[0];
} finally {
  if (browser) await browser.close().catch(() => {});
}
res.sec = Math.round((Date.now() - t0) / 1000);
if (opt.json) console.log(JSON.stringify(res));
else if (!res.ok) console.log(`✗ ${course} 실행 실패 — ${res.error}`);
else {
  const bad = res.pages.filter((p) => p.result === '막힘' && !p.confirmed);
  const un = res.pages.filter((p) => p.result !== '막힘' && !/^통과/.test(p.result));
  console.log(`${bad.length ? '✗' : '✓'} ${course} 끝까지 풀기 — 쪽 ${res.pages.length} · 통과 ${res.pass} · 막힘 ${res.stuck}${bad.length ? `(${bad.map((p) => p.no).join('·')}쪽)` : ''} · 못 풂 등 ${un.length}${un.length ? `(${un.map((p) => p.no).join('·')}쪽)` : ''}${solveOk.size ? ` · 확인됨으로 뺌 ${res.pages.filter((p) => p.confirmed).length}` : ''} · ${res.sec}초`);
  for (const p of res.pages) if (opt.names) console.error(`  ${p.no}쪽 차례: ${p.names.join(' ')}`);
  for (const p of res.pages) {
    const mark = p.result === '막힘' ? (p.confirmed ? '⚠ ' : '✗ ') : /^통과/.test(p.result) ? '  ' : '⚠ ';
    console.log(`${mark}${p.no}쪽 ${p.title} — ${p.result}${p.confirmed ? '(issues.md 「끝까지 점검 확인됨」으로 뺌)' : ''}${p.how ? `(${p.how})` : ''}${p.why ? ` · ${p.why}` : ''} · ${p.sec}초${p.errors.length ? ` · 오류 ${p.errors[0]}` : ''}`);
  }
}
process.exit(!res.ok ? 2 : res.stuck ? 1 : 0);
