/* ════════════════════════════════════════════════════════════════
   👀 masterc 변동 감시 (mc-watch.js) — 홍팀장 2026-10-15
   ────────────────────────────────────────────────────────────────
   「변동사항에서 인상·인하 뜨면 인지해서 카탈로그에 계속 업데이트 / 마진 낮은 상품 없던 거 나오면 확인창」
   서버는 masterc 를 못 읽는다(로그인 세션 필요, 읽기 키는 대표님 승인 대기) → 로그인된 크롬 탭 하나에서 돈다.
   PC·크롬이 꺼지면 같이 멈춘다.

   여는 법: 카탈로그 마스터 [👀 변동 감시] → masterc.kr/board_eJGl96#mcwatch 창 →
           그 게시판에 심어 둔 dm-bridge.js 가 #mcwatch 를 보고 이 파일을 불러온다. 창은 열어 둔다.

   하는 일 (월~토 09:00~18:00, 서울 시간)
     · 5분마다 변동사항(machan_chg)·특별단가·당일 등록가를 읽어 지문을 만든다.
     · 지문이 바뀌었거나 마지막으로 보낸 지 30분이 지났으면 → 상시(mcpush+mcspc) + 당일(mcday) 를 조용히 보낸다.
       상시는 mc-list.js, 당일은 mc-day.js ①② 와 같은 모양이다.
     · 🐟 당일 자동 등록 (2026-10-16 홍팀장 「당일도 등록하려고 이지랄 한 거 아님?」) — mc-day.js ① 과 같은 규칙:
       아직 등록 안 한 당일 상품 중 잔여 > 0 · 규칙가 있음 · 규칙가 ≥ 공급가 인 것만 규칙가·오늘만으로 등록.
       이미 등록한 것(꺼둔 것 포함)·잔여 0 은 손대지 않는다. 규칙가 < 원가(역마진)는 등록하지 않고 확인창으로 알린다.
     · 🔴 매 확인 끝에 서버(lowmq)의 «지금 바로 확인할 상품» 중 안 물어본 것을 한 개씩 확인창으로 묻는다 (lossAsk, 10-16).
       기준 = 역마진(판매가 < 원가) + 마진율 6% 미만 중 새로 생기거나 값이 바뀐 것, 👌괜찮음 제외 — 서버 한 곳에서 정한다.
       마진율 = (판매가 − 원가) ÷ 판매가 (11-24 — 택배비는 분모에 안 넣음). 원가는 이 창 밖으로 안 나간다.
     · 📝 스펙 최신화 자동 (2026-11-04 홍팀장) — 서울 시간 08:30~15:30, 30분마다 한 번(spec-sync.js). 바뀐 스펙만 고친다.
     · 🚨 리모컨 공급가 ≠ 웹 판매가 알림 (2026-11-10, rkCheck) — 읽기만, 고치는 건 사람.
   🔴 masterc 에 쓰는 건 당일 자동 등록(daily_save) 하나뿐이다. 리모컨·특별단가는 절대 안 쓴다(rkSync 는 꺼 둠). 우리 서버로 보내는 저장은 30% 넘게 줄면 서버가 거절한다.
      예외 하나: 🐟 흑산도 전통 홍어 500g 5종 특별단가(전체) — hongeoSync (2026-12-31 홍팀장 «당분간 홍어 단가 내려가면 30500, 인상되면 32500 고정»).
   ════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  if (window.__mcWatch) return; window.__mcWatch = 1;
  if (location.hostname !== 'masterc.kr') return;
  var KEY = 'mc-zq3px7mypqwbfs3cfkjg';
  var EDGE = 'https://yzttmdrlujgstfjsbser.supabase.co/functions/v1/api';
  var CATALOG = 'https://chanwha0221-cmyk.github.io/baljuseo/catalog.html#lowm';
  var CATALOG_LOSS = 'https://chanwha0221-cmyk.github.io/baljuseo/catalog.html#lowmloss';
  var CHECK_MS = 5 * 60 * 1000, FULL_MS = 30 * 60 * 1000, LOWM_MAX = 8;
  var SEEN_KEY = 'mcw_lowm_seen_v1';

  /* ── 화면: 이 창이 무엇을 하는지 크게 보여준다 ── */
  var box = document.createElement('div');
  box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#f8fafc;font:14px/1.7 system-ui,sans-serif;color:#1f2937;padding:28px;overflow:auto';
  box.innerHTML = '<div style="max-width:720px;margin:0 auto">'
    + '<div style="font-size:22px;font-weight:800">👀 masterc 변동 감시 중</div>'
    + '<div style="color:#6b7280;margin:4px 0 14px">이 창은 <b>열어 두세요</b>(최소화 OK). 닫으면 감시가 멈춥니다. 다시 켤 땐 즐겨찾기(masterc.kr/board_eJGl96#mcwatch)나 카탈로그 [👀 변동 감시].</div>'
    + '<div id="mcw_st" style="background:#fff;border:2px solid #15803d;border-radius:12px;padding:14px 16px;white-space:pre-wrap">준비 중…</div>'
    + '<div style="margin-top:14px;font-weight:700">기록</div>'
    + '<div id="mcw_log" style="background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:10px 14px;white-space:pre-wrap;font-size:12.5px;max-height:50vh;overflow:auto"></div>'
    + '</div>';
  (document.body || document.documentElement).appendChild(box);
  var stEl = box.querySelector('#mcw_st'), logEl = box.querySelector('#mcw_log');
  function hm(d) { return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(d || new Date()); }
  function log(m) { logEl.textContent = '[' + hm() + '] ' + m + '\n' + logEl.textContent.slice(0, 6000); }
  var S = { lastCheck: 0, lastPush: 0, sig: '', pushes: 0, lastMsg: '', err: '' };
  function paint() {
    stEl.style.borderColor = S.err ? '#b91c1c' : '#15803d';
    stEl.textContent = (S.err ? '⚠️ ' + S.err + '\n\n' : '')
      + '마지막 확인: ' + (S.lastCheck ? hm(new Date(S.lastCheck)) : '아직') + '\n'
      + '마지막 카탈로그 반영: ' + (S.lastPush ? hm(new Date(S.lastPush)) : '아직') + '  (오늘 ' + S.pushes + '번)\n'
      + (S.loss && S.loss.length ? '🔴 지금 역마진(판매가 < 원가) ' + S.loss.length + '개: ' + S.loss.slice(0, 6).map(function (x) { return x.n + '(' + x.how + ')'; }).join(', ') + (S.loss.length > 6 ? ' …' : '') + '\n' : '✅ 역마진 없음\n')
      + (S.rk && S.rk.length ? '🚨 리모컨 공급가 ≠ 웹 판매가 ' + S.rk.length + '개 (정산은 리모컨 값 — 관리 › 당일상품에서 손으로): '
          + S.rk.slice(0, 6).map(function (x) { return (x.loss ? '🔴' : '🟠') + x.n + ' ' + x.rk.toLocaleString() + '/' + x.sell.toLocaleString(); }).join(', ') + (S.rk.length > 6 ? ' …' : '') + '\n' : '✅ 리모컨 = 판매가\n')
      + '📝 스펙 최신화: ' + (S.specMsg || '아직 (08:30~15:30 30분마다)') + '\n'
      + (S.lastMsg ? '\n' + S.lastMsg : '');
    document.title = (S.err ? '⚠️ ' : '👀 ') + '변동 감시' + (S.lastPush ? ' · ' + hm(new Date(S.lastPush)) + ' 반영' : '');
  }

  function get(mid, a, extra) {
    return fetch('/xd/api.php?mid=' + mid + '&a=' + a + (extra || ''), { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); });
  }
  function edge(body) {
    return fetch(EDGE, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) }).then(function (r) { return r.json(); });
  }
  /* 📷 상품명 → 새 상세 srl (게시판 제목 «[창고] 상품명» 완전일치 → 옛 글번호 → a=remap). 찾으면 30일, 못 찾으면 6시간 기억. */
  var SRLC_KEY = 'mcw_srl_find_v1';
  function srlCache() { try { return JSON.parse(localStorage.getItem(SRLC_KEY) || '{}') || {}; } catch (e) { return {}; } }
  /* 📷 새 게시판 글 전체(품절 포함) — `a=catalog` (2026-11-18 홍팀장 「여기 있는데 왜 못 찾았냐」: 프리미엄 김장용 생새우 1kg 글 25443664).
     옛 제목 검색은 새 글을 못 찾는다. 보낼 때마다 한 번 받아 ① 서버(mcposts)로 통째 보내고 ② findSrl 이 먼저 본다. */
  var POSTS = null;
  async function loadPosts() {
    var j = await get('board_eJGl96', 'catalog');
    if (!j || !j.ok || !Array.isArray(j.items)) return null;
    POSTS = {};
    j.items.forEach(function (it) {
      var k = String(it && it.n || '').replace(/\s+/g, '').toLowerCase();
      if (!k || !(+it.s > 0)) return;
      if (POSTS[k] && POSTS[k].s > +it.s) return;
      POSTS[k] = { n: it.n, s: +it.s, img: it.img || '', wh: (it.t && it.t[0]) || '' };
    });
    return POSTS;
  }
  async function findSrl(name) {
    var k = String(name || '').replace(/\s+/g, '').toLowerCase();
    if (!k) return 0;
    if (POSTS && POSTS[k]) return POSTS[k].s;   // 새 게시판 글 목록이 먼저 (11-18)
    var c = srlCache(), hit = c[k], now = Date.now();
    if (hit && ((hit.s > 0 && now - hit.at < 30 * 86400000) || (!hit.s && now - hit.at < 6 * 3600000))) return hit.s || 0;
    var s = 0;
    try {
      var h = await (await fetch('/index.php?mid=board_eJGl96&search_target=title&search_keyword=' + encodeURIComponent(name), { credentials: 'same-origin', cache: 'no-store' })).text();
      var d = new DOMParser().parseFromString(h, 'text/html');
      var docs = [];
      [].forEach.call(d.querySelectorAll('a'), function (a) {
        var t = String(a.textContent || '').replace(/^\s*\[[^\]]*\]\s*/, '').replace(/\s+/g, '').toLowerCase();
        if (t !== k) return;   // 🔴 상품명 완전일치만 (한 글자라도 다르면 다른 상품)
        var m = String(a.getAttribute('href') || '').match(/(?:document_srl=|\/)(\d{4,})(?:[^\d]|$)/);
        if (m && docs.indexOf(m[1]) < 0) docs.push(m[1]);
      });
      for (var i = 0; i < docs.length && !s; i++) {
        var j = await get('board_eJGl96', 'remap', '&doc=' + docs[i]);
        if (j && j.ok && +j.srl > 0) s = +j.srl;
      }
    } catch (e) { return 0; }   // 못 읽은 건 기억하지 않는다 — 다음에 다시
    c[k] = { s: s, at: now };
    try { localStorage.setItem(SRLC_KEY, JSON.stringify(c)); } catch (e) {}
    return s;
  }
  function needLogin(j) { return j && j.ok === false && j.login === false; }
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; } return String(h) + ':' + s.length; }
  function shipNum(s) { s = String(s == null ? '' : s); var m = s.replace(/,/g, '').match(/\d+/); return m ? +m[0] : 0; }
  function inHours() {
    var p = {}; new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
      .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    var t = (+p.hour % 24) * 60 + (+p.minute);
    return p.weekday !== 'Sun' && t >= 9 * 60 && t < 18 * 60;
  }
  function notify(title, body) {
    try { if (window.Notification && Notification.permission === 'granted') new Notification(title, { body: body }); } catch (e) {}
  }

  /* ── 지문: 변동사항 + 특별단가 + 당일 등록가. 하나라도 바뀌면 보낸다 ── */
  async function signature() {
    var G = await get('machan_chg', 'changes', '&days=2');
    if (needLogin(G)) throw new Error('masterc 로그인이 풀렸습니다 — 이 창에서 다시 로그인하면 이어서 돕니다');
    var Sp = await get('machan_admin', 'special_list');
    var Q = await get('machan_admin', 'daily_cand');
    var C = await get('machan_admin', 'cost');
    var a = (G.rows || []).map(function (r) { return [r.id, r.k, r.p, r.stock].join('|'); }).join(';');
    var b = (Sp.rows || []).map(function (r) { return [r.id, r.price, r.active, r.upd_dt, r.per || ''].join('|'); }).join(';');   // per = 기간 시작·끝 날에도 바로 보내게
    // 🐟 아직 등록 안 한 당일(잔여 있음)도 지문에 넣는다 — 새 당일이 풀리면 30분 기다리지 않고 바로 등록·보내기
    var c = (Q.cands || []).filter(function (r) { return r.k === 'day' && (r.reg || r.remain > 0); })
      .map(function (r) { return r.reg ? [r.n, r.reg.price, r.reg.on, r.base].join('|') : [r.n, 'new', r.sug, r.base].join('|'); }).join(';')
      /* 📦 당일 수량이 잡히거나(총수량) 다 나가면(잔여 0) 바로 보낸다 (2026-11-23 홍팀장 「생대구 6kg 재고 올라오면 마진도 바로 올라오게」)
         — 등록 꺼진 당일은 위 지문에 안 걸려 30분을 기다렸다. 잔여 숫자 자체는 넣지 않는다(팔릴 때마다 보내게 됨). */
      + '#' + (Q.cands || []).filter(function (r) { return r.k === 'day'; })
        .map(function (r) { return [r.n, +r.total || 0, (+r.remain > 0 ? 1 : 0)].join('|'); }).join(';');
    // 💰 공급가·판매가가 바뀌어도 다시 보낸다 — 고정가 역마진을 저마진 화면에서도 바로 보게
    var d = (C && C.ok ? (C.rows || []) : []).map(function (r) { return [r.n, r.sell, r.base, r.cost, r.cost_ship].join('|'); }).join(';');
    lossCheck(C, Q);
    try { costDropCheck(C); } catch (e) {}
    return { sig: hash(a + '#' + b + '#' + c + '#' + d), chgN: (G.rows || []).length };
  }

  /* ── 보내기: 상시(mc-list.js 와 같은 모양) + 당일(mc-day.js ② 와 같은 모양, 등록은 안 함) ── */
  async function push() {
    var L = await get('machan_list', 'list');
    if (needLogin(L) || !L.ok) throw new Error('상품리스트를 못 읽었습니다(로그인 확인)');
    var C = await get('machan_admin', 'cost');
    var rkTxt = rkCheck(C, await rkWaitCtx());
    var slTxt = ''; try { slTxt = await spcLossCheck(C); } catch (e) {}
    /* 🧾 등록 꺼진 당일 = 리모컨 공급가로 — 상품리스트 카드·원가표 판매가도 (2026-11-10 끝판왕문어 카드가 상품리스트 67,000 에서 왔다) */
    var rkOff = {};
    ((C && C.ok && C.rows) || []).forEach(function (r) { if (!RK_DEAD && r.k === 'day' && r.how === 'off' && +r.rk_supply > 0) rkOff[String(r.n).replace(/\s+/g, '').toLowerCase()] = +r.rk_supply; });
    var rkOf = function (n) { return rkOff[String(n).replace(/\s+/g, '').toLowerCase()] || 0; };
    var items = (L.items || []).map(function (p) {
      return { n: p.n, nk: p.nk, srl: p.srl, img: p.img, price: rkOf(p.n) || p.price, wh: p.wh, grp: p.grp, ship: p.ship, ship_n: p.ship_n,
               tax: p.tax, courier: p.courier, cut: p.cut, exp: p.exp, stock: p.stock, bund: p.bund, k: p.k };
    });
    // 🙈 masterc 원가표 «노출안함»(hid) 상품은 안 보낸다 — 마진·역마진 화면에도 안 뜨게 (11-24 실치 재고 정리)
    var costs = (C && C.ok ? (C.rows || []) : []).filter(function (r) { return !+r.hid; }).map(function (r) {
      return { n: r.n, sell: rkOf(r.n) || r.sell, cost: r.cost, cship: r.cost_ship, base: r.base, margin: r.margin, how: r.how, remain: r.remain };   // cship = 원가 택배비(11-20)
    });
    var G = null; try { G = await get('machan_chg', 'changes', '&days=14'); } catch (e) {}
    var chg = (G && G.ok ? (G.rows || []) : []).filter(function (r) { return r.mine; }).map(function (r) {
      return { ap: r.ap, d: r.d, raw: r.raw, k: r.k, sale: r.sale, wh: r.wh, n: r.n, p: r.p, p0: r.p0, cou: r.cou, ship: r.ship,
               tax: r.tax, spec: r.spec, memo: r.memo, stock: r.stock };
    });
    // 📷 글 목록부터 서버에 — 이 다음 mcpush 가 카탈로그를 새로 굽게 하니 «오늘 미판매» 카드 사진·글번호가 같이 실린다 (11-18)
    var postTxt = '';
    try {
      var P = await loadPosts();
      if (P) {
        var pr = await edge({ action: 'mcposts', key: KEY, rows: Object.keys(P).map(function (k) { return P[k]; }) });
        postTxt = pr && pr.ok ? ' · 📷 글 ' + pr.count + '개' : ' · ⚠️ 글 목록 못 보냄: ' + ((pr && pr.error) || '');
      }
    } catch (e) { postTxt = ' · ⚠️ 글 목록 못 읽음'; }
    var j = await edge({ action: 'mcpush', key: KEY, items: items, costs: costs, hid: ((C && C.ok && C.rows) || []).filter(function (r) { return +r.hid; }).map(function (r) { return r.n; }), chg: chg });
    if (!j || !j.ok) throw new Error('상시 보내기 거절: ' + ((j && j.error) || '알 수 없음'));

    var hoTxt = ''; try { hoTxt = await hongeoSync(G); } catch (e) { hoTxt = ' · ⚠️ 홍어 단가 맞춤 실패: ' + e.message; notify('⚠️ 홍어 단가 맞춤 실패', e.message); }
    var sameTxt = ''; try { sameTxt = await spcSameClean(C); } catch (e) { sameTxt = ' · ⚠️ 규칙가 같은 특별단가 정리 실패: ' + e.message; }
    var spcN = -1;
    try {
      var Sp = await get('machan_admin', 'special_list');
      if (Sp && Sp.ok) {
        /* 📅 기간 지남(past)·아직 안 옴(soon)은 빼고 보낸다 (2026-11-18 — masterc 는 기간 밖엔 안 쓰는데 카탈로그엔 그 값이 떴다) */
        var spc = (Sp.rows || []).filter(function (r) { return +r.member_srl === 0 && r.active === 'Y' && +r.price > 0 && r.per !== 'past' && r.per !== 'soon'; })
          .map(function (r) { return { n: r.item, wh: r.wh, price: +r.price }; });
        /* 📣 업체별 특별단가는 누구·무슨 상품인지만 같이 보낸다 — 비서 «업체 연락»이 그 업체엔 변동가를 안내하지 않게 (12-14) */
        var mem = (Sp.rows || []).filter(function (r) { return +r.member_srl && r.active === 'Y' && +r.price > 0 && r.per !== 'past' && r.per !== 'soon'; })
          .map(function (r) { return { n: r.item, who: r.member_nick || '', vendor: r.vendor || '' }; });
        var sj = await edge({ action: 'mcspc', key: KEY, rows: spc, mem: mem });
        if (sj && sj.ok) spcN = spc.length;
      }
    } catch (e) {}

    var dayTxt = '당일 못 보냄', regTxt = '';
    try {
      var Q = await get('machan_admin', 'daily_cand');
      if (Q && Q.ok) {
        var rg = await dayRegister(Q);
        if (rg.ok) Q = await get('machan_admin', 'daily_cand');   // 등록한 상태로 다시 읽어서 보낸다
        regTxt = rg.txt;
        try { var gr = await spcGoneDayRule(Q); if (gr.n) Q = await get('machan_admin', 'daily_cand'); regTxt += gr.txt; } catch (e) { regTxt += ' · ⚠️ 특별단가 뺀 당일 규칙가 맞춤 실패: ' + e.message; }
      }
      if (Q && Q.ok) {
        var im = {};
        [].concat(L.items || [], L.today || []).forEach(function (p) {
          im[String(p.n).replace(/\s+/g, '').toLowerCase()] = { img: p.img, srl: p.srl, ship_n: p.ship_n, courier: p.courier };
        });
        /* 📷 상품리스트에 없는 당일 상품(등록 꺼둠 등)도 글번호를 찾아 사진·상세를 붙인다 (2026-11-08 홍팀장 「연안 끝판왕문어 3kg
             왜 사진도 없고 글도 없냐 — 이런 거 놓치지 말고」). 상품리스트 today 엔 등록 켠 것만 와서 srl 0 → 카탈로그가 죽은 옛 링크·사진 없음.
             게시판 제목 검색(「[창고] 상품명」 완전일치) → 옛 글번호 → a=remap 으로 새 상세 srl. 찾은 것·못 찾은 것 모두 기억해 매번 안 찾는다. */
        var dayRows = (Q.cands || []).filter(function (r) { return r.k === 'day'; });
        var noSrl = dayRows.filter(function (r) { var m = im[String(r.n).replace(/\s+/g, '').toLowerCase()]; return !(m && +m.srl > 0); });
        for (var si = 0; si < noSrl.length && si < 15; si++) {
          var fs = await findSrl(noSrl[si].n);
          if (fs > 0) {
            var fk = String(noSrl[si].n).replace(/\s+/g, '').toLowerCase();
            im[fk] = Object.assign({}, im[fk] || {}, { srl: fs, img: (im[fk] && im[fk].img) || ('/xd/thumbs/' + fs + '.jpg') });
          }
        }
        /* 🧾 등록 안 된 당일 = 리모컨 공급가로 (2026-11-10 홍팀장 「리모컨 79,000 이면 카탈로그도 맞춰라」 — 연안 끝판왕문어 3kg
             규칙가 67,000 / 리모컨 79,000). 정산은 리모컨 값이니 카탈로그·월 시트 공급가도 그 값. masterc 엔 아무것도 안 쓴다(mc-day.js 와 같은 규칙). */
        var rkm = {};
        var csm = {};   // 💰 원가 택배비 (11-20 홍팀장 「원가에는 배송비 있는 거다」)
        ((C && C.ok && C.rows) || []).forEach(function (x) { var xk = String(x.n).replace(/\s+/g, '').toLowerCase(); if (!RK_DEAD && x.k === 'day' && +x.rk_supply > 0) rkm[xk] = +x.rk_supply; if (+x.cost_ship > 0) csm[xk] = +x.cost_ship; });
        var ditems = dayRows.map(function (r) {
          var m = im[String(r.n).replace(/\s+/g, '').toLowerCase()] || {};
          var rk = !r.reg ? rkm[String(r.n).replace(/\s+/g, '').toLowerCase()] : 0;
          if (rk) r = Object.assign({}, r, { sell: rk, sug: rk });
          return { n: r.n, wh: r.wh, qid: r.qid, sell: r.sell, sug: r.sug, base: r.base, cost: r.cost, cship: csm[String(r.n).replace(/\s+/g, '').toLowerCase()] || 0, ship: r.ship, ship_n: m.ship_n,
                   tax: r.tax, courier: r.courier || r.cou || m.courier || '', cut: r.cut, exp: r.exp, img: m.img, srl: m.srl,
                   total: r.total, sold: r.sold, remain: r.remain, reg: r.reg };
        });
        var dj = await edge({ action: 'mcday', key: KEY, day: Q.day, items: ditems });
        dayTxt = dj && dj.ok ? ('당일 ' + dj.count + '개(파는 것 ' + dj.open + ')') : ('당일 거절: ' + ((dj && dj.error) || ''));
      }
    } catch (e) { dayTxt = '당일 못 보냄: ' + (e && e.message ? e.message : e); }

    /* 📄 mc-spec.js 가 스펙 뒤에 상세 본문·사진(mc-doc.js → 표 product_docs)도 이어서 모은다 (2026-12-17) */
    /* 📋 ※ 스펙 — 스펙이 아직 없는 상품만 masterc 상세에서 긁어 보낸다(mc-spec.js, mc-list·mc-day 와 같은 것).
       (2026-10-27 홍팀장 「보내기를 안 누르는 시스템을 만든 건데」 — 감시 창엔 이 단계가 빠져 있어서 새 상품 카드 스펙이 비었다) */
    var specTxt = '';
    try {
      if (!window.MCSPEC) await new Promise(function (res, rej) { var s = document.createElement('script'); s.src = 'https://chanwha0221-cmyk.github.io/baljuseo/mc-spec.js?v=' + Date.now(); s.onload = res; s.onerror = rej; document.head.appendChild(s); });
      var sr = await window.MCSPEC.run(EDGE, KEY);
      if (sr.need) specTxt = ' · 📋 스펙 ' + sr.saved + '개 채움' + (sr.miss ? '(상세에 스펙 없는 것 ' + sr.miss + ')' : '');
    } catch (e) { specTxt = ' · ⚠️ 스펙 못 채움: ' + (e && e.message ? e.message : e); }

    // 💸 저마진 알림은 lossAsk(서버 lowmq 긴급 목록)가 맡는다 — 옛 lowmCheck(8% 이하 새것 전부)는 안 부른다 (10-16)
    return '상품 ' + j.count + '개 · 변동 ' + (j.chg || 0) + '건 · ' + dayTxt + (spcN >= 0 ? ' · 특별단가 ' + spcN + '개' : ' · ⚠️ 특별단가 못 보냄') + regTxt + specTxt + rkTxt + slTxt + hoTxt + sameTxt + postTxt;
  }

  /* 🐟 홍어 목·금 이벤트 자동 (2026-12-31 홍팀장 «홍어 단가 바뀌면 그대로 받아서 우리도 단가 변경하면 되잖아 — 당분간은 내려가면 30500, 인상되면 32500 고정»).
     masterc 변동사항(machan_chg)의 «이벤트[인하]»·«이벤트종료[인상]»은 판매가·리모컨엔 안 실린다 → 12/10(목) 인티그럴네이처 홍어가 32,500 으로 정산됐다.
     · 대상 = 홍어 창고 «흑산도 전통 홍어 500g» 5종(기본·초수·중수·고수·초고수). 600g 등 다른 건 안 건드린다.
     · 상품마다 적용일(ap) ≤ 오늘(서울)인 변동 중 가장 최근 것: 인하 → 30,500 / 인상 → 32,500 (변동사항 금액은 안 씀 — 고정값)
     · 특별단가(전체)가 이미 그 값·켜짐·기간 없음이면 그대로. 아니면 기간 있는·꺼진 줄은 지우고 special_bulk 로 넣는다. 업체별 특별단가는 안 건드린다.
     · 이 5종은 spcSameClean(규칙가 같으면 지움)에서 뺀다 — 32,500 도 «고정»이라. */
  var HO_LOW = 30500, HO_HIGH = 32500;
  function isHongeo(n) { return /^흑산도전통홍어500g(\((초수|중수|고수|초고수)\))?$/.test(String(n || '').replace(/\s+/g, '')); }
  function kstYmd() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date()); }
  async function hongeoSync(G) {
    if (!G || !G.ok) G = await get('machan_chg', 'changes', '&days=14');
    if (!G || !G.ok) return ' · ⚠️ 홍어: 변동사항 못 읽음';
    var today = kstYmd(), want = {};
    (G.rows || []).filter(function (r) { return r.wh === '홍어' && isHongeo(r.n) && r.ap && String(r.ap) <= today; })
      .sort(function (a, b) { return String(a.ap) < String(b.ap) ? -1 : String(a.ap) > String(b.ap) ? 1 : (+a.id || 0) - (+b.id || 0); })
      .forEach(function (r) {
        var k = [].concat(r.k || []).join(',');
        var p = /인하/.test(k) ? HO_LOW : /인상/.test(k) ? HO_HIGH : 0;
        if (p) want[String(r.n).replace(/\s+/g, '')] = { n: String(r.n).trim(), price: p, ap: r.ap };
      });
    var keys = Object.keys(want);
    if (!keys.length) return '';
    var Sp = await get('machan_admin', 'special_list');
    if (!Sp || !Sp.ok) return ' · ⚠️ 홍어: 특별단가 못 읽음';
    var cur = {}; (Sp.rows || []).forEach(function (r) { if (+r.member_srl === 0 && isHongeo(r.item)) (cur[String(r.item).replace(/\s+/g, '')] ||= []).push(r); });
    var todo = [], drop = [];
    keys.forEach(function (k) {
      var w = want[k], rs = cur[k] || [];
      var ok = rs.some(function (r) { return r.active === 'Y' && +r.price === w.price && !r.d_from && !r.d_to; });
      if (ok) return;
      rs.forEach(function (r) { if (r.d_from || r.d_to || r.active !== 'Y') drop.push(r.id); });
      todo.push({ wh: '홍어', item: w.n, price: w.price, ap: w.ap, was: rs.length ? +rs[0].price : 0 });
    });
    if (!todo.length) return '';
    for (var i = 0; i < drop.length; i++) { var dx = await delSpc(drop[i]); if (!dx || !dx.ok) throw new Error('홍어 옛 특별단가 못 지움 (id ' + drop[i] + ')'); }
    var fd = new FormData(); fd.append('a', 'special_bulk');
    fd.append('rows', JSON.stringify(todo.map(function (t) { return { wh: t.wh, item: t.item, price: t.price }; })));
    var x = await fetch('/xd/api.php?mid=machan_admin', { method: 'POST', credentials: 'same-origin', cache: 'no-store', body: fd }).then(function (r) { return r.json(); });
    if (!x || !x.ok) throw new Error((x && x.msg) || 'masterc 가 홍어 특별단가 저장을 거절했습니다');
    var won = function (n) { return Math.round(+n || 0).toLocaleString(); };
    var txt = todo.map(function (t) { return '· ' + t.item + ' ' + (t.was ? won(t.was) : '규칙가') + ' → ' + won(t.price) + ' (변동 적용일 ' + t.ap + ')'; }).join('\n');
    log('🐟 홍어 특별단가(전체) 맞춤 ' + todo.length + '개\n' + txt);
    notify('🐟 홍어 단가 ' + won(todo[0].price) + '원으로 맞춤', todo.map(function (t) { return t.item; }).join('\n'));
    return ' · 🐟 홍어 ' + won(todo[0].price) + ' 맞춤 ' + todo.length + '개';
  }

  /* 🏷 특별단가 역마진 (2026-11-18 홍팀장 「장기 특별단가도 역마진 시에는 바로 떠야 한다」)
     업체별 특별단가는 카탈로그 판매가에 안 실려 저마진 감시에 안 걸렸다 — 공급가가 나중에 올라도 걸어 둔 값 그대로 나갔다.
     켜짐 + 지금 적용 중(기간 지남·예정 제외) + 특별단가 < 원가(원가표, 원가 모르면 공급가) 를 전부 Edge mcspcloss 로 (빈 목록도 = 다 정상).
     카탈로그는 2분 폴링에서 빨간 띠로 바로 알리고 «🔴 지금 바로 확인할 상품» 탭 맨 위에 올린다. 🔴 읽기만 — 특별단가는 안 건드린다. */
  var SLSEEN_KEY = 'mcw_spcloss_seen_v1';
  async function spcLossCheck(C) {
    var Sp = await get('machan_admin', 'special_list');
    if (!Sp || !Sp.ok) return '';
    var cost = {};
    /* 💰 원가 = 원가 + 못 받는 택배비 (2026-11-20 홍팀장 «원가에는 배송비 있다» — 무료배송이면 원가 택배비가 원가로).
       특별단가에 택배비 표기(ship_txt)를 따로 걸었으면 그 값이 판매 택배비. */
    var shipNum = function (s) { s = String(s || ''); var m = s.replace(/,/g, '').match(/\d+/); return m ? +m[0] : 0; };
    var cinfo = {};
    ((C && C.ok && C.rows) || []).forEach(function (r) { if (+r.cost > 0) cinfo[String(r.n).replace(/\s+/g, '').toLowerCase()] = { c: +r.cost, cs: +r.cost_ship || 0, ship: r.ship }; });
    var costOf = function (r) {
      var x = cinfo[String(r.item).replace(/\s+/g, '').toLowerCase()]; if (!x) return 0;
      return x.c + (x.cs > 0 ? x.cs - shipNum(String(r.ship_txt || '').trim() ? r.ship_txt : x.ship) : 0);   // 11-24 차액만(+/−)
    };
    Object.keys(cinfo).forEach(function (k) { cost[k] = cinfo[k].c; });
    var won = function (n) { return Math.round(+n || 0).toLocaleString(); };
    var bad = (Sp.rows || []).filter(function (r) {
      if (r.active !== 'Y' || !(+r.price > 0) || r.per === 'past' || r.per === 'soon' || r.alive === false) return false;
      var c = costOf(r), p = +r.price;
      if (c > 0) return p < c;   // 원가 기준 (2026-12-21 홍팀장 「우리는 원가에서 해야지 — 공급가 7, 원가 6 이면 제로 마진이지 역마진은 아니잖아」). 원가를 모를 때만 공급가로 본다
      return +r.base > 0 && p < +r.base;
    }).map(function (r) {
      return { id: r.id, n: r.item, wh: r.wh, who: +r.member_srl ? (r.member_nick || String(r.member_srl)) : '전체', price: +r.price, base: +r.base || 0,
               cost: costOf(r), from: r.d_from || '', to: r.d_to || '', upd: r.upd_dt || '' };
    });
    edge({ action: 'mcspcloss', key: KEY, rows: bad }).catch(function () {});
    var seen = {}; try { seen = JSON.parse(localStorage.getItem(SLSEEN_KEY) || '{}') || {}; } catch (e) {}
    var k = function (x) { return x.id + '|' + x.price + '|' + x.base + '|' + x.cost; };
    var fresh = bad.filter(function (x) { return !seen[k(x)]; });
    var keep = {}; bad.forEach(function (x) { keep[k(x)] = 1; });
    try { localStorage.setItem(SLSEEN_KEY, JSON.stringify(keep)); } catch (e) {}
    if (fresh.length) {
      var txt = fresh.slice(0, 15).map(function (x) {
        return '· 🔴 ' + x.n + ' [' + x.who + '] 특별단가 ' + won(x.price) + (x.cost && x.price < x.cost ? ' < 원가 ' + won(x.cost) : '') + (x.base && x.price < x.base ? ' < 공급가 ' + won(x.base) : '');
      }).join('\n');
      log('🏷 특별단가 역마진 ' + fresh.length + '개\n' + txt);
      notify('🏷 특별단가 역마진 ' + fresh.length + '개', fresh.slice(0, 5).map(function (x) { return x.n + ' [' + x.who + '] ' + won(x.price); }).join('\n'));
    }
    return bad.length ? ' · 🏷 특별단가 역마진 ' + bad.length + '개' : '';
  }

  /* ── 🧾 꺼진 당일 상품 리모컨가 맞추기 (2026-11-10 홍팀장 「리모컨은 그냥 베이스인데 정보 날아오면 다 맞춰놔야 —
        안 파는 거니까 안 바꿔 해 놓으면 오늘 재고 잡고 팔 건데」) ──
     masterc 는 [등록]·특별단가 때만 리모컨에 가격을 쓴다. 등록이 꺼진 당일(잔여 0 등)은 마지막 등록가에 멈춰서
     공급가가 올라도 옛값으로 정산됐다(생물 알도루묵 1팩: 공급가 20,000 · 규칙가 21,000 인데 리모컨 18,000).
     · 대상 = 당일 · 등록 꺼짐(how off) · 리모컨 공급가 ≠ 웹 판매가(규칙가) · 규칙가 ≥ 공급가 · 사람이 건 특별단가 없음
       → 특별단가(전체)를 규칙가로 넣는다. 등록이 아니라 판매사 화면엔 안 나간다.
     · 내가 넣은 특별단가는 localStorage 에 기억하고, 규칙가가 바뀌면 같이 따라 고친다(상시로 돌아가도 규칙가 = 같은 값이라 무해).
     · 사람이 건 특별단가는 절대 안 건드린다. 규칙가 < 공급가(역마진)는 넣지 않는다 — 확인창(lossAsk)이 맡는다.
     · 넣은 뒤 원가표를 다시 읽어 리모컨이 실제로 바뀌었는지 기록에 남긴다. */
  /* 🚨 리모컨 공급가 ≠ 웹 판매가 알림 (2026-11-10 홍팀장 「원가 만원인데 리모컨 공급가 9,500 이면 역마진인데 알림도 없고 —
        카탈로그엔 12,000 나오는데 실제 9,500 이 적용되는 거잖아, 수동으로라도 고치라고 해줘」).
     🔴 읽기만 한다 — 리모컨·특별단가는 절대 안 건드린다. 사람이 masterc 관리 › 당일상품(또는 원가표)에서 고친다.
     대상 = 리모컨 공급가 있음 + 웹 판매가와 다름. 리모컨 < 원가 = 🔴 역마진(정산이 원가보다 낮게 잡힘), 그 밖 = 🟠 리모컨 낮음/높음.
     새로 생기거나 값이 바뀐 줄만 알림·확인창, 지금 걸린 전체는 상태 칸에 늘 보인다. */
  var RKSEEN_KEY = 'mcw_rk_seen_v1';
  /* ⏳ 리모컨 반영 시간 밖에 저장한 특별단가 = «다음 반영 때 들어감» (2026-11-13 깐 바지락 500g: 17:35 에 10,000 저장 →
        masterc 설정 「리모컨 반영 시간 08:00~16:10」 밖이라 리모컨 9,000 그대로 → 계속 떠서 홍팀장 「저장했다가 그때 반영할게요를 하든가」).
     대상 = 반영 시간 꺼짐(rk_win_open false) + 특별단가(전체) 값 = 웹 판매가 + 그 특별단가를 마지막 반영(rk_last.at) 뒤에 고침.
     이런 줄은 목록엔 «⏳ HH:MM 반영 예정»으로 남기고 알림·확인창은 안 띄운다. */
  async function rkWaitCtx() {
    try {
      var St = await get('machan_admin', 'settings');
      if (!St || !St.ok || !St.rk_win_on || St.rk_win_open) return null;
      var Sp = await get('machan_admin', 'special_list');
      var spc = {};
      ((Sp && Sp.ok && Sp.rows) || []).forEach(function (r) {
        if (+r.member_srl === 0 && r.active === 'Y' && +r.price > 0 && r.per !== 'past' && r.per !== 'soon') spc[String(r.item).replace(/\s+/g, '').toLowerCase()] = { price: +r.price, at: String(r.upd_dt || r.reg_dt || '') };
      });
      var from = String(St.rk_win_from || '08:00');
      var now = new Date(Date.now() + 9 * 3600e3).toISOString().slice(11, 16);   // 서울 HH:MM
      return { spc: spc, last: String((St.rk_last && St.rk_last.at) || ''), label: (now < from ? '오늘 ' : '내일 ') + from };
    } catch (e) { return null; }
  }
  /* 📉 원가가 떨어져 마진이 오르면 늘 알린다 (2026-11-24 홍팀장 «규칙가 걸어놓은 거보다 원가 떨어져서 마진 올라가면 항상 알려라, 40% 될 때까지 그냥 둘래»).
        판매가는 공급가 + 500/1,000 규칙이라 공급가가 그대로면 원가가 내려도 판매가가 안 내려간다 → 마진만 커진다.
        · 대상 = 판매 중(sold 제외) · 판매가 > 0 · 원가(택배비 차액 포함)가 지난번 본 값보다 내려감
        · 이 창 localStorage 에 상품별 마지막 원가를 기억. 처음 본 상품은 기억만 하고 안 알림.
        · 알림 + 기록 + 확인창(같은 원가로는 한 번만). 🔴 읽기만 — 가격은 안 건드린다. */
  var COSTSEEN_KEY = 'mcw_cost_seen_v1';
  function costDropCheck(C) {
    if (!C || !C.ok) return;
    var won = function (n) { return Math.round(+n || 0).toLocaleString(); };
    var seen = {}; try { seen = JSON.parse(localStorage.getItem(COSTSEEN_KEY) || '{}') || {}; } catch (e) {}
    var first = !Object.keys(seen).length, drop = [], next = {};
    (C.rows || []).forEach(function (r) {
      var sell = +r.sell || 0, c = +r.cost || 0; if (!(sell > 0 && c > 0) || r.k === 'sold') return;
      var ce = c + ((+r.cost_ship || 0) > 0 ? (+r.cost_ship || 0) - shipNum(r.ship) : 0);
      var k = String(r.n).replace(/\s+/g, '').toLowerCase(), o = seen[k];
      next[k] = { c: ce, s: sell };
      if (first || !o || !(ce < o.c)) return;
      var rt0 = Math.round((o.s - o.c) / o.s * 1000) / 10, rt1 = Math.round((sell - ce) / sell * 1000) / 10;
      if (rt1 <= rt0) return;   // 판매가도 같이 내려 마진율이 안 오른 건 빼기
      drop.push({ n: r.n, wh: r.wh, c0: o.c, c1: ce, sell: sell, base: +r.base || 0, rt0: rt0, rt1: rt1 });
    });
    // 판매 끝난 상품 기억은 남겨 둔다(다시 팔 때 비교)
    Object.keys(seen).forEach(function (k) { if (!next[k]) next[k] = seen[k]; });
    try { localStorage.setItem(COSTSEEN_KEY, JSON.stringify(next)); } catch (e) {}
    if (!drop.length) return;
    drop.sort(function (a, b) { return b.rt1 - a.rt1; });
    var txt = drop.slice(0, 20).map(function (x) {
      return '· 📉 ' + x.n + ' (' + x.wh + ') 원가 ' + won(x.c0) + ' → ' + won(x.c1) + ' · 판매가 ' + won(x.sell) + ' (공급가 ' + won(x.base) + ') · 마진율 ' + x.rt0 + '% → ' + x.rt1 + '%';
    }).join('\n') + (drop.length > 20 ? '\n… 외 ' + (drop.length - 20) + '개' : '');
    log('📉 원가 내려 마진 오름 ' + drop.length + '개 — 판매가 그대로\n' + txt);
    notify('📉 원가 내려 마진 오름 ' + drop.length + '개', drop.slice(0, 5).map(function (x) { return x.n + ' ' + x.rt0 + '%→' + x.rt1 + '%'; }).join('\n'));
    setTimeout(function () {
      if (confirm('📉 원가가 내려서 마진이 올랐습니다 — 판매가는 그대로입니다.\n\n' + txt + '\n\n[확인] 카탈로그 마진 화면 열기   [취소] 닫기'))
        window.open('https://chanwha0221-cmyk.github.io/baljuseo/catalog.html#lowm', 'catalog_lowm');
    }, 100);
  }

  /* 🛑 리모컨 서비스 중지 (2026-11-24 홍팀장 「리모컨 이제 서비스 중지했어, 정산 단가는 다 웹 판매가랑 동일, #cost 에서 확인」).
        a=cost 의 rk_supply 는 죽은 값(13:48 갱신 뒤 300건 넘게 어긋나 보였다) → 비교하지 않고 빈 목록만 보내 탭을 비운다. */
  var RK_DEAD = true;
  function rkCheck(C, W) {
    if (RK_DEAD) { if (C && C.ok) edge({ action: 'mcrk', key: KEY, rows: [] }).catch(function () {}); S.rk = []; return ''; }
    var won = function (n) { return Math.round(+n || 0).toLocaleString(); };
    var bad = [];
    ((C && C.ok && C.rows) || []).forEach(function (r) {
      var rk = +r.rk_supply || 0, sell = +r.sell || 0, cost = +r.cost || 0;
      if (!rk || !sell || rk === sell) return;
      /* 잔여 있는 미등록 당일은 곧 자동 등록되며 리모컨이 맞춰진다 — 잡지 않는다 (11-10 투뿔나인 보섭스테이크: 창고가 11:45 공급가를 올리고
         등록 전 몇 분 리모컨 9,000 / 판매가 9,500 으로 보였다. 홍팀장 「평소 규칙이라 굳이 잡을 필요가 없다」) */
      if (r.k === 'day' && r.how === 'off' && +r.remain > 0) return;
      /* 재고 0 당일은 발주가 막혀 정산될 게 없고, 등록가·특별단가를 고쳐도 masterc 가 리모컨에 안 쓴다 — 잡지 않는다
         (11-13 특S급 초박달홍게 2.5kg: 등록가·특별단가 39,000 으로 고쳤는데 total 0·remain 0 이라 리모컨 38,000 그대로 → 계속 떠서
         홍팀장 「수정하는데 왜 계속 뜨냐」). 재고 들어와 등록되면 리모컨이 맞춰지고, 그래도 다르면 그때 다시 잡힌다. */
      if (r.k === 'day' && !(+r.remain > 0)) return;
      var sp = W && W.spc[String(r.n).replace(/\s+/g, '').toLowerCase()];
      var wait = (sp && sp.price === sell && W.last && sp.at > W.last) ? W.label : '';
      bad.push({ n: r.n, wh: r.wh, k: r.k === 'day' ? '당일' : '상시', how: r.how, rk: rk, sell: sell, cost: cost,
                 base: +r.base || 0, ship: shipNum(r.ship), remain: +r.remain || 0, wait: wait,
                 loss: cost > 0 && rk < cost, key: r.n + '|' + rk + '|' + sell + '|' + cost });
    });
    bad.sort(function (a, b) { return (b.loss - a.loss) || ((a.rk - a.sell) - (b.rk - b.sell)); });
    S.rk = bad;
    /* 📋 카탈로그 저마진 «🚨 리모컨≠판매가» 탭으로 지금 걸린 전체를 보낸다 — 빈 목록도(다 맞으면 탭이 비어야 한다) (11-10) */
    if (C && C.ok) edge({ action: 'mcrk', key: KEY, rows: bad.map(function (x) {
      return { n: x.n, wh: x.wh, k: x.k, how: x.how, rk: x.rk, sell: x.sell, cost: x.cost, base: x.base, ship: x.ship, remain: x.remain, wait: x.wait };
    }) }).catch(function () {});
    var seen = {}; try { seen = JSON.parse(localStorage.getItem(RKSEEN_KEY) || '{}') || {}; } catch (e) {}
    var fresh = bad.filter(function (x) { return !seen[x.key] && !x.wait; });
    var keep = {}; bad.forEach(function (x) { keep[x.key] = 1; });
    try { localStorage.setItem(RKSEEN_KEY, JSON.stringify(keep)); } catch (e) {}
    if (fresh.length) {
      var line = function (x) {
        return '· ' + (x.loss ? '🔴 ' : '🟠 ') + x.n + ' (' + x.wh + ' · ' + x.k + (x.how === 'off' ? ' · 미등록' : '') + ') 리모컨 ' + won(x.rk)
          + ' / 웹 판매가 ' + won(x.sell) + ' / 원가 ' + won(x.cost) + (x.loss ? ' → 1개당 ' + won(x.cost - x.rk) + '원 밑짐' : ' → 차이 ' + won(x.rk - x.sell));
      };
      var txt = fresh.slice(0, 15).map(line).join('\n') + (fresh.length > 15 ? '\n… 외 ' + (fresh.length - 15) + '개' : '');
      log('🚨 리모컨 공급가가 웹 판매가와 다름 ' + fresh.length + '개 — 실제 정산은 리모컨 값\n' + txt);
      notify('🚨 리모컨 ≠ 판매가 ' + fresh.length + '개' + (fresh.some(function (x) { return x.loss; }) ? ' (역마진 있음)' : ''),
        fresh.slice(0, 5).map(function (x) { return x.n + ' 리모컨 ' + won(x.rk) + ' / 판매 ' + won(x.sell); }).join('\n'));
      setTimeout(function () {
        if (confirm('🚨 리모컨 공급가가 웹 판매가와 다릅니다 — 정산은 리모컨 값으로 잡힙니다. 손으로 고쳐 주세요.\n\n' + txt
          + '\n\n[확인] 카탈로그 저마진 «🚨 리모컨≠판매가» 열기 — 거기서 바로 고침\n[취소] 닫기')) window.open('https://chanwha0221-cmyk.github.io/baljuseo/catalog.html#lowmrk', 'catalog_lowm');
      }, 80);
    }
    return bad.length ? ' · 🚨 리모컨≠판매가 ' + bad.length + '개' : '';
  }

  /* 🧹 특별단가 = 규칙가면 지운다 (2026-11-24 홍팀장 「규칙가랑 특별단가 동일해지면 특별단가 삭제해, 삭제하기 전에 마진율 8% 이하면 확인 한 번」).
     같은 값이면 걸어 둘 이유가 없고, 원가가 오르면 옛 특별단가만 남아 규칙가보다 낮게 정산된다.
     · 대상 = 켜짐 · 기간 예정(soon) 아님 · 규칙가 > 0 · 특별단가 === 규칙가 (전체·업체별 다)
     · 마진율 = (특별단가 − 원가) ÷ 특별단가, 원가 = 원가 + (원가 택배비 − 판매 택배비, 0 미만은 0) — 카탈로그 마진 화면과 같은 식
     · 8% 넘음 → 바로 지움 / 8% 이하·원가 모름 → 이 창에서 확인창, [취소]한 줄은 값이 바뀌기 전엔 다시 안 묻는다 */
  var SAME_MIN = 8, SAMENO_KEY = 'mcw_spc_same_no_v1';
  function delSpc(id) {
    var fd = new FormData(); fd.append('a', 'special_del'); fd.append('id', String(id));
    return fetch('/xd/api.php?mid=machan_admin', { method: 'POST', credentials: 'same-origin', cache: 'no-store', body: fd }).then(function (r) { return r.json(); });
  }
  var sameAsking = false;
  async function spcSameClean(C) {
    var Sp = await get('machan_admin', 'special_list');
    if (!Sp || !Sp.ok) return '';
    var won = function (n) { return Math.round(+n || 0).toLocaleString(); };
    var k = function (s) { return String(s || '').replace(/\s+/g, '').toLowerCase(); };
    var cm = {}; ((C && C.ok && C.rows) || []).forEach(function (r) { cm[k(r.n)] = r; });
    var same = (Sp.rows || []).filter(function (r) { return r.active === 'Y' && r.per !== 'soon' && +r.rule > 0 && +r.price === +r.rule && !(+r.member_srl === 0 && isHongeo(r.item)); }).map(function (r) {
      var c = cm[k(r.item)], p = +r.price, rt = null;
      if (c && +c.cost > 0) { var sh = shipNum(c.ship), ce = +c.cost + ((+c.cost_ship || 0) > 0 ? (+c.cost_ship || 0) - sh : 0); rt = Math.round((p - ce) / p * 1000) / 10; }
      return { id: r.id, item: r.item, wh: r.wh, who: +r.member_srl ? (r.member_nick || r.member_srl) : '전체', price: p, rt: rt, key: r.id + '|' + p };
    });
    if (!same.length) return '';
    var auto = same.filter(function (x) { return x.rt != null && x.rt > SAME_MIN; });
    var ask = same.filter(function (x) { return !(x.rt != null && x.rt > SAME_MIN); });
    var line = function (x) { return '· ' + x.item + ' (' + x.wh + ' · ' + x.who + ') ' + won(x.price) + ' · 마진율 ' + (x.rt == null ? '원가 모름' : x.rt + '%'); };
    var gone = [], bad = [];
    for (var i = 0; i < auto.length; i++) {
      try { var x = await delSpc(auto[i].id); if (x && x.ok) gone.push(auto[i]); else bad.push(auto[i].item); } catch (e) { bad.push(auto[i].item); }
    }
    if (gone.length) {
      log('🧹 특별단가 = 규칙가라 지움 ' + gone.length + '개\n' + gone.map(line).join('\n'));
      notify('🧹 규칙가와 같은 특별단가 ' + gone.length + '개 지움', gone.slice(0, 5).map(function (x) { return x.item + ' ' + won(x.price); }).join('\n'));
    }
    var no = {}; try { no = JSON.parse(localStorage.getItem(SAMENO_KEY) || '{}') || {}; } catch (e) {}
    var keep = {}; ask.forEach(function (x) { if (no[x.key]) keep[x.key] = 1; });
    try { localStorage.setItem(SAMENO_KEY, JSON.stringify(keep)); } catch (e) {}
    var q = ask.filter(function (x) { return !no[x.key]; });
    if (q.length && !sameAsking) {
      sameAsking = true;
      setTimeout(async function () {
        try {
          var txt = q.map(line).join('\n');
          var ok = confirm('🧹 특별단가가 규칙가와 같아졌습니다 — 지워도 가격은 그대로입니다.\n마진율 ' + SAME_MIN + '% 이하(또는 원가 모름)라 확인합니다.\n\n' + txt + '\n\n[확인] 지움   [취소] 그대로 둠(값이 바뀌기 전엔 다시 안 물음)');
          var nn = {}; try { nn = JSON.parse(localStorage.getItem(SAMENO_KEY) || '{}') || {}; } catch (e) {}
          if (!ok) { q.forEach(function (x) { nn[x.key] = 1; }); try { localStorage.setItem(SAMENO_KEY, JSON.stringify(nn)); } catch (e) {} log('🧹 규칙가 같은 특별단가 ' + q.length + '개 — 그대로 둠\n' + txt); return; }
          var g = [], b = [];
          for (var j = 0; j < q.length; j++) { try { var y = await delSpc(q[j].id); if (y && y.ok) g.push(q[j]); else b.push(q[j].item); } catch (e) { b.push(q[j].item); } }
          log('🧹 확인 후 지움 ' + g.length + '개' + (b.length ? ' · 실패 ' + b.join(', ') : '') + '\n' + g.map(line).join('\n'));
        } finally { sameAsking = false; }
      }, 120);
    }
    return (gone.length ? ' · 🧹 규칙가 같은 특별단가 ' + gone.length + '개 지움' : '') + (bad.length ? ' · ⚠️ 못 지움 ' + bad.join(', ') : '') + (q.length ? ' · 🧹 확인 대기 ' + q.length + '개' : '');
  }

  var RKAUTO_KEY = 'mcw_rk_auto_v1';
  function rkAuto() { try { return JSON.parse(localStorage.getItem(RKAUTO_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function nkey(s) { return String(s || '').replace(/\s+/g, '').toUpperCase(); }
  /* 🛑 꺼 둠 (2026-11-10 11:15 실측) — 특별단가(전체)를 넣어도 꺼진 당일 줄 리모컨(rk_supply)은 안 바뀌었다
        (양미리 9,500 · 끝판왕문어 79,000 그대로). 리모컨에 쓰는 길은 [등록](daily_save)뿐 — 등록하면 판매사 화면에 나가서 홍팀장 결정 대기. */
  var RK_ON = false;
  async function rkSync(C) {
    if (!RK_ON) return { txt: '', wrote: 0 };
    if (!C || !C.ok) return { txt: '', wrote: 0 };
    var Sp = await get('machan_admin', 'special_list');
    if (!Sp || !Sp.ok) return { txt: ' · ⚠️ 리모컨 맞춤: 특별단가를 못 읽음', wrote: 0 };
    var mine = rkAuto(), won = function (n) { return Math.round(+n || 0).toLocaleString(); };
    var spc = {};
    (Sp.rows || []).forEach(function (r) { if (+r.member_srl === 0 && r.active === 'Y' && +r.price > 0) spc[nkey(r.item)] = r; });
    var todo = [];
    // ① 꺼진 당일 — 리모컨이 규칙가와 다르다
    (C.rows || []).forEach(function (r) {
      if (r.k !== 'day' || r.how !== 'off') return;
      var k = nkey(r.n), sell = +r.sell || 0, base = +r.base || 0, rk = +r.rk_supply || 0;
      if (!sell || !base || sell < base || rk === sell) return;
      if (spc[k] && !mine[k]) return;                       // 사람이 건 특별단가
      if (spc[k] && +spc[k].price === sell) return;         // 이미 넣었는데 리모컨만 안 바뀐 것 — 다시 안 쓴다
      todo.push({ wh: r.wh, item: r.n, price: sell, k: k, was: rk, base: base, why: '리모컨 ' + won(rk) + ' → ' + won(sell) });
    });
    // ② 내가 넣은 특별단가가 규칙가에서 벗어났다(공급가가 또 바뀜) → 따라 고친다
    Object.keys(mine).forEach(function (k) {
      var s = spc[k]; if (!s) { delete mine[k]; return; }
      var rule = +s.rule || 0, base = +s.base || 0;
      if (!rule || rule === +s.price || (base && rule < base)) return;
      if (todo.some(function (t) { return t.k === k; })) return;
      todo.push({ wh: s.wh, item: s.item, price: rule, k: k, was: +s.price, base: base, why: '규칙가 바뀜 ' + won(s.price) + ' → ' + won(rule) });
    });
    if (!todo.length) { try { localStorage.setItem(RKAUTO_KEY, JSON.stringify(mine)); } catch (e) {} return { txt: '', wrote: 0 }; }
    todo = todo.slice(0, 20);
    var fd = new FormData(); fd.append('a', 'special_bulk');
    fd.append('rows', JSON.stringify(todo.map(function (t) { return { wh: t.wh, item: t.item, price: t.price }; })));
    var x = await fetch('/xd/api.php?mid=machan_admin', { method: 'POST', credentials: 'same-origin', cache: 'no-store', body: fd }).then(function (r) { return r.json(); });
    if (!x || !x.ok) throw new Error((x && x.msg) || 'masterc 가 특별단가 저장을 거절했습니다');
    todo.forEach(function (t) { mine[t.k] = t.price; });
    try { localStorage.setItem(RKAUTO_KEY, JSON.stringify(mine)); } catch (e) {}
    // 리모컨에 실제로 실렸는지 다시 읽어 본다
    var C2 = null; try { C2 = await get('machan_admin', 'cost'); } catch (e) {}
    var now = {}; ((C2 && C2.rows) || []).forEach(function (r) { now[nkey(r.n)] = r; });
    var bad = [];
    var lines = todo.map(function (t) {
      var r = now[t.k], rk = r ? +r.rk_supply || 0 : -1;
      if (rk !== t.price) bad.push(t.item);
      return '· ' + t.item + ' (' + t.wh + ') ' + t.why + ' · 공급가 ' + won(t.base) + (rk === t.price ? ' ✅ 리모컨 반영' : ' ⚠️ 리모컨 ' + (rk < 0 ? '못 읽음' : won(rk)));
    });
    log('🧾 꺼진 당일 리모컨가 맞춤 ' + todo.length + '개 (특별단가 전체 = 규칙가)\n' + lines.join('\n'));
    notify('🧾 리모컨가 맞춤 ' + todo.length + '개', todo.slice(0, 5).map(function (t) { return t.item + ' ' + won(t.price); }).join('\n'));
    if (bad.length) notify('⚠️ 리모컨이 안 바뀐 상품 ' + bad.length + '개', bad.slice(0, 5).join('\n'));
    return { txt: ' · 🧾 리모컨 맞춤 ' + todo.length + '개' + (bad.length ? '(⚠️ 안 바뀜 ' + bad.length + ')' : ''), wrote: todo.length };
  }

  /* 🏷→📏 특별단가(전체)가 빠지면 그 당일 상품 등록가를 규칙가로 (2026-11-27 홍팀장 «특별단가 내리면 규칙가로 하도록» —
        초대왕 생대구 6kg급 특별단가를 지웠는데 당일 등록가 45,000 이 남아 규칙가 41,000 대신 45,000 에 나갔다.
        판매가 순서가 «당일 등록가 → 특별단가 → 규칙가» 라 특별단가만 지우면 등록가가 그대로 먹는다).
     · «빠짐» = 지난 판에 켜져 적용 중이던 전체 특별단가가 이번 판엔 없음(삭제·끔·기간 끝 — masterc 에서 지웠든 카탈로그에서 지웠든)
     · 대상 = 오늘 당일 등록(reg)이 있고 등록가 ≠ 규칙가(sug)인 줄만. 규칙가 < 공급가면 안 고치고 알림만.
     · 요청은 masterc [가격 수정]과 같은 daily_save(기간 0 = 지금 기간 그대로). 첫 판은 기준선만 적는다. */
  var SPCPREV_KEY = 'mcw_spc_prev_v1';
  async function spcGoneDayRule(Q) {
    var Sp = await get('machan_admin', 'special_list');
    if (!Sp || !Sp.ok || !Q || !Q.ok) return { n: 0, txt: '' };
    var k = function (s) { return String(s || '').replace(/\s+/g, '').toLowerCase(); };
    var won = function (n) { return Math.round(+n || 0).toLocaleString(); };
    var cur = {};
    (Sp.rows || []).forEach(function (r) { if (+r.member_srl === 0 && r.active === 'Y' && +r.price > 0 && r.per !== 'past' && r.per !== 'soon') cur[k(r.item)] = +r.price; });
    var prev = null; try { prev = JSON.parse(localStorage.getItem(SPCPREV_KEY) || 'null'); } catch (e) {}
    try { localStorage.setItem(SPCPREV_KEY, JSON.stringify(cur)); } catch (e) {}
    if (!prev) return { n: 0, txt: '' };
    var gone = Object.keys(prev).filter(function (x) { return !(x in cur); });
    if (!gone.length) return { n: 0, txt: '' };
    var rows = (Q.cands || []).filter(function (r) { return r.k === 'day' && r.reg && gone.indexOf(k(r.n)) >= 0 && +r.sug > 0 && +r.reg.price !== +r.sug; });
    var ok = [], skip = [], fail = [];
    for (var i = 0; i < rows.length; i++) {
      var c = rows[i];
      var ls = lossOf(c, +c.sug);
      if (ls) { skip.push('· ' + c.n + ' 규칙가 ' + won(c.sug) + ' < ' + ls.t + ' ' + won(ls.v) + ' — 등록가 ' + won(c.reg.price) + ' 그대로'); continue; }
      try {
        var fd = new FormData();
        fd.append('a', 'daily_save'); fd.append('wh', c.wh); fd.append('item', c.n); fd.append('price', String(Math.round(+c.sug)));
        fd.append('ship_txt', c.ship || ''); fd.append('tax', c.tax || ''); fd.append('memo', (c.reg && c.reg.memo) || ''); fd.append('days', '0');
        var y = await fetch('/xd/api.php?mid=machan_admin&a=daily_save', { method: 'POST', body: fd, credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); });
        if (y && y.ok) ok.push('· ' + c.n + ' (' + c.wh + ') 등록가 ' + won(c.reg.price) + ' → 규칙가 ' + won(c.sug) + ' (특별단가 ' + won(prev[k(c.n)]) + ' 빠짐)');
        else fail.push(c.n + ' — ' + ((y && y.msg) || '거절'));
      } catch (e) { fail.push(c.n + ' — ' + (e && e.message ? e.message : e)); }
    }
    if (ok.length) { log('📏 특별단가 빠진 당일 → 규칙가 ' + ok.length + '개\n' + ok.join('\n')); notify('📏 특별단가 빠짐 → 규칙가 ' + ok.length + '개', ok.slice(0, 5).join('\n')); }
    if (skip.length) { log('⚠️ 특별단가 빠졌는데 규칙가가 원가보다 낮아 안 고침 ' + skip.length + '개\n' + skip.join('\n')); notify('⚠️ 규칙가 < 원가 — 등록가 안 고침', skip.slice(0, 3).join('\n')); }
    if (fail.length) { log('⚠️ 규칙가 맞춤 실패 ' + fail.length + '개\n' + fail.join('\n')); notify('⚠️ 규칙가 맞춤 실패 ' + fail.length + '개', fail.slice(0, 3).join('\n')); }
    return { n: ok.length, txt: (ok.length ? ' · 📏 특별단가 빠진 당일 규칙가 ' + ok.length + '개' : '') + (skip.length ? ' · ⚠️ 규칙가<원가 ' + skip.length + '개' : '') + (fail.length ? ' · ⚠️ 맞춤 실패 ' + fail.length + '개' : '') };
  }

  /* ── 🐟 당일 자동 등록 — mc-day.js ① 과 같은 규칙·같은 요청(daily_save · 규칙가 · 오늘만) ── */
  var DAYSKIP_KEY = 'mcw_dayskip_v1';
  function saveDaily(c) {
    var fd = new FormData();
    fd.append('a', 'daily_save');
    fd.append('wh', c.wh); fd.append('item', c.n); fd.append('price', String(c.sug));
    fd.append('ship_txt', c.ship || ''); fd.append('tax', c.tax || ''); fd.append('memo', ''); fd.append('days', '1');
    return fetch('/xd/api.php?mid=machan_admin&a=daily_save', { method: 'POST', body: fd, credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.json(); });
  }
  async function dayRegister(Q) {
    var won = function (n) { return Math.round(+n || 0).toLocaleString(); };
    var fresh = (Q.cands || []).filter(function (r) { return r.k === 'day' && !r.reg && r.remain > 0; });
    var under = function (r) { return lossOf(r, +r.sug); };   // 원가 기준 (12-21)
    var lv = function (c) { return under(c).v; };
    var go = fresh.filter(function (r) { return +r.sug > 0 && !under(r); });
    var loss = fresh.filter(function (r) { return +r.sug > 0 && under(r); });
    var ok = [], fail = [];
    for (var i = 0; i < go.length; i++) {
      try {
        var x = await saveDaily(go[i]);
        if (x && x.ok) ok.push(go[i]); else fail.push(go[i].n + ' — ' + ((x && x.msg) || '거절'));
      } catch (e) { fail.push(go[i].n + ' — ' + (e && e.message ? e.message : e)); }
    }
    if (ok.length) {
      log('🐟 당일 자동 등록 ' + ok.length + '개\n' + ok.map(function (c) { return '· ' + c.n + ' (' + c.wh + ') ' + won(c.sug) + ' · 잔여 ' + c.remain; }).join('\n'));
      notify('🐟 당일 자동 등록 ' + ok.length + '개', ok.slice(0, 5).map(function (c) { return c.n + ' ' + won(c.sug); }).join('\n'));
    }
    if (fail.length) { log('⚠️ 당일 등록 실패 ' + fail.length + '개\n' + fail.slice(0, 10).join('\n')); notify('⚠️ 당일 등록 실패 ' + fail.length + '개', fail.slice(0, 3).join('\n')); }
    /* 규칙가 < 원가 — 등록하지 않는다. 같은 상품·같은 값이면 한 번만 묻는다 */
    if (loss.length) {
      var prev = {}; try { prev = JSON.parse(localStorage.getItem(DAYSKIP_KEY) || '{}') || {}; } catch (e) {}
      var cur = {}; loss.forEach(function (c) { cur[c.n + '|' + c.sug + '|' + lv(c)] = 1; });
      try { localStorage.setItem(DAYSKIP_KEY, JSON.stringify(cur)); } catch (e) {}
      var nw = loss.filter(function (c) { return !prev[c.n + '|' + c.sug + '|' + lv(c)]; });
      if (nw.length) {
        var lines = nw.map(function (c) { return '· ' + c.n + ' (잔여 ' + c.remain + ' · 규칙가 ' + won(c.sug) + ' / ' + under(c).t + ' ' + won(lv(c)) + ' → 마진 ' + won(c.sug - lv(c)) + ')'; }).join('\n');
        log('⚠️ 당일 등록 안 함(마진 마이너스) ' + nw.length + '개\n' + lines);
        notify('⚠️ 당일 등록 안 함 ' + nw.length + '개 — 마진 마이너스', nw.slice(0, 5).map(function (c) { return c.n; }).join('\n'));
        S.dayAsk = '⚠️ 당일 — 수량은 있는데 규칙가가 원가보다 낮아 등록하지 않았습니다 (' + nw.length + '개)\n\n' + lines
          + '\n\n[확인] masterc 당일상품 열기 — 가격 정해서 손으로 등록   [취소] 닫기';
      }
    }
    return { ok: ok.length, txt: (ok.length ? ' · 🐟 새로 등록 ' + ok.length + '개' : '') + (fail.length ? ' · ⚠️ 등록 실패 ' + fail.length + '개' : '') };
  }

  /* ── 💸 새 저마진 상품 — 업체 화면에 떠 있는 것(상품리스트 items·today)만, 직전에 없던 것만 알린다 ── */
  function lowmCheck(C, L) {
    if (!C || !C.ok) return;
    var on = {};
    [].concat(L.items || [], L.today || []).forEach(function (p) { on[String(p.n).replace(/\s+/g, '').toLowerCase()] = 1; });
    var now = (C.rows || []).filter(function (r) {
      var sell = +r.sell || 0, cost = +r.cost || 0;
      if (!(sell > 0 && cost > 0)) return false;
      if (!on[String(r.n).replace(/\s+/g, '').toLowerCase()]) return false;
      return (sell - cost) / sell * 100 <= LOWM_MAX;
    }).map(function (r) {
      var sell = +r.sell, cost = +r.cost;
      return { n: r.n, wh: r.wh, sell: sell, cost: cost, rate: Math.round((sell - cost) / sell * 1000) / 10 };
    });
    var prev = null; try { prev = JSON.parse(localStorage.getItem(SEEN_KEY) || 'null'); } catch (e) {}
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(now.map(function (x) { return x.n; }))); } catch (e) {}
    if (!prev) { log('💸 저마진 기준 잡음 — 지금 ' + now.length + '개 (다음부터 새로 생기는 것만 알립니다)'); return; }
    var had = {}; prev.forEach(function (n) { had[n] = 1; });
    var fresh = now.filter(function (x) { return !had[x.n]; });
    if (!fresh.length) return;
    var won = function (n) { return Math.round(n).toLocaleString(); };
    var lines = fresh.slice(0, 15).map(function (x) { return '· ' + x.n + ' (' + x.wh + ') 판매가 ' + won(x.sell) + ' / 원가 ' + won(x.cost) + ' → ' + x.rate + '%'; }).join('\n')
      + (fresh.length > 15 ? '\n… 외 ' + (fresh.length - 15) + '개' : '');
    log('💸 새 저마진 ' + fresh.length + '개\n' + lines);
    notify('💸 새 저마진 상품 ' + fresh.length + '개', fresh.slice(0, 5).map(function (x) { return x.n + ' ' + x.rate + '%'; }).join('\n'));
    setTimeout(function () {
      if (confirm('💸 마진율 ' + LOWM_MAX + '% 이하 상품이 새로 생겼습니다 — ' + fresh.length + '개\n\n' + lines
        + '\n\n[확인] 카탈로그 저마진 화면 열기   [취소] 닫기')) window.open(CATALOG, 'catalog_lowm');
    }, 50);
  }

  /* ── 🔴 고정가 역마진 (2026-10-15 홍팀장 「고정값을 해놔도 거기서 역마진 날 수 있어 — 고정가도 체크해야 해」) ──
     연안 오육미전복 1kg: 아침 당일 등록가 39,500(공급가 38,500 기준)으로 고정 → 낮에 공급가 41,500 으로 올랐는데
     등록가는 그대로라 한 개당 2,000 밑졌다. 특별단가(전체)도 같다 — 규칙을 안 타서 공급가가 올라도 안 따라간다.
     → 매 확인마다 «판매가 < 원가»(역마진)를 찾는다 (12-21, 옛 기준은 공급가).
       상시 = a=cost 의 sell(특별단가 반영된 웹 판매가), 당일 = daily_cand 의 켜둔 등록가(reg.price).
     같은 상품·같은 값이면 한 번만 알린다(공급가가 또 오르면 다시 알린다). */
  var LOSS_KEY = 'mcw_loss_seen_v1';
  /* 💰 역마진 = 원가 기준 (2026-12-21 홍팀장 「일반 상품이랑 당일도 원가 기준으로 바꿔」 — 원가와 같으면 제로마진). 원가를 모를 때만 공급가로 본다.
     원가 = 원가 + (원가 택배비 − 받는 택배비), 서버 mcCostEff 와 같은 식. */
  var ECS = {};
  function ecLoad(C) { if (C && C.ok) { ECS = {}; (C.rows || []).forEach(function (r) { ECS[nkey(r.n)] = { c: +r.cost || 0, cs: +r.cost_ship || 0 }; }); } }
  function effCost(r) {
    var x = ECS[nkey(r.n)] || {}, c = +r.cost || x.c || 0, cs = +r.cost_ship || x.cs || 0, m = String(r.ship || '').replace(/,/g, '').match(/\d+/);
    return c > 0 ? c + (cs > 0 ? cs - (m ? +m[0] : 0) : 0) : 0;
  }
  function lossOf(r, p) { var c = effCost(r), b = +r.base || 0; return c > 0 ? (p < c ? { t: '원가', v: c } : null) : (b > 0 && p < b ? { t: '공급가', v: b } : null); }
  function lossCheck(C, Q) {
    ecLoad(C);
    var out = [], won = function (n) { return Math.round(n).toLocaleString(); };
    (C && C.ok ? (C.rows || []) : []).forEach(function (r) {
      if (r.k === 'day') return;                                   // 당일은 아래 daily_cand 로 본다
      var sell = +r.sell || 0, ls = lossOf(r, sell);
      if (sell > 0 && ls) out.push({ n: r.n, wh: r.wh, sell: sell, base: ls.v, bt: ls.t, how: r.how === 'special' ? '특별단가' : '규칙', at: '#special' });
    });
    (Q && Q.ok ? (Q.cands || []) : []).forEach(function (r) {
      if (r.k !== 'day' || !r.reg || !r.reg.on) return;
      var sell = +r.reg.price || 0, ls = lossOf(r, sell);
      if (sell > 0 && ls) out.push({ n: r.n, wh: r.wh, sell: sell, base: ls.v, bt: ls.t, how: '당일 등록가', at: '#daily', remain: r.remain });
    });
    S.loss = out;
    var prev = {}; try { prev = JSON.parse(localStorage.getItem(LOSS_KEY) || '{}') || {}; } catch (e) {}
    var cur = {}; out.forEach(function (x) { cur[x.n + '|' + x.sell + '|' + x.base] = 1; });
    try { localStorage.setItem(LOSS_KEY, JSON.stringify(cur)); } catch (e) {}
    var fresh = out.filter(function (x) { return !prev[x.n + '|' + x.sell + '|' + x.base]; });
    if (!fresh.length) return;
    var lines = fresh.slice(0, 15).map(function (x) {
      return '· ' + x.n + ' (' + x.wh + ', ' + x.how + ') 판매가 ' + won(x.sell) + ' < ' + x.bt + ' ' + won(x.base)
        + ' → 개당 ' + won(x.base - x.sell) + ' 손해' + (x.remain != null ? ' · 잔여 ' + x.remain : '');
    }).join('\n') + (fresh.length > 15 ? '\n… 외 ' + (fresh.length - 15) + '개' : '');
    log('🔴 역마진 ' + fresh.length + '개\n' + lines);   // 알림·확인창은 lossAsk(서버 긴급 목록)가 한 번만 띄운다
    // 확인창은 tick 이 카탈로그로 보낸 «뒤에» 띄운다 — 먼저 띄우면 카탈로그가 옛 값으로 열린다(confirm 이 보내기를 멈춰 세운다)
    S.lossAsk = '🔴 역마진 — 판매가가 원가보다 낮습니다 (' + fresh.length + '개)\n\n' + lines
      + (fresh.some(function (x) { return x.at === '#daily'; }) ? '\n\n🙈 당일은 업체 화면에서 숨겨 뒀습니다 — 단가를 고치거나 [✅ 이 가격으로 노출]을 눌러야 다시 보입니다.' : '')
      + '\n\n[확인] 확인하러 가기 — 카탈로그 «지금 바로 확인할 상품»에서 단가 수정   [취소] 닫기';
  }
  /* 🔴 확인하러 가기 = 카탈로그 저마진의 «지금 바로 확인할 상품» 탭 (2026-10-16 홍팀장) */
  /* 🆕 신상품 소식글 초안에 masterc 상세를 채운다 (2026-10-16 홍팀장 「글이 너무 짧다, 상품 상세도 참고」).
     상세(a=doc)는 masterc 로그인이 있어야 읽힌다 → 이 창이 읽어 «○ 제목» 섹션으로 잘라 서버(npdetail)로. 서버가 초안·카톡 짧은 글을 다시 짓는다. */
  function npSections(html) {
    var doc = new DOMParser().parseFromString(String(html || '').replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)[^>]*>/gi, '$&\n'), 'text/html');
    var lines = String(doc.body ? doc.body.textContent : '').split('\n').map(function (l) { return l.replace(/\s+/g, ' ').trim(); })
      .filter(function (l) { return l && !/^[ㄱ-ㅣ\s.~!]+$/.test(l); });
    var out = [], cur = { h: '', lines: [] };
    lines.forEach(function (l) {
      if (/^[○●◎■▶]/.test(l)) { if (cur.h || cur.lines.length) out.push(cur); cur = { h: l.replace(/^[○●◎■▶]\s*/, ''), lines: [] }; }
      else cur.lines.push(l);
    });
    if (cur.h || cur.lines.length) out.push(cur);
    return out.slice(0, 20);
  }
  async function npDetailFill() {
    try {
      var j = await edge({ action: 'npneed', key: KEY });
      if (!j || !j.ok || !j.rows || !j.rows.length) return;
      for (var i = 0; i < j.rows.length; i++) {
        var r = j.rows[i];
        var d = await get('board_eJGl96', 'doc', '&srl=' + r.srl);
        if (!d || !d.ok || !d.doc) continue;
        var s = await edge({ action: 'npdetail', key: KEY, id: r.id, sections: npSections(d.doc.html) });
        if (s && s.ok) log('🆕 신상품 초안에 상세 반영 — ' + r.name + ' (' + s.len + '자)');
      }
    } catch (e) {}
  }

  /* 🔴 긴급 확인 — 서버(lowmq)가 정한 «지금 바로 확인할 상품» 중 아직 안 물어본 것만, 한 개씩 순서대로 묻는다
     (2026-10-16 홍팀장 「변경 있는 상품 순차적으로 하나씩 물어봐라 / 괜찮음 누른 건 안 물어봐도 됨」).
     기준(역마진 + 마진율 6% 미만 중 새로 생기거나 값이 바뀐 것, 👌괜찮음 제외)은 서버 한 곳에서만 정한다. */
  var URG_KEY = 'mcw_urgent_asked_v1';
  async function urgentList() {
    try { var j = await edge({ action: 'lowmq', key: KEY }); return j && j.ok ? (j.rows || []) : null; } catch (e) { return null; }
  }
  function lossAsk(rows) {
    var d = S.dayAsk; S.lossAsk = ''; S.dayAsk = '';
    var asked = {}; try { asked = JSON.parse(localStorage.getItem(URG_KEY) || '{}') || {}; } catch (e) {}
    var fresh = (rows || []).filter(function (r) { return !asked[r.n + '|' + r.at]; })
      .sort(function (a, b) { return (a.at || 0) - (b.at || 0); });          // 먼저 생긴 것부터 하나씩
    if (rows) {
      var keep = {}; rows.forEach(function (r) { var k = r.n + '|' + r.at; keep[k] = asked[k] || (fresh.indexOf(r) >= 0 ? 1 : 0); });
      fresh.forEach(function (r) { keep[r.n + '|' + r.at] = 1; });
      try { localStorage.setItem(URG_KEY, JSON.stringify(keep)); } catch (e) {}
    }
    if (fresh.length) {
      log('🔴 확인할 상품 새로 ' + fresh.length + '개\n' + fresh.map(function (r) { return '· ' + r.n + ' (' + r.wh + ', ' + r.why + (r.hold ? ' · 업체 화면 숨김' : '') + ')'; }).join('\n'));
      notify('🔴 확인할 상품 ' + fresh.length + '개', fresh.slice(0, 5).map(function (r) { return r.n + ' — ' + r.why; }).join('\n'));
    }
    setTimeout(function () {
      for (var i = 0; i < fresh.length; i++) {
        var r = fresh[i];
        var m = '🔴 확인할 상품 (' + (i + 1) + '/' + fresh.length + ')\n\n' + r.n + '  (' + r.wh + ' · ' + (r.k === '당일' ? '🐟 당일' : '상시') + ')\n→ ' + r.why
          + (r.why === '역마진' ? ' — 판매가가 원가보다 낮습니다'
             : r.why === '규격 역전' ? ' — 더 큰 규격(' + (r.big || '') + ')보다 비쌉니다. 옛 특별단가·등록가가 남아 있는지 확인하세요'
             : ' — 마진율 6% 미만으로 새로 들어왔거나 값이 바뀌었습니다')
          + (r.hold ? '\n🙈 업체 화면에서 숨겨 뒀습니다 — 단가를 고치거나 [✅ 이 가격으로 노출]을 눌러야 다시 보입니다.' : '')
          + '\n\n[확인] 확인하러 가기 — 카탈로그 «지금 바로 확인할 상품» (단가 수정 · 👌 괜찮음)\n[취소] ' + (i + 1 < fresh.length ? '다음 상품' : '닫기');
        if (confirm(m)) { window.open(CATALOG_LOSS, 'catalog_lowm'); break; }
      }
      if (d && confirm(d)) window.open('https://masterc.kr/machan_admin#daily', 'mc_admin');
    }, 50);
  }

  /* 📝 스펙 최신화 자동 — 08:30, 09:00 … 15:30. 창이 늦게 열렸으면 지금 칸을 바로 돌리고, 같은 칸은 두 번 안 돈다.
     마지막 칸(15:30)은 5분 안에만 시작한다. 보내기(tick)와 겹치면 MC_SPEC 저장이 서로 덮으니 끝나길 기다렸다 다음 1분에 본다. */
  var SPEC_SLOT_KEY = 'mcw_spec_slot_v1', busy = false;
  function specSlot() {
    var p = {}; new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
      .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    var t = (+p.hour % 24) * 60 + (+p.minute);
    if (t < 510 || t > 935) return '';
    return p.year + p.month + p.day + '|' + (Math.floor(t / 30) * 30);
  }
  function specLib() {
    if (window.SPECSYNC) return Promise.resolve();
    return new Promise(function (res, rej) { var s = document.createElement('script'); s.src = 'https://chanwha0221-cmyk.github.io/baljuseo/spec-sync.js?v=' + Date.now(); s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }
  async function specTick() {
    var slot = specSlot();
    if (!slot || busy) return;
    var last = ''; try { last = localStorage.getItem(SPEC_SLOT_KEY) || ''; } catch (e) {}
    if (last === slot) return;
    try { localStorage.setItem(SPEC_SLOT_KEY, slot); } catch (e) {}
    busy = true;
    try {
      await specLib();
      var R = await window.SPECSYNC.run(function () {});
      S.specMsg = hm() + ' ' + R.total + '건 대조, ' + R.fixed.length + '건 고침' + (R.firstRun ? ' (첫 실행 기준 잡음)' : '') + (R.fail.length ? ' · 실패 ' + R.fail.length + '건' : '');
      log('📝 스펙 최신화 — ' + S.specMsg + (R.fixed.length ? '\n' + R.fixed.map(function (f) { return '■ ' + f.name + '\n   ' + f.ch.join('\n   '); }).join('\n') : ''));
      if (R.fixed.length) notify('📝 스펙 ' + R.fixed.length + '건 고침', R.fixed.slice(0, 5).map(function (f) { return f.name; }).join('\n'));
    } catch (e) {
      var m = (e && e.message) ? e.message : String(e);
      S.specMsg = hm() + ' ⚠️ 실패: ' + m;
      log('⚠️ 스펙 최신화 실패: ' + m); notify('⚠️ 스펙 최신화 실패', m);
    }
    busy = false;
    paint();
  }

  async function tick(force) {
    // ⏰ 시간 제한 없음 (2026-10-15 홍팀장 「시간은 상관없을 거 같은데, 열려 있으면 계속 감시해」) — inHours 는 안 쓴다
    if (busy) return;
    busy = true;
    try {
      var s = await signature();
      S.lastCheck = Date.now(); S.err = '';
      var changed = s.sig !== S.sig, stale = Date.now() - S.lastPush >= FULL_MS;
      if (changed || stale || force) {
        var why = force ? '처음 시작' : (changed && S.sig ? '변동 감지' : '30분 정기');
        var r = await push();
        S.sig = s.sig; S.lastPush = Date.now(); S.pushes++;
        S.lastMsg = '✅ ' + why + ' → 카탈로그 반영\n' + r;
        log(why + ' → ' + r);
      } else {
        S.lastMsg = '변동 없음 (변동사항 최근 2일 ' + s.chgN + '건)';
      }
    } catch (e) {
      var m = (e && e.message) ? e.message : String(e);
      if (S.err !== m) { log('⚠️ ' + m); notify('⚠️ masterc 변동 감시', m); }
      S.err = m;
    }
    paint();
    await npDetailFill();
    busy = false;
    lossAsk(await urgentList());
  }

  try { if (window.Notification && Notification.permission === 'default') Notification.requestPermission(); } catch (e) {}
  paint();
  tick(true);
  setInterval(function () { tick(false); }, CHECK_MS);
  setInterval(specTick, 60 * 1000);
  /* 🔄 새 코드가 올라오면 스스로 새로고침 (2026-11-08 홍팀장 「맨날 할 필요 없다고 하는데 왜 맨날 안 되냐」).
       켜 둔 창은 처음 불러온 코드로만 돌아서, 고쳐 올려도 홍팀장이 창을 새로고침하기 전엔 옛 코드였다.
       10분마다 mc-watch.js 를 다시 받아 처음 것과 다르면, 돌고 있는 일이 없을 때 창을 새로고침한다(#mcwatch 가 남아 있어 다시 감시가 켜진다). */
  var SELF = 'https://chanwha0221-cmyk.github.io/baljuseo/mc-watch.js';
  function selfSig() { return fetch(SELF + '?v=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (t) { return t ? hash(t) : ''; }); }
  var bootSig = '';
  selfSig().then(function (s) { bootSig = s; }, function () {});
  setInterval(function () {
    if (!bootSig || busy) return;
    selfSig().then(function (s) {
      if (s && s !== bootSig && !busy) { log('🔄 감시 코드가 새로 올라와 창을 새로고침합니다'); setTimeout(function () { location.reload(); }, 1500); }
    }, function () {});
  }, 10 * 60 * 1000);
})();
