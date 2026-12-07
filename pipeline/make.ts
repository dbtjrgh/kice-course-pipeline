// 원본: 사내 저장소 remake_site/server/scripts/courses/make.mts (공개본에 맞게 줄임)
// 차시 하나 만들기 — 처음부터 끝까지 정해진 순서를 도는 도구
//   사람(AI 일꾼)이 판단할 곳(무엇을 고칠지·Figma 대조·미리보기 확인)에서만 멈추고, 기계로 되는 단계는 이 도구가 차례로 돈다. 다시 돌려도 됨.
//   Node 24 가 지워지는 타입 문법을 바로 돌리므로 `node pipeline/make.ts …` 로 부른다(npx tsx 도 됨).
//
//   node pipeline/make.ts start  <차시ID>        ① 판 비교(지난 만든 기록과 쪽별 해시)·쪽 목록·낭독 소리 대조 → 작업지(CP_WORK/<ID>/start.md)
//   node pipeline/make.ts pin    <차시ID> [--clear]
//        ⓪ 일 판 고정(일을 시작하자마자 한 번): 그때 course.json 해시·design 폴더 해시를 CP_WORK/<ID>/job-pin.json 에 적는다.
//        고정이 있으면 finish 의 만든 기록이 고정 판 기준 — 일 도중 기획·디자인이 새 판을 올려도 그 판으로 끝내고, 다음 일이 「고정 판 ↔ 새 판」만 본다.
//        고정 뒤 course.json 이 바뀌었으면 finish 1. 의 목록 멈춤은 ⚠ 로. finish 는 만든 기록 끝에 「고정 뒤 새 판 있음/없음」 한 줄을 내고 고정을 치운다
//        (1차안·최종안 finish 를 한 일에서 둘 다 돌리면 앞 finish 에 --keep-pin). --clear = 고정 풂. 고정이 없으면 지금 판 기준
//   node pipeline/make.ts finish <차시ID> <1차안|최종안> "<메모>"
//        ② 낭독 소리 칸 대조 → 마무리 점검(아래 표 차례) → 변환 이슈 → 만든 기록(CP_WORK/<ID>/built.json).
//        멈춤이 있으면 만든 기록 전에 멈춘다. 멈춤은 두 가지:
//          넘길 수 있는 멈춤(--force 로 알리기만): 내용 점검(조사·받아쓰기·글 부호·오답 흐림·소리 칸) — 오인식·의도일 수 있음
//          못 넘기는 멈춤: 학습이 막히는 것(누르기 점검·walk·끝까지 풀기)·픽셀 대조를 멈춤으로 켠 때 — --force 로도 안 넘김
//        사람 판단으로 빼는 길은 차시 issues.md 「<점검 이름> 확인됨: <대상> — <까닭>」 줄 하나뿐(그 대상만 멈춤에서 빠지고 ⚠ 로 남음).
//          받아쓰기 확인됨: <소리 파일 이름> · 누르기 점검 확인됨: <쪽>쪽 · 끝까지 점검 확인됨: <쪽>쪽 · 부호 확인됨: <위젯> · 분수 읽기 조사 확인됨: <쪽>쪽
//          시험은 --issues=<사본>(차시 폴더를 안 건드림)
//        1차안은 내용·동작 점검만, 최종안은 Figma 대조(글 부호·줄 수·픽셀)를 더 돈다.
//        [--pages=<쪽,…>] 쪽별 미리보기 점검(글 부호·오답 흐림·줄·누르기·walk·끝까지 풀기·픽셀)은 그 쪽만, 차시 전체 점검(조사·받아쓰기)은 그대로.
//          출력·만든 기록 메모에 「쪽 한정」. 그림·글만 바뀐 일이 영향 쪽만 다시 볼 때 — 큰 고침 뒤에는 쓰지 않는다.
//        [--no-<점검>] 그 점검만 건너뜀(--no-josa·--no-stt·--no-marks·--no-wrongdim·--no-wrap·--no-click·--no-walk·--no-solve·--no-figpix). 건너뜀은 ⚠ 로 남는다.
//        [--force] 넘길 수 있는 멈춤을 알림으로. [--check-only] 마무리 점검까지만(기록 없이 — 미리 돌려 보기). [--whisper] 받아쓰기를 실제 소리로.
//        [--figpix-stop](또는 CP_FIGPIX_STOP=1) 픽셀 대조를 멈춤으로(처음엔 잡음이 많아 알림만). [--courses=<폴더>] 차시 폴더(기본 samples/courses).
//        점검기가 아직 없으면 「점검기 없음 — 건너뜀 ⚠」. 미리보기 점검 전에 미리보기 서버(CP_PREVIEW_URL, 기본 http://localhost:5180)가
//          꺼져 있으면 「점검 못 함」으로 멈춤(끝 2 — 내용 멈춤 아님, node runtime/serve.mjs 를 켠 뒤 다시).
//        하위 점검은 spawnSync 로 부르고, 네트워크 한 번 끊김이면 그 단계만 다시(lib/net-retry.ts).
//        finish 출력을 파일로 받을 때는 이름에 차시 ID 를 넣는다(일꾼 여럿이 같은 이름에 쓰면 겹침). 이 도구의 임시 글은 CP_WORK/<ID>/ 에.
//   node pipeline/make.ts reviews <차시ID…>      검수 되풀이 확인만(preview-check — 읽기만, 잠금 없음. 확인 줄을 더한 뒤 바로 돌려 봄)
//
//   동시 실행: 같은 차시는 하나씩, 다른 차시는 CP_FINISH_MAX(기본 3)개까지 같이 돈다(미리보기 점검이 브라우저·CPU 를 나눠 써서).
//     잠금 파일은 OS 임시 폴더(CP_LOCK_DIR) cp-finish.*(pid·차시·시각) — 칸이 다 찼으면 줄 서서 30분까지 기다림(죽은 pid 잠금은 풂). 아래 finishLock 주석.
//   작업지·비교 글은 CP_WORK(없으면 OS 임시 폴더/cp-course)/<ID> — 저장소 안에 임시 파일을 두지 않는다.
//
//   마무리 점검 차례(원본 차례를 따르되, 미리보기가 필요 없는 점검을 앞으로):
//     점검            파일                          판           결과           --force
//     분수 읽기 조사   checks/nar-josa-check.mjs     1차안·최종안  멈춤           넘김
//     받아쓰기         checks/sound-stt-check.ts     1차안·최종안  멈춤           넘김
//     글 부호          checks/text-mark-check.mjs    최종안        멈춤           넘김
//     ── 미리보기 서버 확인(꺼짐 = 끝 2) ──
//     오답 흐림        checks/wrong-dim-check.mjs    1차안·최종안  멈춤           넘김
//     여러 줄 글 줄 수 checks/wrap-check.mjs         최종안        알림만         —
//     누르기 점검      checks/click-smoke.mjs        1차안·최종안  멈춤           안 넘김
//     walk·검수 되풀이 checks/preview-check.mjs      1차안·최종안  멈춤           안 넘김(walk/·review-checks.json 이 있을 때만)
//     끝까지 풀기      checks/solve-walk.mjs         1차안·최종안  멈춤           안 넘김
//     픽셀 대조        checks/fig-pixel-check.mjs    최종안        알림만(켜면 멈춤) 안 넘김
//
//   공개본에서 뺀 단계(원본 편집기·DB·사내 서버에만 의미 있음):
//     fab — 페이지팹 다시 만들기(fabgen)·덧붙임 도구·공통 고침·표 줄 차례 되돌리기·전후 비교(편집기 DB 문서를 고침)
//     push·finish 6.·7. — 개발 서버 들이기(실제·--dry)와 git 상태
//     finish 2. — 공용 시험 문서 최신화와 그 짧은 잠금(shortLock)
//     dupname·actorder·fabname — 위젯 이름 겹침·스크립트 정의 순서·페이지팹 이름 주인(편집기 빌드 문서·스크립트에만 있음)
//     finish 3. 의 편집기 몫 점검 — 문서 왕복·공통 고침 판·빌드 점검·단추 크기·서체·겹침 순서·학습 목표 줄·그림 출처·테두리 반 줄·오답 모양·도장 자리·자유 탭 색
//     start 의 스토리보드 PDF 글 뽑기·화면 코드 대응표·완료 조건 체크리스트 — 쪽별 해시 비교로 바꿈
//     최종안 기준 판 반영 표시(--design-diff-done/skip)와 사내 검수 유형 문서를 읽는 사람 확인 목록
import { spawnSync as rawSpawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { netRetrySpawn } from './lib/net-retry.ts';

// 하위 점검이 네트워크 한 번 끊김(fetch failed·ECONNRESET·ETIMEDOUT·socket hang up·0xC0000142)이면 그 단계만 10초 뒤 2번까지 다시, 그래도 안 되면 「네트워크 실패(점검 못 함)」 끝=1
const spawnSync = netRetrySpawn(rawSpawnSync);

type Stage = '1차안' | '최종안';
const REPO = path.resolve(import.meta.dirname, '..');
const argv = process.argv.slice(2);
const flag = (k: string) => argv.includes(`--${k}`);
const opt = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const ID_RE = /^[A-Z][A-Z0-9]*-[A-Z]{2}-\d{3}$/;
const [cmd, cid, stage, memo] = argv.filter((a) => !a.startsWith('--'));
if (!['start', 'pin', 'finish', 'reviews'].includes(cmd) || !ID_RE.test(cid ?? '')) {
  console.log('쓰는 법: make.ts start <차시ID> | pin <차시ID> [--clear] | finish <차시ID> <1차안|최종안> "<메모>" [--pages=3,4] [--force] [--check-only] [--no-<점검>] | reviews <차시ID…>   (공통 [--courses=<폴더>])');
  process.exit(1);
}
const COURSES = path.resolve(opt('courses') ?? path.join(REPO, 'samples', 'courses'));
// 점검기 폴더 — 시험 때 대역 점검기로 바꿈(CP_CHECKS_DIR). 평소는 저장소 checks/
const CHECKS_DIR = path.resolve(process.env.CP_CHECKS_DIR || path.join(REPO, 'checks'));
const PREVIEW = process.env.CP_PREVIEW_URL || 'http://localhost:5180';
const CDIR = path.join(COURSES, cid);
const WORK = path.join(process.env.CP_WORK || path.join(os.tmpdir(), 'cp-course'), cid);
fs.mkdirSync(WORK, { recursive: true });
const ISSUES = opt('issues') ? path.resolve(opt('issues')!) : path.join(CDIR, 'issues.md');
// 쪽 한정: --pages=3,11 — 쪽별 미리보기 점검은 그 쪽만, 차시 전체 점검은 그대로
const PAGES = [...new Set((opt('pages') ?? '').split(',').map(Number).filter((n) => n > 0))].sort((a, b) => a - b);
const PAGES_ARG = PAGES.length ? [`--pages=${PAGES.join(',')}`] : [];
const PAGES_NOTE = PAGES.length ? `쪽 한정 ${PAGES.join(',')}` : '';

function head(s: string) {
  console.log(`\n▶ ${s}`);
}
const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('hex');
const sha8 = (s?: string) => (s ? s.slice(0, 8) : '없음');
function readJson(f: string): any {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf-8').replace(/^﻿/, ''));
  } catch {
    return undefined;
  }
}
/** 판 — course.json 해시·design 폴더 해시(파일 이름 차례로 이름+내용)·쪽별 해시 */
function version() {
  const cf = path.join(CDIR, 'course.json');
  const raw = fs.readFileSync(cf);
  const course = JSON.parse(raw.toString('utf-8').replace(/^﻿/, ''));
  const ddir = path.join(CDIR, 'design');
  const files = fs.existsSync(ddir) ? fs.readdirSync(ddir).filter((f) => fs.statSync(path.join(ddir, f)).isFile()).sort() : [];
  const design = files.length ? sha(files.map((f) => `${f}:${sha(fs.readFileSync(path.join(ddir, f)))}`).join('\n')) : '';
  const pageSha: Record<string, string> = {};
  for (const p of course.pages ?? []) pageSha[p.no] = sha8(sha(JSON.stringify(p)));
  return { course, courseSha: sha(raw), design, designFiles: files.length, pageSha };
}
if (!fs.existsSync(path.join(CDIR, 'course.json')) && cmd !== 'reviews') {
  console.log(`!! ${cid} course.json 없음 — ${path.join(CDIR, 'course.json')} (--courses=<폴더> 를 확인)`);
  process.exit(2);
}

// ── 점검기 부르기 ─────────────────────────────────────────────
// .ts 점검기는 저장소에 tsx 가 깔려 있으면 --import tsx, 없으면 Node 24 의 타입 지우기로 바로
const HAS_TSX = (() => {
  try {
    import.meta.resolve('tsx');
    return true;
  } catch {
    return false;
  }
})();

type Gate = {
  key: string; // 짧은 이름(작업 폴더 출력 파일)
  label: string;
  file: string; // checks/ 아래
  stages: Stage[];
  alertOnly?: () => boolean; // 알림만(멈추지 않음)
  force: boolean; // --force 로 넘길 수 있는 멈춤인가
  off: string; // 건너뛰는 깃발
  pages: boolean; // --pages 를 넘김
  preview: boolean; // 미리보기 서버가 있어야 함
  unableStops: boolean; // 점검 못 함(끝 2 등)이 멈춤인가 — 원본: 누르기·walk·끝까지·픽셀 실행 실패 = 멈춤, 그 밖 = 「못 봄」 알림
  okWord?: string; // issues.md 「<okWord> 확인됨: <대상>」
  issuesArg?: boolean; // --issues= 를 넘김(받는 점검기만)
  timeoutMin: number;
  when?: (id: string) => string; // 돌릴 것이 없으면 그 까닭(건너뜀 알림)
  extra?: () => string[];
  hint: string; // 멈췄을 때 할 일
};
const hasWalk = (id: string) => {
  const dir = path.join(COURSES, id);
  const w = path.join(dir, 'walk');
  const walks = fs.existsSync(w) ? fs.readdirSync(w).filter((n) => /^\d+\.json$/.test(n) && (!PAGES.length || PAGES.includes(parseInt(n)))) : [];
  return walks.length || fs.existsSync(path.join(dir, 'review-checks.json')) ? '' : 'walk/·review-checks.json 없음';
};
const FIGPIX_STOP = flag('figpix-stop') || process.env.CP_FIGPIX_STOP === '1';
const GATES: Gate[] = [
  { key: 'nar-josa', label: '분수 읽기 조사', file: 'nar-josa-check.mjs', stages: ['1차안', '최종안'], force: true, off: 'no-josa', pages: false, preview: false, unableStops: false, okWord: '분수 읽기 조사', issuesArg: true, timeoutMin: 2,
    hint: '낭독 글(TTS 글)만 고치고 그 소리만 다시(화면 글은 그대로)' },
  { key: 'sound-stt', label: '받아쓰기', file: 'sound-stt-check.ts', stages: ['1차안', '최종안'], force: true, off: 'no-stt', pages: false, preview: false, unableStops: true, okWord: '받아쓰기', issuesArg: true, timeoutMin: 30,
    extra: () => (flag('whisper') ? ['--whisper'] : []), hint: '소리를 다시 만들거나, 받아쓰기 오인식이면 issues.md 「받아쓰기 확인됨: <소리 파일 이름> — <까닭>」' },
  { key: 'text-mark', label: '글 부호', file: 'text-mark-check.mjs', stages: ['최종안'], force: true, off: 'no-marks', pages: true, preview: false, unableStops: false, okWord: '부호', timeoutMin: 5,
    hint: 'Figma 글대로 고치거나, 일부러면 issues.md 「부호 확인됨: <위젯 이름> — <까닭>」' },
  { key: 'wrong-dim', label: '오답 흐림', file: 'wrong-dim-check.mjs', stages: ['1차안', '최종안'], force: true, off: 'no-wrongdim', pages: true, preview: true, unableStops: false, timeoutMin: 20,
    hint: '누르기 오답은 회색 카드 + 내용 45%, 끌어 놓기 오답은 색 변화 없이 제자리' },
  { key: 'wrap', label: '여러 줄 글 줄 수', file: 'wrap-check.mjs', stages: ['최종안'], alertOnly: () => true, force: true, off: 'no-wrap', pages: true, preview: true, unableStops: false, timeoutMin: 10,
    hint: '칸 폭을 Figma 글이 들어가게 몇 px 넓히거나 줄바꿈을 Figma 대로' },
  { key: 'click', label: '누르기 점검', file: 'click-smoke.mjs', stages: ['1차안', '최종안'], force: false, off: 'no-click', pages: true, preview: true, unableStops: true, okWord: '누르기 점검', timeoutMin: 20,
    hint: '오류가 난 쪽의 스크립트를 고치고 다시. 차시 몫이 아닌 오류(공통·알고 있는 것)는 허락을 받아 issues.md 「누르기 점검 확인됨: <쪽>쪽 — <까닭>」' },
  { key: 'walk', label: 'walk·검수 되풀이', file: 'preview-check.mjs', stages: ['1차안', '최종안'], force: false, off: 'no-walk', pages: true, preview: true, unableStops: true, timeoutMin: 10, when: hasWalk, extra: () => ['--walk-all'],
    hint: '예전에 고친 동작이 되돌아옴 — 원본에 그 고침을 다시 넣고 다시. 기준이 바뀌어 확인 줄이 낡았으면 허락 뒤 그 줄을 고침' },
  { key: 'solve', label: '끝까지 풀기', file: 'solve-walk.mjs', stages: ['1차안', '최종안'], force: false, off: 'no-solve', pages: true, preview: true, unableStops: true, okWord: '끝까지 점검', timeoutMin: 30,
    hint: '막힌 쪽을 사람 차례로 끝까지 가 보고 진짜 막힘이면 고침. 도구가 못 푸는 조작이면 그 차례를 walk/<쪽>.json 으로 남김(finish 가 그것을 돌림)' },
  { key: 'figpix', label: '화면 대 Figma 픽셀 대조', file: 'fig-pixel-check.mjs', stages: ['최종안'], alertOnly: () => !FIGPIX_STOP, force: false, off: 'no-figpix', pages: true, preview: true, unableStops: true, timeoutMin: 30,
    hint: '잘라 낸 앞뒤 그림을 보고 글 자리·글자 크기·선 모양을 Figma 대로. 고의로 다른 것은 허락 뒤 issues.md 에 「<쪽>쪽 <위젯> — <까닭> 허락됨」' },
];

/** issues.md 「<word> 확인됨: <대상> — <까닭>」 대상(「3 쪽」은 「3쪽」으로) */
function okTargets(word: string): string[] {
  if (!fs.existsSync(ISSUES)) return [];
  const re = new RegExp(`${word} 확인됨\\s*[:：]\\s*\`?(\\d+\\s*쪽|[^\\s\`]+?)\`?(?:\\s+(?:—|–|-)|\\s*$)`, 'gm');
  return [...fs.readFileSync(ISSUES, 'utf-8').matchAll(re)].map((m) => m[1].replace(/\s+/g, ''));
}
const stem = (n: string) => n.replace(/\.(mp3|wav|ogg|m4a)$/i, '');
function lineHit(line: string, target: string): boolean {
  const pg = /^(\d+)쪽$/.exec(target);
  if (pg) return new RegExp(`(^|[^\\d])${pg[1]}\\s*쪽`).test(line);
  return line.includes(target) || line.includes(stem(target));
}

type Result = { gate: Gate; state: 'pass' | 'stop' | 'unable' | 'skip'; bad: string[]; note: string[]; again?: string };
function runGate(g: Gate, id = cid, why = ''): Result {
  const note: string[] = [];
  const file = path.join(CHECKS_DIR, g.file);
  if (why) return { gate: g, state: 'skip', bad: [], note: [`⚠ ${g.label} 건너뜀(${why})`] };
  if (!fs.existsSync(file)) return { gate: g, state: 'skip', bad: [], note: [`⚠ ${g.label} 점검기 없음 — 건너뜀 (checks/${g.file})`] };
  const ts = /\.m?ts$/.test(g.file);
  const args = [...(ts && HAS_TSX ? ['--import', 'tsx'] : []), file, id, `--courses=${COURSES}`, ...(g.pages ? PAGES_ARG : []), ...(g.issuesArg && opt('issues') ? [`--issues=${ISSUES}`] : []), ...(g.extra?.() ?? [])];
  const t0 = Date.now();
  const r = spawnSync(process.execPath, args, { cwd: REPO, encoding: 'utf-8', maxBuffer: 64 << 20, timeout: g.timeoutMin * 60 * 1000 });
  const out = `${r.stdout ?? ''}${r.stderr ? `\n${r.stderr}` : ''}`.trim();
  const outFile = path.join(path.dirname(WORK), id, `${g.key}.txt`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, out);
  const lines = out.split('\n').map((l) => l.trim());
  let bad = lines.filter((l) => l.startsWith('✗ ')).map((l) => l.slice(2));
  note.push(...lines.filter((l) => l.startsWith('⚠ ')));
  const okLine = lines.filter((l) => l.startsWith('✓ ')).pop();
  const again = `다시 보기: node checks/${g.file} ${id}${PAGES_ARG.length ? ' ' + PAGES_ARG[0] : ''} (전체 ${outFile})`;
  // 시간 제한에 걸려 끊김 — 「응답 없음」으로(멈춘 서버를 끝없이 기다리지 않게)
  const timedOut = (r.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT';
  const sec = Math.round((Date.now() - t0) / 1000);
  if (!timedOut && r.status === 0) {
    note.unshift(`${okLine ? okLine.slice(2) : `${g.label} 통과`}${PAGES_NOTE && g.pages ? `[${PAGES_NOTE}]` : ''} (${sec}초)`);
    return { gate: g, state: 'pass', bad: [], note };
  }
  if (!timedOut && r.status === 1) {
    if (!bad.length) bad = [`${g.label} 끝 코드 1 — ${lines.filter(Boolean).pop() ?? ''}`.slice(0, 220)];
    // issues.md 확인됨 줄 — 그 대상만 멈춤에서 빼고 ⚠ 로 남김(점검기가 이미 뺐으면 여기 올 줄이 없음)
    if (g.okWord) {
      const ok = okTargets(g.okWord);
      const left = bad.filter((l) => !ok.some((t) => lineHit(l, t)));
      for (const l of bad.filter((x) => !left.includes(x))) note.push(`⚠ ${l} — issues.md 「${g.okWord} 확인됨」으로 뺌`);
      bad = left;
    }
    if (!bad.length) {
      note.unshift(`${g.label} 통과(멈춤은 모두 issues.md 「확인됨」) (${sec}초)`);
      return { gate: g, state: 'pass', bad: [], note };
    }
    if (g.alertOnly?.()) {
      for (const l of bad.slice(0, 8)) note.push(`⚠ ${g.label} ${l}`);
      if (bad.length > 8) note.push(`⚠ ${g.label} …${bad.length - 8}줄 더 — ${outFile}`);
      note.unshift(`${g.label} 알림 ${bad.length}줄(알림만 — ${g.hint})`);
      return { gate: g, state: 'pass', bad: [], note };
    }
    return { gate: g, state: 'stop', bad, note, again };
  }
  // 끝 2·그 밖 = 점검 못 함
  const whyNot = timedOut ? `응답 없음 — ${g.timeoutMin}분 안에 안 끝남` : `끝 코드 ${r.status} — ${lines.filter(Boolean).pop() ?? ''}`.slice(0, 200);
  if (g.unableStops) return { gate: g, state: 'unable', bad: [`${g.label} 실행 실패(${whyNot}) — ${again}`], note };
  note.push(`⚠ ${g.label} 못 봄(${whyNot}) — ${again}`);
  return { gate: g, state: 'unable', bad: [], note };
}

/** 미리보기 서버가 응답하는지(아무 HTTP 응답이면 켜짐) */
async function previewUp(): Promise<string> {
  try {
    await fetch(PREVIEW, { signal: AbortSignal.timeout(3000) });
    return '';
  } catch (e: any) {
    return `${e?.cause?.code ?? e?.name ?? e?.message ?? e}`;
  }
}

// ── 일 판 고정 ───────────────────────────────────────────────
const PIN_FILE = path.join(WORK, 'job-pin.json');
type Pin = { at: string; courseSha: string; design: string; designFiles: number; pageSha: Record<string, string> };
const readPin = (): Pin | undefined => readJson(PIN_FILE);
if (cmd === 'pin') {
  head('일 판 고정');
  if (flag('clear')) {
    fs.rmSync(PIN_FILE, { force: true });
    console.log(`  고정 풂 — ${PIN_FILE}`);
  } else {
    const v = version();
    const pin: Pin = { at: new Date().toISOString(), courseSha: v.courseSha, design: v.design, designFiles: v.designFiles, pageSha: v.pageSha };
    fs.writeFileSync(PIN_FILE, JSON.stringify(pin, null, 2));
    console.log(`  고정함: course.json sha ${sha8(v.courseSha)} · design ${v.designFiles ? `${sha8(v.design)}(파일 ${v.designFiles})` : '없음'} → ${PIN_FILE}`);
    console.log(`  이 일의 finish 는 이 판으로 기록하고 끝에 고정을 치운다(한 일에서 finish 를 또 돌리면 --keep-pin)`);
  }
}

// ── 작업지 ───────────────────────────────────────────────────
const BUILT_FILE = path.join(WORK, 'built.json');
if (cmd === 'start') {
  const sheet: string[] = [`# ${cid} 작업지 (make.ts start — ${new Date().toLocaleString('ko-KR')})`];
  head('1. 판');
  const v = version();
  const built = readJson(BUILT_FILE)?.last;
  const line = `지금 course.json sha ${sha8(v.courseSha)} · design ${v.designFiles ? sha8(v.design) : '없음'} · 만든 기록 ${built ? `${built.stage} sha ${sha8(built.courseSha)} · ${built.at} — ${built.memo ?? ''}` : '없음(처음)'}`;
  console.log('  ' + line);
  sheet.push('## 판', line);
  const changed = built ? Object.keys(v.pageSha).filter((no) => built.pageSha?.[no] !== v.pageSha[no]) : [];
  const gone = built ? Object.keys(built.pageSha ?? {}).filter((no) => !(no in v.pageSha)) : [];
  const MODE = !built
    ? '처음 만듦 — 모든 쪽'
    : built.courseSha === v.courseSha && built.design === v.design
      ? '이미 이 판으로 만듦 — 할 일 없음(최종안·검수만)'
      : `지난 기록 뒤 판이 바뀜 — 바뀐 쪽만: ${changed.join(', ') || '(쪽 글은 같음 — design 만 바뀜)'}${gone.length ? ` · 없어진 쪽 ${gone.join(', ')}` : ''}`;
  console.log(`  → ${MODE}`);
  sheet.push(`→ ${MODE}`);
  const pin = readPin();
  if (pin) sheet.push(`고정 판 있음(${pin.at}) — sha ${sha8(pin.courseSha)}`);

  head('2. 쪽 목록');
  const has = (sub: string, no: number) => ['json', 'png'].some((x) => fs.existsSync(path.join(CDIR, sub, `${no}.${x}`)));
  const rows = ['| 쪽 | 종류 | 이름 | 낭독 | 위젯 | design | walk |', '|---|---|---|---|---|---|---|'];
  for (const p of v.course.pages ?? []) rows.push(`| ${p.no}${changed.includes(String(p.no)) ? ' *' : ''} | ${p.kind ?? ''} | ${p.title ?? ''} | ${(p.narration ?? []).length} | ${(p.widgets ?? []).length} | ${has('design', p.no) ? '있음' : ''} | ${has('walk', p.no) ? '있음' : ''} |`);
  console.log(rows.map((l) => '  ' + l).join('\n'));
  sheet.push('## 쪽 목록 (* = 지난 기록 뒤 바뀐 쪽)', ...rows);

  head('3. 낭독 소리 대조');
  const rc: string[] = [];
  for (const p of v.course.pages ?? [])
    for (const n of p.narration ?? []) {
      const s = String(n.sound ?? '');
      if (!s) rc.push(`✗ ${p.no}쪽 ${n.id} 소리 칸 없음`);
      else {
        if (!s.startsWith(`${cid}_`) && !/^(sfx_|silence|cm_|com_|common_)/i.test(s)) rc.push(`⚠ ${p.no}쪽 ${n.id} 다른 차시 소리 ${s}`);
        if (!/^(sfx_|silence)/i.test(s) && ![`${s}.txt`, `${stem(s)}.txt`].some((f) => fs.existsSync(path.join(CDIR, 'transcripts', f)))) rc.push(`⚠ ${p.no}쪽 ${n.id} 받아쓰기 없음 ${s}`);
      }
    }
  console.log(rc.length ? rc.map((l) => '  ' + l).join('\n') : '  빠짐·다름 없음');
  sheet.push('## 낭독 소리 대조', ...(rc.length ? rc : ['빠짐·다름 없음']));

  head('4. 차시 폴더');
  const have = fs.readdirSync(CDIR);
  console.log(`  ${have.join(' · ')}`);
  sheet.push('## 차시 폴더', have.join(' · '));

  const out = path.join(WORK, 'start.md');
  fs.writeFileSync(out, sheet.join('\n') + '\n');
  console.log(`\n작업지 → ${out}\n다음: make.ts pin ${cid} → 고치기 → 미리보기(node runtime/serve.mjs) → make.ts finish ${cid} <1차안|최종안> "<메모>"`);
}

// ── 검수 되풀이 확인만 ────────────────────────────────────────
if (cmd === 'reviews') {
  // 읽기만, 잠금 없음 — 확인 줄을 더한 뒤 바로 돌려 봄(walk/ 도 같이 돎)
  const ids = argv.slice(1).filter((a) => ID_RE.test(a));
  const g = GATES.find((x) => x.key === 'walk')!;
  let n = 0;
  for (const id of ids) {
    const r = runGate(g, id, g.when?.(id) ?? '');
    if (r.bad.length) n++;
    console.log(`${id} ${r.bad.length ? `✗ ${r.bad.length}` : '✓'}${r.note.length ? ` — ${r.note.join(' / ')}` : ''}`);
    for (const l of r.bad) console.log(`  ✗ ${l}`);
    if (r.again) console.log(`    → ${r.again}`);
  }
  process.exit(n ? 1 : 0);
}

/** finish 동시 실행 — 점검 내용은 그대로, 기다림만 줄인다(예전 전체 잠금은 줄 서기로 작은 일도 20~40분).
 *   같은 차시 = 하나씩(차시 잠금 cp-finish.cid-<차시>.lock — CP_WORK/<차시> 임시 글·만든 기록이 겹치지 않게)
 *   동시 상한 = CP_FINISH_MAX(기본 3) 칸(cp-finish.slot<n>.lock) — 미리보기 점검(headless Chrome)·받아쓰기가 CPU 를 나눠 써서.
 *   그 밖의 점검은 차시별(임시 글 CP_WORK/<차시>, 받아쓰기 캐시는 원자적 쓰기, 미리보기는 매번 새 브라우저)이거나 읽기만이라 잠그지 않음.
 *   기다리는 finish 는 줄(cp-finish.queue/<시각>-<pid>-<차시>)에 서서 먼저 온 차례로 칸을 잡음. 잡혀 있으면 30분까지 기다림, 죽은 pid 잠금은 풂. */
const LOCK_DIR = process.env.CP_LOCK_DIR || os.tmpdir();
function pidAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e: any) {
    return e?.code === 'EPERM';
  }
}
function sleepMs(ms: number) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
/** 잠금 파일 주인(살아 있는 것만) — 없거나 죽은 잠금이면 undefined(죽은 잠금·1분 넘게 깨진 파일은 지움) */
function lockHolder(f: string): { pid: number; cid: string; at: string } | undefined {
  if (!fs.existsSync(f)) return undefined;
  let held: any = null;
  try {
    held = JSON.parse(fs.readFileSync(f, 'utf-8'));
  } catch {
    held = null; // 쓰는 중이거나 깨짐
  }
  let stale = false;
  try {
    stale = held ? !pidAlive(Number(held.pid)) : Date.now() - fs.statSync(f).mtimeMs > 60000;
  } catch {
    return undefined; // 그새 풀림
  }
  if (stale) {
    console.log(`  (finish 잠금 풂 — 죽은 잠금 ${path.basename(f)}${held ? ` ${held.cid} pid ${held.pid}` : ' 깨진 파일'})`);
    fs.rmSync(f, { force: true });
    return undefined;
  }
  return held ?? { pid: 0, cid: '?', at: '' };
}
function tryLock(f: string): boolean {
  try {
    fs.writeFileSync(f, JSON.stringify({ pid: process.pid, cid, at: new Date().toISOString() }), { flag: 'wx' });
    return true;
  } catch (e: any) {
    if (e?.code !== 'EEXIST') throw e;
    lockHolder(f); // 죽은 잠금이면 지워 다음 번에 잡게
    return false;
  }
}
function releaseLock(f: string) {
  try {
    if (JSON.parse(fs.readFileSync(f, 'utf-8')).pid === process.pid) fs.rmSync(f, { force: true });
  } catch {
    /* 이미 없음 */
  }
}
function finishLock() {
  const max = Math.max(1, Math.floor(Number(process.env.CP_FINISH_MAX)) || 3);
  const qdir = path.join(LOCK_DIR, 'cp-finish.queue');
  const cidLock = path.join(LOCK_DIR, `cp-finish.cid-${cid}.lock`);
  const slotFile = (n: number) => path.join(LOCK_DIR, `cp-finish.slot${n}.lock`);
  fs.mkdirSync(qdir, { recursive: true });
  const mine = `${String(Date.now()).padStart(15, '0')}-${process.pid}-${cid}`;
  fs.writeFileSync(path.join(qdir, mine), '');
  const leave = () => fs.rmSync(path.join(qdir, mine), { force: true });
  process.on('exit', leave);
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(s, () => process.exit(130));
  const t0 = Date.now();
  const end = t0 + 30 * 60 * 1000;
  let told = '';
  for (;;) {
    // 지금 도는 finish — 칸(상한 수까지 살펴봄 — 상한을 줄인 뒤에도 높은 번호 칸을 셈)
    const running: { pid: number; cid: string; at: string }[] = [];
    for (let n = 0; n < Math.max(max, 8); n++) {
      const h = lockHolder(slotFile(n));
      if (h) running.push(h);
    }
    const runCids = new Set(running.map((h) => h.cid));
    // 줄(죽은 줄은 지움) — 같은 차시가 도는 중인 줄은 차례에서 뺌(그 차시가 끝나야 감)
    const q = fs
      .readdirSync(qdir)
      .filter((n) => {
        const pid = Number(n.split('-')[1]);
        if (n === mine || pidAlive(pid)) return true;
        fs.rmSync(path.join(qdir, n), { force: true });
        return false;
      })
      .sort();
    const qcid = (n: string) => n.split('-').slice(2).join('-');
    const ready = q.filter((n) => !runCids.has(qcid(n)));
    const free = max - running.length;
    const pos = ready.indexOf(mine);
    if (pos >= 0 && pos < free && tryLock(cidLock)) {
      let got = -1;
      for (let n = 0; n < max && got < 0; n++) if (tryLock(slotFile(n))) got = n;
      if (got >= 0) {
        leave();
        const slot = slotFile(got);
        process.on('exit', () => (releaseLock(slot), releaseLock(cidLock)));
        console.log(`  finish 칸 잡음(${got + 1}/${max}${told ? ` · ${Math.round((Date.now() - t0) / 1000)}초 기다림` : ''})`);
        return;
      }
      releaseLock(cidLock);
    }
    if (Date.now() > end) {
      console.log(`!! finish 칸을 30분 기다려도 안 남(도는 것: ${running.map((h) => `${h.cid} pid ${h.pid}`).join(', ') || '없음'}) — 그 finish 들이 끝났는지 보고 다시(죽었는데 안 풀리면 ${LOCK_DIR} 의 cp-finish.* 를 지움)`);
      process.exit(1);
    }
    const ahead = pos < 0 ? 0 : pos;
    const say = `${running.map((h) => h.pid).join(',')}|${ahead}|${runCids.has(cid)}`;
    if (told !== say) {
      const who = running.map((h) => `${h.cid}${h.at ? ` ${h.at.slice(11, 19)}Z` : ''}`).join(', ');
      console.log(
        `  ${runCids.has(cid) ? `같은 차시 finish 가 도는 중(${cid})` : `finish 칸 ${running.length}/${max} 참(${who})`}${ahead ? ` · 내 앞 줄 ${ahead}(${ready.slice(0, ahead).map(qcid).join(', ')})` : ''} — 차례까지 기다림(최대 30분)`,
      );
      told = say;
    }
    sleepMs(2000);
  }
}

if (cmd === 'finish') {
  if (!['1차안', '최종안'].includes(stage ?? '') || !memo) {
    console.log('finish 에는 판(1차안|최종안)과 메모가 필요합니다.');
    process.exit(1);
  }
  const ST = stage as Stage;
  finishLock();
  if (PAGES_NOTE) console.log(`  (${PAGES_NOTE} — 쪽별 미리보기 점검은 이 쪽만, 차시 전체 점검은 그대로)`);
  // 일 판 고정: 있으면 알리고, 고정 뒤 course.json 이 바뀌었는지 본다(1. 의 목록 멈춤을 ⚠ 로)
  const pin = readPin();
  const now = version();
  const moved = pin ? [pin.courseSha !== now.courseSha ? 'course.json' : '', pin.design !== now.design ? 'design' : ''].filter(Boolean) : [];
  if (pin) {
    console.log(`  고정 판 사용(${pin.at.slice(0, 16).replace('T', ' ')} 고정): course.json sha ${sha8(pin.courseSha)} · design ${pin.designFiles ? sha8(pin.design) : '없음'}${moved.length ? ` — 고정 뒤 새 판(${moved.join('·')})` : ''}`);
    if (Date.now() - Date.parse(pin.at) > 3 * 864e5) console.log(`  ⚠ 고정이 3일 넘음 — 지난 일이 남긴 것이면 make.ts pin ${cid}(다시 고정) 또는 --clear 뒤 다시`);
  }

  // 멈춤 모음 — label·줄·넘길 수 있는지
  const stops: { label: string; lines: string[]; force: boolean; hint: string; again?: string }[] = [];
  const results: Result[] = [];

  head('1. 낭독 소리 칸 대조');
  // 낭독 글은 있는데 소리 칸이 빈 것 = 학습자에게 소리가 안 남(원본 「빈 영상 칸·목록에 안 잡힘」에 해당) — 넘길 수 있는 멈춤
  const empty: string[] = [];
  for (const p of now.course.pages ?? []) for (const n of p.narration ?? []) if (String(n.text ?? '').trim() && !String(n.sound ?? '').trim()) empty.push(`${p.no}쪽 ${n.id} 소리 칸 없음 — 「${String(n.text).slice(0, 30)}」`);
  if (!empty.length) console.log('  빠짐 없음');
  else if (moved.includes('course.json')) for (const l of empty) console.log(`  ⚠ (고정 뒤 새 course.json 으로 잼 — 멈추지 않음) ${l}`);
  else stops.push({ label: '낭독 소리 칸', lines: empty, force: true, hint: '낭독마다 소리 파일 이름(sound)을 넣음' });

  head(`2. 마무리 점검(${ST}${PAGES_NOTE ? ` · ${PAGES_NOTE}` : ''})`);
  let previewChecked = false;
  for (const g of GATES) {
    if (!g.stages.includes(ST)) continue;
    if (flag(g.off)) {
      const r: Result = { gate: g, state: 'skip', bad: [], note: [`⚠ ${g.label} 건너뜀(--${g.off})`] };
      results.push(r);
      console.log('  ' + r.note[0]);
      continue;
    }
    // 미리보기가 있어야 하는 점검 앞에서 한 번 — 꺼져 있으면 「점검 못 함」(내용 멈춤 아님, --force 로도 안 넘김)
    if (g.preview && !previewChecked && fs.existsSync(path.join(CHECKS_DIR, g.file)) && !g.when?.(cid)) {
      previewChecked = true;
      const down = await previewUp();
      if (down) {
        for (const s of stops) for (const l of s.lines.slice(0, 10)) console.log(`  ✗ ${s.label}: ${l}`);
        console.log(`  !! 마무리 멈춤(미리보기 서버 꺼짐 — 점검 못 함, 내용 멈춤 아님): ${PREVIEW} 이 응답 없음(${down}). node runtime/serve.mjs 를 켜고 finish 를 다시`);
        process.exit(2);
      }
    }
    const r = runGate(g, cid, g.when?.(cid) ?? '');
    results.push(r);
    for (const l of r.note) console.log('  ' + l);
    if (r.bad.length) stops.push({ label: g.label, lines: r.bad, force: g.force && r.state === 'stop', hint: g.hint, again: r.again });
  }

  // 멈춤 판정 — 넘길 수 있는 멈춤은 --force 면 알리기만, 못 넘기는 멈춤은 늘 멈춤
  const FORCE = flag('force');
  const soft = stops.filter((s) => s.force);
  const hard = stops.filter((s) => !s.force);
  if (!stops.length) console.log(`  점검 통과${PAGES_NOTE ? `[${PAGES_NOTE}]` : ''}(${results.filter((r) => r.state === 'pass').map((r) => r.gate.label).join('·') || '돈 점검 없음'})`);
  for (const s of stops) {
    for (const l of s.lines.slice(0, 10)) console.log(`  ✗ ${s.label}: ${l}`);
    if (s.lines.length > 10) console.log(`  …${s.lines.length - 10}개 더`);
    if (s.again) console.log(`    → ${s.again}`);
  }
  if (soft.length) console.log(`  !! 마무리 멈춤(${soft.map((s) => s.label).join('·')}) — ${soft.map((s) => s.hint).join(' / ')}. 고친 뒤 다시, 넘기려면 --force${FORCE ? ' → --force 로 넘김' : ''}`);
  if (hard.length) console.log(`  !! 마무리 멈춤(${hard.map((s) => s.label).join('·')} — --force 로 넘기지 않음): ${hard.map((s) => s.hint).join(' / ')}`);
  if (hard.length || (soft.length && !FORCE)) process.exit(1);
  // --check-only = 마무리 점검까지만(기록 없이 — 미리 돌려 보기)
  if (flag('check-only')) {
    console.log('  (--check-only — 여기서 멈춤)');
    process.exit(0);
  }

  head('3. 변환 이슈');
  let issueLines: string[] = [];
  if (fs.existsSync(ISSUES)) {
    // 이슈 = 목록 줄(「- …」·「* …」·「1. …」) — 머리말·설명 글은 세지 않음
    issueLines = fs.readFileSync(ISSUES, 'utf-8').split(/\r?\n/).map((l) => l.trim()).filter((l) => /^([-*]|\d+\.)\s+\S/.test(l)).map((l) => l.replace(/^([-*]|\d+\.)\s+/, ''));
    const okN = issueLines.filter((l) => /확인됨\s*[:：]\s*[^<\s]|허락됨/.test(l)).length;
    console.log(`  issues.md — 「확인됨·허락됨」 ${okN}줄 · 남은 이슈 ${issueLines.length - okN}줄(만든 기록에 함께 적음)`);
  } else console.log('  issues.md 없음 — 남은 이슈가 없으면 그대로 둠');

  head('4. 만든 기록');
  // 고정이 있으면 고정 판 기준으로 적는다 — 다음 일이 「고정 판 ↔ 새 판」만 보게
  const base = pin ?? now;
  const prev = readJson(BUILT_FILE);
  const entry = {
    stage: ST,
    memo: PAGES_NOTE ? `${memo} (${PAGES_NOTE})` : memo,
    at: new Date().toISOString(),
    courseSha: base.courseSha,
    design: base.design,
    pageSha: base.pageSha,
    pinned: pin ? { at: pin.at, movedAfter: moved } : undefined,
    forced: FORCE ? soft.map((s) => s.label) : [],
    gates: Object.fromEntries(results.map((r) => [r.gate.key, r.state])),
    alerts: results.reduce((n, r) => n + r.note.filter((l) => l.startsWith('⚠')).length, 0),
    issues: issueLines.filter((l) => !/확인됨\s*[:：]\s*[^<\s]|허락됨/.test(l)),
  };
  fs.writeFileSync(BUILT_FILE, JSON.stringify({ id: cid, last: entry, history: [...(prev?.history ?? []), entry] }, null, 2));
  console.log(`  ${ST} 기록 — course.json sha ${sha8(base.courseSha)} · design ${base.design ? sha8(base.design) : '없음'}${entry.forced.length ? ` · --force 로 넘김: ${entry.forced.join('·')}` : ''} → ${BUILT_FILE}`);
  // 일 판 고정: 기록이 끝났으면 고정을 치운다 — 남은 고정이 다음 일을 옛 판에 묶지 않게. 한 일에서 finish 를 또 돌리면 --keep-pin
  if (pin) {
    console.log(`  고정 뒤 새 판 ${moved.length ? `있음(${moved.join('·')}) — 다음 일이 고정 판 ↔ 새 판을 봄` : '없음'}`);
    if (flag('keep-pin')) console.log('  고정 둠(--keep-pin) — 이 일의 다음 finish 도 같은 판, 끝나면 그 finish 가 치움');
    else {
      fs.rmSync(PIN_FILE, { force: true });
      console.log('  고정 풂(이 일 끝)');
    }
  }
  console.log(`\n끝 — ${cid} ${ST} 마무리.`);
}
