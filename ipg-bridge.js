/* 💰 입금확인 다리 — 외부유통 보드 창(ipgbridge)에 확장이 꽂는다 (2026-11-17 홍팀장 «리모컨 없앤다»).
   입금확인.html(github.io)이 postMessage 로 부탁하면, 이 창의 로그인(보드 api 토큰 + 그룹웨어 쿠키)으로 대신 읽고 칠한다.
     ping   → pong (준비됐으면)
     list   → 미수금 있는 거래처 목록
     vendor → 그 거래처 미정산 날짜(정산달력) + 그 기간 입금 내역(gw2/dep.php, 입금자 전부 — 이름 고르기는 도구가)
     apply  → 고른 날짜를 정산달력에 «입금»(adj_chk 2)으로 칠함, 입금일자(dep_dt) 같이
     dup    → (신규업체메일링) 상점 목록을 거래처 중복검색에 돌려 걸린 이유 — 읽기만
     extracands → (신규업체메일링) 상점 하나로 걸린 거래처 후보 + 이미 있는 추가 채널명 — 읽기만
     extraadd   → 고른 거래처에 추가 채널명 한 개 등록(보드 [+ 추가]와 같은 POST /clients/{id}/extra-names). 사람이 확인창 눌렀을 때만 온다
     payacct·payfind → (💸 돌려줄 돈) 지난 계좌·신청 여부 — 읽기만 / paysave → 입금요청(단순환불) 한 건 저장, 사람이 확인창 눌렀을 때만
   🔴 받는 곳은 도구 주소(TOOL) 하나뿐, 할 수 있는 일은 위 열뿐. 칠하기는 도구에서 사람이 [진행] 눌렀을 때만 온다. */
(function () {
  if (window.__ipgb) return; window.__ipgb = 1;
  var TOOL = 'https://chanwha0221-cmyk.github.io';
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var ymd = function (d) { return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()); };
  var dash = function (s) { return s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8); };
  var toD = function (s) { return new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)); };
  var ok = false;
  /* 💸 그룹웨어 입금요청 창(gw2/payreq.php, «ipgpay»)이면 pay* 만 — 보드 토큰 없이 그룹웨어 쿠키로 (26-12-02 홍팀장 «저기 정보가 다 있는데 ext를 왜 여는데») */
  var GW = /^\/gw2\//.test(location.pathname), NM = GW ? 'ipgpay' : 'ipgbridge';
  /* 창 이름을 지킨다 — 보드가 이름을 지우면 입금확인이 이 창을 못 찾고 새 창을 또 띄운다(26-11-17 «창이 하나씩 더 생긴다») */
  setInterval(function () { if (window.name !== NM) window.name = NM; }, 1000);

  // 작은 표시 — 이 창이 다리라는 걸 사람이 알게
  function badge(t, bad) {
    var b = document.getElementById('ipgb-badge');
    if (!b) { b = document.createElement('div'); b.id = 'ipgb-badge'; b.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:99999;padding:8px 12px;border-radius:8px;font:13px "Malgun Gothic",sans-serif;color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.25)'; document.body.appendChild(b); }
    b.style.background = bad ? '#c0262d' : '#1b4fb3'; b.textContent = '🔌 보드 연결 창(입금확인·중복검색) — ' + t;
  }

  (async function wait() {
    if (GW) { ok = true; badge('💸 입금요청 연결됨 (닫지 마세요)'); return; }
    for (var i = 0; i < 600; i++) {
      try { if (typeof api === 'function') { await api('/auth/me'); ok = true; badge('연결됨 (닫지 마세요)'); return; } } catch (e) { if (i === 3) badge('보드에 로그인해 주세요', true); }
      await sleep(1000);
    }
  })();

  // 글자 몇 개를 바꿔야 같아지나 (비슷한 상호 찾기)
  function lev(a, b) {
    var p = [], i, j;
    for (j = 0; j <= b.length; j++) p[j] = j;
    for (i = 1; i <= a.length; i++) {
      var c = [i];
      for (j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      p = c;
    }
    return p[b.length];
  }
  /* 🤏 비슷한 상호 — 끝의 흔한 말(수산·식품·마켓…)을 떼고 남은 «이름»이 3글자 이상일 때만 본다(바다수산↔바당수산 같은 흔한 건 안 묻게).
     글자 순서만 바뀜(자은앤엔피↔자은엔앤피) 또는 한 글자 다름, 6글자 이상이면 두 글자 다름까지. 똑같으면 비슷이 아니라 중복이다. */
  function nkName(s) { return String(s || '').replace(/주식회사|유한회사|농업회사법인|영농조합법인|\(주\)|㈜|\s+/g, '').toLowerCase(); }
  function coreName(s) { return nkName(s).replace(/(농수산|수산물?|농산물?|식품|푸드|마켓|마트|상회|유통|스토어|몰|컴퍼니|상사|팜|f&b)$/, ''); }
  function likeName(a, b) {
    if (!a || !b || nkName(a) === nkName(b)) return false;
    var x = coreName(a), y = coreName(b);
    if (x.length < 3 || y.length < 3 || Math.abs(x.length - y.length) > 1) return false;
    if (x.split('').sort().join('') === y.split('').sort().join('')) return true;
    var d = lev(x, y);
    return d <= 1 || (d === 2 && Math.max(x.length, y.length) >= 6);
  }
  async function depList(st, ed) {
    var r = await fetch('/gw2/dep.php?a=list', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-GW2': '1' },
      body: JSON.stringify({ st: st + ' 00:00', ed: ed + ' 23:59', acct: '', name: '', ty: '0' }) });
    var j = await r.json();
    if (!j.ok) throw new Error('입금 내역을 못 읽었습니다 — ' + (j.why || '그룹웨어 로그인 확인'));
    return (j.rows || []).filter(function (x) { return x.io === 'IN' && String(x.hid) !== '1'; })
      .map(function (x) { return { id: x.id, dt: x.dt, name: x.name, amt: +x.amount, memo: x.memo || '' }; });
  }

  async function prList(st, ed) {
    var j = await fetch('/gw2/payreq.php?a=list&co=board_xjVk44', { method: 'POST', credentials: 'same-origin', headers: { 'X-GW2': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ st: st, ed: ed, q: '', un: 0, all: 1 }) }).then(function (r) { return r.json(); });
    if (!j.ok) throw new Error('입금요청을 못 읽었습니다 — ' + (j.why || '그룹웨어 로그인 확인'));
    return j.rows || [];
  }

  var CMD = {
    list: async function () {
      var j = await api('/clients?size=0&sort=month_sales&direction=DESC');
      return (j.items || []).filter(function (c) { return +c.unpaid_amount > 0; }).map(function (c) {
        return { id: c.id, name: c.client_name, ch: c.channel_name, biz: c.business_name, alias: c.channel_alias, cyc: c.settlement_cycle,
                 last: c.last_payment_date, unpaid: +c.unpaid_amount, st: c.receivable_status, contact: c.contact_name, dist: c.external_distributor_name };
      }).sort(function (a, b) { return b.unpaid - a.unpaid; });
    },
    /* 🧩 거래처 전체 이름(미수 없는 곳 포함) — 입금자 이름이 «아무 업체에도 안 걸리는지» 볼 때 (12-02 테미미·이로운물산 오탐) */
    names: async function () {
      var j = await api('/clients?size=0&sort=month_sales&direction=DESC');
      /* contact(대표명)도 싣는다 — 다 칠한 업체 대표명으로 들어온 입금이 «이름 다른 입금»으로 남지 않게 (12-10 장동재 = 데일리프라임샵) */
      return (j.items || []).map(function (c) { return { id: c.id, name: c.client_name, ch: c.channel_name, biz: c.business_name, alias: c.channel_alias, contact: c.contact_name }; });
    },
    vendor: async function (q) {
      var id = +q.id, now = new Date(), y = now.getFullYear(), m = now.getMonth() + 1;
      var days = [], done = [], hist = [], top = +q.top || null, acc = 0;   // 목표 = 거래처 목록 미수금(달력 unpaid_amt 는 그 달 것)
      /* 지난 정산(이미 칠한 날)도 첫 미정산 45일 전까지 가져온다 (홍팀장 26-11-17 «대조 시작은 입금액·정산액이 딱 맞는 날짜 기준»).
         도구가 그 안에서 «입금 = 정산 구간» 딱 맞은 마지막 지점을 찾아 거기 다음부터 대조한다. */
      var HIST = 45;
      /* 🗓 사람이 고른 시작일(q.from YYYYMMDD) — 그 날까지 정산·입금을 더 가져온다 (2026-12-03 홍팀장 «더 필요하면 날짜 내가 선택하게») */
      var want0 = /^\d{8}$/.test(String(q.from || '')) ? toD(String(q.from)) : null;
      for (var k = 0; k < 30; k++) {
        var c = await api('/clients/' + id + '/settlement-calendar?year=' + y + '&month=' + m);
        if (top === null) top = +c.unpaid_amt || 0;
        (c.days || []).forEach(function (d) {
          if (+d.unpaid_amt) {
            days.push({ date: d.date, amt: +d.unpaid_amt, tot: +d.total_amt }); acc += +d.unpaid_amt;
            /* 부분입금(adj_chk 'A')으로 받은 몫은 «칠한 정산»으로 따로 싣는다 (2026-12-02 동글지구·시엘리마켓 — 받은 몫을 몰라서
               그 입금이 «안 칠한 입금»으로 또 빠져 독촉 남은 돈이 보드보다 작게 나왔다). 도구가 닻 짝으로 쓴다 */
            /* 12-10: 다리 [부분입금](partial)으로 넣은 날은 adj_chk 가 'A' 가 아니어도 dep_amt 가 있다 → 받은 몫이 있으면 다 싣는다 */
            if (+d.dep_amt > 0 && +d.dep_amt < +d.total_amt) hist.push({ date: d.date, amt: +d.dep_amt, p: 1 });
          }
          else if (+d.total_amt) { done.push(d.date); hist.push({ date: d.date, amt: +d.total_amt }); }
        });
        var minU = days.length ? days.reduce(function (a, d) { return d.date < a ? d.date : a; }, '99999999') : ymd(now);
        var edge = toD(minU); edge.setDate(edge.getDate() - HIST);
        if (acc >= top && new Date(y, m - 1, 1) <= edge && (!want0 || new Date(y, m - 1, 1) <= want0)) break;
        m--; if (!m) { m = 12; y--; }
      }
      days.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      var first = days.length ? days[0].date : null;
      var lastDone = first ? done.filter(function (d) { return d < first; }).sort().pop() || null : null;
      var from = toD(first || ymd(now)); from.setDate(from.getDate() - HIST);
      if (want0 && want0 < from) from = new Date(want0);
      /* 📅 마지막으로 칠한 날이 45일 창보다 앞이면 그 날(-14일)까지 더 가져온다 (2026-11-24 에보아르코리아 — 칠한 마지막 날 9/7,
         창은 9/18부터라 9/7 정산을 못 봐서 10/2 입금이 «짝 못 찾음»이 됐다). 그래야 그 입금이 어느 정산 몫인지 짝이 지어진다. */
      if (lastDone && lastDone < ymd(from)) {
        var want = toD(lastDone); want.setDate(want.getDate() - 14);
        for (var k2 = 0; k2 < 6 && new Date(y, m - 1, 1) > want; k2++) {
          m--; if (!m) { m = 12; y--; }
          var c2 = await api('/clients/' + id + '/settlement-calendar?year=' + y + '&month=' + m);
          (c2.days || []).forEach(function (d) { if (!+d.unpaid_amt && +d.total_amt) { done.push(d.date); hist.push({ date: d.date, amt: +d.total_amt }); } });
        }
        from = want;
      }
      hist = hist.filter(function (d) { return d.date >= ymd(from); }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      var deps = [], s = new Date(from);
      while (s <= now) {
        var e = new Date(s); e.setDate(e.getDate() + 60); if (e > now) e = new Date(now);
        deps = deps.concat(await depList(dash(ymd(s)), dash(ymd(e))));
        s = new Date(e); s.setDate(s.getDate() + 1);
      }
      /* 환불 = 그룹웨어 «입금요청»(gw2/payreq.php) 중 지급 끝난 것 (홍팀장 26-11-17 «환불내역 여기 다 있어»). 업체 고르기는 도구가(이름 맞추기) */
      var refs = [];
      try {
        var pr = await fetch('/gw2/payreq.php?a=list&co=board_xjVk44', { method: 'POST', credentials: 'same-origin', headers: { 'X-GW2': '1', 'Content-Type': 'application/json' },
          body: JSON.stringify({ st: ymd(from), ed: ymd(now), q: '', un: 0, all: 1 }) }).then(function (r) { return r.json(); });
        if (pr.ok) refs = (pr.rows || []).filter(function (x) { return x.paid && +x.amt > 0; }).map(function (x) {
          return { id: x.id, dt: x.pd || x.d, req: x.d, co: x.co || '', hd: x.hd || '', tg: x.tg || '', rs: x.rs || '', amt: +x.amt };
        });
      } catch (e) {}
      return { id: id, top: top, sum: acc, days: days, hist: hist, lastDone: lastDone, depFrom: ymd(from), deps: deps, refs: refs };
    },
    /* 📅 기간 내역 (2026-11-25 홍팀장 «이해 안 되는 부분 있을 때 기간 넣어서 내역 더 보게») — 읽기만.
       st~ed(YYYYMMDD) 정산달력 전부(칠한 날 포함, paid=칠한 날) + 그 기간 입금(+7일 뒤까지) + 지급 끝난 환불. */
    range: async function (q) {
      var id = +q.id, st = String(q.st || ''), ed = String(q.ed || '');
      if (!id || !/^\d{8}$/.test(st) || !/^\d{8}$/.test(ed) || st > ed) throw new Error('기간이 이상합니다');
      var days = [], y = +st.slice(0, 4), m = +st.slice(4, 6), ey = +ed.slice(0, 4), em = +ed.slice(4, 6);
      for (var k = 0; k < 24 && (y < ey || (y === ey && m <= em)); k++) {
        var c = await api('/clients/' + id + '/settlement-calendar?year=' + y + '&month=' + m);
        (c.days || []).forEach(function (d) {
          if (+d.total_amt && d.date >= st && d.date <= ed) days.push({ date: d.date, amt: +d.total_amt, unpaid: +d.unpaid_amt || 0 });
        });
        m++; if (m > 12) { m = 1; y++; }
      }
      days.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      var now = new Date(), dEnd = toD(ed); dEnd.setDate(dEnd.getDate() + 7); if (dEnd > now) dEnd = now;
      var deps = [], s = toD(st);
      while (s <= dEnd) {
        var e = new Date(s); e.setDate(e.getDate() + 60); if (e > dEnd) e = new Date(dEnd);
        deps = deps.concat(await depList(dash(ymd(s)), dash(ymd(e))));
        s = new Date(e); s.setDate(s.getDate() + 1);
      }
      var refs = [];
      try {
        var pr = await fetch('/gw2/payreq.php?a=list&co=board_xjVk44', { method: 'POST', credentials: 'same-origin', headers: { 'X-GW2': '1', 'Content-Type': 'application/json' },
          body: JSON.stringify({ st: st, ed: ymd(dEnd), q: '', un: 0, all: 1 }) }).then(function (r) { return r.json(); });
        if (pr.ok) refs = (pr.rows || []).filter(function (x) { return x.paid && +x.amt > 0; }).map(function (x) {
          return { id: x.id, dt: x.pd || x.d, req: x.d, co: x.co || '', hd: x.hd || '', tg: x.tg || '', rs: x.rs || '', amt: +x.amt };
        });
      } catch (e) {}
      return { id: id, st: st, ed: ed, depTo: ymd(dEnd), days: days, deps: deps, refs: refs };
    },
    /* 미정산 기간 (홍팀장 26-11-17 «미정산 기간이랑 정렬 기능도») — 거래처 목록엔 첫 미정산일이 없어서 달력을 거꾸로 훑는다.
       이번 달부터 한 달씩, 모은 미정산 합이 미수금에 닿으면 멈춘다(최대 14달). */
    span: async function (q) {
      // 🔴 달력의 unpaid_amt 는 «그 달» 미정산이다 — 목표 합은 거래처 목록의 미수금(q.top)으로 (11월에 미정산 없는 메이크머닛이 빈칸 나온 사고)
      var id = +q.id, now = new Date(), y = now.getFullYear(), m = now.getMonth() + 1, top = +q.top || null, acc = 0, ds = [], amts = [];
      for (var k = 0; k < 14; k++) {
        var c = await api('/clients/' + id + '/settlement-calendar?year=' + y + '&month=' + m);
        if (top === null) top = +c.unpaid_amt || 0;
        (c.days || []).forEach(function (d) { if (+d.unpaid_amt) { ds.push(d.date); amts.push({ date: d.date, amt: +d.unpaid_amt }); acc += +d.unpaid_amt; } });
        if (acc >= top || !top) break;
        m--; if (!m) { m = 12; y--; }
      }
      ds.sort();
      amts.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      // days = 날짜별 미정산 금액 (2026-12-01 독촉 탭 이미지용)
      return { id: id, first: ds[0] || null, last: ds[ds.length - 1] || null, n: ds.length, full: acc >= top, days: amts };
    },
    /* 🔍 중복업체 (2026-11-19 신규업체메일링 몰 탭) — 상점마다 보드 «거래처 중복검색»(/clients/search)을 사업자번호·전화·메일·상호로 돌린다.
       검색 하나가 전 채널 거래처(items)·그룹 자회사(affiliates)·문제 업체(problem_vendors)를 같이 준다.
       사업자번호·전화·메일로 걸린 건 그대로 중복, 상호로 걸린 건 이름이 똑같을 때만(«신선식품» 같은 흔한 글자가 남의 이름에 섞여 걸리지 않게). 읽기만 한다. */
    dup: async function (q) {
      var nk = function (s) { return String(s || '').replace(/주식회사|유한회사|농업회사법인|영농조합법인|\(주\)|㈜|\s+/g, '').toLowerCase(); };
      var rows = (q.rows || []).slice(0, 400), out = [], i = 0;
      async function one(r) {
        var why = [], seen = {};
        var add = function (t) { if (!seen[t]) { seen[t] = 1; why.push(t); } };
        var keys = [];
        if (r.biz) keys.push(['사업자번호', r.biz]);
        if (r.tel) keys.push(['전화', r.tel]);
        if (r.mail) keys.push(['메일', r.mail]);
        if (nk(r.name).length >= 2) keys.push(['상호', r.name.replace(/주식회사|유한회사|농업회사법인|\(주\)|㈜/g, '').trim()]);
        for (var k = 0; k < keys.length; k++) {
          var by = keys[k][0], d;
          try { d = await api('/clients/search?q=' + encodeURIComponent(keys[k][1])); } catch (e) { continue; }
          var same = function (names) { return by !== '상호' || names.some(function (n) { return n && nk(n) === nk(r.name); }); };
          (d.items || []).forEach(function (c) {
            if (same([c.client_name, c.channel_name, c.business_name, c.channel_alias])) add('거래처 «' + (c.client_name || c.channel_name) + '»' + (c.external_distributor_name ? '(' + c.external_distributor_name + ')' : '') + ' ' + by + ' 일치');
          });
          (d.affiliates || []).forEach(function (a) { if (same([a.company_name])) add('🚫 자회사 «' + a.company_name + '» ' + by + ' 일치'); });
          (d.problem_vendors || []).forEach(function (p) { if (same([p.company_name, p.channel_name])) add('⚠ 문제업체 «' + p.company_name + '»' + (p.problem ? ' ' + p.problem : '')); });
        }
        /* 🤏 비슷한 이름 (2026-11-20 홍팀장 «자은앤엔피 — 내 업체 자은엔앤피인데 못 거른다 / 짜치게 틀린 건 비슷한 데가 있는데 여기 맞냐고 확인해라»)
           보드 검색은 글자가 그대로 들어 있어야 걸린다 → 상호 앞 두 글자·뒤 두 글자로 따로 찾아, 한두 글자만 다른 거래처를 «비슷»으로 돌려준다.
           빼지는 않는다 — 도구가 하나씩 «여기 맞냐» 묻는다. 이미 중복으로 걸렸으면 안 찾는다. */
        var near = [];
        var me = nk(r.name);
        var mc = coreName(r.name);
        if (!why.length && mc.length >= 3) {
          var nseen = {};
          var qs = [mc.slice(0, 2), mc.slice(-2)];
          for (var j = 0; j < qs.length; j++) {
            var dd; try { dd = await api('/clients/search?q=' + encodeURIComponent(qs[j])); } catch (e) { continue; }
            (dd.items || []).forEach(function (c) {
              [c.client_name, c.channel_name, c.business_name, c.channel_alias].concat((c.extra_names || []).map(function (e) { return e.name; })).forEach(function (n) {
                if (nseen[c.id]) return;
                if (likeName(n, r.name)) {
                  nseen[c.id] = 1;
                  near.push({ id: c.id, client: c.client_name || c.channel_name, dist: c.external_distributor_name || '', hit: n });
                }
              });
            });
          }
        }
        return { name: r.name, why: why, near: near };
      }
      await Promise.all([0, 1, 2].map(async function () { while (i < rows.length) { var r = rows[i++]; out.push(await one(r)); badge('중복검색 ' + out.length + '/' + rows.length); } }));
      return out;
    },
    /* 🏷 추가 채널명 (2026-11-20 홍팀장) — 몰 상호가 거래처 이름과 달라 중복으로 걸린 곳을 그 거래처의 «추가 채널명»으로 넣는다.
       후보 = 사업자번호·전화·메일로 걸린 거래처(상호는 이름이 같을 때만 — dup 과 같은 규칙). 자회사·문제업체는 대상 아님. */
    extracands: async function (q) {
      var nk = function (s) { return String(s || '').replace(/주식회사|유한회사|농업회사법인|영농조합법인|\(주\)|㈜|\s+/g, '').toLowerCase(); };
      var r = q.row || {}, keys = [], map = {};
      if (r.biz) keys.push(['사업자번호', r.biz]);
      if (r.tel) keys.push(['전화', r.tel]);
      if (r.mail) keys.push(['메일', r.mail]);
      if (nk(r.name).length >= 2) keys.push(['상호', r.name]);
      for (var k = 0; k < keys.length; k++) {
        var by = keys[k][0], d;
        try { d = await api('/clients/search?q=' + encodeURIComponent(keys[k][1])); } catch (e) { continue; }
        (d.items || []).forEach(function (c) {
          var names = [c.client_name, c.channel_name, c.business_name, c.channel_alias];
          if (by === '상호' && !names.some(function (n) { return n && nk(n) === nk(r.name); })) return;
          var ex = (c.extra_names || []).map(function (e) { return e.name; });
          var m = map[c.id] || (map[c.id] = { id: c.id, client: c.client_name || c.channel_name, dist: c.external_distributor_name || '', by: [], extras: ex,
            same: names.concat(ex).some(function (n) { return n && nk(n) === nk(r.name); }) });
          if (m.by.indexOf(by) < 0) m.by.push(by);
        });
      }
      /* 🤏 비슷한 이름으로 확인해 뺀 곳(자은앤엔피 ↔ 자은엔앤피)도 후보를 찾게 — dup 과 같은 기준 (11-20) */
      var me = nk(r.name);
      var mc = coreName(r.name);
      if (!Object.keys(map).length && mc.length >= 3) {
        var qs = [mc.slice(0, 2), mc.slice(-2)];
        for (var j = 0; j < qs.length; j++) {
          var dd; try { dd = await api('/clients/search?q=' + encodeURIComponent(qs[j])); } catch (e) { continue; }
          (dd.items || []).forEach(function (c) {
            if (map[c.id]) return;
            var ex = (c.extra_names || []).map(function (e) { return e.name; });
            var hit = [c.client_name, c.channel_name, c.business_name, c.channel_alias].concat(ex).some(function (n) { return likeName(n, r.name); });
            if (hit) map[c.id] = { id: c.id, client: c.client_name || c.channel_name, dist: c.external_distributor_name || '', by: ['비슷한 이름'], extras: ex,
              same: ex.some(function (n) { return nk(n) === me; }) };
          });
        }
      }
      return Object.keys(map).map(function (k) { return map[k]; });
    },
    extraadd: async function (q) {
      var id = +q.id, name = String(q.name || '').trim();
      if (!id || !name) throw new Error('거래처·이름이 비었습니다');
      await api('/clients/' + id + '/extra-names', { method: 'POST', body: JSON.stringify({ name: name }) });
      return { ok: 1 };
    },
    /* 💸 돌려줄 돈 (2026-12-01 홍팀장 «업체에 줘야 할 금액 넣어두고, 요청을 해야 마무리 — 그룹웨어 입금요청에 양식 그대로 바로 신청»)
       payacct  → 그 업체 지난 입금요청에서 은행·예금주·계좌(가장 최근) + 요청자 이름 — 읽기만
       payfind  → 적어 둔 건마다 그룹웨어에 이미 신청됐나(단순환불·금액 같음·적은 날 이후·업체명) — 읽기만
       paysave  → 입금요청 한 건 저장(그룹웨어 [저장]과 같은 POST a=save). 도구에서 사람이 확인창 눌렀을 때만 온다 */
    payacct: async function (q) {
      var name = nkName(q.name), now = new Date(), st = new Date(now); st.setFullYear(st.getFullYear() - 2);
      var pr = await prList(ymd(st), ymd(now));
      var who = (pr.filter(function (x) { return x.mine && x.who; })[0] || {}).who || '';
      var hit = name.length >= 2 ? pr.filter(function (x) {
        return x.acct && [x.co, String(x.tg || '').replace(/^[^-]*-\s*/, '')].some(function (n) { return nkName(n) === name; });
      }).sort(function (a, b) { return String(b.d) < String(a.d) ? -1 : 1; })[0] : null;
      return { who: who, acct: hit ? { d: hit.d, co: hit.co, tg: hit.tg, bank: hit.bank, hd: hit.hd, acct: String(hit.acct) } : null };
    },
    payfind: async function (q) {
      var items = q.items || [], now = new Date();
      if (!items.length) return [];
      var st = items.reduce(function (a, it) { return it.since < a ? it.since : a; }, ymd(now));
      var pr = await prList(st, ymd(now));
      return items.map(function (it) {
        var nm = nkName(it.co);
        var r = pr.filter(function (x) {
          return x.rs === '단순환불' && +x.amt === +it.amt && String(x.d) >= it.since &&
            [x.co, String(x.tg || '').replace(/^[^-]*-\s*/, '')].some(function (n) { return nkName(n) === nm; });
        })[0];
        return { key: it.key, row: r ? { id: r.id, d: r.d, paid: !!r.paid, pd: r.pd || '' } : null };
      });
    },
    paysave: async function (q) {
      var x = q.x || {};
      if (x.rs !== '단순환불') throw new Error('목적은 단순환불만');
      if (!(+String(x.amt).replace(/\D/g, '') > 0)) throw new Error('금액이 비었습니다');
      if (!x.co || !x.bank || !x.hd || !/^\d{6,}$/.test(String(x.acct))) throw new Error('업체·은행·예금주·계좌를 확인해 주세요');
      var body = { id: 0, d: x.d, co: x.co, who: x.who, rs: '단순환불', tg: x.tg, amt: x.amt, bank: x.bank, acct: String(x.acct), hd: x.hd, rm: x.rm || '', tax: 0, rf: 0, fix: 0, biz: '' };
      var j = await fetch('/gw2/payreq.php?a=save&co=board_xjVk44', { method: 'POST', credentials: 'same-origin', headers: { 'X-GW2': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify(body) }).then(function (r) { return r.json(); });
      if (!j.ok) throw new Error(j.why || '그룹웨어가 저장을 거절했습니다');
      return { ok: 1, note: j.note || '' };
    },
    /* 🧩 부분입금 (2026-12-10 홍팀장 «7,500 덜이면 그것도 받는 걸로 해야지, 부분입금이 왜 없어») — 보드 [부분입금]과 같은 저장.
       q = {id, date:YYYYMMDD, amt:받은 금액, dep_dt}. 면세 칸부터 채우고 넘치면 과세. 이미 나눠 입금이 있으면(need_ack) 저장 안 하고 알린다 */
    partial: async function (q) {
      var id = +q.id, date = String(q.date), amt = +q.amt, dd = String(q.dep_dt);
      if (!/^\d{8}$/.test(date) || !/^\d{8}$/.test(dd) || !(amt > 0)) throw new Error('부분입금 값이 이상합니다');
      var g = await api('/settlement-grid', { method: 'POST', body: JSON.stringify({ ids: [id], from: date, to: date, split: 1 }) });
      var row = (g.rows || [])[0], cell = row && (row.cells || []).find(function (c) { return c[0] === date; });
      if (!cell) throw new Error(date + ' 정산이 없습니다');
      var mi = +cell[7] || 0, gw = +cell[8] || 0;
      if (amt >= mi + gw) throw new Error('부분입금 금액이 그 날 정산(' + (mi + gw) + ') 이상입니다 — 그냥 칠하세요');
      var parts = [], aIn = Math.min(amt, mi), aEx = amt - aIn;
      if (aIn > 0) parts.push({ tax: 'in', amt: aIn });
      if (aEx > 0) parts.push({ tax: 'ex', amt: aEx });
      var last = null;
      for (var i = 0; i < parts.length; i++) {
        last = await api('/clients/' + id + '/settlement-calendar/partial', { method: 'POST', body: JSON.stringify({ dist: row.d, date: date, tax: parts[i].tax, amt: parts[i].amt, mode: 'set', dep_dt: dd }) });
        if (last && last.need_ack) throw new Error(date + ' 에 이미 나눠 입금이 있습니다 — 보드에서 직접 확인');
      }
      return { date: date, dep: last && last.dep, unpaid: last && last.unpaid };
    },
    apply: async function (q) {
      var id = +q.id, out = [];
      for (var i = 0; i < (q.items || []).length; i++) {
        var it = q.items[i];
        if (!/^\d{8}$/.test(it.date) || !/^\d{8}$/.test(it.dep_dt)) { out.push({ date: it.date, err: '날짜 형식' }); continue; }
        try {
          var r = await api('/clients/' + id + '/settlement-calendar/day-status', { method: 'PATCH', body: JSON.stringify({ date: it.date, adj_chk: '2', dep_dt: it.dep_dt }) });
          out.push({ date: it.date, updated: r.updated || 0 });
        } catch (e) { out.push({ date: it.date, err: e.message || String(e) }); }
      }
      return out;
    }
  };

  window.addEventListener('message', async function (ev) {
    if (ev.origin !== TOOL || !ev.data || ev.data.ipgb !== 1) return;
    var d = ev.data, reply = function (m) { try { ev.source.postMessage(Object.assign({ ipgb: 2, rid: d.rid }, m), TOOL); } catch (e) {} };
    if (d.cmd === 'ping') { reply({ pong: ok, v: 3 }); return; }   // v = 다리 판 — 입금확인이 옛 다리면 보드 창을 새로 읽는다(2 = partial 생김 12-10)
    if (!ok) { reply({ err: '보드에 로그인해 주세요 (연결 창)' }); return; }
    if (!CMD[d.cmd] || (GW && !/^pay/.test(d.cmd))) { reply({ err: '모르는 부탁' }); return; }
    badge('작업 중…');
    try { reply({ data: await CMD[d.cmd](d) }); badge(GW ? '💸 입금요청 연결됨 (닫지 마세요)' : '연결됨 (닫지 마세요)'); }
    catch (e) { reply({ err: e.message || String(e) }); badge('오류 — ' + (e.message || e), true); }
  });
})();
