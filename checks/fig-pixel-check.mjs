// 원본: 사내 저장소 remake_site/server/scripts/ops/fig-pixel-check.mjs (공개본에 맞게 줄임)
// 화면 대 Figma 픽셀 대조 — 읽기·목록만, 고치지 않음
//   생긴 까닭: 디자인 검수에서 캡션·글 자리·캡션 글자 크기·그림 테두리 건이 「바뀐 곳 없음」·상자 좌표 대조를 지나 되돌아옴.
//   상자 좌표가 같아도 글 상자 안 글자 자리·글자 크기·점선/실선·그림에 박힌 테두리는 그림으로만 보인다 → 실행 화면 그림과 Figma 프레임 1x 그림을 겹쳐 본다.
//
// 쓰는 법(미리보기 서버 node runtime/serve.mjs 켜 둠): node checks/fig-pixel-check.mjs <차시ID> [--pages=3,4] [--courses=samples/courses] [--json] [--all] [--states=<폴더>] [--shots=<폴더>] [--overview]
//   쪽 ↔ Figma: figma-layout-audit.mjs pageFrames(n번째 쪽 = Snn 프레임 무리). Figma 프레임 그림(1x) = samples/courses/<ID>/design/<쪽>.png
//     (공개본은 design json 을 checks/design-render.mjs 로 그린 것 — 원본은 Figma 이미지 API 로 받아 둠).
//   우리 화면: 미리보기(http://localhost:5180/?course=<ID>)에서 쪽마다 열고 소리를 8배속으로 틀어 화면이 0.25초 넘게 그대로인 때마다 찍음
//     (소리가 0.3초 넘게 조용하고 작은 확대가 풀린 때 — 확대 연출이 안 풀리면 1.5초 뒤)(상태, 쪽마다 16장까지).
//     창 1600×1000 · 기기 배율 1.2 — 실행 창 iframe 상자 + #stage 자리로 잘라 찍으면 1920×1080(끝까지 풀기 --state-shots 와 같음).
//     — 소리가 2초 조용하고 화면이 1.5초 그대로면 그 쪽 끝. --states=<폴더> = 끝까지 풀기(solve-walk --state-shots)가 남긴 <쪽>_<차례>.png·.json(정답·완료 화면)도 함께.
//   짝 점수 = 작은 그림 전체 차이 % + 0.4 × 글 목록 차이 수(우리 보이는 글 ↔ 프레임 글, 공통 부품 빼고 — 낭독마다 글만 바뀌는 화면을 가림).
//     상태마다 점수가 가장 작은 프레임을 고르고, 프레임마다 그것을 고른 상태 중 가장 가까운 것 하나와 견줌(강조 테두리만 다른 형제 프레임과 엇갈려 견주지 않게).
//     첫진입·기본 프레임(없으면 무리 첫 프레임)은 늘 견줌(가장 가까운 우리 상태와). 그 밖 프레임은 전체 차이 MATCH% 아래일 때만 — 못 만든 상태는 「상태 못 만듦」 알림.
//   보는 것 두 가지:
//     ① 픽셀 칸: 한 점은 상대 그림 ±2px 안에 비슷한 색(채널 차 40 이하)이 하나도 없을 때만 다름(글꼴 그리기 잡음·1px 어긋남은 봐줌, 선이 있고 없음·점선/실선·4px 넘게 옮긴 글은 잡음)
//        → 다른 점을 6px 칸으로 묶어 이어진 덩어리마다 한 줄(작은 덩어리는 버림). 덩어리 위 위젯(실행 창 DOM 상자)·Figma 노드 이름을 붙임.
//     ② 글 잉크: 글 위젯 ↔ 같은 글 Figma TEXT 짝마다 글 색 점의 상자(잉크 상자)를 두 그림에서 재 견줌 — 글자 높이 2px·위·왼쪽 4px 넘게 다르면 한 줄.
//        (글이 한 글자라도 다르면 짝이 안 됨 — 그 차이는 ① 덩어리로 나오고, 글 부호는 text-mark-check 가 따로 봄)
//   공통 몫(멈추지 않음, 따로 셈): 덩어리 위 위젯이 모두 공통 부품(GNB·이전다음·잠금 알럿 — courseFile.common, figma-layout-audit W_CHROME)이거나 Figma 공통 노드뿐인 곳.
//   허락: samples/courses/<ID>/issues.md 줄에 「허락됨」과 「<쪽>쪽」, 그리고 그 줄의 위젯 이름 하나(또는 「픽셀 대조」 — 그 쪽 전부)가 있으면 뺌.
//     공개본 점검기 약속 꼴 「픽셀 대조 확인됨: <쪽>쪽 [<위젯>] — <까닭>」도 같게 받음(위젯이 없으면 그 쪽 전부).
//   잘라 낸 앞뒤 그림: <shots>/p<쪽>_<차례>.png(우리 | Figma | 차이) — 기본 shots = CP_WORK/<ID>/fig-shots(없으면 OS 임시/cp-course/<ID>/fig-shots). --overview = 쪽마다 한눈 그림.
//   끝 코드: 0 = 차시 몫 차이 없음, 1 = 차시 몫 차이 있음(✗ 줄 — finish 는 알림만, --figpix-stop 이면 멈춤), 2 = 실행 실패. --json 이면 마지막 줄 JSON 하나. 문서를 저장하지 않는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { pageFrames, figmaUnits, textScore, norm, W_CHROME, builtDoc, loadFigma } from './figma-layout-audit.mjs';
import { domBoxes, stateSig, scaledList } from './fig-pixel-lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):5180(\/|$)/;
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

const argv = process.argv.slice(2);
const opt = Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => { const i = a.indexOf('='); return i < 0 ? [a.slice(2), true] : [a.slice(2, i), a.slice(i + 1)]; }));
const course = (argv.find((a) => !a.startsWith('--')) || '').toUpperCase();
function die(msg) { console.log(opt.json ? JSON.stringify({ ok: false, course, error: msg }) : `✗ ${course} 실행 실패 — ${msg}`); process.exit(2); }
if (!/^[A-Z0-9]+-[A-Z]{2}-\d+$/.test(course)) die('차시ID 가 필요합니다 (예 DEMO-MA-002)');
const COURSES = path.resolve(ROOT, String(opt.courses || 'samples/courses'));
const base = String(opt.base || 'http://localhost:5180').replace(/\/$/, '');
if (!LOCAL.test(base + '/')) die(`로컬 주소(localhost:5180)만 됩니다: ${base}`);
const onlyPages = opt.pages ? String(opt.pages).split(',').map(Number).filter(Boolean) : null;
const SHOTS = path.resolve(String(opt.shots || path.join(process.env.CP_WORK || path.join(os.tmpdir(), 'cp-course'), course, 'fig-shots')));

// 판정 값(원본에서 정답을 아는 쪽 몇 개로 맞춤 — 공개본 샘플에서도 그대로)
const R = 2, T = 40; // 점 비교: ±2px 안 채널 차 40
const CELL = 6; // 덩어리 칸
const CELL_MIN = 4; // 칸 안 다른 점 수
const BLOB_MIN = Number(opt['blob-min'] ?? 200); // 덩어리 다른 점 수(이보다 작으면 버림 — 작은 숫자·이름표 글자 모양 잡음이 60~150점, 테두리·점선·글 자리 차이는 수백~수천 점)
const INK_H = 2, INK_XY = 4; // 글 잉크 상자: 높이 2px, 위·왼쪽 4px
const MATCH = Number(opt.match ?? 4); // 첫 프레임 말고는 작은 그림 전체 차이 이 % 아래일 때만 같은 상태로 봄
const MAX_STATES = 16;
const PAGE_SEC = Number(opt['page-sec'] ?? 30);
const W_COMMON_EXTRA = /^(VIDEO_|VP_|SUB_?TITLE|CC_)/; // 영상 플레이어(자막 단추 뺌) 공통 부품
const F_COMMON = /^(cnt_finger|.*affordance|cnt_popup|popup_dim|dim$|back$|bg_|bg$|top_|cnt_step_|cnt_inning|cnt_instruction|stepd_btn|question_text|header_title|cnt_lock|tag\/|btn_next|btn_prev|cnt_pagination|pagination|gnb)/i;

// ── issues.md 허락 ──
function allowRows(cid) {
  const f = path.join(COURSES, cid, 'issues.md');
  if (!fs.existsSync(f)) return [];
  // 「픽셀 대조 확인됨: <쪽>쪽 [<위젯>] — 까닭」은 앞머리를 떼고 본다(위젯 이름이 없으면 「픽셀 대조」를 붙여 그 쪽 전부)
  const conf = (l) => { const m = /픽셀 대조 확인됨\s*[:：]\s*(.*)$/.exec(l); if (!m) return l; const body = m[1]; return /[A-Za-z][A-Za-z0-9_]*/.test(body.split(/\s+(?:—|–|-)\s+/)[0]) ? body : `픽셀 대조 ${body}`; };
  return fs.readFileSync(f, 'utf8').split('\n').filter((l) => /허락됨|픽셀 대조 확인됨/.test(l)).map((l) => conf(l)).map((l) => ({ l, pages: [...l.matchAll(/(\d+)\s*쪽/g)].map((m) => Number(m[1])) }));
}
const ALLOW = allowRows(course);
function allowed(pageN, names) {
  return ALLOW.find((a) => (a.pages.includes(pageN) || !a.pages.length) && (/픽셀 대조/.test(a.l) ? a.pages.includes(pageN) : names.some((k) => k && new RegExp(`(^|[^A-Za-z0-9_])${k}([^A-Za-z0-9_]|$)`).test(a.l))));
}

// ── 실행 창 안 ──
function frameInit(rate) {
  const RATE = rate || 16;
  if (window === window.top) {
    window.__fp = { pages: [], on: 0 };
    window.addEventListener('message', (ev) => {
      const c = ev.data;
      if (c && c.cp === 'pageRun') window.__fp.pages.push(String(c.pid));
    });
    return;
  }
  if (!/stage\.html/.test(location.pathname)) return;
  const top = window.top;
  const on = new Set();
  const fast = (el) => { if (el.tagName !== 'AUDIO') return; try { el.playbackRate = RATE; } catch { /* 그대로 */ } };
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    fast(this);
    if (!this.__fp) {
      this.__fp = 1;
      this.addEventListener('ratechange', () => { if (this.tagName === 'AUDIO' && this.playbackRate !== RATE) fast(this); });
      this.addEventListener('playing', () => { if (this.tagName === 'AUDIO') on.add(this); top.__fp && (top.__fp.on = on.size); });
      for (const t of ['pause', 'ended', 'error', 'emptied']) this.addEventListener(t, () => { on.delete(this); top.__fp && (top.__fp.on = on.size); });
    }
    return play.apply(this, arguments);
  };
  window.addEventListener('pagehide', () => { on.clear(); top.__fp && (top.__fp.on = 0); });
}

// ── Playwright ──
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

// ── 그림 비교(빈 쪽 캔버스 안 — 그림 꾸러미 없이). 그림은 이름으로 한 번 올려 두고(reg) 이름으로 견줌 ──
async function toolReg([name, url]) {
  const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('그림')); i.src = url; });
  const px = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
  window.__R ??= {};
  window.__R[name] = { img, full: px(1920, 1080), small: px(480, 270) };
  return true;
}
function toolClear() { window.__R = {}; return true; }
/** 작은 그림(480×270) 전체 차이 % — 짝 고르기 */
function toolQuick([a, b]) {
  const A = window.__R[a].small, B = window.__R[b].small, W = 480, H = 270, T = 48;
  const near = (P, Q, x, y) => { const i = (y * W + x) * 4; for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue; for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx < 0 || xx >= W) continue; const j = (yy * W + xx) * 4; if (Math.abs(P[i] - Q[j]) <= T && Math.abs(P[i + 1] - Q[j + 1]) <= T && Math.abs(P[i + 2] - Q[j + 2]) <= T) return true; } } return false; };
  let n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (Math.abs(A[i] - B[i]) <= T && Math.abs(A[i + 1] - B[i + 1]) <= T && Math.abs(A[i + 2] - B[i + 2]) <= T) continue; if (!near(A, B, x, y) || !near(B, A, x, y)) n++; }
  return Math.round((n / (W * H)) * 10000) / 100;
}
/** 1920×1080 비교 — 덩어리·글 잉크 상자·차이 그림(window.__mask) */
function toolFull([a, b, P]) {
  const W = 1920, H = 1080;
  const da = window.__R[a].full, db = window.__R[b].full;
  const { R, T, CELL, CELL_MIN } = P;
  const near = (Pp, Q, x, y) => {
    const i = (y * W + x) * 4;
    for (let dy = -R; dy <= R; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue;
      for (let dx = -R; dx <= R; dx++) { const xx = x + dx; if (xx < 0 || xx >= W) continue; const j = (yy * W + xx) * 4;
        if (Math.abs(Pp[i] - Q[j]) <= T && Math.abs(Pp[i + 1] - Q[j + 1]) <= T && Math.abs(Pp[i + 2] - Q[j + 2]) <= T) return true; } }
    return false;
  };
  const GW = Math.ceil(W / CELL), GH = Math.ceil(H / CELL);
  const grid = new Uint16Array(GW * GH);
  const mask = new Uint8Array(W * H);
  let n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    if (Math.abs(da[i] - db[i]) <= T && Math.abs(da[i + 1] - db[i + 1]) <= T && Math.abs(da[i + 2] - db[i + 2]) <= T) continue;
    // 한쪽에만 있음: 우리 점이 Figma 근처에 없음(1) / Figma 점이 우리 근처에 없음(2)
    const p = !near(da, db, x, y), q = !near(db, da, x, y);
    if (!p && !q) continue;
    n++;
    mask[y * W + x] = (p ? 1 : 0) | (q ? 2 : 0);
    grid[Math.floor(y / CELL) * GW + Math.floor(x / CELL)]++;
  }
  // 덩어리: 다른 점 CELL_MIN 이상 칸, 두 칸 틈까지 이음
  const hot = (gx, gy) => gx >= 0 && gy >= 0 && gx < GW && gy < GH && grid[gy * GW + gx] >= CELL_MIN;
  const lab = new Int32Array(GW * GH).fill(-1);
  const blobs = [];
  for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
    if (!hot(gx, gy) || lab[gy * GW + gx] >= 0) continue;
    const bl = { x0: gx, y0: gy, x1: gx, y1: gy, n: 0 };
    const st = [[gx, gy]];
    lab[gy * GW + gx] = blobs.length;
    while (st.length) {
      const [cx, cy] = st.pop();
      bl.n += grid[cy * GW + cx];
      bl.x0 = Math.min(bl.x0, cx); bl.y0 = Math.min(bl.y0, cy); bl.x1 = Math.max(bl.x1, cx); bl.y1 = Math.max(bl.y1, cy);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const nx = cx + dx, ny = cy + dy; if (hot(nx, ny) && lab[ny * GW + nx] < 0) { lab[ny * GW + nx] = blobs.length; st.push([nx, ny]); } }
    }
    blobs.push(bl);
  }
  const out = blobs.map((bl) => {
    const x = bl.x0 * CELL, y = bl.y0 * CELL, w = (bl.x1 - bl.x0 + 1) * CELL, h = (bl.y1 - bl.y0 + 1) * CELL;
    let oa = 0, fb = 0;
    for (let yy = y; yy < Math.min(H, y + h); yy++) for (let xx = x; xx < Math.min(W, x + w); xx++) { const m = mask[yy * W + xx]; if (m & 1) oa++; if (m & 2) fb++; }
    return { x, y, w, h, n: bl.n, ours: oa, fig: fb };
  });
  // 글 잉크 상자 — 영역 안 글 색(±60) 점의 상자
  const inkBox = (D, box, col) => {
    const x0 = Math.max(0, Math.floor(box.x)), y0 = Math.max(0, Math.floor(box.y)), x1 = Math.min(W, Math.ceil(box.x + box.w)), y1 = Math.min(H, Math.ceil(box.y + box.h));
    let l = W, t = H, r = -1, bt = -1, cnt = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4;
      if (Math.abs(D[i] - col[0]) <= 60 && Math.abs(D[i + 1] - col[1]) <= 60 && Math.abs(D[i + 2] - col[2]) <= 60) { cnt++; if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > bt) bt = y; }
    }
    // 잉크 상자가 영역 끝에 두 변 넘게 닿으면 글이 아니라 바탕(흰 글 둘레 흰 바탕 등) — 믿지 않음
    const edge = (l <= x0 + 1) + (r >= x1 - 2) + (t <= y0 + 1) + (bt >= y1 - 2);
    return cnt >= 6 && edge < 2 ? { x: l, y: t, w: r - l + 1, h: bt - t + 1, cnt } : null;
  };
  const inks = (P.inks || []).map((p) => ({ i: p.i, ours: inkBox(da, p.region, p.oc), fig: inkBox(db, p.region, p.fc) }));
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); const img = g.createImageData(W, H);
  for (let k = 0; k < W * H; k++) { const i = k * 4; const m = mask[k]; img.data[i] = m ? 230 : (da[i] + 765) / 4; img.data[i + 1] = m ? (m === 2 ? 140 : 30) : (da[i + 1] + 765) / 4; img.data[i + 2] = m ? 30 : (da[i + 2] + 765) / 4; img.data[i + 3] = 255; }
  g.putImageData(img, 0, 0);
  window.__maskC = c;
  return { pct: Math.round((n / (W * H)) * 10000) / 100, blobs: out, inks };
}
/** 등록한 그림에서 영역마다 글 색(±60) 점의 상자 — [{ region, col }] → [box|null] */
function toolInks([name, list]) {
  const W = 1920, H = 1080, D = window.__R[name].full;
  return list.map(({ region: box, col }) => {
    const x0 = Math.max(0, Math.floor(box.x)), y0 = Math.max(0, Math.floor(box.y)), x1 = Math.min(W, Math.ceil(box.x + box.w)), y1 = Math.min(H, Math.ceil(box.y + box.h));
    let l = W, t = H, r = -1, bt = -1, cnt = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4;
      if (Math.abs(D[i] - col[0]) <= 60 && Math.abs(D[i + 1] - col[1]) <= 60 && Math.abs(D[i + 2] - col[2]) <= 60) { cnt++; if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > bt) bt = y; }
    }
    const edge = (l <= x0 + 1) + (r >= x1 - 2) + (t <= y0 + 1) + (bt >= y1 - 2);
    return cnt >= 6 && edge < 2 ? { x: l, y: t, w: r - l + 1, h: bt - t + 1 } : null;
  });
}
/** 잘라 낸 앞뒤 그림(자리가 다른 두 상자): 우리 상자 | Figma 상자 — 같은 배율 */
function toolCrop2([a, b, boxA, boxB, lab]) {
  const pad = 24;
  const cut = (bx) => ({ x: Math.max(0, bx.x - pad), y: Math.max(0, bx.y - pad), w: Math.min(1920, bx.w + 2 * pad), h: Math.min(1080, bx.h + 2 * pad) });
  const A = cut(boxA), B = cut(boxB);
  const sc = Math.min(2, 520 / Math.max(A.w, B.w), 300 / Math.max(A.h, B.h));
  const c = document.createElement('canvas'); c.width = Math.round((A.w + B.w) * sc) + 12; c.height = Math.round(Math.max(A.h, B.h) * sc) + 26;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#222'; g.font = 'bold 14px sans-serif'; g.fillText(`우리 ${lab}`, 2, 16); g.fillText('Figma(같은 글)', Math.round(A.w * sc) + 14, 16);
  g.drawImage(window.__R[a].img, A.x, A.y, A.w, A.h, 0, 24, Math.round(A.w * sc), Math.round(A.h * sc));
  g.drawImage(window.__R[b].img, B.x, B.y, B.w, B.h, Math.round(A.w * sc) + 12, 24, Math.round(B.w * sc), Math.round(B.h * sc));
  return c.toDataURL('image/png').split(',')[1];
}
/** 잘라 낸 앞뒤 그림: 우리 | Figma | 차이 (상자 + 여백) */
function toolCrop([a, b, box, lab]) {
  const imgs = [window.__R[a].img, window.__R[b].img, window.__maskC];
  const pad = 30;
  const x = Math.max(0, box.x - pad), y = Math.max(0, box.y - pad), w = Math.min(1920 - x, box.w + 2 * pad), h = Math.min(1080 - y, box.h + 2 * pad);
  const sc = Math.min(w < 200 && h < 150 ? 2 : 1, 560 / w, 420 / h);
  const cw = Math.round(w * sc), ch = Math.round(h * sc);
  const c = document.createElement('canvas'); c.width = cw * 3 + 24; c.height = ch + 26;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingEnabled = sc < 1;
  ['우리', 'Figma', '차이(빨강 우리만·주황 Figma만)'].forEach((t, i) => {
    g.fillStyle = '#222'; g.font = 'bold 14px sans-serif'; g.fillText(i === 0 ? `${t} ${lab}` : t, i * (cw + 12) + 2, 16);
    g.drawImage(imgs[i], x, y, w, h, i * (cw + 12), 24, cw, ch);
    g.strokeStyle = '#999'; g.strokeRect(i * (cw + 12) + 0.5, 24.5, cw - 1, ch - 1);
  });
  return c.toDataURL('image/png').split(',')[1];
}
/** 한눈 그림: 이름 목록을 작게 3칸씩 */
function toolOverview([list]) {
  const w = 480, h = 270, cols = 3, rows = Math.ceil(list.length / cols);
  const c = document.createElement('canvas'); c.width = cols * (w + 8); c.height = rows * (h + 24);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  list.forEach((it, i) => { const x = (i % cols) * (w + 8), y = Math.floor(i / cols) * (h + 24); g.fillStyle = '#222'; g.font = 'bold 13px sans-serif'; g.fillText(it.t, x + 2, y + 15); g.drawImage(window.__R[it.n].img, x, y + 20, w, h); });
  return c.toDataURL('image/png').split(',')[1];
}

// ── 실행 ──
const t0 = Date.now();
const fg = loadFigma(course);
if (!fg) die('design 폴더 없음(samples/courses/<ID>/design/<쪽>.json)');
const bd = await builtDoc(course);
if (bd.err) die(bd.err);
const plan = [];
for (const p of pageFrames(fg.snap, bd.doc)) {
  if (onlyPages && !onlyPages.includes(p.n)) continue;
  if (!p.key || !p.fr.length) continue;
  plan.push({ n: p.n, pid: p.pid, fab: p.fab, frames: p.fr.map((f) => ({ id: f.id, name: f.name, png: f.node.png, f })) });
}
const res = { ok: true, course, figma: fg.file, pages: [], rows: [], common: [], allowed: [], noState: [], noFrame: [] };
fs.mkdirSync(SHOTS, { recursive: true });
for (const f of fs.readdirSync(SHOTS)) if (/^p\d+_/.test(f) && (!onlyPages || onlyPages.includes(parseInt(f.slice(1))))) fs.rmSync(path.join(SHOTS, f), { force: true });

const hex = (s) => { if (!s) return null; let m = /^#?([0-9a-f]{6})/i.exec(s); if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)); m = /rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/.exec(s); return m ? [+m[1], +m[2], +m[3]] : null; };
/** 글 잉크 상자 비교 — 높이 2px, 위 4px, 가로는 왼쪽·가운데·오른쪽 중 하나가 4px 안(정렬마다 맞는 끝이 다름), 폭은 3%·6px 넘게 다르면 */
function inkWhy(o, g) {
  const why = [];
  const dh = o.h - g.h, dy = o.y - g.y;
  const dl = o.x - g.x, dc = o.x + o.w / 2 - (g.x + g.w / 2), dr = o.x + o.w - (g.x + g.w), dw = o.w - g.w;
  if (Math.abs(dh) >= INK_H) why.push(`글자 높이 우리 ${o.h} · Figma ${g.h}px(${dh > 0 ? '+' : ''}${dh})`);
  if (Math.abs(dy) >= INK_XY) why.push(`글 위 ${dy > 0 ? '+' : ''}${dy}px`);
  if (Math.min(Math.abs(dl), Math.abs(dc), Math.abs(dr)) >= INK_XY) why.push(`글 가로 ${dl > 0 ? '+' : ''}${dl}px(가운데 ${Math.round(dc)})`);
  if (Math.abs(dw) > Math.max(6, 0.03 * g.w)) why.push(`글 폭 우리 ${o.w} · Figma ${g.w}px`);
  return why;
}
const inter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const chromeW = (w) => w.ov || W_CHROME.test(w.k) || W_COMMON_EXTRA.test(w.k);
const FIRST = /첫진입|기본/;

if (plan.length) {
  const { chromium } = findPlaywright();
  let browser;
  try {
    try { browser = await chromium.launch({ channel: 'chrome', headless: !opt.headed, args: ['--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--mute-audio'] }); }
    catch { browser = await chromium.launch({ headless: !opt.headed, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] }); }
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1.2 }); // 실행 창 1600×960 → 무대 1600×900 × 배율 1.2 = 1920×1080
    await ctx.route('**/*', (r) => {
      const u = r.request().url();
      if (LOCAL.test(u)) return r.continue();
      if (/^(data|blob):/.test(u)) return r.continue();
      if (FONTS.test(u) && r.request().method() === 'GET') return r.continue();
      return r.abort('blockedbyclient');
    });
    await ctx.addInitScript(frameInit, Number(opt.rate ?? 8));
    const page = await ctx.newPage();
    await page.goto(`${base}/?course=${course}&page=1`).catch(() => { throw new Error(`미리보기 서버가 응답 없음(${base}) — node runtime/serve.mjs 를 켜고 다시`); });
    await page.waitForSelector('#pv-page option', { state: 'attached', timeout: 30000 }).catch(() => { throw new Error(`${course} 미리보기가 안 열림(차시가 없거나 서버 오류)`); });
    const tool = await ctx.newPage();
    await tool.goto('about:blank');
    const options = await page.$$eval('#pv-page option', (o) => o.map((x) => x.value));
    const frame = () => page.frames().find((f) => /stage\.html/.test(f.url()));
    const curPid = () => page.$eval('#pv-page', (s) => s.value).catch(() => null);
    const fp = () => page.evaluate(() => window.__fp);
    const b64 = (b) => `data:image/png;base64,${Buffer.from(b).toString('base64')}`;
    const reg = (name, buf) => tool.evaluate(toolReg, [name, b64(buf)]);
    async function shotStage(f) {
      const fb = await page.locator('iframe.pv-frame').boundingBox();
      const st = await f.evaluate(() => { const b = document.getElementById('stage').getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
      return page.screenshot({ clip: { x: fb.x + st.x, y: fb.y + st.y, width: st.w, height: st.h } });
    }

    for (const pl of plan) {
      const pt = Date.now();
      await tool.evaluate(toolClear);
      const v = options.includes(String(pl.pid)) ? String(pl.pid) : options[pl.n - 1];
      let from = (await fp()).pages.length;
      if ((await curPid()) !== v) await page.selectOption('#pv-page', v);
      else from = 0;
      const end = Date.now() + 15000;
      while (Date.now() < end && !(await fp()).pages.slice(from).includes(v)) await page.waitForTimeout(150);
      if (!(await fp()).pages.slice(from).includes(v)) throw new Error(`쪽 ${pl.n} 이 안 열림`);
      const f = frame();
      if (!f) throw new Error('실행 창이 없음');
      if (opt.trace) process.stderr.write(`  쪽 열림 ${((Date.now() - pt) / 1000).toFixed(1)}초
`);
      // 상태 찍기: 쪽이 저절로 넘어가는 동안 계속 찍고, 찍는 동안 화면 표지·확대가 그대로였던 장만 남김.
      //   표지(보이는 위젯·자리·글)마다 한 장 — 확대 없는 장 > 103% 로 멈춘 장 > 확대가 움직이는 장, 같으면 나중 장. 
      const seen = new Map();
      const order = [];
      let lastSig = null, stableAt = Date.now(), quietAt = null, everOn = false;
      const tEnd = Date.now() + PAGE_SEC * 1000;
      await page.waitForTimeout(200);
      while (Date.now() < tEnd) {
        const now = Date.now();
        const on = (await fp()).on;
        if (on) { quietAt = null; everOn = true; } else quietAt ??= now;
        const s1 = await f.evaluate(stateSig, { pid: v, chrome: W_CHROME.source }).catch(() => '');
        const sc1 = await f.evaluate(scaledList, { chrome: W_CHROME.source }).catch(() => []);
        if (s1 !== lastSig) { lastSig = s1; stableAt = now; }
        const buf = await shotStage(f);
        const s2 = await f.evaluate(stateSig, { pid: v, chrome: W_CHROME.source }).catch(() => '');
        const sc2 = await f.evaluate(scaledList, { chrome: W_CHROME.source }).catch(() => []);
        // 찍는 동안 확대가 조금(0.012 안) 움직였으면 두 값의 가운데를 찍힌 배율로 봄(글 잉크 상자를 되돌릴 때 ±3px 안)
        const scSame = sc1.length === sc2.length && sc1.every((z, i) => z.id === sc2[i].id && Math.abs(z.s - sc2[i].s) <= 0.012);
        if (s1 === s2 && scSame) {
          sc2.forEach((z, i) => { z.s = Math.round(((z.s + sc1[i].s) / 2) * 1000) / 1000; });
          const score = !sc2.length ? 2 : sc2.every((z) => Math.abs(z.s - 1) >= 0.028) ? 1 : 0;
          let e = seen.get(s2);
          if (!e) { e = { n: 0, score: -1 }; seen.set(s2, e); order.push(s2); }
          e.n++;
          e.last = now;
          if (score >= e.score) Object.assign(e, { score, buf, scaled: sc2, t: now - pt, dom: await f.evaluate(domBoxes, v).catch(() => ({ out: [] })) });
        }
        if (opt.trace) { const A = new Set(s1.split('|')), B = s2.split('|').filter((x) => !A.has(x)); process.stderr.write(`  t=${((now - pt) / 1000).toFixed(1)} on=${on} 표지 ${order.indexOf(s2) + 1}/${order.length} 확대 ${sc2.map((z) => z.k + '@' + z.s).join(' ')} 바뀜 ${B.slice(0, 3).join(' ').slice(0, 200)}\n`); }
        // 끝: 소리가 2초 조용하고 화면이 1.5초 그대로(낭독이 늦게 시작하는 쪽이 있어 5초는 봄)
        if (quietAt && now - quietAt >= 2000 && now - stableAt >= 1500 && now - pt >= (everOn ? 3000 : 5000)) break;
        await page.waitForTimeout(80);
      }
      const states = [];
      const keep = order;
      for (const sg of keep.slice(-MAX_STATES)) {
        const e = seen.get(sg);
        const name = `s${states.length + 1}`;
        await reg(name, e.buf);
        states.push({ name, label: `${(e.t / 1000).toFixed(1)}초 화면${e.score === 0 ? '(확대 중)' : ''}`, dom: e.dom, scaled: e.scaled });
      }
      if (!states.length) { // 한 번도 못 찍음(소리가 안 그침 등) — 지금 화면이라도
        await reg('s1', await shotStage(f));
        states.push({ name: 's1', label: `${((Date.now() - pt) / 1000).toFixed(1)}초 화면(못 가라앉음)`, dom: await f.evaluate(domBoxes, v) });
      }
      const own = states.length;
      // 끝까지 풀기 상태 그림(--states=<폴더>/<쪽>_<차례>.png + .json)
      if (opt.states && fs.existsSync(String(opt.states))) {
        const dir = String(opt.states);
        for (const fn of fs.readdirSync(dir).filter((x) => new RegExp(`^${pl.n}_\\d+\\.png$`).test(x)).sort((a, b) => parseInt(a.split('_')[1]) - parseInt(b.split('_')[1]))) {
          const name = `x${fn.replace(/\.png$/, '')}`;
          await reg(name, fs.readFileSync(path.join(dir, fn)));
          let dom = { out: [] };
          try { dom = JSON.parse(fs.readFileSync(path.join(dir, fn.replace(/\.png$/, '.json')), 'utf8')); } catch { /* 상자 없음 */ }
          states.push({ name, label: `풀기 ${fn.replace(/\.png$/, '')}`, dom, scaled: dom.scaled ?? [] });
        }
      }
      const cands = pl.frames.filter((fr) => fr.png && fs.existsSync(fr.png));
      if (!cands.length) { res.noFrame.push(pl.n); continue; }
      for (const fr of cands) await reg(`f${fr.id}`, fs.readFileSync(fr.png));
      // 짝: 상태 × 프레임 작은 그림 차이
      const q = new Map();
      for (const s of states) for (const fr of cands) q.set(`${s.name}|${fr.id}`, await tool.evaluate(toolQuick, [s.name, `f${fr.id}`]));
      // 글 목록 차이 — 우리 보이는 글(공통 부품 빼고) ↔ 프레임 글
      const figT = new Map(cands.map((fr) => [fr.id, new Set(figmaUnits(fr.f).texts.filter((t) => !F_COMMON.test(t.name)).map((t) => norm(t.t)).filter(Boolean))]));
      const ourT = (s) => (s._t ??= new Set((s.dom?.out ?? []).filter((w) => !chromeW(w) && norm(w.t)).map((w) => norm(w.t))));
      const tdiff = (s, fr) => { const A = ourT(s), B = figT.get(fr.id); if (!A.size && !(s.dom?.out ?? []).length) return 0; let n = 0; for (const x of A) if (!B.has(x) && ![...B].some((y) => y.includes(x) || x.includes(y))) n++; for (const y of B) if (!A.has(y) && ![...A].some((x) => x.includes(y) || y.includes(x))) n++; return Math.min(n, 10); };
      const qq = (s, fr) => Math.round((q.get(`${s.name}|${fr.id}`) + 0.4 * tdiff(s, fr)) * 100) / 100;
      if (opt.debug) for (const s of states) process.stderr.write(`  ${s.label} [${(s.scaled ?? []).map((z) => z.k + '@' + z.s).join(' ')}]: ${cands.map((fr) => `${fr.name.replace(/^.*?S\d\d_[^_]*_/, '')}=${q.get(`${s.name}|${fr.id}`)}+${tdiff(s, fr)}`).join(' ')} | ${[...ourT(s)].join('/').slice(0, 160)}
`);
      if (opt.debug && opt.widget) for (const s of states) { const w = (s.dom?.out ?? []).find((x) => x.k === opt.widget); process.stderr.write(`  [${s.label}] ${opt.widget} ${w ? `${w.x.toFixed(1)},${w.y.toFixed(1)} ${w.w.toFixed(1)}×${w.h.toFixed(1)} ${w.fs}px` : '없음'}
`); }
      const firstFr = cands.find((fr) => FIRST.test(fr.name)) ?? cands[0];
      const pairs = [];
      const ownStates = states.slice(0, own);
      { const s = ownStates.reduce((a, z) => (qq(z, firstFr) < qq(a, firstFr) ? z : a)); pairs.push({ s, fr: firstFr, pct: qq(s, firstFr) }); }
      const chose = new Map(); // 프레임 → 그것을 가장 가깝다고 고른 상태들
      for (const s of states) { const fr = cands.reduce((a, z) => (qq(s, z) < qq(s, a) ? z : a)); if (!chose.has(fr.id)) chose.set(fr.id, []); chose.get(fr.id).push(s); }
      for (const fr of cands) {
        if (fr === firstFr) continue;
        const ss = chose.get(fr.id) ?? [];
        const s = ss.length ? ss.reduce((a, z) => (qq(z, fr) < qq(a, fr) ? z : a)) : null;
        if (s && q.get(`${s.name}|${fr.id}`) <= MATCH) pairs.push({ s, fr, pct: qq(s, fr) });
        else res.noState.push(`${pl.n}쪽 ${fr.name}${s ? `(가장 가까운 ${s.label} ${qq(s, fr)}%)` : ''}`);
      }
      if (opt.overview) {
        const list = [...states.map((s) => ({ n: s.name, t: `우리 ${pl.n}쪽 ${s.label}` })), ...cands.map((fr) => ({ n: `f${fr.id}`, t: `${fr.name.replace(/^.*?S\d\d_/, '')}${pairs.find((p) => p.fr === fr) ? ` ↔ ${pairs.find((p) => p.fr === fr).s.label} ${pairs.find((p) => p.fr === fr).pct}%` : ' (짝 없음)'}` }))];
        fs.writeFileSync(path.join(SHOTS, `p${pl.n}_overview.png`), Buffer.from(await tool.evaluate(toolOverview, [list]), 'base64'));
      }
      const prow = { n: pl.n, fab: pl.fab, states: states.length, pairs: [], sec: 0 };
      let seq = 0;
      const inkSeen = new Set(); // ② 로 본 글(위젯|글) — ③ 에서 다시 안 봄
      for (const pr of pairs) {
        const dom = pr.s.dom?.out ?? [];
        const texts = figmaUnits(pr.fr.f).texts;
        // 글 짝 — 같은 글(빈칸 뺀) Figma TEXT 중 가까운 것
        const inkPairs = [];
        dom.forEach((w, i) => {
          if (!w.t || chromeW(w) || !norm(w.t)) return;
          let best = null;
          for (const t of texts) {
            if (norm(t.t) !== norm(w.t)) continue;
            const s = textScore({ q: w.t, x: w.x, y: w.y, w: w.w, h: w.h }, t);
            if (s < 1e8 && (!best || s < best.s)) best = { s, t };
          }
          if (!best) return;
          const t = best.t, oc = hex(w.col), fc = hex(t.col);
          if (!oc || !fc) return;
          const x0 = Math.min(w.x, t.x) - 3, y0 = Math.min(w.y, t.y) - 3, x1 = Math.max(w.x + w.w, t.x + t.w) + 3, y1 = Math.max(w.y + w.h, t.y + t.h) + 3;
          inkPairs.push({ i, region: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, oc, fc, t });
        });
        const d = await tool.evaluate(toolFull, [pr.s.name, `f${pr.fr.id}`, { R, T, CELL, CELL_MIN, inks: inkPairs.map(({ i, region, oc, fc }) => ({ i, region, oc, fc })) }]);
        prow.pairs.push({ state: pr.s.label, frame: pr.fr.name, quick: pr.pct, pct: d.pct });
        const units = figmaUnits(pr.fr.f);
        const fnodes = [...units.texts, ...units.units];
        const emit = async (box, kind, names, fnames, why, policy) => {
          const isCommon = !!policy || (names.length ? names.every((x) => x.common) : fnames.length ? fnames.every((x) => F_COMMON.test(x)) : false);
          if (policy) why = `${why} (${policy})`;
          const nm = [...new Set(names.map((x) => x.k).filter(Boolean))];
          const al = !isCommon && allowed(pl.n, nm);
          const file = path.join(SHOTS, `p${pl.n}_${++seq}.png`);
          const line = `${pl.n}쪽 ${pl.fab} [${pr.s.label} ↔ Figma ${pr.fr.name.replace(/^.*?(S\d\d_|차시정리)/, '$1')}] ${kind} (${Math.round(box.x)},${Math.round(box.y)} ${Math.round(box.w)}×${Math.round(box.h)}) 위젯 ${nm.slice(0, 4).join(',') || '없음'}${nm.length > 4 ? ` 외 ${nm.length - 4}` : ''}${fnames.length ? ` · Figma ${[...new Set(fnames)].slice(0, 3).join(',')}` : ''} — ${why}`;
          fs.writeFileSync(file, Buffer.from(await tool.evaluate(toolCrop, [pr.s.name, `f${pr.fr.id}`, box, `${pl.n}쪽 #${seq}`]), 'base64'));
          const row = { page: pl.n, fab: pl.fab, state: pr.s.label, frame: pr.fr.name, kind, box, widgets: nm, fig: [...new Set(fnames)], why, shot: file, line: `${line} → ${file}` };
          if (isCommon) res.common.push(row);
          else if (al) res.allowed.push({ ...row, by: al.l.trim() });
          else res.rows.push(row);
        };
        // ② 글 잉크 상자
        const inkHit = [];
        const inkOk = []; // 잉크 검사를 통과한 글 영역 — 그 안 픽셀 덩어리는 글꼴 그리기 잡음(Chrome 글이 Figma 보다 1~2% 넓음)
        const scaled = pr.s.scaled ?? [];
        // 낭독 짝 103% 가 걸린 위젯(또는 그 위 감싸개) — 그 상자 가운데를 기준으로 배율을 되돌림(확대 기준점은 늘 가운데)
        const scaleOf = (w) => scaled.filter((z) => z.x <= w.x + 2 && z.y <= w.y + 2 && z.x + z.w >= w.x + w.w - 2 && z.y + z.h >= w.y + w.h - 2).sort((a, z) => a.w * a.h - z.w * z.h)[0];
        for (const ik of d.inks) {
          const p = inkPairs.find((x) => x.i === ik.i);
          if (!ik.ours || !ik.fig) continue;
          const w = dom[ik.i];
          const sz = scaleOf(w);
          if (sz) { const cx = sz.x + sz.w / 2, cy = sz.y + sz.h / 2, o = ik.ours; ik.ours = { x: Math.round(cx + (o.x - cx) / sz.s), y: Math.round(cy + (o.y - cy) / sz.s), w: Math.round(o.w / sz.s), h: Math.round(o.h / sz.s) }; }
          const why = inkWhy(ik.ours, ik.fig);
          if (opt.inkdbg) process.stderr.write(`  잉크 ${w.k} 「${w.t.slice(0, 10)}」 우리 ${JSON.stringify(ik.ours)} Figma ${JSON.stringify(ik.fig)} 색 ${w.col}/${p.t.col} → ${why.join(' · ') || '같음'}
`);
          const ubox = { x: Math.min(ik.ours.x, ik.fig.x) - 3, y: Math.min(ik.ours.y, ik.fig.y) - 3, w: Math.max(ik.ours.x + ik.ours.w, ik.fig.x + ik.fig.w) - Math.min(ik.ours.x, ik.fig.x) + 6, h: Math.max(ik.ours.y + ik.ours.h, ik.fig.y + ik.fig.h) - Math.min(ik.ours.y, ik.fig.y) + 6 };
          inkSeen.add(`${w.k}|${norm(w.t)}`);
          if (!why.length) { inkOk.push(ubox); continue; }
          const box = { x: Math.min(ik.ours.x, ik.fig.x), y: Math.min(ik.ours.y, ik.fig.y), w: Math.max(ik.ours.x + ik.ours.w, ik.fig.x + ik.fig.w) - Math.min(ik.ours.x, ik.fig.x), h: Math.max(ik.ours.y + ik.ours.h, ik.fig.y + ik.fig.h) - Math.min(ik.ours.y, ik.fig.y) };
          inkHit.push(box);
          await emit(box, '글', [{ k: w.k, common: chromeW(w) }], [p.t.name], `${why.join(' · ')} 「${w.t.replace(/\s+/g, ' ').slice(0, 24)}」 (우리 ${w.fs ?? '?'}px · Figma ${p.t.fs ?? '?'}px${sz ? ` · 찍을 때 ${sz.s}배 — 되돌려 잼` : ''})`);
        }
        // ① 픽셀 덩어리
        for (const b of d.blobs.filter((x) => x.n >= BLOB_MIN).sort((a, z) => z.n - a.n)) {
          if (inkHit.some((h) => inter(h, b) >= 0.6 * b.w * b.h)) continue; // 글 줄이 이미 말함
          if (inkOk.some((h) => inter(h, b) >= 0.8 * b.w * b.h)) { prow.fontNoise = (prow.fontNoise ?? 0) + 1; continue; } // 글꼴 그리기 잡음
          const area = b.w * b.h;
          const ws = dom.filter((w) => { const i = inter(w, b); return i > 0 && (i >= 0.3 * area || i >= 0.5 * w.w * w.h); }).sort((a, z) => a.w * a.h - z.w * z.h);
          const fn = fnodes.filter((u) => { const i = inter(u, b); return i > 0 && (i >= 0.3 * area || i >= 0.5 * u.w * u.h); }).sort((a, z) => a.w * a.h - z.w * z.h).map((u) => u.name);
          const kind = b.ours > 2 * b.fig ? '우리에만 있음' : b.fig > 2 * b.ours ? 'Figma 에만 있음' : '모양 다름';
          // 찍을 때 103% 였던 위젯 안 덩어리 = 공통 연출(낭독 짝 103%) — 그 위젯의 글 자리·크기는 위 글 잉크 줄이 배율을 되돌려 봄
          const inScaled = scaled.some((z) => inter(z, { x: b.x - 4, y: b.y - 4, w: b.w + 8, h: b.h + 8 }) >= 0.5 * area);
          // Figma 공통 노드(손가락 어포던스·공통 팝업)가 덮는 곳 — 우리 손가락은 낭독·시간에 따라 나타나고 사라짐(공통 연출 손가락)
          const figCommon = fnodes.some((u) => F_COMMON.test(u.name) && /finger|affordance|popup/i.test(u.name) && inter(u, b) >= 0.5 * area);
          await emit(b, '픽셀', ws.map((w) => ({ k: w.k, common: chromeW(w) })), fn, `${kind} ${b.n}점`, inScaled ? '낭독 짝 103% — 공통 연출' : figCommon ? 'Figma 손가락·공통 팝업 자리 — 공통 부품 몫' : '');
        }
      }
      // ③ 같은 글 다른 프레임: 짝 프레임이 없는 상태(학습1 끝 화면 등)도 무리 안 같은 글 Figma TEXT 와 글자 높이·캡션↔글 틈을 견줌
      {
        const cross = [];
        const short = (n) => n.replace(/^.*?(S\d\d_|차시정리)/, '$1');
        const groupTexts = cands.flatMap((fr) => figmaUnits(fr.f).texts.filter((t) => !F_COMMON.test(t.name) && norm(t.t)).map((t) => ({ t, fr })));
        const figInkCache = new Map();
        const figInk = async (g) => {
          const key = `${g.fr.id}|${g.t.id}`;
          if (!figInkCache.has(key)) figInkCache.set(key, (await tool.evaluate(toolInks, [`f${g.fr.id}`, [{ region: { x: g.t.x - 3, y: g.t.y - 3, w: g.t.w + 6, h: g.t.h + 6 }, col: hex(g.t.col) }]]))[0]);
          return figInkCache.get(key);
        };
        const reported = new Set();
        for (const st of states) {
          const scaledS = st.scaled ?? [];
          const scaleOfS = (w) => scaledS.filter((z) => z.x <= w.x + 2 && z.y <= w.y + 2 && z.x + z.w >= w.x + w.w - 2 && z.y + z.h >= w.y + w.h - 2).sort((a, z) => a.w * a.h - z.w * z.h)[0];
          const ws = (st.dom?.out ?? []).filter((w) => w.t && !chromeW(w) && norm(w.t) && hex(w.col));
          const jobs = [];
          for (const w of ws) {
            const cand = groupTexts.filter((g) => norm(g.t.t) === norm(w.t) && hex(g.t.col));
            if (cand.length) jobs.push({ w, cand });
          }
          if (!jobs.length) continue;
          const ourInk = await tool.evaluate(toolInks, [st.name, jobs.map((j) => ({ region: { x: j.w.x - 3, y: j.w.y - 3, w: j.w.w + 6, h: j.w.h + 6 }, col: hex(j.w.col) }))]);
          for (let i = 0; i < jobs.length; i++) {
            let o = ourInk[i];
            if (!o) continue;
            const sz = scaleOfS(jobs[i].w);
            if (sz) { const cx = sz.x + sz.w / 2, cy = sz.y + sz.h / 2; o = { x: Math.round(cx + (o.x - cx) / sz.s), y: Math.round(cy + (o.y - cy) / sz.s), w: Math.round(o.w / sz.s), h: Math.round(o.h / sz.s) }; }
            jobs[i].o = o;
            jobs[i].figInk = [];
            for (const g of jobs[i].cand) { const fi = await figInk(g); if (fi) jobs[i].figInk.push({ ...g, fi }); }
          }
          // 글자 높이: 같은 글 Figma 어느 것과도 2px 넘게 다르면(② 로 본 글은 뺌)
          for (const j of jobs) {
            if (!j.o || !j.figInk?.length || inkSeen.has(`${j.w.k}|${norm(j.w.t)}`) || reported.has(`h|${j.w.k}`)) continue;
            const best = j.figInk.reduce((a, z) => (Math.abs(z.fi.h - j.o.h) < Math.abs(a.fi.h - j.o.h) ? z : a));
            if (Math.abs(best.fi.h - j.o.h) < INK_H) continue;
            reported.add(`h|${j.w.k}`);
            cross.push({ st, fr: best.fr, box: j.o, fbox: best.fi, names: [j.w.k], fn: [best.t.name], why: `글자 높이 우리 ${j.o.h} · Figma ${best.fi.h}px(같은 글 「${j.w.t.slice(0, 16)}」 — Figma ${short(best.fr.name)}, 우리 ${j.w.fs ?? '?'}px · Figma ${best.t.fs ?? '?'}px)` });
          }
          // 캡션↔글 틈: 우리 한 줄 위 이웃 두 글 ↔ 같은 프레임 안 같은 두 글
          const near = (a, b) => Math.abs(a.y + a.h / 2 - (b.y + b.h / 2)) < 0.6 * Math.max(a.h, b.h) && b.x - (a.x + a.w) >= -2 && b.x - (a.x + a.w) <= 80;
          for (const A of jobs) for (const B of jobs) {
            if (A === B || !A.o || !B.o || !near(A.o, B.o) || reported.has(`p|${A.w.k}|${B.w.k}`)) continue;
            let hit = null, seenPair = false;
            for (const a of A.figInk ?? []) for (const b of B.figInk ?? []) {
              if (a.fr !== b.fr || !near(a.fi, b.fi)) continue;
              seenPair = true;
              const gapO = B.o.x - (A.o.x + A.o.w), gapF = b.fi.x - (a.fi.x + a.fi.w);
              const vO = B.o.y + B.o.h / 2 - (A.o.y + A.o.h / 2), vF = b.fi.y + b.fi.h / 2 - (a.fi.y + a.fi.h / 2);
              const bad = Math.abs(gapO - gapF) >= INK_XY || Math.abs(vO - vF) >= 3;
              if (!bad) { hit = null; break; }
              hit ??= { a, b, gapO, gapF, vO, vF };
            }
            if (!seenPair) continue;
            reported.add(`p|${A.w.k}|${B.w.k}`);
            if (!hit) continue;
            const { a, b, gapO, gapF, vO, vF } = hit;
            const bx = { x: Math.min(A.o.x, B.o.x), y: Math.min(A.o.y, B.o.y), w: Math.max(A.o.x + A.o.w, B.o.x + B.o.w) - Math.min(A.o.x, B.o.x), h: Math.max(A.o.y + A.o.h, B.o.y + B.o.h) - Math.min(A.o.y, B.o.y) };
            const fb = { x: Math.min(a.fi.x, b.fi.x), y: Math.min(a.fi.y, b.fi.y), w: Math.max(a.fi.x + a.fi.w, b.fi.x + b.fi.w) - Math.min(a.fi.x, b.fi.x), h: Math.max(a.fi.y + a.fi.h, b.fi.y + b.fi.h) - Math.min(a.fi.y, b.fi.y) };
            cross.push({ st, fr: a.fr, box: bx, fbox: fb, names: [A.w.k, B.w.k], fn: [a.t.name, b.t.name], why: `「${A.w.t.slice(0, 8)}」↔「${B.w.t.slice(0, 12)}」 틈 우리 ${Math.round(gapO)} · Figma ${Math.round(gapF)}px, 세로 어긋남 우리 ${Math.round(vO)} · Figma ${Math.round(vF)}px (Figma ${short(a.fr.name)})` });
          }
        }
        for (const c of cross) {
          const nm = c.names;
          const al = allowed(pl.n, nm);
          const file = path.join(SHOTS, `p${pl.n}_${++seq}.png`);
          fs.writeFileSync(file, Buffer.from(await tool.evaluate(toolCrop2, [c.st.name, `f${c.fr.id}`, c.box, c.fbox, `${pl.n}쪽 #${seq}`]), 'base64'));
          const line = `${pl.n}쪽 ${pl.fab} [${c.st.label} ↔ 같은 글 다른 프레임] 글 (${Math.round(c.box.x)},${Math.round(c.box.y)} ${Math.round(c.box.w)}×${Math.round(c.box.h)}) 위젯 ${nm.join(',')} · Figma ${c.fn.join(',')} — ${c.why}`;
          const row = { page: pl.n, fab: pl.fab, state: c.st.label, frame: c.fr.name, kind: '글(다른 프레임)', box: c.box, widgets: nm, fig: c.fn, why: c.why, shot: file, line: `${line} → ${file}` };
          if (al) res.allowed.push({ ...row, by: al.l.trim() }); else res.rows.push(row);
        }
      }
      prow.sec = Math.round((Date.now() - pt) / 100) / 10;
      res.pages.push(prow);
      if (opt.progress) process.stderr.write(`${pl.n}쪽 상태 ${states.length} · ${prow.pairs.map((x) => `${x.state}↔${x.frame.replace(/^.*?(S\d\d_|차시정리)/, '$1')} ${x.pct}%`).join(' / ')} ${prow.sec}초\n`);
    }
  } catch (e) {
    await browser?.close().catch(() => {});
    die(String(e?.message ?? e).split('\n')[0]);
  }
  await browser?.close().catch(() => {});
}
res.sec = Math.round((Date.now() - t0) / 100) / 10;
res.summary = `화면 대 Figma 픽셀 대조 쪽 ${res.pages.length}(견준 프레임 ${res.pages.reduce((a, p) => a + p.pairs.length, 0)}) · 차시 몫 ${res.rows.length}${res.allowed.length ? ` · 허락됨 ${res.allowed.length}` : ''} · 공통 몫 ${res.common.length}${res.noState.length ? ` · 상태 못 만든 프레임 ${res.noState.length}` : ''}${res.noFrame.length ? ` · Figma 그림 없는 쪽 ${res.noFrame.join(',')}(node checks/design-render.mjs ${course})` : ''} · ${res.sec}초 (${fg.file}) · 그림 ${SHOTS}`;
if (opt.json) console.log(JSON.stringify(res));
else {
  console.log(`${res.rows.length ? '' : '✓ '}${course} ${res.summary}`);
  for (const r of res.rows) console.log(`  ✗ ${r.line}`);
  if (opt.all) {
    for (const r of res.allowed) console.log(`  ✓(허락) ${r.line}`);
    for (const r of res.common) console.log(`  ·(공통) ${r.line}`);
    for (const l of res.noState) console.log(`  …(상태 못 만듦) ${l}`);
    for (const p of res.pages) console.log(`  ${p.n}쪽 상태 ${p.states} · ${p.pairs.map((x) => `${x.state} ↔ ${x.frame} ${x.pct}%`).join(' / ')} ${p.sec}초`);
  }
}
process.exit(res.rows.length ? 1 : 0);
