// 원본: 사내 저장소 remake_site/server/scripts/ops/nar-josa-check.mjs (공개본에 맞게 줄임 — 입력을 차시 도구 낭독 표에서 course.json 으로)
// 분수 읽기 뒤 조사 점검 — 낭독 글 course.json pages[].narration[].text 에서 「분의 + 숫자 읽기 + 조사」의 조사가 받침과 안 맞는 꼴을 찾는다
//   (귀로 듣다 걸린 실수: 화면 분수 「2/3은」을 TTS 글로 옮기며 숫자(2)의 조사를 그대로 둬 「삼분의 이은」으로 읽힘 — 「삼분의 이는」이어야 함.
//    2·4·5·9 는 받침 없음(는·와·를), 1·3·6·7·8·10 은 받침 있음(은·과·을))
//
// 쓰는 법(저장소 폴더에서): node checks/nar-josa-check.mjs <차시ID…> [--pages=2,3] [--courses=samples/courses] [--issues=<issues.md 사본>]
//   make.ts finish 가 차시마다 부름(걸리면 멈춤, --force 로 넘김).
//   걸리면 걸린 낭독마다 「✗ <ID> <쪽>쪽 <낭독 ID> 「…분의 이은」 → 「…분의 이는 …」」 한 줄, 없으면 「✓ <ID> 분수 읽기 조사 0」.
//   끝 코드 0 = 통과, 1 = 걸림, 2 = 못 봄(course.json 없음·못 읽음).
//   화면 글은 그대로 두고 낭독 글(TTS 글)만 고친 뒤 그 소리만 다시 만든다.
//   일부러 그렇게 읽는 것이면 차시 issues.md 에 「분수 읽기 조사 확인됨: <쪽>쪽 — <까닭>」 줄 — 그 쪽만 뺌.
// 좁게 봄: 은/는·과/와·을/를 만(이/가·(으)로 는 숫자 「이」·ㄹ 받침 예외로 잘못 걸리기 쉬움), 조사 뒤는 띄어쓰기·문장 부호·글 끝일 때만(「사과를」 같은 낱말은 안 걸림).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PAIR = { 은: '는', 는: '은', 과: '와', 와: '과', 을: '를', 를: '을' };
const NEED_JONG = new Set(['은', '과', '을']); // 받침 뒤에 오는 조사
const RE = /분의\s*([일이삼사오육칠팔구십백천만]+)(은|는|과|와|을|를)(?=[\s.,?!'"」』)…~]|$)/g;
const jong = (ch) => (ch.charCodeAt(0) - 0xac00) % 28 !== 0;

/** issues.md 「분수 읽기 조사 확인됨: <쪽>쪽 — <까닭>」 쪽 번호 */
function okPages(file) {
  if (!file || !fs.existsSync(file)) return new Set();
  return new Set([...fs.readFileSync(file, 'utf-8').matchAll(/분수 읽기 조사 확인됨\s*[:：]\s*(\d+)\s*쪽/g)].map((m) => Number(m[1])));
}

export function check(cid, { courses, pages = [], issues } = {}) {
  const dir = path.join(courses, cid);
  const f = path.join(dir, 'course.json');
  if (!fs.existsSync(f)) return { cid, skip: `course.json 없음 (${f})`, bad: [], note: [] };
  let course;
  try {
    course = JSON.parse(fs.readFileSync(f, 'utf-8').replace(/^﻿/, ''));
  } catch (e) {
    return { cid, skip: `course.json 못 읽음 ${String(e).slice(0, 80)}`, bad: [], note: [] };
  }
  const ok = okPages(issues ?? path.join(dir, 'issues.md'));
  const bad = [];
  const note = [];
  let n = 0;
  for (const pg of course.pages ?? []) {
    if (pages.length && !pages.includes(pg.no)) continue;
    for (const nar of pg.narration ?? []) {
      const t = String(nar?.text ?? '');
      n++;
      const hits = [...t.matchAll(RE)].filter((m) => jong(m[1].at(-1)) !== NEED_JONG.has(m[2]));
      if (!hits.length) continue;
      const fixed = t.replace(RE, (s, num, j) => (jong(num.at(-1)) !== NEED_JONG.has(j) ? s.slice(0, -1) + PAIR[j] : s));
      const row = { page: pg.no, id: nar.id, text: t, fixed, hits: hits.map((m) => m[0]) };
      if (ok.has(pg.no)) note.push(row);
      else bad.push(row);
    }
  }
  return { cid, bad, note, n };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const ids = args.filter((a) => !a.startsWith('--'));
  if (!ids.length) (console.log('쓰는 법: node checks/nar-josa-check.mjs <차시ID…> [--pages=2,3] [--courses=samples/courses] [--issues=<파일>]'), process.exit(2));
  const opt = (k) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const courses = path.resolve(opt('courses') ?? path.join(import.meta.dirname, '..', 'samples', 'courses'));
  const pages = (opt('pages') ?? '').split(',').map(Number).filter((x) => x > 0);
  const issues = opt('issues'); // 시험용 — 첫 차시 자리에 그 issues.md 사본
  let badN = 0;
  let skipN = 0;
  for (const [i, cid] of ids.entries()) {
    const r = check(cid, { courses, pages, issues: i === 0 && issues ? path.resolve(issues) : undefined });
    if (r.skip) {
      skipN++;
      console.log(`· ${cid} 분수 읽기 조사 못 봄(${r.skip})`);
      continue;
    }
    for (const b of r.note) console.log(`⚠ ${cid} ${b.page}쪽 ${b.id} ${b.hits.map((h) => `「${h}」`).join('')} — issues.md 「분수 읽기 조사 확인됨」으로 뺌`);
    if (!r.bad.length) {
      console.log(`✓ ${cid} 분수 읽기 조사 0 (낭독 ${r.n}줄${pages.length ? ` · 쪽 ${pages.join(',')}` : ''})`);
      continue;
    }
    badN++;
    for (const b of r.bad) console.log(`✗ ${cid} ${b.page}쪽 ${b.id} ${b.hits.map((h) => `「${h}」`).join('')} → 「${b.fixed}」`);
    console.log(`  → ${cid} 분수 읽기 조사 ${r.bad.length}줄 — 낭독 글(TTS 글)만 고치고 그 소리만 다시(화면 글은 그대로)`);
  }
  process.exit(badN ? 1 : skipN ? 2 : 0);
}
