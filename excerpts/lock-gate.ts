// 원본: 사내 저장소 server/scripts/lib/lock-gate.ts (공개본에 맞게 줄임)
// 이 파일은 실행되지 않는 발췌입니다. 원본 편집기의 위젯 스크립트 칸에 넣을 글을 찍어 내는 코드라, 그 편집기 없이는 돌지 않습니다.
//
// 학습 완료 게이트와 잠금 알럿 (공통 개발 정책의 「학습 완료 게이트」 「잠금 알럿」 항목)
//   ① 단계 탭(상단 메뉴 프리팹 GNB_TAB_n): 이전 단계(도달한 단계)는 늘 이동, 다음 단계는 지금 단계를 마쳐야 열림(PLAYER.progress.gate — 실행기 모듈이 알려 줌).
//      잠긴 탭 = 회색 채움과 회색 글(정책 화면 #E6E9EB, #A5AEB5). 자물쇠 아이콘은 디자인에 아직 없어 넣지 않음.
//      ※ 앞서 정한 공통 정책 「단계 탭은 표시 전용」을 이 정책이 대신한다.
//   ② 잠금 알럿: 잠긴 단계 탭이나 흐린 다음 단추(파란 화살표 NAV_NEXT_GO, 빨간 ✓ NAV_NEXT)나 아웃트로의 흐린 [학습 완료]를 누르면 누른 곳 근처에 「현재 학습을 먼저 완료해 주세요!」 3초, 닫기 없음, 이동 없음(모양과 자리 = 아래 TIP).
//      개발 회신으로 정한 것: 떠 있는 동안 다시 누르면 3초를 새로 셈, 알럿은 하나만(다른 쪽 것은 숨김), 화면 가장자리면 안쪽으로 밀어 넣음.
//   쓰는 곳: 원본의 DB 고침 도구(상단 메뉴와 이전다음 프리팹을 바로 고침), 프리팹을 다시 만드는 도구(같은 탭 스크립트).
export const TIP_TEXT = '현재 학습을 먼저 완료해 주세요!';
// 디자인 공통 UI 컴포넌트의 「잠금 알럿」 섹션 — 「비활성 탭이나 다음 버튼을 누르면 커서(터치) 근처에 나오고 3초 뒤 저절로 사라짐(닫기 버튼 없음)」
//   부품 모양: 486×80, #2F3B45, 알약(r999), 그림자 검정 18% y 6 흐림 16, 글 44,20 398×40 흰색 Noto Sans KR 700 30px(가운데).
//   자리: 예시 ① = 상단 메뉴 비활성 탭 아래 22px, 탭 오른쪽 끝 맞춤. 예시 ② = 다음 단추 왼쪽 24px, 단추와 같은 가운데 높이.
//   실행기 위젯에는 그림자 값이 없어 화면 div 의 filter 로(문항 엔진 shadow() 와 같은 방법).
//   (한때 알럿을 다른 공통 알림 모양으로 화면 가운데에 띄우도록 잘못 바꾼 적이 있어, 디자인 기준으로 되돌렸다)
export const TIP = { w: 486, h: 80, fill: '#2F3B45', text: '#FFFFFF', font: '30px', radius: 40, below: 22, side: 24, shadow: 'drop-shadow(0 6px 16px rgba(0, 0, 0, 0.18))' };
export const LOCKED = { fill: '#E6E9EB', text: '#A5AEB5' };

/** 상단 메뉴 단계 탭 n 의 Tap — 효과음 줄(/*CP-UI-POP*\/)은 공통 효과음 도구와 같은 꼴 */
export const gnbTap = (n: number) => `// GNB 탭 ${n} — 학습 완료 게이트(공통 개발 정책, lib/lock-gate.ts): 열린 단계면 그 단계 첫 페이지로, 잠긴 단계면 잠금 알럿
var step = PLAYER.progress.steps()[${n - 1}];
var open = (PLAYER.progress.gate ? PLAYER.progress.gate() : [])[${n - 1}];
if (step && !step.now && step.target) {
  if (open) {
    if (window.CP_UI_POP) CP_UI_POP($W('GNB_SFX_POP', undefined, { checkOnly: true }), true); /*CP-UI-POP*/
    PLAYER.nav.goPage(step.target);
  } else if (window.CP_LOCK_TIP) CP_LOCK_TIP($W('GNB_LOCK_TIP', undefined, { checkOnly: true }), getPointerX(), getPointerY(), $W('GNB_TAB_${n}', undefined, { checkOnly: true }));
}
`;

/** 다음 단추(파란 화살표 NAV_NEXT_GO, 빨간 ✓ NAV_NEXT 둘 다) Tap — 그 쪽을 마치기 전(흐린 꺼짐)이면 잠금 알럿 */
export const NEXT_TAP = `// [다음] — 원본 오버레이와 같게 다음 페이지로. 지금 페이지를 마치기 전(흐린 꺼짐)이면 잠금 알럿(공통 개발 정책, lib/lock-gate.ts)
var can = PLAYER.nav.state();
if (PLAYER.has() && !(can.next || (can.last && can.done))) {
  if (window.CP_LOCK_TIP) CP_LOCK_TIP($W('NAV_LOCK_TIP', undefined, { checkOnly: true }), getPointerX(), getPointerY(), [].concat($W('NAV_NEXT_GO', undefined, { checkOnly: true }) || [], $W('NAV_NEXT', undefined, { checkOnly: true }) || []));
} else {
  if (window.CP_UI_POP) CP_UI_POP($W('NAV_SFX_POP', undefined, { checkOnly: true }), true); /*CP-UI-POP*/
  PLAYER.nav.next();
}
`;

/** 상단 메뉴 DRAW 의 탭 색 두 줄을 게이트 반영으로(잠긴 탭 회색) */
export const DRAW_OLD = `    set(tab, 'fillStyle', step.now ? GNB_THEME.line : GNB_THEME.light);
    set(tab, 'textColor', step.now ? '#FFFFFF' : '#000000');`;
export const DRAW_NEW = `    // 학습 완료 게이트(lib/lock-gate.ts) — 잠긴 단계 = 회색(공통 개발 정책)
    var locked = !step.now && gate[n - 1] === false;
    set(tab, 'fillStyle', step.now ? GNB_THEME.line : locked ? '${LOCKED.fill}' : GNB_THEME.light);
    set(tab, 'strokeStyle', locked ? '${LOCKED.fill}' : GNB_THEME.line);
    set(tab, 'textColor', step.now ? '#FFFFFF' : locked ? '${LOCKED.text}' : '#000000');`;
export const DRAW_STEPS_OLD = `  var steps = PLAYER.progress.steps();
  for (var n = 1; n <= 20; n++) {`;
export const DRAW_STEPS_NEW = `  var steps = PLAYER.progress.steps();
  var gate = PLAYER.progress.gate ? PLAYER.progress.gate() : [];
  for (var n = 1; n <= 20; n++) {`;

/** 쪽이 바뀌면 떠 있던 알럿을 숨긴다 — 프리팹 Custom Event 의 신호 줄 바로 뒤에 */
export const HIDE_ON_PAGE = `if (sig && sig.kind === 'page' && window.CP_LOCK_TIP) CP_LOCK_TIP(null); // 쪽이 바뀌면 잠금 알럿 숨김(lib/lock-gate.ts)`;

/** 페이지 틀이 잠금 알럿을 부탁하는 신호 — 페이지는 fireEvent('Custom Event', 'lock.tip') 만(프리팹 위젯을 직접 잡지 않음), 이전다음 프리팹이 누른 곳 근처에 띄운다
 *  (아웃트로 페이지 틀의 흐린 [학습 완료] — 다음 단추 규칙 공지) */
export const TIP_SIGNAL = 'lock.tip';
export const TIP_ON_SIGNAL = `if (Event.param === '${TIP_SIGNAL}' && window.CP_LOCK_TIP) CP_LOCK_TIP($W('NAV_LOCK_TIP', undefined, { checkOnly: true }), getPointerX(), getPointerY()); // 페이지 틀이 부탁한 잠금 알럿(lib/lock-gate.ts)`;
/** 같은 신호를 상단 메뉴가 받는 줄 — 이전다음이 없는 쪽(차시 소개의 흐린 [학습 시작])에서만 상단 메뉴 알럿으로.
 *  이전다음이 있는 쪽은 위 줄(이전다음 프리팹)이 띄우므로 상단 메뉴는 가만히(알럿이 둘 뜨지 않게) */
export const GNB_TIP_ON_SIGNAL = `if (Event.param === '${TIP_SIGNAL}' && window.CP_LOCK_TIP && ![].concat($W('NAV_LOCK_TIP', undefined, { checkOnly: true }) || []).length) CP_LOCK_TIP($W('GNB_LOCK_TIP', undefined, { checkOnly: true }), getPointerX(), getPointerY()); // 이전다음이 없는 쪽(차시 소개)의 잠금 알럿(lib/lock-gate.ts)`;

/** 페이지 Page Load 에 붙이는 알럿 함수 — 두 프리팹이 같은 것을 둔다(먼저 정의된 것을 그대로 씀) */
export const TIP_FN = `/*CP-LOCK-TIP*/
// 잠금 알럿(공통 개발 정책, 디자인 공통 UI 「잠금 알럿」, 도구 lib/lock-gate.ts) — CP_LOCK_TIP(알럿 위젯, 누른 x, 누른 y, 누른 단추): 누른 곳 근처에 3초, 다시 부르면 3초를 새로.
//   누른 단추(위젯이나 위젯 목록 — 보이는 것을 씀)가 있으면: 화면 위쪽 단추(상단 메뉴 탭) = 단추 아래 ${TIP.below}px, 오른쪽 끝 맞춤. 아래쪽 단추(다음) = 단추 왼쪽 ${TIP.side}px, 같은 가운데 높이(왼쪽이 좁으면 오른쪽).
//   단추가 없으면(페이지 틀 신호 lock.tip) 누른 자리 위(위쪽 절반이면 아래). 화면(1920×1080) 밖으로 나가지 않게 안쪽으로 민다.
//   알럿은 하나만 — 다른 프리팹의 알럿이 떠 있으면 숨긴다. CP_LOCK_TIP(null) = 숨김(쪽이 바뀔 때).
window.CP_LOCK_TIP = function (r, x, y, b) {
  try {
    var st = (window.__cpLockTip = window.__cpLockTip || { w: null, t: 0, el: {} });
    var w = Array.isArray(r) ? r[0] : r;
    if (st.w && st.w !== w) st.w.set('visibility', 'hidden');
    st.t++;
    st.w = w;
    if (!w) return;
    var tw = ${TIP.w};
    var th = ${TIP.h};
    var box = null;
    var bs = [].concat(b || []);
    for (var pass = 0; pass < 2 && !box; pass++) {
      for (var i = 0; i < bs.length && !box; i++) {
        try {
          var bw = Number(bs[i].get('w'));
          if (bw > 0 && (pass === 1 || bs[i].get('visibility') !== 'hidden')) {
            box = { x: Number(bs[i].get('x')), y: Number(bs[i].get('y')), w: bw, h: Number(bs[i].get('h')) };
          }
        } catch (e) {}
      }
    }
    var nx;
    var ny;
    if (box) {
      if (box.y + box.h / 2 < 540) {
        nx = box.x + box.w - tw;
        ny = box.y + box.h + ${TIP.below};
      } else {
        nx = box.x - ${TIP.side} - tw;
        ny = box.y + box.h / 2 - th / 2;
        if (nx < 16) nx = box.x + box.w + ${TIP.side};
      }
    } else {
      var px = Number(x);
      var py = Number(y);
      if (!(px >= 0)) px = 960;
      if (!(py >= 0)) py = 540;
      nx = px - tw / 2;
      ny = py < 540 ? py + 50 : py - th - 50;
    }
    nx = Math.round(Math.max(16, Math.min(1920 - tw - 16, nx)));
    ny = Math.round(Math.max(16, Math.min(1080 - th - 16, ny)));
    w.set('x', nx);
    w.set('y', ny);
    w.set('visibility', 'visible');
    try {
      var el = st.el[w.id];
      if (!el || !el.isConnected) {
        el = null;
        var all = document.getElementsByTagName('div');
        for (var j = 0; j < all.length && !el; j++) if (all[j].playerOID === w.id) el = all[j];
        st.el[w.id] = el;
      }
      if (el) el.style.filter = '${TIP.shadow}';
    } catch (e) {}
    var my = st.t;
    window.setTimeout(function () {
      if (st.t === my && st.w === w) {
        try {
          w.set('visibility', 'hidden');
        } catch (e) {}
        st.w = null;
      }
    }, 3000);
  } catch (e) {}
};
/*/CP-LOCK-TIP*/
`;

/** 상단 메뉴 Page Load(Prefab Create) — 쪽을 처음 만들 때 이미 열린 단계 탭을 바로 연분홍으로
 *  빌드가 이 쪽 단계 뒤 탭을 잠금 회색으로 그려 두므로, 이어 하기 등으로 앞 쪽을 처음 열 때 도달한 단계가 한 프레임 회색으로 보였다가
 *  오버레이 신호(drawGnb) 뒤에 연분홍이 됐다. 회색으로 그려진 탭 중 gate() 가 열린 것만 칠함 — 지금 단계 모양은 건드리지 않음(신호 뒤 drawGnb 가 맞춤).
 *  GNB_THEME 줄은 빌드가 차시 과목 색으로 바꾼다(빌드의 GNB_THEME 정규식 — 줄 모양을 바꾸지 말 것) */
export const EARLY_FN = `/*CP-GNB-EARLY*/
// 쪽을 만들 때 이미 열린(도달한) 단계 탭은 바로 과목 연한 색으로 — 빌드는 이 쪽 단계 뒤 탭을 잠금 회색으로 그려 둠(도구 lib/lock-gate.ts)
var GNB_THEME = {"line":"#FF7289","light":"#FFF0F3"};
try {
  if (window.PLAYER && PLAYER.has() && PLAYER.progress.gate) {
    var gate = PLAYER.progress.gate();
    for (var n = 1; n <= 20; n++) {
      var r = $W('GNB_TAB_' + n, undefined, { checkOnly: true });
      var tab = Array.isArray(r) ? r[0] : r;
      if (!tab) break;
      if (gate[n - 1] && tab.get('fillStyle') === '${LOCKED.fill}') {
        tab.set('fillStyle', GNB_THEME.light);
        tab.set('strokeStyle', GNB_THEME.line);
        tab.set('textColor', '#000000');
      }
    }
  }
} catch (e) {}
/*/CP-GNB-EARLY*/
`;
