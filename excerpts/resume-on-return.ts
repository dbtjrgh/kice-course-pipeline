// 원본: 사내 저장소 server/scripts/lib/resume-on-return.ts (공개본에 맞게 줄임)
// 이 파일은 실행되지 않는 발췌입니다. 원본 편집기의 페이지 스크립트 글에 블록을 끼워 넣는 코드라, 그 편집기 없이는 돌지 않습니다.
//
// 쪽을 떠났다 돌아오면 하던 차례를 잇는다 (할 일 목록 「쪽을 떠났다 오면 활동이 멈춤」, 수학 차시 활동 쪽에서 재현)
//   까닭: 페이지 틀 공통 머리는 떠날 때(Page Pause) 낭독 차례(P.q)와 연출 중 표시(P.fb)를 비우고 P.gen 을 올려 기다리던 after() 일을 버린다.
//   돌아올 때는 Page Run 만 오고(Page Create 는 다시 안 옴) 아무도 이어 주지 않아, 차례 끝에서 풀어 주던 잠금(P.lock, @ready, 팝업 닫기, 1단계에서 2단계로 넘김)이 영영 걸린 채로 남았다.
//   고침: 떠날 때 하던 낭독, 남은 차례, 연출 중 표시, 기다리던 after() 일을 P.rsm 에 남기고, Page Run 때 이어 간다(끊긴 낭독은 처음부터).
//   - 차시 도구 공통 머리(courses/*/fabgen.mts PRE, PRE_END): 감싼 after 와 떠날 때 기록 = Page Pause|Create 블록 바로 앞, 이어 가기 = 공통 끝(const ended) 바로 앞.
//     활동 코드의 ACT.* 가 다 정해진 뒤라야 '@동작' 이 돈다(PRE_END 머리 주석과 같은 까닭).
//   - 문항 엔진(tpl-quiz.ts): 이벤트 머리(const ended) 바로 앞에 셋 다(그 위에 ACT 가 다 있고, 아래에서 Page Pause 가 stopAll 한다).
//   쓰는 곳: 원본의 DB 고침 도구(DB 페이지 틀 + --src 로 원본). 타이머 정리 도구(lib/timer-free.ts)의 after() 를 그대로 두고 바깥에서 감싼다.

const MARK = '/*CP-RESUME*/';
const MARK_RUN = '/*CP-RESUME-RUN*/';

const COURSE_PAUSE = /^([ \t]*)if \(!e\.target && \(e\.type === 'Page Pause' \|\| e\.type === 'Page Create'\)\) \{[ \t]*$/m;
const QUIZ_PAUSE = /^[ \t]*if \(!e\.target && e\.type === 'Page Pause'\) \{\r?\n[ \t]*P\.gen = \(P\.gen \|\| 0\) \+ 1;\r?\n[ \t]*stopAll\(\);/m;
const ENDED = /^([ \t]*)const ended = e\.type === 'Media' && !!e\.target && e\.param === 'EndNormal';[ \t]*$/m;

/** 끊긴 차례 기억 — function stopAll 이 있는 스크립트에만(그 밖에는 빼고 넣음) */
const CUT = `// 쪽을 옮기는 단추가 옮기기 직전에 stopAll() 로 차례를 비우면(차시 정리 [다시 보기] 등) 떠날 때 남길 것이 없어 돌아와도 잇지 못했다
//   (낭독 중 [다시 보기]로 나갔다 오면 [학습 완료]가 안 켜진 검수) — 끊기 전 차례를 기억해 두고, 1.5초 안에 떠나면 그것을 남긴다
const stopAllRaw = stopAll;
stopAll = function () {
  if (!(!e.target && (e.type === 'Page Pause' || e.type === 'Page Create')) && (P.cur || (P.q && P.q.length)))
    P.cut = { cur: P.cur || '', q: (P.q || []).slice(), fb: !!P.fb, at: Date.now() };
  stopAllRaw();
};
`;

/** 감싼 after + 떠날 때 기록 */
const SAVE_FULL = `${MARK}
// 쪽을 떠났다 돌아오면 하던 차례를 잇는다(도구 lib/resume-on-return.ts) — 떠날 때 낭독, 남은 차례, 연출 중 표시, 기다리던 after() 일을 P.rsm 에 남긴다.
//   예전에는 떠날 때 다 버리고 돌아와도(Page Run) 이어 주지 않아, 차례 끝에서 풀던 잠금(끌기, 다음 단추)이 영영 걸렸다.
const afterRaw = after;
after = function (ms, fn) {
  if (P.twg !== P.gen) {
    P.tw = [];
    P.twg = P.gen;
  }
  const job = { at: Date.now() + ms, fn: fn };
  P.tw.push(job);
  const ok = afterRaw(ms, function () {
    const i = P.tw.indexOf(job);
    if (i >= 0) P.tw.splice(i, 1);
    fn();
  });
  if (!ok && P.tw.indexOf(job) >= 0) P.tw.splice(P.tw.indexOf(job), 1);
  return ok;
};
${CUT}if (!e.target && e.type === 'Page Pause') {
  const rnow = Date.now();
  const cut = !P.cur && !(P.q && P.q.length) && P.cut && rnow - P.cut.at < 1500 ? P.cut : null;
  P.cut = null;
  P.rsm = {
    cur: cut ? cut.cur : P.cur || '',
    q: (cut ? cut.q : P.q || []).slice(),
    fb: cut ? cut.fb : !!P.fb,
    tw:
      P.twg === P.gen
        ? (P.tw || []).map(function (j) {
            return { ms: Math.max(60, j.at - rnow), fn: j.fn };
          })
        : [],
  };
}
if (!e.target && e.type === 'Page Create') P.rsm = P.cut = null;
/*/CP-RESUME*/
`;

/** 돌아오면 이어 가기 */
const RUN = `${MARK_RUN}
// 떠났다 돌아오면(Page Run) 위 CP-RESUME 이 남긴 차례를 잇는다 — 끊긴 낭독은 처음부터, 기다리던 일은 남은 시간 뒤에.
//   낭독 중이 아니고 기다리던 일이 있으면 그 일이 차례를 잇는다(step) — 두 번 잇지 않게 차례만 돌려놓는다.
if (!e.target && e.type === 'Page Run' && P.rsm) {
  const rs = P.rsm;
  P.rsm = null;
  P.waitHint = false; // 문항 엔진 — 힌트 창은 떠날 때 닫히므로 「닫기 기다림」도 푼다(남으면 나중 닫기 신호가 차례를 두 번 잇는다)
  for (const j of rs.tw) after(j.ms, j.fn);
  // 끊긴 소리가 정오답 피드백이나 효과음이면 다시 틀지 않고 남은 차례만 잇는다(정답 피드백 중 쪽을 옮겼다 오면 피드백이 다시 나온 검수)
  if (/^(FB5?_|Q_V_(OK|PRAISE|RETRY|ANSWER)|Q_SFX_|SFX_|V_(OK|RETRY|PRAISE)(_|$))/.test(rs.cur || '')) rs.cur = '';
  if (rs.cur || !rs.tw.length) {
    if (rs.cur || rs.q.length || rs.fb) seq((rs.cur ? [rs.cur] : []).concat(rs.q), rs.fb);
  } else {
    P.q = rs.q;
    P.fb = rs.fb;
  }
}
/*/CP-RESUME-RUN*/
`;

const indent = (s: string, ind: string) =>
  s
    .split('\n')
    .map((l) => (l ? ind + l : l))
    .join('\n');

export type ResumeKind = 'course' | 'quiz' | '';

/** 어느 꼴인가 — 차시 도구 공통 머리 / 문항 엔진 / 해당 없음 */
export function resumeKind(src: string): ResumeKind {
  if (!ENDED.test(src)) return '';
  if (COURSE_PAUSE.test(src)) return 'course';
  if (QUIZ_PAUSE.test(src)) return 'quiz';
  return '';
}

/** 이미 넣은 블록(표시 줄 사이)을 지금 판으로 바꾼다 — 들여쓰기는 그 자리 것 */
function refresh(src: string, open: string, body: string): string {
  const close = open.replace('/*', '/*/');
  const a = src.indexOf(open);
  const b = a < 0 ? -1 : src.indexOf(close, a);
  if (b < 0) return src;
  const ls = src.lastIndexOf('\n', a) + 1;
  let le = src.indexOf('\n', b);
  le = le < 0 ? src.length : le + 1;
  return src.slice(0, ls) + indent(body, src.slice(ls, a)) + src.slice(le);
}

/** 떠났다 돌아오면 이어 가기를 넣는다. 이미 있으면 지금 판으로 바꾸고, 해당 없으면 그대로 */
export function patchResume(src: string): string {
  const SAVE = /function stopAll\(/.test(src) ? SAVE_FULL : SAVE_FULL.replace(CUT, '');
  if (src.includes(MARK)) return refresh(refresh(src, MARK, SAVE), MARK_RUN, RUN);
  const kind = resumeKind(src);
  if (kind === 'course') {
    const a = COURSE_PAUSE.exec(src)!;
    const out = src.slice(0, a.index) + indent(SAVE, a[1]) + src.slice(a.index);
    const b = ENDED.exec(out)!;
    if (b.index < a.index) throw new Error('공통 끝(const ended)이 Page Pause 블록보다 앞에 있습니다');
    return out.slice(0, b.index) + indent(RUN, b[1]) + out.slice(b.index);
  }
  if (kind === 'quiz') {
    const b = ENDED.exec(src)!;
    return src.slice(0, b.index) + indent(SAVE + RUN, b[1]) + src.slice(b.index);
  }
  return src;
}

/** after() 는 있는데 이 고침을 못 넣는 스크립트인가(알림용) */
export function hasAfterButNoAnchor(src: string): boolean {
  return /function after\(ms, fn\)/.test(src) && !src.includes(MARK) && !resumeKind(src);
}
