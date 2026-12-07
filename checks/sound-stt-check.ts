// 원본: 사내 저장소 remake_site/server/scripts/ops/sound-stt-check.ts (공개본에 맞게 줄임 — DB·소리 칸 목록 대신 course.json 낭독 목록과 미리 적어 둔 받아쓰기)
// 차시 소리 받아쓰기 점검 — 낭독마다 받아쓴 글을 기대 글(낭독 글)과 견줘 다른 것만 가린다.
//   사람이 소리 검수표를 하나씩 듣는 대신 「소리가 글과 안 맞음」(글을 고쳤는데 옛 소리가 남음·다른 소리가 칸에 듦)을 먼저 찾는 용도.
//
// 쓰는 법(저장소 폴더에서): node checks/sound-stt-check.ts <차시ID…> [--pages=3] [--courses=samples/courses] [--issues=<issues.md 사본>]
//   (npx tsx checks/sound-stt-check.ts … 도 됨 — 지워지는 타입 문법만 써서 Node 24 가 바로 돌림)
//   기본 = 미리 적어 둔 받아쓰기 <차시>/transcripts/<소리 파일 이름>.txt (확장자를 뺀 이름.txt 도 찾음) 와 견줌. 소리 파일은 저장소에 없다.
//   --whisper = 실제 소리를 받아씀: <차시>/sounds/<소리 파일 이름>(또는 --sounds=<폴더>)을 sound-stt.py(faster-whisper small, CPU — 토큰 안 씀)로.
//     소리 파일이 없으면 그 줄은 ⚠. 받아쓴 것은 <whisper>/cache/<sha1>.<lang>.json(파일 내용이 같으면 다시 안 받아씀).
//     설치(저장소 밖, 한 번): <whisper 폴더> 에 python -m venv venv → venv 에서 pip install faster-whisper numpy → 모델 small 을 models 에
//     (WhisperModel('small', device='cpu', compute_type='int8', download_root='<whisper>/models')). 폴더는 환경 변수 CP_WHISPER(기본 저장소 옆 tools/whisper).
//   선택: --th=<0~1>(이 점수 아래만 「다름」) --out=<폴더>(보고 md, 기본 CP_WORK/<ID>)
//
// 다름 판정: 점수 = 2·(가장 긴 공통 부분 수열)/(두 글 길이 합). 띄어쓰기·문장부호를 빼고, 숫자는 한자어 읽기(3 → 삼)로 바꿔 견줌.
//   --whisper 는 기계 받아쓰기라 원본처럼 느슨하게(기본 0.5 아래만 다름).
//   미리 적어 둔 받아쓰기는 사람이 고쳐 둔 글이라 정규화한 글이 한 글자라도 다르면 다름(기본 기준 1). 다른 낱말을 줄에 같이 적는다.
// 거름(받아쓰지 않음): 효과음·무음 이름(sfx_·silence·eff_·bgm_), 짧음(기대 글 3자 미만 — 받아쓰기가 지어냄).
// 따로 알림(받아쓰기 없이): 다른 차시 소리(파일 이름 머리가 이 차시 ID 가 아니고 공통 cm_·com_·common_ 도 아님) ⚠,
//   견본 소리(tpl_…)가 낭독 칸에 남음 = 학습자에게 엉뚱한 소리가 남 ✗.
// 받아쓰기 오인식(짧은 숫자 소리 등)은 차시 issues.md 에 「받아쓰기 확인됨: <소리 파일 이름> — <까닭>」 줄 — 그 파일만 다름에서 뺌(⚠ 로 남김).
//
// 출력: 다름마다 「✗ <ID> <쪽>쪽 <낭독 ID> <소리 파일> 점수 … — 기대 「…」 ↔ 받아씀 「…」」, 통과면 「✓ <ID> 받아쓰기 확인 n · 다름 0 …」.
//   끝 코드 0 = 통과(⚠ 있어도), 1 = 다름·견본 소리, 2 = 못 봄(course.json 없음·받아쓰기 도구 없음).
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HERE = import.meta.dirname;
const REPO = path.resolve(HERE, '..');
const args = process.argv.slice(2);
const opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const WHISPER_ON = args.includes('--whisper');
const TH = Number(opt('th') ?? (WHISPER_ON ? 0.5 : 1));
const COURSES = path.resolve(opt('courses') ?? path.join(REPO, 'samples', 'courses'));
const PAGES = (opt('pages') ?? '').split(',').map(Number).filter((n) => n > 0);
const WHISPER = process.env.CP_WHISPER || path.resolve(REPO, '..', 'tools', 'whisper');
const PY = path.join(WHISPER, 'venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const CACHE = path.join(WHISPER, 'cache');
const WORK_ROOT = process.env.CP_WORK || path.join(os.tmpdir(), 'cp-course');

const ids = [...new Set(args.filter((a) => !a.startsWith('--')))];
if (!ids.length) {
  console.log('쓰는 법: node checks/sound-stt-check.ts <차시ID…> [--pages=3] [--courses=samples/courses] [--whisper [--sounds=폴더]] [--th=1] [--issues=파일] [--out=폴더]');
  process.exit(2);
}

// ── 글 맞추기: 숫자 → 한자어 읽기, 문장부호·띄어쓰기 없앰, 영어는 소문자
const D = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
function sino(n: string): string {
  if (n.length > 12) return n;
  let v = Number(n);
  if (v === 0) return '영';
  const units = ['', '만', '억'];
  let out = '';
  for (let u = 0; v > 0; u++, v = Math.floor(v / 10000)) {
    const q = v % 10000;
    if (!q) continue;
    let s = '';
    [1000, 100, 10, 1].forEach((p, i) => {
      const d = Math.floor(q / p) % 10;
      if (d) s += (d === 1 && i < 3 ? '' : D[d]) + ['천', '백', '십', ''][i];
    });
    out = (u === 1 && s === '일' ? '' : s) + units[u] + out;
  }
  return out;
}
function norm(t: string, lang: string): string {
  let s = t.toLowerCase().replace(/(\d),(\d{3})/g, '$1$2');
  if (lang === 'ko') s = s.replace(/\d+/g, (m) => sino(m));
  return s.replace(/[^\p{L}\p{N}]/gu, '');
}
// 가장 긴 공통 부분 수열 길이(글자 또는 낱말 배열)
function lcsTable<T>(A: T[], B: T[]): number[][] {
  const t = [new Array(B.length + 1).fill(0)];
  for (let i = 0; i < A.length; i++) {
    const row = [0];
    for (let j = 0; j < B.length; j++) row.push(A[i] === B[j] ? t[i][j] + 1 : Math.max(t[i][j + 1], row[j]));
    t.push(row);
  }
  return t;
}
function lcs(a: string, b: string): number {
  const A = [...a], B = [...b];
  let prev = new Array(B.length + 1).fill(0);
  for (const ch of A) {
    const cur = [0];
    for (let j = 0; j < B.length; j++) cur.push(ch === B[j] ? prev[j] + 1 : Math.max(prev[j + 1], cur[j]));
    prev = cur;
  }
  return prev[B.length];
}
function score(exp: string, got: string, lang: string): number {
  let a = norm(exp, lang), b = norm(got, lang);
  // 한국어 낭독 속 영어 낱말 — 받아쓰기는 한글로 옮겨 쓰므로 영어를 빼고 기대 글(한글)이 얼마나 들렸는지로
  const mixed = lang === 'ko' && /[a-z]/.test(a);
  if (mixed) {
    a = a.replace(/[a-z]/g, '');
    b = b.replace(/[a-z]/g, '');
    return a.length ? lcs(a, b) / a.length : 1;
  }
  return a.length + b.length ? (2 * lcs(a, b)) / (a.length + b.length) : 1;
}
/** 다른 낱말 — 기대 글에만 있는 낱말 · 받아쓴 글에만 있는 낱말(낱말 단위 공통 부분 수열 밖) */
function wordDiff(exp: string, got: string, lang: string): { miss: string[]; extra: string[] } {
  const A = exp.split(/\s+/).filter(Boolean), B = got.split(/\s+/).filter(Boolean);
  const a = A.map((w) => norm(w, lang)), b = B.map((w) => norm(w, lang));
  const t = lcsTable(a, b);
  const miss: string[] = [], extra: string[] = [];
  let i = a.length, j = b.length;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1]) (i--, j--);
    else if (j > 0 && (i === 0 || t[i][j - 1] >= t[i - 1][j])) extra.unshift(B[--j]);
    else miss.unshift(A[--i]);
  }
  return { miss, extra };
}

// ── issues.md 「받아쓰기 확인됨: <소리 파일 이름> — <까닭>」 — 이름은 확장자가 있든 없든, 이름 안의 하이픈(DEMO-KO-001_…)은 끊지 않음
const AUDIO_EXT = /\.(mp3|wav|ogg|m4a)$/i;
const stem = (n: string) => n.replace(AUDIO_EXT, '');
function sttOk(file: string): Set<string> {
  if (!fs.existsSync(file)) return new Set();
  return new Set([...fs.readFileSync(file, 'utf-8').matchAll(/받아쓰기 확인됨\s*[:：]\s*`?([^\s`]+?)`?(?:\s+(?:—|–|-)|\s*$)/gm)].map((m) => stem(m[1])));
}

// ── 칸 모으기
type Row = { cid: string; page: number; title: string; id: string; sound: string; text: string; lang: 'ko' | 'en'; got?: string; file?: string; sha?: string };
const SFX_RE = /^(sfx_|silence|eff_|bgm_)|_(eff|sfx|bgm)\d*(\.\w+)?$/i;
const COMMON_RE = /^(cm_|com_|common_)/i;
type St = { rows: Row[]; skip: Record<string, number>; noSound: Row[]; noTr: Row[]; foreign: Row[]; sample: Row[]; ok: Set<string> };
const per = new Map<string, St>();
let skipped = 0;
for (const [i, cid] of ids.entries()) {
  const dir = path.join(COURSES, cid);
  const cf = path.join(dir, 'course.json');
  let course: any;
  try {
    course = JSON.parse(fs.readFileSync(cf, 'utf-8').replace(/^﻿/, ''));
  } catch (e) {
    console.log(`· ${cid} 받아쓰기 못 봄(course.json ${fs.existsSync(cf) ? `못 읽음 ${String(e).slice(0, 80)}` : `없음 ${cf}`})`);
    skipped++;
    continue;
  }
  const issues = (i === 0 && opt('issues')) ? path.resolve(opt('issues')!) : path.join(dir, 'issues.md');
  const st: St = { rows: [], skip: { 효과음: 0, 짧음: 0 }, noSound: [], noTr: [], foreign: [], sample: [], ok: sttOk(issues) };
  per.set(cid, st);
  const soundsDir = path.resolve(opt('sounds') ?? path.join(dir, 'sounds'));
  for (const pg of course.pages ?? []) {
    if (PAGES.length && !PAGES.includes(pg.no)) continue;
    for (const n of pg.narration ?? []) {
      const text = String(n?.text ?? '').trim();
      const sound = String(n?.sound ?? '').trim();
      const lang: 'ko' | 'en' = n?.lang === 'en' || n?.lang === 'ko' ? n.lang : /[가-힣]/.test(text) ? 'ko' : 'en';
      const r: Row = { cid, page: pg.no, title: String(pg.title ?? ''), id: String(n?.id ?? ''), sound, text, lang };
      if (!sound) {
        st.noSound.push(r);
        continue;
      }
      if (SFX_RE.test(sound)) {
        st.skip['효과음']++;
        continue;
      }
      // 견본 소리(tpl_…)가 낭독 칸에 남은 것 — 받아쓰기 없이 멈춤
      if (/^tpl_/i.test(sound)) {
        st.sample.push(r);
        continue;
      }
      if (!COMMON_RE.test(sound) && !sound.startsWith(`${cid}_`)) st.foreign.push(r);
      if (norm(text, lang).length < 3) {
        st.skip['짧음']++;
        continue;
      }
      if (WHISPER_ON) {
        const file = path.join(soundsDir, sound);
        if (!fs.existsSync(file)) {
          st.noTr.push({ ...r, file });
          continue;
        }
        st.rows.push({ ...r, file, sha: crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex') });
      } else {
        const tf = [path.join(dir, 'transcripts', `${sound}.txt`), path.join(dir, 'transcripts', `${stem(sound)}.txt`)].find((f) => fs.existsSync(f));
        if (!tf) {
          st.noTr.push(r);
          continue;
        }
        st.rows.push({ ...r, got: fs.readFileSync(tf, 'utf-8').replace(/^﻿/, '').trim() });
      }
    }
  }
}

// ── 받아쓰기(--whisper — 파이썬 한 번, 모델을 한 번만 띄움)
if (WHISPER_ON) {
  const all = [...per.values()].flatMap((p) => p.rows);
  const cacheFile = (r: Row) => path.join(CACHE, `${r.sha}.${r.lang}.json`);
  const todo = all.filter((r) => !fs.existsSync(cacheFile(r)));
  if (todo.length) {
    if (!fs.existsSync(PY)) {
      console.log(`· 받아쓰기 파이썬이 없음: ${PY} (머리 주석의 설치 참고, 또는 --whisper 없이 미리 적어 둔 받아쓰기로)`);
      process.exit(2);
    }
    const jf = path.join(os.tmpdir(), `cp-stt-jobs-${process.pid}.json`);
    fs.writeFileSync(jf, JSON.stringify(todo.map((r) => ({ file: r.file, sha: r.sha, lang: r.lang }))), 'utf8');
    const res = spawnSync(PY, ['-I', '-X', 'utf8', path.join(HERE, 'sound-stt.py'), jf, CACHE], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, PYTHONUTF8: '1', CP_WHISPER: WHISPER } });
    fs.rmSync(jf, { force: true });
    if (res.status !== 0) {
      console.log(`· 받아쓰기 실패(끝 코드 ${res.status})`);
      process.exit(2);
    }
  }
  for (const st of per.values())
    for (const r of st.rows) {
      try {
        r.got = JSON.parse(fs.readFileSync(cacheFile(r), 'utf8')).text;
      } catch {
        /* 못 받아씀 — 아래에서 ⚠ */
      }
    }
}

// ── 비교·보고
const cell = (t: string) => t.replace(/\|/g, '｜').replace(/\s+/g, ' ').trim();
const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
let badCourses = 0;
for (const [cid, st] of per) {
  type Diff = Row & { sc: number; miss: string[]; extra: string[] };
  const diffs: Diff[] = [];
  const okd: Diff[] = [];
  let checked = 0;
  const noGot: Row[] = [];
  for (const r of st.rows) {
    if (r.got == null) {
      noGot.push(r);
      continue;
    }
    checked++;
    const sc = score(r.text, r.got, r.lang);
    if (sc >= TH) continue;
    const d = { ...r, sc, ...wordDiff(r.text, r.got, r.lang) };
    (st.ok.has(stem(r.sound)) ? okd : diffs).push(d);
  }
  diffs.sort((a, b) => a.page - b.page || a.sc - b.sc);
  const what = (d: Diff) => `기대 「${d.miss.join(' ') || '—'}」 ↔ 받아씀 「${d.extra.join(' ') || '—'}」`;
  for (const d of okd) console.log(`⚠ ${cid} ${d.page}쪽 ${d.id} ${d.sound} 점수 ${d.sc.toFixed(2)} — issues.md 「받아쓰기 확인됨」으로 뺌`);
  for (const r of st.foreign) console.log(`⚠ ${cid} ${r.page}쪽 ${r.id} 다른 차시 소리 ${r.sound} — 파일 이름 머리가 ${cid}_ 가 아님(견본·다른 차시 소리가 남았을 수 있음)`);
  for (const r of st.noSound) console.log(`⚠ ${cid} ${r.page}쪽 ${r.id} 소리 칸 없음 — 낭독 글은 있는데 sound 가 비었음`);
  for (const r of st.noTr) console.log(`⚠ ${cid} ${r.page}쪽 ${r.id} ${r.sound} ${WHISPER_ON ? `소리 파일 없음(${r.file})` : '받아쓰기 없음(transcripts/ 에 파일 없음)'} — 견주지 못함`);
  for (const r of noGot) console.log(`⚠ ${cid} ${r.page}쪽 ${r.id} ${r.sound} 못 받아씀 — 견주지 못함`);
  for (const r of st.sample) console.log(`✗ ${cid} ${r.page}쪽 ${r.id} 견본 소리 나는 칸 ${r.sound} — 이 차시 소리로 바꿀 것`);
  for (const d of diffs) console.log(`✗ ${cid} ${d.page}쪽 ${d.id} ${d.sound} 점수 ${d.sc.toFixed(2)} — ${what(d)}`);
  const skipTxt = Object.entries(st.skip).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join('·') || '없음';
  const line = `${cid} 받아쓰기 확인 ${checked} · 다름 ${diffs.length}${okd.length ? `(확인됨 ${okd.length} 뺌)` : ''} · 다른 차시 소리 ${st.foreign.length} · 견본 소리 ${st.sample.length} · 받아쓰기 없음 ${st.noTr.length + noGot.length} · 거름 ${skipTxt} · 기준 ${TH}${WHISPER_ON ? ' · whisper' : ''}${PAGES.length ? ` · 쪽 ${PAGES.join(',')}` : ''}`;
  const bad = diffs.length + st.sample.length;
  if (bad) badCourses++;
  console.log(bad ? `  → ${line} — 소리를 다시 만들거나, 받아쓰기 오인식이면 issues.md 에 「받아쓰기 확인됨: <소리 파일 이름> — <까닭>」` : `✓ ${line}`);
  // 보고 md(다른 것만) — 저장소 밖(CP_WORK/<ID>)
  const out = path.resolve(opt('out') ?? path.join(WORK_ROOT, cid));
  fs.mkdirSync(out, { recursive: true });
  const md = [`# ${cid} 소리 받아쓰기 점검 (${stamp} · 기준 ${TH})`, '', line, '', '점수 = 기대 글(낭독 글)과 받아쓴 글이 같은 정도(0~1, 띄어쓰기·문장부호 빼고 숫자는 한자어 읽기로).', ''];
  if (diffs.length || okd.length) {
    md.push('## 다름', '', '| 쪽 | 낭독 | 파일 | 점수 | 기대 글 | 받아쓴 글 | 확인됨 |', '|---|---|---|---|---|---|---|');
    for (const d of [...diffs, ...okd]) md.push(`| ${d.page} ${cell(d.title)} | ${d.id} | ${d.sound} | ${d.sc.toFixed(2)} | ${cell(d.text)} | ${cell(d.got ?? '')} | ${okd.includes(d) ? '예' : ''} |`);
    md.push('');
  }
  if (st.foreign.length) md.push('## 다른 차시 소리', '', ...st.foreign.map((r) => `- ${r.page}쪽 ${r.id} ${r.sound}`), '');
  if (st.sample.length) md.push('## 견본 소리 나는 칸', '', ...st.sample.map((r) => `- ${r.page}쪽 ${r.id} ${r.sound}`), '');
  fs.writeFileSync(path.join(out, 'sound-stt.md'), md.join('\n'), 'utf8');
}
process.exit(badCourses ? 1 : skipped && !per.size ? 2 : 0);
