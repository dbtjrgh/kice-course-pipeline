// 원본: 사내 저장소 remake_site/server/scripts/ops/wrong-dim-check.mjs (공개본에 맞게 줄임)
// 오답 흐림 점검(실행 값) — 공통 정책 「오답 보기 모양」(선지 박스 #EEF1F6·#B5BFCE, 선지 안 내용 45%)이 미리보기에서 실제로 45% 인지 쪽마다 잰다.
//   (생긴 까닭: 같은 지적이 차시·쪽마다 되풀이되었고, 쪽마다 따로 고쳐 값이 제각각이었음. 스크립트 글만 보는 점검은 실제 값이 다른 것을 못 잡았음)
// 쓰는 법: node checks/wrong-dim-check.mjs <차시ID…> [--pages=7,11] [--courses=samples/courses] [--json] [--md=<표 파일>] [--shots=<폴더 — 오답 순간 그림>]
//            [--progress] [--page-sec=45] [--base=http://localhost:5180] [--headed] [--drag-only(끌 카드가 있는 쪽만·누르기 건너뜀 — 끌기 오답 훑기)]
//   쪽 고르기: 오답 회색 모양 정책이 걸린 쪽만(courseFile.pages[pid].wrong — 차시소개·차시정리 뺌). 없는 쪽은 세지 않음(오답 회색 모양이 없는 상호작용 — 튕김·흔들기만).
//   재는 법: 미리보기에서 쪽을 열고 낭독을 16배속으로 넘긴 뒤 1배속으로 돌려, 보기를 앞에서부터 누르고(끌 카드는 칸 후보에 끌어 놓고) 오답이 나오게 한다.
//     실행 창 안에서 30ms 마다 「오답 카드」(실행 DOM 바탕 rgb(238,241,246) — 쪽을 열 때는 회색이 아니던 것, 테두리 rgb(181,191,206) 인지는 따로 적음)를 찾아
//     그 카드 안(가운데가 카드 안)에 있는 내용 위젯(글·그림 — 번호(이름 NUM·바탕 #9AA6BA)·누름 칸(내용 없음)·공통 부품 뺌)의 실제 불투명도
//     = 조상까지 곱한 opacity × 글 색 섞임(쪽을 열 때 글 색 → 지금 글 색, 회색 바탕 기준)을 잰다. 내용 위젯이 없는 카드(글을 품은 위젯 하나)는 그 글 색 섞임.
//     오답 카드가 나타난 뒤 0.2초부터의 값의 가운데 값(짧으면 가장 낮은 값)을 그 내용의 값으로 본다. 오답 카드를 하나 재면(1.2초) 그 쪽은 끝.
//     앞에서부터 눌러 정답이 먼저 나와 쪽이 끝나면 새 문맥에서 쪽을 다시 열어 뒤에서부터 누른다.
//   쪽 판정: 45 = 잰 내용이 모두 40~50% · 다른 값 = 그 밖 값이 섞임(값 목록) · 흐림 없음 = 모두 95% 이상 · 오답 못 냄 = 도구가 오답을 못 만듦(사람 차례로 가림)
//     (누르기(카드 터치·선택형) 오답만 회색 + 45, 끌어 놓기 오답은 색 변화 없이 제자리) 끌어 놓아 생긴 회색 카드 = 끌기 회색(고칠 것),
//     끌어 놓아 오답 소리가 났고 회색 없이 카드가 처음 자리(±12px)로 돌아옴 = 끌기 제자리(맞음) · 안 돌아옴 = 끌기 안 돌아감(고칠 것)
//   일부러 다른 것(정책 예외)은 issues.md 의 「오답 흐림 확인됨: <쪽>쪽 — <까닭>」 줄로 「예외」가 된다(멈춤에서 뺌).
//   출력: 맨 앞 줄 요약 + 쪽마다 한 줄(✓ 맞음 · ✗ 고칠 것 · ⚠ 예외·오답 못 냄·도구 오류). --json 이면 JSON 하나.
//   끝 코드: 예외 아닌 「다른 값·흐림 없음·끌기 회색·끌기 안 돌아감」이 있으면 1, 실행 실패(서버 꺼짐·미리보기 안 열림) 2, 없으면 0.
//   주소 막기·Playwright 찾기는 preview-check.mjs·solve-walk.mjs 와 같음. 문서를 저장하지 않는다(미리보기만).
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
const courses = argv.filter((a) => !a.startsWith('--')).map((a) => a.toUpperCase());
function die(msg) { console.log(opt.json ? JSON.stringify({ ok: false, error: msg }) : `✗ 실행 실패 — ${msg}`); process.exit(2); }
if (!courses.length || courses.some((c) => !/^[A-Z0-9]+-[A-Z]{2}-\d+$/.test(c))) die('차시ID 가 필요합니다 (예 DEMO-MA-002)');
const base = String(opt.base || 'http://localhost:5180').replace(/\/$/, '');
if (!LOCAL.test(base + '/')) die(`로컬 주소(localhost:5180)만 됩니다: ${base}`);
const onlyPages = opt.pages ? String(opt.pages).split(',').map(Number).filter(Boolean) : null;
const PAGE_SEC = Number(opt['page-sec'] || 45);
const COURSES = path.resolve(ROOT, String(opt.courses || 'samples/courses'));
/** issues.md 「<이름> 확인됨: <쪽>쪽 — <까닭>」 → {쪽: 까닭} */
function okOf(course, word) {
  let t = '';
  try { t = fs.readFileSync(path.join(COURSES, course, 'issues.md'), 'utf8'); } catch { /* 없음 */ }
  return Object.fromEntries([...t.matchAll(new RegExp(`${word} 확인됨\\s*[:：]\\s*(\\d+)\\s*쪽\\s*(?:[—–-]\\s*(.*))?`, 'g'))].map((m) => [Number(m[1]), (m[2] || '').trim() || 'issues.md 확인됨']));
}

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


// ── 실행 창 안에 미리 심는 것: 소리 빠르기(top.__wd.rate) + 오답 소리 수 + 30ms 표본 ──
function frameInit() {
  if (window === window.top) {
    window.__wd = { pages: [], on: 0, rate: 16, arm: null, occ: {}, ng: 0, base: {}, baseGray: {} };
    window.addEventListener('message', (ev) => {
      const c = ev.data;
      if (c && c.cp === 'pageRun') window.__wd.pages.push(String(c.pid));
    });
    return;
  }
  if (!/stage\.html/.test(location.pathname)) return;
  const top = window.top;
  const W = () => top.__wd;
  const on = new Set();
  const wname = (el) => { for (let d = el; d; d = d.parentNode) if (d.dataset && d.dataset.oid) return d.dataset.name; return ''; };
  const fast = (el) => { if (el.tagName !== 'AUDIO') return; const r = (W() && W().rate) || 1; try { if (el.playbackRate !== r) el.playbackRate = r; } catch { /* 그대로 */ } };
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    fast(this);
    if (!this.__wd) {
      this.__wd = 1;
      this.addEventListener('ratechange', () => { if (this.tagName === 'AUDIO' && this.playbackRate !== ((W() && W().rate) || 1)) fast(this); });
      this.addEventListener('playing', () => {
        if (this.tagName !== 'AUDIO') return;
        on.add(this);
        if (W()) { W().on = on.size; const n = wname(this) + ' ' + (this.currentSrc || this.src || '').split('/').pop(); if (W().arm && /(^|[_\s-])(NG|WRONG|INCORRECT)([_\s.-]|$)/i.test(n)) W().ng++; }
      });
      for (const t of ['pause', 'ended', 'error', 'emptied']) this.addEventListener(t, () => { on.delete(this); W() && (W().on = on.size); });
    }
    return play.apply(this, arguments);
  };
  window.addEventListener('pagehide', () => { on.clear(); W() && (W().on = 0); });

  // ── 표본 ──
  const GRAY = 'rgb(238, 241, 246)';
  const LINE = 'rgb(181, 191, 206)';
  const NUMBG = 'rgb(154, 166, 186)';
  const CHROME = /^(GNB_|NAV_|AFF|HAND|LOCK_TIP|CP_|INN_|DOT|DOTS_|PAGE_DOT|PGDOT|QBAR_|POP|HINT_)/;
  const SKIPN = /(^|_)(NUM|NO|HIT|HITS?\d*|SH|SHADOW|GH|GHOST|DIM|TOUCH|TAP)(_\d+)?$|^NUM_|_NUM_|^EXP_/; // EXP_ = 카드를 누르면 뜨는 설명 말풍선(카드 내용 아님)
  // 카드 위에 그려졌나 — 둘의 가장 가까운 공통 조상 아래 각 갈래 머리의 z-index(같으면 DOM 뒤가 위)
  function above(x, d) {
    const up = (e) => { const a = []; for (let t = e; t; t = t.parentElement) a.push(t); return a; };
    const ax = up(x), ad = up(d);
    const lca = ax.find((e) => ad.includes(e));
    if (!lca) return true;
    const hx = ax[ax.indexOf(lca) - 1], hd = ad[ad.indexOf(lca) - 1];
    if (!hx || !hd) return true;
    const zx = Number(hx.style.zIndex) || 0, zd = Number(hd.style.zIndex) || 0;
    if (zx !== zd) return zx > zd;
    return !!(hd.compareDocumentPosition(hx) & Node.DOCUMENT_POSITION_FOLLOWING);
  }
  const rgb = (s) => { const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(s || ''); return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null; };
  const BGC = [238, 241, 246];
  function textColor(d) {
    // 글이 실제로 있는 가장 안쪽 요소의 글 색
    let best = null;
    const walk = (e) => { for (const c of e.childNodes) { if (c.nodeType === 3 && c.textContent.trim()) { best = best || e; } else if (c.nodeType === 1) walk(c); } };
    walk(d);
    return best ? getComputedStyle(best).color : null;
  }
  function effOp(d) { let op = 1; for (let e = d; e && e !== document.body; e = e.parentElement) op *= Number(getComputedStyle(e).opacity || 1); return op; }
  function mixAlpha(c0, c) {
    const a = rgb(c0), b = rgb(c);
    if (!a || !b) return 1;
    let s = 0, n = 0;
    for (let i = 0; i < 3; i++) { const den = a[i] - BGC[i]; if (Math.abs(den) >= 30) { s += (b[i] - BGC[i]) / den; n++; } }
    const al = n ? s / n : 1;
    return Math.max(0, Math.min(1, al)) * (b[3] ?? 1) / (a[3] ?? 1);
  }
  function hasContent(d) {
    if ((d.innerText || '').trim()) return true;
    if (d.querySelector('img,svg,canvas,video')) return true;
    for (const e of [d, ...d.querySelectorAll('*')]) { const bi = getComputedStyle(e).backgroundImage; if (bi && bi !== 'none') return true; }
    return false;
  }
  function widgets() {
    const pid = W() && W().arm;
    const out = [];
    for (const d of document.querySelectorAll('div[data-oid]')) {
      if (d.dataset.page !== pid) continue;
      out.push({ n: d.dataset.name, d });
    }
    return out;
  }
  // 쪽을 열 때 기준(글 색·이미 회색인 카드) — 도구가 부름
  window.__wdBase = function () {
    const b = {}, g = {};
    for (const { n, d } of widgets()) {
      const cs = getComputedStyle(d);
      const tc = textColor(d);
      if (tc && !b[n]) b[n] = tc;
      if (cs.backgroundColor === GRAY) g[n] = 1;
    }
    W().base = b;
    W().baseGray = g;
    return Object.keys(g).length;
  };
  let tick = 0;
  function sample() {
    const w = W();
    if (!w || !w.arm) return;
    const all = widgets();
    const live = new Set();
    // 글 색 기준을 0.09초마다 새로(빈칸에 카드 글이 채워진 뒤의 색 등) — 회색 바탕 위젯과 그 안(가운데가 회색 바탕 안)에 있는 것은 그대로 둠
    if (++tick % 3 === 0) {
      const grays = all.filter(({ d }) => getComputedStyle(d).backgroundColor === GRAY).map(({ d }) => d.getBoundingClientRect());
      for (const { n, d } of all) {
        const r = d.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        if (grays.some((g) => cx >= g.left - 2 && cx <= g.right + 2 && cy >= g.top - 2 && cy <= g.bottom + 2)) continue;
        const tc = textColor(d);
        if (tc) w.base[n] = tc;
      }
    }
    for (const { n, d } of all) {
      const cs = getComputedStyle(d);
      if (cs.backgroundColor !== GRAY || w.baseGray[n]) continue;
      const line = cs.borderTopColor === LINE && parseFloat(cs.borderTopWidth) >= 1;
      if (cs.visibility === 'hidden' || !(d.checkVisibility ? d.checkVisibility() : d.offsetParent)) continue;
      const r = d.getBoundingClientRect();
      if (r.width < 30 || r.height < 30) continue;
      const cop = effOp(d);
      if (cop < 0.05) continue;
      const st = document.getElementById('stage');
      const k = 1920 / ((st && st.getBoundingClientRect().width) || 1920);
      if (r.width * k > 1300 || r.height * k > 700) continue; // 바탕 판·그림 칸
      live.add(n);
      const now = Date.now();
      let o = w.occ[n];
      if (!o || o.end) { o = w.occ[n] = { n, via: w.via || '', t0: now, end: 0, seq: (w.seq = (w.seq || 0) + 1), kids: {}, cop: [], line, w: Math.round(r.width * k), h: Math.round(r.height * k), tx: (d.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 16) }; (w.list = w.list || []).push(o); }
      o.last = now;
      o.cop.push(Math.round(cop * 100));
      const kids = [];
      for (const x of all) {
        if (x.d === d || x.d.contains(d) || CHROME.test(x.n) || SKIPN.test(x.n)) continue;
        // 카드 위에 그려진 것만(끌어 놓은 카드·날아가는 수 카드 밑에 깔린 칸·글은 뺌)
        if (!above(x.d, d)) continue;
        const xr = x.d.getBoundingClientRect();
        const cx = xr.left + xr.width / 2, cy = xr.top + xr.height / 2;
        if (cx < r.left - 2 || cx > r.right + 2 || cy < r.top - 2 || cy > r.bottom + 2) continue;
        if (xr.width * xr.height > 1.5 * r.width * r.height) continue; // 카드보다 훨씬 큰 판은 뺌(카드와 같은 크기 글 칸은 넣음)
        const xs = getComputedStyle(x.d);
        if (xs.display === 'none' || xs.visibility === 'hidden' || xs.backgroundColor === NUMBG) continue;
        if (!hasContent(x.d)) continue;
        kids.push(x);
      }
      // 겹친 묶음은 안쪽 것만(묶음과 그 안 위젯이 둘 다 잡히면 안 위젯)
      const leaf = kids.filter((x) => !kids.some((y) => y !== x && x.d.contains(y.d)));
      if (!leaf.length && (d.innerText || '').trim()) leaf.push({ n: n + '(글)', d, self: true });
      for (const x of leaf) {
        const tc = textColor(x.d);
        const base = w.base[x.self ? n : x.n];
        const al = tc ? mixAlpha(base || 'rgb(0, 0, 0)', tc) : 1; // 기준 색을 못 본 글(회색이 된 뒤 나타난 글)은 검정으로
        const v = Math.round((x.self ? 1 : effOp(x.d)) * al * 100);
        const kk = (o.kids[x.n] = o.kids[x.n] || { s: [] });
        kk.s.push([now - o.t0, v]);
        kk.c = tc ? `${base || '?'}→${tc}` : '';
      }
    }
    for (const o of w.list || []) if (!o.end && !live.has(o.n)) o.end = Date.now();
  }
  setInterval(sample, 30);
}

// 실행 창 안: 그 쪽 위젯 목록 — 누를 것·끌 것·놓을 곳 후보·닫기·쪽 완료 (solve-walk.mjs scan 과 같은 규칙)
function scan(pid) {
  const F = window.courseFile;
  const pg = F && F.pages[pid];
  if (!pg) return { err: `쪽 ${pid} 문서 없음` };
  const code = String(pg.script || '');
  const lits = new Set();
  for (const m of code.matchAll(/(['"`])([A-Za-z][A-Za-z0-9_]*)\1/g)) lits.add(m[2]);
  const res = [];
  for (const m of code.matchAll(/\/(\^(?:\\.|\[(?:\\.|[^\]\n])*\]|[^/\\\n[])+)\/[gimsuy]*/g)) { try { res.push(new RegExp(m[1])); } catch { /* 정규식 아님 */ } }
  const CHROME = /^(GNB_|NAV_|DOT|DOTS_|PAGE_DOT|PGDOT|INN_|CP_|AFF_|HAND|LOCK_TIP|QBAR_|V_|SFX_|K_CFG|BGM|Q_V_|Q_CFG)/;
  const SKIP = /^BTN_HELP|RETRY|RESET|AGAIN|REDO|(^|_)FS(_|$)|FULL|LISTEN|(^|_)SPK(_|$)|PLAY/i; // 도움말·다시 하기·전체 화면·듣기 단추는 누르지 않음(보기를 고르는 누름만)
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
    let cx = r.left + r.width / 2, cy = r.top + r.height / 2, cov = false;
    if (vis) {
      cov = true;
      for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75], [0.5, 0.2], [0.5, 0.8], [0.2, 0.5], [0.8, 0.5], [0.06, 0.5], [0.94, 0.5], [0.5, 0.06], [0.5, 0.94]]) {
        const px = r.left + r.width * fx, py = r.top + r.height * fy;
        const el = document.elementFromPoint(px, py);
        if (el && (el === d || d.contains(el))) { cx = px; cy = py; cov = false; break; }
      }
    }
    return { vis, op, cov, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), cx, cy };
  }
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
      if (d.dataset.drag === 'on') { drag.push({ id, lb, ...b }); continue; }
      if (CHROME.test(lb)) continue;
      if (d.querySelector('audio,video')) continue;
      const own = (o.events || []).some((e) => /click|tap/i.test(e));
      const named = lits.has(lb) || res.some((r) => r.test(lb));
      if ((own || named) && !SKIP.test(lb) && !b.cov) click.push({ id, lb, ...b });
      if (b.w * b.h >= 900 && b.w * b.h < 1920 * 1080 * 0.6) spots.push({ lb, x: b.x, y: b.y, w: b.w, h: b.h, cx: b.cx, cy: b.cy, q: /[?？]/.test(d.innerText || ''), named });
    }
  }
  click.sort((a, b) => a.y - b.y || a.x - b.x);
  let nav = null;
  try { const s = window.PLAYER.nav.state(); nav = { done: !!s.done }; } catch (e) { nav = { error: String(e) }; }
  // 문항 엔진 정답 번호(쪽 스크립트에 answer: n 이 있으면) — 그 번호가 아닌 보기를 먼저 누르려고
  const am = /\banswer:\s*(\d+)\b/.exec(code);
  return { click, drag, spots, close, nav, gray: !!pg.wrong, touch: /"mode":"touch"/.test(code) && !/"mode":"drag"/.test(code), answer: am ? Number(am[1]) : 0 };
}

const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const SLOTISH = /SLOT|BLANK|DROP|ZONE|BOX|HOLE|BIN|BASKET|TARGET|CELL|GAP|PLACE|SPOT|CUT|ANS|빈|칸/i;
const pri = (p) => (p.q ? 0 : SLOTISH.test(p.lb) ? 1 : p.named ? 2 : 3); // 「?」 빈칸 먼저, 칸 이름, 스크립트에 나오는 이름
const t0 = Date.now();
const out = { ok: true, rows: [], sec: 0 };

/** 표본 → 내용마다 값(0.2초 뒤 가운데 값, 짧으면 가장 낮은 값) */
function kidValue(s) {
  const late = s.filter(([t]) => t >= 200).map(([, v]) => v).sort((a, b) => a - b);
  if (late.length >= 3) return late[Math.floor(late.length / 2)];
  return Math.min(...s.map(([, v]) => v));
}
function verdict(vals) {
  if (!vals.length) return '흐림 없음';
  if (vals.every((v) => v >= 40 && v <= 50)) return '45';
  if (vals.every((v) => v >= 95)) return '흐림 없음';
  return '다른 값';
}

let browser;
try {
  try { browser = await chromium.launch({ channel: 'chrome', headless: !opt.headed, args: ['--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] }); }
  catch { browser = await chromium.launch({ headless: !opt.headed, args: ['--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] }); }
  async function newCtx() {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    await ctx.route('**/*', (r) => {
      const u = r.request().url();
      if (LOCAL.test(u) || /^(data|blob):/.test(u)) return r.continue();
      if (FONTS.test(u) && r.request().method() === 'GET') return r.continue();
      return r.abort('blockedbyclient');
    });
    await ctx.addInitScript(frameInit);
    return ctx;
  }
  for (const course of courses) {
    // 첫 바퀴 = 앞에서부터. 정답이 먼저 나와 쪽이 풀린 쪽은 새 문맥(이어 가기 기억 없음)에서 뒤에서부터 다시
    const c1 = await newCtx();
    const rows = await runCourse(course, c1, onlyPages, false);
    await c1.close().catch(() => {});
    const again = rows.filter((r) => r.verdict === '오답 못 냄' && r.solved).map((r) => r.no);
    if (again.length) {
      const c2 = await newCtx();
      const rows2 = await runCourse(course, c2, again, true);
      await c2.close().catch(() => {});
      for (const r2 of rows2) { const i = rows.findIndex((r) => r.no === r2.no); if (i >= 0 && r2.verdict !== '오답 못 냄') rows[i] = { ...r2, acts: [...(rows[i].acts || []), ...(r2.acts || [])] }; }
    }
    out.rows.push(...rows);
    if (opt.progress) for (const row of rows) process.stderr.write(`  ${course} ${row.no}쪽 ${row.fab} ${row.verdict} ${row.vals.join('/')} ${row.sec}초${row.note ? ' — ' + row.note : ''}\n`);
  }
  async function runCourse(course, ctx, pagesOnly, reverse) {
    const rows = [];
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => { if (errs.length < 3) errs.push(String(e.message || e).slice(0, 160)); });
    try {
      // 미리보기 열기 — 여럿을 나란히 돌릴 때 첫 열기가 늦는 일이 있어 한 번 더. 끝내 못 열면 점검 못 함(끝 코드 2)
      for (let k = 0; ; k++) {
        const okv = await page.goto(`${base}/?course=${course}&page=1`).then(() => page.waitForSelector('#pv-page option', { state: 'attached', timeout: 30000 })).then(() => true).catch(() => false);
        if (okv) break;
        if (k >= 1) { const e = new Error(`${course} 미리보기가 안 열림(서버 꺼짐·차시 없음)`); e.fatal = true; throw e; }
        await page.waitForTimeout(3000);
      }
      const options = await page.$$eval('#pv-page option', (o) => o.map((x) => ({ v: x.value, t: (x.textContent || '').trim() })));
      const fabs = fabNames(course, options.length);
      const exOk = okOf(course, '오답 흐림');
      const frame = () => page.frames().find((f) => /stage\.html/.test(f.url()));
      const curPid = () => page.$eval('#pv-page', (s) => s.value).catch(() => null);
      const wd = () => page.evaluate(() => window.__wd);
      async function open(no) {
        const o = options[no - 1];
        await page.evaluate(() => { window.__wd.arm = null; window.__wd.rate = 16; window.__wd.list = []; window.__wd.occ = {}; window.__wd.ng = 0; });
        const from = (await wd()).pages.length;
        if ((await curPid()) === o.v) { const other = options[no === 1 ? 1 : 0]; if (other) { await page.selectOption('#pv-page', other.v); await page.waitForTimeout(300); } }
        const from2 = (await wd()).pages.length;
        await page.selectOption('#pv-page', o.v);
        const end = Date.now() + 15000;
        while (Date.now() < end && !(await wd()).pages.slice(Math.max(from, from2)).includes(o.v)) await page.waitForTimeout(150);
        await page.waitForTimeout(400);
      }
      async function quiet(limit = 5000) {
        const end = Date.now() + limit;
        let since = Date.now();
        while (Date.now() < end) {
          if ((await wd()).on) since = Date.now();
          else if (Date.now() - since >= 400) return;
          await page.waitForTimeout(100);
        }
      }
      for (let no = 1; no <= options.length; no++) {
        if (pagesOnly && !pagesOnly.includes(no)) continue;
        const o = options[no - 1];
        if (/차시소개|차시정리/.test(o.t)) continue;
        const row = { course, no, title: o.t.replace(/^\d+\s*·\s*/, ''), fab: fabs[no - 1] || '', verdict: '', vals: [], cards: [], note: '' };
        const pt0 = Date.now();
        try {
          await open(no);
          let s0 = await frame()?.evaluate(scan, o.v);
          if (!s0 || s0.err) { row.verdict = '도구 오류'; row.note = s0 ? s0.err : '실행 창 없음'; rows.push(row); continue; }
          if (!s0.gray) continue; // 오답 회색 모양이 없는 쪽 — 세지 않음
          row.touch = !!s0.touch;
          if (opt['drag-only'] && (!s0.drag.length || s0.touch)) continue; // --drag-only: 끌 카드가 없는 쪽은 건너뜀
          await measure(row, o, pt0);
        } catch (e) { row.verdict = '도구 오류'; row.note = String(e.message || e).split('\n')[0].slice(0, 140); }
        row.sec = Math.round((Date.now() - pt0) / 1000);
        if (!row.verdict) {
          const vals = row.cards.flatMap((c) => c.kids.map((k) => k.v));
          row.vals = [...new Set(vals)].sort((a, b) => a - b);
          const dragGray = row.touch ? [] : row.cards.filter((c) => c.via === 'drag'); // 누르기형 문항(mode touch)은 끌어도 누름으로 판정 — 회색이 맞음
          const okBack = (row.dragBack || []).filter((d) => d.dist >= 0 && d.dist <= 12);
          if (dragGray.length) { row.verdict = '끌기 회색'; row.note = (row.note ? row.note + ' · ' : '') + `끌어 놓은 오답 카드가 회색(${dragGray.map((c) => c.n).join(', ')}) — 끌기 오답은 색 변화 없이 제자리`; }
          else if (row.cards.length) row.verdict = verdict(vals);
          else if ((row.dragBack || []).length) { row.verdict = okBack.length === row.dragBack.length ? '끌기 제자리' : '끌기 안 돌아감'; row.note = (row.note ? row.note + ' · ' : '') + row.dragBack.map((d) => `${d.lb} ${d.dist < 0 ? '안 보임' : d.dist + 'px'}`).join(', '); }
          else row.verdict = '오답 못 냄';
        }
        if (exOk[no] && !['45', '끌기 제자리', '오답 못 냄', '도구 오류'].includes(row.verdict)) row.ex = exOk[no];
        rows.push(row);
      }

      async function measure(row, o, pt0) {
        const pEnd = pt0 + PAGE_SEC * 1000;
        const fb = await page.locator('iframe.pv-frame').boundingBox();
        const at = (w) => ({ x: fb.x + w.cx, y: fb.y + w.cy });
        const pass = reverse ? 1 : 0;
        {
          await page.waitForTimeout(300); await quiet(20000); await page.waitForTimeout(600);
          await frame().evaluate((pid) => { window.top.__wd.arm = pid; window.top.__wd.rate = 1; return window.__wdBase(); }, o.v);
          const cardsSeen = () => wd().then((w) => (w.list || []).filter((c) => Object.keys(c.kids).length || c.end));
          /** 누름·놓기 뒤 — 오답 카드가 생기면 그 카드가 풀리거나(오답 차례 끝) 0.9초 넘게 가고 소리가 조용해질 때까지 */
          async function after() {
            const n0 = (await wd()).seq || 0;
            const end = Date.now() + 6000;
            await page.waitForTimeout(500);
            while (Date.now() < end) {
              const w = await wd();
              const fresh = (w.list || []).filter((c) => c.seq > n0);
              if (!fresh.length) { if (!w.on) break; }
              else {
                if (opt.shots && !row.shot && Date.now() - fresh[0].t0 > 350) { // 오답 화면 그림(사람 확인용)
                  const f = path.resolve(String(opt.shots), `${row.course}-${row.no}.png`);
                  fs.mkdirSync(path.dirname(f), { recursive: true });
                  await page.locator('iframe.pv-frame').screenshot({ path: f }).catch(() => {});
                  row.shot = f;
                }
                if (fresh.every((c) => c.end) || Date.now() - fresh[0].t0 > 1200) break;
              }
              await page.waitForTimeout(100);
            }
            for (const c of (await frame().evaluate(scan, o.v)).close || []) { await page.mouse.click(at(c).x, at(c).y); await page.waitForTimeout(400); }
            return ((await wd()).seq || 0) > n0;
          }
          const enough = async () => (await cardsSeen()).length >= 1 || !!(row.dragBack && row.dragBack.length);
          const left = async () => (await curPid()) !== o.v;
          // 누르기
          let s = await frame().evaluate(scan, o.v);
          // 끌기가 켜진 보기 카드도 누름(터치 문항 보기는 실행 중 끌기도 켜짐) — 번호(NUM)는 뺌
          //   보기 같은 이름(OPT·CARD·CHOICE·O_n·C_n·K_n·CD_n)을 먼저, 문항 정답 번호(answer)가 든 이름은 맨 뒤
          const OPTISH = /OPT|CARD|CHOICE|CHIP|TILE|^(O|C|K|CD|P|OPTION)_\d/;
          const isAns = (lb) => s.answer && new RegExp(`(^|_)${s.answer}(_|$)`).test(lb);
          const rank = (w) => (isAns(w.lb) ? 2 : OPTISH.test(w.lb) ? 0 : 1);
          const taps = [...s.click, ...s.drag].filter((w) => !/(^|_)NUM(_|$)/.test(w.lb)).sort((a, b) => a.y - b.y || a.x - b.x);
          const order = (pass ? [...taps].reverse() : taps).map((w, i) => [w, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([w]) => w);
          const tried = new Set();
          let taps0 = 0;
          for (const w0 of opt['drag-only'] ? [] : order) {
            if (Date.now() > pEnd || (await enough()) || (await left()) || ++taps0 > 14) break;
            if (tried.has(w0.lb)) continue;
            tried.add(w0.lb);
            const s2 = await frame().evaluate(scan, o.v);
            const now = [...s2.click, ...s2.drag].find((w) => w.id === w0.id);
            if (!now) continue;
            await page.evaluate(() => { window.__wd.via = 'tap'; });
            await page.mouse.click(at(now).x, at(now).y);
            (row.acts = row.acts || []).push(`${pass}:${now.lb}`);
            await after();
            const st = await frame().evaluate(scan, o.v);
            if (st.nav && st.nav.done && !(await cardsSeen()).length) { row.solved = true; break; } // 정답이 먼저 — 새 문맥에서 뒤에서부터
          }
          // 끌기
          s = await frame().evaluate(scan, o.v);
          const dcards = pass ? [...s.drag].reverse() : s.drag;
          for (const card of dcards.slice(0, 4)) {
            if (Date.now() > pEnd || (await enough()) || (await left())) break;
            const dragNames = new Set(s.drag.map((d) => d.lb));
            const kids = new RegExp('^(GH_)?' + card.lb.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(_|$)');
            const cand = s.spots.filter((p) => !kids.test(p.lb) && !dragNames.has(p.lb) && Math.hypot(p.cx - card.cx, p.cy - card.cy) > 25).sort((a, b) => pri(a) - pri(b));
            // 칸(이름·「?」)이 있으면 칸에만, 없으면 앞 다섯 곳
            const cn = (/(\d+)/.exec(card.lb) || [])[1];
            const same = (p) => (cn && (/(\d+)/.exec(p.lb) || [])[1] === cn ? 1 : 0);
            let spots = cand.some((p) => pri(p) <= 1) ? cand.filter((p) => pri(p) <= 1) : cand;
            if (pass) spots = [...spots].reverse();
            spots = spots.map((p, i) => [p, i]).sort((a, b) => same(a[0]) - same(b[0]) || a[1] - b[1]).map(([p]) => p).slice(0, cand.some((p) => pri(p) <= 1) ? 4 : 5);
            for (const spot of spots) {
              if (Date.now() > pEnd || (await left())) break;
              const nowc = (await frame().evaluate(scan, o.v)).drag.find((d) => d.id === card.id);
              if (!nowc) break;
              const a = at(nowc), b = at(spot);
              const ng0 = (await wd()).ng || 0;
              await page.evaluate(() => { window.__wd.via = 'drag'; });
              await page.mouse.move(a.x, a.y); await page.mouse.down();
              for (let n = 1; n <= 10; n++) { await page.mouse.move(a.x + ((b.x - a.x) * n) / 10, a.y + ((b.y - a.y) * n) / 10); await page.waitForTimeout(20); }
              await page.mouse.up();
              (row.acts = row.acts || []).push(`${pass}:${card.lb}>${spot.lb}`);
              if (await after()) break;
              // 끌어 놓아 오답 소리가 났는데 회색 카드가 없음 — 카드가 처음 자리로 돌아왔나(끌기 오답 = 색 변화 없이 제자리)
              if (((await wd()).ng || 0) > ng0) {
                await page.waitForTimeout(500);
                const back = (await frame().evaluate(scan, o.v)).drag.find((d) => d.id === card.id);
                const dist = back ? Math.round(Math.hypot(back.cx - nowc.cx, back.cy - nowc.cy)) : -1;
                row.dragBack = row.dragBack || [];
                row.dragBack.push({ lb: card.lb, dist });
                break;
              }
            }
            s = await frame().evaluate(scan, o.v);
          }
        }
        const w = await wd();
        row.ng = w.ng;
        for (const c of w.list || []) {
          // 카드가 마지막에 머문 자리의 내용만(끌어 놓는 동안 카드 밑을 지난 칸·글은 뺌)
          const lastT = Math.max(0, ...Object.values(c.kids).flatMap((k) => k.s.map(([t]) => t)));
          const kids = Object.entries(c.kids).filter(([, k]) => Math.max(...k.s.map(([t]) => t)) >= lastT - 120).map(([n, k]) => ({ n, v: kidValue(k.s), ...(k.c ? { c: k.c } : {}) }));
          if (!kids.length) continue;
          const cop = c.cop.length ? Math.min(...c.cop) : 100;
          row.cards.push({ n: c.n, via: c.via || '', tx: c.tx, ms: (c.end || Date.now()) - c.t0, frame: cop, line: c.line, kids });
        }
        if (!row.cards.length && w.ng && !(row.dragBack && row.dragBack.length)) row.note = '오답 소리는 났는데 오답 회색 카드가 안 보임';
        const fr = row.cards.filter((c) => c.frame < 90);
        if (fr.length) row.note = (row.note ? row.note + ' · ' : '') + `카드 틀까지 흐림(${fr.map((c) => c.n + ' ' + c.frame).join(', ')})`;
      }
    } catch (e) {
      if (e.fatal) throw e; // 미리보기를 못 엶 — 점검 못 함
      rows.push({ course, no: 0, title: '', fab: '', verdict: '도구 오류', vals: [], cards: [], note: String(e.message || e).split('\n')[0].slice(0, 160) });
    } finally {
      if (errs.length) rows.forEach((r) => { r.errors = errs; });
      await page.close({ runBeforeUnload: false }).catch(() => {});
    }
    return rows;
  }
} catch (e) {
  out.ok = false;
  out.error = String(e.message || e).split('\n')[0];
} finally {
  if (browser) await browser.close().catch(() => {});
}

/** 쪽 차례 → 쪽 틀(템플릿) 이름 — course.json 의 pages[].template(없으면 빈 글). 예외 표에 쓰는 이름 */
function fabNames(course, n) {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(COURSES, course, 'course.json'), 'utf8'));
    return c.pages.map((p) => String(p.template || ''));
  } catch { return Array(n).fill(''); }
}

out.sec = Math.round((Date.now() - t0) / 1000);
const bad = out.rows.filter((r) => ['다른 값', '흐림 없음', '끌기 회색', '끌기 안 돌아감'].includes(r.verdict) && !r.ex);
out.bad = bad.length;
const line = (r) => `${r.course} ${r.no}쪽 ${r.title}${r.fab ? ' ' + r.fab : ''} — ${r.verdict}${r.vals.length ? ` (${r.vals.join('·')})` : ''}${r.ex ? ` · 예외: ${r.ex}` : ''}${r.cards.length ? ` · ${r.cards.map((c) => `${c.n}${c.ms < 400 ? `(회색 ${c.ms}ms)` : ''}[${c.kids.map((k) => `${k.n} ${k.v}`).join(', ')}]`).slice(0, 2).join(' ')}` : ''}${r.note ? ` · ${r.note}` : ''}`;
if (opt.md) {
  const md = ['| 차시 | 쪽 | 단계 | 쪽 틀 | 판정 | 값(%) | 잰 내용 | 비고 |', '|---|---|---|---|---|---|---|---|',
    ...out.rows.map((r) => `| ${r.course} | ${r.no} | ${r.title} | ${r.fab} | ${r.verdict} | ${r.vals.join('·')} | ${r.cards.map((c) => `${c.n}: ${c.kids.map((k) => `${k.n} ${k.v}`).join(', ')}`).slice(0, 2).join(' / ').replace(/\|/g, '/')} | ${[r.ex ? '예외: ' + r.ex : '', r.note || ''].filter(Boolean).join(' · ')} |`)];
  fs.mkdirSync(path.dirname(path.resolve(String(opt.md))), { recursive: true });
  fs.writeFileSync(path.resolve(String(opt.md)), md.join('\n') + '\n');
}
if (opt.json) console.log(JSON.stringify(out));
else if (!out.ok) console.log(`✗ 실행 실패 — ${out.error}`);
else {
  const by = (v) => out.rows.filter((r) => r.verdict === v).length;
  console.log(`${bad.length ? '✗' : '✓'} 오답 흐림 점검 ${courses.length}차시 — 45 ${by('45')} · 끌기 제자리 ${by('끌기 제자리')} · 끌기 회색 ${by('끌기 회색')} · 끌기 안 돌아감 ${by('끌기 안 돌아감')} · 다른 값 ${by('다른 값')} · 흐림 없음 ${by('흐림 없음')} · 오답 못 냄 ${by('오답 못 냄')} · 도구 오류 ${by('도구 오류')} · 고칠 것 ${bad.length} · ${out.sec}초`);
  for (const r of out.rows) console.log((['45', '끌기 제자리'].includes(r.verdict) ? '✓ ' : bad.includes(r) ? '✗ ' : '⚠ ') + line(r));
}
process.exit(!out.ok ? 2 : bad.length ? 1 : 0);
