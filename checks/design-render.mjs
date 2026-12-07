// 공개본용으로 새로 씀
// 디자인 그림 만들기 — samples/courses/<ID>/design/<쪽>.json(Figma 프레임을 흉내 낸 노드 목록)을 그려 design/<쪽>.png(1920×1080)로 남긴다.
//   이 PNG 가 화면 대 Figma 픽셀 대조(fig-pixel-check)의 「Figma 프레임 1x 그림」 역할을 한다(원본은 Figma 이미지 API 로 받음).
//   design json 은 자리·크기·글·글자 크기·줄 수만 적으므로, 바탕·테두리·글 색은 같은 이름 위젯의 종류(course.json)에서 빌린다 — 아래 LOOK.
//   LOOK 은 runtime/stage.html 의 꾸밈과 같게 맞춰 둔 디자인 쪽 사본이다(실행기 꾸밈이 바뀌면 픽셀 대조가 잡도록 일부러 따로 둠).
//   그리는 조건은 픽셀 대조가 실행 화면을 찍는 조건과 같게: 창 1600×900 · 기기 배율 1.2 · 무대 1920×1080 을 scale(1600/1920) 로 줄임 → 찍으면 1920×1080.
//
//   node checks/design-render.mjs <차시ID…> [--pages=1,2] [--courses=samples/courses]
//   끝 코드: 0 = 다 그림, 2 = 실행 실패. design json 이 바뀌면 다시 돌려 PNG 를 같이 고친다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

/** 위젯 종류 → 꾸밈(채움·선·선 두께·모서리·글 색·글 정렬·점선·그림) */
export const LOOK = {
  text: { color: '#222222', align: 'LEFT' },
  button: { fill: '#FFFFFF', stroke: '#C9D2DE', sw: 3, r: 24, color: '#222222', align: 'CENTER' },
  image: { fill: '#E3ECD9', stroke: '#B9C9A6', sw: 2, r: 16, color: '#5A6B48', align: 'CENTER', img: true },
  drop: { fill: '#F3F6FA', stroke: '#9FB0C4', sw: 3, r: 16, dash: true },
  drag: { fill: '#FFF3C4', stroke: '#E2C25A', sw: 3, r: 18, color: '#222222', align: 'CENTER' },
  rect: { fill: '#E8ECF1' },
};
const STAGE_BG = '#fbfaf6';
const FONT = '"Malgun Gothic", "Apple SD Gothic Neo", sans-serif';

const MAIN = !!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (MAIN) {
  const ROOT = path.resolve(import.meta.dirname, '..');
  const argv = process.argv.slice(2);
  const opt = Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => { const i = a.indexOf('='); return i < 0 ? [a.slice(2), true] : [a.slice(2, i), a.slice(i + 1)]; }));
  const ids = argv.filter((a) => !a.startsWith('--')).map((s) => s.toUpperCase());
  const die = (m) => { console.log(`✗ 디자인 그림 실행 실패 — ${m}`); process.exit(2); };
  if (!ids.length || !ids.every((s) => /^[A-Z0-9]+-[A-Z]{2}-\d+$/.test(s))) die('차시ID 가 필요합니다 (예 DEMO-KO-001)');
  const COURSES = path.resolve(ROOT, String(opt.courses || 'samples/courses'));
  const only = opt.pages ? String(opt.pages).split(',').map(Number).filter(Boolean) : null;

  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  /** 노드 하나 → div(실행기 위젯과 같은 꼴: 바깥 flex 상자 + 안 span) */
  function nodeHtml(n, widgetsByName) {
    if (n.children?.length) return n.children.map((c) => nodeHtml(c, widgetsByName)).join('');
    const w = widgetsByName[n.name];
    const L = LOOK[w?.type] ?? (n.type === 'TEXT' ? LOOK.text : LOOK.rect);
    const css = [`left:${n.x}px`, `top:${n.y}px`, `width:${n.w}px`, `height:${n.h}px`, `font-size:${n.fontSize ?? 36}px`,
      `justify-content:${L.align === 'LEFT' ? 'flex-start' : L.align === 'RIGHT' ? 'flex-end' : 'center'}`, `text-align:${(L.align ?? 'CENTER').toLowerCase()}`,
      `color:${L.color ?? LOOK.text.color}`, L.fill ? `background:${L.fill}` : '', L.sw ? `border:${L.sw}px ${L.dash ? 'dashed' : 'solid'} ${L.stroke}` : '', L.r ? `border-radius:${L.r}px` : '', L.bold ? 'font-weight:700' : ''].filter(Boolean).join(';');
    return `<div class="n" style="${css}">${n.type === 'TEXT' ? `<span>${esc(n.text)}</span>` : ''}</div>`;
  }
  function pageHtml(design, widgets) {
    const byName = Object.fromEntries((widgets ?? []).map((w) => [w.id, w]));
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;overflow:hidden;background:#0f1418;font-family:${FONT}}
#stage{position:absolute;left:0;top:0;width:${design.frame?.w ?? 1920}px;height:${design.frame?.h ?? 1080}px;transform-origin:0 0;transform:scale(${1600 / 1920});background:${STAGE_BG};overflow:hidden}
.n{position:absolute;box-sizing:border-box;display:flex;align-items:center;line-height:1.25;user-select:none}
</style></head><body><div id="stage">${(design.nodes ?? []).map((n) => nodeHtml(n, byName)).join('')}</div></body></html>`;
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
  let browser;
  try { browser = await chromium.launch({ channel: 'chrome' }); } catch { browser = await chromium.launch(); }
  let n = 0, bytes = 0;
  try {
    // 실행 화면을 찍는 조건과 같게(창 1600 폭 · 기기 배율 1.2) — 글자·점선 그리기가 같은 화소 격자에 놓임
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.2 });
    await page.route('**/*', (r) => (/^(data|about):/.test(r.request().url()) ? r.continue() : r.abort()));
    for (const id of ids) {
      const dir = path.join(COURSES, id, 'design');
      if (!fs.existsSync(dir)) die(`design 폴더 없음 — ${dir}`);
      const course = JSON.parse(fs.readFileSync(path.join(COURSES, id, 'course.json'), 'utf8'));
      for (const f of fs.readdirSync(dir).filter((x) => /^\d+\.json$/.test(x)).sort((a, b) => parseInt(a) - parseInt(b))) {
        const no = parseInt(f);
        if (only && !only.includes(no)) continue;
        const design = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        const pg = (course.pages ?? []).find((p) => p.no === no);
        await page.setContent(pageHtml(design, pg?.widgets), { waitUntil: 'load' });
        await page.evaluate(async () => { await document.fonts.ready; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); });
        const buf = await page.screenshot({ clip: { x: 0, y: 0, width: 1600, height: 900 } });
        const out = path.join(dir, `${no}.png`);
        fs.writeFileSync(out, buf);
        n++; bytes += buf.length;
        console.log(`  ${id} ${no}쪽 → ${path.relative(ROOT, out)} (${Math.round(buf.length / 1024)}KB)`);
      }
    }
  } catch (e) {
    await browser.close().catch(() => {});
    die(String(e?.message ?? e).split('\n')[0]);
  }
  await browser.close().catch(() => {});
  console.log(`✓ 디자인 그림 ${n}장 · ${Math.round(bytes / 1024)}KB`);
  process.exit(0);
}
