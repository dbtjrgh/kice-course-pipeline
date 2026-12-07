// 원본: 사내 저장소 remake_site/server/scripts/ops/click-smoke.mjs (공개본에 맞게 줄임)
// 누르기 점검 — headless Chrome 으로 미리보기(runtime/)에서 차시의 모든 쪽을 열고, 쪽마다 누를 수 있는 위젯을 한 번씩 눌러 스크립트 오류를 모은다.
//   (생긴 까닭: 탭을 누르면 ReferenceError 로 학습이 막혔는데, 문서만 보는 마무리 점검은 통과한 일이 있었음. preview-check.mjs 를 바탕으로)
// 쓰는 법: node checks/click-smoke.mjs <차시ID> [--pages=7,8] [--courses=samples/courses] [--json] [--list] [--names] [--progress]
//                                     [--page-sec=45] [--all-sec=720] [--max=60] [--base=http://localhost:5180] [--headed]
//   누를 위젯 = 그 쪽 위젯 중 ① 누름(click) 이벤트가 있거나 ② 쪽 스크립트에 그 이름이 따옴표 글로 나오거나 /^…/ 정규식에 맞는 것.
//     공통 부품(GNB_·NAV_ 등 — courseFile.common)과 쪽을 떠나는 것은 뺀다. 보이는 것만(전체 화면 단추는 뺌), 쪽 안 차례(위→아래, 왼→오른)대로.
//     바퀴 셋: ① 쪽을 열자마자(제 빠르기 낭독 중 — 잠긴 단추를 누르는 사람처럼, 실제 사고는 이때만 났음) ② 낭독이 끝난 뒤 모두 한 번씩
//     ③ ②에서 누른 뒤 새로 보이게 된 것(탭 안 내용 등). 한 쪽에 누름은 최대 --max(60)·--page-sec(45초), 차시 전체 --all-sec(12분 — 넘으면 남은 쪽은 「안 봄」).
//   소리는 기다리지 않는다 — ① 뒤에는 실행 창의 소리를 16배속으로 틀어(낭독 잠금이 곧 풀리게) 조용해질 때까지 최대 3초(누름 뒤 0.8초)만 기다림.
//   오류는 세 곳에서: 콘솔 error·pageerror, 그리고 위젯 스크립트 예외(실행기가 try/catch 로 받아 바깥 창에 {cp:'log'} 「[Error On …]」로 보냄 — 콘솔에는 안 나옴).
//   알려진 것(글꼴 차단·자원 못 받음)은 수만. 누른 위젯 이름을 오류 앞에 붙임(쪽을 열 때 난 것은 「(열 때)」).
//   같은 누르기에서 보는 것 셋 더: 다시 듣기(쪽 스크립트에 /*CP-RETAP-OFF*/ 가 있는 쪽 — 글·그림을 다시 눌러 이미 나온 낭독이 또 나면),
//     소리 단추 덮임(소리 단추 가운데를 다른 위젯이 덮어 눌러도 소리가 안 남), 소리 겹침(한 누름에서 앞 소리가 끝나기 전 다음 소리 — 알림만).
//   issues.md(samples/courses/<ID>/issues.md)의 「누르기 점검 확인됨: <쪽>쪽 — <까닭>」·「다시 듣기 확인됨: …」·「소리 단추 확인됨: …」 줄이 있으면 그 쪽은 멈춤에서 뺀다(⚠ 로 적음).
//   출력: 맨 앞 줄 요약 + 멈춤은 「✗ 」, 알림은 「⚠ 」, 통과는 「✓ 」로 시작하는 줄. --json 이면 JSON 하나. --list = 쪽마다 누를 위젯 이름만(누르지 않음), --names = 누른 차례도 적음.
//   끝 코드: 멈춤이 있으면 1, 실행 실패(서버 꺼짐 등) 2, 없으면 0. 문서를 저장하지 않는다(미리보기만). 주소 막기·Playwright 찾기는 preview-check.mjs 와 같음.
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
if (!/^[A-Z0-9]+-[A-Z]{2}-\d+$/.test(course)) die('차시ID 가 필요합니다 (예 DEMO-KO-001)');
const base = String(opt.base || 'http://localhost:5180').replace(/\/$/, '');
if (!LOCAL.test(base + '/')) die(`로컬 주소(localhost:5180)만 됩니다: ${base}`);
const onlyPages = opt.pages ? String(opt.pages).split(',').map(Number).filter(Boolean) : null;
const MAX = Number(opt.max || 60);
const PAGE_SEC = Number(opt['page-sec'] || 45); // 한 쪽 누르기 시간 한도(넘으면 그 쪽은 거기까지 — 「시간 한도」)
const ALL_SEC = Number(opt['all-sec'] || 720); // 차시 전체 한도(넘으면 남은 쪽은 「안 봄」)
const COURSES = path.resolve(ROOT, String(opt.courses || 'samples/courses'));

/** issues.md 「<이름> 확인됨: <쪽>쪽 — <까닭>」 → 쪽 번호 모음 */
const ISSUES = (() => { try { return fs.readFileSync(path.join(COURSES, course, 'issues.md'), 'utf8'); } catch { return ''; } })();
const okOf = (word) => new Set([...ISSUES.matchAll(new RegExp(`${word} 확인됨\\s*[:：]\\s*(\\d+)\\s*쪽`, 'g'))].map((m) => Number(m[1])));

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

// 실행 창 안: 소리 16배속(기다리지 않게) + 도는 소리 수를 top 에
function frameInit() {
  if (window === window.top) {
    window.__cs = { pages: [], on: 0, logs: [] };
    window.addEventListener('message', (ev) => {
      const c = ev.data;
      if (!c || !c.cp) return;
      if (c.cp === 'pageRun') window.__cs.pages.push(String(c.pid));
      // 위젯 스크립트 예외 = 실행기가 try/catch 로 받아 바깥 창에 보냄(콘솔에는 안 나옴)
      if (c.cp === 'log') window.__cs.logs.push(String(c.msg ?? JSON.stringify(c)));
    });
    return;
  }
  if (!/stage\.html/.test(location.pathname)) return;
  const top = window.top;
  const on = new Set();
  // 소리 기록: top.__csSnd 에 {t, k: play|ended|pause, w: 위젯 이름, n: 파일 이름}
  const wname = (el) => { for (let d = el; d; d = d.parentNode) if (d.dataset && d.dataset.oid) return d.dataset.name; return ''; };
  const logged = new WeakSet();
  const slog = (el, k) => {
    if (el.tagName !== 'AUDIO') return;
    const list = (top.__csSnd = top.__csSnd || []);
    list.push({ t: Date.now(), k, w: wname(el), n: (el.currentSrc || el.src || '').split('/').pop().split('?')[0] });
  };
  const shook = (el) => { if (logged.has(el)) return; logged.add(el); for (const t of ['play', 'ended', 'pause']) el.addEventListener(t, () => slog(el, t)); };
  for (const t of ['play', 'ended', 'pause']) document.addEventListener(t, (e) => { if (e.target instanceof HTMLMediaElement) shook(e.target); }, true); // 잡는 단계에서 단 귀는 같은 사건의 대상 단계에서 불림 — 따로 적지 않음
  // 영상은 제 빠르기. 효과음(위젯 이름에 SFX)도 제 빠르기 — 효과음 끝나기 전에 낭독이 나는지(소리 겹침)를 실제 길이로 보려고
  const fast = (el) => { if (!top.__cs || !top.__cs.fast || el.tagName !== 'AUDIO' || /SFX/i.test(wname(el))) return; try { el.playbackRate = 16; } catch { /* 안 되면 그대로 */ } };
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    shook(this);
    fast(this);
    if (!this.__cs) {
      this.__cs = 1;
      this.addEventListener('ratechange', () => { if (this.playbackRate !== 16) fast(this); });
      this.addEventListener('play', () => fast(this));
      this.addEventListener('playing', () => { if (this.tagName === 'AUDIO') on.add(this); top.__cs && (top.__cs.on = on.size); });
      for (const t of ['pause', 'ended', 'error', 'emptied']) this.addEventListener(t, () => { on.delete(this); top.__cs && (top.__cs.on = on.size); });
    }
    return play.apply(this, arguments);
  };
  window.addEventListener('pagehide', () => { on.clear(); top.__cs && (top.__cs.on = 0); });
}

// 실행 창 안: 그 쪽의 누를 위젯 후보(이름·보임·가운데 자리)
function candidates(pid) {
  const F = window.courseFile;
  const pg = F && F.pages[pid];
  if (!pg) return { err: `쪽 ${pid} 문서 없음` };
  const objs = pg.objects || {};
  // 쪽 스크립트 글 — 따옴표 글·/^…/ 정규식
  const code = String(pg.script || '');
  const lits = new Set();
  for (const m of code.matchAll(/(['"`])([A-Za-z][A-Za-z0-9_]*)\1/g)) lits.add(m[2]);
  const res = [];
  for (const m of code.matchAll(/\/(\^(?:\\.|\[(?:\\.|[^\]\n])*\]|[^/\\\n[])+)\/[gimsuy]*/g)) { try { res.push(new RegExp(m[1])); } catch { /* 정규식 아님 */ } }
  const CHROME = /^(GNB_|NAV_|DOT|DOTS_|PAGE_DOT|PGDOT|INN_|CP_|AFF_|HAND|LOCK_TIP|QBAR_|V_|SFX_|K_|BGM)/; // 공통 부품·소리·숨긴 설정(K_) 위젯
  const divs = {};
  for (const d of document.querySelectorAll('div[data-oid]')) divs[d.dataset.oid] = d;
  const st = document.getElementById('stage');
  const sr = st ? st.getBoundingClientRect() : { left: 0, top: 0, width: 1920 };
  const k = 1920 / (sr.width || 1920);
  const out = [];
  for (const id of Object.keys(objs)) {
    const o = objs[id];
    const lb = o.name || '';
    if (!lb || CHROME.test(lb)) continue;
    if (/(^|_)FS(_|$)|FULL/.test(lb)) continue; // 전체 화면 단추 — headless 에서 누르면 실행 창이 멈출 수 있음
    const own = (o.events || []).some((e) => /click|tap/i.test(e));
    const named = lits.has(lb) || res.some((r) => r.test(lb));
    if (!own && !named) continue;
    const d = divs[id];
    if (!d || d.querySelector('audio')) continue; // 소리 위젯
    const r = d.getBoundingClientRect();
    const cs = getComputedStyle(d);
    let op = 1;
    for (let e = d; e && e !== document.body; e = e.parentElement) op *= Number(getComputedStyle(e).opacity || 1);
    const vis = !!(r.width >= 4 && r.height >= 4 && cs.visibility !== 'hidden' && op > 0.05 && (d.checkVisibility ? d.checkVisibility() : d.offsetParent));
    // 화면 밖(설명 글 위젯 등)은 뺌
    const x = (r.left - sr.left) * k, y = (r.top - sr.top) * k;
    const inside = x + r.width * k > 0 && y + r.height * k > 0 && x < 1920 && y < 1080;
    // 소리 단추 덮임: 단추 가운데를 누르면 맨 위에 받는 것이 다른 위젯이면 그 이름
    let cover = '';
    if (vis && inside && /SPK|LISTEN|PLAY|AGAIN|REPLAY/.test(lb)) {
      const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (h && !d.contains(h)) {
        let e = h;
        while (e && !(e.dataset && e.dataset.oid)) e = e.parentElement;
        const cl = e ? String(e.dataset.name || e.dataset.oid) : h.tagName;
        const er = e ? e.getBoundingClientRect() : null;
        const modal = !!er && er.width * er.height > 0.5 * sr.width * sr.height; // 화면 반 넘게 덮는 것 = 창·힌트 흐림막(열린 창 뒤 단추는 덮인 게 맞음)
        const prefab = !!e && (e.dataset.page === 'common' || /^(HINT|HELP|POP|DIM|MODAL|ALERT|LOCK_TIP)/.test(cl)); // 공통 창이 열려 덮은 것 = 열린 창 뒤(덮인 게 맞음)
        // 창 안에 넣은 쪽 위젯: 조상에 공통 부품이 있으면 열린 창 뒤
        let inWin = false;
        for (let a = e && e.parentElement; a && a !== document.body && !inWin; a = a.parentElement) if (a.dataset && a.dataset.page === 'common' && a.dataset.oid) inWin = true;
        if (!(e && e.contains(d)) && !modal && !prefab && !inWin) cover = cl; // 단추를 품은 묶음이 받는 것은 덮임이 아님
      }
    }
    out.push({ id, lb, vis: vis && inside, cx: r.left + r.width / 2, cy: r.top + r.height / 2, y: Math.round(y), x: Math.round(x), cover });
  }
  out.sort((a, b) => a.y - b.y || a.x - b.x);
  return { list: out, retap: code.includes('/*CP-RETAP-OFF*/') };
}

// 다시 듣기 막기 쪽에서 쓰는 이름 꼴(단추·피드백·판정 소리)
const RETAP_BTN = /SPK|LISTEN|AGAIN|REPLAY|PLAY|^BTN|_BTN|(^|_)REC|HELP|CLOSE|RETRY/;
const RETAP_FB = /SFX|^FB5?_|^(Q_)?V_(OK|NG|PRAISE|RETRY|WRONG|ANS|ANSWER|FB|CORRECT|LOCK)/;
const RETAP_JUDGE = /SFX_(OK|NG|MISS|RETRY|WRONG|CORRECT)|^FB5?_/;
const PLAYER_CTRL = /KNOB|PROGRESS|SEEK|(^|_)(ZONE|TIME)(_|\d|$)/; // 소리 재생기 진행 막대·손잡이 — 옮기면 그 자리부터 트는 단추 몫
const RETAP_RESET = /RETRY|RESTART|RESET|REVIEW|START|AGAIN|REPLAY/; // 활동을 처음처럼 다시 학습시키는 단추 — 누르면 「나온 소리」를 비움
const KNOWN = /ERR_FAILED|ERR_BLOCKED|net::ERR_ABORTED|fonts\.(googleapis|gstatic)|Failed to load resource|blockedbyclient/;
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const t0 = Date.now();
const res = { ok: true, course, pages: [], clicks: 0, errors: 0, known: 0 };
let browser;
try {
  try { browser = await chromium.launch({ channel: 'chrome', headless: !opt.headed, args: ['--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] }); }
  catch { browser = await chromium.launch({ headless: !opt.headed, args: ['--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }); }
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  // 로컬 미리보기 주소만 열고 바깥 주소는 막는다(보내지 않음)
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (LOCAL.test(u) || /^(data|blob):/.test(u)) return r.continue();
    if (FONTS.test(u) && r.request().method() === 'GET') return r.continue();
    return r.abort('blockedbyclient');
  });
  await ctx.addInitScript(frameInit);
  let page;
  let cur = null; // 지금 쪽 기록(오류를 거기에)
  let who = '(열 때)';
  const errOf = (t) => {
    if (KNOWN.test(t)) { res.known++; return; }
    if (!cur) return;
    cur.errors.push(`${who}: ${t.replace(/\s+/g, ' ').slice(0, 200)}`);
  };
  /** 미리보기 창 띄우기 — 처음과, 실행 창이 응답 없을 때 새로(옛 창은 버림) */
  async function boot() {
    if (page) await page.close({ runBeforeUnload: false }).catch(() => {});
    page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errOf(m.text()); });
    page.on('pageerror', (e) => errOf('pageerror ' + (e.message || e)));
    await page.goto(`${base}/?course=${course}&page=1`);
    await page.waitForSelector('#pv-page option', { state: 'attached', timeout: 30000 }).catch(() => { throw new Error(`${course} 미리보기가 안 열림(차시가 없거나 서버 오류)`); });
    logAt = 0;
    return page.$$eval('#pv-page option', (o) => o.map((x) => ({ v: x.value, t: (x.textContent || '').trim() })));
  }
  let logAt = 0;
  const options = await boot();
  const frame = () => page.frames().find((f) => /stage\.html/.test(f.url()));
  const curPid = () => page.$eval('#pv-page', (s) => s.value).catch(() => null);
  const cs = () => page.evaluate(() => window.__cs);
  /** 실행기 log 중 오류(「[Error …」)만 지금 쪽 오류로 — 경고·알림은 뺌 */
  async function drain() {
    const logs = (await cs()).logs;
    for (const l of logs.slice(logAt)) if (/^\s*\[Error/.test(l)) errOf('script ' + l.trim());
    logAt = logs.length;
  }

  async function open(no) {
    const o = options[no - 1];
    const from = (await cs()).pages.length;
    if ((await curPid()) !== o.v) await page.selectOption('#pv-page', o.v);
    else if (no !== 1 || from) { // 같은 쪽 다시 — 다른 쪽을 거쳐 다시 엶
      const other = options[no === 1 ? 1 : 0];
      if (other) { await page.selectOption('#pv-page', other.v); await page.waitForTimeout(300); }
      await page.selectOption('#pv-page', o.v);
    }
    const end = Date.now() + 15000;
    while (Date.now() < end && !(await cs()).pages.slice(from).includes(o.v)) await page.waitForTimeout(150);
    if (!(await cs()).pages.slice(from).includes(o.v)) throw new Error(`쪽 ${no} 이 안 열림`);
    await page.waitForTimeout(400);
  }
  const seen = new Set();
  /** 소리 겹침: 한 누름 안에서 앞 소리가 끝나기(ended·pause) 전에 다음 소리가 150ms 넘게 같이 남. 효과음끼리·배경음은 뺌.
   *  낭독은 16배속이라 겹침 길이가 줄어 보임 — 효과음(제 빠르기) + 낭독 겹침이 주 대상 */
  function overlaps(ev, tEnd) {
    const open = new Map();
    const iv = [];
    for (const e of ev) {
      const key = `${e.w}|${e.n}`;
      if (e.k === 'play') { if (!open.has(key)) open.set(key, e); }
      else if (open.has(key)) { iv.push({ ...open.get(key), end: e.t }); open.delete(key); }
    }
    for (const x of open.values()) iv.push({ ...x, end: tEnd });
    const out = [];
    for (const b of iv) for (const a of iv) {
      if (a === b || a.t > b.t || (a.t === b.t && iv.indexOf(a) > iv.indexOf(b))) continue;
      const ms = Math.min(a.end, b.end) - b.t;
      if (ms < 150 || (/SFX/i.test(a.w) && /SFX/i.test(b.w)) || /BGM/i.test(`${a.w} ${b.w}`)) continue;
      out.push(`${a.w || a.n} 끝나기 전 ${b.w || b.n} 시작(${ms}ms 같이)`);
    }
    return out;
  }
  const sndCount = () => page.evaluate(() => (window.__csSnd || []).length);
  const sndFrom = (k) => page.evaluate((x) => (window.__csSnd || []).slice(x), k);
  /** 실행 창 소리 16배속 켜고 끄기 — 켤 때 도는 소리도 바로 */
  async function setFast(v) {
    await page.evaluate((x) => { window.__cs.fast = x; }, v);
    await frame()?.evaluate((x) => { for (const m of document.querySelectorAll('audio')) try { m.playbackRate = x ? 16 : 1; } catch { /* 그대로 */ } }, v).catch(() => {});
  }
  async function quiet(limit = 3000) {
    const end = Date.now() + limit;
    let since = Date.now();
    while (Date.now() < end) {
      if ((await cs()).on) since = Date.now();
      else if (Date.now() - since >= 300) return;
      await page.waitForTimeout(100);
    }
  }

  const nos = options.map((_, i) => i + 1).filter((n) => !onlyPages || onlyPages.includes(n));
  for (const no of nos) {
    const o = options[no - 1];
    cur = { no, pid: o.v, title: o.t.replace(/^\d+\s*·\s*/, ''), clicks: 0, names: [], errors: [], retap: [], cover: [], overlap: [] };
    res.pages.push(cur);
    const pt0 = Date.now();
    if (pt0 - t0 > ALL_SEC * 1000) { cur.skip = '차시 전체 시간 한도'; continue; }
    const pEnd = pt0 + PAGE_SEC * 1000;
    who = '(열 때)';
    let hung = false;
    try {
      await Promise.race([pageRun(), new Promise((_, rej) => setTimeout(() => { hung = true; rej(new Error(`쪽이 ${PAGE_SEC + 40}초 안에 안 끝남(실행 창 응답 없음)`)); }, (PAGE_SEC + 40) * 1000))]);
    } catch (e) {
      cur.errors.push(`${who}: 도구 — ${String(e.message || e).split('\n')[0].slice(0, 160)}`);
      cur.tool = true;
    }
    if (hung) { cur.hung = true; await boot().catch((e) => { throw new Error('다시 띄우기 실패 — ' + e.message); }); }
    async function pageRun() {
      await setFast(false); // 첫 바퀴는 제 빠르기 — 낭독 중(단추가 아직 잠긴 때) 누름을 보려고
      const sndOpen = await sndCount();
      await open(no);
      // 앞 쪽을 떠날 때 난 오류는 앞 쪽 몫으로
      const prev = res.pages[res.pages.length - 2];
      if (prev) {
        const me = cur;
        cur = prev; who = '(이 쪽을 떠날 때)';
        await drain();
        cur = me; who = '(열 때)';
      }
      const fb = await page.locator('iframe.pv-frame').boundingBox();
      const played = new Set(); // 이 쪽에서 나온 낭독(소리 위젯 이름) — 다시 듣기 막기
      // 바퀴: ① 열자마자(낭독 중) ② 조용해진 뒤 모두 ③ ②에서 누른 뒤 새로 보인 것
      for (let round = 0; round < 3; round++) {
        if (round === 1) { await setFast(true); await quiet(); await drain(); }
        const c = await frame().evaluate(candidates, o.v);
        if (c.err) throw new Error(c.err);
        if (opt.list) { cur.names = c.list.map((w) => w.lb + (w.vis ? '' : '(안 보임)')); break; }
        if (round < 2) seen.clear();
        let n = 0;
        if (round === 1 && (c.retap || opt['retap-all'])) { // --retap-all = 시험용 — 다시 듣기 막기 쪽: 지금까지(들어올 때 낭독 등) 나온 소리
          cur.retapPage = true;
          for (const e of await sndFrom(sndOpen)) if (e.k === 'play' && !RETAP_FB.test(e.w)) played.add(e.w || e.n);
        }
        /** 한 번 누르고 그 누름에 난 소리(play) — 쪽을 떠났으면 돌아옴(left) */
        async function press(now, tag) {
          const before = await sndCount();
          who = now.lb + tag;
          await page.mouse.click(fb.x + now.cx, fb.y + now.cy);
          cur.clicks++; cur.names.push(who);
          if (opt.progress) process.stderr.write(`    누름 ${who}\n`);
          await page.waitForTimeout(round === 0 ? 120 : 200);
          let left = false;
          if ((await curPid()) !== o.v) { // 쪽을 떠남(쪽 안 다음 단추 등) — 돌아옴
            cur.names[cur.names.length - 1] += '(쪽 떠남)';
            who = '(돌아올 때)';
            left = true;
            await open(no);
          }
          if (round) await quiet(800);
          await drain();
          const ev = await sndFrom(before);
          const plays = ev.filter((e) => e.k === 'play');
          if (round && !left) for (const l of overlaps(ev, await page.evaluate(() => Date.now()))) if (!cur.overlap.includes(`${now.lb}: ${l}`)) cur.overlap.push(`${now.lb}: ${l}`);
          return { left, plays, judge: plays.some((e) => RETAP_JUDGE.test(e.w)), content: plays.filter((e) => !RETAP_FB.test(e.w) && !/SFX/i.test(e.w)) };
        }
        /** 덮인 소리 단추 다시 보기 — 덮개는 제 차례가 와야 열려서, 앞 덮개를 아직 안 열었으면 눌러도 안 열림(돌릴 때마다 다르게 잡히던 것). 덮개를 눌러 연 뒤 그 단추를 다시 누름:
         *  ① 조용해질 때까지 기다려 다시 잼 — 안 덮였으면 단추를 눌러 소리를 봄, 덮였으면 그 자리(= 덮개)를 누름
         *  ② 그래도 덮였으면 같은 꼴 이름의 앞 덮개(COVER_1·COVER_2 … — 이름 끝 번호만 다른 것, 쪽 안 차례대로)를 하나씩 눌러 연 뒤 다시 그 자리를 누름
         *  ③ 네 번 더 다시 재어 봄(그 사이 1초씩) — 그래도 덮였으면 ✗. 덮인 채 누름에 소리가 났으면 받음(덮은 것이 받아 소리를 냄).
         *  돌려줌: true = 받음, 글 = ✗ 까닭, '' = 판정 못 함(쪽을 떠남·단추가 안 보이게 됨 — ✗ 아님) */
        async function coverRetry(id, now, r) {
          let got = r.plays.length > 0;
          let again2 = false; // 연 뒤 첫 누름에 소리가 없으면 한 번 더(열리는 연출 끝에 걸려 누름이 막힌 때)
          for (let t = 0; t < 7 && cur.clicks < MAX; t++) {
            await quiet(3000);
            if (t) await page.waitForTimeout(1000); // 연출 중 소리 사이 빈틈에 quiet 가 먼저 끝나 연출 중에 누르던 것
            const c2 = (await frame().evaluate(candidates, o.v)).list || [];
            const n2 = c2.find((w) => w.id === id);
            if (!n2 || !n2.vis) return got ? true : ''; // 덮개를 누른 뒤 쪽 안 내용이 바뀌어 단추가 안 보임 — 판정 못 함
            if (n2.cover && t === 1) {
              const pre = n2.cover.replace(/\d+$/, '');
              if (pre !== n2.cover) {
                for (const w of c2) {
                  if (cur.clicks >= MAX) break;
                  if (!w.vis || w.lb === n2.cover || !w.lb.startsWith(pre) || !/^\d+$/.test(w.lb.slice(pre.length))) continue;
                  const ra = await press(w, '(앞 덮개 열기)');
                  if (ra.left) return '';
                  await quiet(3000);
                }
                continue; // 다시 재어 봄
              }
            }
            const r2 = await press(n2, n2.cover ? `(덮개 누름 ${n2.cover})` : '(덮개 연 뒤)');
            if (r2.left) return '';
            if (!n2.cover) {
              if (r2.plays.length) return true;
              if (!again2) { again2 = true; continue; }
              return `덮개 ${now.cover} 을(를) 연 뒤 눌러도 소리 안 남(두 번)`;
            }
            got = got || r2.plays.length > 0;
          }
          return got ? true : `가운데를 ${now.cover} 이(가) 덮어 눌러도 소리 안 남(덮개·앞 덮개를 눌러도 안 열림)`;
        }
        // 누름에 바로 난 첫 낭독만 봄 — 그 뒤 차례로 이어 나는 소리(보기 낭독 뒤 문제 다시 읽기 등)는 누른 소리가 아님
        const again = (r) => (r.content[0] && played.has(r.content[0].w || r.content[0].n) ? `${r.content[0].w || '?'}(${r.content[0].n})` : '');
        for (const w0 of c.list) {
          if (seen.has(w0.id) || cur.clicks >= MAX) continue;
          if (Date.now() > pEnd) { cur.limit = cur.clicks; break; }
          // 앞 누름으로 자리·보임이 바뀌었을 수 있어 그때 다시 잼
          const now = (await frame().evaluate(candidates, o.v)).list?.find((w) => w.id === w0.id);
          if (!now || !now.vis) continue;
          seen.add(w0.id);
          n++;
          const r = await press(now, round === 0 ? '(낭독 중)' : '');
          // 다시 듣기 막기: 단추(소리·재생·탭·닫기 등)가 아닌 글·그림을 눌러 이 쪽에서 이미 나온 낭독이 다시 나면 ✗. 처음 나는 소리였으면 한 번 더 눌러 봄(두 번째 누름 play 0)
          const check = cur.retapPage && round >= 1 && !RETAP_BTN.test(now.lb) && !PLAYER_CTRL.test(now.lb);
          if (check && !r.left && !r.judge) {
            const a = again(r);
            if (a) cur.retap.push(`${now.lb} 누름 — 다시 읽음 ${a} [그 누름 소리 ${r.plays.map((e) => e.w || e.n).join(',')}]`);
            else if (r.content.length && cur.clicks < MAX) {
              for (const e of r.content) played.add(e.w || e.n);
              const n2 = (await frame().evaluate(candidates, o.v)).list?.find((w) => w.id === w0.id);
              if (n2 && n2.vis) {
                const r2 = await press(n2, '(두 번째)');
                const a2 = !r2.left && !r2.judge ? again(r2) : '';
                if (a2) cur.retap.push(`${now.lb} 두 번째 누름 — 다시 읽음 ${a2} [그 누름 소리 ${r2.plays.map((e) => e.w || e.n).join(',')}]`);
                if (r2.left) played.clear();
              }
            }
          }
          // 덮인 소리 단추: 덮개를 눌러 연 뒤 그 단추를 다시 눌러 봄(coverRetry) — 연 뒤 소리가 나면 받음, 연 뒤에도 덮였거나 소리가 안 나면 ✗
          if (now.cover && round >= 1 && !r.left) {
            const v = await coverRetry(w0.id, now, r);
            if (v === true) cur.coverOk = (cur.coverOk || 0) + 1;
            else if (v) cur.cover.push(`${now.lb} — ${v}`);
          }
          if (r.left) played.clear(); // 다시 열면 처음부터
          for (const e of r.content) played.add(e.w || e.n);
          if (RETAP_RESET.test(now.lb)) played.clear();
        }
        if ((round === 2 && !n) || cur.limit !== undefined) break;
      }
      await drain();
    }
    cur.sec = Math.round((Date.now() - pt0) / 1000);
    if (opt.progress) process.stderr.write(`  ${no}쪽 ${cur.sec}초 누름 ${cur.clicks}${cur.limit !== undefined ? ' 시간 한도' : ''} 오류 ${cur.errors.length}\n`);
    res.clicks += cur.clicks;
    // 오류 합계는 끝에서(떠날 때 오류가 앞 쪽에 나중에 붙음)
  }
} catch (e) {
  res.ok = false;
  res.error = String(e.message || e).split('\n')[0];
} finally {
  if (browser) await browser.close().catch(() => {});
}
res.sec = Math.round((Date.now() - t0) / 1000);
res.errors = res.pages.reduce((n, p) => n + p.errors.length, 0);
res.retap = res.pages.reduce((n, p) => n + (p.retap || []).length, 0); // 다시 듣기 막기 어김
res.retapPages = res.pages.filter((p) => p.retapPage).length;
res.overlap = res.pages.reduce((n, p) => n + (p.overlap || []).length, 0); // 소리 겹침 알림
res.cover = res.pages.reduce((n, p) => n + (p.cover || []).length, 0); // 덮여 소리 안 나는 소리 단추
// issues.md 로 확인된 쪽은 멈춤에서 뺌
const okClick = okOf('누르기 점검'), okRetap = okOf('다시 듣기'), okCover = okOf('소리 단추');
const stops = [];
const notes = [];
for (const p of res.pages) {
  if (p.errors.length) (okClick.has(p.no) ? notes : stops).push(`${p.no}쪽 ${p.title} — 오류 ${p.errors.length} — ${p.errors[0]}${okClick.has(p.no) ? ' (issues.md 「누르기 점검 확인됨」으로 뺌)' : ''}`);
  for (const l of p.retap || []) (okRetap.has(p.no) ? notes : stops).push(`${p.no}쪽 다시 듣기 ${l}${okRetap.has(p.no) ? ' (issues.md 「다시 듣기 확인됨」으로 뺌)' : ''}`);
  for (const l of p.cover || []) (okCover.has(p.no) ? notes : stops).push(`${p.no}쪽 소리 단추 덮임 ${l}${okCover.has(p.no) ? ' (issues.md 「소리 단추 확인됨」으로 뺌)' : ''}`);
  for (const l of p.overlap || []) notes.push(`${p.no}쪽 소리 겹침 ${l}`);
}
res.stops = stops.length;

if (opt.json) console.log(JSON.stringify(res));
else if (!res.ok) console.log(`✗ ${course} 실행 실패 — ${res.error}`);
else {
  const bad = res.pages.filter((p) => p.errors.length);
  console.log(`${stops.length ? '✗' : '✓'} ${course} 누르기 점검 — 쪽 ${res.pages.length} · 누름 ${res.clicks} · 오류 ${res.errors}${bad.length ? `(${bad.map((p) => p.no).join('·')}쪽)` : ''} · 멈춤 ${stops.length} · 알려진 것 ${res.known} · ${res.sec}초`);
  if (res.retapPages) console.log(`  다시 듣기 막기 쪽 ${res.retapPages} · 어김 ${res.retap}`);
  for (const p of res.pages) {
    if (opt.list) { console.log(`  ${p.no}쪽 ${p.title} — ${p.names.join(' ') || '(없음)'}`); continue; }
    if (p.skip) { console.log(`⚠ ${p.no}쪽 ${p.title} — 안 봄(${p.skip})`); continue; }
    console.log(`  ${p.no}쪽 ${p.title} — 누름 ${p.clicks}${p.limit !== undefined ? '(시간 한도)' : ''} · ${p.sec}초${p.errors.length ? ` · 오류 ${p.errors.length}` : ''}`);
    if (opt.names) console.log(`    누른 차례: ${p.names.join(' ')}`);
  }
  for (const l of stops) console.log(`✗ ${l}`);
  for (const l of notes) console.log(`⚠ ${l}`);
}
process.exit(!res.ok ? 2 : stops.length ? 1 : 0);
