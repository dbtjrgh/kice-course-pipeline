// 공개본용으로 새로 씀 — 작은 미리보기 실행기. 점검기(checks/)가 부르는 만큼만 흉내 낸다.
//   course.json 을 1920×1080 무대에 그리고: 단추 누르기 · 끌어 놓기 · 정답/오답 · 쪽 완료(다음 단추 열림) · 낭독 차례(무음 소리로 「재생 중」만)
//   · 낭독 중 잠금 · 오답 흐림 · 잠긴 다음 단추 알럿 3초 · 쪽을 떠났다 오면 하던 차례 잇기.
//
// 점검기와의 약속(화면 계약)
//   window.courseFile = { id, size, pages: { "<pid>": { no, kind, title, done, need, wrong, script, objects: { "<oid>": { name, type, events[], page, text } } } },
//                         common: { objects: {...} } }       pid = 쪽 번호 글("1"…), oid = "<pid>:<위젯 이름>" · 공통 부품은 "common:<이름>"
//   DOM: 무대 #stage(1920×1080 을 transform 으로 줄임), 위젯 div.w[data-oid][data-name][data-page], 끌기 켜짐 = data-drag="on"
//        소리 = 숨은 소리 위젯(V_<낭독 id>, 공통 SFX_OK·SFX_NG) 안의 <audio> — /sound/<파일>?sec=<초> 무음 WAV
//   window.PLAYER = { nav: { state() → {done, next, last, page}, goPage(pid), reset(pid) }, state(pid) → 그 쪽 실행 상태(평범한 객체) }
//   바깥 창(index.html)에 postMessage: {cp:'pageRun', pid} (쪽이 열릴 때) · {cp:'log', level:'error', msg:'[Error On click <이름>] …'} (위젯 스크립트 예외 — 콘솔에는 안 냄)
//   바깥 창에서 받음: {cp:'goto', pid}
(() => {
  const q = new URLSearchParams(location.search);
  const COURSE = q.get('course') || '';
  const START = String(q.get('page') || '1');
  const stage = document.getElementById('stage');
  const GRAY = '#EEF1F6';
  const LINE = '#B5BFCE';
  const BG = [238, 241, 246];
  const INK = [34, 34, 34];
  const TIP_TEXT = '현재 학습을 먼저 완료해 주세요!';

  const fit = () => { stage.style.transform = `scale(${Math.min(innerWidth / 1920, innerHeight / 1080)})`; };
  addEventListener('resize', fit);
  fit();

  const post = (m) => { try { parent.postMessage(m, '*'); } catch { /* 바깥 창 없음 */ } };
  const logErr = (msg) => post({ cp: 'log', level: 'error', msg });

  let doc = null;
  let cur = null; // 지금 쪽 pid
  const pageOf = {}; // pid → course.json 쪽
  const S = {}; // pid → 실행 상태
  const layers = {}; // pid → 쪽 div
  const F = (window.courseFile = { id: COURSE, size: [1920, 1080], pages: {}, common: { objects: {} } });

  // ── 소리 ──
  const secOf = (text) => Math.min(8, Math.max(1.2, String(text || '').length * 0.09)); // 글 길이에 비례한 가짜 길이
  let gen = 0;
  let playing = null;
  function stopSound() {
    gen++;
    if (playing) { try { playing.pause(); } catch { /* 그대로 */ } }
    playing = null;
  }
  /** 낭독 하나 — 끝나면 cb. 소리가 안 나는 환경이면(재생 위치가 2초 넘게 안 움직임) 멈추고 끝난 것으로 */
  function play(a, cb) {
    stopSound();
    const g = gen;
    playing = a;
    let last = -1, still = 0;
    const done = () => { if (g !== gen) return; clearInterval(watch); playing = null; if (cb) cb(); };
    const watch = setInterval(() => {
      if (g !== gen) return clearInterval(watch);
      if (a.currentTime === last) still += 500; else { still = 0; last = a.currentTime; }
      if (still >= 2000) { try { a.pause(); } catch { /* 그대로 */ } done(); }
    }, 500);
    a.onended = done;
    try { a.currentTime = 0; } catch { /* 아직 못 읽음 */ }
    const p = a.play();
    if (p && p.catch) p.catch(() => setTimeout(done, Number(a.dataset.sec || 1) * 1000));
  }
  function sfx(name) {
    const a = document.querySelector(`.w[data-oid="common:${name}"] audio`);
    if (!a) return;
    try { a.currentTime = 0; } catch { /* 그대로 */ }
    const p = a.play();
    if (p && p.catch) p.catch(() => {});
  }
  const audioOf = (pid, id) => document.querySelector(`.w[data-oid="${pid}:V_${id}"] audio`);

  // ── 위젯 만들기 ──
  function record(pid, w, common) {
    const page = common ? 'common' : pid;
    const events = w.type === 'button' || w.type === 'nav' ? ['click'] : w.type === 'drag' ? ['drag'] : w.type === 'drop' ? ['drop'] : [];
    return { name: w.id, type: w.type, events, page, text: w.text || '' };
  }
  function mk(layer, page, w, cls = '') {
    const d = document.createElement('div');
    d.className = `w ${w.type} ${cls}`.trim();
    d.dataset.oid = `${page}:${w.id}`;
    d.dataset.name = w.id;
    d.dataset.page = page;
    Object.assign(d.style, { left: `${w.x}px`, top: `${w.y}px`, width: `${w.w}px`, height: `${w.h}px`, fontSize: `${w.font || 36}px` });
    if (typeof w.text === 'string') { const s = document.createElement('span'); s.textContent = w.text; d.appendChild(s); }
    if (w.hidden) d.classList.add('hidden');
    layer.appendChild(d);
    return d;
  }
  function soundWidget(layer, page, name, file, sec) {
    const d = mk(layer, page, { id: name, type: 'sound', x: 0, y: 0, w: 1, h: 1 });
    const a = document.createElement('audio');
    a.preload = 'auto';
    a.dataset.sec = String(sec);
    a.src = `/sound/${encodeURIComponent(file)}?sec=${sec.toFixed(2)}`;
    d.appendChild(a);
  }
  function buildCommon() {
    const L = document.createElement('div');
    L.className = 'page';
    L.id = 'common';
    L.style.zIndex = 10;
    L.style.pointerEvents = 'none';
    stage.appendChild(L);
    const parts = [
      { id: 'GNB_TITLE', type: 'gnb', x: 40, y: 20, w: 1200, h: 60, font: 32, text: '' },
      { id: 'NAV_PREV', type: 'nav', x: 1640, y: 960, w: 110, h: 90, font: 30, text: '이전' },
      { id: 'NAV_NEXT', type: 'nav', x: 1770, y: 960, w: 110, h: 90, font: 30, text: '다음' },
      { id: 'LOCK_TIP', type: 'tip', x: 1260, y: 965, w: 486, h: 80, font: 30, text: TIP_TEXT },
    ];
    for (const w of parts) {
      const d = mk(L, 'common', w, w.id === 'LOCK_TIP' ? 'off' : '');
      d.style.pointerEvents = w.type === 'nav' ? 'auto' : 'none';
      F.common.objects[`common:${w.id}`] = record(null, w, true);
    }
    for (const n of ['SFX_OK', 'SFX_NG']) { soundWidget(L, 'common', n, `${n}.wav`, 0.4); F.common.objects[`common:${n}`] = { name: n, type: 'sound', events: [], page: 'common', text: '' }; }
  }
  function buildPage(pid) {
    const P = pageOf[pid];
    const L = document.createElement('div');
    L.className = 'page';
    L.dataset.pid = pid;
    stage.insertBefore(L, document.getElementById('common'));
    layers[pid] = L;
    for (const n of P.narration || []) soundWidget(L, pid, `V_${n.id}`, n.sound, secOf(n.text));
    for (const w of P.widgets || []) mk(L, pid, w, w.choice ? 'choice' : '');
  }

  // ── 쪽 상태·차례 ──
  const st = (pid) => (S[pid] ??= { started: false, q: [], cur: null, locked: true, done: false, placed: 0, filled: {}, clicked: [], wrong: [] });
  const autos = (P) => (P.narration || []).filter((n) => n.auto !== false).map((n) => n.id);
  const nos = () => doc.pages.map((p) => String(p.no));
  function navState() {
    const s = cur && S[cur];
    const list = nos();
    const last = list.indexOf(cur) === list.length - 1;
    const done = !!(s && s.done);
    return { done, next: done && !last, last, page: cur };
  }
  function refreshNav() {
    const n = navState();
    const next = document.querySelector('.w[data-oid="common:NAV_NEXT"]');
    const prev = document.querySelector('.w[data-oid="common:NAV_PREV"]');
    next.classList.toggle('dim', !n.next);
    next.classList.toggle('hidden', n.last);
    prev.classList.toggle('hidden', nos().indexOf(cur) === 0);
  }
  function setDone(pid) {
    st(pid).done = true;
    if (pid === cur) refreshNav();
  }
  function unlock(pid) {
    const s = st(pid);
    s.locked = false;
    const P = pageOf[pid];
    for (const w of P.widgets || []) if (w.type === 'drag' && !Object.values(s.filled).includes(w.id)) layers[pid].querySelector(`.w[data-name="${w.id}"]`).dataset.drag = 'on';
    if (!P.done || P.done === 'narration') setDone(pid);
  }
  function runQueue(pid) {
    const s = st(pid);
    if (cur !== pid) return;
    if (!s.q.length) { s.cur = null; if (s.locked) unlock(pid); return; }
    const id = s.q.shift();
    s.cur = id;
    const a = audioOf(pid, id);
    if (!a) { s.cur = null; return runQueue(pid); }
    play(a, () => { s.cur = null; runQueue(pid); });
  }
  let tipT = 0;
  function hideTip() { clearTimeout(tipT); document.querySelector('.w[data-oid="common:LOCK_TIP"]').classList.add('off'); }
  function showTip() {
    const t = document.querySelector('.w[data-oid="common:LOCK_TIP"]');
    t.classList.remove('off');
    clearTimeout(tipT); // 떠 있는 동안 다시 누르면 3초를 새로 셈
    tipT = setTimeout(hideTip, 3000);
  }
  function goPage(pid) {
    pid = String(pid);
    if (!pageOf[pid]) return;
    if (cur && cur !== pid) { stopSound(); hideTip(); } // 떠날 때 — 하던 낭독(s.cur)은 남겨 두고 돌아오면 처음부터 다시
    cur = pid;
    if (!layers[pid]) buildPage(pid);
    for (const [k, L] of Object.entries(layers)) L.style.display = k === pid ? '' : 'none';
    document.querySelector('.w[data-oid="common:GNB_TITLE"] span').textContent = `${doc.title} · ${pageOf[pid].title || ''}`;
    const s = st(pid);
    if (!s.started) { s.started = true; s.q = autos(pageOf[pid]); }
    else if (s.cur) { s.q.unshift(s.cur); s.cur = null; } // 쪽을 떠났다 오면 하던 차례 잇기
    refreshNav();
    post({ cp: 'pageRun', pid });
    runQueue(pid);
  }
  function reset(pid) {
    pid = String(pid);
    if (layers[pid]) { layers[pid].remove(); delete layers[pid]; }
    delete S[pid];
    if (cur === pid) { cur = null; goPage(pid); }
  }

  // ── 누르기 ──
  const widgetOf = (pid, name) => (pageOf[pid].widgets || []).find((w) => w.id === name);
  function wrongLook(d, dim) {
    // 오답 보기 모양: 바탕 #EEF1F6 · 테두리 #B5BFCE · 안 글은 회색 바탕 쪽으로 dim 만큼만 남김(기본 0.45)
    d.style.background = GRAY;
    d.style.borderColor = LINE;
    d.style.color = `rgb(${BG.map((b, i) => Math.round(b + (INK[i] - b) * dim)).join(', ')})`;
  }
  function api(pid) {
    const find = (n) => layers[pid].querySelector(`.w[data-name="${n}"]`);
    return {
      show: (n) => find(n).classList.remove('hidden'),
      hide: (n) => find(n).classList.add('hidden'),
      say: (id) => say(pid, id),
      done: () => setDone(pid),
    };
  }
  function say(pid, id) { const a = audioOf(pid, id); if (a) play(a, null); }
  function onButton(pid, w, d) {
    const P = pageOf[pid];
    const s = st(pid);
    if (w.choice) {
      if (s.done || s.wrong.includes(w.id)) return;
      if (w.answer) { d.classList.add('ok'); sfx('SFX_OK'); if (P.done === 'correct') setDone(pid); }
      else { s.wrong.push(w.id); sfx('SFX_NG'); if (P.wrong) wrongLook(d, Number(P.wrong.dim ?? 0.45)); }
      return;
    }
    if (w.script) {
      try { new Function('P', w.script)(api(pid)); }
      catch (e) { logErr(`[Error On click ${w.id}] ${e.name}: ${e.message}`); }
    }
    if (w.say) say(pid, w.say);
    if (w.required && !s.clicked.includes(w.id)) {
      s.clicked.push(w.id);
      if (P.done === 'clicks' && (P.widgets || []).filter((x) => x.required).every((x) => s.clicked.includes(x.id))) setDone(pid);
    }
  }
  stage.addEventListener('click', (e) => {
    const d = e.target.closest('.w');
    if (!d) return;
    if (d.dataset.page === 'common') {
      if (d.dataset.name === 'NAV_NEXT') { const n = navState(); if (n.next) goPage(nos()[nos().indexOf(cur) + 1]); else showTip(); }
      else if (d.dataset.name === 'NAV_PREV') { const i = nos().indexOf(cur); if (i > 0) goPage(nos()[i - 1]); }
      return;
    }
    if (d.dataset.page !== cur) return;
    const w = widgetOf(cur, d.dataset.name);
    if (!w || w.type !== 'button') return;
    if (st(cur).locked) return; // 낭독 중에는 잠김
    onButton(cur, w, d);
  });

  // ── 끌어 놓기 ──
  let drag = null;
  stage.addEventListener('mousedown', (e) => {
    const d = e.target.closest('.w.drag');
    if (!d || d.dataset.drag !== 'on' || d.dataset.page !== cur) return;
    e.preventDefault();
    const k = stage.getBoundingClientRect().width / 1920;
    drag = { d, sx: e.clientX, sy: e.clientY, x0: parseFloat(d.style.left), y0: parseFloat(d.style.top), k };
    d.classList.add('dragging');
  });
  addEventListener('mousemove', (e) => {
    if (!drag) return;
    drag.d.style.left = `${drag.x0 + (e.clientX - drag.sx) / drag.k}px`;
    drag.d.style.top = `${drag.y0 + (e.clientY - drag.sy) / drag.k}px`;
  });
  addEventListener('mouseup', (e) => {
    if (!drag) return;
    const { d } = drag;
    drag = null;
    d.classList.remove('dragging');
    const pid = d.dataset.page;
    const w = widgetOf(pid, d.dataset.name);
    const P = pageOf[pid];
    const s = st(pid);
    const r = stage.getBoundingClientRect();
    const k = r.width / 1920;
    const px = (e.clientX - r.left) / k, py = (e.clientY - r.top) / k;
    const hit = (P.widgets || []).find((z) => z.type === 'drop' && px >= z.x && px <= z.x + z.w && py >= z.y && py <= z.y + z.h);
    if (hit && hit.id === w.target && !s.filled[hit.id]) {
      // 맞음 — 칸 가운데에 놓고 끌기를 끔
      d.style.left = `${hit.x + (hit.w - w.w) / 2}px`;
      d.style.top = `${hit.y + (hit.h - w.h) / 2}px`;
      delete d.dataset.drag;
      s.filled[hit.id] = w.id;
      s.placed++;
      sfx('SFX_OK');
      const need = Number(P.need ?? (P.widgets || []).filter((x) => x.type === 'drag').length);
      if (P.done === 'drops' && s.placed >= need) setDone(pid);
    } else {
      // 틀림·빈 곳 — 색 변화 없이 제자리로
      if (hit) sfx('SFX_NG');
      d.style.left = `${w.x}px`;
      d.style.top = `${w.y}px`;
    }
  });

  addEventListener('message', (ev) => { const m = ev.data; if (m && m.cp === 'goto') goPage(m.pid); });

  window.PLAYER = {
    version: '1.0.0',
    nav: { state: navState, goPage, reset },
    state: (pid) => JSON.parse(JSON.stringify(S[String(pid ?? cur)] || {})),
  };

  (async () => {
    const r = await fetch(`/samples/courses/${COURSE}/course.json`, { cache: 'no-store' });
    doc = await r.json();
    F.id = doc.id;
    F.size = doc.size || [1920, 1080];
    for (const P of doc.pages) {
      const pid = String(P.no);
      pageOf[pid] = P;
      const objects = {};
      for (const n of P.narration || []) objects[`${pid}:V_${n.id}`] = { name: `V_${n.id}`, type: 'sound', events: [], page: pid, text: '' };
      for (const w of P.widgets || []) objects[`${pid}:${w.id}`] = record(pid, w, false);
      F.pages[pid] = { no: P.no, kind: P.kind, title: P.title, done: P.done || 'narration', need: P.need, wrong: P.wrong || null, script: (P.widgets || []).filter((w) => w.script).map((w) => w.script).join('\n'), objects };
    }
    buildCommon();
    goPage(pageOf[START] ? START : String(doc.pages[0].no));
  })().catch((e) => logErr(`[Error On load] ${e.message}`));
})();
