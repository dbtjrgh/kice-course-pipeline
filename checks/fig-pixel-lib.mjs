// 원본: 사내 저장소 remake_site/server/scripts/ops/fig-pixel-lib.mjs (공개본에 맞게 줄임)
// 화면 대 Figma 픽셀 대조(fig-pixel-check.mjs)와 끝까지 풀기(solve-walk.mjs --state-shots)가 같이 쓰는 실행 창 안 함수
//   둘 다 실행 창(runtime/stage.html) 안에서 frame.evaluate(fn, arg) 로 부른다 — 바깥 변수를 쓰지 않음(함수마다 자급).
//   화면 계약: window.courseFile.pages[pid].objects["<pid>:<이름>"] = { name, type, … } · 공통 부품은 courseFile.common.objects["common:<이름>"]
//             무대 #stage(1920×1080 을 transform 으로 줄임) · 위젯 div.w[data-oid][data-name][data-page] · 실행 상태 window.PLAYER.state(pid)

/** 그 쪽(+공통 부품) 보이는 위젯 상자(1920 좌표)·글·글 색 */
export function domBoxes(pid) {
  const F = window.courseFile;
  const stage = document.getElementById('stage');
  const sb = stage.getBoundingClientRect();
  const k = 1920 / (sb.width || 1920);
  // 같은 oid 가 붙은 div 가 여럿이면(앞서 연 쪽 사본 등) oid 마다 보이는(크기 있는) 것 중 가장 안쪽(뒤)을 고름
  const divs = {};
  for (const d of document.querySelectorAll('div.w[data-oid]')) (divs[d.dataset.oid] ??= []).push(d);
  const pick = (id) => { const l = divs[id]; if (!l) return null; return l.findLast((d) => d.offsetWidth > 1 && (!d.checkVisibility || d.checkVisibility({ opacityProperty: true, visibilityProperty: true }))) || null; };
  const out = [];
  for (const [p, objs] of [[pid, (F && F.pages && F.pages[pid] && F.pages[pid].objects) || {}], ['common', (F && F.common && F.common.objects) || {}]]) {
    for (const [id, o] of Object.entries(objs)) {
      const d = pick(id);
      if (!o || !d || o.type === 'sound') continue;
      if (d.checkVisibility && !d.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const r = d.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const box = { x: (r.left - sb.left) * k, y: (r.top - sb.top) * k, w: r.width * k, h: r.height * k };
      if (box.x + box.w <= 0 || box.y + box.h <= 0 || box.x >= 1920 || box.y >= 1080) continue;
      const txt = (d.innerText || '').trim();
      let col = '';
      if (txt) {
        let inner = d;
        for (const e of d.querySelectorAll('*')) if ((e.textContent || '').trim() === (d.textContent || '').trim()) inner = e;
        col = getComputedStyle(inner).color;
      }
      out.push({ id, k: o.name || '', wgt: o.type || '', ov: p === 'common', ...box, t: txt, col, fs: parseFloat(d.style.fontSize) || null });
    }
  }
  return { k, out };
}

/** 그 쪽 실행 상태(PLAYER.state(pid)) — 검수 등록 때 남기는 상태와 같은 꼴의 글(짧게 자름) */
export function pageState(pid) {
  let raw = null;
  try { raw = window.PLAYER && window.PLAYER.state ? window.PLAYER.state(pid) : null; } catch { raw = null; }
  if (!raw || typeof raw !== 'object') return '';
  const plain = (v, d) => {
    if (v === null || ['number', 'string', 'boolean'].includes(typeof v)) return v;
    if (Array.isArray(v)) return d < 3 ? v.slice(0, 40).map((x) => plain(x, d + 1)) : undefined;
    if (typeof v === 'object' && d < 3) return Object.fromEntries(Object.entries(v).flatMap(([k, x]) => (typeof x === 'function' ? [] : [[k, plain(x, d + 1)]])));
    return undefined;
  };
  try { return JSON.stringify(plain(raw, 0)).slice(0, 4000); } catch { return ''; }
}

/** 화면 상태 표지(보이는 위젯·자리·글·불투명도) — 바뀌지 않으면 같은 화면 */
export function stateSig(arg) {
  const { pid, chrome } = typeof arg === 'string' ? { pid: arg } : arg;
  const re = chrome ? new RegExp(chrome) : null;
  const F = window.courseFile;
  const objs = (F && F.pages && F.pages[pid] && F.pages[pid].objects) || {};
  const divs = {};
  for (const d of document.querySelectorAll('div.w[data-oid]')) if (objs[d.dataset.oid] && d.offsetWidth > 1 && (!d.checkVisibility || d.checkVisibility({ opacityProperty: true, visibilityProperty: true }))) divs[d.dataset.oid] = d;
  const parts = [];
  for (const id of Object.keys(divs).sort()) {
    const d = divs[id];
    if (re && re.test((objs[id] && objs[id].name) || '')) continue; // 공통 부품(어포던스 손가락 등 늘 움직임)은 안 봄
    // 자리는 배치 값(offset — 확대·되풀이 확대 transform 과 상관없음)으로
    if (d.offsetWidth < 2 || d.offsetHeight < 2) continue;
    const op = Math.round(parseFloat(getComputedStyle(d).opacity) * 4);
    parts.push(`${id}:${Math.round(d.offsetLeft / 4)},${Math.round(d.offsetTop / 4)},${Math.round(d.offsetWidth / 4)},${Math.round(d.offsetHeight / 4)},${op},${(d.innerText || '').slice(0, 30)}`);
  }
  return parts.join('|');
}


/** 지금 작은 확대(낭독 짝 103%·되풀이 확대 단추, 회전 없음)가 걸린 보이는 위젯 — [{ id, k, s(배율), x, y, w, h(1920 좌표, 확대 뒤 상자) }]
 *  arg.chrome = 공통 부품 이름 정규식(뺌). 공개본 실행기에는 확대 연출이 없어 보통 빈 목록 */
export function scaledList(arg) {
  const st = document.getElementById('stage');
  if (!st) return [];
  const { chrome } = arg || {};
  const F = window.courseFile;
  const re = chrome ? new RegExp(chrome) : null;
  const sb = st.getBoundingClientRect();
  const k = 1920 / (sb.width || 1920);
  const nameOf = (id) => { const pg = String(id).split(':')[0]; if (pg === 'common') return 'OVERLAY'; const o = F && F.pages[pg] && F.pages[pg].objects[id]; return (o && o.name) || ''; };
  const out = [];
  for (const el of st.querySelectorAll('div.w[data-oid]')) {
    if (el.offsetWidth < 2) continue;
    const tf = getComputedStyle(el).transform;
    const m = tf && /^matrix\(([^)]+)\)$/.exec(tf);
    if (!m) continue;
    const [a, b, c, d] = m[1].split(',').map(Number);
    if (!(Math.abs(b) < 1e-3 && Math.abs(c) < 1e-3 && Math.abs(a - d) < 1e-3 && Math.abs(a - 1) >= 0.002 && a > 0.95 && a < 1.08)) continue;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const name = nameOf(el.dataset.oid);
    if (re && (name === 'OVERLAY' || re.test(name))) continue;
    const r = el.getBoundingClientRect();
    out.push({ id: el.dataset.oid, k: name, s: Math.round(a * 1000) / 1000, x: (r.left - sb.left) * k, y: (r.top - sb.top) * k, w: r.width * k, h: r.height * k });
  }
  return out;
}
