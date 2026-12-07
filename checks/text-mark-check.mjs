// 원본: 사내 저장소 remake_site/server/scripts/ops/text-mark-check.mjs (공개본에 맞게 줄임)
// Figma 글 ↔ 화면 글 문장 부호·띄어쓰기 대조 — 읽기만
//   생긴 까닭: 디자인 검수에서 마침표 빠짐·큰따옴표 빠짐·빈칸 앞뒤 띄어쓰기 같은 글 부호 건이 되풀이해 돌아옴.
//   자리·크기 대조(figma-layout-audit)와 줄 점검(wrap-check)은 글이 똑같은 짝만 보거나 글 차이를 안 봐 못 잡음.
//
// 쓰는 법(서버가 필요 없음 — course.json 과 design json 만 읽음):
//   node checks/text-mark-check.mjs <차시ID> [--pages=4,5] [--json] [--courses=samples/courses] [--issues=<issues.md 사본>]
//   짝: 쪽 ↔ Figma 화면 프레임(Snn, 상태 프레임 전부)은 figma-layout-audit.mjs 의 pageFrames 그대로.
//     글 위젯마다 같은 쪽 Figma TEXT 가운데 글자·숫자만 남긴 것이 똑같고(2자 이상) 가운데가 가까운(400px, 3자 이하는 120px) 것.
//     그 쪽 어느 상태 프레임에 부호까지 똑같은 글이 있으면 통과(상태마다 다른 글).
//   ✗ 부호 빠짐 = 글자는 같은데 Figma 에 있는 문장 부호(. , ! ? ' " 「」 등)가 우리 글에 없음 — finish(최종안)가 멈춤(검수가 모두 이 꼴)
//   ⚠ 부호 더 있음(우리에게만 있음 — 기획서 글일 수 있음)·띄어쓰기 다름(줄바꿈은 빈칸으로 봄, 빈칸 여러 개는 하나로) — 알림만
//   같게 보는 것: 말줄임 … ⋯ ··· ..., 줄 앞 목록 점 • · ∙ ㆍ(Figma 는 글머리 기호로 그리는 일이 많음).
//   일부러 다르면(검수로 Figma 와 다르게 고친 글 등) samples/courses/<ID>/issues.md 에 「부호 확인됨: <위젯 이름> — <까닭>」 줄 → 그 위젯은 빼고 셈.
//   빼는 것: 그림·공통 몫(GNB·이전다음·잠금 알럿 등 W_CHROME)·이름 없는 위젯. 실행 때 스크립트가 넣는 글은 course.json 에 없어 못 봄.
//   끝 코드: 0 = ✗ 없음(⚠ 는 있어도), 1 = ✗ 부호 빠짐 있음, 2 = 실행 실패. --json 이면 JSON 하나(bad·warn).
import fs from 'node:fs';
import path from 'node:path';
import { pageFrames, figmaUnits, builtDoc, loadFigma, W_CHROME } from './figma-layout-audit.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const argv = process.argv.slice(2);
const opt = Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => { const i = a.indexOf('='); return i < 0 ? [a.slice(2), true] : [a.slice(2, i), a.slice(i + 1)]; }));
const course = (argv.find((a) => !a.startsWith('--')) || '').toUpperCase();
function die(msg) { console.log(opt.json ? JSON.stringify({ ok: false, course, error: msg }) : `✗ ${course} 실행 실패 — ${msg}`); process.exit(2); }
if (!/^[A-Z0-9]+-[A-Z]{2}-\d+$/.test(course)) die('차시ID 가 필요합니다 (예 DEMO-MA-002)');
const COURSES = path.resolve(ROOT, String(opt.courses || 'samples/courses'));
const onlyPages = opt.pages ? String(opt.pages).split(',').map(Number).filter(Boolean) : null;

/** 글자·숫자만 */
const letters = (s) => String(s ?? '').replace(/[^\p{L}\p{N}]/gu, '');
/** 같게 보는 꼴 — 말줄임(… ⋯ ··· ...)은 하나로, 줄 앞 목록 점(• · ∙ ㆍ)은 Figma 가 글머리 기호·도형으로 그리는 일이 많아 뺌 */
const same = (s) => String(s ?? '').replace(/[​‌‍﻿]/g, '').replace(/(^|\s)[•·∙ㆍ]\s*/g, '$1').replace(/\.{3}|·{2,3}|⋯/g, '…');
/** 부호(글자·숫자·빈칸 아닌 것) — 대괄호는 빈칸 표시라 뺌 */
const marks = (s) => [...same(s).replace(/[\p{L}\p{N}\s\[\]]/gu, '')];
/** 띄어쓰기 비교용 — 줄바꿈·빈칸 여러 개 → 빈칸 하나 */
const spaced = (s) => same(s).replace(/\s+/g, ' ').trim();
const noSpace = (s) => same(s).replace(/[\s\[\]]/g, '');
/** a 에만 있는 부호(여러 번이면 그만큼) */
function minus(a, b) {
  const left = [...b];
  const out = [];
  for (const c of a) { const i = left.indexOf(c); if (i >= 0) left.splice(i, 1); else out.push(c); }
  return out;
}

function allowed(cid) {
  const f = opt.issues ? String(opt.issues) : path.join(COURSES, cid, 'issues.md');
  if (!fs.existsSync(f)) return new Set();
  return new Set([...fs.readFileSync(f, 'utf8').matchAll(/부호 확인됨\s*[:：]\s*`?([A-Za-z0-9_]+)`?/g)].map((m) => m[1]));
}

const t0 = Date.now();
const fg = loadFigma(course);
if (!fg) die('design 폴더 없음(samples/courses/<ID>/design/<쪽>.json)');
const bd = await builtDoc(course);
if (bd.err) die(bd.err);
const ok = allowed(course);
const res = { ok: true, course, figma: fg.file, pages: 0, checked: 0, allowed: 0, bad: [], warn: [] };
const seen = new Set();
for (const p of pageFrames(fg.snap, bd.doc)) {
  if (onlyPages && !onlyPages.includes(p.n)) continue;
  if (!p.key) continue;
  res.pages++;
  const texts = p.fr.flatMap((fr) => figmaUnits(fr).texts).filter((t) => letters(t.t).length >= 2);
  const exact = new Set(texts.map((t) => noSpace(t.t)));
  const exactSp = new Set(texts.map((t) => spaced(t.t)));
  for (const w of p.W) {
    if (w.img || w.chrome || !w.k || W_CHROME.test(w.k)) continue;
    const L = letters(w.q);
    if (L.length < 2) continue;
    const near = (t) => {
      const d = Math.hypot(w.x + w.w / 2 - (t.x + t.w / 2), w.y + w.h / 2 - (t.y + t.h / 2));
      return d <= (L.length <= 3 ? 120 : 400) ? d : Infinity;
    };
    let best = null;
    for (const t of texts) {
      if (letters(t.t) !== L) continue;
      const d = near(t);
      if (d < (best?.d ?? Infinity)) best = { t, d };
    }
    if (!best) continue;
    res.checked++;
    const key = [p.fab, w.k, w.q].join('|');
    if (seen.has(key)) continue; // 같은 쪽 이름·위젯·글은 한 번만
    seen.add(key);
    const at = `${p.n}쪽 ${p.fab} ${w.k}`;
    const show = (s) => String(s).replace(/\s+/g, ' ').trim().slice(0, 50);
    if (!exact.has(noSpace(w.q))) {
      if (ok.has(w.k)) { res.allowed++; continue; }
      const miss = minus(marks(best.t.t), marks(w.q)), more = minus(marks(w.q), marks(best.t.t));
      const what = [miss.length ? `빠짐 ${miss.map((c) => `「${c}」`).join('')}` : '', more.length ? `더 있음 ${more.map((c) => `「${c}」`).join('')}` : ''].filter(Boolean).join(' · ') || '부호 자리 다름';
      (miss.length ? res.bad : res.warn).push(`${at} — 부호 ${what} (우리 「${show(w.q)}」 · Figma ${best.t.id} 「${show(best.t.t)}」)`);
    } else if (!exactSp.has(spaced(w.q))) {
      if (ok.has(w.k)) { res.allowed++; continue; }
      const t = texts.find((x) => noSpace(x.t) === noSpace(w.q));
      res.warn.push(`${at} — 띄어쓰기 다름 (우리 「${show(spaced(w.q))}」 · Figma ${t.id} 「${show(spaced(t.t))}」)`);
    }
  }
}
res.sec = Math.round((Date.now() - t0) / 100) / 10;
res.summary = `부호 점검 쪽 ${res.pages} · 짝 ${res.checked} · ✗ 부호 빠짐 ${res.bad.length} · ⚠ ${res.warn.length}${res.allowed ? ` · 확인됨 ${res.allowed}` : ''} · ${res.sec}초 (${fg.file})`;
if (opt.json) console.log(JSON.stringify(res));
else {
  console.log(`${res.bad.length ? '' : '✓ '}${course} ${res.summary}`);
  for (const l of res.bad) console.log(`  ✗ ${l}`);
  for (const l of res.warn) console.log(`  ⚠ ${l}`);
}
process.exit(res.bad.length ? 1 : 0);
