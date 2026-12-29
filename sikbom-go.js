/* 🛒 식봄 한 번에 — 송장 입력 + 재고 없는 상품 판매중지 + 마진 모자란 상품 판매가 올리기 (2026-12-21 홍팀장 「버튼 하나로 다 할수 있지 않냐」「그냥 바로 가능하게 만들어」)
   식봄마진.html 맨 위 칸. ① [식봄 확인] = 읽기만 하고 바꿀 목록을 보여 준다 ② [실행] = 체크한 것만 식봄에 넣고, 다시 읽어 확인한다.
   식봄·그룹웨어는 다른 사이트라 «sikbomgo» 창을 열고 그 창의 다리(sikbom-bridge.js, 확장이 꽂음)에 부탁한다.
   🧾 [발주로 옮기기] = 체크한 신규 주문을 카탈로그 🧾 대신 발주(식봄) 칸에 채우고 식봄 «발주확인»까지 (2026-12-21 홍팀장 「카탈로그 발주로 옮기기 버튼도」).
      발주를 넣는 건 그 화면에서 사람이 한다. 발주확인이 안 된 주문은 옮기지 않는다. 재고 0 은 체크를 풀어 둔다.
   ↩️ 다시 판매중으로 켜기도 여기서 한다(2026-12-22 홍팀장 «왜 다시 열기는 없어») — 기준은 아래 빨간 칸과 같은 canReopen.
   🔴 저절로 도는 일은 없다. 판매가는 올리기만 한다 — 셈은 마진판과 같은 newPrice·rateMin. */
(function (root) {
  var K = function (s) { return String(s || '').replace(/\s+/g, '').toLowerCase(); };
  var D = function (s) { return String(s || '').replace(/\D/g, ''); };
  var NOTRK = '아직 운송장이 없습니다';
  /* 운송장 «(제주) A x 2 / B x 1» → [{k,n,q}] */
  function items(s) {
    return String(s || '').replace(/^\s*\(제주\)\s*/, '').split(' / ').map(function (t) {
      var m = t.trim().replace(/^\(제주\)\s*/, '').match(/^(.*\S)\s+x\s+(\d+)$/); return m ? { n: m[1], k: K(m[1]), q: +m[2] } : null;
    }).filter(Boolean);
  }
  /* 송장 짝 맞추기 — 받는 분·연락처·상품(완전일치)·수량이 다 맞고 발주일이 주문일 이후일 때만. 애매하면 넣지 않는다.
     orders [{id,at,nm,ph,n,code,q}] · inv [{dt,item,cour,trk,nm,ph}] · used [{trk,n,code}] · names(o) → 같은 상품으로 볼 이름들(우리 상품명 포함) */
  function match(orders, inv, used, names) {
    var ks = function (o) { return names(o).map(K).filter(Boolean); };
    var done = {}; used.forEach(function (u) { ks(u).forEach(function (k) { done[u.trk + '|' + k] = 1; }); });
    var L = []; inv.forEach(function (r) { items(r.item).forEach(function (i) { L.push({ dt: r.dt, trk: r.trk, cour: r.cour, p: K(r.nm) + '|' + D(r.ph), k: i.k, n: i.n, q: i.q }); }); });
    var out = {};
    orders.slice().sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; }).forEach(function (o) {
      var me = K(o.nm) + '|' + D(o.ph), day = o.at.slice(0, 10), k = ks(o);
      var mine = L.filter(function (l) { return l.p === me && l.dt >= day; });
      var c = mine.filter(function (l) { return k.indexOf(l.k) >= 0 && !l.took && !done[l.trk + '|' + l.k]; });
      var same = orders.filter(function (x) { return K(x.nm) + '|' + D(x.ph) === me && ks(x).some(function (z) { return k.indexOf(z) >= 0; }); });
      var ex = c.filter(function (l) { return l.q === o.q; }), hit = null, use = [], why = '';
      var twin = same.filter(function (x) { return x.q === o.q; }).length;
      if (ex.length && ex.length <= twin) { ex.sort(function (a, b) { return a.dt < b.dt ? -1 : 1; }); hit = ex[0]; use = [hit]; }
      else if (ex.length) why = '맞는 송장이 ' + ex.length + '개라 고르지 않았습니다';
      else if (c.length && same.length === 1) {   // 나뉘어 나간 주문 — 같은 날 것의 수량 합이 맞으면 첫 송장
        var days = c.map(function (l) { return l.dt; }).filter(function (x, i, a) { return a.indexOf(x) === i; });
        var ok = days.filter(function (d) { return c.filter(function (l) { return l.dt === d; }).reduce(function (a, l) { return a + l.q; }, 0) === o.q; });
        if (ok.length === 1) { use = c.filter(function (l) { return l.dt === ok[0]; }); hit = use[0]; }
        else why = '수량이 다릅니다 (운송장 ' + c.map(function (l) { return l.q + '개'; }).join('·') + ')';
      }
      else if (c.length) why = '같은 분 주문이 여러 건이라 고르지 않았습니다';
      else if (mine.some(function (l) { return k.indexOf(l.k) < 0; })) why = '운송장 상품명이 다릅니다 (' + mine.filter(function (l) { return k.indexOf(l.k) < 0; }).map(function (l) { return l.n; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(', ') + ')';
      else why = NOTRK;
      use.forEach(function (l) { l.took = 1; });
      out[o.id] = hit ? { trk: hit.trk, cour: hit.cour, dt: hit.dt, split: use.length > 1 ? use.length : 0 } : { why: why };
    });
    return out;
  }
  /* 식봄 주문 → 카탈로그 발주 한 줄. 업체명 칸은 비운다(정산업체 = 식봄) */
  function toRow(o, name) {
    var z = D(o.zip), ad = String(o.ad || '').trim();
    return { biz: '', name: name, qty: String(o.q), rcv: o.nm, addr: z && ad.indexOf(z) < 0 ? '(' + z + ')' + ad : ad, tel: o.ph, msg: o.msg || '', otel: '' };
  }
  /* 🔁 이미 발주에 들어간 주문 찾기 (2026-12-29 정수진·김부귀 — 직접 넣은 발주라 식봄 발주확인이 안 눌려 신규로 또 떴다)
     sent = 발주 목록 [{no,at,cname,prod,rcv,tel,state}]. 받는 분+연락처+상품명(완전일치)+수량, 발주 시각 ≥ 주문 시각.
     sentOut(이미 배송으로 넘어간 주문)이 자기 몫을 먼저 가져간다 — 같은 분의 재주문이 앞 주문 발주에 붙지 않게.
     반환 {주문id:{no}} = 이미 들어감 / {주문id:{why}} = 발주는 있는데 수량이 안 맞음(사람이 본다) */
  function placed(orders, sentOut, sent, names) {
    var L = [];
    sent.forEach(function (r) {
      if (K(r.cname) !== '식봄' || String(r.state).trim() === '취소') return;
      items(r.prod).forEach(function (i) { L.push({ no: r.no, at: String(r.at).slice(0, 16), p: K(r.rcv) + '|' + D(r.tel), k: i.k, q: i.q }); });
    });
    L.sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; });
    var asc = function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : 0; }, out = {};
    function take(o) {
      var me = K(o.nm) + '|' + D(o.ph), ks = names(o).map(K).filter(Boolean), at = String(o.at).slice(0, 16);
      var c = L.filter(function (l) { return !l.took && l.p === me && l.at >= at && ks.indexOf(l.k) >= 0; });
      if (!c.length) return null;
      var one = c.filter(function (l) { return l.q === o.q; })[0], use = one ? [one] : [];
      if (!one) {   // 나눠 넣은 발주(70 = 15×4+10)는 같은 발주번호 안의 합으로
        c.map(function (l) { return l.no; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).some(function (no) {
          var g = c.filter(function (l) { return l.no === no; }); if (g.reduce(function (a, l) { return a + l.q; }, 0) !== o.q) return false; use = g; return true;
        });
      }
      if (!use.length) return { why: '이 분 같은 상품 발주가 이미 있는데 수량이 다릅니다 (' + c.map(function (l) { return l.no + ' ' + l.q + '개'; }).join(', ') + ')' };
      use.forEach(function (l) { l.took = 1; });
      return { no: use[0].no };
    }
    sentOut.slice().sort(asc).forEach(take);
    orders.slice().sort(asc).forEach(function (o) { var r = take(o); if (r) out[o.id] = r; });
    return out;
  }
  if (typeof module !== 'undefined' && module.exports) { module.exports = { match: match, items: items, toRow: toRow, placed: placed }; return; }

  /* ── 창 하나로 두 사이트 ── */
  var W = null, wait = {}, seq = 0, S = null, O = null, busy = false, box = 'go';   // S = 아래 칸(송장·품절·판매가), O = 위 칸(발주). 서로 안 지운다
  var GW = 'https://service.masterc.co.kr', FS = 'https://seller.foodspring.co.kr';
  window.addEventListener('message', function (ev) {
    if ((ev.origin !== GW && ev.origin !== FS) || !W || ev.source !== W) return;
    var m = ev.data; if (!m || m.sikb !== 2 || !wait[m.rid]) return;
    var w = wait[m.rid]; delete wait[m.rid]; clearTimeout(w.t);
    if (m.ok) w.ok(m.data); else w.no(new Error(m.error || '실패했습니다.'));
  });
  function ask(origin, cmd, extra, ms) {
    return new Promise(function (ok, no) {
      if (!W || W.closed) return no(new Error('식봄 창이 닫혔습니다. ①을 다시 눌러 주세요.'));
      var rid = 's' + (++seq) + '_' + Date.now();
      wait[rid] = { ok: ok, no: no, t: setTimeout(function () { delete wait[rid]; var e = new Error('식봄 답이 늦습니다. 식봄 화면에서 처리됐는지 확인한 뒤 다시 눌러 주세요.'); e.slow = 1; no(e); }, ms || 120000) };
      W.postMessage(Object.assign({}, extra || {}, { sikb: 1, rid: rid, cmd: cmd }), origin);
    });
  }
  var nap = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  async function ready(origin, label) {
    var t0 = Date.now(), seen = 0;
    while (Date.now() - t0 < (seen ? 180000 : 25000)) {
      if (W.closed) throw new Error('식봄 창이 닫혔습니다. ①을 다시 눌러 주세요.');
      try {
        var p = await ask(origin, 'ping', {}, 1200);
        if (p.login) return;
        seen = 1; say(label + ' 로그인이 풀렸습니다. 열린 창에서 로그인해 주세요 (3분 기다립니다).', 1);
      } catch (e) { if (!e.slow) throw e; }
      await nap(500);
    }
    throw new Error(label + ' 창과 연결되지 않았습니다. 크롬 확장 «마스터 수량대조»가 1.7.0 이상인지, ' + label + '에 로그인돼 있는지 확인해 주세요.');
  }

  /* 🧾 카탈로그 «대신 발주»에서 식봄 발주를 넣은 직후 — 그 발주로 들어간 신규 주문만 식봄 발주확인 (2026-12-29 홍팀장 「오늘도 신규주문에서 안 넘어갔는데」
     — 식봄 엑셀을 발주 화면에 바로 넣으면 마진판 ①②를 안 거쳐 발주확인이 빠졌다). order.js sikChk 가 부른다. 사람이 [발주 넣기]를 눌렀을 때만 돈다.
     win = 누른 순간 연 «sikbomgo» 창, call(action,data) = 카탈로그 서버 호출, note(글) = 진행 표시. 반환 {done, left:[이름], why:[글]} */
  var SAY = null;
  if (!document.getElementById('od-scan')) {
    root.SIKCHK = async function (win, call, note) {
      W = win; SAY = note;
      W.location.href = FS + '/vendor/order/list/send';
      note('식봄 신규 주문을 읽는 중입니다…'); await ready(FS, '식봄');
      var o = (await ask(FS, 'orders')).rows, nw = o.filter(function (x) { return x.ds === 'OSD001' && live(x); });
      if (!nw.length) return { done: 0, left: [], why: [] };
      var us = (await ask(FS, 'used')).rows, map = {};
      try { map = JSON.parse(((await call('mailset', {})).set || {}).sikbom_map || '{}') || {}; } catch (e) { throw new Error('상품명 짝 자료를 못 읽었습니다. ' + e.message); }
      var from = o.concat(us).map(function (x) { return String(x.at).slice(0, 10); }).filter(function (x) { return /^\d{4}-\d\d-\d\d$/.test(x); }).sort()[0];
      var r = await call('list', { from: from });
      if (!r || !r.master || !Array.isArray(r.rows) || r.cut) throw new Error('발주 목록을 다 못 읽어 발주확인을 누르지 않았습니다.');
      var put = placed(o.filter(live), us, r.rows, function (x) { return [x.n, map[x.code] || map[x.n] || '']; });
      var hit = nw.filter(function (x) { return (put[x.id] || {}).no; }), left = nw.filter(function (x) { return hit.indexOf(x) < 0; }), err = '';
      if (hit.length) {
        note('식봄 발주확인 ' + hit.length + '건 누르는 중입니다…');
        try { await ask(FS, 'check', { ids: hit.map(function (x) { return x.id; }) }); } catch (e) { err = e.message; }
        var now = {}; (await ask(FS, 'orders')).rows.forEach(function (x) { now[x.id] = x.ds; });   // 식봄이 뭐라고 했든 다시 읽어서 정한다
        var miss = hit.filter(function (x) { return now[x.id] !== 'OSD002'; });
        if (miss.length) throw new Error('발주확인이 안 된 주문 ' + miss.length + '건 — ' + miss.map(function (x) { return x.nm; }).join(', ') + (err ? ' (' + err + ')' : ''));
      }
      return { done: hit.length, left: left.map(function (x) { return x.nm + ' ' + x.n + ' ' + x.q + '개'; }), why: left.map(function (x) { return (put[x.id] || {}).why || ''; }).filter(Boolean) };
    };
    return;
  }

  var $ = function (id) { return document.getElementById(id); };
  function say(t, bad) { if (SAY) { SAY(t); return; } var m = $(box + '-msg'); m.textContent = t; m.className = bad ? 'msg neg' : 'msg'; }
  function lock(on) { busy = on; $('go-scan').disabled = $('od-scan').disabled = on; document.querySelectorAll('#go-list input, #od-list input').forEach(function (i) { i.disabled = on || i.hasAttribute('data-bar'); }); runLabel(); }
  function namesOf(o) {
    var to = MAP[o.code] || MAP[o.n] || '', r = ROWS.filter(function (x) { return x.code === o.code; })[0];
    return [o.n, to, r ? r.ours : ''];
  }
  function picked() {
    var v = { ord: [], chk: [], ship: [], stop: [], back: [], price: [], n: 0 };
    document.querySelectorAll('#go-list input[data-go]:checked, #od-list input[data-go]:checked').forEach(function (i) { v[i.getAttribute('data-go')].push(i.value); });
    v.n = v.ship.length + v.stop.length + v.back.length + v.price.length; return v;
  }
  function runLabel() { var p = picked(); $('go-run').textContent = '② 실행' + (p.n ? ' — 송장 ' + p.ship.length + '건 · 판매중지 ' + p.stop.length + '개 · 다시 열기 ' + p.back.length + '개 · 판매가 ' + p.price.length + '개' : S && !busy ? ' — 할 일 없음' : ''); $('go-run').disabled = busy || !p.n;
    $('go-move').textContent = '② 발주로 옮기기' + (p.ord.length ? ' — ' + p.ord.length + '건' : O && !busy ? ' — 옮길 주문 없음' : ''); $('go-move').disabled = busy || !p.ord.length; }

  /* 「판매가 일괄 수정」 양식 한 장 읽기 → {zip,path,xml,by:{상품no:{r,code,n,list,sell,tier,wt}}} */
  async function readSheet(buf) {
    if (!window.JSZip) throw new Error('파일 도구를 못 불러왔습니다. 새로고침 후 다시 눌러 주세요.');
    var zip = await JSZip.loadAsync(buf), path = Object.keys(zip.files).filter(function (k) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(k); }).sort()[0];
    var xml = path ? await zip.file(path).async('string') : '';
    if (cellTxt(xml, 'A5') !== '상품no' || cellTxt(xml, 'D5') !== '정가' || cellTxt(xml, 'F5') !== '판매단가') throw new Error('식봄 판매가 양식이 바뀌었습니다. 판매가는 바꾸지 않았습니다.');
    var by = {}, m, re = /<row r="(\d+)"/g;
    while ((m = re.exec(xml))) {
      var r = +m[1], id = r >= 7 ? cellTxt(xml, 'A' + r).trim() : ''; if (!id) continue;
      by[id] = { r: r, code: cellTxt(xml, 'B' + r), n: cellTxt(xml, 'C' + r), list: Number(cellTxt(xml, 'D' + r)) || 0, sell: Number(cellTxt(xml, 'F' + r)) || 0,
        tier: cellTxt(xml, 'E' + r).trim().toLowerCase() === 'y', wt: cellTxt(xml, 'G' + r).trim().toLowerCase() === 'y' };
    }
    if (!Object.keys(by).length) throw new Error('식봄 판매가 양식에 상품이 없습니다.');
    return { zip: zip, path: path, xml: xml, by: by };
  }
  /* 고른 상품의 정가·판매단가 칸만 바꾼 파일. 그 사이 식봄 판매가가 달라졌으면 멈춘다 */
  async function priceFile(buf, list) {
    var s = await readSheet(buf), xml = s.xml;
    list.forEach(function (x) {
      var c = s.by[x.id]; if (!c || c.sell !== x.sell) throw new Error(x.n + ' 판매가가 그 사이 바뀌었습니다. [① 식봄 확인]부터 다시 해 주세요.');
      xml = setCell(xml, 'F' + c.r, String(x.np)); xml = setCell(xml, 'D' + c.r, String(Math.max(c.list, x.np)));
    });
    s.zip.file(s.path, xml);
    return await s.zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
  }
  function pricePlan(on) {
    var L = [], skip = [];
    on.forEach(function (g) {
      var c = costOf(g.code, g.n), s = S.sheet[g.id]; if (c == null || !s || !s.sell) return;
      var min = rateMin(g.n), rate = (s.sell * (1 - FEE) - c) / s.sell; if (rate >= min) return;
      if (s.tier || s.wt) { skip.push(g.n); return; }
      var np = newPrice(c, min); if (np <= s.sell) return;
      L.push({ id: g.id, n: g.n, c: c, sell: s.sell, np: np, rate: rate, nrate: (np * (1 - FEE) - c) / np, jump: np > s.sell * 1.3 });
    });
    S.price = L.sort(function (a, b) { return a.rate - b.rate; }); S.priceSkip = skip;
    var kst = function (t) { return new Date(t + 9 * 3600000).toISOString().slice(0, 10); };
    S.costOld = !MCAT || kst(MCAT) !== kst(Date.now());
    S.priceMany = L.length > Math.max(15, on.length * 0.2);
  }

  function plan() {
    var few = Object.keys(STK.list).length < 100;   // 재고 자료가 덜 온 날 멀쩡한 상품을 내리지 않게
    var on = S.goods.filter(function (g) { return g.on === 'y'; });
    S.stop = on.map(function (g) { return Object.assign({ stock: stockOf(MAP[g.code] || MAP[g.n] || g.n) }, g); }).filter(function (g) { return g.stock === 'zero' || g.stock === 'gone'; });
    /* ↩️ 다시 열 상품 (2026-12-22) — 아래 빨간 칸 «다시 열어도 됩니다» 와 같은 기준(canReopen: 재고 있음 + 잔여 30 초과) */
    S.back = few ? [] : S.goods.filter(function (g) { var nm = MAP[g.code] || MAP[g.n] || g.n; return g.on !== 'y' && typeof canReopen === 'function' && canReopen(nm); })
      .map(function (g) { var nm = MAP[g.code] || MAP[g.n] || g.n; return Object.assign({ rem: typeof remainOf === 'function' ? remainOf(nm) : -1 }, g); });
    pricePlan(on);
    S.many = few || S.stop.length > Math.max(15, on.length * 0.2);
    S.m = match(S.orders, S.inv, S.used, namesOf);
    S.orders.forEach(function (o) {
      var r = S.m[o.id]; if (r.why) return;
      if (!live(o)) S.m[o.id] = { why: '취소·보류 상태라 넣지 않습니다' };
      else if (o.wt) S.m[o.id] = { why: '출고중량을 넣어야 하는 상품입니다. 식봄에서 직접 해 주세요' };
      else if (!/^\d{10,14}$/.test(r.trk)) S.m[o.id] = { why: '송장번호 자릿수가 이상합니다 (' + r.trk + ')' };
    });
  }
  function live(o) { return o.os === 'OS002' && (o.ds === 'OSD001' || o.ds === 'OSD002') && (o.cs === 'OCS001' || o.cs === 'OCS008'); }
  function ourName(o) { var a = namesOf(o); return a[1] || a[2] || a[0]; }
  /* 옮길 주문 = 발주대기. 재고 0 은 체크를 풀어 둔다. 발주확인 끝난 주문은 접어 둔다(발주에 안 들어갔을 때 다시 옮기는 자리) */
  function drawOrd() {
    var L = O.orders.filter(live), wt = L.filter(function (o) { return o.ds === 'OSD001'; }), nw = wt.filter(function (o) { return !(O.put[o.id] || {}).no; }), dup = wt.filter(function (o) { return (O.put[o.id] || {}).no; }), old = L.filter(function (o) { return o.ds === 'OSD002'; });
    $('od-list').innerHTML = '<h3>발주 넣을 신규 주문 ' + nw.length + '건</h3>' + (nw.length ? ordTbl(nw) : '')
      + (dup.length ? '<h3>🔁 이미 발주된 주문 ' + dup.length + '건 — 옮기지 않습니다</h3><div class="tbl"><table><thead><tr><th>받는 분 / 상품</th><th>주문</th><th>수량</th><th>들어간 발주</th></tr></thead><tbody>' + dup.map(function (o) {
        return '<tr><td><label><input type="checkbox" data-go="chk" value="' + esc(o.id) + '" checked> <b>' + esc(o.nm) + '</b> · ' + esc(ourName(o)) + '</label></td><td>' + esc(o.at.slice(5, 16)) + '</td><td class="num">' + o.q + '</td><td>' + esc(O.put[o.id].no) + '</td></tr>';
      }).join('') + '</tbody></table></div><div style="margin:6px 0"><button class="btn" id="od-chk" type="button">식봄 발주확인만 누르기</button></div>' : '')
      + (O.more ? '<div class="note neg">' + esc(O.more) + '</div>' : '')
      + (old.length ? '<details class="note"><summary>발주확인 끝난 주문 ' + old.length + '건 — 발주에 안 들어갔을 때만 열어서 다시 옮기기</summary>' + ordTbl(old) + '</details>' : '');
    runLabel();
  }
  function ordTbl(L) {
    return '<div class="tbl"><table><thead><tr><th>받는 분 / 상품</th><th>주문</th><th>수량</th><th>배송 요청</th></tr></thead><tbody>' + L.map(function (o) {
      var st = stockOf(ourName(o)), note = [];
      if ((O.put[o.id] || {}).why) note.push(O.put[o.id].why);
      if (st === 'zero' || st === 'gone') note.push('재고 0 — 수량을 늘린 뒤 체크해 주세요');
      return '<tr><td><label><input type="checkbox" data-go="ord" value="' + esc(o.id) + '"' + (note.length || o.ds !== 'OSD001' ? '' : ' checked') + '> <b>' + esc(o.nm) + '</b> · ' + esc(ourName(o)) + '</label>' + note.map(function (t) { return '<span class="ours neg">' + esc(t) + '</span>'; }).join('') + '</td><td>' + esc(o.at.slice(5, 16)) + '</td><td class="num">' + o.q + '</td><td>' + esc(o.msg || '') + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  }
  function draw() {
    var ok = S.orders.filter(function (o) { return !S.m[o.id].why; }), no = S.orders.filter(function (o) { return S.m[o.id].why; });
    var h = '<h3>🚚 송장 넣을 주문 ' + ok.length + '건</h3>';
    if (ok.length) h += '<div class="tbl"><table><thead><tr><th>받는 분 / 상품</th><th>주문일</th><th>수량</th><th>송장</th></tr></thead><tbody>' + ok.map(function (o) {
      var r = S.m[o.id];
      return '<tr><td><label><input type="checkbox" data-go="ship" value="' + esc(o.id) + '" checked> <b>' + esc(o.nm) + '</b> · ' + esc(o.n) + '</label></td><td>' + esc(o.at.slice(5, 10)) + '</td><td class="num">' + o.q + '</td><td>' + esc(r.cour) + ' ' + esc(r.trk) + (r.split ? '<span class="ours">' + r.split + '개로 나뉘어 나감, 첫 송장</span>' : '') + (o.ds === 'OSD001' ? '<span class="ours">발주확인도 같이 합니다</span>' : '') + '</td></tr>';
    }).join('') + '</tbody></table></div>';
    if (no.length) h += '<div class="note"><div><b>안 넣는 주문 ' + no.length + '건</b></div>' + no.map(function (o) { return '<div>' + esc(o.nm) + ' · ' + esc(o.n) + ' ' + o.q + '개 (' + esc(o.at.slice(5, 10)) + ' 주문) — ' + esc(S.m[o.id].why) + '</div>'; }).join('') + '</div>';
    if (S.more) h += '<div class="note neg">' + esc(S.more) + '</div>';
    h += '<h3>🚫 판매중지할 상품 ' + S.stop.length + '개</h3>';
    if (S.many) h += '<div class="note neg">재고 없음으로 나온 상품이 평소보다 많습니다. 재고 자료가 덜 온 것일 수 있어 체크를 풀어 두었습니다.</div>';
    h += S.stop.map(function (g) {
      var bar = g.adm === 'n' ? '식봄이 막아 둔 상품' : g.eg ? '행사 상품이라 식봄에서 직접' : '';
      return '<div><label><input type="checkbox" data-go="stop" value="' + esc(g.id) + '"' + (bar ? ' disabled data-bar="1"' : S.many ? '' : ' checked') + '> <b>' + esc(g.n) + '</b> — ' + (g.stock === 'zero' ? '재고 0' : 'masterc 상품리스트에 없음(품절·단종)') + (bar ? ' · ' + bar : '') + '</label></div>';
    }).join('');
    h += '<h3>↩️ 다시 열 상품 ' + S.back.length + '개</h3>';
    h += S.back.map(function (g) {
      var bar = g.adm === 'n' ? '식봄이 막아 둔 상품' : g.eg ? '행사 상품이라 식봄에서 직접' : '';
      return '<div><label><input type="checkbox" data-go="back" value="' + esc(g.id) + '"' + (bar ? ' disabled data-bar="1"' : ' checked') + '> <b>' + esc(g.n) + '</b> — 판매중지인데 재고 있음 (잔여 ' + g.rem + ')' + (bar ? ' · ' + bar : '') + '</label></div>';
    }).join('');
    h += '<h3>💰 판매가 올릴 상품 ' + S.price.length + '개</h3>';
    if (S.price.length) {
      if (S.costOld) h += '<div class="note neg">masterc 원가가 오늘 것이 아니라 체크를 풀어 두었습니다. masterc 에서 [📤 상시 보내기] 딸깍 뒤 다시 확인해 주세요.</div>';
      else if (S.priceMany) h += '<div class="note neg">올릴 상품이 평소보다 많아 체크를 풀어 두었습니다. 원가를 먼저 확인해 주세요.</div>';
      h += '<div class="tbl"><table><thead><tr><th>상품</th><th>원가</th><th>판매가</th><th>새 판매가</th><th>마진율</th></tr></thead><tbody>' + S.price.map(function (x) {
        return '<tr><td><label><input type="checkbox" data-go="price" value="' + esc(x.id) + '"' + (S.costOld || S.priceMany || x.jump ? '' : ' checked') + '> <b>' + esc(x.n) + '</b></label>' + (x.jump ? '<span class="ours neg">30% 넘게 오릅니다. 원가를 확인해 주세요</span>' : '') + '</td><td class="num">' + won(x.c) + '</td><td class="num">' + won(x.sell) + '</td><td class="num up2">' + won(x.np) + '</td><td class="num">' + pct(x.rate) + ' → <b>' + pct(x.nrate) + '</b></td></tr>';
      }).join('') + '</tbody></table></div>';
    }
    if (S.priceSkip.length) h += '<div class="note">수량별·중량 단가라 식봄에서 직접 고칠 상품: ' + S.priceSkip.map(esc).join(', ') + '</div>';
    $('go-list').innerHTML = h; runLabel();
  }

  /* 발주 목록(카탈로그)과 대조 — 못 읽으면 «없다»로 치지 않고 멈춘다(중복으로 나가는 게 더 나쁘다) */
  async function findPut(orders, usedRows) {
    var w = orders.filter(live); if (!w.length) return {};
    var from = w.concat(usedRows).map(function (o) { return String(o.at).slice(0, 10); }).filter(function (x) { return /^\d{4}-\d\d-\d\d$/.test(x); }).sort()[0];
    var r = await within(sb('list', { from: from }), 45000);
    if (!r || !r.ok || !r.master || !Array.isArray(r.rows)) throw new Error('발주 목록을 못 읽어 중복을 확인하지 못했습니다. 카탈로그 마스터 로그인을 확인한 뒤 다시 눌러 주세요.');
    if (r.cut) throw new Error('발주 목록이 다 오지 않아 중복을 확인하지 못했습니다.');
    return placed(w, usedRows, r.rows, namesOf);
  }
  /* 🔁 이미 발주된 주문 — 식봄 발주확인만 */
  async function chkOnly() {
    if (busy || !O) return; box = 'od';
    var p = picked().chk; if (!p.length) { say('발주확인할 주문을 체크해 주세요.', 1); return; }
    if (Date.now() - O.at > 20 * 60000) { say('확인한 지 20분이 지났습니다. [① 신규 주문 확인]을 다시 눌러 주세요.', 1); return; }
    lock(true);
    try {
      say('식봄 발주확인 ' + p.length + '건 누르는 중입니다…');
      var err = ''; try { await ask(FS, 'check', { ids: p }); } catch (e) { err = e.message; }
      O.orders = (await ask(FS, 'orders')).rows;
      var miss = p.filter(function (i) { return !O.orders.some(function (o) { return o.id === i && o.ds === 'OSD002'; }); });
      drawOrd(); say(miss.length ? '⚠️ 발주확인이 안 된 주문 ' + miss.length + '건' + (err ? ' — ' + err : '') : '✅ 이미 발주된 ' + p.length + '건 식봄 발주확인만 했습니다. 다시 읽어 확인했습니다.', miss.length);
    } catch (e) { say(e.message, 1); }
    lock(false);
  }
  /* 위 칸 ① 신규 주문 확인 — 주문만 읽는다 */
  async function scanOrd() {
    if (busy) return; box = 'od';
    if (!STK || !LIST) { say('재고 자료를 아직 못 읽었습니다. 새로고침 후 다시 눌러 주세요.', 1); return; }
    W = window.open('', 'sikbomgo', 'width=1100,height=760');
    if (!W) { say('창이 막혔습니다. 주소창 오른쪽에서 팝업을 허용해 주세요.', 1); return; }
    W.location.href = FS + '/vendor/order/list/send';
    $('od-list').innerHTML = ''; O = null; lock(true);
    try {
      say('식봄 주문을 읽는 중입니다…'); await ready(FS, '식봄');
      var o = await ask(FS, 'orders');
      useCat(await within(sb('catalog', {}), 45000));
      say('이미 들어간 발주가 있는지 대조하는 중입니다…');
      var us = (await ask(FS, 'used')).rows, put = await findPut(o.rows, us);
      O = { at: Date.now(), orders: o.rows, used: us, put: put, more: o.total > o.rows.length ? '식봄 주문 ' + o.total + '건 중 ' + o.rows.length + '건만 보입니다. 이번 것을 옮긴 뒤 한 번 더 눌러 주세요.' : '' };
      drawOrd();
      var n = o.rows.filter(function (x) { return live(x) && x.ds === 'OSD001' && !(put[x.id] || {}).no; }).length, dn = o.rows.filter(function (x) { return live(x) && x.ds === 'OSD001' && (put[x.id] || {}).no; }).length;
      say((dn ? '🔁 이미 발주된 주문 ' + dn + '건은 뺐습니다. ' : '') + (n ? '신규 주문 ' + n + '건입니다. 목록을 보고 ②를 눌러 주세요. 식봄은 아직 바뀌지 않았습니다.' : '새로 발주 넣을 주문이 없습니다.'), dn);
    } catch (e) { O = null; $('od-list').innerHTML = ''; say(e.message, 1); }
    lock(false);
  }
  async function scan() {
    if (busy) return; box = 'go';
    if (!STK || !LIST) { say('재고 자료를 아직 못 읽었습니다. 새로고침 후 다시 눌러 주세요.', 1); return; }
    // 창은 누른 순간 바로 열어야 팝업 차단에 안 걸린다
    W = window.open('', 'sikbomgo', 'width=1100,height=760');
    if (!W) { say('창이 막혔습니다. 주소창 오른쪽에서 팝업을 허용해 주세요.', 1); return; }
    W.location.href = GW + '/gw2/inv.php';
    $('go-list').innerHTML = ''; S = null; lock(true);
    try {
      var day = function (ago) { return new Date(Date.now() + 9 * 3600000 - ago * 86400000).toISOString().slice(0, 10); };
      var N = { at: Date.now() };
      say('운송장을 읽는 중입니다…'); await ready(GW, '그룹웨어');
      N.inv = await ask(GW, 'inv', { st: day(31), ed: day(0) });
      W.location.href = FS + '/vendor/order/list/send';
      say('식봄 주문을 읽는 중입니다…'); await ready(FS, '식봄');
      var o = await ask(FS, 'orders'), u = await ask(FS, 'used');
      N.orders = o.rows; N.used = u.rows;
      if (o.total > o.rows.length) N.more = '식봄 주문 ' + o.total + '건 중 ' + o.rows.length + '건만 보입니다. 이번 것을 넣은 뒤 한 번 더 눌러 주세요.';
      if (u.total > u.rows.length) N.more = (N.more ? N.more + ' ' : '') + '이미 보낸 주문이 많아 최근 ' + u.rows.length + '건만 대조했습니다.';
      say('식봄 상품과 우리 재고를 맞춰 보는 중입니다…');
      N.goods = await ask(FS, 'goods');
      N.sheet = (await readSheet(await ask(FS, 'sheet'))).by;
      var two = await within(Promise.all([sb('catalog', {}), sb('mcget', { full: 1 })]), 45000);
      useCat(two[0]);
      if (!(two[1].rows || []).some(function (r) { return r.n && Number(r.cost) > 0; })) throw new Error('masterc 원가가 비어 있습니다. masterc 에서 [📤 상시 보내기] 딸깍을 한 번 해 주세요.');
      useMc(two[1]);
      var sy = ''; try { await syncLive(N.goods); } catch (e) { sy = ' ⚠️ 마진표는 못 바꿨습니다: ' + e.message; }
      S = N; plan(); draw();
      say((S.stop.length || S.back.length || S.price.length || S.orders.some(function (o) { return !S.m[o.id].why; }) ? '확인했습니다. 목록을 보고 [② 실행]을 눌러 주세요. 식봄은 아직 하나도 바뀌지 않았습니다.' : '✅ 확인했습니다. 송장·품절·다시 열기·판매가 모두 지금 할 일이 없습니다.') + (sy || ' 마진표는 지금 식봄 값과 원가로 맞췄습니다.'), sy);
    } catch (e) { S = null; $('go-list').innerHTML = ''; say(e.message, 1); }
    lock(false); runLabel();
  }

  async function run() {
    if (busy || !S) return; box = 'go';
    var p = picked(); if (!p.n) return;
    if (Date.now() - S.at > 20 * 60000) { say('확인한 지 20분이 지났습니다. [① 식봄 확인]을 다시 눌러 주세요.', 1); return; }
    lock(true); var res = [], bad = [];
    var by = {}; S.orders.forEach(function (o) { by[o.id] = o; });
    try {
      if (p.ship.length) {
        try {
          var chk = p.ship.filter(function (i) { return by[i].ds === 'OSD001'; });
          if (chk.length) { say('발주확인 ' + chk.length + '건 넣는 중입니다…'); await ask(FS, 'check', { ids: chk }); }
          say('송장 ' + p.ship.length + '건 넣는 중입니다…');
          await ask(FS, 'send', { list: p.ship.map(function (i) { return { id: i, cour: S.m[i].cour, trk: S.m[i].trk }; }) });
        } catch (e) { bad.push('송장: ' + e.message); }
        // 식봄이 «됐다»고 해도 다시 읽어서 확인한다
        var u = {}; (await ask(FS, 'used')).rows.forEach(function (x) { u[x.id] = x.trk; });
        var good = p.ship.filter(function (i) { return u[i] === S.m[i].trk; }), miss = p.ship.filter(function (i) { return u[i] !== S.m[i].trk; });
        res.push('송장 ' + good.length + '건 들어감');
        if (miss.length) bad.push('송장이 확인되지 않은 주문 ' + miss.length + '건 — ' + miss.map(function (i) { return by[i].nm; }).join(', '));
      }
      if (p.stop.length) {
        say('판매중지 ' + p.stop.length + '개 넣는 중입니다…');
        try { await ask(FS, 'stop', { ids: p.stop }); } catch (e) { bad.push('판매중지: ' + e.message); }
      }
      if (p.back.length) {
        say('다시 열기 ' + p.back.length + '개 넣는 중입니다…');
        try { await ask(FS, 'start', { ids: p.back }); } catch (e) { bad.push('다시 열기: ' + e.message); }
      }
      var pl = S.price.filter(function (x) { return p.price.indexOf(x.id) >= 0; });
      if (pl.length) {
        try {
          say('판매가 ' + pl.length + '개 파일을 식봄에 검사시키는 중입니다…');
          var ck = await ask(FS, 'pcheck', { buf: await priceFile(await ask(FS, 'sheet'), pl) });
          if (!ck.ok) throw new Error('식봄 파일 검사에서 걸려 바꾸지 않았습니다. ' + ck.notes.join(' / '));
          say('판매가 ' + pl.length + '개 바꾸는 중입니다…'); await ask(FS, 'pgo');
        } catch (e) { bad.push('판매가: ' + e.message); }
      }
      var g = await ask(FS, 'goods'), st = {}; g.forEach(function (x) { st[x.id] = x; });
      if (p.stop.length) {
        var left = p.stop.filter(function (i) { return st[i] && st[i].on === 'y'; });
        res.push('판매중지 ' + (p.stop.length - left.length) + '개 됨');
        if (left.length) bad.push('아직 판매중인 상품 ' + left.map(function (i) { return st[i].n; }).join(', '));
      }
      if (p.back.length) {
        var shut = p.back.filter(function (i) { return !st[i] || st[i].on !== 'y'; });
        res.push('다시 열기 ' + (p.back.length - shut.length) + '개 됨');
        if (shut.length) bad.push('아직 판매중지인 상품 ' + shut.map(function (i) { return st[i] ? st[i].n : i; }).join(', '));
      }
      if (pl.length) {
        var pm = pl.filter(function (x) { return !st[x.id] || st[x.id].p !== x.np; });
        res.push('판매가 ' + (pl.length - pm.length) + '개 바뀜');
        if (pm.length) bad.push('판매가가 안 바뀐 상품 ' + pm.map(function (x) { return x.n; }).join(', '));
      }
      // 위쪽 🚫 안내와 아래 마진표도 지금 식봄 상태로
      try { await syncLive(g); } catch (e) { bad.push('마진표는 못 바꿨습니다: ' + e.message); }
    } catch (e) { bad.push(e.message); }
    S = null; $('go-list').innerHTML = bad.length ? '<div class="note neg">' + bad.map(function (t) { return '<div>' + esc(t) + '</div>'; }).join('') + '</div>' : '';
    say((bad.length ? '⚠️ ' : '✅ ') + (res.join(' · ') || '넣은 것이 없습니다') + (bad.length ? ' — 아래를 확인해 주세요.' : '. 식봄을 다시 읽어 확인했습니다.'), bad.length);
    lock(false); runLabel();
    if (!bad.length && W && !W.closed) W.close();
  }
  /* 🧾 카탈로그 «대신 발주» 칸으로. order.js 의 임시저장 자리(order_draft_v1·order_for_v1)를 그대로 쓴다 — order.js 는 안 고친다 */
  var DK = 'order_draft_v1', FK = 'order_for_v1';
  function draftNow() { var j = []; try { j = JSON.parse(localStorage.getItem(DK) || '[]') || []; } catch (e) {} return j.filter(function (r) { return r && ['name', 'rcv', 'addr', 'tel'].some(function (f) { return String(r[f] || '').trim(); }); }); }
  function putDraft(L) {
    var t = JSON.stringify(L.map(function (o) { return toRow(o, ourName(o)); }));
    localStorage.setItem(DK, t); localStorage.setItem(FK, JSON.stringify({ id: '', name: '식봄', addr: '', phone: '010-2455-4156' }));
    if (localStorage.getItem(DK) !== t) throw new Error('발주 화면에 저장하지 못했습니다. 식봄은 바꾸지 않았습니다.');
  }
  function dropDraft() { localStorage.removeItem(DK); localStorage.removeItem(FK); }
  /* 카탈로그는 들어오면 늘 상품 화면부터 연다(주소의 #order 를 지운다) → 상품이 다 실린 뒤 «대신 발주»로 넘긴다 */
  async function openOrder(C) {
    for (var t0 = Date.now(); Date.now() - t0 < 60000;) {
      await nap(700);
      try {
        if (C.closed) return;
        if (/catalog\.html/.test(C.location.pathname) && C.document.readyState === 'complete' && C.eval('typeof ALL!=="undefined"&&ALL.length>0&&!!window.ORDER')) { await nap(800); C.location.hash = 'order'; return; }
      } catch (e) {}
    }
  }
  async function move() {
    if (busy || !O) return; box = 'od';
    var p = picked().ord, L = O.orders.filter(function (o) { return p.indexOf(o.id) >= 0; }); if (!L.length) return;
    if (Date.now() - O.at > 20 * 60000) { say('확인한 지 20분이 지났습니다. [① 신규 주문 확인]을 다시 눌러 주세요.', 1); return; }
    var lack = L.filter(function (o) { return !o.ad || !o.nm || !o.ph || !o.q; });
    if (lack.length) { say('주소·연락처가 안 읽힌 주문이 있어 옮기지 않았습니다: ' + lack.map(function (o) { return o.nm || o.no; }).join(', '), 1); return; }
    var old = draftNow().length;
    if (old) { say('카탈로그 발주 화면에 아직 안 넣은 발주 ' + old + '줄이 있어 옮기지 않았습니다. 그것부터 넣거나 [전체 지우기] 한 뒤 다시 눌러 주세요.', 1); return; }
    var C = window.open('', 'sikbomorder');   // 누른 순간 열어야 팝업 차단에 안 걸린다
    if (!C) { say('창이 막혔습니다. 주소창 오른쪽에서 팝업을 허용해 주세요.', 1); return; }
    lock(true); var warn = '';
    try {
      // ①을 누른 뒤 그 사이 발주가 들어갔을 수 있어 한 번 더 본다 (발주확인 끝난 주문을 일부러 다시 옮기는 건 막지 않는다)
      say('그 사이 들어간 발주가 있는지 한 번 더 보는 중입니다…');
      var again = await findPut(O.orders, O.used), dupL = L.filter(function (o) { return o.ds === 'OSD001' && (again[o.id] || {}).no; });
      if (dupL.length) { O.put = again; C.close(); drawOrd(); say('⚠️ 그 사이 발주가 들어간 주문이 있어 아무것도 옮기지 않았습니다: ' + dupL.map(function (o) { return o.nm; }).join(', '), 1); lock(false); runLabel(); return; }
      putDraft(L);   // 발주 칸에 먼저 적어 두고 식봄을 누른다 — 거꾸로면 중간에 끊겼을 때 주문이 사라진다
      var nw = L.filter(function (o) { return o.ds === 'OSD001'; });
      if (nw.length) {
        say('식봄 발주확인 ' + nw.length + '건 누르는 중입니다…');
        var err = ''; try { await ask(FS, 'check', { ids: nw.map(function (o) { return o.id; }) }); } catch (e) { err = e.message; }
        // 식봄이 뭐라고 답했든 다시 읽어서 정한다
        var now = null; try { now = {}; (await ask(FS, 'orders')).rows.forEach(function (x) { now[x.id] = x; }); } catch (e) { now = null; }
        if (!now) warn = '발주확인이 됐는지 다시 읽지 못했습니다. 식봄 발송 관리에서 확인해 주세요.' + (err ? ' (' + err + ')' : '');
        else {
          var miss = nw.filter(function (o) { return !now[o.id] || now[o.id].ds !== 'OSD002'; });
          nw.forEach(function (o) { if (now[o.id]) { o.ds = now[o.id].ds; o.cs = now[o.id].cs; o.os = now[o.id].os; } });
          if (miss.length) {
            L = L.filter(function (o) { return miss.indexOf(o) < 0; });
            warn = '발주확인이 안 돼 옮기지 않은 주문: ' + miss.map(function (o) { return o.nm; }).join(', ') + (err ? ' — ' + err : '');
            if (L.length) putDraft(L); else { dropDraft(); C.close(); drawOrd(); say('⚠️ ' + warn, 1); lock(false); runLabel(); return; }
          }
        }
      }
      C.location.href = 'catalog.html?sikbom=' + Date.now(); openOrder(C);
      drawOrd(); say((warn ? '⚠️ ' : '✅ ') + L.length + '건을 카탈로그 발주 화면에 옮겼습니다. 열린 화면에서 확인하고 [📤 발주 넣고 당일 시트로 바로 보내기]를 눌러 주세요.' + (warn ? ' ' + warn : ' 식봄 발주확인도 됐습니다.') + ' (상품 화면이 보이면 메뉴의 «대신 발주»)', warn);
    } catch (e) { try { C.close(); } catch (x) {} say(e.message, 1); }
    lock(false); runLabel();
  }
  $('od-scan').addEventListener('click', scanOrd);
  $('od-list').addEventListener('change', runLabel);
  $('od-list').addEventListener('click', function (e) { if (e.target && e.target.id === 'od-chk') chkOnly(); });
  $('go-move').addEventListener('click', move);
  root.__goTest = { plan: function () { return S && S.price; }, file: priceFile };   // 파일 검사(pcheck)까지만 시험할 때 쓴다
  $('go-scan').addEventListener('click', scan);
  $('go-run').addEventListener('click', run);
  $('go-list').addEventListener('change', runLabel);
})(this);
