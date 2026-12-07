// 원본: 사내 저장소 remake_site/server/scripts/ops/figma-layout-audit.mjs (공개본에 맞게 줄임)
// 차시 화면 ↔ Figma 어긋남 찾기 — 읽기·목록만, 고치지 않음 (생긴 까닭: 검수에서 「자리표가 Figma 와 다름」이 여러 건 되돌아옴)
//   Figma API 를 부르지 않는다. 공개본에서는 samples/courses/<ID>/design/<쪽>.json(Figma 프레임을 흉내 낸 노드 목록)을 Figma 프레임 대신 읽는다.
//     design json 은 노드 자리·크기·글·글자 크기·줄 수만 적으므로, 바탕·테두리·글 색은 같은 이름 위젯의 종류에서 빌린다(design-render.mjs 의 LOOK — 디자인 PNG 를 그릴 때와 같은 값).
//   우리 쪽은 samples/courses/<ID>/course.json 의 위젯(자리·크기·글·글자 크기). 실행 화면 꾸밈은 runtime/stage.html 과 같은 LOOK 으로 본다.
//
//   node checks/figma-layout-audit.mjs <차시ID…> [--list=<ID 목록 파일>] [--page=<쪽>] [--top=10] [--json=<출력>] [--quiet] [--courses=samples/courses]
//     (인자 없이는 돌지 않음. 서버가 필요 없음)
//
//   쪽 ↔ Figma 짝: n번째 쪽(course.json pages 차례) = 화면 프레임 이름의 Snn(design/<n>.json 하나가 프레임 하나).
//     번호가 밀렸으면 글 겹침이 가장 많은 Snn 으로(이때 「짝 밀림」 표시).
//   뽑는 것(점수 높은 차례, 차시당 --top 건):
//     1 덩어리   Figma 한 덩어리(그룹·프레임·인스턴스 안에 맞닿은 칸 4개 이상 = 표·판·자리 띠)인데 우리는 조각 위젯 4개 이상(사각형·글)으로 그린 곳
//               — 그 자리를 덮는 그림 위젯(덩어리 넓이 70% 이상)이 있으면 그림으로 넣은 것으로 보고 뺌(그 위 가림 칸·숫자 글은 괜찮음)
//               (design json 노드에 children 이 있으면 그룹으로 봄 — 샘플은 평평해서 덩어리 후보가 없음)
//     1b 그림    Figma 벡터 조각 6개 이상 그림(아이콘·삽화 아님 — 그림 위젯이 덮지 않음)인데 우리는 도형 위젯 3개 이상으로 그린 곳
//     2 자리     보이는 위젯 자리·크기가 Figma 와 4px 넘게 다름(글은 시작점·세로 가운데·글자 크기), 색(채움·선)·선 두께·모서리 다름
//               — 위젯마다 그 쪽 상태 프레임 전부 중 가장 잘 맞는 노드와 비교(상태마다 다른 것은 안 나옴)
//     3 짝없음   Figma 보이는 노드에 짝 위젯이 없음(같은 노드가 여러 상태 프레임에 있으면 한 번) / 처음 보이는 우리 위젯에 Figma 짝이 없음
//               — 숨김 위젯(hidden — 힌트 상자 등)은 「우리만」으로 세지 않음
//   빼는 것: 공통 몫(GNB·이전다음·잠금 알럿·소리 등 W_CHROME, Figma cnt_finger·cnt_popup), 문항 엔진 Q_ 위젯의 2·3(--quiz 면 넣음), 화면 밖·소리·투명 누름 칸, Figma 머리띠·배경·주석(빨강).
//   끝 코드: 0(건이 있어도 — 목록만), 실행 실패 2.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOOK } from './design-render.mjs';

// 다른 점검기가 짝 짓기(쪽 ↔ Snn 프레임·글 위젯 ↔ Figma TEXT)를 빌려 씀(wrap-check·text-mark-check·fig-pixel-check) — 그때는 아래 차시 돌리기를 하지 않는다
const MAIN = !!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const argv = MAIN ? process.argv.slice(2) : [];
const opt = Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => { const [k, ...v] = a.slice(2).split('='); return [k, v.length ? v.join('=') : true]; }));
// 차시 폴더 — 부른 점검기의 --courses= 도 같이 따름(점검기 CLI 약속이 같음)
const COURSES = path.resolve(ROOT, (process.argv.find((a) => a.startsWith('--courses=')) || '').slice(10) || 'samples/courses');
const ID_RE = /^[A-Z0-9]+-[A-Z]{2}-d+$/;
let IDS = argv.filter((a) => !a.startsWith('--')).map((s) => s.toUpperCase());
if (opt.list) IDS.push(...fs.readFileSync(String(opt.list), 'utf8').split(/s+/).filter((s) => ID_RE.test(s)));
IDS = [...new Set(IDS)];
if (MAIN && !IDS.length) { console.error('사용: node checks/figma-layout-audit.mjs <차시ID…> [--list=<파일>] [--page=<쪽>] [--top=10] [--json=<출력>] [--courses=samples/courses]'); process.exit(2); }
const TOP = Number(opt.top ?? 10);
const KINDS = opt.kinds ? String(opt.kinds).split(',') : null; // --kinds=4,5 = 그 종류만 보임
const PX = 4;

// ── 공통 ──
const round = (v) => Math.round(v);
const area = (b) => Math.max(0, b.w) * Math.max(0, b.h);
const inter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const iou = (a, b) => { const i = inter(a, b); return i / (area(a) + area(b) - i || 1); };
const inside = (a, b, pad = 4) => inter(a, { x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad }) >= 0.9 * area(a);
const norm = (t) => String(t ?? '').replace(/[\[\]\s​]/g, '');
const boxS = (b) => `${round(b.x)},${round(b.y)} ${round(b.w)}x${round(b.h)}`;
/** 색 → '#RRGGBB' (+ 'aNN' 투명도 < 1), 투명은 '' */
function colorKey(v) {
  if (v == null || v === '' || v === 'transparent' || v === 'none') return '';
  const s = String(v).trim();
  let m = s.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (m) { const a = m[2] ? parseInt(m[2], 16) / 255 : 1; return a < 0.02 ? '' : '#' + m[1].toUpperCase() + (a < 0.99 ? '@' + a.toFixed(2) : ''); }
  m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) return '#' + m[1].split('').map((c) => c + c).join('').toUpperCase();
  m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (m) { const a = m[4] == null ? 1 : Number(m[4]); if (a < 0.02) return ''; const h = (x) => Math.round(Number(x)).toString(16).padStart(2, '0'); return ('#' + h(m[1]) + h(m[2]) + h(m[3])).toUpperCase() + (a < 0.99 ? '@' + a.toFixed(2) : ''); }
  return s.toUpperCase();
}
const rgbOf = (k) => k ? [1, 3, 5].map((i) => parseInt(k.slice(i, i + 2), 16)) : null;
const colorFar = (a, b) => { if (!a || !b) return !!a !== !!b; const x = rgbOf(a), y = rgbOf(b); return Math.max(...x.map((v, i) => Math.abs(v - y[i]))) > 12; };

// ── Figma ──
function figmaHex(paints) {
  const f = (paints ?? []).find((x) => x.visible !== false && x.type === 'SOLID');
  if (!f) return '';
  const c = f.color, a = (f.opacity ?? 1) * (c.a ?? 1);
  if (a < 0.02) return '';
  const h = (v) => Math.round(v * 255).toString(16).padStart(2, '0');
  return ('#' + h(c.r) + h(c.g) + h(c.b)).toUpperCase() + (a < 0.99 ? '@' + a.toFixed(2) : '');
}
const hasImageFill = (n) => (n.fills ?? []).some((f) => f.visible !== false && f.type === 'IMAGE');
const ANNO = /^#(FF1D1D|CC1F1F|FF0000)/;
const F_CHROME = /^(back$|bg_|bg$|top_|cnt_step_|cnt_inning|cnt_instruction|stepd_btn|question_text|header_title|cnt_lock|tag\/)/;
/** Figma 공통 몫 노드(손가락 어포던스·공통 팝업 틀) — 짝없음으로 세지 않음(안의 글은 셈) */
const F_COMMON = /^(cnt_finger|.*affordance|cnt_popup|popup_dim|dim$)/i;
const SHAPES = new Set(['RECTANGLE', 'ELLIPSE', 'VECTOR', 'LINE', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON', 'REGULAR_POLYGON']);
const CONTAINERS = new Set(['GROUP', 'FRAME', 'INSTANCE', 'COMPONENT', 'COMPONENT_SET', 'SECTION']);

// ── design json → Figma 꼴 노드(공개본용으로 새로 씀 — 원본은 받아 둔 Figma 스냅숏을 바로 읽음) ──
//   design/<n>.json 하나 = 1920×1080 FRAME 「Snn」. 노드 { name, type: TEXT|RECT, x, y, w, h, text, fontSize, lines[, children] }.
//   바탕·테두리가 있는 꾸밈(단추·그림·카드·칸)이면 Figma 처럼 사각형 + 글 두 노드로 편다(그림 꾸밈은 그림 채움). 아래 figmaUnits 는 원본 그대로 이 꼴을 읽는다.
const figColor = (hex) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); return m ? { r: parseInt(m[1].slice(0, 2), 16) / 255, g: parseInt(m[1].slice(2, 4), 16) / 255, b: parseInt(m[1].slice(4, 6), 16) / 255, a: 1 } : null; };
const solid = (hex) => (figColor(hex) ? [{ type: 'SOLID', color: figColor(hex) }] : []);
/** 노드 이름 → 꾸밈(같은 이름 위젯의 종류) — 위젯이 없으면 글은 글 꾸밈, 사각형은 맨 바탕 */
function lookOf(page, node) {
  const w = (page?.widgets ?? []).find((x) => x.id === node.name);
  return LOOK[w?.type] ?? (node.type === 'TEXT' ? LOOK.text : LOOK.rect);
}
function designNodes(nodes, page, fid) {
  const out = [];
  for (const n of nodes ?? []) {
    const L = lookOf(page, n);
    const box = { x: n.x, y: n.y, width: n.w, height: n.h };
    const id = `${fid}/${n.name}`;
    if (n.children?.length) { out.push({ id, name: n.name, type: 'GROUP', absoluteBoundingBox: box, children: designNodes(n.children, page, fid) }); continue; }
    if (n.type === 'RECT' || L.fill || L.stroke) {
      out.push({ id: n.type === 'TEXT' ? `${id}/box` : id, name: n.name, type: 'RECTANGLE', absoluteBoundingBox: box,
        fills: L.img ? [{ type: 'IMAGE' }] : solid(L.fill), strokes: solid(L.stroke), strokeWeight: L.sw ?? 0,
        // 실행기 테두리는 상자 안쪽(border-box)이라 상자 끝이 곧 위젯 끝 — 가운데 선으로 두어 상자끼리 바로 맞댐
        strokeAlign: 'CENTER', cornerRadius: L.r ?? 0 });
    }
    if (n.type === 'TEXT') {
      const fs_ = n.fontSize ?? 36;
      out.push({ id, name: n.name, type: 'TEXT', absoluteBoundingBox: box, characters: String(n.text ?? ''), fills: solid(L.color ?? LOOK.text.color), lines: n.lines,
        style: { fontSize: fs_, fontWeight: L.bold ? 700 : 400, fontFamily: '', textAlignHorizontal: L.align ?? 'CENTER', textAlignVertical: 'CENTER', lineHeightPx: fs_ * 1.25, textAutoResize: 'NONE' } });
    }
  }
  return out;
}
/** 차시 design 폴더 → { file, snap: { pages: { design: { children: [FRAME…] } } } } — 없으면 null */
function loadFigma(cid) {
  const dir = path.join(COURSES, cid, 'design');
  if (!fs.existsSync(dir)) return null;
  let course = null;
  try { course = JSON.parse(fs.readFileSync(path.join(COURSES, cid, 'course.json'), 'utf8')); } catch { /* 꾸밈은 기본값 */ }
  const frames = [];
  for (const f of fs.readdirSync(dir).filter((x) => /^\d+\.json$/.test(x)).sort((a, b) => parseInt(a) - parseInt(b))) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const no = parseInt(f);
    const fid = 'S' + String(no).padStart(2, '0');
    const page = (course?.pages ?? []).find((p) => p.no === no);
    frames.push({ id: fid, name: fid, type: 'FRAME', png: path.join(dir, `${no}.png`), absoluteBoundingBox: { x: 0, y: 0, width: j.frame?.w ?? 1920, height: j.frame?.h ?? 1080 }, children: designNodes(j.nodes, page, fid) });
  }
  return frames.length ? { file: 'design/*.json', snap: { pages: { design: { children: frames } } } } : null;
}
/** 화면 프레임(1920×1080) — { id, name, key(S번호|'차시정리'), node } */
function screenFrames(snap) {
  const out = [];
  const walk = (n) => {
    const b = n.absoluteBoundingBox;
    if (n.type === 'FRAME' && b && round(b.width) === 1920 && round(b.height) === 1080) {
      const m = String(n.name).match(/S(\d\d)/);
      out.push({ id: n.id, name: n.name, key: /차시정리/.test(n.name) ? '차시정리' : m ? 'S' + m[1] : '?', node: n });
      return;
    }
    for (const c of n.children ?? []) walk(c);
  };
  for (const p of Object.values(snap.pages ?? {})) walk(p);
  return out;
}
/** 프레임 → 비교 단위: texts·units(보이는 도형·인스턴스·그림)·blocks(덩어리 후보) */
function figmaUnits(frame) {
  const F0 = frame.node.absoluteBoundingBox;
  const rel = (b) => ({ x: b.x - F0.x, y: b.y - F0.y, w: b.width, h: b.height });
  // 화면(1920×1080) 밖으로 나간 부분은 잘라서 — 잘린 그림(그림 채움 사각형 327,-33 등)이 우리 잘린 그림과 맞게
  const clip = (b) => { const x = Math.max(0, b.x), y = Math.max(0, b.y); return { x, y, w: Math.min(1920, b.x + b.w) - x, h: Math.min(1080, b.y + b.h) - y }; };
  const texts = [], units = [], containers = [];
  let ord = 0; // 그리는 차례(앞 차례 = 아래) — 겹침 순서(5) 비교
  const walk = (n, parentC, inInst) => {
    if (n.visible === false || (n.opacity ?? 1) < 0.05) return;
    const o = ++ord;
    const fill = figmaHex(n.fills), stroke = figmaHex(n.strokes);
    if (ANNO.test(fill) || ANNO.test(stroke)) return;
    if (/^\d+px$/.test(n.name ?? '')) return;
    if (!n.absoluteBoundingBox) return;
    const b0 = rel(n.absoluteBoundingBox);
    if (b0.x + b0.w <= 0 || b0.y + b0.h <= 0 || b0.x >= 1920 || b0.y >= 1080) return; // 프레임 밖(잘림)
    const b = clip(b0);
    const big = b.w >= 1900 && b.h >= 1000;
    const rb = n.absoluteRenderBounds ? clip(rel(n.absoluteRenderBounds)) : null;
    const base = { id: n.id, name: n.name ?? '', type: n.type, ...b, rb, parent: parentC, ord: o };
    if (n.type === 'TEXT') {
      const s = n.style ?? {};
      if (!inInst || true) texts.push({ ...base, t: n.characters ?? '', fs: s.fontSize, fw: s.fontWeight, ff: s.fontFamily ?? '', al: s.textAlignHorizontal ?? 'LEFT', av: s.textAlignVertical, hug: s.textAutoResize === 'WIDTH_AND_HEIGHT', col: fill, lh: s.lineHeightPx, ar: s.textAutoResize ?? 'NONE', fh: b0.h, frh: n.absoluteRenderBounds ? n.absoluteRenderBounds.height : null, lines: n.lines });
      return;
    }
    const img = hasImageFill(n);
    if (!inInst && !big && (SHAPES.has(n.type) || img || n.type === 'INSTANCE') && (fill || stroke || img || n.type === 'INSTANCE'))
      units.push({ ...base, fill, stroke, sw: stroke ? n.strokeWeight ?? 0 : 0, sa: n.strokeAlign, r: n.cornerRadius ?? (n.rectangleCornerRadii ? Math.max(...n.rectangleCornerRadii) : 0), img });
    if (CONTAINERS.has(n.type) && !big) containers.push({ ...base, node: n, fill, stroke, group: true });
    const me = CONTAINERS.has(n.type) && !big ? n.id : parentC;
    for (const c of n.children ?? []) walk(c, me, inInst || n.type === 'INSTANCE');
  };
  for (const c of frame.node.children ?? []) {
    if (F_CHROME.test(c.name ?? '')) continue;
    walk(c, null, false);
  }
  // 덩어리: 안에 맞닿은 칸 4개 이상
  const blocks = [];
  for (const c of containers) {
    const cells = [], vec = [];
    const seen = new Set();
    const walkC = (n, d, inInst) => {
      if (n.visible === false || (n.opacity ?? 1) < 0.05 || !n.absoluteBoundingBox) return;
      if (d > 0) {
        const b = rel(n.absoluteBoundingBox);
        const key = `${round(b.x)},${round(b.y)},${round(b.w)},${round(b.h)}`;
        const cellish = (n.type === 'RECTANGLE' || ((n.type === 'INSTANCE' || n.type === 'FRAME') && (figmaHex(n.fills) || figmaHex(n.strokes)))) && b.w >= 20 && b.h >= 20;
        if (cellish && !seen.has(key) && (figmaHex(n.fills) || figmaHex(n.strokes) || n.type === 'INSTANCE')) { seen.add(key); cells.push(b); }
        // 벡터 그림 — 인스턴스(아이콘·단추) 안 벡터는 세지 않음
        if (!inInst && ['VECTOR', 'ELLIPSE', 'LINE', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON', 'REGULAR_POLYGON'].includes(n.type)) vec.push(b);
      }
      for (const ch of n.children ?? []) walkC(ch, d + 1, inInst || (d > 0 && n.type === 'INSTANCE'));
    };
    walkC(c.node, 0, false);
    const touch = (a, b) => {
      const ov = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
      const h = (Math.abs(a.x + a.w - b.x) <= 3 || Math.abs(b.x + b.w - a.x) <= 3) && ov(a.y, a.y + a.h, b.y, b.y + b.h) >= 0.5 * Math.min(a.h, b.h);
      const v = (Math.abs(a.y + a.h - b.y) <= 3 || Math.abs(b.y + b.h - a.y) <= 3) && ov(a.x, a.x + a.w, b.x, b.x + b.w) >= 0.5 * Math.min(a.w, b.w);
      return h || v;
    };
    const grid = cells.filter((a, i) => cells.some((b, j) => i !== j && touch(a, b)));
    if (grid.length >= 4 || vec.length >= 6) blocks.push({ id: c.id, name: c.name, type: c.type, x: c.x, y: c.y, w: c.w, h: c.h, parent: c.parent, grid: grid.length, cells: grid, vec: vec.length });
  }
  // 가장 좁은 덩어리만 — 안쪽 덩어리가 칸 80% 이상을 가지면 바깥은 뺌
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const ancestorsOf = (b) => { const a = []; for (let p = b.parent; p; ) { const pb = byId.get(p); if (pb) a.push(pb); const pc = containers.find((c) => c.id === p); p = pc?.parent ?? null; } return a; };
  const drop = new Set();
  for (const b of blocks) for (const a of ancestorsOf(b)) {
    if (a.grid >= 4 && b.grid >= 0.8 * a.grid) drop.add(a.id);
    if (a.grid < 4 && a.vec >= 6 && b.vec >= 0.8 * a.vec) drop.add(a.id);
  }
  return { texts, units, groups: containers.filter((c) => c.type !== 'INSTANCE').map(({ node, ...c }) => c), blocks: blocks.filter((b) => !drop.has(b.id)), containers };
}

// ── 우리 문서(course.json) ──
const W_CHROME = /^(GNB_|NAV_|PAGE_DOT|AFFORDANCE|QBAR_|POPUP_|HINT_|TAB_|LOCK_|INNING_|K_|NOTE_|SFX_|V_)/;
/** 문항 엔진 위젯 — 보기 수·보기 칸 규칙으로 실행 때 자리·글자 크기를 다시 놓는다(문서 값 ≠ 화면 — 문서 40px 보기 글이 실행 때 100px 이 된 일이 있음).
 *  자리·짝없음(2·3)에서 뺌, --quiz 면 넣음 */
const W_QUIZ = /^Q_/;
const QUIZ = !!opt.quiz;
/** 조각 도형으로 셀 위젯 종류(덩어리 1·1b) */
const SHAPE_W = /^(rect|drop|text|button)$/;
/** 실행 때 그리는 선(선 잇기·도형 선 긋기 — LNW_·G_LN_·OL_·LN_·L_n) — 1b 조각·우리만에서 뺌 */
const W_LINE = /(^|_)(LNW?|LN\d*|G\d?_LN|OL|LINE)(_|\d|$)|^L_\d/i;
/** Figma 선 노드(line_정답·line_드래그중 등) — 짝없음에서 뺌 */
const F_LINE = /(^|[_\s/])line([_\s(]|$)|^line/i;
/** 끌기 그림자·고스트 복사본(숨김) — 실행 때 옮겨져 엉뚱한 같은 글과 짝지어짐 */
const W_GHOST = /^(GH_|GHOST_)/;
/** 숨김 위젯 ↔ Figma 노드 이름이 비슷한지 — 같은 낱말이나 같은 무리 낱말 */
const SYN = [['bg', 'box', 'back', 'card', 'panel', 'frame', 'board'], ['hl', 'highlight', 'hi'], ['h', 'hdr', 'head', 'header', 'th'], ['c', 'cell', 'td'], ['btn', 'button'], ['t', 'text', 'txt', 'label', 'title', 'caption'], ['img', 'image', 'pic', 'photo'], ['sl', 'slot', 'blank', 'q'], ['opt', 'option', 'select', 'choice'], ['bub', 'bubble', 'talk', 'speech'], ['spk', 'speaker', 'sound']];
function nameSim(k, name) {
  const a = String(k).toLowerCase().split(/[^a-z]+/).filter(Boolean), b = String(name).toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (a.some((x) => x.length >= 3 && b.includes(x))) return true;
  return SYN.some((g) => a.some((x) => g.includes(x)) && b.some((y) => g.includes(y)));
}
/** 글 폭 어림(공개본용으로 새로 씀 — 원본은 빌드와 같은 글꼴 낱자 폭 표): 한글·한자 1em, 영숫자 0.56em, 빈칸 0.28em, 부호 0.34em, 굵게 4% 넓게. 여러 줄이면 가장 긴 줄 */
function textWidth(s, fs, bold) {
  const one = (line) => [...line].reduce((t, c) => t + (/[ᄀ-ᇿ㄰-㆏가-힯一-鿿]/.test(c) ? 1 : /[A-Za-z0-9]/.test(c) ? 0.56 : /\s/.test(c) ? 0.28 : 0.34), 0);
  return Math.max(0, ...String(s ?? '').split('\n').map(one)) * fs * (bold ? 1.04 : 1);
}
/** course.json 쪽 차례 — [[pid, 쪽]] (pid = 쪽 번호 글, 실행기 courseFile 과 같음) */
function pagesInOrder(doc) {
  return [...(doc.pages ?? [])].sort((a, b) => a.no - b.no).map((p) => [String(p.no), p]);
}
/** 쪽 위젯 → 비교 단위(원본 빌드 문서 위젯과 같은 칸). 꾸밈(바탕·테두리·글 색)은 실행기와 같은 LOOK */
function widgets(page) {
  const W = [];
  W.pressList = []; // 누름 위젯 — 덩어리 칸 수와 대 봄
  W.containers = []; // 묶음 상자 — 실행기에 없음(Figma 짝없음 후보를 줄이던 자리)
  (page.widgets ?? []).forEach((o, i) => {
    const L = LOOK[o.type] ?? LOOK.rect;
    if (o.type === 'sound') return;
    const { x, y, w, h } = o;
    if (w <= 6 && h <= 6) return; // 타이머 등
    if (x + w <= 0 || y + h <= 0 || x >= 1920 || y >= 1080) return; // 화면 밖
    if (w >= 1900 && h >= 1000) return; // 배경·딤
    const q = typeof o.text === 'string' ? o.text : '';
    const fill = colorKey(L.fill), stroke = Number(L.sw) > 0 ? colorKey(L.stroke) : '';
    const img = !!L.img;
    const visibleBits = img || fill || stroke || norm(q);
    const pr = o.type === 'button' && !W_CHROME.test(o.id);
    if (pr) W.pressList.push({ id: o.id, k: o.id, x, y, w, h });
    if (!visibleBits) return; // 투명 누름 칸
    W.push({ id: o.id, k: o.id, wgt: o.type, x, y, w, h, q, ff: '', lsp: 0, fwx: L.bold ? 700 : 0, z: i + (o.type === 'drag' ? 5000 : 0), fs: Number(o.font) || 36, bold: !!L.bold, al: L.align === 'LEFT' ? 'left' : L.align === 'RIGHT' ? 'right' : 'center', T: 0, col: colorKey(L.color), fill, stroke, sw: Number(L.sw) || 0, rad: L.r ?? 0, img, hid: !!o.hidden, chrome: W_CHROME.test(o.id), press: pr, styled: false, placed: false });
  });
  return W;
}

// ── 차시 문서 ──
/** samples/courses/<ID>/course.json — 원본은 로컬 서버에서 빌드 문서를 받음 */
async function builtDoc(cid) {
  const f = path.join(COURSES, cid, 'course.json');
  if (!fs.existsSync(f)) return { err: `course.json 없음 — ${f}` };
  return { doc: JSON.parse(fs.readFileSync(f, 'utf8')), src: f };
}

// ── 한 쪽 비교 ──
function textScore(w, t) {
  const nq = norm(w.q), nt = norm(t.t);
  if (!nq || !nt) return 1e9;
  const lo = Math.min(nq.length, nt.length), hi = Math.max(nq.length, nt.length);
  const same = nq === nt ? 0 : lo >= 3 && lo / hi >= 0.4 && (nq.includes(nt) || nt.includes(nq)) ? 200 : 1e9;
  const d = Math.hypot(w.x + w.w / 2 - (t.x + t.w / 2), w.y + w.h / 2 - (t.y + t.h / 2));
  // 짧은 글(숫자 한두 자)은 가까운 것만 — 먼 같은 숫자를 짝으로 잡지 않게
  if (d > (Math.min(nq.length, nt.length) <= 2 ? 120 : 400)) return 1e9;
  return same + d;
}
function textDiff(w, t) {
  const pad = typeof w.T === 'number' ? w.T : typeof w.T === 'string' ? (w.T.split(/\s+/).map(parseFloat)[3] ?? parseFloat(w.T)) || 0 : 0;
  // 글 시작점 = 글자가 실제로 시작하는 x — 상자 정렬이 서로 달라도(Figma 왼쪽 정렬 고정 폭 ↔ 우리 가운데 정렬 넓은 상자) 같은 것끼리 대 봄.
  //   글 폭은 textWidth 로 어림, 상자보다 넓으면 상자 폭(줄 바꿈). 우리 정렬이 없으면 기본(center)
  const wal = w.al ?? 'center';
  const fsz = w.fs ?? t.fs ?? 30;
  const twf = Math.min(t.w, textWidth(t.t, t.fs ?? fsz, (t.fw ?? 400) >= 600));
  const twu = Math.min(Math.max(0, w.w - 2 * pad), textWidth(w.q, fsz, w.bold || (t.fw ?? 400) >= 600));
  const fx = t.al === 'CENTER' ? t.x + (t.w - twf) / 2 : t.al === 'RIGHT' ? t.x + t.w - twf : t.x;
  const ux = wal === 'center' ? w.x + (w.w - twu) / 2 : wal === 'right' ? w.x + w.w - pad - twu : w.x + pad;
  const dx = ux - fx, dcy = w.y + w.h / 2 - (t.y + t.h / 2), dfs = (w.fs ?? t.fs) - t.fs;
  const f = [];
  if (Math.abs(dx) > PX) f.push(`글 시작 ${dx > 0 ? '+' : ''}${round(dx)}`);
  if (Math.abs(dcy) > PX) f.push(`세로 가운데 ${dcy > 0 ? '+' : ''}${round(dcy)}`);
  if (Math.abs(dfs) >= 1) f.push(`글자 ${round(t.fs * 10) / 10}→우리 ${w.fs}`);
  if (t.col && w.col && colorFar(t.col, w.col)) f.push(`글색 ${t.col}/${w.col}`);
  return { f, dx, dcy, mag: Math.max(Math.abs(dx), Math.abs(dcy)) + Math.abs(dfs) * 4 };
}
function boxDiff(w, u) {
  const fsw = u.sw || 0, off = w.img ? 0 : fsw ? (u.sa === 'INSIDE' ? fsw / 2 : u.sa === 'OUTSIDE' ? -fsw / 2 : 0) : (w.sw ?? 0) / 2;
  const dOf = (b) => [w.x - b.x - off, w.y - b.y - off, w.w - b.w + 2 * off, w.h - b.h + 2 * off];
  // 그림 위젯은 Figma 보이는 테두리(그림자·효과 포함 absoluteRenderBounds)와도 대 보아 작은 쪽
  let d = dOf(u);
  if (w.img && u.rb) { const d2 = dOf(u.rb); if (Math.max(...d2.map(Math.abs)) < Math.max(...d.map(Math.abs))) d = d2; }
  const f = [];
  const mag = Math.max(...d.map(Math.abs));
  if (mag > PX) f.push(`Δ ${d.map((v) => round(v)).join(',')}`);
  if (!w.img && !u.img && !u.group && u.type !== 'INSTANCE') {
    if (colorFar(u.fill, w.fill)) f.push(`채움 ${u.fill || '없음'}/${w.fill || '없음'}`);
    if (colorFar(u.stroke, w.stroke)) f.push(`선 ${u.stroke || '없음'}/${w.stroke || '없음'}`);
    else if (u.stroke && w.stroke && Math.abs(fsw - w.sw) > 0.5) f.push(`선 두께 ${fsw}/${w.sw}`);
    const wr = Number(w.rad) || 0, ur = Number(u.r) || 0;
    if (u.type === 'RECTANGLE' && Math.abs(wr - ur) > 2) f.push(`모서리 ${ur}/${wr}`);
  }
  return { f, mag, d };
}

/** 공통 틀 쪽(쪽 이름이 「공통」으로 시작) — 자리·짝없음은 공통 몫이라 1(덩어리)만. 샘플에는 없음 */
const COMMON_FAB = /^공통/;
function auditPage(W, frames, pageN, fab) {
  const items = [];
  const commonFab = COMMON_FAB.test(fab);
  const fu = frames.map((fr) => ({ fr, ...figmaUnits(fr) }));
  const imgs = W.filter((w) => w.img && !w.chrome);
  // 공통 힌트·팝업 그림은 Figma 힌트·팝업 프레임에서만 덮개로 침(그 밖에서는 숨은 창 그림이 화면 표를 덮은 것으로 잘못 봄)
  const imgsPop = W.filter((w) => w.img && /^(HINT_|POPUP_)/.test(w.k));
  // 그림 위에 얹힌 칸(가림 칸·숫자) — 그림의 일부로 본다
  const onImage = (w) => !w.img && imgs.some((m) => area(m) >= 2 * area(w) && inside(w, m, 2));
  // 1 덩어리
  const seenB = new Set();
  for (const { fr, blocks } of fu) for (const b of blocks) {
    const key = `${round(b.x / 4)},${round(b.y / 4)},${round(b.w / 4)},${round(b.h / 4)}`;
    if (seenB.has(key)) continue;
    const pop = /힌트|팝업|popup/i.test(fr.name);
    // 그림 한 장이 덮거나, 칸마다 Figma 칸 그림을 놓아 그림들이 합쳐 덮으면(칸 그림) 그림으로 넣은 것
    const cov = [...imgs, ...(pop ? imgsPop : [])];
    const covered = cov.some((m) => inter(m, b) >= 0.7 * area(b)) || cov.filter((m) => inside(m, b, 6)).reduce((t, m) => t + inter(m, b), 0) >= 0.7 * area(b);
    if (covered) { seenB.add(key); continue; }
    const isGrid = b.grid >= 4;
    const pieces = W.filter((w) => !w.img && !w.chrome && SHAPE_W.test(w.wgt) && inside(w, b, 6) && area(w) < 0.9 * area(b) && (isGrid || !W_LINE.test(w.k)));
    // 누르는 칸이 맞닿아 늘어선 것(글자판·선지) — 칸마다 누름 위젯이 있어야 해서 위젯으로 둠: 누름 위젯이 칸 수만큼이면 뺌
    //   단 누름 위젯과 겹치지 않는 조각(표 머리 띠처럼 누르지 않는 칸)이 3개 이상 남으면 코드로 그린 표로 봄(자리 표 — 숫자 칸만 누름)
    const pr = W.pressList.filter((w) => inside(w, b, 6) && area(w) < 0.9 * area(b));
    const loose = pieces.filter((w) => !w.press && !pr.some((p) => iou(w, p) >= 0.5 || inside(w, p, 4) || inside(p, w, 4))).length;
    if ((isGrid ? pr.length >= b.grid : pr.length >= 4 && pr.length >= 0.5 * pieces.length) && loose < 3) { seenB.add(key); continue; }
    if (isGrid ? pieces.length < 4 : pieces.length < 3) continue;
    // 표: 조각 3개 이상이 Figma 칸과 같은 자리(IoU 0.5)여야 — 다른 상태의 위젯이 그 자리에 겹친 것만으로는 아님
    if (isGrid && pieces.filter((w) => b.cells.some((c) => iou(w, c) >= 0.5)).length < 3) continue;
    seenB.add(key);
    const vis = pieces.filter((p) => !p.hid).length;
    items.push({ kind: isGrid ? '1 덩어리' : '1b 그림', score: (isGrid ? 100 : 60) + Math.min(60, pieces.length * (isGrid ? 4 : 2)) + (vis ? 10 : 0), page: pageN, fab, widget: pieces.slice(0, 6).map((p) => p.k || p.id.slice(-6)).join(',') + (pieces.length > 6 ? ` 외 ${pieces.length - 6}` : ''), node: b.id, nodeName: b.name, frame: fr.name,
      msg: `Figma ${b.type} ${boxS(b)} ${isGrid ? `맞닿은 칸 ${b.grid}` : `벡터 ${b.vec}`} = 한 덩어리, 우리 조각 ${pieces.length}개(보임 ${vis})로 그림 — 그림 위젯 없음` });
  }
  // 2 자리 — 위젯마다 모든 상태 프레임 중 가장 잘 맞는 노드
  const matchedF = new Map(); // frame id → Set(node id)
  for (const { fr } of fu) matchedF.set(fr.id, new Set());
  const ourOnly = [];
  if (commonFab) return items;
  const mark = (best, list) => {
    // 짝 표시: 같은 이름·자리의 노드는 모든 상태 프레임에서 짝 있음으로
    for (const { fr, texts, units, groups } of fu) for (const n of list === 'T' ? texts : [...units, ...groups]) if (n.name === best.n.name && Math.abs(n.x - best.n.x) < 2 && Math.abs(n.y - best.n.y) < 2) matchedF.get(fr.id).add(n.id);
    matchedF.get(best.fr.id).add(best.n.id);
  };
  // 첫 화면 상태 프레임(아무것도 안 누른 상태) — 이름에 기본·첫진입·최초진입·onLoad 꼴, 없으면 그 Snn 의 첫 프레임
  const FIRST = /기본|첫\s?진입|최초\s?진입|처음|onload/i;
  const firstIds = new Set(fu.filter(({ fr }) => FIRST.test(fr.name)).map(({ fr }) => fr.id));
  if (!firstIds.size && fu.length) firstIds.add(fu[0].fr.id);
  const STYLE_F = /^(글색|채움|선 |선 두께|모서리)/;
  for (const w of W) {
    const need = w.hid ? 0.6 : 0.5;
    const cT = [], cU = []; // 프레임마다 가장 잘 맞는 짝
    for (const { fr, texts, units, groups } of fu) {
      let bT = null, bU = null;
      if (norm(w.q) && !w.img) for (const t of texts) { const s = textScore(w, t); if (s < 1e8 && (!bT || s < bT.s)) bT = { s, fr, n: t }; }
      // 글만 있는 위젯(채움·선 없음)은 상자 짝을 찾지 않음. 그림 위젯은 그룹·프레임과도 짝
      if (w.img || w.fill || w.stroke) for (const u of w.img ? [...units, ...groups] : units) {
        const v = iou(w, u) - (!!w.img === !!(u.img || u.group || u.type === 'INSTANCE') ? 0 : 0.05);
        if (v < (u.group ? Math.max(need, 0.7) : need)) continue;
        // 숨김 위젯은 이름이 비슷하거나 거의 같은 자리(IoU 0.85)이거나 채움·선 색이 같을 때만 짝
        if (w.hid && !(v >= 0.85 || nameSim(w.k, u.name) || (!w.img && (u.fill || u.stroke) && !colorFar(u.fill, w.fill) && !colorFar(u.stroke, w.stroke)))) continue;
        if (!bU || v > bU.v) bU = { v, fr, n: u };
      }
      if (bT) cT.push(bT);
      if (bU) cU.push(bU);
      // 그림 위젯 하나가 Figma 여러 노드를 덮는 경우(삽화·아이콘 그룹)
      if (w.img) { for (const u of units) if (inside(u, w, 4)) matchedF.get(fr.id).add(u.id); for (const t of texts) if (inside(t, w, 4)) matchedF.get(fr.id).add(t.id); }
    }
    const quizSkip = !QUIZ && W_QUIZ.test(w.k);
    if (!cT.length && !cU.length) { if (!w.hid && !w.chrome && !onImage(w) && !quizSkip) ourOnly.push(w); continue; }
    const gT = cT.length ? cT.reduce((a, b) => (b.s < a.s ? b : a)) : null;
    const gU = cU.length ? cU.reduce((a, b) => (b.v > a.v ? b : a)) : null;
    if (gT) mark(gT, 'T');
    if (gU) mark(gU, 'U');
    w.mT = gT;
    w.mU = gU;
    if (w.chrome || onImage(w) || quizSkip) continue;
    // 끌기 그림자·고스트·같은 글 복사본(숨김) — 자리 비교 안 함
    if (W_GHOST.test(w.k) || (w.hid && norm(w.q).length >= 2 && W.some((o) => o !== w && norm(o.q) === norm(w.q)))) continue;
    // 4 서체: 글이 같은 Figma 글과 글꼴 이름·굵기(보통 <450 · 중간 <650 · 굵게)·여러 줄 줄 높이(우리 = 글자 크기 × 1.25 + 줄 간격, ±2px)
    if (gT && !w.hid && norm(w.q) === norm(gT.n.t)) {
      const t = gT.n;
      const f8 = [];
      const fam = (x) => String(x || '').toLowerCase().replace(/\s+/g, '');
      if (t.ff && w.ff && fam(t.ff) !== fam(w.ff)) f8.push(`글꼴 ${t.ff}/${w.ff}`);
      const wcls = (v) => (v >= 650 ? '굵게' : v >= 450 ? '중간' : '보통');
      const ow = w.fwx || (w.bold ? 700 : 400);
      if (t.fw && wcls(t.fw) !== wcls(ow)) f8.push(`굵기 ${t.fw}/${ow}`);
      const multi = String(t.t).includes('\n') || (t.lh && t.frh && t.frh >= 1.6 * t.lh); // 그려진 높이로 여러 줄(글 칸 높이는 고정 칸이면 한 줄이어도 큼)
      if (multi && t.lh && w.fs) {
        const ours = w.fs * 1.25 + w.lsp; // 실행기 줄 높이 1.25(runtime/stage.html — 원본 실행기는 1.3)
        if (Math.abs(ours - t.lh) > 2) f8.push(`줄 높이 ${round(t.lh)}/${round(ours)}`);
      }
      if (f8.length) items.push({ kind: '4 서체', score: 20 + f8.length * 5, page: pageN, fab, widget: w.k || w.id.slice(-6), node: t.id, nodeName: t.name, frame: gT.fr.name, msg: `글 「${norm(t.t).slice(0, 14)}」 ${t.fs}px — ${f8.join(' · ')}` });
    }
    for (const [cands, text] of [[cT, true], [cU, false]]) {
      if (!cands.length) continue;
      const ds = cands.map((c) => ({ c, d: text ? textDiff(w, c.n) : boxDiff(w, c.n) }));
      // 자리: 첫 화면 짝과. 상태마다 Figma 자리가 조금씩(4~50px) 달라지는 것(고른 탭이 밀림 등)은 가장 잘 맞는 상태와.
      //   크게(50px 넘게) 옮겨지는 것(끌기·놓기 카드)은 첫 화면 자리만. 첫 화면에 없으면(숨김·나중에 나옴) 가장 잘 맞는 상태와
      const xs = cands.map((c) => c.n.x), ys = cands.map((c) => c.n.y);
      const move = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      const first = ds.filter((x) => firstIds.has(x.c.fr.id));
      const minOf = (arr) => arr.reduce((a, b) => (b.d.mag < a.d.mag ? b : a));
      const pick = first.length && (move > 50 || move <= 4) ? minOf(first) : minOf(ds);
      // 색·모서리: 위젯이 상태로 바뀌는 것(Figma 같은 노드가 상태 프레임마다 색이 다름·누름 위젯·숨김)은 어느 상태와든 같으면 뺌, 아니면 고른 짝과
      const colKey = (n) => (text ? n.col : `${n.fill}|${n.stroke}`);
      const vary = new Set(cands.map((c) => colKey(c.n))).size > 1 || w.press || w.hid;
      const styleOf = (x) => x.d.f.filter((f) => STYLE_F.test(f));
      let style = w.styled ? [] : styleOf(pick);
      if (vary && style.length && ds.some((x) => !styleOf(x).length)) style = [];
      const posOff = w.placed || (!firstIds.has(pick.c.fr.id) && /드래그|drag|끄는|놓는|이동\s?중/i.test(pick.c.fr.name));
      const f = [...pick.d.f.filter((x) => !STYLE_F.test(x) && (!posOff || /^글자 /.test(x))), ...style];
      if (!f.length) continue;
      const best = pick.c, d = pick.d;
      // 그림 틀 상자(그림보다 사방 같은 만큼 큰 테두리 상자) ↔ Figma 그림 노드 — 틀이라 뺌
      if (!text && !w.img && (best.n.img || /^(img|image)/i.test(best.n.name)) && d.d && Math.abs(d.d[0] - d.d[1]) <= 2 && Math.abs(d.d[2] + 2 * d.d[0]) <= 3 && Math.abs(d.d[3] + 2 * d.d[1]) <= 3) continue;
      items.push({ kind: '2 자리', mag: d.mag, hid: w.hid, dx: d.dx, dcy: d.dcy, score: Math.min(50, d.mag) + (f.some((x) => /채움|선|모서리/.test(x)) ? 15 : f.some((x) => /글색/.test(x)) ? 8 : 0) + (w.hid ? 0 : 5), page: pageN, fab, widget: (w.k || w.id.slice(-6)) + (w.hid ? '(숨김)' : ''), node: best.n.id, nodeName: best.n.name, frame: best.fr.name,
        msg: `${text ? '글' : '상자'} F ${boxS(best.n)}${text ? ` ${best.n.fs}px ${best.n.al?.[0] ?? ''}` : ''} / 우리 ${boxS(w)} — ${f.join(' · ')}` });
    }
  }
  // 5 겹침 순서: 보이는 두 위젯이 겹치고(작은 쪽 20% 이상) 같은 상태 프레임의 짝 노드도 겹치는데
  //   위·아래가 Figma 그리는 차례(뒤 노드가 위)와 우리 겹침 순서(zIndex)가 반대면 알림
  {
    const zs = W.filter((w) => !w.hid && !w.chrome && !onImage(w) && !(!QUIZ && W_QUIZ.test(w.k)) && !W_GHOST.test(w.k) && (w.mU || w.mT));
    for (let a = 0; a < zs.length; a++) for (let b = a + 1; b < zs.length; b++) {
      const A = zs[a], B = zs[b];
      if (A.z === B.z) continue;
      const ia = inter(A, B);
      if (ia < 400 || ia < 0.2 * Math.min(area(A), area(B))) continue;
      let hit = null;
      for (const mA of [A.mU, A.mT]) for (const mB of [B.mU, B.mT]) {
        if (hit || !mA || !mB || mA.fr.id !== mB.fr.id || mA.n.id === mB.n.id || inter(mA.n, mB.n) <= 0) continue;
        if ((mA.n.ord > mB.n.ord) !== (A.z > B.z)) hit = { mA, mB };
      }
      if (!hit) continue;
      const [top, low] = hit.mA.n.ord > hit.mB.n.ord ? [A, B] : [B, A];
      if (!low.img && !low.fill) continue; // 우리 위에 올라온 쪽이 글·선뿐이면 가리지 않아 보이는 차이가 없음
      items.push({ kind: '5 겹침 순서', score: 25, page: pageN, fab, widget: `${top.k || top.id.slice(-6)}>${low.k || low.id.slice(-6)}`, node: (top === A ? hit.mA : hit.mB).n.id, nodeName: (top === A ? hit.mA : hit.mB).n.name, frame: hit.mA.fr.name,
        msg: `Figma 는 ${top.k} 가 ${low.k} 위인데 우리는 아래(겹침 ${boxS({ x: Math.max(A.x, B.x), y: Math.max(A.y, B.y), w: Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x), h: Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y) })}) — course.json 에서 ${top.k} 를 ${low.k} 뒤에 둠` });
    }
  }
  // 3 짝없음 — Figma 쪽(같은 노드는 한 번, 부모 그룹이 통째로 없으면 부모 하나로)
  const seenN = new Set();
  for (const { fr, texts, units } of fu) {
    const got = matchedF.get(fr.id);
    for (const n of [...units, ...texts]) {
      if (got.has(n.id)) continue;
      if (n.w * n.h < 400) continue; // 아주 작은 조각
      if (n.type !== 'TEXT' && F_COMMON.test(n.name)) continue;
      if (n.type !== 'TEXT' && (F_LINE.test(n.name) || n.type === 'LINE')) continue; // 실행 때 그리는 선
      if (n.type !== 'TEXT' && W.containers.some((c) => iou(c, n) >= 0.6)) continue; // 우리 묶음 상자가 짝
      // 문항 엔진 위젯 자리(실행 때 다시 놓임)에 걸친 노드는 넘김
      if (!QUIZ && W.some((w) => W_QUIZ.test(w.k) && inter(w, n) >= 0.5 * area(n))) continue;
      // 다른 상태 프레임에서 같은 이름·자리 노드가 짝이 있으면 넘김
      const k = `${n.name}|${round(n.x / 4)},${round(n.y / 4)}`;
      if (seenN.has(k)) continue;
      seenN.add(k);
      // 우리 위젯이 그 자리를 덮으면(그림 하나가 여러 노드) 넘김
      if (W.some((w) => w.img && (inside(n, w, 4) || (n.img && inside(w, n, 4) && area(w) >= 0.3 * area(n))))) continue;
      if (n.type === 'TEXT' && W.some((w) => norm(w.q) && norm(w.q).includes(norm(n.t)))) continue;
      items.push({ kind: '3 Figma만', score: 10 + Math.min(25, Math.sqrt(n.w * n.h) / 20), page: pageN, fab, widget: '-', node: n.id, nodeName: n.name, frame: fr.name, msg: `${n.type} ${boxS(n)}${n.t ? ` 「${n.t.replace(/\n/g, '⏎').slice(0, 20)}」` : ''} 짝 위젯 없음` });
    }
  }
  for (const w of ourOnly.filter((w) => !W_LINE.test(w.k))) items.push({ kind: '3 우리만', score: 8 + Math.min(20, Math.sqrt(area(w)) / 20), page: pageN, fab, widget: w.k || w.id.slice(-6), node: '-', nodeName: '-', frame: '-', msg: `${w.wgt} ${boxS(w)}${w.q ? ` 「${w.q.replace(/\n/g, '⏎').slice(0, 20)}」` : ''} Figma 짝 없음` });
  // 같은 위젯·노드 겹침 정리(덩어리 안 조각의 자리 건은 덩어리로 갈음)
  const blockAreas = items.filter((i) => i.kind.startsWith('1'));
  let out = items.filter((i) => !(i.kind === '2 자리' && blockAreas.some((b) => b.widget.split(',').includes(i.widget.replace('(숨김)', '')))));
  // 한 노드에 여러 위젯이 짝이면 가장 가까운 하나만(같은 노드·같은 종류 글/상자)
  const best = new Map();
  for (const i of out) if (i.kind === '2 자리') { const k = i.node + '|' + i.msg.slice(0, 2); const b = best.get(k); if (!b || i.mag < b.mag) best.set(k, i); }
  out = out.filter((i) => i.kind !== '2 자리' || best.get(i.node + '|' + i.msg.slice(0, 2)) === i);
  // 가 = 숫자로 분명한 것(코드로 그린 덩어리, 보이는 위젯의 글 정렬·글자 크기·글색·채움·선·모서리), 나 = 그림으로 봐야 아는 것(상자 자리만·숨김·짝없음·1b)
  //   글 시작은 10px 이상, 세로 가운데는 8px 이상일 때만 가
  const strong = (i) => {
    const fl = i.msg.split(' — ').pop().split(' · ');
    return fl.some((x) => /^(글자 |글색|채움|선 |선 두께|모서리)/.test(x) || (/^글 시작/.test(x) && Math.abs(i.dx ?? 0) >= 10) || (/^세로 가운데/.test(x) && Math.abs(i.dcy ?? 0) >= 8));
  };
  for (const i of out) i.cls = i.kind === '1 덩어리' || (i.kind === '2 자리' && !i.hid && strong(i)) ? '가' : '나';
  // 4 서체·5 겹침 순서는 숫자만 다른 같은 꼴(NS_0~9·W_1~6_TEXT)을 한 줄로 — 「같은 꼴 n」
  const pat = new Map();
  out = out.filter((i) => {
    if (!/^[45] /.test(i.kind)) return true;
    const k = `${i.kind}|${i.widget.replace(/\d+/g, '#')}|${i.msg.split(' — ').pop().replace(/\d+/g, '#')}`;
    const h = pat.get(k);
    if (!h) return pat.set(k, i), true;
    h.same = (h.same ?? 1) + 1;
    return false;
  });
  for (const i of pat.values()) if (i.same) i.msg += ` (같은 꼴 ${i.same})`;
  return out;
}

/** 쪽 ↔ Figma 화면 프레임 짝 — 쪽마다 { n, i(쪽 차례 0부터), pid, page, fab, W(widgets), want, key(Snn|'차시정리'|null), shift, fr(상태 프레임들), textHit } */
function pageFrames(snap, doc) {
  const frames = screenFrames(snap);
  const groups = new Map();
  for (const f of frames) { if (!groups.has(f.key)) groups.set(f.key, []); groups.get(f.key).push(f); }
  const groupTexts = new Map([...groups].map(([k, fs_]) => [k, new Set(fs_.flatMap((f) => figmaUnits(f).texts.map((t) => norm(t.t))).filter(Boolean))]));
  const pages = pagesInOrder(doc);
  const out = [];
  for (let i = 0; i < pages.length; i++) {
    const n = i + 1;
    const [pid, page] = pages[i];
    const fab = page.title ?? '';
    const W = widgets(page);
    const want = 'S' + String(n).padStart(2, '0');
    // 글 겹침으로 짝 확인
    // 글 겹침 — 두 글자 이하·여러 화면(3곳 이상)에 나오는 흔한 글은 세지 않음(같은 문항 틀이 여러 쪽이면 다 한 화면으로 몰림)
    const ourT = [...new Set(W.filter((w) => !w.chrome && norm(w.q).length >= 3).map((w) => norm(w.q)))].filter((t) => [...groupTexts.values()].filter((g) => g.has(t)).length <= 2);
    const ov = (k) => ourT.filter((t) => groupTexts.get(k)?.has(t)).length;
    let key = groups.has(want) ? want : null;
    let shift = false;
    const base = key ? ov(key) : -1;
    for (const k of groups.keys()) if (k !== want && ov(k) >= Math.max(base, 0) + 2 && ov(k) >= 1.5 * Math.max(base, 1)) { if (!key || ov(k) > ov(key)) { key = k; shift = true; } }
    out.push({ n, i, pid, page, fab, W, want, key, shift, fr: key ? groups.get(key) : [], textHit: key ? `${ov(key)}/${ourT.length}` : '' });
  }
  return out;
}
export { loadFigma, screenFrames, figmaUnits, pagesInOrder, widgets, builtDoc, pageFrames, textScore, norm, W_CHROME, W_QUIZ };

// ── 차시 ──
async function auditCourse(cid) {
  const res = { id: cid, items: [], pages: [] };
  const fg = loadFigma(cid);
  if (!fg) return { ...res, err: 'design 폴더 없음(samples/courses/<ID>/design/<쪽>.json)' };
  res.figma = fg.file;
  const bd = await builtDoc(cid);
  if (bd.err) return { ...res, err: bd.err };
  for (const p of pageFrames(fg.snap, bd.doc)) {
    if (opt.page && Number(opt.page) !== p.n) continue;
    const { n, fab, W, key, shift, fr } = p;
    if (!key) { res.pages.push({ n, fab, frames: 0, note: `Figma ${p.want} 프레임 없음` }); continue; }
    res.pages.push({ n, fab, key, shift, frames: fr.length, textHit: p.textHit });
    for (const it of auditPage(W, fr, n, fab)) res.items.push({ ...it, ...(shift ? { shift: key } : {}) });
  }
  // 같은 쪽 이름(같은 틀)을 여러 쪽이 쓰면 같은 건은 한 번만 셈 — 처음 쪽에 남기고 나머지 쪽 번호는 also
  {
    const seen = new Map();
    res.items = res.items.filter((i) => {
      const k = [i.kind, i.fab, i.widget, i.nodeName, i.msg.split(' — ').pop()].join('|');
      const h = seen.get(k);
      if (h) { (h.also ??= []).push(i.page); return false; }
      seen.set(k, i);
      return true;
    });
  }
  res.items.sort((a, b) => b.score - a.score);
  res.count = res.items.reduce((m, i) => ((m[i.kind] = (m[i.kind] ?? 0) + 1), m), {});
  return res;
}

const all = [];
for (const cid of MAIN ? IDS : []) {
  let r;
  try { r = await auditCourse(cid); } catch (e) { r = { id: cid, err: String(e?.stack ?? e).split('\n').slice(0, 3).join(' | ') }; }
  all.push(r);
  const cnt = r.count ? Object.entries(r.count).map(([k, v]) => `${k} ${v}`).join(' · ') : '';
  // 줄 머리: 실행 실패 ✗ · 건 있음 ⚠(목록만 — 멈추지 않음) · 건 없음 ✓
  console.log(`${r.err ? '✗' : r.items.length ? '⚠' : '✓'} ${cid} Figma 어긋남 ${r.err ? '실행 실패 — ' + r.err : cnt || '건 없음'}${r.pages ? ` (쪽 ${r.pages.length})` : ''}`);
  if (r.err || opt.quiet) continue;
  const shifted = r.pages.filter((p) => p.shift || p.note);
  for (const p of shifted) console.log(`  쪽 ${p.n} ${p.fab}: ${p.note ?? `짝 밀림 → ${p.key}`}`);
  for (const it of r.items.filter((i) => !KINDS || KINDS.some((k) => i.kind.startsWith(k))).slice(0, TOP)) console.log(`  ⚠ (${it.cls}) [${it.kind}] ${round(it.score)} 쪽${it.page} ${it.fab}${it.also ? `(+쪽${it.also.join(',')})` : ''} | ${it.widget} | ${it.node} ${it.nodeName.slice(0, 24)} | ${it.msg}`);
}
if (MAIN && opt.json) { fs.writeFileSync(String(opt.json), JSON.stringify(all.map((r) => ({ ...r, items: r.items })), null, 1)); console.log(`표: ${opt.json}`); }
if (MAIN) process.exit(all.some((r) => r.err) ? 2 : 0);
