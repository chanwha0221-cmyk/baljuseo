/* 🛒 식봄 다리 — 식봄마진.html 이 연 «sikbomgo» 창에만 확장(마스터 수량대조 1.7.0+)이 꽂는다
   (2026-12-21 홍팀장 「송장 확인해서 송장 입력하는거랑 마진판에 재고 없는거 버튼 하나로 다 할수 있지 않냐」「그냥 바로 가능하게 만들어」).
   같은 창이 ① 그룹웨어(운송장 조회) ② 식봄 판매자센터 를 차례로 연다. 로그인은 그 창(홍팀장 크롬)의 것을 그대로 쓴다.
     그룹웨어 : inv    → 발주사 «식봄» 운송장 — 읽기만
     식봄     : goods  → 상품 전체(판매여부)      — 읽기만
                orders → 발송 관리 주문           — 읽기만
                used   → 이미 식봄에 넣은 송장    — 읽기만
                stop   → 고른 상품 판매중지 (사람이 마진판 [실행]을 눌렀을 때만)
                check  → 고른 주문 발주확인   (〃)
                send   → 고른 주문 발송처리·송장 입력 (〃)
                sheet  → 「판매가 일괄 수정」 양식 받기 — 읽기만
                pcheck → 고친 양식을 식봄 파일 검사에 넣어 봄 — 가격은 안 바뀐다
                pgo    → 바로 앞 pcheck 를 통과한 파일을 적용 (〃)
   🔴 부탁받는 곳은 TOOL 의, 이 창을 연 화면(opener) 하나뿐. 할 수 있는 일은 위 목록뿐 — 판매중으로 켜기·삭제·주문취소는 없다. */
(function () {
  if (window.__sikb) return; window.__sikb = 1;
  var TOOL = 'https://chanwha0221-cmyk.github.io';
  var GW = location.hostname === 'service.masterc.co.kr';
  var txt = function (c) { return c ? c.textContent.trim().replace(/\s+/g, ' ') : ''; };
  var num = function (s) { return Number(String(s).replace(/[^\d.]/g, '')) || 0; };

  function badge(t, bad) {
    var b = document.getElementById('sikb-badge');
    if (!b) { b = document.createElement('div'); b.id = 'sikb-badge'; b.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:99999;padding:9px 13px;border-radius:8px;font:13px "Malgun Gothic",sans-serif;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.25)'; document.body.appendChild(b); }
    b.style.background = bad ? '#c0262d' : '#0d6e7a'; b.textContent = '🛒 식봄 마진판이 쓰는 창 — ' + t;
  }
  function needLogin() { return !!document.querySelector('input[type=password]'); }

  // 시간 제한 — 끝나지 않는 대기가 실패보다 나쁘다
  async function get(url, opt, ms, bin) {
    var c = new AbortController(), t = setTimeout(function () { c.abort(); }, ms || 40000);
    try {
      var r = await fetch(url, Object.assign({ credentials: 'same-origin', signal: c.signal, cache: 'no-store' }, opt || {}));
      if (!r.ok) throw new Error('응답 오류 ' + r.status);
      if (bin) { if (!/spreadsheetml/.test(r.headers.get('content-type') || '')) throw new Error('식봄이 판매가 양식을 주지 않았습니다. 로그인을 확인해 주세요.'); return await r.arrayBuffer(); }
      return await r.text();
    } catch (e) { throw new Error(e.name === 'AbortError' ? '응답이 늦습니다. 잠시 후 다시 눌러 주세요.' : e.message); }
    finally { clearTimeout(t); }
  }
  async function page(url) {
    var d = new DOMParser().parseFromString(await get(url), 'text/html');
    if (d.querySelector('input[type=password]')) throw new Error('식봄 로그인이 풀렸습니다. 열린 창에서 로그인한 뒤 다시 눌러 주세요.');
    return d;
  }
  async function post(url, data) {
    var s = await get(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' }, body: new URLSearchParams(data) });
    try { return JSON.parse(s); } catch (e) { throw new Error('식봄 답을 읽지 못했습니다. 식봄 화면에서 처리됐는지 확인해 주세요.'); }
  }

  /* 머리글 이름으로 칸을 찾는다 — 식봄이 칸 순서를 바꾸면 엉뚱한 칸을 읽지 않고 멈추게 */
  function colsOf(table, names) {
    var h = [], sq = function (x) { return x.textContent.replace(/\s+/g, ''); };
    // 한 칸이 여러 칸으로 나뉜 머리글(식봄쿠폰·판매자쿠폰)은 나뉜 수만큼 자리를 센다 — 안 세면 그 뒤 칸이 밀린다
    Array.prototype.forEach.call(table.querySelectorAll('thead tr:first-child > *'), function (x) { h.push(sq(x)); for (var s = 1; s < (x.colSpan || 1); s++) h.push(''); });
    var w = table.querySelector('tbody tr') ? table.querySelector('tbody tr').children.length : h.length;
    if (w !== h.length) throw new Error('식봄 화면이 바뀌었습니다 (칸 수 ' + h.length + '/' + w + '). 아무것도 바꾸지 않았습니다.');
    var o = {};
    Object.keys(names).forEach(function (k) {
      var i = h.indexOf(names[k]);
      if (i < 0) i = h.findIndex(function (x) { return x.indexOf(names[k]) === 0; });
      if (i < 0) throw new Error('식봄 화면이 바뀌었습니다 («' + names[k] + '» 칸 없음). 아무것도 바꾸지 않았습니다.');
      o[k] = i;
    });
    return o;
  }
  function total(d) {
    var e = d.querySelector('input[name=td_count]');
    if (!e || !/^\d+$/.test(e.value)) throw new Error('식봄 건수를 읽지 못했습니다. 아무것도 바꾸지 않았습니다.');
    return +e.value;
  }

  async function goods() {
    var out = {}, n = 0, want = 0;
    for (var p = 1; p <= 40; p++) {
      var d = await page('/vendor/goods/glist?page=' + p);
      var g = d.querySelectorAll('td input[name=goods_id]');
      if (p === 1) {
        var m = d.body.textContent.match(/전체\s*([\d,]+)\s*건/); want = m ? num(m[1]) : 0;
        if (!want || !g.length) throw new Error('식봄 상품 목록을 읽지 못했습니다.');
      }
      var add = 0;
      g.forEach(function (x) {
        var c = x.closest('tr').children; if (out[x.value]) return;
        out[x.value] = { id: x.value, code: txt(c[3]), n: txt(c[5]), p: num(txt(c[11])), on: x.getAttribute('use_yn') === 'y' ? 'y' : 'n',
          adm: x.getAttribute('admin_use_yn') || '', eg: x.getAttribute('data-eg-id') || '' }; add++; n++;
      });
      if (!add || n >= want) break;
    }
    if (n !== want) throw new Error('식봄 상품 ' + want + '개 중 ' + n + '개만 읽혔습니다. 다시 눌러 주세요.');
    return Object.keys(out).map(function (k) { return out[k]; });
  }

  async function orders() {
    var d = await page('/vendor/order/list/send'), tot = total(d);
    var o = Array.prototype.slice.call(d.querySelectorAll('td input[name=order_goods_id]'));
    if (!o.length) { if (tot) throw new Error('식봄 주문을 읽지 못했습니다.'); return { total: 0, rows: [] }; }
    var C = colsOf(o[0].closest('table'), { at: '주문일시', no: '상품주문번호', nm: '받는사람', ph: '배송지연락처', n: '상품명', code: '상품코드', q: '수량', zip: '우편번호', ad: '배송지', m1: '배송위치', m2: '배송출입정보', m3: '배송요청사항' });
    return { total: tot, rows: o.map(function (x) {
      var c = x.closest('tr').children;
      var memo = [C.m1, C.m2, C.m3].map(function (i) { return txt(c[i]); }).filter(function (s, i, a) { return s && s !== '-' && a.indexOf(s) === i; }).join(' ');
      return { zip: txt(c[C.zip]).replace(/\D/g, ''), ad: txt(c[C.ad]), msg: memo, id: x.value, os: x.getAttribute('order_status'), ds: x.getAttribute('order_delivery_status'), cs: x.getAttribute('order_claim_status'),
        wt: x.getAttribute('data-weight_diff_refund_yn') === 'y', at: txt(c[C.at]), no: txt(c[C.no]), nm: txt(c[C.nm]), ph: txt(c[C.ph]), n: txt(c[C.n]), code: txt(c[C.code]), q: num(txt(c[C.q])) };
    }) };
  }

  async function used() {
    var d = await page('/vendor/order/list/delivery'), tot = total(d);
    var o = Array.prototype.slice.call(d.querySelectorAll('td input[name=order_goods_id]'));
    if (!o.length) { if (tot) throw new Error('식봄 배송 관리를 읽지 못했습니다.'); return { total: 0, rows: [] }; }
    var C = colsOf(o[0].closest('table'), { trk: '송장번호', n: '상품명', code: '상품코드', nm: '받는사람', ph: '배송지연락처', q: '수량', at: '결제일시' });
    return { total: tot, rows: o.map(function (x) {
      var c = x.closest('tr').children, i = c[C.trk].querySelector('input');
      return { id: x.value, trk: String(i ? i.value : txt(c[C.trk])).replace(/\D/g, ''), n: txt(c[C.n]), code: txt(c[C.code]), nm: txt(c[C.nm]), ph: txt(c[C.ph]), q: num(txt(c[C.q])), at: txt(c[C.at]) };
    }) };
  }

  var CAR = { 'CJ대한통운': 'DE001', '씨제이대한통운': 'DE001', '우체국택배': 'DE002', '한진택배': 'DE003', '로젠택배': 'DE004', '롯데택배': 'DE005' };
  function ids(a) {
    if (!Array.isArray(a) || !a.length || a.length > 200 || a.some(function (x) { return !/^\d+$/.test(String(x)); })) throw new Error('고른 번호가 이상합니다. 아무것도 바꾸지 않았습니다.');
    return a.map(String);
  }
  function why(r) { return r && (r.result_msg || r.result_message) || ('식봄이 거절했습니다 (' + (r && r.result_code) + ')'); }
  async function pick(list, ds) {   // 누르기 직전 식봄의 지금 상태를 다시 본다
    var now = {}; (await orders()).rows.forEach(function (x) { now[x.id] = x; });
    var bad = list.filter(function (i) { var x = now[i]; return !x || x.os !== 'OS002' || x.ds !== ds || (x.cs !== 'OCS001' && x.cs !== 'OCS008'); });
    if (bad.length) throw new Error('그 사이 상태가 바뀐 주문이 ' + bad.length + '건 있습니다. 다시 확인해 주세요.');
  }

  /* 판매가 — 식봄은 「판매가 일괄 수정」 엑셀로만 받는다: 받기(price_down2) → 검사(price_chk2) → 적용(price_go2) */
  async function priceForm(action) {
    var d = await page('/vendor/goods/glist?page=1'), F = d.querySelector('#excelUploadFrm'), f = new FormData();
    if (!F || !F.querySelector('input[name=file_3]')) throw new Error('식봄 판매가 수정 화면이 바뀌었습니다. 아무것도 바꾸지 않았습니다.');
    F.querySelectorAll('input[type=hidden][name]').forEach(function (e) { f.append(e.name, e.value); });
    f.set('action', action); return f;
  }
  function ans(s) { try { return JSON.parse(s); } catch (e) { throw new Error('식봄 답을 읽지 못했습니다. 식봄 화면에서 처리됐는지 확인해 주세요.'); } }
  var passed = '';
  async function pcheck(m) {
    passed = '';
    if (!(m.buf instanceof ArrayBuffer) || !m.buf.byteLength) throw new Error('판매가 파일이 비어 있습니다.');
    var f = await priceForm('price_chk2');
    f.set('file_3', new File([m.buf], 'price.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    var r = ans(await get('/vendor/goods/glist_excel_control', { method: 'POST', body: f }, 100000));
    var dec = function (s) { try { return decodeURIComponent(String(s || '')).replace(/\+/g, ' '); } catch (e) { return String(s); } };
    var L = Object.keys(r.error_data || {}).map(function (k) { return dec(r.error_data[k].error_type) + ': ' + dec(r.error_data[k].error_msg); });
    var ok = r.result_code === '00' && Number(r.error_cnt) === 0 && !!r.upload_file_name;
    if (ok) passed = r.upload_file_name;
    return { ok: ok, code: r.result_code, goods: Number(r.goods_cnt) || 0, errors: Number(r.error_cnt) || 0, notes: L.slice(0, 10) };
  }
  async function pgo() {
    if (!passed) throw new Error('식봄 파일 검사를 통과한 것이 없습니다. 가격은 바뀌지 않았습니다.');
    var f = await priceForm('price_go2'); f.set('upload_file_name', passed); passed = '';
    var r = ans(await get('/vendor/goods/glist_excel_control', { method: 'POST', body: f }, 100000));
    if (r.result_code !== '00') throw new Error(why(r));
    return true;
  }

  var CMD = GW ? {
    inv: async function (m) {
      if (!/^\d{4}-\d\d-\d\d$/.test(m.st) || !/^\d{4}-\d\d-\d\d$/.test(m.ed)) throw new Error('기간이 이상합니다.');
      var s = await get('/gw2/inv.php?a=list', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-GW2': '1' }, body: JSON.stringify({ st: m.st, ed: m.ed, sup: '-1', ty: '0', on: '식봄', ob: '', nm: '', ph: '' }) });
      var j; try { j = JSON.parse(s); } catch (e) { j = {}; }
      if (!j.ok || !Array.isArray(j.rows)) throw new Error('운송장을 못 읽었습니다 — ' + (j.why || '그룹웨어 로그인을 확인해 주세요'));
      return j.rows.filter(function (r) { return String(r[7]).trim() === '식봄' && r[13]; })
        .map(function (r) { return { dt: r[1], item: r[10], cour: r[12], trk: String(r[13]).replace(/\D/g, ''), nm: r[14], ph: r[15] }; });
    }
  } : {
    goods: goods, orders: orders, used: used, pcheck: pcheck, pgo: pgo,
    sheet: async function () { return await get('/vendor/goods/glist_excel_control', { method: 'POST', body: await priceForm('price_down2') }, 60000, true); },
    stop: async function (m) {
      var a = ids(m.ids), r = await post('/vendor/goods/glist_proc', { action: 'sales_n', goods_ids: a.join(',') });
      if (r.result_code !== '00') throw new Error(why(r));
      return a.length;
    },
    /* ↩️ 다시 판매중 (2026-12-22 홍팀장 «한 번에 하려고 만든 건데 왜 다시 열기는 없어») — 식봄 상품관리 [판매중] 버튼과 같은 sales_y */
    start: async function (m) {
      var a = ids(m.ids), r = await post('/vendor/goods/glist_proc', { action: 'sales_y', goods_ids: a.join(',') });
      if (r.result_code !== '00') throw new Error(why(r));
      return a.length;
    },
    check: async function (m) {
      var a = ids(m.ids); await pick(a, 'OSD001');
      var r = await post('/vendor/order/order_send_list_proc', { action: 'delivery_check', order_goods_ids: a.join(',') });
      if (r.result_code !== '00') throw new Error(why(r));
      return a.length;
    },
    send: async function (m) {
      var L = m.list || [], a = ids(L.map(function (x) { return x.id; }));
      var s = L.map(function (x) {
        if (!CAR[x.cour]) throw new Error('모르는 택배사: ' + x.cour);
        if (!/^\d{10,14}$/.test(x.trk)) throw new Error('송장번호가 이상합니다: ' + x.trk);
        return x.id + '//DTC001//' + CAR[x.cour] + '//' + x.trk;
      }).join(',');
      await pick(a, 'OSD002');
      var r = await post('/vendor/order/order_send_list_proc', { action: 'delivery_send', order_goods_ids: s });
      if (r.result_code !== '00') throw new Error(why(r));
      return a.length;
    }
  };

  window.addEventListener('message', async function (ev) {
    if (ev.origin !== TOOL || !window.opener || ev.source !== window.opener) return;
    var m = ev.data; if (!m || m.sikb !== 1 || !m.rid) return;
    var re = function (o) { ev.source.postMessage(Object.assign({ sikb: 2, rid: m.rid }, o), TOOL); };
    if (m.cmd === 'ping') return re({ ok: true, data: { site: GW ? 'gw' : 'fs', login: !needLogin() } });
    if (!Object.prototype.hasOwnProperty.call(CMD, m.cmd)) return re({ ok: false, error: '이 창에서 할 수 없는 일입니다.' });
    try { re({ ok: true, data: await CMD[m.cmd](m) }); }
    catch (e) { re({ ok: false, error: e.message || String(e) }); }
  });
  if (needLogin()) badge((GW ? '그룹웨어' : '식봄') + ' 로그인을 해 주세요', true); else badge('끝날 때까지 닫지 마세요');
})();
