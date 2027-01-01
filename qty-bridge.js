/* qty-bridge.js — 수량 웹(service.masterc.co.kr/qty) 위에 얹는 발주 대조 패널
 * ─────────────────────────────────────────────────────────────────────────
 * 왜 여기(남의 페이지)에서 도느냐 :
 *   수량 웹은 마스터(본사) PHP 시스템이고 CORS 를 안 열어 준다 — 2026-09-28 실측:
 *   우리 도구(github.io)에서 fetch 하면 Failed to fetch. 로그인도 PHP 세션 쿠키뿐이라
 *   토큰 API 가 없다. 그래서 «수량 페이지 안에서» 도는 수밖에 없다(same-origin).
 *   다행히 그 페이지에 CSP 가 없어 외부 스크립트가 붙는다 → 북마크릿 한 줄로 이 파일을 싣는다.
 *
 * 쓰는 법 : 수량 화면에서 북마크릿 클릭 → 오른쪽 아래 패널.
 *
 * 🔴 이 파일은 «읽고 판정만» 한다. 잡기·대기·증량을 서버로 보내지 않는다.
 *    수량을 실제로 잡는 것은 홍팀장 손(숫자열 붙여넣기) — 자동 쓰기는 실증 뒤 2단계.
 *
 * 판정 규칙 (홍팀장 2026-09-28 확정) :
 *    부족분 = 필요수량 − 이미 잡은 수량(마찬 칸)
 *    부족분 ≤ 잔여              → 그냥 더 잡기(set)
 *    잔여로 못 채우는 몫 ≤ 5개  → 대기(wait)      ← 관리팀 일 안 만들고 남이 풀면 받는다
 *    잔여로 못 채우는 몫 > 5개  → 증량요청(more)
 */
(function () {
  'use strict';
  /* 🔴 북마크릿을 다시 누르면 «언제나 새 코드» 로 갈아 끼운다 (2026-09-28 사고).
     예전엔 `if (window.__QTYB) { open(); return; }` 이라 패널을 한 번 띄운 탭에서는
     북마크릿을 다시 눌러도 옛 코드가 그대로 돌았다 — 고쳐서 배포해도 홍팀장 화면은
     계속 옛 판정(증량요청)을 내고 있었다. 새로고침을 시키지 말고 여기서 갈아 끼운다.
     붙여넣은 필요수량은 localStorage 에 있으니 새로 떠도 그대로 채워진다. */
  var QTYB_VER = '2027-01-01a';
  /* ✅ 「판정대로 실행」을 눌렀는지 — 버튼 핸들러(가져오기·수동대조·비우기)와 draw 가 같이 쓰므로
     🔴 반드시 IIFE 최상단에 둔다. 2026-10-21 에 이걸 깊은 블록 안에 뒀다가 엄격 모드에서
     ReferenceError 가 나 가져오기·수동대조 버튼이 통째로 먹통이 됐다. */
  var RUN_DONE = null;   // { at, ok, skip, bad }
  var SEND_DONE = null;  // { at, lines, units, miss, errs } — 🚫 재고 없음으로 이동 결과
  /* 🧾 12-11 마지막 대조 판정(자동이 멈출 때 «어느 상품이 왜» 를 남기려고) · 🌙 밤 판 표시·기준 날짜 덮기 */
  var LAST_HITS = [], LAST_MISS = [], AF_NIGHT = false, AF_DAYTAB = '';
  /* ⏱ 12-15 대조(run)가 몇 번 시작했고 몇 번 끝났나 — 자동이 «새 판정이 그려진 뒤» 에만 버튼을 누르게 */
  var RUN_BEG = 0, RUN_END = 0, RUN_ERR = null;
  try {
    var oldPanel = document.getElementById('qtyb-panel'); if (oldPanel) oldPanel.remove();
    var oldCss = document.getElementById('qtyb-css'); if (oldCss) oldCss.remove();
  } catch (e) {}
  window.__QTYB = null;

  var WAIT_MAX = 5;                 // 이 개수까지는 증량요청 대신 대기 (패널에서 바꿀 수 있다)
  /* 총수량에서 못 채운 몫이 이 비율을 넘으면 개수가 적어도 증량요청으로 간다.
     10개짜리에서 5개(50%)가 비면 대기로는 안 메워진다 — 풀 물건이 없다(2026-09-28 홍팀장). */
  var WAIT_SHARE = 0.2;
  /* 수량이 풀리는 시각(KST). 이 시각이 지나도 「품절 안 풀림」 이면 대기가 아니라 증량요청으로 간다(2026-09-29). */
  var OPEN_HOUR = 10;
  /* 🐟 아침 수매 상품 = 대기 우선 (2026-10-14 홍팀장 「아침에 수매 보면 그날 수량이 확정된다, 증량은 어렵다.
     되도록 대기 걸고 남긴 거에서 출고돼야 한다」 — 숫게 6개 부족이 증량으로 갔다가 「산지 수량 없음」 거부).
     이름에 「활」·「생물」 이 들어간 상품은 부족분 개수·비율과 상관없이 대기로 간다.
     예외는 패널 「수매 아님」 칸(쉼표로 상품명 일부) — 이 PC 에 기억. 대기가 너무 많으면 줄의 [⇄ 증량] 으로 돌린다. */
  var SUMAE_RE = /활|생물/;
  function sumaeOff() { try { return (localStorage.getItem('qtyb_sumae_off') || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean); } catch (e) { return []; } }
  function isSumae(row) {
    var nm = (row && row.name) || '';
    if (!SUMAE_RE.test(nm)) return false;
    return !sumaeOff().some(function (w) { return nm.indexOf(w) >= 0; });
  }
  var PANEL_ID = 'qtyb-panel';

  /* 🔴 화면을 가리지 않는다 (홍팀장 2026-09-28 : 「그냥 수량 사이트 어디서나 나오게 해야지」).
     수량 화면이든 마이페이지든 공지든, 북마크릿을 누르면 «같은 패널·같은 기능»이 뜬다.
     잡기·사용·대기·증량은 전부 POST 로 걸고, 잡은 현황·안 쓴 것은 마이페이지를 긁어 오므로
     그 화면에 서 있을 필요가 없다. */
  var DONE_MAP = {};                // 기준 날짜 시트에서 «이미 나간 수량» (상품키 → 개수)
  /* 「재고 없음」 탭에 내려가 대기·증량을 기다리는 주문 수량 (상품키 → 개수) — 대조할 때마다 새로 읽는다.
     걸어 둔 대기는 이 주문들 몫이 먼저다(2026-09-29 알도루묵). */
  var NONE_MAP = {};
  /* 🧾 수량 점검의 «나간 것» 은 날짜 시트에 실제로 들어간 발주만 센다 (2026-09-29 홍팀장 전어 90개).
     시트를 제대로 읽었으면 시트에 없는 상품 = 0 개 나감. 수량 웹 «사용» 칸으로 메우지 않는다
     (대조 실행이 잡으면서 사용 칸을 같이 적어서, 시트로 안 넘긴 전어가 90개 나간 걸로 떴다). */
  var DONE_OK = false, DONE_TAB = '', DONE_LINES = 0;
  function parkedTxt(n) { return ' (그중 ' + n + '개는 재고 없음에 있는 주문 몫)'; }
  var DROPPED = {};                 // ✕ 로 뺀 줄(중복이라고 판단한 것) — 대조할 때마다 비운다
  var NKEY = 'qtybNeed';            // 발주 필요수량 — 화면이 바뀌어도 이어 쓴다(같은 오리진)

  /* ══ 📄 마찬 월 시트 직접 읽기 ═══════════════════════════════════════
     홍팀장 2026-09-28 : 「내 시트와 저 웹이 지금 하나도 유기적으로 안 돌아가잖아.
                          나 지금 솔직히 오늘 발주를 어떻게 했는지도 모르겠다」
     → 복사·붙여넣기 왕복을 없앤다. 패널이 시트를 직접 읽는다.
       수량 웹은 남의 서버라 구글 토큰을 실을 수 없다 → 우리 sheets-proxy 를 경유한다
       (2026-09-28 실측 : 수량 웹에서 CORS 통과, path 는 «시트ID/values/탭!범위»).
     🔴 여기서는 «읽기만» 한다. 시트를 고치는 것은 시트 메뉴가 한다. */
  /* 📄 발주 시트는 달마다 바뀐다 (2026-10-02 홍팀장 「10월로 업데이트 됐거든 주소 변경하는 거 넣어줘」).
     패널 [📄 발주 시트] 칸에 주소를 붙여넣으면 이 브라우저에 기억하고, 읽기·옮기기 전부 그 시트로 간다.
     시트를 고치는 웹앱은 9월 시트에 붙어 있지만 요청마다 sheet 를 받아 그 시트를 연다. */
  var SKEY = 'qtybSheetId';
  var SHEET_ID_DEFAULT = '10ySIJhiz8_H9f8oVFLikpyW1WcSWSW4os8dOtroALYU';     // 마찬 10월 (9월 = 1w5HYxmaovLADK23OhBAubxzbVJjHeTYJt24jPyzgOTw)
  /* 🔴 기본 시트 없음 (2026-10-15 홍팀장 「사람마다 발주 시트가 다른데, 온 세상 사람들이 내 시트에 발주를 하게 할래?」)
     예전엔 칸을 비워두면 홍팀장 10월 시트로 붙어서, 다른 사람이 설치하자마자 홍팀장 당일 시트를 읽고 옮겼다.
     → 이 브라우저에 직접 넣은 주소만 쓴다. 안 넣었으면 시트 읽기·쓰기를 전부 막는다(SHEET_ID_DEFAULT 는 안내용 기록일 뿐).
     웹앱은 홍팀장 계정으로 돈다 — 다른 사람 시트는 그 시트를 chanwha0221@gmail.com 에 «편집자»로 공유해야 열린다. */
  /* 💻 다른 PC 를 «홍팀장 PC» 로 만드는 주소 (12-03 제주 출장 — 노트북): 수량 웹 주소 뒤 #qtybsetup=이름 으로 한 번 열면
     재고 보내기·자동 발주 켜는 브라우저(qtybStockOn)·발주 시트(마찬 12월)·이름표가 들어간다. 회사 PC 와 같이 켜져도 판은 한 대만(서버 찜). */
  /* 🤖 자동 발주는 «자동 탭» 한 곳에서만 돈다 (2026-12-04 홍팀장 「중간에 수량 확인해야 하는데 충돌난다, 그럴 때마다 끌 수도 없고」).
     qtybStockOn 은 브라우저 단위라 수량 웹을 두 개 열면 어느 탭에서든 자동이 돌았다 — 자동이 사람 탭 버튼을 눌러 화면을 가로챘다.
     sessionStorage = 탭 단위(새로고침엔 남고 탭을 닫으면 사라진다). 자동 탭은 살아 있다는 표시(qtybAutoBeat)를 남기고,
     다른 탭은 그걸 보고 «도는 탭이 없다» 를 알려 준다(조용히 멈추는 게 제일 위험하다). */
  var AUTOTAB = 'qtybAutoTab', BEAT = 'qtybAutoBeat', BEAT_OLD = 3 * 60000;
  /* 👑 자동 탭은 언제나 하나 (12-09 — 새 창을 자동 탭으로 둔 뒤 홍팀장이 다른 탭에서 [이 탭에서 돌리기]를 눌러 둘이 됨).
        마지막으로 누른 탭이 주인(localStorage qtybAutoOwner = 그 탭 id), 주인이 아닌 자동 탭은 다음 확인 때 스스로 내려온다. */
  var OWNER = 'qtybAutoOwner', TABID_K = 'qtybTabId';
  function myTabId() {
    try {
      var id = sessionStorage.getItem(TABID_K);
      if (!id) { id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7); sessionStorage.setItem(TABID_K, id); }
      return id;
    } catch (e) { return ''; }
  }
  function autoTab() {
    try {
      if (sessionStorage.getItem(AUTOTAB) !== '1') return false;
      var o = localStorage.getItem(OWNER);
      if (!o) { localStorage.setItem(OWNER, myTabId()); return true; }      // 옛 코드로 지정된 탭 = 먼저 확인한 쪽이 주인
      if (o !== myTabId()) { sessionStorage.removeItem(AUTOTAB); return false; }   // 다른 탭이 가져감 → 내려옴
      return true;
    } catch (e) { return false; }
  }
  function afBeat() { if (!autoTab()) return; try { localStorage.setItem(BEAT, String(Date.now())); localStorage.setItem('qtybAutoVer', QTYB_VER); } catch (e) {} }   // 12-21 자동 탭이 도는 버전 — 밖에서 확인용
  function beatAge() { try { return Date.now() - (+localStorage.getItem(BEAT) || 0); } catch (e) { return 1e9; } }
  function setAutoTab(v) {
    try {
      if (v) { sessionStorage.setItem(AUTOTAB, '1'); localStorage.setItem(OWNER, myTabId()); }
      else {
        sessionStorage.removeItem(AUTOTAB);
        try { if (localStorage.getItem(OWNER) === myTabId()) { localStorage.removeItem(OWNER); localStorage.removeItem(BEAT); } } catch (e2) {}
      }
    } catch (e) {}
    afBeat();
    try { afTabPaint(); } catch (e) {}
  }
  /* 🙋 사람이 수량 웹을 쓰는 동안은 자동이 한 턴 쉰다 — 끄지 않아도 비키게 (12-04).
     자동 탭에서 나는 클릭은 자동이 스스로 누르는 것이라 세지 않는다. localStorage 라 같은 브라우저의 다른 탭에서도 보인다. */
  var HUMAN = 'qtybHumanAt', HUMAN_QUIET = 3 * 60000;
  /* 🙋 12-08 홍팀장 「충돌 날 거 같은데」 — 수량 웹 아무 클릭이 아니라 «자동과 같은 일을 하는 패널 버튼» 만 센다.
     보기·손으로 잡기·대기는 자동의 잡기(직전에 다시 읽고 총량으로 맞춤)와 안 엉킨다. 겹치면 시트 줄이 두 번 옮겨지는 건 이 버튼들뿐. */
  var HUMAN_BTNS = { 'qtyb-sheet': 1, 'qtyb-manual': 1, 'qtyb-none': 1, 'qtyb-run': 1, 'qtyb-send': 1, 'qtyb-upgo': 1, 'qtyb-actgo': 1, 'qtyb-backgo': 1 };
  function humanTouch(ev) {
    if (autoTab()) return;
    var b = ev && ev.target && ev.target.closest ? ev.target.closest('button[id]') : null;
    if (!b || !HUMAN_BTNS[b.id]) return;
    try { localStorage.setItem(HUMAN, String(Date.now())); } catch (e) {}
  }
  function humanAge() { try { return Date.now() - (+localStorage.getItem(HUMAN) || 0); } catch (e) { return 1e9; } }
  function afTabPaint() {
    var b = el('qtyb-aftab'), s = el('qtyb-aftabst');
    if (!b) return;                                     // 패널이 아직 안 그려졌으면 나중에 build() 가 부른다
    var on = autoTab();
    b.textContent = on ? '🤖 이 탭이 자동 발주 탭 · 누르면 당일 수량부터 바로 잡기' : '🤖 이 탭에서 돌리기 · 당일 수량부터 바로 잡기';
    var off = el('qtyb-afoff'); if (off) off.style.display = on ? '' : 'none';
    afNowPaint();
    b.style.background = on ? '#e6f6ea' : '';
    b.style.color = on ? '#1a7f37' : '';
    if (s) s.textContent = on
      ? '자동 발주는 이 탭에서만 돕니다 — 수량을 직접 보실 땐 새 탭으로 하나 더 여세요(그 탭은 자동이 안 건드립니다).'
      : (beatAge() < BEAT_OLD ? '자동 발주는 다른 탭에서 돕니다 — 이 탭은 편히 쓰세요.' : '지금 자동 발주를 도는 탭이 없습니다.');
  }
  try {
    document.addEventListener('click', humanTouch, true);
  } catch (e) {}
  try {
    var mKey = /[#&]qtybkey=([A-Za-z0-9_-]{20,})/.exec(location.hash || '');
    if (mKey) { localStorage.setItem('qtybKey', mKey[1]); if (!/qtybsetup=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search); }
    var mSet = /[#&]qtybsetup=([^&]*)/.exec(location.hash || '');
    if (mSet) {
      localStorage.setItem('qtybStockOn', '1');
      localStorage.setItem('qtybMin', '1');
      if (!localStorage.getItem(SKEY)) localStorage.setItem(SKEY, '1haglkzO04E4vfepQR6G3_Aiht4fJW1JbkkpED9s-g20');
      localStorage.setItem('qtybPcName', decodeURIComponent(mSet[1] || '') || '노트북');
      setAutoTab(true);                                   // 🔴 이 주소로 연 «그 탭» 만 자동 탭이 된다
      history.replaceState(null, '', location.pathname + location.search);
      setTimeout(function () { alert('✅ 이 PC 를 자동 발주 PC 로 설정했습니다 (' + localStorage.getItem('qtybPcName') + ')\n\n자동 발주는 «이 탭» 에서만 돕니다 — 켜 두세요.\n수량을 직접 보실 땐 수량 웹을 새 탭으로 하나 더 여시면 서로 안 부딪칩니다.'); }, 300);
    }
  } catch (e) {}
  var SHEET_ID = '';
  try { SHEET_ID = localStorage.getItem(SKEY) || ''; } catch (e) {}
  var NO_SHEET = '📄 발주 시트 주소를 먼저 넣어주세요 (패널의 «📄 발주 시트» 칸 — 본인 월 시트 주소)';
  /* 📤 카탈로그 재고 보내기는 마스터 유통 카탈로그 재고를 덮어쓴다 — 켜 둔 브라우저(홍팀장)에서만 돈다.
     켜기: 이 브라우저 localStorage 'qtybStockOn' = '1'. */
  function stockOn() { try { return localStorage.getItem('qtybStockOn') === '1'; } catch (e) { return false; } }
  /* ⚙️ 시트 모양 (2026-10-16 홍팀장 「몇 열부터 주문인지, 재고 없는 건 어떤 시트로 옮길지 설정으로 넣어놓고 백엔드에서 쓰면 되잖아」)
     이 브라우저에 기억한다. 시트 웹앱에도 cfg 로 실어 보내, 읽기·옮기기 전부 이 모양으로 한다. 기본값 = 마스터 유통 월 시트. */
  var CKEY = 'qtybCfg';
  /* noneCol = 재고 없음 탭에 줄을 붙일 시작 열 (2026-10-16 홍팀장 「재고 없음으로 넘길 때 A부터 넣을지 C부터 넣을지」).
     재고 없음 탭의 상품명·성함·주소 열은 그만큼 밀린 자리로 본다(C부터면 J→L). 당일 탭 줄은 A열부터라고 본다. */
  /* mark = 메시지 열 (2026-10-16 홍팀장) — 비우면 예전처럼 재고 없음 탭으로 옮긴다. 넣으면 «한 시트 모드»:
     못 채운 주문은 옮기지 않고 그 열에 «대기»·«증량요청» 등을 적고, 가져오기_당일은 메시지 없는 주문만 / 가져오기_재고없음은 있는 주문만.
     (한 시트 모드는 본인 계정 연결(채널팀)에서 돈다) */
  /* 🔴 재고 없음 탭도 머리글이 7행이라 데이터는 8행부터다 (2026-10-22 홍팀장 「8행부터 잡으면 되잖아」).
     2 로 두면 머리글 위 메모 줄까지 상품으로 읽는다 — 메모를 거르는 규칙은 「성함·주소가 둘 다 비면 제외」인데
     성함 칸에 메모를 적어 두면(4행 「티알에스큐 과메기 제안 요청」 / 「행복한 밥상 추가」) 발주 줄로 들어온다. */
  var CFG_DEF = { day: '당일', none: '재고 없음', start: 8, noneStart: 8, prod: 'J', name: 'K', addr: 'L', noneCol: 'A', mark: '' };
  function colNo(v, d) {
    var s = String(v == null ? '' : v).trim().toUpperCase();
    if (/^\d+$/.test(s)) { var n = parseInt(s, 10); return (n >= 1 && n <= 52) ? n : colNo(d); }
    if (/^[A-Z]{1,2}$/.test(s)) { var x = 0; for (var i = 0; i < s.length; i++) x = x * 26 + (s.charCodeAt(i) - 64); return x <= 52 ? x : colNo(d); }
    return d == null ? 10 : colNo(d);
  }
  function colLetter(n) { var s = ''; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
  function cfgLoad() {
    var c = {}; try { c = JSON.parse(localStorage.getItem(CKEY) || '{}') || {}; } catch (e) {}
    var o = {}; Object.keys(CFG_DEF).forEach(function (k) { o[k] = (c[k] != null && String(c[k]).trim() !== '') ? c[k] : CFG_DEF[k]; });
    o.start = parseInt(o.start, 10) || 8; o.noneStart = parseInt(o.noneStart, 10) || 8;
    o.P = colNo(o.prod, CFG_DEF.prod) - 1; o.N = colNo(o.name, CFG_DEF.name) - 1; o.A = colNo(o.addr, CFG_DEF.addr) - 1;
    o.NC = colNo(o.noneCol, CFG_DEF.noneCol) - 1;   // 재고 없음 탭 밀림(0 = A열)
    o.mark = /^[A-Za-z]{1,2}$|^\d{1,2}$/.test(String(o.mark || '').trim()) ? String(o.mark).trim().toUpperCase() : '';
    return o;
  }
  var CFG = cfgLoad();
  function cfgWire() { return { day: CFG.day, none: CFG.none, start: CFG.start, noneStart: CFG.noneStart, prod: CFG.prod, name: CFG.name, addr: CFG.addr, noneCol: CFG.noneCol, mark: CFG.mark }; }
  /* 판정 → 시트에 남길 메시지 */
  function markMsg(x) {
    var a = String(x && x.act || '');
    if (/more/.test(a)) return '증량요청';
    if (/wait/.test(a)) return '대기';
    if (a === 'hunt') return '구해야';
    if (a === 'late') return '마감지남';
    return '재고없음';
  }
  function sheetIdFrom(v) {
    var s = String(v || '').trim();
    var m = s.match(/\/d\/([A-Za-z0-9_-]{20,})/);
    if (m) return m[1];
    return /^[A-Za-z0-9_-]{20,}$/.test(s) ? s : '';
  }
  var SHEET_DONE = '';              // 오늘 날짜 탭에서 읽은 «이미 나간 수량» (점검이 쓴다)
  var PROXY = 'https://script.google.com/macros/s/AKfycbx46saILixJ387TxLbfnsBwjdc5K93j-cqUFjHxQU8xPGL7DJ9S-YjUvw7kvHmGPe7mmg/exec';

  /* ✍️ 시트를 «고치는» 입구 — 마찬발주관리 스크립트의 웹앱 (2026-09-28 홍팀장 「이것까지 한번에」).
     읽기는 프록시로 되지만 줄 옮기기는 읽고·지우고·붙이는 일이라 시트 스크립트가 해야 한다.
     패널이 여기로 바로 보내므로 «복사해서 시트 창에 옮겨 붙이는» 왕복이 없다.
       out  = 못 나가는 것 → 「재고 없음」
       back = 구해진 것 → 「당일」 */
  var SHEET_API = 'https://script.google.com/macros/s/AKfycbwPSxjTwCMx2n44G3SkG27Gxtq6CoomSEGm3NYoste9zij0NRzSEOpALh_Fl6wNKEcQ/exec';   // 🔒 상설 웹앱 (2026-11-03) — 월 시트에 안 붙은 standalone(scriptId 16rKa09…). 시트는 패널이 보내는 ID 로 연다 → 시트가 관리팀으로 넘어가도 안 죽는다. (옛 9월·10월 시트 바인딩 웹앱은 소유권 이전 때마다 죽었음)
  /* 🔒 2026-12-17 열쇠는 이 파일에 적지 않는다 — 이 파일은 인터넷에 공개돼 있다(예전엔 적혀 있어서 누구나 당일 주문을 읽을 수 있었다).
     브라우저에 한 번 넣어 두면 계속 쓴다: 시트 이름 자리의 경고를 누르거나 주소 뒤 #qtybkey=열쇠. */
  var KKEY = 'qtybKey';
  function hasKey() { try { return !!localStorage.getItem(KKEY); } catch (e) { return false; } }
  function sheetKey() { try { return localStorage.getItem(KKEY) || ''; } catch (e) { return ''; } }
  var sheetNameAgain = function () {};
  function askSheetKey() {
    var v = prompt('발주 시트 열쇠를 넣어 주세요 (이 PC 에 한 번만)', '');
    v = String(v || '').trim();
    if (!v) return;
    // 맞는 열쇠인지 먼저 물어보고 맞을 때만 저장한다 — 틀린 것을 저장하면 자동 발주가 멈춘다
    fetch(SHEET_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token: v, sheet: SHEET_ID, action: 'ping' }) })
      .then(function (r) { return r.json(); }).then(function (j) {
        if (!j || !j.ok) { alert('저장하지 않았습니다 — ' + ((j && j.error) || '답이 없습니다')); return; }
        localStorage.setItem(KKEY, v);
        alert('✅ 새 열쇠를 저장했습니다.');
        sheetNameAgain();
      }, function () { alert('저장하지 않았습니다 — 시트가 답하지 않습니다. 잠시 뒤 다시 눌러 주세요.'); });
  }

  /* 🔴 IDX 는 긁기를 시작할 때 {} 로 비운다 — 그래서 «있다/없다» 로 보면 빈 것도 «있다» 가 된다.
     한 번 0줄로 끝나면 영영 다시 안 긁어, 대조가 전부 «못 찾음» 으로 나왔다(2026-09-28 21:18 실측).
     반드시 «줄 수» 로 볼 것. */
  function haveIdx() { return !!(IDX && Object.keys(IDX).length); }

  /* 🔑 내 구글 계정으로 시트 연결 (2026-10-16 홍팀장 「다들 자기 크롬, 자기 메일주소로 쓰는데 이것도 당연한 거 아니냐」)
     채널팀은 홍팀장 계정 웹앱(SHEET_API)·공용 프록시를 안 쓴다 — 둘 다 홍팀장 계정으로 돌아 시트를 홍팀장에게 공유해야 했다.
     대신 «접속한 사람 계정으로 실행» 되는 웹앱(CONN_URL, github/수량대조_시트연결)을 숨은 iframe 으로 띄워 거기에 요청한다.
     처음엔 구글 권한 허용이 필요하다 — 안 되면 [🔑 구글 권한 허용] 을 띄운다.
     홍팀장 브라우저(qtybStockOn)는 예전 연결 그대로. 강제로 바꾸려면 localStorage 'qtybConn' = 'mine' | 'shared'. */
  var CONN_URL = 'https://script.google.com/macros/s/AKfycbzNF0cFm5T2LBMICTJaOyN8tGzn4vrgqgQx4nuDktdaP-MmRkvi0q7oUxHli9w0nQLK/exec';
  function useMine() {
    var v = ''; try { v = localStorage.getItem('qtybConn') || ''; } catch (e) {}
    if (v === 'mine') return true;
    if (v === 'shared') return false;
    return !stockOn();
  }
  var CONN = { win: null, origin: '', wait: null, seq: 0, cb: {}, who: '' };
  window.addEventListener('message', function (ev) {
    var d = ev.data;
    if (!d || !d.qtyconn || !/\.googleusercontent\.com$/.test(String(ev.origin || '').replace(/^https:\/\//, '.'))) return;
    if (d.qtyconn === 'ready') { CONN.win = ev.source; CONN.origin = ev.origin; CONN.who = d.who || ''; if (CONN.wait) { CONN.wait.res(); CONN.wait = null; } return; }
    if (d.qtyconn === 'res' && CONN.cb[d.id]) { var f = CONN.cb[d.id]; delete CONN.cb[d.id]; f(d.r); }
  });
  /* 🔴 숨은 iframe 은 구글이 401 로 막는다(2026-10-16 실측 — 남의 사이트 안에선 구글 로그인을 못 씀).
        → 패널의 [🔗 시트 연결] 버튼(사람 클릭)으로 «작은 연결 창» 을 연다. 그 창이 열려 있는 동안 연결된다. */
  function connOpen() {
    CONN.win = null;
    CONN.pop = window.open(CONN_URL, 'qtyconn', 'width=460,height=200');
    return new Promise(function (res, rej) {
      if (!CONN.pop) { rej(new Error('팝업이 막혔습니다 — 주소창 오른쪽에서 팝업 허용 후 [🔗 시트 연결] 을 다시 누르세요')); return; }
      CONN.wait = { res: res };
      setTimeout(function () {
        if (CONN.win) return;
        CONN.wait = null;
        rej(new Error('연결 창에서 본인 구글 계정을 고르고 «허용» 을 눌러 주세요(처음 한 번). 그다음 [🔗 시트 연결] 을 다시 누르세요.'));
      }, 60000);
    });
  }
  function connReady() {
    if (CONN.win && CONN.pop && !CONN.pop.closed) return Promise.resolve();
    CONN.win = null;
    connAuthBtn(true);
    var e = new Error('🔗 패널의 [🔗 시트 연결] 을 눌러 주세요 — 본인 구글 계정으로 시트에 연결합니다(작은 창이 뜨면 최소화).');
    e.needAuth = true;
    return Promise.reject(e);
  }
  function connAuthBtn(show) { var b = document.getElementById('qtyb-auth'); if (b) b.style.display = show ? '' : 'none'; }
  function connPost(body, ms) {
    return connReady().then(function () {
      return new Promise(function (res, rej) {
        var id = ++CONN.seq;
        var tm = setTimeout(function () { delete CONN.cb[id]; rej(new Error('시트 답이 없습니다 — 잠시 뒤 다시 눌러주세요')); }, ms || 90000);
        CONN.cb[id] = function (r) { clearTimeout(tm); res(r); };
        CONN.win.postMessage({ qtyconn: 'req', id: id, body: body }, CONN.origin);
      });
    }).then(function (j) {
      if (!j || !j.ok) throw new Error((j && j.error) || '시트가 거절했습니다');
      connAuthBtn(false);
      return j;
    });
  }

  function sheetPost(action, rows, extra, ms) {
    if (!SHEET_ID) return Promise.reject(new Error(NO_SHEET));
    var body = { token: sheetKey(), action: action, rows: rows || [], sheet: SHEET_ID, cfg: cfgWire() };
    if (extra) Object.keys(extra).forEach(function (k) { body[k] = extra[k]; });
    if (useMine()) { delete body.token; return connPost(body, ms ? Math.max(ms, 30000) : 90000); }
    if (!body.token) return Promise.reject(new Error('🔑 이 PC 에 발주 시트 열쇠가 없습니다 — 여기를 눌러 넣어 주세요'));
    if (CFG.mark) return Promise.reject(new Error('📝 한 시트 모드(메시지 열)는 본인 구글 계정 연결에서만 됩니다 — ⚙️ 시트 모양의 메시지 열을 비워 주세요.'));
    /* ⏱ 읽기(tally)는 시간 제한을 건다 — 안 오는 요청이 60초씩 버티다 «Failed to fetch» 로 끝났다(2026-10-06). */
    var ac = (ms && typeof AbortController === 'function') ? new AbortController() : null;
    var tm = ac ? setTimeout(function () { ac.abort(); }, ms) : null;
    return fetch(SHEET_API, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body), signal: ac ? ac.signal : undefined
    }).then(function (r) { if (tm) clearTimeout(tm); return r.text(); }, function (e) { if (tm) clearTimeout(tm); throw e; }).then(function (t) {
      var j = null;
      /* 🔴 2026-10-06 실측: 웹앱이 가끔 JSON 대신 구글 오류 화면(HTML)을 준다 — 일은 이미 끝났는데 답만 깨진 경우가 있다
            (멍게·자반 당일로 올리기: 시트엔 옮겨졌는데 「응답하지 않습니다」). 옮기기는 다시 누르면 두 번 옮겨지므로 다시 누르지 말게 알린다. */
      try { j = JSON.parse(t); } catch (e) { var er = new Error('시트 답을 못 받았습니다(구글 쪽 오류) — 시트엔 이미 반영됐을 수 있으니 다시 누르지 말고, 다시 불러와서 확인하세요'); er.broken = true; throw er; }
      if (!j.ok) throw new Error(j.error || '시트가 거절했습니다');
      return j;
    });
  }

  function sheetRead(tabRange) {
    if (!SHEET_ID) return Promise.reject(new Error(NO_SHEET));
    if (useMine()) return Promise.reject(new Error('공용 프록시는 쓰지 않습니다(내 구글 계정 연결)'));   // 프록시는 홍팀장 계정으로 돈다
    var path = SHEET_ID + '/values/' + encodeURIComponent(tabRange);
    return fetch(PROXY, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'public', path: path, method: 'GET' })
    }).then(function (r) { return r.text(); }).then(function (t) {
      var j = null;
      try { j = JSON.parse(t); } catch (e) { throw new Error('시트를 읽지 못했습니다'); }
      if (!j || j.status !== 200) throw new Error('시트를 읽지 못했습니다 (' + (j && j.status) + ')');
      var b = null;
      try { b = JSON.parse(j.body); } catch (e) { throw new Error('시트 응답을 읽지 못했습니다'); }
      return b.values || [];
    });
  }

  /* 시트 한 탭을 상품별 합계로 — 당일 탭도 날짜 탭도 같은 자다.
     8행부터 · J열(10번째) 상품명 · 합포장 " / " · 「x N」 · 성함(K)·주소(L) 없는 메모 줄과 머리글 줄 제외. */
  /* 탭 하나를 상품별 합계로.
     🔴 2026-09-28 : 공용 sheets-proxy 가 45초 넘게 안 오는 일이 있다(구글 대기줄, 낮엔 1초).
        그래서 «우리 전용 웹앱» 을 먼저 부르고, 그게 안 되면 프록시로 되돌아간다. */
  /* 🔴 2026-10-06 「재고 없음 읽어오는 게 너무 오래 걸리고 시트를 못 읽었대」 — 실측:
       웹앱을 탭 3개 «동시에» 부르면 구글이 60초 끌다가 끊었다(Failed to fetch). 하나씩 부르면 2~4초(처음 한 번만 15~20초).
     → 시트 읽기는 한 줄로 세워 «하나씩» 보낸다(SHEETQ). 한 번에 20초까지만 기다리고(데운 뒤엔 2~4초), 안 되면 한 번 더, 그래도 안 되면 프록시로. */
  var SHEETQ = Promise.resolve();
  function tallyTab(tab, startRow) {
    function once() { return sheetPost('tally', [], { tab: tab }, 20000); }
    function viaApi() {
      return once().then(function (j) {
        var map = {};
        (j.rows || []).forEach(function (r) { map[nk(r.name)] = { name: r.name, qty: r.qty, each: r.each || null }; });
        return { map: map, lines: j.lines || 0, tab: j.tab || tab };
      });
    }
    /* 🔴 2026-10-06 14시 마감 직전 「F버전 여전히 응답 없다」 — 시트 웹앱이 계속 먹통이라 읽기는 프록시를 먼저 쓴다(실측 2초).
       프록시가 안 되면 웹앱으로. 쓰기(out/back)는 여전히 웹앱이다. */
    /* ⚡ 둘 다 동시에 보내 «먼저 온 것» 을 쓴다 — 웹앱·프록시가 번갈아 먹통이 됐다(14시 실측: 프록시도 60초+). */
    var p = SHEETQ.then(function () {
      return new Promise(function (res, rej) {
        var fails = 0, done = false;
        function ok(v) { if (!done) { done = true; res(v); } }
        function no() { if (++fails === 2 && !done) { done = true; rej(new Error('시트를 읽지 못했습니다')); } }
        tallyTabViaProxy(tab, startRow).then(ok, no);
        viaApi().then(ok, function (e) {
          // 🗓 탭이 없다는 답이면 다시 묻지 않고 바로 끝낸다 — 🌙 미리 잡기가 주말·휴일 탭마다 40초씩 기다렸다(2026-10-07)
          if (e && /찾을 수 없/.test(e.message || '')) { if (!done) { done = true; rej(e); } return; }
          viaApi().then(ok, no);                                         // 웹앱은 20초 끊고 한 번 더
        });
      });
    });
    SHEETQ = p.catch(function () {});
    return p;
  }

  function tallyTabViaProxy(tab, startRow) {
    var from = startRow || CFG.start;
    var sh = (tab === CFG.none) ? CFG.NC : 0;          // 재고 없음 탭은 시작 열만큼 밀린 자리
    var endCol = colLetter(sh + Math.max(14, CFG.P + 1, CFG.N + 1, CFG.A + 1));
    return sheetRead("'" + String(tab).replace(/'/g, "''") + "'!A" + from + ':' + endCol + '600').then(function (v) {
      var map = {}, lines = 0;
      v.forEach(function (row) {
        var prod = S(row[sh + CFG.P]);
        if (!prod) return;
        var nm = S(row[sh + CFG.N]), ad = S(row[sh + CFG.A]);
        if (!nm && !ad) return;
        if (prod === '상품명' || nm === '성함') return;
        lines++;
        var inRow = {};
        prod.split(' / ').forEach(function (part) {
          var t = noJeju(S(part));
          if (!t) return;
          var m = t.match(/^(.*?)\s*[xX×]\s*(\d+)\s*(?:[(（][^)）]*[)）]?\s*)*$/);
          var name = m ? S(m[1]) : t;
          var q = m ? parseInt(m[2], 10) : 1;
          if (!name) return;
          var k = nk(name);
          if (!map[k]) map[k] = { name: name, qty: 0, each: [] };
          map[k].qty += q;
          inRow[k] = (inRow[k] || 0) + q;
        });
        // 📦 주문 한 건씩의 개수 — 웹앱 tally 의 each 와 같은 자(재고없음 «올릴 수» 를 줄 단위로 셀 때 쓴다)
        for (var kk in inRow) map[kk].each.push(inRow[kk]);
      });
      return { map: map, lines: lines, tab: tab };
    });
  }
  /* 기준 날짜 — 칸에 적힌 값이 있으면 그것, 없으면 오늘. 칸은 사람이 고칠 수 있다. */
  function dayTab() {
    if (AF_DAYTAB) return AF_DAYTAB;          // 🌙 자동 밤 판 = 다음 영업일 탭(그 판 동안만)
    var e = document.getElementById('qtyb-day');
    var v = e ? String(e.value || '').replace(/[^0-9]/g, '') : '';
    return (v.length === 4) ? v : todayTab();
  }

  function todayTab() {
    var p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit' })
      .format(new Date()).split('/');
    return p[1] + p[0];                       // dd/mm → mmdd
  }

  /* ── 상품명 정규화 ────────────────────────────────────────────────
     수량 웹이 줄마다 박아 둔 data-k 가 "창고코드\t공백제거·대문자 상품명" 이다.
     우리 발주 상품명도 같은 자로 재야 맞는다.
     🔴 추측 매칭은 하지 않는다 — 한 글자라도 다르면 «못 찾음»으로 남겨 홍팀장이 본다.
        (상품명 완전일치 규칙. 창고명 접두어만 떼는 것이 유일한 예외) */
  /* 🏝 시트 상품명 앞 «(제주) » (12-21 홍팀장 「시트에도」) — 상품을 세고 비교할 땐 떼고 본다 */
  function noJeju(s) { return String(s == null ? '' : s).trim().replace(/^\(제주\)\s*/, ''); }
  function nk(s) {
    return String(s == null ? '' : s)
      .replace(/^\s*\[[^\]]*\]\s*/, '')        // [마스터/인천] 같은 머리표
      .replace(/^\s*\([^)]*\)\s*/, '')
      .replace(/ⓘ/g, '')
      .replace(/\s+/g, '')
      .toUpperCase();
  }
  /* ✂️ 수량 웹 줄 이름 꼬리말(🔒 수량최신화 전 · 품절 · 안 풀림)을 뗀다 (2026-11-10 — 📌 수동 잡기 칸에
        「동해 활 골뱅이 1kg 품절 안 풀림 x 85」 로 들어가 키가 «…1KG품절안풀림» 이 되어 수량 웹 줄을 영영 못 찾았다) */
  function dropTail(s) {
    return String(s == null ? '' : s).replace(/(?:\s*(?:🔒|수량최신화\s*전|품절|안\s*풀림))+\s*$/, '');
  }
  function num(t) {
    var m = String(t == null ? '' : t).replace(/,/g, '').match(/-?\d+/);
    return m ? parseInt(m[0], 10) : 0;
  }

  /* ── 한 줄(tr) 읽기 ──────────────────────────────────────────────
     🟢 칸마다 data-c 이름이 박혀 있다(2026-09-28 실측) — 번호로 세지 말고 이름으로 집는다.
        gubun · exp · wh · name · price · courier · ship · tax · total · sold ·
        remain · cut(발주마감) · sum(잡힘 전체) · ours(우리 잡음) · wait · mine(마찬 편집칸)
        번호로 세면 칸 하나 늘 때 값이 통째로 밀린다. */
  /* 🔴 수량 웹의 표만 집는다. 내 패널에도 표가 있어서 'tbody tr' 로 쓸면 내 줄이 섞인다
     (2026-09-28 첫 판에 섞여서 붙여넣기 숫자열이 3줄 밀렸다 — 그대로 붙였으면 다른 상품이 잡혔다). */
  function siteRows(root) {
    var out = [];
    [].forEach.call((root || document).querySelectorAll('tbody'), function (tb) {
      if (tb.closest && tb.closest('#' + PANEL_ID)) return;
      [].forEach.call(tb.children, function (tr) { if (tr.tagName === 'TR') out.push(tr); });
    });
    return out;
  }

  function cell(tr, c) { return tr.querySelector('[data-c="' + c + '"]'); }
  /* 🔴 칸 글자에서 <script>·<style> 은 뺀다 (2026-10-07 — 수량 웹이 창고 칸 안에 스크립트를 심어
     창고명이 「동해(function(){if(window.__whmc)…」 로 읽혀 대조가 통째로 틀어졌다). */
  function tx(e) {
    if (!e) return '';
    var s = e.textContent || '';
    var sc = e.querySelectorAll ? e.querySelectorAll('script,style,template') : [];
    for (var i = 0; i < sc.length; i++) { var t = sc[i].textContent || ''; if (t) s = s.split(t).join(''); }
    return s;
  }
  function ctext(tr, c) { var e = cell(tr, c); return e ? tx(e).trim() : ''; }

  function readRow(tr, whFallback) {
    var nmCell = cell(tr, 'name');
    if (!nmCell) return null;
    var k = tr.getAttribute('data-k') || '';
    var name = tx(nmCell).replace(/ⓘ/g, '').trim();
    var mineCell = cell(tr, 'mine');
    var leftRaw = ctext(tr, 'remain');
    var total = num(ctext(tr, 'total'));
    /* 🟢 잔여가 「넉넉」 — 수량을 안 잡고 써도 되는 상품이다 (홍팀장 2026-09-28).
       총수량이 0으로 보이지만 품절이 아니다 → 증량요청도, 대기도 걸 일이 없다.
       숫자가 아닌 표시는 전부 여기로 본다(잔여를 0으로 읽어 증량요청을 내던 오판을 막는다). */
    var free = !!leftRaw && !/\d/.test(leftRaw);
    return {
      k: k,
      key: k ? k.split('\t')[1] || nk(name) : nk(name),
      wh: ctext(tr, 'wh') || whFallback || '',
      kind: ctext(tr, 'gubun'),                 // 당일 / 상시
      name: name,
      price: num(ctext(tr, 'price')),
      total: total,
      sold: num(ctext(tr, 'sold')),
      left: num(leftRaw),
      leftRaw: leftRaw,
      dlRaw: ctext(tr, 'cut'),
      held: num(ctext(tr, 'sum')),
      ours: num(ctext(tr, 'ours')),
      waiting: num(ctext(tr, 'wait')),
      mine: num(mineCell ? tx(mineCell) : ''),
      // 🚚📦 카탈로그로 보낼 상품 정보 (2026-10-13) — 택배사·배송비 칸, 상품명 옆 「합배송 최대 N개」 태그(data-hb)
      courier: ctext(tr, 'courier'),
      shipRaw: ctext(tr, 'ship'),
      hb: (function () { var e = tr.querySelector('.tag.hb[data-hb]'); return e ? (parseInt(e.getAttribute('data-hb'), 10) || 0) : 0; })(),
      co: mineCell ? (mineCell.getAttribute('data-co') || '') : '',   // 우리 회사 이름(마찬) — 잡을 때 같이 보낸다
      editable: !!mineCell,
      free: free,
      // 총수량 0 인 줄은 오늘 못 파는 줄이다(수량 웹도 [한꺼번에]에서 건너뛴다) — 단 「넉넉」은 빼고.
      closed: total <= 0 && !free,
      /* 🚫 상품명에 창고가 「품절 안 풀림」 이라 적어 둔 줄 — 오늘은 안 나온다는 뜻이다.
         대기를 걸어 봐야 남이 풀 물건 자체가 없다 → 증량요청으로 빨리 찔러 보고, 거부되면 포기한다
         (홍팀장 2026-09-28 : 「안풀림 애들은 오늘 안나온다는 거거든, 증량 요청 올려서 빠르게
          확인해 보고 안되면 포기하는게 맞아」). */
      stuck: /안\s*풀림/.test(name),
      /* 🔒 잠긴 줄 — 상품명 옆에 「품절」·「안 풀림」·「수량최신화 전」 배지가 붙은 것.
         🔴 잔여가 31개 남아 있어도 «잡기가 열려 있지 않다» — 눌러도 안 잡힌다(2026-09-28 실측:
            자반고등어 10미 대, 총31·잔여31인데 우리 잡음 0, 대기만 15가 걸려 있었다).
            잔여를 믿고 «잡기» 로 판정하면 «잡았다» 고 해 놓고 하나도 안 잡힌다.
            → 잔여를 «없는 것» 으로 치고 대기를 건다 (홍팀장 : 「중요한 건 대기를 거는 거라고」). */
      locked: /품절|안\s*풀림|수량최신화/.test(name)
    };
  }

  /* ── 창고 칩 모으기 ──────────────────────────────────────────────
     전체 창고 탭은 200줄에서 끊긴다(2026-09-28 실측 : 1,778건 중 200줄만 렌더).
     창고별로는 안 끊긴다(단독(유) 291줄 확인) → 창고 칩을 하나씩 돌아 긁는다.
     🔴 창고 코드는 tab 파라미터다(경기28 · 단독(유)28 …). sec 은 당일/상시 구분이고
        sec=* 가 «전부»다 — 여기를 바꿔 잡으면 빈 표가 온다(첫 판에 한 번 틀렸다). */
  function chipsFrom(doc) {
    var out = [], seen = {};
    [].forEach.call(doc.querySelectorAll('a[href]'), function (a) {
      var u;
      try { u = new URL(a.getAttribute('href'), location.origin + useUrl()); } catch (e) { return; }
      if (u.pathname !== useUrl()) return;
      var tab = u.searchParams.get('tab');
      if (!tab || tab === '*' || seen[tab]) return;
      seen[tab] = 1;
      out.push({ tab: tab, label: (a.textContent || '').replace(/[\d,]+\s*$/, '').trim() });
    });
    return out;
  }
  /* 마이페이지에는 창고 칩이 없다 — 그럴 때는 수량 화면을 한 번 불러와 칩을 가져온다.
     (홍팀장이 마이페이지에서 부족분을 잡으려 할 때 「창고 칩을 못 찾음」 으로 멈추던 것) */
  function getChips() {
    var c = chipsFrom(document);
    if (c.length) return Promise.resolve(c);
    return fetch(useUrl(), { credentials: 'same-origin' })
      .then(function (r) { return r.text(); })
      .then(function (html) { return chipsFrom(new DOMParser().parseFromString(html, 'text/html')); })
      .catch(function () { return []; });
  }

  /* 창고 한 곳 긁기 — 같은 오리진이라 쿠키가 실려 간다(로그인 세션 그대로). */
  function fetchSec(tab) {
    var p = new URLSearchParams();
    p.set('tab', tab);
    p.set('sec', '*');
    // 🔴 useUrl() 이다 — location.pathname 을 쓰면 마이페이지에 tab 을 붙여 빈 표를 받는다(2026-09-28)
    return fetch(useUrl() + '?' + p.toString(), { credentials: 'same-origin' })
      .then(function (r) { return r.text(); })
      .then(function (html) {
        /* 🔴 로그인이 풀리면 창고 대신 «로그인 화면» 이 돌아온다 — 줄이 0개라 조용히 «상품 없음» 이 되고,
           대조가 전부 «못 찾음» 으로 나온다(2026-09-28 21:18 실측). 그 자리에서 알아채고 알린다. */
        if (/type="password"/.test(html)) throw new Error('LOGOUT');
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var rows = [];
        siteRows(doc).forEach(function (tr) {
          var o = readRow(tr, '');
          if (o && o.key) rows.push(o);
        });
        return rows;
      });
  }

  /* ── 마이페이지 — 증량요청 · 내가 건 대기 · 사다리 ─────────────────
     홍팀장 2026-09-28 : 「증량관리 · 사다리타기 · 내가 건 대기 를 전체적으로 다 보면 됨.
       갓성비 암게는 증량 요청했는데 까였고 대기까지 걸었잖아. 저게 몇 개라도 들어온다면 더 되겠지만
       오늘은 안 된다고 봐야겠지」
     → 부족분을 어떻게 메울지는 이 셋을 같이 봐야 정해진다. 이미 «거부» 맞은 것에 증량을 또 걸면 안 되고,
       이미 대기 걸어 둔 것에 대기를 또 걸 일도 없다. 둘 다 막힌 것이 「따로 구해야 할 수량」이다.
     🔴 이 표들엔 data-k · data-c 가 없다 — 머리글 이름으로 칸을 찾는다(번호로 세면 칸 하나 늘 때 밀린다). */
  var MORE = {}, WAIT = {}, OURS = {}, DRAW = {};
  var RECV = [];   // 🧹 오늘 받은 것 — 수락된 증량 · 대기로 받은 수 (겹친 것 정리가 쓴다)

  function colOf(th, re) {
    for (var i = 0; i < th.length; i++) if (re.test(th[i])) return i;
    return -1;
  }
  function fetchMy(v) {
    var p = new URLSearchParams();
    p.set('v', v);
    return fetch('my.php?' + p.toString(), { credentials: 'same-origin' })
      .then(function (r) { return r.text(); })
      .then(function (html) {
        var d = new DOMParser().parseFromString(html, 'text/html');
        /* 🔴 마이페이지에는 표가 여럿이다(알림 팝업 등). 머리글만 첫 표에서 읽고 줄은 전부 긁으면
           엉뚱한 표의 줄이 같은 칸 이름으로 해석된다 — 57개 상품·사용 0 이 그렇게 나왔다(2026-09-28).
           → «상품명 칸이 있는 표» 하나만 골라 그 표의 머리글과 그 표의 줄만 쓴다. */
        var tbl = null, th = [];
        [].forEach.call(d.querySelectorAll('table'), function (t) {
          if (tbl) return;
          var hs = [].map.call(t.querySelectorAll('thead th'), function (e) { return (e.textContent || '').trim(); });
          if (hs.length && colOf(hs, /상품명/) >= 0) { tbl = t; th = hs; }
        });
        var out = [];
        if (!tbl) return { th: [], rows: [] };
        siteRows(tbl).forEach(function (tr) {
          var c = [].map.call(tr.children, function (e) {
            /* 「사용」 칸은 <input> 이라 글자가 없다 — 적어 둔 값은 value 속성에 있다.
               이걸 안 보면 사용량이 전부 0 으로 읽혀 «잡고 안 썼다» 는 헛경고가 뜬다(2026-09-28). */
            var inp = e.querySelector && e.querySelector('input');
            if (inp) return (inp.getAttribute('value') || '').trim();
            return tx(e).replace(/\s+/g, ' ').trim();
          });
          if (!c.length) return;
          out.push({ th: th, c: c });
        });
        return { th: th, rows: out };
      })
      .catch(function () { return { th: [], rows: [] }; });
  }

  // 지금 수량 웹에 «기다리는 중» 으로 걸린 우리 대기 총량 (손으로 거는 칸의 처음 값)
  function waitNow(k) { var w = WAIT[k]; return (w && w.pend) ? w.qty : 0; }
  function loadMy() {
    MORE = {}; WAIT = {}; OURS = {}; DRAW = {}; RECV = [];
    return Promise.all([fetchMy('more'), fetchMy('wait'), fetchMy('ours'), fetchMy('draw')])
      .then(function (r) {
        var more = r[0], wait = r[1], ours = r[2], draw = r[3];
        /* 🗓 오늘 판정엔 오늘 기록만 (2026-10-12 홍팀장 「오늘이 12일인데 6일 거 보고 그랬다 하면 내가 뭐라고 하냐」).
              증량·대기·사다리 줄의 첫 시각(MM-DD HH:MM)이 오늘(서울)이거나, 어제 16시(마감) 뒤 «내일 몫» 으로 건 것만 쓴다.
              10/6 숫게 증량(수락)이 10/12 판정에 끼어 증량 +1 이 걸렸다. 시각을 못 읽는 줄은 버리지 않는다(모르면 예전처럼). */
        var kd = new Date(Date.now() + 9 * 3600e3), pad = function (n) { return (n < 10 ? '0' : '') + n; };
        var todayMD = pad(kd.getUTCMonth() + 1) + '-' + pad(kd.getUTCDate());
        var yd = new Date(kd.getTime() - 86400e3), yestMD = pad(yd.getUTCMonth() + 1) + '-' + pad(yd.getUTCDate());
        function isToday(x) {
          var m = String((x.c || []).join(' ')).match(/(\d{2}-\d{2})\s+(\d{1,2}):\d{2}/);
          if (!m) return true;
          return m[1] === todayMD || (m[1] === yestMD && parseInt(m[2], 10) >= 16);
        }
        more.rows = more.rows.filter(isToday);
        wait.rows = wait.rows.filter(isToday);
        draw.rows = draw.rows.filter(isToday);

        // 증량요청 — 「더 필요」 개수와 「상태」(거부 · 승인 · 빈값=답 기다림)
        var iN = colOf(more.th, /상품명/), iQ = colOf(more.th, /더 필요/), iS = more.th.length - 1,
            iA = colOf(more.th, /사유|답/), iW = colOf(more.th, /^창고/);
        /* 🔴 2026-10-12 숫게 : 상태 「수락」·「무름」 을 «답 기다리는 중» 으로 읽었다. 10/6 에 끝난 증량 1개가 아직 걸린 것으로 세져
              재고 없음 2개에 증량 +1 만 걸었다. → «기다리는 중»(또는 빈칸)만 걸린 것으로 보고, 수량(qty)도 그 줄만 더한다.
              대기(아래)와 같은 규칙이다. */
        more.rows.forEach(function (x) {
          var k = nk(x.c[iN]); if (!k) return;
          var st = S(x.c[iS]);
          var o = MORE[k] || { qty: 0, no: 0, ok: 0, pend: 0, done: 0, wh: '', ans: '' };
          o.wh = o.wh || (iW >= 0 ? x.c[iW] : '');
          if (/거부|반려|안 ?됨/.test(st)) o.no++;
          else if (/승인|수락|완료|늘림|받음/.test(st)) {
            o.ok++;
            /* 🧹 겹친 것 정리용 — 수락된 증량은 «받은 것» 이다. 「1 → 1 받음」 의 뒤 숫자 = 실제로 늘려 준 수,
                  답 시각 = 때 칸의 두 번째 시각(「10-26 15:40 답 10-26 15:58」). */
            var gotM = String(x.c[iQ] || '').match(/→\s*(\d+)/);
            var tm = String(x.c[0] || '').match(/\d{2}-\d{2}\s+\d{1,2}:\d{2}/g) || [];
            RECV.push({ kind: 'more', k: k, wh: o.wh || (iW >= 0 ? x.c[iW] : ''), name: x.c[iN],
                        qty: gotM ? parseInt(gotM[1], 10) : num(x.c[iQ]), t: tm[1] || tm[0] || '', t0: tm[0] || '' });
          }
          else if (/무름|취소|철회/.test(st)) o.done++;       // 우리가 거둬들인 것 — 걸린 게 아니다
          else { o.pend++; o.qty += num(x.c[iQ]); }        // 답을 아직 안 준 것 («기다리는 중» · 빈칸)
          if (iA >= 0 && !o.ans) o.ans = x.c[iA].slice(0, 60);
          MORE[k] = o;
        });

        // 내가 건 대기 — 「기다리는 수량」과 「받은 수량」
        var jN = colOf(wait.th, /상품명/), jQ = colOf(wait.th, /기다리는/), jG = colOf(wait.th, /받은/),
            jS = wait.th.length - 1;
        /* 🔴 2026-09-29 등갈비 : «기다리는 중» 줄의 수량만 센다. 끝난 대기(어제 것 등)까지 더하면
           걸어 둔 대기가 부풀어 «덮힘» 이 된다. «받은 수량» 도 부족분에서 빼지 않는다 — 받은 건 이미
           우리 잡음에 들어갔거나 어제 발주로 나간 것이다(등갈비: 어제 받은 2 를 빼서 4 필요가 2 로 줄었다). */
        wait.rows.forEach(function (x) {
          var k = nk(x.c[jN]); if (!k) return;
          var o = WAIT[k] || { qty: 0, got: 0, pend: 0, done: 0 };
          var live = /기다리는/.test(S(x.c[jS]));
          var tw = String(x.c[0] || '').match(/\d{2}-\d{2}\s+\d{1,2}:\d{2}/g) || [];   // [건 때, 바뀜]
          if (live) { o.qty += num(x.c[jQ]); o.pend++; o.at = o.at || tw[0] || ''; (o.ats = o.ats || []).push({ t: tw[0] || '', q: num(x.c[jQ]) }); } else o.done++;
          o.got += num(x.c[jG]);                          // '—' 은 0 으로 읽힌다 — 화면 안내용
          /* 🧹 대기로 받은 것 — 받은 수는 누적이라 정리 쪽이 «지난번보다 늘어난 만큼» 만 처리한다 */
          var jW = colOf(wait.th, /창고/);
          if (num(x.c[jG]) > 0) RECV.push({ kind: 'wait', k: k, wh: jW >= 0 ? x.c[jW] : '', name: x.c[jN],
                                            qty: num(x.c[jG]), t: tw[1] || tw[0] || '', t0: tw[0] || '' });
          WAIT[k] = o;
        });

        // 우리가 잡은 것 — 「사용」과 「안 쓴 것」. 2·3단계(실발주·안 쓴 것 감시)가 이걸 쓴다.
        var oN = colOf(ours.th, /상품명/), oG = colOf(ours.th, /잡은/), oU = colOf(ours.th, /^사용/),
            oL = colOf(ours.th, /안 쓴/), oW = colOf(ours.th, /^창고/);
        ours.rows.forEach(function (x) {
          var k = nk(x.c[oN]); if (!k) return;
          OURS[k] = {
            wh: oW >= 0 ? x.c[oW] : '',
            got: num(x.c[oG]),
            used: oU >= 0 ? num(x.c[oU]) : 0,
            unused: oL >= 0 ? num(x.c[oL]) : 0
          };
        });

        // 사다리 — 당첨 줄만 쓸모가 있다(참가 중은 결과가 없다)
        var dN = colOf(draw.th, /상품명/), dS = draw.th.length - 1;
        draw.rows.forEach(function (x) {
          var k = nk(x.c[dN]); if (!k) return;
          DRAW[k] = { state: S(x.c[dS]) };
        });
        setTimeout(dedupRun, 0);   // 🧹 받은 것이 있으면 겹친 반대쪽을 무른다 (뒤에서 — 판정은 기다리지 않는다)
      });
  }
  function S(v) { return String(v == null ? '' : v).trim(); }

  /* ── 마감시각 ───────────────────────────────────────────────────
     "연장마감 : 16시" · "오후마감 : 14시" → 16 / 14. 남은 시간은 한국시간으로 센다. */
  function dlHour(s) {
    var m = String(s || '').match(/(\d{1,2})\s*시/);
    return m ? parseInt(m[1], 10) : null;
  }
  function kstNow() {
    var p = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false
    }).format(new Date()).split(':');
    return parseInt(p[0], 10) + parseInt(p[1], 10) / 60;
  }
  function minsLeft(dl) {
    if (dl == null) return null;
    return Math.round((dl - kstNow()) * 60);
  }

  /* ── 필요수량 붙여넣기 읽기 ──────────────────────────────────────
     "상품명<탭>수량" 또는 "상품명 수량" 한 줄씩. 같은 상품이 여러 줄이면 더한다
     (발주가 업체별로 쪼개져 오므로 합산이 맞다). */
  function parseNeed(text) {
    var map = {}, bad = [];
    String(text || '').split(/\r?\n/).forEach(function (ln) {
      var s = ln.trim();
      if (!s) return;
      var parts = s.split('\t');
      var nm, q;
      if (parts.length >= 3) {
        /* 「창고 · 상품명 · 수량」 — 발주 도구의 [📋 창고까지] 가 이 꼴로 낸다.
           🔴 맨 앞을 상품명으로 잡으면 창고 이름을 찾게 되니 반드시 끝에서 두 번째를 쓴다. */
        nm = parts[parts.length - 2];
        q = num(parts[parts.length - 1]);
      } else if (parts.length === 2) {
        nm = parts[0];
        q = num(parts[1]);
      } else if (/[xX×]\s*\d+\s*(?:개|EA)?$/i.test(s)) {
        /* 「상품명 x 1」 — 카톡·발주서에서 그대로 긁어 온 꼴 (2026-10-06 수동 대조) */
        var mx = s.match(/^(.*?)\s*[xX×]\s*(\d+)\s*(?:개|EA)?$/i);
        nm = mx[1]; q = num(mx[2]);
      } else {
        var m = s.match(/^(.*?)[\s·|]+(\d+)\s*(?:개|EA)?$/i);
        if (!m) { bad.push(s); return; }
        nm = m[1]; q = num(m[2]);
      }
      if (!nm || !q) { bad.push(s); return; }
      nm = dropTail(nm) || nm;
      var k = nk(nm);
      map[k] = (map[k] || 0) + q;
      map['#raw:' + k] = nm.trim();
    });
    return { map: map, bad: bad };
  }

  /* ── 예외 상품 — 한 줄에서 여럿을 컨트롤한다 (홍팀장 2026-09-28) ──────
     ① 연어 : 2026-12-18 부터 아래 FAM(중량 바꿔 잡기)이 맡는다 — 연안도 중량마다 총수량이 따로 생겼다.
     ② 홍어 : 삭힘정도만 다른 「흑산도 전통 홍어 500g(고수/중수/초고수/초수)」 는 총수량이 0이고,
              실제 수량은 「흑산도 전통 홍어 500g」 한 줄이 쥔다. 개수 그대로 합친다(무게 아님).
              🔴 「흑산도 전통 홍어 600g」·「연안 대청홍어」 는 다른 상품이다. */
  var ALIAS = [
    { name: '홍어', to: '흑산도 전통 홍어 500g', weight: false,
      hit: function (s) { return /^흑산도\s*전통\s*홍어\s*500\s*g\s*[(（]/i.test(s); } }
  ];

  /* 이름에서 무게를 kg 으로 — 「500g」 0.5 · 「1kg」 1 · 「1.2kg」 1.2. 없으면 1개로 본다. */
  function kgOf(name) {
    var m = String(name).match(/(\d+(?:\.\d+)?)\s*(kg|g)\b/i);
    if (!m) return 1;
    var v = parseFloat(m[1]);
    return /kg/i.test(m[2]) ? v : v / 1000;
  }

  /* 필요수량 묶음에 예외를 먹인다. 반환 : {map, notes} — notes 는 화면에 뭘 합쳤는지 알리는 줄 */
  function foldAlias(map) {
    var notes = [];
    ALIAS.forEach(function (a) {
      var toKey = nk(a.to), from = [], sum = 0;
      Object.keys(map).forEach(function (k) {
        if (k.indexOf('#raw:') === 0) return;
        var raw = map['#raw:' + k] || k;
        if (!a.hit(raw)) return;
        if (k === toKey && !a.weight) return;              // 대표 줄 자신은 그대로 둔다
        from.push({ k: k, raw: raw, qty: map[k] });
        sum += a.weight ? kgOf(raw) * map[k] : map[k];
      });
      if (!from.length) return;
      var want = a.weight ? Math.ceil(sum) : sum;          // 무게는 오늘 전체를 한 번에 올린다
      from.forEach(function (f) { delete map[f.k]; delete map['#raw:' + f.k]; });
      map[toKey] = (map[toKey] || 0) + want;
      map['#raw:' + toKey] = a.to;
      notes.push('⚖️ ' + a.name + ' ' + from.length + '종'
        + (a.weight ? (' · ' + (Math.round(sum * 10) / 10) + 'kg') : (' · ' + sum + '개'))
        + ' → <b>' + esc(a.to) + ' ' + want + '개</b>로 합쳤습니다 ('
        + from.map(function (f) { return esc(f.raw) + '×' + f.qty; }).join(' · ') + ')');
    });
    return notes;
  }

  /* ── 🐟 연어 중량 바꿔 잡기 (2026-12-18 홍팀장 「500g 없어도 1kg 재고 있으면 잡고 올리기로 하지 않았냐 …
       항공직송 연안 두개 다 다른 중량 잡고 올리는걸로」) ─────────────────────────
     수량 웹이 중량마다 총수량을 따로 세운다(12-18 실측: 항공직송 500g 잔여 0·1kg 잔여 137, 연안 500g 0·1kg 69).
     → 자기 중량을 먼저 쓰고, 모자란 만큼만 같은 묶음의 다른 중량을 큰 것부터 잡는다(500g 3개 → 1kg 2개, 올림).
     · 항공직송 생연어 / 항공직송 뱃살 생연어 는 서로 안 섞는다. 필렛·스테이크·머리는 묶음 밖.
     · 연안은 예전(09-28)처럼 생연어·몸뱃살연어가 한 묶음 — 같은 부위부터 쓴다. pool = 총수량 없는 «넉넉·예외» 줄은
       «충분» 이 아니라 자기 수량이 없는 것이라, 못 채운 몫을 이 줄(중량 통합재고)에서 찾는다.
     🔴 계산은 famSpread 하나 — 대조(famPlan)·재고 없음 올리기·등록 직전 확인(afHoldPick)·수량 점검·카탈로그 재고가 다 이걸 쓴다. */
  var FAM = [
    { name: '항공직송 생연어', re: /^항공직송(생연어)[\d.]+(?:KG|G)$/ },
    { name: '항공직송 뱃살 생연어', re: /^항공직송(뱃살생연어)[\d.]+(?:KG|G)$/ },
    { name: '연안 연어', re: /^(?:이벤트)?연안(생연어|몸뱃살연어)(?:[\d.]+(?:KG|G))?$/, pool: '연안 몸뱃살연어 1kg' }
  ];
  var FAM_USED = {};                 // 이번 대조에서 묶음 줄마다 «이미 나간 몫»(다른 중량으로 대신 잡은 것까지) — judge 가 먼저 본다
  function famOf(k) { for (var i = 0; i < FAM.length; i++) if (FAM[i].re.test(k)) return FAM[i]; return null; }
  function famName(row) { return dropTail(String(row.name || '').replace(/\s*⚖.*$/, '')).trim(); }
  function famHeld(r) { return (r.stuck || (r.closed && r.left < 0)) ? 0 : (r.mine || 0); }           // 지금 잡아 둔 것
  function famLate(r) { var ml = minsLeft(dlHour(r.dlRaw)); return kstNow() < 16 && ml != null && ml < 0; }
  function famAll(r) { return famHeld(r) + ((r.locked || r.closed || !r.co || famLate(r)) ? 0 : Math.max(0, r.left)); }   // + 더 잡을 수 있는 것
  /* dem {상품키: 개수} 를 묶음 안에서 나눠 담는다. cap(row) = 그 줄이 감당할 개수.
     t = 줄마다 맡은 개수(못 채운 몫은 자기 줄에 남는다) · res = 묶음별 못 채운 kg · bor = [{k, n, by}] 대신 잡는 내역 */
  function famSpread(dem, cap, idx) {
    var out = { t: {}, res: {}, bor: [] };
    FAM.forEach(function (f) {
      var ks = Object.keys(idx).filter(function (k) { return f.re.test(k); });
      Object.keys(dem).forEach(function (k) { if (f.pool && ks.indexOf(k) < 0 && f.re.test(k)) ks.push(k); });
      out.res[f.name] = 0;
      if (!ks.some(function (k) { return dem[k] > 0; })) return;
      var room = {}, kind = {}, spare = 0;
      ks.forEach(function (k) {
        var r = idx[k], c = !r ? 0 : r.free ? (f.pool ? 0 : Infinity) : Math.max(0, cap(r));
        var own = Math.min(dem[k] || 0, c);
        out.t[k] = own; room[k] = c - own; kind[k] = k.match(f.re)[1];
      });
      var big = function (a, b) { return kgOf(b) - kgOf(a); };
      ks.slice().sort(big).forEach(function (k) {
        var over = (dem[k] || 0) - out.t[k], w = kgOf(k);
        if (over <= 0) return;
        var donors = ks.filter(function (d) { return d !== k && idx[d] && room[d] > 0 && !/^이벤트/.test(d); }).sort(function (a, b) {
          return ((kind[b] === kind[k]) - (kind[a] === kind[k])) || big(a, b);
        });
        /* 주문 한 개를 통째로 채울 수 있는 만큼만 빌린다 — 반쪽만 잡아 두고 못 나가는 일이 없게 */
        for (var q = over; q > 0; q--) {
          var left = q * w - spare, by = {};
          donors.forEach(function (d) {
            if (left <= 1e-9) return;
            var n = Math.min(room[d], Math.ceil(left / kgOf(d) - 1e-9));
            by[d] = n; left -= n * kgOf(d);
          });
          if (left > 1e-9) continue;
          Object.keys(by).forEach(function (d) { out.t[d] += by[d]; room[d] -= by[d]; });
          spare = Math.max(0, -left);
          out.bor.push({ k: k, n: q, by: by });
          over -= q;
          break;
        }
        if (over <= 0) return;
        out.res[f.name] += over * w;
        var pk = f.pool && nk(f.pool);
        if (pk && k !== pk && idx[pk] && (!idx[k] || idx[k].free)) out.t[pk] += Math.ceil(over * w - 1e-9);
        else out.t[k] += over;
      });
    });
    return out;
  }
  /* 대조 직전 — 필요수량(map)을 실제로 잡을 줄로 바꿔 놓는다. 이미 나간 것(done)도 같은 자로 나눈다. */
  function famPlan(map) {
    FAM_USED = {};
    var notes = [], done = {}, tot = {};
    var need = Object.keys(map).filter(function (k) { var f = famOf(k); return f && (f.pool || IDX[k]); });
    if (!need.length) return notes;
    var on = {}; need.forEach(function (k) { on[famOf(k).name] = 1; });
    var ks = {};
    [IDX, DONE_MAP, map].forEach(function (o) { Object.keys(o).forEach(function (k) { var f = famOf(k); if (f && on[f.name] && (f.pool || IDX[k])) ks[k] = 1; }); });
    Object.keys(ks).forEach(function (k) {
      var fx = outFix(k);
      done[k] = fx != null ? fx : DONE_MAP[k] != null ? DONE_MAP[k] : (DONE_OK ? 0 : ((OURS[k] && OURS[k].used) || 0));
      tot[k] = done[k] + (map[k] || 0);
    });
    var D = famSpread(done, famHeld, IDX).t, A = famSpread(tot, famAll, IDX), T = A.t;
    Object.keys(ks).forEach(function (k) {
      var n = Math.max(0, (T[k] || 0) - (D[k] || 0)), had = map[k] != null;
      FAM_USED[k] = D[k] || 0;
      if (!IDX[k] || (!had && !n)) { delete map[k]; delete map['#raw:' + k]; return; }
      map[k] = n;
      if (!had) map['#raw:' + k] = famName(IDX[k]);
    });
    A.bor.forEach(function (b) {
      notes.push('⚖️ <b>' + esc(IDX[b.k] ? famName(IDX[b.k]) : b.k) + ' ' + b.n + '개</b>는 자기 중량이 모자라 다른 중량으로 잡습니다 → '
        + Object.keys(b.by).map(function (d) { return esc(famName(IDX[d])) + ' ' + b.by[d] + '개'; }).join(' · ') + ' (오늘 나간 것 포함)');
    });
    return notes;
  }
  /* used(이미 쓴 것) 위에 want 를 얹어 몇 개까지 나갈 수 있나 — 얹은 만큼 used 에 더해 다음 상품이 또 세지 않게 한다 */
  function famTake(used, k, want, cap, idx, each) {
    var f = famOf(k), r0 = famSpread(used, cap, idx).res[f.name], q = want;
    function fits(n) { var d = {}; Object.keys(used).forEach(function (x) { d[x] = used[x]; }); d[k] = (d[k] || 0) + n; return famSpread(d, cap, idx).res[f.name] <= r0 + 1e-9; }
    while (q > 0 && !fits(q)) q--;
    if (each && each.length && q < want) { var rem = q, fit = 0; each.forEach(function (n) { if (n <= rem) { rem -= n; fit += n; } }); q = fit; }
    if (q > 0) used[k] = (used[k] || 0) + q;
    return q;
  }

  /* ── 판정 ───────────────────────────────────────────────────────── */
  function judge(row, need) {
    var mine = row.mine || 0;
    /* 🔴 «잡은 수량» 을 그대로 쓸 수 있는 몫으로 보면 안 된다 (2026-09-28 갑오징어) :
       ① 이미 «사용» 으로 적어 둔 몫은 다른 발주로 나갔다 → 빼야 한다.
       ② 품절 안 풀림이거나 총수량 0인데 잔여가 «음수» 인 줄은 창고에 물건이 없다.
          숫자만 30 잡혀 있을 뿐 실제로는 못 받는다 → 잡은 것을 0 으로 본다.
          (홍팀장 : 「초대왕 반건조 갑오징어 500g급 4개 있냐?」 — 없다. 재고 없음으로 빠져야 한다) */
    /* «이미 쓴 몫» 은 기준 날짜 시트에서 실제로 나간 수량을 먼저 본다 — 그게 정본이다.
       수량 웹 «사용» 칸은 사람이 손으로 적는 값이라 안 맞을 수 있어 보조로만 쓴다. */
    /* 🔴 날짜 시트를 읽었으면 거기 없는 상품은 0 개 나감이다 (2026-09-29 전어 90개).
       사용 칸으로 메우면, 잡으면서 적어 둔 사용 90 때문에 «이미 다 썼다» 가 되어 또 90 을 잡으려 든다. */
    var mineUsed = (DONE_MAP[row.key] != null)
      ? DONE_MAP[row.key]
      : (DONE_OK ? 0 : ((OURS[row.key] && OURS[row.key].used) || 0));
    if (FAM_USED[row.key] != null) mineUsed = FAM_USED[row.key];   // 🐟 연어 묶음 — 다른 중량으로 나간 몫까지 센 값
    else if (outFix(row.key) != null) mineUsed = outFix(row.key);   // ✏️ 나감 손보정(수량 점검에서 저장)이 있으면 그 값
    var ghost = row.stuck || (row.closed && row.left < 0);
    var avail = ghost ? 0 : Math.max(0, mine - mineUsed);
    var short = need - avail;
    var r = { row: row, need: need, mine: mine, used: mineUsed, avail: avail, ghost: ghost,
              set: 0, wait: 0, more: 0, over: 0, act: 'ok', why: '' };

    /* 「넉넉」 — 수량을 안 잡고 써도 되는 상품. 손댈 일이 없다. */
    if (row.free) {
      r.act = 'free';
      r.why = '넉넉 — 수량 안 잡고 써도 되는 상품';
      return r;
    }

    if (short <= 0) {
      r.over = avail - need;          // 남는 몫은 «쓸 수 있는 것» 기준으로 센다(이미 쓴 몫 제외)
      // 마감이 가까운데 잡아만 두고 안 나간 몫 → 풀어야 한다
      var ml = minsLeft(dlHour(row.dlRaw));
      if (r.over > 0 && ml != null && ml <= 60) {
        r.act = 'release';
        r.why = '마감 ' + ml + '분 전 · 안 나간 몫 ' + r.over + '개';
      } else if (r.over > 0) {
        r.act = 'over';
        r.why = '여유 ' + r.over + '개';
      } else {
        r.why = '딱 맞음';
      }
      return r;
    }

    /* ⏰ 그 상품 발주마감이 지났다(16시 전) → 잔여가 있어도 잡지 않고 «재고 없음» 으로 (2026-09-29 홍팀장 :
         「동물복지 난각 2번 유정란 40구는 10시 마감 상품이잖아, 이런 건 그냥 재고 없음으로 넘기고
          마감시간 걸렸다고 해줘」).
       🔴 2026-11-04 과메기 10쪽 간편야채세트 : 14시 마감 -11분인데 잔여 188 이라 «잡기» 로 나왔다.
          이 판정이 «잔여로 해결» 뒤에 있어서, 잔여가 모자란 줄만 걸렸다 → 잔여를 보기 전으로 옮겼다.
       이미 잡아 둔 몫으로 채워지는 줄은 위에서 끝나므로 내리지 않는다. 16시가 넘으면 아래 규칙이 그대로 산다. */
    var mlLate = minsLeft(dlHour(row.dlRaw));
    if (kstNow() < 16 && mlLate != null && mlLate < 0) {
      r.rest = short; r.hole = short;
      r.act = 'late';
      r.why = '잔여 ' + row.left + '개' + altText(row) + ' · ⏰ 발주마감(' + dlHour(row.dlRaw) + '시) 지남 — 오늘 못 나감, 재고 없음으로';
      return r;
    }

    /* 🔴 잔여는 음수로 나올 수 있다 — 총수량보다 많이 잡힌 줄(품절 안 풀림 등)에서 -30 을 봤다.
       그대로 Math.min 에 넣으면 «-30개 잡기» 가 나온다. 0 으로 바닥을 깐다. */
    /* ⚠️ 위의 avail(우리가 쓸 수 있는 몫)과 다른 것 — 창고 잔여다.
       🔒 잠긴 줄은 잔여가 남아 있어도 잡기가 안 열려 있다 → 0 으로 보고 대기로 돌린다. */
    var leftAvail = row.locked ? 0 : Math.max(0, row.left);
    var canSet = Math.min(short, leftAvail);
    if (canSet > 0) r.set = canSet;
    var rest = short - canSet;                 // 잔여로 못 채우는 몫
    if (rest <= 0) {
      r.act = 'set';
      r.why = '잔여 ' + row.left + '개 안에서 해결';
      return r;
    }

    /* 부족분을 어떻게 메우나 — 증량요청·대기 현황을 먼저 본다(홍팀장 2026-09-28).
       🔴 이미 «거부» 맞은 것에 증량을 또 걸지 않는다. 이미 걸어 둔 대기도 또 걸지 않는다.
          둘 다 막혔으면 그 수량은 «따로 구해야 할 것»이다 — 그게 오늘 못 파는 몫이다. */
    var mo = MORE[row.key], wa = WAIT[row.key], dr = DRAW[row.key];
    /* 🔴 걸어 둔 대기·증량은 «이미 재고 없음에 내려가 있는 주문» 몫이 먼저다 (2026-09-29 홍팀장 알도루묵).
       「3개 기다리는 중에 2개가 더 들어왔으면 대기를 5개로 늘려야지」 — 예전엔 걸어 둔 3개로
       새 2개를 «덮힘» 처리했다. 그 3개는 재고 없음 탭의 주문 3개를 위해 건 것이다.
       → 걸어 둔 수에서 재고 없음 탭 수량을 빼고 남는 것만 지금 발주에 쓴다. */
    var parked = NONE_MAP[row.key] || 0;
    function freeOf(have) { return Math.max(0, have - parked); }
    var got = wa ? wa.got : 0;                 // 대기로 받은 것 — 안내용(부족분에서 빼지 않는다, loadMy 참고)
    var hole = rest;                           // 아직 못 메운 몫
    r.rest = rest;
    r.hole = hole;
    /* 총수량 0 인 줄(오늘 안 올라온 상품)도 여기로 온다 — 증량요청·대기 현황을 봐야 하기 때문이다.
       예전에는 이 줄을 먼저 잘라 증량요청으로 보냈다가, 이미 «거부» 맞은 갑오징어를 또 증량으로 냈다. */
    var base = (row.locked && row.left > 0)
      ? ('🔒 잠긴 줄 — 잔여 ' + row.left + '개가 남아 있어도 잡기가 안 열려 있습니다')
      : (ghost
          ? ('창고에 물건이 없는 줄 — 잡아 둔 ' + mine + '개는 못 받습니다'
             + (row.left < 0 ? ' (총수량 0 · 잔여 ' + row.left + ')' : '') )
          : (row.closed
              ? ('총수량 0 — 오늘 안 올라온 상품' + (row.left < 0 ? ' (잔여 ' + row.left + ')' : ''))
              : ('잔여 ' + row.left + '개로 ' + rest + '개 부족')));
    base += altText(row);   // ↪ 같은 품목·규격에 잔여 있고 공급가 같거나 싼 줄이 있으면 알려 준다

    /* ⏰ 마감이 지났으면 무조건 «대기» 다 (홍팀장 2026-09-28 22시) :
         「수량은 오전 9시 전후해서 풀린다. 지금 저녁 10시잖아.
          16시 이후에 못 나간 거 포함해서 수량 구합니다 할 때는 이거 다 대기로 올려」
       ─ 오늘 장이 끝난 뒤의 증량요청은 관리팀이 받을 일이 없다. 대기를 걸어 두면 내일 아침 풀릴 때 받는다.
       ─ 「품절 안 풀림」·「아직 안 열림」 도 마감 뒤에는 똑같이 대기다.
       ─ 기준은 한국 시간. 그 상품 마감시각이 지났거나, 16시를 넘겼으면 마감 뒤로 본다.
       🔴 수량 웹이 대기를 못 받는 때가 있을 수 있다 — 그때는 실행이 서버 메시지를 그대로 보여 준다. */
    var ml0 = minsLeft(dlHour(row.dlRaw));
    if (kstNow() >= 16 || (ml0 != null && ml0 < 0)) {
      var hadW = (wa && wa.pend) ? freeOf(wa.qty) : 0;
      var addW0 = Math.max(0, hole - hadW);
      if (!addW0) {
        r.act = 'waitP';
        r.why = base + ' · 마감 뒤 — 이미 대기 ' + wa.qty + '개 걸어 둠' + (parked ? parkedTxt(parked) : '');
      } else {
        r.wait = addW0; r.haveW = (wa && wa.pend) ? wa.qty : 0;   // 실행 때 비교용 = 수량 웹에 걸린 실제 개수
        r.act = r.set ? 'set+wait' : 'wait';
        r.why = base + ' · 마감(' + (dlHour(row.dlRaw) || 16) + '시) 뒤라 내일 몫으로 대기'
          + (hadW ? (' · 걸어 둔 ' + hadW + '개 빼고 ' + addW0 + '개 추가') : '')
          + (parked && wa && wa.pend ? parkedTxt(parked) : '');
      }
      return r;
    }

    /* ⏰ 「품절 안 풀림」 인데 이미 풀릴 시간(10시)이 지났다 → 대기가 아니라 «증량요청» (2026-09-29 홍팀장 급냉 갑오징어) :
         「지금 10시 52분이잖아. 이미 열릴 건 다 열린 상황인데 이건 오히려 증량 요청 빨리 해서
          나오면 받고 안 나오면 그냥 포기 해야지」
       ─ 10시 전엔 아직 열릴 수 있으니 예전처럼 대기(잠긴 줄 규칙).
       ─ 증량이 거부됐으면 포기(🎯 구해야 → 업체에 없다고 안내). 걸어 둔 대기는 세지 않는다. */
    /* 🔴 단, 잔여가 남아 있는 줄은 증량요청을 걸 수 없다 — 수량 웹 규칙(「잔여가 남아 있으면 증량요청을 못 건다」,
          서버 morelib.php 도 거절). 2026-09-29 급냉 갑오징어 1kg : 총 50 · 잔여 50 인데 「품절 안 풀림」 이라
          잡기도 안 열리고 증량도 거절됐다. 이런 줄은 아래 잠긴 줄 규칙(대기)으로 간다. */
    /* 🔴 2026-11-12 홍팀장 (동해 활 골뱅이 1kg) : 「증량 안 됐으면 대기라도 걸어야지, 이러면 우선순위 또 밀리잖아」
          13:40 에 건 대기 26(9 받음)을 15:27 에 무르고 증량 17 로 «옮겼다»(10-26 fromWait) → 증량은 거부, 대기는 줄 맨 뒤로.
          → 대기는 절대 무르지 않는다. 증량은 대기 «위에 더» 건다. 둘 다 받으면 dedupRun 이 남은 쪽을 무른다.
          대기는 언제나 모자란 몫(hole)만큼 걸려 있어야 한다 — 증량이 걸려 있든 거부됐든. */
    var wFreeS = (wa && wa.pend) ? freeOf(wa.qty) : 0;
    var addWS = Math.max(0, hole - wFreeS);
    if (row.stuck && kstNow() >= OPEN_HOUR && !(row.left > 0)) {
      var mFree = (mo && mo.pend) ? freeOf(mo.qty) : 0;
      if (mo && mo.no && !mo.pend) {
        if (addWS) {
          r.wait = addWS; r.haveW = (wa && wa.pend) ? wa.qty : 0; r.act = 'wait';
          r.why = base + ' · ' + OPEN_HOUR + '시 지나도 안 풀림 · 증량 거부됨 → 대기라도 걸어 둠(줄 순서 지키기)'
            + (wFreeS ? (' · 걸어 둔 ' + wFreeS + '개 빼고 ' + addWS + '개 추가') : '') + (mo.ans ? ' 「' + mo.ans + '」' : '');
        } else {
          r.hunt = hole; r.act = 'hunt';
          r.why = base + ' · ' + OPEN_HOUR + '시 지나도 안 풀림 · 증량 거부 + 대기 ' + wa.qty + '개 걸어 둠(아직 못 받음)' + (mo.ans ? ' 「' + mo.ans + '」' : '');
        }
      } else if (mFree >= hole) {
        if (addWS) {
          r.wait = addWS; r.haveW = (wa && wa.pend) ? wa.qty : 0; r.act = 'wait';
          r.why = base + ' · 증량 ' + mo.qty + '개 답 기다림 · 대기도 같이 걸어 둠(줄 순서 지키기)';
        } else {
          r.act = 'moreP';
          r.why = base + ' · ' + OPEN_HOUR + '시 지나도 안 풀림 · 증량 ' + mo.qty + '개 · 대기 ' + wa.qty + '개 걸어 두고 답 기다림';
        }
      } else {
        r.more = hole - mFree; r.haveM = (mo && mo.pend) ? mo.qty : 0;
        if (addWS) { r.wait = addWS; r.haveW = (wa && wa.pend) ? wa.qty : 0; }
        r.act = 'more';
        r.why = base + ' · ' + OPEN_HOUR + '시 지나도 안 풀림 → 증량요청으로 빨리 확인 + 대기도 유지'
          + (mFree ? (' · 걸어 둔 증량 ' + mFree + '개 빼고 ' + r.more + '개 추가') : '')
          + (addWS ? (' · 대기 ' + addWS + '개 추가') : '');
      }
      return r;
    }

    if (mo && mo.no && !mo.pend && wa && wa.pend && addWS && !row.stuck) {
      // 증량은 까였고 대기가 모자라게 걸려 있다 → 모자란 만큼 대기 추가(11-12)
      r.wait = addWS; r.haveW = wa.qty; r.act = r.set ? 'set+wait' : 'wait';
      r.why = base + ' · 증량 거부됨 → 걸어 둔 대기 ' + wFreeS + '개 빼고 ' + addWS + '개 추가';
    } else if (mo && mo.no && wa && wa.pend) {
      // 갓성비 암게 꼴 — 증량은 까였고 대기는 걸어 뒀지만 아직 못 받았다
      r.hunt = hole;
      r.act = 'hunt';
      r.why = base + ' · 증량 거부 + 대기 ' + wa.qty + '개 걸어 둠(아직 못 받음)'
        + (mo.ans ? ' · 「' + mo.ans + '」' : '');
    } else if (mo && mo.no) {
      /* 증량은 막혔다 → 소량이면 대기로 돌린다. 다만 «안 풀림» 줄은 대기가 무의미하다
         (남이 풀 물건 자체가 없다) → 바로 포기하고 따로 구한다. */
      /* 🔁 거부되면 개수와 상관없이 대기 (2026-10-14 홍팀장) — 예전엔 5개 넘으면 바로 포기(🎯 구해야)였다.
         대기까지 걸고도 못 받으면 위 분기(증량 거부 + 대기 걸어 둠)에서 구해야로 간다. */
      if (!row.stuck) { r.wait = hole; r.act = r.set ? 'set+wait' : 'wait'; r.why = base + ' · 증량 거부됨 → 대기로'; }
      else {
        r.hunt = hole; r.act = 'hunt';
        r.why = base + ' · 증량 거부됨' + (row.stuck ? ' · 오늘 안 나오는 줄' : '') + (mo.ans ? ' 「' + mo.ans + '」' : '');
      }
    } else if (mo && mo.pend && freeOf(mo.qty) >= hole && !(addWS && !row.stuck)) {
      // 걸어 둔 증량요청이 지금 부족분을 이미 덮고, 대기도 덮였다(또는 대기 무의미한 안 풀림 줄) → 그대로 기다린다
      r.act = 'moreP';
      r.why = base + ' · 증량 ' + mo.qty + '개 요청해 두고 답 기다림';
    } else if ((mo && mo.pend) || (wa && wa.pend)) {
      /* 이미 걸어 둔 대기·증량이 있는데 발주가 «더» 들어왔다 → 차액만큼만 «추가» 로 건다
         (홍팀장 2026-09-28 : 「처음에 10개가 필요했는데 12개로 늘어났으면
          대기 2개 추가하고 증량 2개를 추가하는 형태로」).
         🔴 걸어 둔 것을 무시하고 새로 부족분 전체를 거는 것도, 걸려 있다고 아무것도 안 하는 것도 틀렸다. */
      var haveW = (wa && wa.pend) ? freeOf(wa.qty) : 0;
      var haveM = (mo && mo.pend) ? freeOf(mo.qty) : 0;
      // 🔴 11-12 : 증량만 걸려 있어도 대기는 모자란 몫만큼 같이 건다(줄 순서 지키기) — 안 풀림 줄만 예외
      var addW = ((wa && wa.pend) || !row.stuck) ? Math.max(0, hole - haveW) : 0;
      var addM = (mo && mo.pend) ? Math.max(0, hole - haveM) : 0;
      if (!addW && !addM) {
        r.act = (haveM ? 'moreP' : 'waitP');
        r.why = base + ' · 이미 걸어 둔 것으로 덮힘(대기 ' + haveW + ' · 증량 ' + haveM + ')' + (parked ? parkedTxt(parked) : '');
      } else {
        r.wait = addW; r.more = addM;
        /* 실행할 때 «그 사이 남이 더 걸었나» 를 보려고 들고 간다 — 🔴 이건 수량 웹에 걸린 «실제» 개수다.
           재고 없음 몫을 뺀 값을 넘기면 실행이 «그 사이 늘었다» 로 오판해 추가분을 깎는다. */
        r.haveW = (wa && wa.pend) ? wa.qty : 0; r.haveM = (mo && mo.pend) ? mo.qty : 0;
        r.act = addM ? (addW ? 'set+more' : (r.set ? 'set+more' : 'more')) : (r.set ? 'set+wait' : 'wait');
        r.why = base + ' · 걸어 둔 것(대기 ' + r.haveW + ' · 증량 ' + r.haveM + ')'
          + (parked ? parkedTxt(parked) : '') + '보다 늘어 '
          + (addW ? ('대기 ' + addW + '개') : '') + (addW && addM ? ' · ' : '') + (addM ? ('증량 ' + addM + '개') : '') + ' 추가';
      }
    } else if (row.locked) {
      /* 🔒 잠긴 줄(품절·안 풀림·수량최신화 전) — 잔여가 있든 없든 잡기가 안 열려 있다.
         🔴 여기서 할 일은 «대기를 거는 것» 이다 (홍팀장 2026-09-28 : 「없는 걸로 치고
            내가 대기 걸라고 했잖아, 중요한 건 대기를 거는 거라고」).
            증량요청으로 보내던 것을 대기로 바꿨다 — 열리는 순간 줄 서 있어야 받는다.
         이미 걸어 둔 대기가 있으면 차액만 추가한다. */
      var hadL = (wa && wa.pend) ? freeOf(wa.qty) : 0;
      var addL = Math.max(0, hole - hadL);
      if (!addL) {
        r.act = 'waitP';
        r.why = base + ' · 이미 대기 ' + wa.qty + '개 걸어 둠' + (parked ? parkedTxt(parked) : '');
      } else {
        r.wait = addL; r.haveW = (wa && wa.pend) ? wa.qty : 0;
        r.act = r.set ? 'set+wait' : 'wait';
        r.why = base + ' · 열릴 때 받게 대기'
          + (hadL ? (' · 걸어 둔 ' + hadL + '개 빼고 ' + addL + '개 추가') : '')
          + (parked && wa && wa.pend ? parkedTxt(parked) : '');
      }
    } else if (wa && wa.pend) {
      r.act = 'waitP';
      r.why = base + ' · 대기 ' + wa.qty + '개 걸어 둠' + (got ? (' · ' + got + '개 받음') : '');
    } else if (dr && /당첨/.test(dr.state)) {
      r.act = 'waitP';
      r.why = base + ' · 사다리 당첨 — 들어온 수량 확인';
    } else if (row.closed && !row.stuck) {
      /* 총수량이 0인데 「품절 안 풀림」 표시도 없다 = «아직 안 열린 상품» 이다.
         내일 열릴 것이라 관리팀에 증량을 요청할 일이 아니다 — 열리면 받게 대기를 걸어 둔다.
         (홍팀장 2026-09-28 : 「아직 오픈 안 된 애들은 내일 열리는 건데 … 증량으로 가지 말고
          대기로 들어가자, 대기 걸어두는 패턴으로 고정해」)
         🔴 「품절 안 풀림」 은 오늘 안 나온다는 뜻이라 그대로 증량요청이다(위 분기). */
      r.wait = hole;
      r.act = r.set ? 'set+wait' : 'wait';
      r.why = base + ' · 아직 안 열린 상품 — 열리면 받게 대기';
    } else {
      /* 대기를 걸까, 증량요청을 할까 (홍팀장 2026-09-28 예시로 확정) :
           「A가 10개 나왔는데 누가 9개를 썼다. 1개 잡고 5개를 대기 거는 건 미련한 거잖아.
            이런 건 빨리 증량요청을 해보고 안 되면 없다고 업체에 안내를 해야지」
         ─ 대기는 «남이 잡아 둔 것을 풀 때» 받는 것이다. 이미 다 팔려 나간 상품은 풀 사람이 없다.
         ─ 그러니 개수가 아니라 «총수량에서 못 채운 몫이 차지하는 비중» 으로 가른다.
           10개 중 5개 부족(50%)은 대기로 못 메운다 → 증량요청.
           50개 중 2개 부족(4%)은 누가 조금만 풀어도 받는다 → 대기.
         ─ 총수량을 모르면(0) 대기가 의미 없으니 증량요청. */
      var share = row.total > 0 ? (hole / row.total) : 1;
      var smallEnough = (hole <= WAIT_MAX) && (share <= WAIT_SHARE);
      if (isSumae(row)) {
        r.wait = hole; r.act = r.set ? 'set+wait' : 'wait';
        r.why = base + ' · 🐟 아침 수매 상품 — 증량보다 대기(남긴 것에서 받기)';
      } else if (smallEnough) {
        r.wait = hole; r.act = r.set ? 'set+wait' : 'wait';
        r.why = base + ' · 총 ' + row.total + '개 중 ' + hole + '개라 누가 풀면 받을 만함';
      } else {
        r.more = hole; r.act = r.set ? 'set+more' : 'more';
        r.wait = hole;   // 🔴 11-12 : 증량이 거부돼도 줄 앞자리는 남게 대기도 같이 건다(둘 다 받으면 dedupRun 이 무름)
        r.why = base + (row.total > 0
          ? (' · 총 ' + row.total + '개 중 ' + hole + '개(' + Math.round(share * 100) + '%) — 증량요청 + 대기도 같이')
          : ' · 총수량을 몰라 증량요청 + 대기도 같이');
      }
    }
    return r;
  }

  /* ══ 실제로 잡기·대기·증량요청 ═══════════════════════════════════════
     홍팀장 2026-09-28 : 「안 잡아 놨으니까 수량에서 찾아서 니가 잡아 줘야지, 필요하면 구하고」
                        「증량요청이 어디 있는데, 전혀 안 되어 있잖아」
     → 판정만 내고 손 떼면 안 된다. 판정대로 수량 웹에 실제로 건다.
     🔴 요청 형식은 수량 웹이 쓰는 그대로다(2026-09-28 페이지 코드에서 확인) :
        POST /qty/  ·  FormData
          잡기   do=set   · tab · nkey · co · val(잡을 총량) · name(상품명) · how=pop
          대기   do=wait  · tab · nkey · co · qty(기다릴 개수)
          증량   do=more  · tab · nkey · co · qty(더 필요한 개수) · why(사유)
          사용   do=used  · tab · nkey · co · val
     ⚠️ val 은 «더할 값»이 아니라 «그 칸의 총량»이다 — 이미 잡은 것에 더해 보내야 한다.
        (여우 칸에 덮어쓰기로 9+5=14 를 4 로 엎은 사고가 있었다) */
  var WHY_DEFAULT = '실제 발주 들어온 수량입니다.';

  /* 수량 웹의 밑동 주소 — /qty/my.php 든 /qty/notice.php 든 «/qty/» 로 맞춘다.
     잡기·사용·대기·증량은 전부 이 주소로 POST 한다(마이페이지가 아니다 — 2026-09-28 실측). */
  function useUrl() { return location.pathname.replace(/[^/]*$/, ''); }

  function qpost(fields) {
    var fd = new FormData();
    Object.keys(fields).forEach(function (k) { fd.append(k, String(fields[k])); });
    return fetch(useUrl(), { method: 'POST', body: fd, credentials: 'same-origin' })
      .then(function (r) { return r.text(); })
      .then(function (t) {
        if (fields.do !== 'row') SCAN_CACHE = {};     // 12-14 수량을 건 뒤엔 긁어 둔 창고를 버린다(아래 실행 끝 주석)
        var j = null;
        try { j = JSON.parse(t); } catch (e) {}
        if (j && j.ok === false) throw new Error(j.msg || j.error || '서버가 거절했습니다');
        return j || {};
      });
  }
  /* 🚫 「재고 없음으로 이동」 직전에 못 채운 줄을 다시 읽는다 (2026-11-04 홍팀장 연안 활 숫게 x3).
     대조 때 잔여 0 이라 대기를 걸었고 13:51 에 그 대기로 3개를 받았는데, 판의 hole(3)은 대조 때 값 그대로라 주문이 내려갔다.
     → 그 사이 받은 몫(mine)·생긴 잔여(left)만큼 hole 을 줄인다. 0 이 되면 내리지 않는다.
     🔴 못 읽은 줄은 대조 때 값으로 두고 확인창에 알린다. 마감 지남(late)·물건 없는 줄(ghost)은 받은 몫·잔여로 살리지 않는다. */
  function recheckHoles(holes) {
    var res = { list: [], saved: [], unread: [] };
    return holes.reduce(function (p, x) {
      return p.then(function () {
        if (x.act === 'late' || x.ghost) { res.list.push({ x: x, qty: x.hole }); return; }
        return freshRow(x.row).then(function (f) {
          var avail = Math.max(0, f.mine - (x.used || 0));
          var left = x.row.locked ? 0 : f.left;
          var hole = Math.min(x.hole, Math.max(0, x.need - avail - left));
          if (hole > 0) res.list.push({ x: x, qty: hole });
          if (hole < x.hole) res.saved.push({ name: x.raw || x.row.name, from: x.hole, to: hole, mine: f.mine, left: left });
        }, function () {
          res.list.push({ x: x, qty: x.hole });
          res.unread.push(x.raw || x.row.name);
        });
      });
    }, Promise.resolve()).then(function () { return res; });
  }

  /* 🔎 실행 직전에 그 줄을 다시 읽는다 — 중복으로 잡거나 두 번 거는 것을 막는 장치.
     do=row 가 그 줄의 «지금» 상태를 준다 : cos(회사별 잡은 값) · waits(대기) · mores(답 안 온 증량요청).
     ⚠️ 긁은 때와 누르는 때 사이에 값이 바뀔 수 있다 — 홍팀장이 손으로 잡았거나, 다른 회사가 가져갔거나.
        그때 옛 숫자로 덮어쓰면 남이 잡은 걸 깎거나 우리 것을 두 번 잡는다. */
  function freshRow(row) {
    return qpost({ do: 'row', tab: whTab(row), nkey: row.key }).then(function (j) {
      var mine = 0, wq = 0, mq = 0, wl = [], ml = [], ahead = 0, aheadN = 0, meSeen = false, can = false;
      (j.cos || []).forEach(function (c) { if (c.me == 1 || c.co === row.co) { mine = num(c.val); can = c.can == 1; } });
      /* 대기 줄 순서 = 수량 웹이 주는 순서. 우리 첫 대기 앞에 선 남의 대기 수량·건수 (2026-11-18 호래기 6번째) */
      (j.waits || []).forEach(function (w) {
        if (w.mine == 1 || w.co === row.co) { wq += num(w.qty); wl.push(w); meSeen = true; }
        else if (!meSeen) { ahead += num(w.qty); aheadN++; }
      });
      (j.mores || []).forEach(function (m) { if (m.mine == 1 || m.co === row.co) { mq += (num(m.qty) || 1); ml.push(m); } });
      var used = (j.used && row.co && j.used[row.co] != null) ? num(j.used[row.co]) : 0;
      wl.forEach(function (w) { w._all = wq; }); ml.forEach(function (m) { m._all = mq; });   // 무르기 때 «전부냐 일부냐» 를 우리 합계로 가른다(unN)
      /* waitList·moreList = 내 대기·증량 «건» 들 — 무르기(unwait·unmore)는 건 번호(srl)로 한다 */
      return { mine: mine, left: Math.max(0, num(j.remain)), wait: wq, more: mq, used: used, waitList: wl, moreList: ml,
               total: num(j.total), ahead: ahead, aheadN: aheadN,
               /* 🔒 잡기 열림 = 우리 칸 can:1 + held 아님 (11-18 실측: 품절 안 풀림 멍게 = held 1·can 0·잔여 30 / 열린 생굴 = can 1) */
               open: can && j.held != 1 };
    });
  }

  /* 잡기 — «그 칸의 총량»을 보낸다. 목표는 필요수량, 다만 잔여를 넘을 수는 없다.
     이미 목표만큼 잡혀 있으면 아무것도 보내지 않는다(두 번 눌러도 안전). */
  function actSet(x) {
    return freshRow(x.row).then(function (f) {
      /* 🔴 목표 = 이미 나간 것(x.used) + 이번 필요 (2026-09-29 알도루묵 : 잡음 5 · 이미 나감 5 · 추가 필요 4 → 9).
            예전엔 필요수량만 목표로 잡아서 «이미 5개 잡혀 있음» 으로 건너뛰었다 — 화면엔 잡기 9 라고 해 놓고. */
      var goal = Math.min((x.used || 0) + x.need, f.mine + f.left);
      if (goal <= f.mine) return { skip: '이미 ' + f.mine + '개 잡혀 있음' };
      return qpost({ do: 'set', tab: whTab(x.row), nkey: x.row.key, co: x.row.co,
                     val: goal, name: x.row.name, how: 'pop' })
        .then(function () { return { done: goal, was: f.mine }; });
    });
  }
  /* 사용 — 잡았으면 «쓴 수량»도 같이 적어 둔다 (홍팀장 2026-09-28 :
     「잡고 썼으면 쓴 수량으로 되어 있어야지, 여기 수량 파악 안 해 놓으면 잡고 안 썼다고 경고 뜰 거 아녀」).
     잡은 것보다 많이 쓸 수는 없으니 min(필요수량, 지금 잡은 것). 이미 그 값이면 안 보낸다. */
  function actUsed(x) {
    return freshRow(x.row).then(function (f) {
      /* 🔴 사용 = 이미 나간 것 + 이번 필요 (잡은 것까지). 예전엔 이번 필요(4)만 적어서 이미 5 나간 알도루묵의
            사용 칸을 4 로 줄여 놨다(2026-09-29). 사용 칸은 줄이지 않는다 — 더 크게 적혀 있으면 그대로 둔다. */
      var v = Math.min((x.used || 0) + x.need, f.mine);
      if (v <= 0) return { skip: '잡은 것이 없음' };
      if (v <= f.used) return { skip: '이미 ' + f.used + '개로 적혀 있음' };
      return qpost({ do: 'used', tab: whTab(x.row), nkey: x.row.key, co: x.row.co, val: v })
        .then(function () { return { done: v, was: f.used }; });
    });
  }

  /* 대기 — judge 가 «이번에 걸 양» 을 계산해 준다(이미 걸어 둔 것이 있으면 차액만).
     🔴 무조건 건너뛰지 않는다 — 발주가 늘면 그만큼 «추가» 로 걸어야 한다(2026-09-28 홍팀장).
        다만 긁은 뒤 남이 더 걸었으면 그만큼 뺀다. */
  function actWait(x) {
    return freshRow(x.row).then(function (f) {
      var q = x.wait || 0;
      if (!q) return { skip: '걸 것 없음' };
      var expect = x.haveW || 0;
      if (f.wait > expect) q -= (f.wait - expect);           // 그 사이 늘어난 만큼 뺀다
      if (q <= 0) return { skip: '이미 대기 ' + f.wait + '개 걸려 있음' };
      /* 🔴 do=wait 의 qty 는 «더할 값» 이 아니라 «그 회사 대기 총량» 이다 (2026-09-29 자반 고등어 :
            대기 1 에 «1개 추가» 를 qty=1 로 보내서 1 로 덮였다). 수량 웹 자기 버튼도
            「이미 건 대기가 있으면 적은 수를 더해 보낸다」 — 똑같이 지금 걸린 수에 더해서 보낸다. */
      var total = f.wait + q;
      return qpost({ do: 'wait', tab: whTab(x.row), nkey: x.row.key, co: x.row.co, qty: total })
        .then(function () { return { done: q, was: f.wait, now: total }; });
    });
  }
  /* 증량요청 — 같은 규칙. 답 기다리는 요청이 이미 부족분을 덮으면 judge 가 아예 안 보낸다. */
  function actMore(x, why) {
    return freshRow(x.row).then(function (f) {
      var q = x.more || 0;
      if (!q) return { skip: '걸 것 없음' };
      // 수량 웹 규칙 : 잔여가 남아 있으면 증량요청을 못 건다(서버도 거절) — 보내지 않고 이유를 남긴다
      if (f.left > 0) return { skip: '잔여 ' + f.left + '개 남아 있어 증량요청 불가(수량 웹 규칙) — 대기로' };
      var expect = x.haveM || 0;
      if (f.more > expect) q -= (f.more - expect);
      if (q <= 0) return { skip: '이미 증량요청 ' + f.more + '개가 답을 기다리는 중' };
      /* 🔴 2026-12-17 활 광어 필렛 : 답 기다리는 증량(11)이 있을 때 총량(12)을 보냈더니 수량 웹이 «12개를 더하면 23개» 라며 거절했고,
            그 1건 때문에 판이 통째로 멈췄다. 지금 수량 웹은 qty 를 «더할 값» 으로 읽는다(10-06 과 다름)
            → 답 기다리는 증량이 있으면 더 보내지 않고 건너뛴다. 모자란 몫은 대기가 덮는다. */
      if (f.more > 0) return { skip: '증량요청 ' + f.more + '개가 답을 기다리는 중 — ' + q + '개 추가는 안 보냄(대기로 덮음, 더 필요하면 수량 웹에서 직접)' };
      /* ⇄ 대기를 증량으로 «옮겨» 건다 (2026-10-26 홍팀장 — 마감 1시간 안 자반 고등어·급냉 오징어가
            대기도 받고 증량도 수락돼 두 번 받았다). 마감 임박·10시 지나도 안 풀림 판정은 «대기로는 안 온다» 고 보고
            증량을 거는 것이라, 걸어 둔 대기를 그대로 두면 둘 다 살아 있게 된다.
            순서는 [⇄ 증량] 버튼과 같다 : 대기를 먼저 무르고 → 다시 읽어 정말 줄었는지 보고 → 줄었을 때만 증량. */
      var pre = Promise.resolve(f);
      if (x.fromWait && f.wait > 0) {
        var mv = Math.min(f.wait, q);
        pre = unN('unwait', f.waitList, mv).then(function () { return freshRow(x.row); }).then(function (g) {
          if (g.wait > f.wait - mv) throw new Error('대기 ' + f.wait + '개를 못 무르고 ' + g.wait + '개로 남아 증량은 걸지 않았습니다 — 수량 웹에서 확인해 주세요');
          g.moved = f.wait - g.wait;
          return g;
        });
      }
      return pre.then(function (g) {
        /* 🔴 do=more 의 qty 도 «더할 값» 이 아니라 «그 회사 증량요청 총량» 이다 (2026-10-06 홍팀장 활 주꾸미 :
              증량 20 걸어 둔 데 주문 9 가 더 들어와 9 를 보냈더니 20 이 9 로 줄었다). 대기와 똑같이
              지금 답을 기다리는 내 증량에 더해서 보낸다 → 20 + 9 = 29. */
        var total = g.more + q;
        return qpost({ do: 'more', tab: whTab(x.row), nkey: x.row.key, co: x.row.co,
                       qty: total, why: why || WHY_DEFAULT })
          .then(function () { return { done: total, was: g.more, moved: g.moved || 0 }; });
      });
    });
  }

  /* ↩️ 무르기 — 수량 웹 자기 버튼과 같은 요청 (2026-10-26 수량 웹 코드에서 확인) :
       do=unwait | unmore · srl(건 번호) · n(무를 개수, «0» = 우리 합계 전부 — 12-16 바로잡음).
       증량이 여러 건이면 «나중에 건 것» 부터 무른다. */
  /* 🔴 2026-12-16 자숙문어: 대기 3+7 에서 7개짜리만 무르려고 n=0 을 보냈더니 10개가 다 풀려 2번째 순번을 잃었다.
       수량 웹 화면 코드로 확인 — 대기의 n 은 «그 건» 이 아니라 **그 상품의 우리 대기 합계** 기준이다.
       0 = 합계 전부, 숫자 = 그만큼만(남은 건 줄 순서 그대로). [무르기] 버튼도 맨 앞 건에 하나뿐이다.
       → 대기는 맨 앞 건 번호로 한 번만 보내고, 0 은 정말 전부 무를 때만. 증량도 여러 건이면 0 을 안 쓰고 개수를 적는다. */
  function unN(what, list, n) {
    list = (list || []).filter(function (it) { return it && it.srl; });
    var qOf = function (it) { return num(it.qty) || 1; };
    var sum = list.reduce(function (a, it) { return a + qOf(it); }, 0);
    var take = Math.min(Math.max(0, n || 0), sum);
    if (!take) return Promise.resolve(0);
    var all = Math.max(sum, num(list[0]._all));
    if (what === 'unwait' || list.length === 1) {
      var head = list.filter(function (it) { return it.first == 1; })[0] || list[0];
      return qpost({ do: what, srl: head.srl, n: take >= all ? '0' : String(take) }).then(function () { return take; });
    }
    var left = take, p = Promise.resolve();
    list.slice().sort(function (a, b) { return num(b.srl) - num(a.srl); }).forEach(function (it) {
      var t = Math.min(left, qOf(it));
      if (t <= 0) return;
      left -= t;
      p = p.then(function () { return qpost({ do: what, srl: it.srl, n: String(t) }); });
    });
    return p.then(function () { return take; });   // 실제로 무르러 보낸 수
  }

  /* 🧹 겹친 것 정리 (2026-10-26 홍팀장 「증량이 되거나 대기 건 걸 받거나 하면 체크해서 지우자」).
       대기와 증량이 같은 부족분을 함께 덮고 있다가 «한쪽이 들어오면» 다른 쪽은 남는 몫이 된다
       — 10/26 자반 고등어(대기 1 받음 15:50 + 증량 1 수락 15:58)·급냉 오징어(대기 4 받음 15:45 + 증량 5 수락 15:57).
     규칙
       · 증량 수락 N개 → 그 상품에 살아 있는 내 대기를 N개 무른다
       · 대기로 N개 받음 → 답 안 온 내 증량을 N개 무른다
       · 🔴 «받은 시각보다 먼저 건 것» 만 무른다. 받은 뒤에 건 것은 그 뒤 들어온 발주 몫이다(판정이 받은 수를 빼고 건다).
       · 오늘 받은 것만. 받은 수는 이 브라우저에 적어 두고 «늘어난 만큼» 만 처리한다 — 두 번 무르지 않는다.
     loadMy 가 끝날 때마다(가져오기·실행·마이페이지 읽기) + 이 탭이 켜져 있으면 3분마다 돈다. */
  var DEDUP_KEY = 'qtyb_dedup_v1';
  function dedupLoad() {
    var d = {}; try { d = JSON.parse(localStorage.getItem(DEDUP_KEY) || '{}') || {}; } catch (e) {}
    if (d.day !== todayMDk()) d = { day: todayMDk(), done: {}, log: [] };
    d.done = d.done || {}; d.log = d.log || [];
    return d;
  }
  function dedupSave(d) { try { localStorage.setItem(DEDUP_KEY, JSON.stringify(d)); } catch (e) {} }
  function todayMDk() {
    var kd = new Date(Date.now() + 9 * 3600e3);
    return ('0' + (kd.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + kd.getUTCDate()).slice(-2);
  }
  var TABS = null;   // 창고 이름 → 탭 코드 (「부산」 → 「부산28」)
  function tabOf(wh) {
    if (TABS) return Promise.resolve(TABS[wh] || null);
    return fetch(useUrl(), { credentials: 'same-origin' }).then(function (r) { return r.text(); }).then(function (h) {
      TABS = {};
      (h.match(/[?&]tab=([^&"'\s]+)/g) || []).forEach(function (m) {
        var t = decodeURIComponent(m.replace(/^[?&]tab=/, ''));
        var w = t.replace(/\d+$/, '');
        if (w && w !== '*' && !TABS[w]) TABS[w] = t;
      });
      return TABS[wh] || null;
    }).catch(function () { return null; });
  }
  /* 🔴 마이페이지 «창고» 칸이 탭 이름과 다를 때가 있다 — 증량 목록엔 「알가」, 탭은 「단독(유)28」(10-26 급냉 오징어).
        이름으로 못 찾으면 탭을 하나씩 대 보고(do=row) 그 상품이 있는 탭을 쓴다. 찾은 건 기억해 둔다. */
  var TAB_OF_KEY = {};
  function rowFor(rc) {
    if (IDX && IDX[rc.k]) return Promise.resolve(IDX[rc.k]);
    var mk = function (t) { return t ? { key: rc.k, k: t + '\t' + rc.k, wh: rc.wh, name: rc.name, co: '' } : null; };
    if (TAB_OF_KEY[rc.k]) return Promise.resolve(mk(TAB_OF_KEY[rc.k]));
    return tabOf(rc.wh).then(function (t) {
      var cands = (t ? [t] : []).concat(Object.keys(TABS || {}).map(function (w) { return TABS[w]; }).filter(function (x) { return x !== t; }));
      var found = null, p = Promise.resolve();
      cands.forEach(function (tb) {
        p = p.then(function () {
          if (found) return;
          return qpost({ do: 'row', tab: tb, nkey: rc.k }).then(function (j) { if (j && j.ok && j.name) found = tb; }, function () {});
        });
      });
      return p.then(function () { if (found) TAB_OF_KEY[rc.k] = found; return mk(found); });
    });
  }
  function tmv(s) { var m = String(s || '').match(/(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})/); return m ? ((+m[1]) * 1e6 + (+m[2]) * 1e4 + (+m[3]) * 100 + (+m[4])) : 0; }
  var DEDUP_BUSY = false;
  function dedupRun() {
    if (DEDUP_BUSY) return Promise.resolve();
    var d = dedupLoad(), today = todayMDk();
    var todo = RECV.filter(function (rc) {
      if (String(rc.t).slice(0, 5) !== today) return false;
      var id = rc.kind + '|' + rc.k + '|' + rc.t0;
      rc.id = id; rc.delta = rc.qty - (d.done[id] || 0);
      return rc.delta > 0;
    });
    if (!todo.length) { dedupPaint(d); return Promise.resolve(); }
    DEDUP_BUSY = true;
    var p = Promise.resolve();
    todo.forEach(function (rc) {
      p = p.then(function () { return rowFor(rc); }).then(function (row) {
        if (!row) return;                                   // 탭을 못 찾았다 — 다음 회차에 다시
        return freshRow(row).then(function (f) {
          var rt = tmv(rc.t);
          /* 반대쪽 = 증량을 받았으면 대기, 대기로 받았으면 증량. 받은 시각보다 먼저 건 것만. */
          /* 🔴 12-21 대기는 건마다 시각을 본다 — 예전엔 «가장 최근 대기» 하나만 봐서, 수락 직후 새 대기가 끼면
                먼저 건 대기까지 통째로 안 물렀다. 새로 건 몫은 남기고 먼저 건 몫만큼만 무른다. */
          var oldQ = ((WAIT[rc.k] && WAIT[rc.k].ats) || []).reduce(function (n, a) { return n + (tmv(a.t) && tmv(a.t) <= rt ? a.q : 0); }, 0);
          var opp = rc.kind === 'more'
            ? (oldQ > 0 ? f.waitList : [])
            : f.moreList.filter(function (m) { return tmv(m.at) && tmv(m.at) <= rt; });
          var have = opp.reduce(function (n, it) { return n + (num(it.qty) || 1); }, 0);
          if (rc.kind === 'more') have = Math.min(have, oldQ);
          var n = Math.min(rc.delta, have);
          var what = rc.kind === 'more' ? 'unwait' : 'unmore';
          if (!n) { d.done[rc.id] = rc.qty; dedupSave(d); return; }   // 겹친 게 없다 — 처리한 것으로 적는다
          return unN(what, opp, n).then(function () { return freshRow(row); }).then(function (g) {
            var before = rc.kind === 'more' ? f.wait : f.more, after = rc.kind === 'more' ? g.wait : g.more;
            var okN = Math.max(0, before - after);
            d.done[rc.id] = rc.qty;
            d.log.unshift({ at: hhmm(), name: rc.name, txt: (rc.kind === 'more' ? '증량 ' + rc.qty + ' 수락 → 대기 ' : '대기로 ' + rc.qty + ' 받음 → 증량 ')
              + before + '→' + after + (okN < n ? ' ⚠️ ' + n + '개 무르려 했는데 ' + okN + '개만 줄었음' : '') , bad: okN < n });
            d.log = d.log.slice(0, 30);
            dedupSave(d);
          });
        });
      }).catch(function (e) {
        var d2 = dedupLoad();
        d2.log.unshift({ at: hhmm(), name: rc.name, txt: '정리 실패 — ' + (e && e.message ? e.message : e), bad: true });
        d2.log = d2.log.slice(0, 30); dedupSave(d2); d = d2;
      });
    });
    return p.then(function () { DEDUP_BUSY = false; dedupPaint(dedupLoad()); }, function () { DEDUP_BUSY = false; });
  }
  function dedupPaint(d) {
    var box = el('qtyb-dedup'); if (!box) return;
    d = d || dedupLoad();
    if (!d.log.length) { box.style.display = 'none'; return; }
    box.style.display = '';
    box.innerHTML = '<b>🧹 겹친 대기·증량 정리</b> <span class="mut">(오늘 ' + d.log.length + '건)</span><br>'
      + d.log.slice(0, 6).map(function (l) {
          return '<span' + (l.bad ? ' style="color:#b91c1c;font-weight:700"' : '') + '>· ' + esc(l.at) + ' ' + esc(l.name) + ' — ' + esc(l.txt) + '</span>';
        }).join('<br>');
  }
  function dedupTimer() {
    if (window.__QTYB_DEDUP) clearInterval(window.__QTYB_DEDUP);
    window.__QTYB_DEDUP = setInterval(function () {
      var h = kstNow(); if (h < 8 || h >= 19) return;      // 수량이 오가는 시간에만
      loadMy();                                             // 끝나면 dedupRun 이 뒤에서 돈다
    }, 3 * 60 * 1000);
    dedupPaint();
  }
  /* 창고 코드는 줄 키 앞머리에 있다 — data-k = 「경기28\t양평해장국600G」 */
  function whTab(row) { return (row.k || '').split('\t')[0] || row.wh; }

  /* ── 패널 ───────────────────────────────────────────────────────── */
  var IDX = null;          // key → row (전체 창고 인덱스)
  var LASTWH = null;       // 마지막으로 긁은 창고 목록

  /* ↪ 품절 줄을 대신 내보낼 수 있는 상품 찾기 (2026-10-21 홍팀장 — 연안 거북손 500g 이 없어 못 나간 날)
       「중량 동일, 단가 동일이거나 더 낮음, 수량 있음, 스펙 동일이면 이 상품으로 출고 가능하다고 추천해 달라」
     🔒 **우리 화면(수량 대조)에서만 쓴다.** 업체 화면엔 띄우지 않는다 — 홍팀장 「업체한테 바로 보여주면
        그건 나름대로 혼동일 것 같다, 업체가 문의하면 내가 답변 주는 형태로 하겠다」.
     규칙 : 상품명 끝 규격(500g·1kg·3미…)을 떼고 **바로 앞 단어**를 품목으로 본다 →
            같은 품목·같은 규격 안에서 ① 잔여가 있고 ② 공급가가 같거나 더 싼 줄.
            상시↔당일은 섞지 않고, 잠긴 줄은 후보에서 뺀다.
     ⚠️ 수식어가 **등급**인 경우(대왕 ↔ 초대왕 같은 것)는 크기가 다를 수 있다 — 추천은 하되 「규격 확인」을
        붙여 사람이 보고 정하게 한다. 상품 스펙 자료는 일부 상품에만 있어 기계로 못 거른다. */
  var ALT_GRADE = /(초특대|초대왕|특대|대왕|대짜|소짜|중짜|프리미엄|명품|왕|특)/g;
  var ALT_SIZE = /(\d+(?:[.,]\d+)?\s*(?:kg|g|미|팩|마리|개|쪽|구|박스|통|봉|입)(?:급)?)\s*$/i;
  function altSplit(name) {
    var s = String(name || '').replace(/\([^)]*\)/g, ' ').trim();   // 괄호(홍어 삭힘정도 등)는 뺀다
    var m = s.match(ALT_SIZE);
    var size = m ? m[1].replace(/\s+/g, '').toLowerCase() : '';
    if (m) s = s.slice(0, m.index).trim();
    var w = s.split(/\s+/).filter(Boolean);
    return { item: w.length ? w[w.length - 1] : '', size: size };
  }
  function altPick(row) {
    if (!IDX || !row || !row.name) return null;
    var me = altSplit(row.name);
    if (!me.item || !me.size) return null;
    var mg = (row.name.match(ALT_GRADE) || []).join('');
    var out = [];
    Object.keys(IDX).forEach(function (k) {
      var r = IDX[k];
      if (!r || !r.name || r.name === row.name) return;
      if (r.kind !== row.kind) return;
      if (r.locked) return;
      var p = altSplit(r.name);
      if (p.item !== me.item || p.size !== me.size) return;
      var left = r.free ? 9999 : r.left;
      if (!(left > 0)) return;
      if (!(r.price > 0 && row.price > 0) || r.price > row.price) return;
      out.push({ name: r.name, wh: r.wh, left: left, cheap: r.price < row.price,
                 warn: (r.name.match(ALT_GRADE) || []).join('') !== mg });
    });
    out.sort(function (a, b) { return (a.warn ? 1 : 0) - (b.warn ? 1 : 0) || b.left - a.left; });
    return out.length ? out : null;
  }
  function altText(row) {
    var a = altPick(row);
    if (!a) return '';
    return ' · ↪ ' + a.slice(0, 2).map(function (x) {
      return x.name + '(' + x.wh + ' · 잔여 ' + (x.left >= 9999 ? '넉넉' : x.left)
        + (x.cheap ? ' · 공급가 더 쌈' : '') + ')' + (x.warn ? ' ⚠️규격 확인' : '');
    }).join(' / ') + ' 로 출고 가능';
  }

  function css() {
    /* 🔴 이미 있으면 «그냥 두지» 말고 내용을 갈아 끼운다 — 북마크릿을 다시 눌러도
       옛 스타일이 남아 새 레이아웃이 안 먹었다(2026-09-28 폭이 520px 그대로). */
    var s = document.getElementById('qtyb-css');
    if (!s) {
      s = document.createElement('style');
      s.id = 'qtyb-css';
      document.head.appendChild(s);
    }
    s.textContent = [
      /* 상품명이 길어 세로로 접히면 표가 통째로 깨진다 — 폭을 넓게 잡고, 모자라면 가로로 민다
         (홍팀장 2026-09-28 「가로로 더 길어져도 되니까」) */
      '#' + PANEL_ID + '{position:fixed;right:14px;bottom:14px;width:980px;max-width:calc(100vw - 28px);',
      '  max-height:82vh;display:flex;flex-direction:column;background:#fff;border:1px solid #d6dbe3;',
      '  border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.18);z-index:99999;font:13px/1.55 Pretendard,',
      '  -apple-system,"Malgun Gothic",sans-serif;color:#1f2530}',
      /* 접으면 위쪽 오른편에 작게 — 아래에 두면 맨 밑 줄의 잡기·대기 칸을 가린다(2026-11-08 홍팀장) */
      '#' + PANEL_ID + '.mini{top:8px;bottom:auto;width:auto;max-height:none}',
      '#' + PANEL_ID + ' .hd{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #eceff4;',
      '  background:#f7f9fc;border-radius:12px 12px 0 0}',
      '#' + PANEL_ID + ' .hd b{font-size:14px}',
      '#' + PANEL_ID + ' .hd .sp{flex:1}',
      '#' + PANEL_ID + ' .bd{padding:11px 12px;overflow:auto}',
      '#' + PANEL_ID + ' button{border:1px solid #cfd6e0;background:#fff;border-radius:7px;padding:6px 10px;',
      '  font:600 12.5px Pretendard,sans-serif;cursor:pointer;color:#1f2530}',
      '#' + PANEL_ID + ' button.pri{background:#2f6fd0;border-color:#2f6fd0;color:#fff}',
      '#' + PANEL_ID + ' button:hover{filter:brightness(.96)}',
      '#' + PANEL_ID + ' textarea{width:100%;height:96px;border:1px solid #cfd6e0;border-radius:8px;padding:8px;',
      '  font:12.5px/1.5 Pretendard,sans-serif;resize:vertical}',
      '#' + PANEL_ID + ' table{border-collapse:collapse;width:100%;font-size:12px;margin-top:8px;table-layout:auto}',
      '#' + PANEL_ID + ' .tw{overflow-x:auto}',          // 표가 넘치면 가로로 민다(줄바꿈 대신)
      '#' + PANEL_ID + ' table th,#' + PANEL_ID + ' table td{white-space:nowrap}',
      '#' + PANEL_ID + ' th{background:#eef2f7;padding:5px 6px;border:1px solid #dde3ea;white-space:nowrap}',
      '#' + PANEL_ID + ' td{padding:4px 6px;border:1px solid #e6eaef;text-align:center}',
      '#' + PANEL_ID + ' td.nm{text-align:left;max-width:none}',
      '#' + PANEL_ID + ' td.nm .mut{white-space:normal}',   // 판정 이유만 접히게 둔다
      '#' + PANEL_ID + ' .tag{display:inline-block;padding:1px 6px;border-radius:9px;font-size:11px;font-weight:700}',
      '#' + PANEL_ID + ' .t-set{background:#e0ecff;color:#1d4ed8}',
      '#' + PANEL_ID + ' .t-wait{background:#fff3cd;color:#92400e}',
      '#' + PANEL_ID + ' .t-more{background:#fee2e2;color:#b91c1c}',
      '#' + PANEL_ID + ' .t-ok{background:#e8f5e9;color:#1b7a3d}',
      '#' + PANEL_ID + ' .t-free{background:#eef2f7;color:#475569}',
      '#' + PANEL_ID + ' .t-hunt{background:#111827;color:#fff}',
      '#' + PANEL_ID + ' .hunt{background:#111827;color:#fff;border-radius:9px;padding:9px 11px;margin:8px 0}',
      '#' + PANEL_ID + ' .hunt b{color:#fde68a}',
      '#' + PANEL_ID + ' .t-rel{background:#ede9fe;color:#6d28d9}',
      '#' + PANEL_ID + ' .warn{background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;border-radius:8px;',
      '  padding:7px 9px;margin:8px 0;font-size:12px}',
      '#' + PANEL_ID + ' .drop{border:1px solid #e5e7eb;background:#fff;color:#9ca3af;border-radius:6px;padding:1px 6px;font-size:12px;cursor:pointer}',
      '#' + PANEL_ID + ' .drop:hover{background:#fee2e2;border-color:#fecaca;color:#b91c1c}',
      '#' + PANEL_ID + ' .mut{color:#6b7280;font-size:11.5px}'
    ].join('');
  }

  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* ── 필요수량 담아 두기 — 수량 화면에서 붙여넣은 것을 마이페이지에서 그대로 쓴다 ── */
  function needSave(text) {
    try { localStorage.setItem(NKEY, JSON.stringify({ date: today(), at: hhmm(), text: text })); } catch (e) {}
  }
  function needLoad() {
    try {
      var o = JSON.parse(localStorage.getItem(NKEY) || 'null');
      if (o && o.date === today() && o.text) return o;
    } catch (e) {}
    return null;
  }


  function build() {
    css();
    var p = document.createElement('div');
    p.id = PANEL_ID;
    p.innerHTML =
      '<div class="hd"><b>📊 발주 대조</b>' +
      '<span class="mut" style="font-size:11px">' + QTYB_VER + '</span><span class="sp"></span>' +
      '<span class="mut" id="qtyb-stat">준비</span>' + '<span class="mut" id="qtyb-af" style="margin-left:6px"></span>' +
      '<button id="qtyb-min">—</button><button id="qtyb-x">✕</button></div>' +
      '<div class="bd">' +
      '  <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">' +
      /* 「🔄 창고 전부 긁기」 버튼은 뺐다 (2026-09-29 홍팀장 「버튼 최대한 줄이자」) —
         가져오기_당일·가져오기_재고없음 이 누를 때마다 새로 긁고, 카탈로그 재고도 그 판으로 같이 보낸다. */
      '    <span class="mut">대기 한도</span>' +
      '    <input id="qtyb-wm" value="' + WAIT_MAX + '" style="width:44px;text-align:center;border:1px solid #cfd6e0;border-radius:6px;padding:4px">' +
      '    <span class="mut">개까지는 증량 대신 대기</span>' +
      '    <span class="mut" style="margin-left:10px" title="이름에 활·생물이 들어간 상품은 개수와 상관없이 대기로 갑니다">🐟 수매 아님</span>' +
      '    <input id="qtyb-soff" value="' + esc(sumaeOff().join(', ')) + '" placeholder="예: 활전복, 생물 갑오징어" style="width:150px;border:1px solid #cfd6e0;border-radius:6px;padding:4px;font-size:11px">' +
      /* 📅 기준 날짜 — 이 날짜 시트에서 «이미 나간 수량» 을 읽어, 그만큼은 또 안 잡는다.
         밤에 내일 것을 미리 잡는 일이 있어 오늘 날짜로 굳히지 않는다(홍팀장 2026-09-28).
         한 번 고쳐 놓으면 고칠 때까지 그 값으로 간다. */
      '    <span class="mut" style="margin-left:10px">📅 날짜 시트</span>' +
      '    <input id="qtyb-day" value="' + esc(dayTab()) + '" placeholder="0929" style="width:58px;text-align:center;border:1px solid #cfd6e0;border-radius:6px;padding:4px">' +
      '    <span class="mut">여기 나간 건 또 안 잡음</span>' +
      '  </div>' +
      '  <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:6px">' +
      '    <span class="mut">📄 발주 시트</span>' +
      '    <input id="qtyb-sid" value="' + esc(SHEET_ID) + '" placeholder="월 시트 주소 붙여넣기" style="flex:1;min-width:180px;border:1px solid #cfd6e0;border-radius:6px;padding:4px;font-size:11px">' +
      '    <span class="mut" id="qtyb-sname"></span>' +
      '    <button id="qtyb-auth" style="display:none;padding:3px 8px;font-size:11px;font-weight:700">🔗 시트 연결</button>' +
      '  </div>' +
      /* ⚙️ 시트 모양 — 사람마다 시트가 다르다(2026-10-16). 고치면 이 브라우저에 기억하고 바로 다시 확인한다. */
      '  <details id="qtyb-cfgbox" style="margin-top:6px"><summary class="mut" style="cursor:pointer">⚙️ 시트 모양 <span id="qtyb-cfgsum"></span></summary>' +
      '   <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:6px;font-size:11.5px">' +
      '    <span class="mut">주문 탭</span><input data-cfg="day" style="width:70px">' +
      '    <span class="mut">재고 없음 탭</span><input data-cfg="none" style="width:70px">' +
      '    <span class="mut">주문 시작 행</span><input data-cfg="start" style="width:34px;text-align:center">' +
      '    <span class="mut">재고 없음 시작 행</span><input data-cfg="noneStart" style="width:34px;text-align:center">' +
      '    <span class="mut">상품명 열</span><input data-cfg="prod" style="width:30px;text-align:center">' +
      '    <span class="mut">성함 열</span><input data-cfg="name" style="width:30px;text-align:center">' +
      '    <span class="mut">주소 열</span><input data-cfg="addr" style="width:30px;text-align:center">' +
      '    <span class="mut" title="당일 줄을 재고 없음 탭의 몇 번째 열부터 붙일지. 재고 없음 탭의 상품명·성함·주소 열도 그만큼 밀려서 봅니다">재고 없음에 붙일 시작 열</span><input data-cfg="noneCol" style="width:30px;text-align:center">' +
      '    <span class="mut" title="넣으면 «한 시트 모드» — 못 채운 주문을 옮기지 않고 이 열에 대기·증량요청 등을 적습니다. 가져오기_당일 = 메시지 없는 주문, 가져오기_재고없음 = 메시지 있는 주문. 비우면 재고 없음 탭으로 옮깁니다">📝 메시지 열(한 시트)</span><input data-cfg="mark" placeholder="비움" style="width:38px;text-align:center">' +
      '    <button id="qtyb-cfgdef" style="padding:3px 8px;font-size:11px">기본값</button>' +
      '   </div>' +
      '   <div class="mut" style="font-size:11px;margin-top:4px">상품명 칸은 「상품 x 수량」, 합포장은 「 / 」로 구분. 성함·주소가 둘 다 빈 줄은 주문으로 안 셉니다. 날짜 탭은 위 «📅 날짜 시트» 칸 이름(예: 1016).</div>' +
      '  </details>' +
      '  <div class="mut" style="margin:8px 0 4px">필요수량 — 상품명 + 수량 (탭 또는 띄어쓰기). 같은 상품 여러 줄이면 합칩니다.</div>' +
      '  <textarea id="qtyb-in" placeholder="연안 활 숫게 1kg&#9;30&#10;맛상 닭목살 1kg&#9;12"></textarea>' +
      '  <div style="display:flex;gap:6px;margin-top:7px;flex-wrap:wrap">' +
      '    <button class="pri" id="qtyb-sheet">📄 가져오기_당일</button>' +
      /* ✍️ 수동 대조 — 위 칸에 직접 붙여넣은 것으로 대조 (2026-10-06 홍팀장, 시트 안 거치는 급한 발주) */
      '    <button class="pri" id="qtyb-manual">✍️ 수동 대조</button>' +
      '    <button class="pri" id="qtyb-none">📦 가져오기_재고없음</button>' +
      '    <button id="qtyb-check">🧾 수량 점검</button>' +
      '    <button id="qtyb-pre" title="최근 6일 매일 나간 상품을 6일 평균만큼 미리 잡습니다(안 쓴 여유는 빼고)">🌙 내일 몫 미리 잡기</button>' +
      /* 「↩️ 구해진 것 당일로」 는 뺐다 (2026-09-29 홍팀장 「이거 2개 같은 기능」) — 📦 가져오기_재고없음 이
         잔여·잡아 둔 여유를 보고 [↩️ 여유분 당일로 올리기] 로 같은 일을 한다. 함수는 남겨 둠(qtyb-back). */
      '    <button id="qtyb-clr">비우기</button>' +
      '  </div>' +
      /* 🌙 내일 몫 손으로 추가 칸은 뺐다 (2026-10-28 홍팀장 「이렇게 해 놓으니까 더 헷갈린다」) — 손으로 잡을 건 📌 수동 잡기 한 곳에 적는다.
         🌙 는 판매 평균으로 바로 잡고, 안 열려서 못 잡은 것은 📌 수동 잡기로 내려 거기서만 감시한다. */
      /* 📌 수동 잡기 (옛 이름 «지금 잡기», 2026-10-22 홍팀장 「알도루묵 1팩 35개 필요하거든 — 수량 잡기 기능 만들어 주고 감시해서 그거 뜨면 잡아줘」) —
         대조·평균과 상관없이 «이 상품 N개» 를 바로 잡는다. 열려 있으면 그 자리에서, 잠겨 있으면(품절·안 풀림·수량최신화 전)
         열릴 때까지 5분마다 보고 열리는 즉시 잡는다(⏳ 예약과 같은 타이머 — 내일 10시까지, 탭이 켜져 있어야 돈다).
         🔴 목표는 «여유 N개» 다 — 이미 잡아 둔 몫에서 나간 것을 뺀 나머지가 N 이 되게 잡는다(actSet 과 같은 자). */
      '  <details id="qtyb-grabbox" style="margin-top:7px"><summary class="mut" style="cursor:pointer">📌 수동 잡기 <span id="qtyb-grabcnt"></span></summary>' +
      '    <textarea id="qtyb-grabin" rows="3" placeholder="상품명 x 수량 — 한 줄에 하나&#10;예) 알도루묵 1팩 x 35" style="width:100%;box-sizing:border-box;margin-top:5px;font:inherit;padding:5px;border:1px solid #cfd6e0;border-radius:6px"></textarea>' +
      '    <div style="display:flex;gap:6px;margin-top:5px;flex-wrap:wrap">' +
      '      <button class="pri" id="qtyb-grabgo">📌 수동 잡기 · 안 열렸으면 감시</button>' +
      '      <span class="mut" style="align-self:center;font-size:11.5px">열려 있으면 바로, 잠겨 있으면 열리는 즉시 (이 탭은 켜 두세요)</span>' +
      '    </div>' +
      '    <div id="qtyb-grablog" class="mut" style="margin-top:6px"></div>' +
      '  </details>' +
      /* 📤 카탈로그 재고 — 누르면 한 번, 이 탭이 켜져 있으면 30분마다 알아서(시간 제한 없음, 2026-10-14) */
      '  <div style="display:flex;gap:6px;align-items:center;margin-top:7px;flex-wrap:wrap">' +
      '    <button class="pri" id="qtyb-stockgo">📤 카탈로그 재고 보내기</button>' +
      '    <span class="mut" id="qtyb-stock">바뀌면 바로 + 30분마다 자동 (이 탭이 켜져 있을 때)</span>' +
      '  </div>' +
      /* 🤖 자동 발주는 이 탭에서만 — 수량을 직접 보실 탭과 부딪히지 않게 (2026-12-04) */
      '  <div style="display:flex;gap:6px;align-items:center;margin-top:7px;flex-wrap:wrap">' +
      '    <button id="qtyb-aftab">🤖 이 탭에서 돌리기</button>' +
      '    <button id="qtyb-afoff" style="display:none">그만 돌리기</button>' +
      '    <span class="mut" id="qtyb-aftabst"></span>' +
      '  </div>' +
      '  <div id="qtyb-nowbox" style="display:none"></div>' +
      /* ⚠️ 재고없음 급증·전송 차단 알림 자리 (2026-10-20) — 평소엔 숨어 있다 */
      '  <div id="qtyb-stockwarn" style="display:none;margin-top:6px;padding:7px 9px;border:1px solid #f0a;border-radius:7px;background:#fff0f6;color:#a0005a;font-weight:700;line-height:1.45"></div>' +
      /* 🧹 겹친 대기·증량 정리 기록 (2026-10-26) — 오늘 정리한 게 없으면 숨어 있다 */
      '  <div id="qtyb-dedup" style="display:none;margin-top:6px;padding:7px 9px;border:1px solid #a7f3d0;border-radius:7px;background:#ecfdf5;font-size:12px;line-height:1.5"></div>' +
      '  <div id="qtyb-hunt"></div>' +
      '  <div id="qtyb-out"></div>' +
      '</div>';
    document.body.appendChild(p);

    el('qtyb-x').onclick = function () { p.remove(); };
    /* — 접어 둔 상태는 이 브라우저에 기억한다 (2026-10-22 홍팀장 「최소화 해 놓는데 수량으로 돌아가면 꺼져 있다」).
         페이지가 새로 뜰 때마다 패널이 펼쳐진 채로 올라와서 매번 다시 접어야 했다. */
    (function () {
      var b = p.querySelector('.bd');
      try { if (localStorage.getItem('qtybMin') === '1') { b.style.display = 'none'; p.classList.add('mini'); } } catch (e) {}
      el('qtyb-min').onclick = function () {
        var hide = b.style.display !== 'none';
        b.style.display = hide ? 'none' : '';
        p.classList.toggle('mini', hide);
        try { localStorage.setItem('qtybMin', hide ? '1' : '0'); } catch (e) {}
      };
    })();
    el('qtyb-clr').onclick = function () { RUN_DONE = null; SEND_DONE = null; el('qtyb-in').value = ''; el('qtyb-out').innerHTML = ''; };
    /* 🔔 브라우저 알림 권한은 사람이 누른 이 순간에만 물을 수 있다 — 한 번 받아 두면 자동 전송 때도 알림이 뜬다 */
    el('qtyb-stockgo').onclick = function () {
      try { if (window.Notification && Notification.permission === 'default') Notification.requestPermission(); } catch (e) {}
      stockPush(false);
    };
    /* 🤖 이 탭을 자동 발주 탭으로 / 해제 (2026-12-04) — 자동 탭 하나만 판을 돌리고, 나머지 탭은 홍팀장 몫이다 */
    el('qtyb-aftab').onclick = function () {
      /* ⚡ 2026-12-17 홍팀장 «누르는 순간 당일에 있는 건들 수량부터 잡아, 즉시» — 지정만 하고 1분 기다리던 것을 바로 한 판 돌린다 */
      afLockFree();                                       // 주인이 바뀌기 전에 봐야 한다
      setAutoTab(true);
      afGrabNow();
    };
    el('qtyb-afoff').onclick = function () {
      if (!confirm('이 탭에서 자동 발주를 그만 돌릴까요?\n\n다른 탭을 자동 탭으로 지정하지 않으면 자동 발주가 아무 데서도 안 돕니다.')) return;
      setAutoTab(false);
    };
    afTabPaint();
    el('qtyb-pre').onclick = function () { preGrab(this); };
    /* 📌 지금 잡기 — 적은 것은 이 브라우저에 기억한다(패널을 다시 띄워도 남음) */
    (function () {
      var g = el('qtyb-grabin'); if (!g) return;
      try { g.value = localStorage.getItem('qtybGrabIn') || ''; } catch (e) {}
      function cnt() {
        var n = parseNeed(g.value).map;
        var c = Object.keys(n).filter(function (k) { return k.indexOf('#raw:') !== 0; }).length;
        var b = el('qtyb-grabcnt'); if (b) b.textContent = c ? ('· ' + c + '개') : '';
        var box = el('qtyb-grabbox'); if (box && c) box.open = true;
      }
      g.addEventListener('input', function () {
        try { localStorage.setItem('qtybGrabIn', g.value); } catch (e) {}
        cnt();
      });
      cnt();
      setTimeout(cleanGrabBox, 1500);
    })();
    el('qtyb-grabgo').onclick = function () { grabNow(this); };
    /* 💾 끊긴 감시 이어 받기 — 페이지가 새로 떠서 타이머가 날아갔으면 적어 둔 예약으로 다시 시작한다 (2026-10-22) */
    (function () {
      if (window.__QTYB_PRE) return;
      var w = loadWatch();
      if (w && w.length) {
        preWatch(w);
        stat('⏳ 끊겼던 감시 ' + w.length + '건 이어 받음');
      }
    })();
    function sheetName() {
      var s = el('qtyb-sname'); if (!s) return;
      if (!SHEET_ID) { s.textContent = '⚠️ 본인 월 시트 주소를 붙여넣으세요'; s.style.color = '#c62828'; return; }
      s.textContent = '확인 중…'; s.style.color = '';
      sheetPost('ping').then(function (j) {
        if (!j.name) { s.textContent = '⚠️ 시트 웹앱이 옛 버전 — 옛 버전입니다'; s.style.color = '#c62828'; return; }
        var miss = [];
        if (j.hasDay === false) miss.push('«' + CFG.day + '»');
        if (j.hasNone === false) miss.push('«' + CFG.none + '»');
        if (miss.length) { s.textContent = '⚠️ ' + j.name + ' — ' + miss.join('·') + ' 탭이 없습니다 (⚙️ 시트 모양 확인)'; s.style.color = '#c62828'; return; }
        s.textContent = '✅ ' + j.name + (useMine() && j.who ? ' · ' + j.who : ''); s.style.color = '#1a7f37';
        if (!useMine() && !hasKey()) { s.textContent += ' · 🔑 여기를 눌러 새 열쇠를 넣어 주세요'; s.style.color = '#c62828'; s.style.cursor = 'pointer'; s.onclick = askSheetKey; }
      }, function (e) {
        s.textContent = '⚠️ ' + e.message; s.style.color = '#c62828';
        if (/열쇠/.test(e.message || '')) { s.style.cursor = 'pointer'; s.onclick = askSheetKey; }
      });
    }
    sheetNameAgain = function () { var s = el('qtyb-sname'); if (s) { s.onclick = null; s.style.cursor = ''; } sheetName(); };
    el('qtyb-sid').onchange = function () {
      var id = sheetIdFrom(this.value);
      if (!id) { el('qtyb-sname').textContent = '⚠️ 시트 주소가 아닙니다'; el('qtyb-sname').style.color = '#c62828'; return; }
      this.value = id;
      SHEET_ID = id;
      try { localStorage.setItem(SKEY, id); } catch (e) {}
      DONE_MAP = {}; NONE_MAP = {}; DONE_OK = false;
      sheetName();
    };
    /* 🔑 처음 한 번 — 본인 구글 계정으로 시트 연결 앱을 «허용». 새 탭에서 허용하고 돌아오면 다시 연결한다. */
    el('qtyb-auth').onclick = function () {
      var s = el('qtyb-sname'); if (s) { s.textContent = '연결 창 여는 중… (처음이면 본인 구글 계정 고르고 «허용»)'; s.style.color = ''; }
      connOpen().then(function () { connAuthBtn(false); sheetName(); }, function (e) {
        if (s) { s.textContent = '⚠️ ' + e.message; s.style.color = '#c62828'; }
      });
    };
    /* ⚙️ 시트 모양 칸 — 값 채우고, 고치면 저장·다시 확인 */
    function cfgPaint() {
      Array.prototype.forEach.call(p.querySelectorAll('[data-cfg]'), function (i) { i.value = CFG[i.getAttribute('data-cfg')]; });
      var sm = el('qtyb-cfgsum');
      if (sm) sm.textContent = CFG.mark
        ? '(📝 한 시트 — ' + CFG.day + ' · 메시지 ' + CFG.mark + '열 · ' + CFG.start + '행 · 상품 ' + CFG.prod + '열)'
        : '(' + CFG.day + ' · ' + CFG.none + '(' + CFG.noneCol + '열부터) · ' + CFG.start + '행 · 상품 ' + CFG.prod + '열)';
    }
    Array.prototype.forEach.call(p.querySelectorAll('[data-cfg]'), function (i) {
      i.onchange = function () {
        var c = {}; Array.prototype.forEach.call(p.querySelectorAll('[data-cfg]'), function (x) { c[x.getAttribute('data-cfg')] = String(x.value || '').trim(); });
        try { localStorage.setItem(CKEY, JSON.stringify(c)); } catch (e) {}
        CFG = cfgLoad(); cfgPaint();
        DONE_MAP = {}; NONE_MAP = {}; DONE_OK = false;
        sheetName();
      };
    });
    el('qtyb-cfgdef').onclick = function () {
      try { localStorage.removeItem(CKEY); } catch (e) {}
      CFG = cfgLoad(); cfgPaint(); sheetName();
    };
    cfgPaint();
    /* 📦 채널팀 배포판은 «수량 사이트 ↔ 시트» 만 (2026-10-16 홍팀장) — 우리 카탈로그로 보내는 줄은 숨긴다 */
    if (!stockOn()) {
      var srow = el('qtyb-stockgo'); if (srow && srow.parentNode) srow.parentNode.style.display = 'none';
      var arow = el('qtyb-aftab'); if (arow && arow.parentNode) arow.parentNode.style.display = 'none';   // 자동 발주 PC 가 아니면 탭 지정 줄도 숨긴다
    }
    sheetName();
    /* 📄 시트에서 가져오기 — 당일 탭(=넣을 발주)과 오늘 날짜 탭(=이미 나간 것)을 한 번에 읽는다.
       붙여넣기를 시키지 않는다(홍팀장 2026-09-28 「시트와 웹이 유기적으로 안 돌아간다」). */
    /* 📄 가져오기_당일 — 「당일」(넣을 발주) 과 «기준 날짜 시트»(이미 나간 것) 를 같이 읽는다.
       🔴 나간 만큼은 이미 쓴 몫이라 «또 잡지 않는다» — 같은 발주에 수량을 두 번 잡던 것을 막는다
          (홍팀장 2026-09-28 : 「오늘 날짜에 저걸 썼는지 확인하면 또 잡아야 되는지 아닌지를 판별할 수 있다」).
          기준 날짜는 위 칸에서 고른다 — 밤에 내일 것을 미리 잡을 때가 있어서다. */
    el('qtyb-sheet').onclick = function () {
      RUN_DONE = null; SEND_DONE = null;   // ✅ 새 대조 — 지난 판의 «실행함»·«이동함» 표시는 지운다
      var b = this, old = b.textContent;
      var day = dayTab();
      b.disabled = true; b.textContent = '창고 긁고 당일 읽는 중…';
      /* 🔄 누를 때마다 창고를 새로 긁는다 — 예전엔 한 번 긁은 판을 계속 써서 [창고 전부 긁기] 를 따로 눌러야 했다.
         긁은 판으로 카탈로그 재고도 같이 보낸다(뒤에서, 실패해도 대조는 그대로 간다). */
      /* ⚡ 시트 먼저 읽고(2초) → 그 상품이 있는 창고만 긁는다(scanFor). 전부 긁은 판일 때만 카탈로그 재고도 보낸다. */
      Promise.all([
        tallyTab(CFG.day),
        tallyTab(day).catch(function () { return null; })
      ]).then(function (r) {
        var names = [];
        [r[0], r[1]].forEach(function (t) { if (t && t.map) Object.keys(t.map).forEach(function (k) { names.push(t.map[k].name); }); });
        b.textContent = '필요한 창고 긁는 중…';
        return scanFor(names).then(function (full) { if (full && haveIdx()) stockPush(true, IDX); }, function (e) { alert(e.message || e); })
          .then(function () { return r; });
      }).then(function (r) {
        var need = r[0], done = r[1];
        /* 🌙 밤 판: 다음 영업일 탭이 아직 없으면 «그날 나간 것 0» 이 맞다 — 수량 웹 «사용» 칸으로 메우면 밤에 잡은 몫을 또 잡는다 */
        DONE_OK = !!done || AF_NIGHT; DONE_TAB = day; DONE_LINES = done ? done.lines : 0;
        done = done || { map: {}, lines: 0, tab: day };
        DONE_MAP = {};
        Object.keys(done.map).forEach(function (k) { DONE_MAP[k] = done.map[k].qty; });
        SHEET_DONE = Object.keys(done.map)
          .map(function (k) { return done.map[k].name + '\t' + done.map[k].qty; }).join('\n');
        var dEl = el('qtyb-done'); if (dEl) dEl.value = SHEET_DONE;
        if (Object.keys(need.map).length) {           // 비었으면 칸을 안 지운다(손으로 넣어 둔 것 보존)
          el('qtyb-in').value = Object.keys(need.map)
            .map(function (k) { return need.map[k].name + '\t' + need.map[k].qty; }).join('\n');
          needSave(el('qtyb-in').value);
        }
        stat('당일 ' + need.lines + '줄 · 상품 ' + Object.keys(need.map).length + '개 · '
           + (DONE_OK ? (day + ' 나간 것 ' + Object.keys(done.map).length + '개') : ('⚠️ ' + day + ' 시트 못 읽음')));
        b.disabled = false; b.textContent = old;
        /* 당일 탭에 가져올 주문이 없으면 «필요수량을 붙여넣어 주세요» 가 떠서 칸이 비었던 줄 알았다(2026-11-13 홍팀장 「가끔 이거 왜 뜨냐」).
           그 경우는 따로 알린다 — 칸에 손으로 넣었으면 [✍️ 수동 대조] 를 누르면 된다. */
        if (!Object.keys(need.map).length) {
          el('qtyb-out').innerHTML = '<div class="warn">📄 「당일」 탭에 가져올 주문이 없습니다 (' + (need.lines || 0) + '줄 읽음'
            + (CFG.mark ? ' · 메시지 열 «' + esc(CFG.mark) + '» 에 적힌 주문은 뺌' : '') + ').<br>'
            + '칸에 상품·수량을 직접 넣었으면 <b>✍️ 수동 대조</b> 를 누르세요.</div>';
          return;
        }
        run();                                  // 바로 대조까지 간다
      }, function (e) {
        b.disabled = false; b.textContent = old;
        stat('시트를 못 읽음');
        alert(e.message || e);
      });
    };

    /* ✍️ 수동 대조 — 칸에 붙여넣은 「상품명 x 수량」(또는 탭·띄어쓰기) 그대로 대조한다.
       당일 탭은 안 읽고 칸을 덮어쓰지도 않는다. 창고는 새로 긁고, 기준 날짜 시트(나간 것)는 같이 읽는다. */
    el('qtyb-manual').onclick = function () {
      RUN_DONE = null; SEND_DONE = null;   // ✅ 새 대조 — 지난 판의 «실행함»·«이동함» 표시는 지운다
      var b = this, old = b.textContent;
      var day = dayTab();
      var parsed = parseNeed(el('qtyb-in').value);
      if (!Object.keys(parsed.map).length) { alert('위 칸에 「상품명 x 수량」 을 한 줄씩 붙여넣어 주세요.'); return; }
      if (parsed.bad.length) alert('못 읽은 줄 ' + parsed.bad.length + '개 — 빼고 대조합니다:\n' + parsed.bad.join('\n'));
      b.disabled = true; b.textContent = '창고 긁는 중…';
      Promise.all([
        tallyTab(day).catch(function () { return null; }),
        scanAll()
      ]).then(function (r) {
        var done = r[0];
        DONE_OK = !!done; DONE_TAB = day; DONE_LINES = done ? done.lines : 0;
        done = done || { map: {}, lines: 0, tab: day };
        DONE_MAP = {};
        Object.keys(done.map).forEach(function (k) { DONE_MAP[k] = done.map[k].qty; });
        SHEET_DONE = Object.keys(done.map)
          .map(function (k) { return done.map[k].name + '\t' + done.map[k].qty; }).join('\n');
        stat('수동 ' + Object.keys(parsed.map).filter(function (k) { return k.indexOf('#raw:') !== 0; }).length + '개 · '
           + (DONE_OK ? (day + ' 나간 것 ' + Object.keys(done.map).length + '개') : ('⚠️ ' + day + ' 시트 못 읽음')));
        b.disabled = false; b.textContent = old;
        run();
      }, function (e) {
        b.disabled = false; b.textContent = old;
        stat('창고를 못 읽음');
        alert(e.message || e);
      });
    };

    /* 📦 가져오기_재고없음 — 「재고 없음」 탭을 읽어, 지금 여유가 있는 것을 당일로 올린다.
       홍팀장 2026-09-28 : 「이유가 어찌 됐건 아직 여유분이 있다면 … 여유분 당일로 옮겨」
       여유 = 잡아 두고 안 쓴 몫(잡음 − 나감) + 창고 잔여. 「물건없음」 줄은 뺀다. */
    el('qtyb-none').onclick = function () {
      RUN_DONE = null; SEND_DONE = null;   // ✅ 새 대조 — 지난 판의 «실행함»·«이동함» 표시는 지운다
      var b = this, old = b.textContent;
      b.disabled = true; b.textContent = '재고 없음 읽는 중…';
      /* 🤖 불러올 때 «걸어 둔 대기·증량보다 더 필요하다» 고 판단되면 자동으로 모자란 만큼 건다 (2026-10-06 홍팀장
         「대기 걸어 놓은 거·증량 요청한 거보다 더 필요하네 판단되면 수정해 줘야 된다」). 확인창 없이 한 번 걸고 다시 읽는다.
         다시 읽은 회차에선 또 걸지 않는다(__QTYB_NOAUTO). */
      var autoAct = !window.__QTYB_NOAUTO;
      window.__QTYB_NOAUTO = false;
      /* ⚡ 시트 읽기는 누르자마자 시작한다 — 창고 긁기(수량 웹)와 겹쳐 돌게(2026-10-06, 예전엔 긁기가 끝난 뒤에야 시작). */
      var sheetsP = Promise.all([tallyTab(CFG.none, CFG.noneStart),
                                 tallyTab(CFG.day).catch(function () { return null; }),
                                 tallyTab(dayTab()).catch(function () { return null; })]);
      sheetsP.catch(function () {});
      // 검토는 언제나 새로 긁는다 — 대기·증량을 건 직후 다시 볼 때 옛 잔여로 판정하면 안 된다
      scanAll().then(function () {
          if (haveIdx()) stockPush(true, IDX);      // 긁은 판으로 카탈로그 재고도 같이 (뒤에서)
          return loadMy();
        })
        /* 🔴 «잡아둔 여유» 는 시트 기준으로 센다 (2026-09-30 홍팀장 전어 11개) — 수량 웹 «사용» 칸이 아니라
              당일 탭에 남은 그 상품 + 기준 날짜 시트에 나간 것. 아침에 1개 잡으며 사용 1 을 적었는데 그 주문까지
              재고 없음으로 내려가서, 여유를 11−1=10 으로 보고 1개를 남겼다. 시트를 못 읽으면 예전처럼 사용 칸. */
        .then(function () { return sheetsP; })
        .then(function (rr) {
          var no = rr[0], dg = rr[1], dn = rr[2];
          var sheetOk = !!(dg && dn);
          function sheetUsed(k) { var fx = outFix(k); return ((dg.map[k] && dg.map[k].qty) || 0) + (fx != null ? fx : ((dn.map[k] && dn.map[k].qty) || 0)); }
          var keys = Object.keys(no.map);
          if (!keys.length) { stat('재고 없음 비어 있음'); el('qtyb-out').innerHTML = '<div class="warn">「재고 없음」 탭이 비어 있습니다.</div>'; b.disabled = false; b.textContent = old; return; }
          /* 2026-09-29 홍팀장 보강 — 이 검토는 «① 올릴 게 있나 ② 대기·증량이 제대로 걸렸나» 두 가지를 본다.
             · 🟢 넉넉 : 수량을 안 잡고 써도 되는 상품 → 원하는 만큼 올릴 수 있는 것으로 본다(잔여 「넉넉」 을 0 으로 읽던 것)
             · 🔒 잠긴 줄(품절·안 풀림·수량최신화 전) : 잔여가 있어도 잡기가 안 열려 있다 → 창고 잔여 0
             · ⏰ 그 상품 발주마감이 지났으면(16시 전) 오늘은 못 나간다 → 올리지도, 대기·증량을 요구하지도 않는다
             · 못 올리는 몫은 걸어 둔 대기+증량(답 기다림)으로 덮였는지 본다.
               10시가 지난 「품절 안 풀림」 은 대기가 아니라 증량요청이 걸려 있어야 한다. */
          var nowH = kstNow();
          /* 🐟 연어 묶음 — 당일·날짜 시트에 나간 것을 먼저 담고, 남는 중량으로 몇 개까지 올릴 수 있는지 센다 */
          var famBase = {}, famUsed = {};
          [IDX || {}, dg ? dg.map : {}, dn ? dn.map : {}].forEach(function (o2) { Object.keys(o2).forEach(function (k) {
            var f = famOf(k); if (!f || !(f.pool || (IDX && IDX[k]))) return;
            famBase[k] = sheetOk ? sheetUsed(k) : ((OURS[k] && OURS[k].used) || 0);
          }); });
          Object.keys(famBase).forEach(function (k) { famUsed[k] = famBase[k]; });
          var rows = keys.map(function (k) {
            var want = no.map[k].qty;
            var idx = IDX && IDX[k], o = OURS[k];
            var ghost = idx ? (idx.stuck || (idx.closed && idx.left < 0)) : false;
            var spare = o ? Math.max(0, o.got - (sheetOk ? sheetUsed(k) : o.used)) : 0;
            var free = !!(idx && idx.free);
            var left = free ? want : ((idx && !idx.locked) ? Math.max(0, idx.left) : 0);
            var cut = idx ? dlHour(idx.dlRaw) : null;
            var late = nowH < 16 && cut != null && nowH >= cut;
            var can = (ghost || late) ? 0 : Math.min(want, spare + left);
            var fam = (IDX && famOf(k) && (famOf(k).pool || idx)) ? famOf(k) : null;
            if (fam) {
              var famT0 = idx ? (famSpread(famUsed, famHeld, IDX).t[k] || 0) : 0;
              spare = idx ? Math.max(0, famHeld(idx) - famT0) : 0;
              free = !!(idx && idx.free && !fam.pool);
              left = free ? want : ((idx && !idx.locked && !idx.free) ? Math.max(0, idx.left) : 0);
            }
            /* 📦 주문은 쪼갤 수 없다 (2026-10-06 홍팀장 멍게 : 「1개 부족하니까 x3 짜리 하나를 빼야지, 안 빼면 1개가 넘치는 거잖아」).
                  시트 back 은 위에서부터 «남은 수 안에 드는 줄» 만 올린다 — 올릴 수를 같은 셈(줄 단위)으로 맞춘다.
                  예전엔 낱개로 세서, 못 올라가는 줄 몫까지 창고 잔여를 잡았다. each = 웹앱 tally 의 주문별 개수. */
            var each = no.map[k].each;
            if (fam) can = late ? 0 : famTake(famUsed, k, want, famAll, IDX, each);
            else if (each && each.length && can > 0 && can < want) {
              var rem = can, fit = 0;
              each.forEach(function (q) { if (q <= rem) { rem -= q; fit += q; } });
              can = fit;
            }
            var held = dayHold(k); if (held) can = 0;          // ✋ 오늘 보류 — 안 올리고, 대기·증량도 더 안 건다
            var w = WAIT[k], m = MORE[k];
            var wq = (w && w.pend) ? w.qty : 0, mq = (m && m.pend) ? m.qty : 0;
            /* 🔴 부족분 = 재고 없음 − 올릴 수 − «줄이 안 쪼개져 못 올렸을 뿐 이미 잡아 둔 여유» (2026-12-17 홍팀장 연안 손질 암꽃게).
                  19개짜리 한 줄에 여유 14 → 올릴 수 0. 예전엔 부족 19 로 보고 대기 5 위에 14 를 더 걸었다(진짜 부족은 5). */
            var loose = (ghost || late) ? 0 : Math.max(0, Math.min(want, spare) - can);
            var gap = want - can - loose, chk = '', bad = false, act = null;
            /* 마감까지 1시간도 안 남았으면 대기로는 못 받는다고 본다 → 증량요청 (홍팀장 2026-09-29 뒷고기모듬 12시 마감) */
            var soon = cut != null && !late && (cut - nowH) <= 1;
            var refused = !!(m && m.no && !m.pend);
            if (held) chk = '✋ 보류 — 손으로 뺀 상품, 자동으로 안 올림';
            else if (late) chk = '⏰ 마감(' + cut + '시) 지남 — 오늘 못 나감';
            else if (gap <= 0) chk = '올리면 끝' + (fam && can > spare + (+left || 0) ? ' · ⚖️ 다른 중량으로 잡음' : '');
            else if (!idx) { chk = '수량 웹에서 못 찾음 — 이름 확인'; bad = true; }
            /* 🔴 잔여가 남은 줄은 수량 웹이 증량요청을 거절한다(「잔여가 남아 있으면 증량요청을 못 건다」 — 급냉 갑오징어
                  총 50·잔여 50·품절 안 풀림). 그런 줄은 대기만 걸 수 있다 → 아래 대기 판정으로 보낸다. */
            else if (((idx.stuck && nowH >= OPEN_HOUR) || soon) && !(idx.left > 0)) {
              /* 대기로는 안 올 물건 — 증량요청이 걸려 있어야 한다. 걸어 둔 대기는 세지 않는다. */
              var why0 = idx.stuck && nowH >= OPEN_HOUR ? OPEN_HOUR + '시 지나도 안 풀림' : '마감(' + cut + '시) 1시간 안';
              /* 🔴 11-12 홍팀장 「증량 안 됐으면 대기라도 걸어야지, 우선순위 밀리잖아」 — 대기는 무르지 않는다(옛 fromWait 폐기).
                    증량은 대기 위에 더 걸고, 대기는 모자란 몫만큼 늘 걸어 둔다. 둘 다 받으면 dedupRun 이 무른다. */
              var wNeed = Math.max(0, gap - wq);
              if (refused) {
                if (wNeed) { act = { t: 'wait', n: wNeed }; chk = '🔴 증량 거부 — 대기 ' + wNeed + '개라도 걸기'; bad = true; }
                else chk = '증량 거부 · 대기 ' + wq + ' 걸림 — 못 받으면 업체 안내';
              }
              else if (mq >= gap) {
                if (wNeed) { act = { t: 'wait', n: wNeed }; chk = '🔴 증량 ' + mq + ' 답 기다림 — 대기 ' + wNeed + '개도 같이'; bad = true; }
                else chk = '증량 ' + mq + ' · 대기 ' + wq + ' 걸림';
              }
              else { act = { t: 'more', n: gap - mq, w: wNeed }; chk = '🔴 증량요청 ' + act.n + '개' + (wNeed ? ' + 대기 ' + wNeed + '개' : '') + ' 필요 (' + why0 + ')'; bad = true; }
            } else if (wq >= gap) chk = '대기 ' + wq + (mq ? ' · 증량 ' + mq : '') + ' 걸림'
                + (idx.locked && idx.left > 0 ? ' (잔여 ' + idx.left + ' 남아 증량 불가 — 안 풀리면 관리팀 문의)' : '');
            else if (mq + wq >= gap) {
              // 🔴 11-12 : 증량으로 덮였어도 대기는 모자란 몫만큼 같이 걸어 둔다(증량 거부되면 줄 맨 뒤로 밀린다)
              act = { t: 'wait', n: gap - wq };
              chk = '🔴 증량 ' + mq + ' 답 기다림 — 대기 ' + act.n + '개도 같이';
              bad = true;
            }
            else {
              var n0 = gap - wq - mq;
              /* 무엇을 걸까 — 당일 대조(judge)와 같은 기준 : 잠긴 줄·아직 안 열린 줄은 대기,
                 그 밖엔 총수량 대비 비중이 작으면 대기, 크면 증량요청. 증량이 거부된 상품은 대기로. */
              var share = idx.total > 0 ? (n0 / idx.total) : 1;
              var useWait = refused || isSumae(idx) || idx.locked || idx.left > 0 || (idx.closed && !idx.stuck) || (n0 <= WAIT_MAX && share <= WAIT_SHARE);
              act = useWait ? { t: 'wait', n: n0 } : { t: 'more', n: n0, w: Math.max(0, gap - wq) };   // 증량이면 대기도 같이(11-12)
              chk = '🔴 ' + (wq + mq ? '대기·증량 ' + (wq + mq) + '개뿐 — ' : '안 걸림 — ') + (useWait ? '대기 ' : '증량요청 ') + n0 + '개'
                + (!useWait && act.w ? ' + 대기 ' + act.w + '개' : '') + ' 필요';
              bad = true;
            }
            return { key: k, name: no.map[k].name, wh: idx ? idx.wh : (o ? o.wh : ''),
                     want: want, spare: spare, left: free ? '넉넉' : left, ghost: ghost, free: free,
                     cut: idx ? (idx.dlRaw || '') : '', late: late, chk: chk, bad: bad, can: can,
                     act: act, idx: idx, wq: wq, mq: mq, fam: fam ? fam.name : '' };
          }).sort(function (a, c) { return (c.can - a.can) || ((c.bad ? 1 : 0) - (a.bad ? 1 : 0)); });
          var ok = rows.filter(function (r) { return r.can > 0; });
          var bads = rows.filter(function (r) { return r.bad; });
          var lates = rows.filter(function (r) { return r.late; });
          stat('재고 없음 ' + rows.length + '개 · 올릴 수 있는 것 ' + ok.length + '개');

          var h = '<div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:9px;padding:9px 11px;margin:8px 0;font-size:13px">'
            + '📦 재고 없음 <b>' + rows.length + '개 상품</b> · 지금 여유가 있어 올릴 수 있는 것 <b>' + ok.length + '</b>개'
            + (lates.length ? ' · ⏰ 마감 지남 <b>' + lates.length + '</b>개' : '')
            + (bads.length ? ' · <b style="color:#b91c1c">🔴 대기·증량 확인 필요 ' + bads.length + '개</b>' : ' · 대기·증량 빠진 것 없음') + '</div>'
            + '<div class="tw"><table><thead><tr><th>창고</th><th>상품명</th><th>재고없음</th><th>잡아둔 여유</th><th>창고 잔여</th><th>올릴 수</th><th>발주마감</th><th>대기·증량</th></tr></thead><tbody>'
            + rows.map(function (r) {
                return '<tr' + (r.can > 0 ? ' style="background:#f0fdf4"' : (r.bad ? ' style="background:#fff1f2"' : '')) + '>'
                  + '<td>' + esc(r.wh) + '</td>'
                  + '<td class="nm">' + esc(r.name) + cpName(r.name) + (r.ghost ? ' <span class="tag t-hunt">물건없음</span>' : '') + (r.free ? ' <span class="tag t-free">넉넉</span>' : '') + '</td>'
                  + '<td>' + r.want + '</td><td>' + r.spare + '</td><td>' + r.left + '</td>'
                  + '<td' + (r.can > 0 ? ' style="font-weight:800;color:#065f46"' : ' class="mut"') + '>' + r.can + '</td>'
                  + '<td' + (r.late ? ' style="color:#b91c1c;font-weight:700"' : ' class="mut"') + '>' + esc(r.cut) + '</td>'
                  + '<td' + (r.bad ? ' style="color:#b91c1c;font-weight:700"' : '') + '>' + esc(r.chk) + '</td></tr>';
              }).join('')
            + '</tbody></table></div>';
          var acts = rows.filter(function (r) { return r.act && r.act.n > 0 && r.idx && r.idx.co; });
          if (ok.length || acts.length) {
            h += '<div style="margin-top:9px;display:flex;gap:6px;flex-wrap:wrap">'
              + (ok.length ? '<button class="pri" id="qtyb-upgo">↩️ 여유분 ' + ok.length + '건 당일로 올리기</button>' : '')
              + (acts.length ? '<button class="pri" id="qtyb-actgo" style="background:#b91c1c;border-color:#b91c1c">🚀 빠진 대기·증량 ' + acts.length + '건 걸기</button>' : '')
              + '</div><div class="mut" id="qtyb-uplog" style="margin-top:6px"></div>';
          }
          el('qtyb-out').innerHTML = h;
          b.disabled = false; b.textContent = old;

          /* 🚀 빠진 대기·증량 걸기 (2026-09-29 홍팀장 「물건 없는 상품들이 증량 요청은 들어가 있는지 대기수량은 걸려 있는지
             체크해 줘야 해, 안 되어 있다면 그것도 진행해야겠지」). 당일 대조의 실행과 같은 함수(actWait·actMore)를 쓴다 —
             걸기 직전에 그 줄을 다시 읽어 그 사이 누가 더 걸었으면 그만큼 뺀다. 대기는 총량으로 보낸다. */
          var ag = el('qtyb-actgo');
          if (ag) ag.onclick = function () {
            if (!autoAct && !confirm('수량 웹에 실제로 겁니다 — ' + acts.length + '건\n\n'
                + acts.map(function (r) { return '· [' + (r.act.t === 'more' ? '증량요청' : '대기') + '] ' + r.name + ' ' + r.act.n + '개' + (r.act.t === 'more' && r.act.w ? ' + 대기 ' + r.act.w + '개' : ''); }).join('\n')
                + '\n\n증량요청 사유 : ' + WHY_DEFAULT)) return;
            var bb = this; bb.disabled = true;
            var done = [], fail = [];
            (function step(i) {
              if (i >= acts.length) {
                el('qtyb-uplog').innerHTML = '<b>건 것</b><br>' + (done.length ? done.join('<br>') : '없음')
                  + (fail.length ? '<br><br><b style="color:#b91c1c">안 된 것</b><br>' + fail.join('<br>') : '')
                  + '<br><br>다시 읽는 중…';
                window.__QTYB_NOAUTO = true;                                   // 다시 읽을 땐 자동으로 또 걸지 않는다(무한 반복 방지)
                setTimeout(function () { el('qtyb-none').click(); }, 900);     // 걸린 상태로 다시 검토
                return;
              }
              var r = acts[i];
              bb.textContent = '거는 중 ' + (i + 1) + '/' + acts.length;
              var x = { row: r.idx, wait: r.act.t === 'wait' ? r.act.n : (r.act.w || 0), more: r.act.t === 'more' ? r.act.n : 0, haveW: r.wq, haveM: r.mq };
              /* 대기 먼저(줄 자리부터 잡는다), 그다음 증량 — 대기는 절대 무르지 않는다(11-12) */
              var wRes = null;
              (x.wait ? actWait(x).then(function (a) { wRes = a; }, function (e) { wRes = { skip: '대기 실패: ' + (e && e.message ? e.message : e) }; }) : Promise.resolve())
              .then(function () { return r.act.t === 'more' ? actMore(x, WHY_DEFAULT) : (wRes || { skip: '걸 것 없음' }); }).then(function (res) {
                var wTxt = (r.act.t === 'more' && x.wait) ? (wRes && wRes.skip ? ' · 대기 건너뜀: ' + esc(wRes.skip) : ' · 대기 ' + x.wait + '개' + (wRes && wRes.now != null ? ' (합계 ' + wRes.now + ')' : '')) : '';
                if (res && res.skip) done.push('· ' + esc(r.name) + ' — 건너뜀: ' + esc(res.skip) + wTxt);
                else done.push('· ' + esc(r.name) + ' — ' + (r.act.t === 'more' ? '증량요청 ' : '대기 ') + r.act.n + '개'
                  + (res && res.now != null ? ' (대기 합계 ' + res.now + ')' : '') + wTxt);
              }, function (e) {
                fail.push('· ' + esc(r.name) + ' — ' + esc(e && e.message ? e.message : e));
              }).then(function () { setTimeout(function () { step(i + 1); }, 320); });
            })(0);
          };

          if (ag && autoAct) { el('qtyb-uplog').innerHTML = '🤖 모자란 대기·증량 ' + acts.length + '건 자동으로 거는 중…'; ag.onclick.call(ag); }
          var up = el('qtyb-upgo');
          if (up) up.onclick = function () {
            var list = ok.map(function (r) { return { name: r.name, qty: r.can }; });
            if (!confirm('「재고 없음」 에서 「당일」 로 올립니다 — ' + list.length + '건\n\n'
                + list.slice(0, 15).map(function (r) { return '· ' + r.name + ' ' + r.qty + '개'; }).join('\n')
                + (list.length > 15 ? '\n…' : ''))) return;
            var bb = this, o2 = bb.textContent;
            bb.disabled = true; bb.textContent = '올리는 중…';
            /* 🔴 합포장 줄 짝 맞추기 (2026-10-01 「사각어묵 2kg x 1 / 봉어묵 2kg x 1」) — 다 못 올리는 상품(대기·증량 중)을
                  deny 로 같이 보낸다. 시트는 그 상품이 섞인 합포장 줄을 다른 상품 몫으로 올리지 않는다. */
            var deny = rows.filter(function (r) { return r.can < r.want; }).map(function (r) { return r.name; });
            /* 🔴 창고 잔여로 올리는 몫은 «먼저 잡고» 올린다 (2026-10-06 홍팀장 「수량이 있었는데 조금씩 덜 잡혔다」 —
                  골뱅이·알도루묵·대암게가 잡음보다 2개씩 더 나갔다). 올릴 수 = 잡아 둔 여유 + 창고 잔여 인데
                  잔여 몫을 잡지 않고 당일로만 올려서, 잡지 않은 수량이 그대로 나갔다. */
            /* 🟢 넉넉은 잡지 않고 그대로 올린다 (2026-10-30 홍팀장 녹돈 삼겹살·목살) — 잔여 칸이 숫자가 아니라
                  freshRow 가 0 으로 읽어 «잔여 없음, 못 잡음» → 한 개도 안 올라갔다(10-12 «잡은 만큼만» 부터). */
            var grab = ok.filter(function (r) { return r.idx && !r.free && !r.fam && r.can > r.spare; });
            var grabLog = [];
            /* 🔴 잡은 만큼만 올린다 (2026-10-12 홍팀장) — 예전엔 잡기가 «잔여 없음»·«실패» 여도 처음 계산한 수(can)를 그대로 올려
                  잡지 않은 수량이 당일로 나갔다. → 실제로 잡힌 수(잡기 뒤 다시 읽은 우리 잡음 − 잡기 전)를 세고,
                  올릴 수 = 잡아 둔 여유 + 실제로 잡힌 수. 주문은 쪼갤 수 없으니 그 수 안에 드는 줄 단위로 다시 맞춘다. */
            var gotAdd = {};
            var grabP = grab.reduce(function (pr, r) {
              return pr.then(function () {
                gotAdd[r.key] = 0;
                return freshRow(r.idx).then(function (f) {
                  var add = Math.min(r.can - r.spare, f.left);
                  if (add <= 0) { grabLog.push(r.name + ' — 잔여 없음, 못 잡음 (그만큼 안 올림)'); return; }
                  return qpost({ do: 'set', tab: whTab(r.idx), nkey: r.idx.key, co: r.idx.co, val: f.mine + add, name: r.idx.name, how: 'pop' })
                    .then(function () { return freshRow(r.idx); })
                    .then(function (g) {
                      var real = Math.max(0, Math.min(add, g.mine - f.mine));
                      gotAdd[r.key] = real;
                      grabLog.push(r.name + ' 잡기 ' + f.mine + '→' + g.mine + (real < add ? ' (' + add + '개 중 ' + real + '개만 잡힘)' : ''));
                    });
                }).catch(function (e) { grabLog.push(r.name + ' 잡기 실패 — ' + (e.message || e) + ' (그만큼 안 올림)'); });
              });
            }, Promise.resolve());
            /* 🐟 연어 묶음 — 올릴 몫까지 담은 배분대로 줄마다 모자란 만큼 잡고, 다시 읽은 «실제로 잡힌 것» 안에서만 올린다 */
            var famRows = ok.filter(function (r) { return r.fam; }), famCan = {};
            if (famRows.length) grabP = grabP.then(function () {
              var want = {}, live = {}, on = {};
              Object.keys(famBase).forEach(function (k) { want[k] = famBase[k]; });
              famRows.forEach(function (r) { want[r.key] = (want[r.key] || 0) + r.can; on[r.fam] = 1; });
              var t = famSpread(want, famAll, IDX).t;
              Object.keys(IDX).forEach(function (k) { if (famOf(k)) { live[k] = {}; Object.keys(IDX[k]).forEach(function (p) { live[k][p] = IDX[k][p]; }); } });
              return Object.keys(t).filter(function (k) { return IDX[k] && on[famOf(k).name] && !IDX[k].free && t[k] > 0; }).reduce(function (pr, k) {
                return pr.then(function () {
                  var row = IDX[k], nm = famName(row);
                  return freshRow(row).then(function (f) {
                    live[k].mine = f.mine;
                    var goal = Math.min(t[k], f.mine + ((row.locked || row.closed || !row.co) ? 0 : f.left));
                    if (goal <= f.mine) return;
                    return qpost({ do: 'set', tab: whTab(row), nkey: row.key, co: row.co, val: goal, name: row.name, how: 'pop' })
                      .then(function () { return freshRow(row); })
                      .then(function (g) { live[k].mine = g.mine; grabLog.push(nm + ' 잡기 ' + f.mine + '→' + g.mine); });
                  }).catch(function (e) { live[k].mine = 0; grabLog.push(nm + ' 잡기 실패 — ' + (e.message || e) + ' (그만큼 안 올림)'); });
                });
              }, Promise.resolve()).then(function () {
                var u = {}; Object.keys(famBase).forEach(function (k) { u[k] = famBase[k]; });
                famRows.forEach(function (r) { famCan[r.key] = famTake(u, r.key, r.can, famHeld, live, no.map[r.key] && no.map[r.key].each); });
              });
            });
            grabP.then(function () {
              var trimmed = [];
              list = ok.map(function (r) {
                if (r.fam) {
                  var fq = famCan[r.key] || 0;
                  if (fq < r.can) { trimmed.push(r.name + ' ' + r.can + '→' + fq); if (deny.indexOf(r.name) < 0) deny.push(r.name); }
                  return { name: r.name, qty: fq };
                }
                if (!(r.key in gotAdd)) return { name: r.name, qty: r.can };          // 잡을 몫이 없던 상품(여유로만 올림)
                var cap = r.spare + gotAdd[r.key], q = Math.min(r.can, cap);
                var each = (no.map[r.key] && no.map[r.key].each) || null;
                if (each && each.length && q < r.can) { var rem = q, fit = 0; each.forEach(function (n) { if (n <= rem) { rem -= n; fit += n; } }); q = fit; }
                if (q < r.can) { trimmed.push(r.name + ' ' + r.can + '→' + q); if (deny.indexOf(r.name) < 0) deny.push(r.name); }   // 다 못 올리는 상품 → 합포장 짝 막기
                return { name: r.name, qty: q };
              }).filter(function (x) { return x.qty > 0; });
              if (trimmed.length) grabLog.push('↓ 잡은 만큼만 올림: ' + trimmed.join(', '));
              if (!list.length) return { done: [], miss: [], left: '-' };
              return sheetPost('back', list, { deny: deny });
            }).then(function (j) {
              if (grabLog.length) j.done = j.done || [];
              bb.disabled = false; bb.textContent = o2;
              el('qtyb-uplog').innerHTML = '<b>올린 것</b><br>'
                + (j.done.length ? j.done.map(function (d) { return '· ' + esc(d.name) + ' — ' + d.moved + '줄 (' + d.units + '개)'; }).join('<br>') : '없음')
                + (j.miss.length ? ('<br><br><b style="color:#b91c1c">못 올린 것</b><br>' + j.miss.map(function (d) { return '· ' + esc(d.name) + ' ' + d.want + '개'; }).join('<br>')) : '')
                + '<br><br>당일에 있는 주문 <b>' + j.left + '줄</b>'
                + (grabLog.length ? '<br><br><b>창고 잔여에서 잡은 것</b><br>' + grabLog.map(esc).join('<br>') : '');
            }, function (e) {
              bb.disabled = false; bb.textContent = o2;
              el('qtyb-uplog').innerHTML = '<span style="color:#b91c1c">' + esc(e.message || e) + '</span>'
                + (e.broken ? '<br>🔄 3초 뒤 재고 없음을 다시 읽어 실제로 옮겨졌는지 보여 드립니다…' : '');
              if (e.broken) { bb.disabled = true; window.__QTYB_NOAUTO = true; setTimeout(function () { el('qtyb-none').click(); }, 3000); }
            });
          };
        }, function (e) {
          b.disabled = false; b.textContent = old;
          stat('시트를 못 읽음');
          alert(e.message || e);
        });
    };
    /* 🧾 점검 — 잡은 것 대비 쓴 것을 훑는다. 창고를 안 긁었으면 긁고 나서 센다. */
    /* 🧾 수량 점검 — «오늘 날짜 시트에 실제로 나간 수량» 을 제 손으로 읽어
       잡은 수량을 넘치지 않는지 본다(홍팀장 2026-09-28). 가져오기와 엮지 않는다. */
    el('qtyb-check').onclick = function () {
      var b = this, old = b.textContent;
      b.disabled = true; b.textContent = '세는 중…';
      var day = dayTab();
      var go = idxReady();   // ⚡ 일부만 긁은 판이면 전부 긁는다(2분 안 창고는 재사용)
      go.then(function () { return loadMy(); })
        .then(function () { return tallyTab(day).catch(function () { return null; }); })
        .then(function (done) {
          DONE_OK = !!done; DONE_TAB = day; DONE_LINES = done ? done.lines : 0;
          done = done || { map: {}, lines: 0 };
          SHEET_DONE = Object.keys(done.map)
            .map(function (k) { return done.map[k].name + '\t' + done.map[k].qty; }).join('\n');
          var dEl = el('qtyb-done'); if (dEl) dEl.value = SHEET_DONE;   // 🔴 전에 채워진 칸이 남아 옛 값으로 세던 것
          stat(DONE_OK ? (day + ' 시트 ' + done.lines + '줄 · 상품 ' + Object.keys(done.map).length + '개')
                       : ('⚠️ ' + day + ' 시트를 못 읽음'));
          checkPaint();
        })
        .then(function () { b.disabled = false; b.textContent = old; },
              function (e) { b.disabled = false; b.textContent = old; alert(e.message || e); });
    };
    /* ↩️ 구해진 것 당일로 — 대기를 받았거나 증량이 됐을 때. 상품명·수량만 적으면
       「재고 없음」 에서 그 수량만큼 위에서부터 「당일」 로 올라간다(줄은 안 쪼갠다).
       시트 창을 열 일이 없게 여기서 바로 보낸다(홍팀장 2026-09-28). */
    if (el('qtyb-back')) el('qtyb-back').onclick = function () {
      var box = el('qtyb-out');
      box.innerHTML = '<div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:9px;padding:10px 12px;margin:8px 0">'
        + '<b>↩️ 구해진 것 당일로</b>'
        + '<div class="mut" style="margin:3px 0 6px">상품명과 수량을 적으세요 — 「재고 없음」 에서 그 수량만큼 「당일」 로 올라갑니다. '
        + '창고를 앞에 붙여도 되고 안 붙여도 됩니다.</div>'
        + '<textarea id="qtyb-backin" style="height:96px" placeholder="연안 급냉 갓성비 암게 1kg&#9;20&#10;초대왕 반건조 갑오징어 500g급&#9;5"></textarea>'
        + '<div style="margin-top:7px"><button class="pri" id="qtyb-backgo">↩️ 당일로 되돌리기</button></div>'
        + '<div class="mut" id="qtyb-backlog" style="margin-top:6px"></div></div>';
      el('qtyb-backgo').onclick = function () {
        var parsed = parseNeed(el('qtyb-backin').value);
        var list = Object.keys(parsed.map).filter(function (k) { return k.indexOf('#raw:') !== 0; })
          .map(function (k) { return { name: parsed.map['#raw:' + k] || k, qty: parsed.map[k] }; });
        if (!list.length) { alert('읽을 줄이 없습니다. 「상품명 <탭> 수량」 으로 적어 주세요.'); return; }
        if (!confirm('「재고 없음」 에서 「당일」 로 되돌립니다 — ' + list.length + '건\n\n'
            + list.slice(0, 15).map(function (r) { return '· ' + r.name + ' ' + r.qty + '개'; }).join('\n'))) return;
        var btn = this, old = btn.textContent;
        btn.disabled = true; btn.textContent = '되돌리는 중…';
        sheetPost('back', list).then(function (j) {
          btn.disabled = false; btn.textContent = old;
          el('qtyb-backlog').innerHTML =
            '<b>올린 것</b><br>' + (j.done.length
              ? j.done.map(function (d) { return '· ' + esc(d.name) + ' — ' + d.moved + '줄 (' + d.units + '개)'; }).join('<br>')
              : '없음')
            + (j.miss.length ? ('<br><br><b style="color:#b91c1c">못 올린 것</b> — 재고 없음에 그 수량으로 맞는 줄이 없습니다<br>'
                + j.miss.map(function (d) { return '· ' + esc(d.name) + ' ' + d.want + '개'; }).join('<br>')) : '')
            + (j.errs.length ? ('<br><br><b style="color:#b91c1c">오류</b><br>' + j.errs.map(esc).join('<br>')) : '')
            + '<br><br>당일에 있는 주문 <b>' + j.left + '줄</b>';
        }, function (e) {
          btn.disabled = false; btn.textContent = old;
          el('qtyb-backlog').innerHTML = '<span style="color:#b91c1c">시트에 보내지 못했습니다 — ' + esc(e.message || e) + '</span>';
        });
      };
    };
    huntPaint();               // 아침에 담아 둔 «구해야 할 것» 을 열 때마다 다시 보여 준다
    var kept = needLoad();     // 아까 붙여넣은 필요수량이 있으면 다시 채워 둔다
    if (kept) el('qtyb-in').value = kept.text;
    return p;
  }


  function stat(t) { var s = el('qtyb-stat'); if (s) s.textContent = t; }

  /* 💾 예약을 이 브라우저에 적어 둔다 (2026-10-22) — 수량 웹에서 검색을 하거나 창고 탭을 누르면 페이지가 새로 떠서
        패널과 타이머가 통째로 날아간다(09:27 알도루묵 감시가 그렇게 끊겼다 — 「탭을 닫지 마라」만으로는 모자랐다).
        북마크릿을 다시 누르면 적어 둔 예약을 그대로 이어 받아 감시를 다시 시작한다. */
  function saveWatch(list, until) {
    try {
      if (!list || !list.length) localStorage.removeItem('qtybWatch');
      else localStorage.setItem('qtybWatch', JSON.stringify({ until: until, list: list }));
    } catch (e) {}
  }
  function loadWatch() {
    try {
      var o = JSON.parse(localStorage.getItem('qtybWatch') || 'null');
      if (o && o.list && o.list.length && (!o.until || Date.now() < o.until)) {
        /* ✂️ 꼬리말 붙은 옛 키(…품절안풀림)는 제 키로 고치고 같은 상품은 큰 수량 한 줄로 (2026-11-10) */
        var by = {}, out = [];
        o.list.forEach(function (w) {
          if (!w || !w.key) return;
          var ck = nk(dropTail(w.name || '')) || w.key;
          if (ck !== w.key && /품절안풀림$|수량최신화전$|안풀림$/.test(w.key)) w.key = ck;
          var p = by[w.key];
          if (p) { if ((w.avg || 0) > (p.avg || 0)) p.avg = w.avg; if (!w.notBefore) delete p.notBefore; return; }
          by[w.key] = w; out.push(w);
        });
        return out;
      }
    } catch (e) {}
    return null;
  }

  /* 🌙 내일 몫 미리 잡기 (2026-10-07 홍팀장 「보고서 쓸 때쯤 수량 잡기 오픈될 텐데, 일주일 동안 꾸준히 판매되는 상품은
        수량을 좀 잡아 볼까」 → 「평균으로 잡아. 못 팔 것 같으면 빨리 풀면 돼」).
     · 최근 날짜 시트 6곳(주문 30줄 이상인 날만 — 휴일·반쪽 날은 건너뜀)을 읽어, 6일 «매일» 나간 상품만 고른다.
     · 잡을 양 = 6일 평균(반올림). 이미 잡아 두고 안 쓴 몫(잡음 − 사용)은 빼고 모자란 만큼만 더 잡는다. 잔여를 넘지 않는다.
     · 연어·홍어는 대조와 같은 규칙으로 대표 줄(몸뱃살연어 1kg 등)에 합쳐서 센다.
     · 넉넉(안 잡아도 되는 상품)·잠긴 줄(품절·안 풀림)·총수량 0·당일 상품·잡기 칸 없는 줄은 뺀다.
     잡은 것은 다음 날 대조에서 «잡아 둔 여유» 로 먼저 쓰이고, 안 나가면 마감 1시간 전 「풀어야」 경고가 뜬다. */
  var SAENG_MIN_DAYS = 2, SAENG_MIN_AVG = 5;   // 🐟 생물: 6일 중 2일 이상 나갔고 나간 날 평균 5개 이상이면 잡는다
  var PRE_DAYS = 6, PRE_MIN_LINES = 30, PRE_UNTIL_H = 10, PRE_EVERY_MS = 5 * 60000;
  /* ⚡ 📌 지금 잡기 감시는 10초마다, 그 상품 창고만 캐시 없이 다시 읽는다 (2026-10-27 홍팀장 「바지락 400개 팔고 50개밖에 못 나간다 —
        나왔음요 튀어나오자마자 목숨 걸고 수량 잡아야 한다」). 5분 간격 + 18곳 전부 긁기(30초)로는 늦다.
        🌙 내일 몫 예약(fast 없음)은 예전대로 5분. 창고를 모르는 상품이 섞이면 그 회차만 전부 긁는다. */
  var FAST_MS = 10000;
  /* 🌃 밤(19시~06시)엔 1분 간격 — 남의 서버를 밤새 10초마다 두드리지 않는다. 📌 감시는 «다음 날 19시»까지 (10시 마감이면 늦게 풀린 걸 놓친다) */
  var FAST_DAY_H = [6, 19], FAST_NIGHT_MS = 60000, FAST_UNTIL_H = 19;
  function kstHour() { return new Date(Date.now() + 9 * 3600000).getUTCHours(); }
  /* 🐟 🌙 에서 넘어온 당일 상품은 오늘 줄에 잡으면 안 된다 — 내일 몫인데 오늘 판 잔여에 잡힌다. 다음 날 06시부터 본다. */
  function notYet(w) { return !!(w && w.notBefore && Date.now() < w.notBefore); }
  /* 🐟 당일 상품 감시 시작 시각 (2026-11-18 호래기 못 잡음) — 예전엔 🌙 를 언제 눌러도 «다음 날 06시» 였다.
        아침(06~16시)에 누르면 오늘 판이 바로 그 판인데 내일 06시까지 묶여, 09시대에 인천 연안 생물 호래기 50개가
        열렸다 닫히는 동안 감시가 한 번도 안 봤다. → 06~16시엔 지금부터, 그 밖(저녁·새벽)엔 다음 06시부터. */
  function dayWatchFrom() { var h = kstHour(); return (h >= 6 && h < 16) ? 0 : nextMorningMs(); }
  /* ⛔→🔁 2026-11-18 오전 「대기·증량 걸린 건 수동 잡기에서 빼라」를 넣었다가 같은 날 뒤집음 — 홍팀장 「8시 반부터 대기 켜 놓고
        기다렸는데 남들이 다 잡아서 하나도 못 잡았다, 호래기는 대기도 6번째」. 대기만으로는 열리는 순간 직접 잡는 업체에 밀린다.
        → 대기·증량이 걸려 있어도 열릴 때까지 감시하고, 잡으면 그만큼 대기·증량을 바로 무른다(unAfterGrab).
          열렸다 다 나가면 감시를 접고 대기, 앞 대기가 많으면 증량까지(fallback). */
  function nextMorningMs() {
    var k = new Date(Date.now() + 9 * 3600000);
    return Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() + (k.getUTCHours() >= 6 ? 1 : 0), 6) - 9 * 3600000;
  }

  /* ⏳ 예약 — 아직 안 열린 상품을 5분마다 보고, 열리면 평균만큼 잡는다 (2026-10-07 홍팀장
        「끝나고 저 버튼 눌러 놓으면 수량 열리는 거 확인해서 자동으로 잡아 줄 수 있어?」).
     · [🌙] 확인창에서 이미 승인받은 목록만 잡는다 — 잡을 때 다시 묻지 않는다.
     · 이 탭이 켜져 있어야 돈다(숨은 탭도 됨). 다음 날 10시가 지나면 그만둔다 — 그 뒤는 아침 대조가 맡는다.
     · 북마크릿을 다시 눌러도 같은 예약이 두 번 돌지 않게 창 하나에 타이머 하나만 둔다. */
  function preWatch(waits) {
    /* 📌 이미 돌고 있는 예약이 있으면 «합친다» (2026-10-22) — 새로 걸 때 앞서 걸어 둔 것이 조용히 취소되면 안 된다.
          [🌙] 내일 몫 예약과 [📌] 지금 잡기 감시가 같은 타이머를 쓴다. */
    /* 📌 감시는 수동 잡기 한 줄기뿐이다 (2026-10-28 홍팀장 「저기에 있는 것만 계속 돌리고 — 중복되어 있다 보니 겹칠 거 같다」).
          🌙 에서 안 열려 넘어온 것도, 적어 둔 옛 예약(5분짜리)도 전부 📌 로 묶고 같은 상품은 한 줄(큰 수량)로 합친다. */
    waits = (function (src) {
      var by = {}, out = [];
      (src || []).forEach(function (w) {
        if (!w || !w.key) return;
        var o = by[w.key];
        if (o) { if ((w.avg || 0) > (o.avg || 0)) o.avg = w.avg; return; }
        w.fast = 1; by[w.key] = w; out.push(w);
      });
      return out;
    })(waits);
    if (window.__QTYB_PRE && window.__QTYB_PRE_ADD) { window.__QTYB_PRE_ADD(waits); return; }
    if (window.__QTYB_PRE) clearInterval(window.__QTYB_PRE);
    var k = new Date(Date.now() + 9 * 3600000);                   // 한국 시간
    var until = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() + (k.getUTCHours() >= PRE_UNTIL_H ? 1 : 0), PRE_UNTIL_H) - 9 * 3600000;
    if (waits.some(function (w) { return w.fast; }))                 // 📌 = 다음 날 19시까지
      until = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() + 1, FAST_UNTIL_H) - 9 * 3600000;
    var left = waits.slice(), log = [], busy = false, lastSlow = 0;
    /* 🔥 1초 감시 + 공지 감시 (2026-10-27 홍팀장 「10초 동안 못 잡을 수도 있다 / 공지 뜨면 사람들은 바로 움직인다 — 그 공지를 체크해서 바로 움직여야」)
          · 📌 상품 줄을 do=row(30ms·1.5KB)로 **1초마다** 직접 본다 — 잔여가 생기는 순간 잡는다.
          · 수량 웹 실시간 공지(infolive.php?hist=1, 재입고·출시 «총수량 N»)를 **2초마다** 본다 — 📌 상품 이름이 든 새 공지가 뜨면
            90초 동안 **0.25초 간격**으로 몰아친다.
          · 잡은 만큼 내 대기를 무른다 — 대기 자동 배정(wait:auto)까지 받으면 두 번 들어온다.
          · 06~19시만(밤엔 위 1분 확인이 맡는다). 창고 판 바뀜·잠김은 10초 확인(scanWatch)이 IDX 를 고친다. */
    var HOT_MS = 1000, BURST_MS = 250, BURST_FOR = 90000, NT_MS = 2000;
    var hotT = null, hotBusy = false, lastHot = 0, burstUntil = 0, lastNt = 0, ntTop = 0;
    /* 🔴 2026-11-18 통통 생굴 1kg(300개 열림 → 배들어오는날 205 등 다른 업체가 다 가져감, 우리 0) —
          잠긴 줄은 우리 칸(co)이 비어 와서 1초 감시 대상에서 빠졌고, 10초 창고 긁기가 «열림» 을 볼 때까지 아무도 안 봤다.
          → 잠긴 줄도 1초마다 do=row 로 보고, 잔여가 생기면 다른 줄의 우리 회사 값으로 바로 잡는다. */
    function coRow(row) {
      if (!row) return null;
      if (row.co) return row;
      var c = '';
      Object.keys(IDX || {}).some(function (kk) { if (IDX[kk] && IDX[kk].co) { c = IDX[kk].co; return true; } return false; });
      return c ? Object.assign({}, row, { co: c }) : null;
    }
    function hotItems() { return left.filter(function (w) { return w.fast && !notYet(w) && IDX && IDX[w.key] && coRow(IDX[w.key]); }); }
    /* 🔁 잡았으면 같은 몫의 내 대기·증량을 바로 무른다 (2026-11-18 홍팀장 「바로 무르면 되는데」) — 대기 먼저, 남으면 증량 */
    function unAfterGrab(f, add) {
      var un = Math.min(add, f.wait);
      var p = (un > 0 && f.waitList.length)
        ? unN('unwait', f.waitList, un).then(function () { log.push('·   대기 ' + un + '개 무름(두 번 받지 않게)'); }, function (e) { log.push('·   ⚠️ 대기 무르기 실패 — ' + (e.message || e) + ' · 수량 웹에서 대기 확인'); })
        : Promise.resolve();
      var um = Math.min(Math.max(0, add - un), f.more);
      if (um > 0 && f.moreList.length)
        p = p.then(function () { return unN('unmore', f.moreList, um); }).then(function () { log.push('·   증량 ' + um + '개 무름(두 번 받지 않게)'); }, function (e) { log.push('·   ⚠️ 증량 무르기 실패 — ' + (e.message || e) + ' · 수량 웹에서 증량 확인'); });
      return p;
    }
    /* 🛑 열렸다가 다 팔렸으면 감시를 접고 대기·증량으로 넘긴다 (2026-11-18 홍팀장 「누가 한번 다 잡으면 더 들어와서 잡을 확률은
          아주 희박 — 차라리 증량이나 대기를 걸어놓는 게 좋은데, 대기도 너무 많으면 차라리 증량을 요청」).
          · 판정: 총수량 > 0 · 잔여 0 · 잠김 아님 (= 한 번 열렸고 남이 다 가져감)
          · 모자란 몫만큼 대기(이미 그만큼 있으면 안 건다) — 🔴 대기는 무르지 않는다(11-12 규칙)
          · 우리 대기 앞에 남의 대기가 AHEAD_MORE개 이상이면 증량도 같이 요청(증량 총량 = 모자란 몫) */
    var AHEAD_MORE = 20;
    function soldOut(f) { return f.total > 0 && f.left === 0 && f.open; }
    /* 🔁 2026-11-27 홍팀장 「제철 대방어 필렛 500g 필요해서 감시 돌린 건데 대기 500 걸었다고 감시를 내려 버렸네」 —
          다 나갔을 때 대기·증량은 «한 번» 걸고, 감시는 그대로 둔다(재입고·증량 풀림·누가 무르면 바로 잡는다).
          잡으면 unAfterGrab 이 그만큼 대기·증량을 무른다. 감시를 끝내는 건 «다 찼다»·[예약 취소]·기한뿐. */
    function fallback(w, row, f, need) {
      if (left.indexOf(w) < 0 || w.fb) return;         // 1초·10초 감시가 같은 줄에 대기를 두 번 걸지 않게
      w.fb = Date.now();
      var hm = hhmm(), p = Promise.resolve(), msg = [];
      if (f.wait < need)
        p = p.then(function () { return qpost({ do: 'wait', tab: whTab(row), nkey: row.key, co: row.co, qty: need }); })
          .then(function () { msg.push('대기 ' + f.wait + '→' + need); }, function (e) { msg.push('⚠️ 대기 실패(' + (e.message || e) + ')'); });
      else msg.push('대기 ' + f.wait + ' 유지');
      if (f.ahead >= AHEAD_MORE && f.more < need)
        p = p.then(function () { return qpost({ do: 'more', tab: whTab(row), nkey: row.key, co: row.co, qty: need, why: '대기 앞 ' + f.aheadN + '곳 ' + f.ahead + '개 — 증량 부탁드립니다' }); })
          .then(function () { msg.push('증량 ' + f.more + '→' + need + ' (앞 대기 ' + f.aheadN + '곳 ' + f.ahead + '개)'); }, function (e) { msg.push('⚠️ 증량 실패(' + (e.message || e) + ')'); });
      return p.then(function () {
        log.push('· 🛑 ' + hm + ' ' + w.name + ' — 총 ' + f.total + '개 다 나감 → ' + msg.join(' · ') + ' · 감시는 계속(풀리면 바로 잡음)');
        try { if (window.Notification && Notification.permission === 'granted') new Notification('🛑 다 나갔습니다 — 대기·증량 걸고 계속 감시', { body: w.name + ' ' + msg.join(' · '), tag: 'qtyb-out' }); } catch (e) {}
        paint(hm + ' ' + w.name + ' 다 나감 → 대기·증량 + 감시 계속');
      });
    }
    function ntCheck() {
      if (Date.now() - lastNt < NT_MS) return;
      lastNt = Date.now();
      fetch(useUrl() + 'infolive.php?hist=1', /* 12-30 수량 웹 /gw2/qty/ 이사 — 고정 /qty/ 금지 */ { cache: 'no-store', credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (j) {
        var list = (j && j.list) || [], top = list.length ? +list[0].srl || 0 : 0;
        if (!ntTop) { ntTop = top; return; }                       // 처음 본 판 = 기준선
        var fresh = list.filter(function (n) { return +n.srl > ntTop; });
        ntTop = Math.max(ntTop, top);
        var hit = fresh.filter(function (n) {
          var t = String((n.head || '') + ' ' + (n.rest || '')).replace(/\s+/g, '').toUpperCase();
          return hotItems().some(function (w) { return t.indexOf(w.key) >= 0 || t.indexOf(String(w.name).replace(/\s+/g, '').toUpperCase()) >= 0; });
        });
        if (hit.length) {
          burstUntil = Date.now() + BURST_FOR;
          log.push('· 📢 ' + hit[0].at + ' 공지 — ' + String(hit[0].rest || hit[0].head).slice(0, 80) + ' → 0.25초 몰아치기');
          try { if (window.Notification && Notification.permission === 'granted') new Notification('📢 공지 떴습니다 — 잡는 중', { body: String(hit[0].rest || '').slice(0, 100), tag: 'qtyb-nt' }); } catch (e) {}
          paint(hhmm() + ' 공지 감지 — 몰아치는 중');
        }
      }).catch(function () {});
    }
    function hotRun() {
      var hh = kstHour();
      if (hh < FAST_DAY_H[0] || hh >= FAST_DAY_H[1]) return;
      var items = hotItems(); if (!items.length) return;
      ntCheck();
      var gap = Date.now() < burstUntil ? BURST_MS : HOT_MS;
      if (hotBusy || Date.now() - lastHot < gap - 30) return;
      hotBusy = true; lastHot = Date.now();
      items.reduce(function (pr, w) {
        return pr.then(function () {
          var row = coRow(IDX[w.key]);
          if (!row) return;
          return freshRow(row).then(function (f) {
            var spare = Math.max(0, f.mine - Math.max(f.used, w.outToday || 0));
            var need = Math.max(0, w.avg - spare);
            if (!need) { if (left.indexOf(w) >= 0) left.splice(left.indexOf(w), 1); dropFromGrabBox([w.key]); log.push('· ' + hhmm() + ' ' + w.name + ' — 여유 ' + spare + '개, 다 찼습니다'); paint('다 찼습니다'); return; }
            /* 🔇 잠긴 동안엔 잡기(set)를 안 보낸다 — 읽기(do=row)만 1초마다. 예전엔 잔여가 보이면 잠겨 있어도 1초마다 set 을 던져 거절당했다 */
            if (!f.open) return;
            var add = Math.min(need, f.left);
            if (add <= 0) { if (soldOut(f)) return fallback(w, row, f, need); return; }
            var hm = hhmm();
            return qpost({ do: 'set', tab: whTab(row), nkey: row.key, co: row.co, val: f.mine + add, name: row.name, how: 'pop' })
              .then(function () {
                log.push('· 🔥 ' + hm + ' ' + w.name + ' ' + f.mine + ' → ' + (f.mine + add) + (add < need ? ' (잔여 부족, ' + (need - add) + '개 더 기다림)' : ''));
                try { if (window.Notification && Notification.permission === 'granted') new Notification('📌 수량 잡았습니다', { body: w.name + ' ' + (f.mine + add) + '개 (' + hm + ')', tag: 'qtyb-grab' }); } catch (e) {}
                return unAfterGrab(f, add);
              }).then(function () { paint(hm + ' 잡음'); });
          }).catch(function (e) { try { console.debug('[qtyb] 1초 감시 못 잡음', w.name, e && e.message || e); } catch (_) {} });   // 한 상품이 거절돼도 다음 상품은 본다
        });
      /* 🔇 못 잡은 회차는 패널에 안 적는다 (2026-10-28 홍팀장 「못 구한 건 안 궁금하니까 메시지 띄우지 마」) —
         품절·안 풀림 줄은 열릴 때까지 1초마다 «품절·마감이거나 사다리타기 중» 으로 거절돼 「잡은 것」 칸이 같은 줄로 도배됐다.
         재시도는 그대로(열리는 순간 잡아야 한다), 잡은 것만 남긴다. */
      }, Promise.resolve()).catch(function (e) { try { console.debug('[qtyb] 1초 감시 못 잡음', e && e.message || e); } catch (_) {} })
        .then(function () { hotBusy = false; });
    }
    function untilTxt() { var t = new Date(until + 9 * 3600000), k = new Date(Date.now() + 9 * 3600000); return (t.getUTCDate() === k.getUTCDate() ? '오늘 ' : '내일 ') + t.getUTCHours() + '시'; }
    function anyFast() { return left.some(function (w) { return w.fast; }); }
    /* ⚡ 빠른 회차 = 기다리는 상품이 있는 창고만 캐시 없이 직접 읽어 IDX 를 고친다. 창고를 모르는 게 있으면 전부 긁기 */
    function scanWatch() {
      var tabs = {}, unknown = false;
      left.forEach(function (w) { var t = WHMAP[w.key] || (IDX && IDX[w.key] && whTab(IDX[w.key])); if (t) tabs[t] = 1; else unknown = true; });
      if (unknown || !haveIdx()) return scanAll();
      var seen = {};
      return Object.keys(tabs).reduce(function (pr, t) {
        return pr.then(function () {
          return fetchSec(t).then(function (rows) {
            SCAN_CACHE[t] = { at: Date.now(), rows: rows };
            rows.forEach(function (r) { if (r && r.key) { IDX[r.key] = r; WHMAP[r.key] = t; seen[r.key] = 1; } });
          });
        });
      }, Promise.resolve()).then(function () {
        /* 🔴 창고 탭은 날짜 숫자가 붙어 판이 바뀐다(단독(유)28 → 29). 그 탭에서 상품이 안 보이면 전부 긁어 새 탭을 찾는다 */
        if (left.some(function (w) { return !seen[w.key]; })) { left.forEach(function (w) { delete WHMAP[w.key]; }); SCAN_CACHE = {}; return scanAll(); }
      });
    }
    window.__QTYB_PRE_ADD = function (more) {
      var n = 0;
      /* 🔴 2026-10-28 고침: 예전엔 «새 📌 상품» 은 목록에 안 들어가고 «이미 있던 🌙 상품» 이 한 번 더 들어갔다
            (else 가 old 가 아니라 fast 에 붙어 있었다) — 같은 상품이 두 번 돌아 겹쳐 잡힐 뻔했다. 이제 키 하나에 줄 하나. */
      (more || []).forEach(function (w) {
        w.fast = 1;
        var old = left.filter(function (x) { return x.key === w.key; })[0];
        /* 🔴 2026-11-18: 📌 로 다시 건 상품(notBefore 없음)은 옛 🌙 줄의 «내일 06시부터» 를 지운다 — 남겨 두면 지금 걸어도 하루 종일 안 본다 */
        if (old) { if (w.avg > old.avg) { old.avg = w.avg; n++; } old.fast = 1; if (!w.notBefore) delete old.notBefore; }
        else { left.push(w); n++; }
        var k2 = new Date(Date.now() + 9 * 3600000);   // 📌 마감은 다음 날 19시
        until = Math.max(until, Date.UTC(k2.getUTCFullYear(), k2.getUTCMonth(), k2.getUTCDate() + 1, FAST_UNTIL_H) - 9 * 3600000);
      });
      paint(hhmm() + ' 기다릴 것 ' + n + '건 더했습니다 — ' + (anyFast() ? '⚡ ' + (FAST_MS / 1000) + '초마다' : '5분마다') + ' 확인합니다');
    };
    function paint(msg) {
      var d = el('qtyb-prew');
      if (!d) {
        var out = el('qtyb-out'); if (!out) return;
        d = document.createElement('div'); d.id = 'qtyb-prew';
        d.style.cssText = 'background:#fffbeb;border:1px solid #fde68a;border-radius:9px;padding:8px 10px;margin:8px 0;font-size:12.5px';
        out.parentNode.insertBefore(d, out);
      }
      d.innerHTML = '📌 <b>수동 잡기 감시</b> — ' + esc(msg)
        + (left.length ? '<br>기다리는 것: ' + left.map(function (w) { return esc(w.name) + ' ' + w.avg; }).join(' · ') : '')
        + (log.length ? '<br><b>잡은 것</b><br>' + log.map(esc).join('<br>') : '')
        + (left.length ? ' <button id="qtyb-prestop" style="margin-left:6px">예약 취소</button>' : '');
      var s = el('qtyb-prestop');
      if (s) s.onclick = function () { left = []; stop(); paint('취소했습니다'); };
      saveWatch(left, until);                      // 💾 페이지가 새로 떠도 이어 받게 적어 둔다
    }
    function stop() { clearInterval(window.__QTYB_PRE); window.__QTYB_PRE = null; window.__QTYB_PRE_ADD = null; if (window.__QTYB_HOT) { clearInterval(window.__QTYB_HOT); window.__QTYB_HOT = null; } saveWatch(left, until); }
    function tick() {
      if (busy) return;
      if (!left.length) { stop(); paint('다 잡았습니다'); return; }
      if (Date.now() > until) { stop(); paint(new Date(until + 9 * 3600000).getUTCHours() + '시가 지나 그만뒀습니다 — 남은 건 아침 대조에서'); return; }
      var fast = anyFast();
      if (!fast && Date.now() - lastSlow < PRE_EVERY_MS - 5000) return;   // 🌙 만 남았으면 5분 간격 그대로
      var hh = kstHour();
      if (fast && (hh < FAST_DAY_H[0] || hh >= FAST_DAY_H[1]) && Date.now() - lastSlow < FAST_NIGHT_MS - 2000) return;   // 🌃 밤엔 1분
      lastSlow = Date.now();
      busy = true;
      var hm = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', second: fast ? '2-digit' : undefined, hour12: false }).format(new Date());
      paint(hm + ' 확인 중…');
      (fast ? scanWatch() : scanAll()).then(function () {
        if (!haveIdx()) { paint(hm + ' 창고를 못 읽음(로그인 확인) — 5분 뒤 다시'); return; }
        return left.slice().reduce(function (pr, w) {
          return pr.then(function () {
            var row = IDX[w.key];
            if (notYet(w)) return;                                                 // 당일 상품 — 내일 판부터
            if (left.indexOf(w) < 0) return;                                       // 1초 감시가 그 사이 처리함
            if (!row || row.free || row.locked || row.closed || !row.co) return;   // 아직 안 열림
            return freshRow(row).then(function (f) {
              if (left.indexOf(w) < 0) return;
              var spare = Math.max(0, f.mine - Math.max(f.used, w.outToday));
              var need = Math.max(0, w.avg - spare);
              if (!need) { left.splice(left.indexOf(w), 1); dropFromGrabBox([w.key]); log.push('· ' + w.name + ' — 이미 여유 ' + spare + '개, 안 잡음'); return; }
              var add = Math.min(need, f.left);
              if (!f.open) return;
              if (add <= 0) { if (soldOut(f)) return fallback(w, row, f, need); return; }   // 열렸는데 잔여 0 — 다 나갔으면 대기·증량으로
              return qpost({ do: 'set', tab: whTab(row), nkey: row.key, co: row.co, val: f.mine + add, name: row.name, how: 'pop' })
                .then(function () {
                  log.push('· ' + hm + ' ' + w.name + ' ' + f.mine + ' → ' + (f.mine + add) + (add < need ? ' (잔여 부족, ' + (need - add) + '개 덜 잡음)' : ''));
                  /* 🔔 기다리던 수량이 열려서 잡았으면 알린다 (2026-10-22) — 다른 일 하는 중에도 보이게 */
                  try {
                    if (window.Notification && Notification.permission === 'granted')
                      new Notification('📌 수량 잡았습니다', { body: w.name + ' ' + (f.mine + add) + '개 (' + hm + ')', tag: 'qtyb-grab' });
                  } catch (e) {}
                  if (add >= need && left.indexOf(w) >= 0) { left.splice(left.indexOf(w), 1); dropFromGrabBox([w.key]); }   // 덜 잡았으면 계속 기다린다
                  return unAfterGrab(f, add);
                });
            }).catch(function (e) { log.push('· ' + w.name + ' — 실패: ' + (e.message || e)); });
          });
        }, Promise.resolve()).then(function () {
          paint(left.length ? hm + ' 확인 — ' + (anyFast() ? '⚡ ' + (FAST_MS / 1000) + '초 뒤' : '5분 뒤') + ' 다시 봅니다(' + untilTxt() + '까지)' : '다 잡았습니다');
        });
      }).catch(function (e) { paint(hm + ' 실패(' + (e.message || e) + ') — 5분 뒤 다시'); })
        .then(function () { busy = false; });
    }
    window.__QTYB_PRE = setInterval(tick, FAST_MS);
    if (window.__QTYB_HOT) clearInterval(window.__QTYB_HOT);
    window.__QTYB_HOT = setInterval(hotRun, BURST_MS);   // 🔥 0.25초마다 깨어 1초(공지 뒤엔 0.25초) 간격으로 본다
    paint('예약했습니다 — ' + (anyFast() ? '⚡ ' + (FAST_MS / 1000) + '초마다' : '5분마다') + ' 확인합니다(' + untilTxt() + '까지). 이 탭은 켜 두세요.');
    if (anyFast()) setTimeout(tick, 500);   // ⚡ 첫 확인은 바로
  }

  /* 📌 지금 잡기 (2026-10-22 홍팀장 「알도루묵 1팩 이거 35개 필요하거든 — 발주대조에 수량 잡기 기능 만들어 주고
        감시해서 그거 뜨면 잡아줘」) — 대조표·평균을 거치지 않고 적어 넣은 상품을 그 수량만큼 바로 잡는다.
     · 열린 줄은 그 자리에서. 목표는 «여유 N개» — 나간 것(사용)은 빼고 세므로 [🚀 판정대로 실행]의 잡기와 같은 자다.
     · 잠긴 줄(품절·안 풀림·수량최신화 전)과 아직 수량 웹에 줄이 없는 상품은 ⏳ 예약으로 넘겨 5분마다 보고 열리는 즉시 잡는다.
     · 잔여가 모자라 덜 잡힌 것도 예약에 남긴다 — 수량이 더 풀리면 채운다.
     🔴 이름은 완전일치로만 찾는다 — 못 찾으면 비슷한 이름 후보를 같이 보여 준다(한 글자만 달라도 다른 상품). */
  /* 📌 수동 잡기 칸에 줄을 얹는다 (2026-10-28) — 🌙 내일 몫에서 안 열려 못 잡은 것이 여기로 내려온다.
        같은 상품이 이미 적혀 있으면 큰 수량 한 줄로 바꾼다(두 줄로 두면 parseNeed 가 더해 버린다). 수량 웹 꼬리말(품절 안 풀림 등)은 뗀다. */
  function toGrabBox(list) {
    var ta = el('qtyb-grabin'); if (!ta || !list || !list.length) return;
    var lines = String(ta.value || '').split(/\r?\n/).filter(function (s) { return s.trim(); });
    list.forEach(function (x) {
      var nm = dropTail(x.name || '');
      if (nk(nm) !== x.key && nk(x.name) === x.key) nm = x.name;
      var q = x.qty, keep = [];
      lines.forEach(function (ln) {
        var m = parseNeed(ln).map;
        if (m[x.key]) { q = Math.max(q, m[x.key]); return; }
        keep.push(ln);
      });
      keep.push(nm + ' x ' + q);
      lines = keep;
    });
    ta.value = lines.join('\n');
    try { localStorage.setItem('qtybGrabIn', ta.value); ta.dispatchEvent(new Event('input')); } catch (e) {}
  }
  /* ✂️ 다 잡힌(또는 이미 여유가 찬) 상품은 📌 수동 잡기 칸에서 지운다 (2026-10-29 홍팀장 「저 리스트에서도 없어져야지」) —
        칸에 남아 있으면 다 끝난 건지 아직 기다리는 건지 헷갈린다. 덜 잡혀 기다리는 줄은 남긴다. */
  function dropFromGrabBox(keys) {
    var ta = el('qtyb-grabin'); if (!ta || !keys || !keys.length) return;
    var gone = {}; keys.forEach(function (k) { gone[k] = 1; });
    var lines = String(ta.value || '').split(/\r?\n/);
    var keep = lines.filter(function (ln) {
      if (!ln.trim()) return false;
      var ks = Object.keys(parseNeed(ln).map).filter(function (k) { return k.indexOf('#raw:') !== 0; });
      return !(ks.length && ks.every(function (k) { return gone[k]; }));
    });
    if (keep.length === lines.filter(function (s) { return s.trim(); }).length) return;
    ta.value = keep.join('\n');
    try { localStorage.setItem('qtybGrabIn', ta.value); ta.dispatchEvent(new Event('input')); } catch (e) {}
  }
  /* 🧹 패널 뜰 때 한 번 — 칸에 적힌 것 중 이미 여유가 찬 줄을 지운다(읽기만, 잡지 않음) (2026-10-29 「이미 잡은 건 텍스트 날려」) */
  function cleanGrabBox() {
    var ta = el('qtyb-grabin'); if (!ta) return;
    var pn = parseNeed(ta.value || '');
    var keys = Object.keys(pn.map).filter(function (k) { return k.indexOf('#raw:') !== 0; });
    if (!keys.length) return;
    idxReady().then(function () {
      if (!haveIdx()) return;
      var done = [];
      return keys.reduce(function (pr, k) {
        return pr.then(function () {
          var row = IDX[k]; if (!row || !row.co) return;
          return freshRow(row).then(function (f) {
            if (row.kind && row.kind !== '상시') return;   // 🐟 당일 줄 — 오늘 여유로 내일 몫을 지우지 않는다
            if (Math.max(0, f.mine - f.used) >= pn.map[k]) done.push(k);
          }).catch(function () {});
        });
      }, Promise.resolve()).then(function () {
        if (!done.length) return;
        dropFromGrabBox(done);
        stat('🧹 수동 잡기 칸 — 이미 찬 ' + done.length + '건 지움');
      });
    }).catch(function () {});
  }
  function grabNow(btn) {
    var ta = el('qtyb-grabin'); if (!ta) return;
    var pn = parseNeed(ta.value || '');
    var keys = Object.keys(pn.map).filter(function (k) { return k.indexOf('#raw:') !== 0; });
    var box = el('qtyb-grablog');
    function say(h) { if (box) box.innerHTML = h; }
    if (!keys.length) {
      say('<b>📌 「상품명 x 수량」 꼴로 적어 주세요.</b>' + (pn.bad.length ? '<br>못 읽은 줄: ' + pn.bad.map(esc).join(' / ') : ''));
      return;
    }
    var old = btn.textContent;
    btn.disabled = true; btn.textContent = '창고 긁는 중…';
    function fin(h) { btn.disabled = false; btn.textContent = old; if (h != null) say(h); }
    scanAll().then(function () {
      if (!haveIdx()) { fin('<div class="hunt">🔒 창고를 못 읽었습니다 — 수량 웹 로그인을 확인해 주세요.</div>'); return; }
      var now = [], wait = [], miss = [];
      keys.forEach(function (k) {
        var nm = pn.map['#raw:' + k] || k, row = IDX[k], q = pn.map[k];
        if (!row) {
          /* 수량 웹에 줄이 아직 없다 — 열리면 잡으면 되니 예약에 넣고, 오타일 수도 있으니 후보도 같이 보여 준다 */
          var cand = Object.keys(IDX).filter(function (x) { return x.indexOf(k) >= 0 || k.indexOf(x) >= 0; })
            .slice(0, 6).map(function (x) { return IDX[x].name; });
          miss.push({ key: k, name: nm, qty: q, cand: cand });
          wait.push({ key: k, name: nm, qty: q });
          return;
        }
        if (row.locked || row.closed || !row.co) wait.push({ key: k, name: row.name, qty: q });
        else now.push({ key: k, row: row, name: row.name, qty: q });
      });
      btn.textContent = '잡는 중…';
      var log = [], hm = hhmm(), done = [];
      return now.reduce(function (pr, x) {
        return pr.then(function () {
          return freshRow(x.row).then(function (f) {
            var spare = Math.max(0, f.mine - f.used);
            var need = Math.max(0, x.qty - spare);
            if (!need) { done.push(x.key); log.push('✅ ' + x.name + ' — 이미 여유 ' + spare + '개, 안 잡음'); return; }
            var add = Math.min(need, f.left);
            if (add <= 0) {
              wait.push({ key: x.key, name: x.name, qty: x.qty });
              log.push('⏳ ' + x.name + ' — 열렸지만 잔여 0, 기다립니다');
              return;
            }
            return qpost({ do: 'set', tab: whTab(x.row), nkey: x.row.key, co: x.row.co,
                           val: f.mine + add, name: x.row.name, how: 'pop' })
              .then(function () {
                log.push('✅ ' + hm + ' ' + x.name + ' 잡기 ' + f.mine + ' → ' + (f.mine + add)
                  + ' (여유 ' + (spare + add) + '개' + (f.used ? ' · 나간 것 ' + f.used + '개' : '') + ')'
                  + (add < need ? ' — 잔여가 모자라 ' + (need - add) + '개는 기다립니다' : ''));
                if (add < need) wait.push({ key: x.key, name: x.name, qty: x.qty });
                else done.push(x.key);
              });
          }).catch(function (e) { log.push('⚠️ ' + x.name + ' — 실패: ' + (e.message || e)); });
        });
      }, Promise.resolve()).then(function () {
        /* ⏳ 못 잡은 몫은 대기라도 건다 (2026-11-10 홍팀장 「못잡았으면 대기라도 잡아야 되는데 그것도 못해」) —
              잠긴 줄(품절·안 풀림·수량최신화 전)·잔여 0·잔여 모자람 전부. 대기 목표 = 수동 수량 − 여유(잡음−나감).
              🔴 do=wait 의 qty 는 회사 대기 «총량» — 이미 그만큼 걸려 있으면 안 보내고, 모자라면 목표로 올린다(차액만 추가).
              나중에 1초 감시가 잡으면 받은 만큼 대기를 무른다(두 번 받지 않게, 기존 감시 동작). */
        return wait.reduce(function (pr, x) {
          return pr.then(function () {
            var row = IDX[x.key];
            if (!row) { log.push('⚠️ ' + x.name + ' — 수량 웹 줄이 없어 대기 못 검'); return; }
            /* 🔒 잠긴 줄은 우리 칸이 없어 co 가 비어 온다 — 다른 줄의 우리 회사 값을 쓴다 */
            if (!row.co) {
              var anyCo = '';
              Object.keys(IDX).some(function (kk) { if (IDX[kk] && IDX[kk].co) { anyCo = IDX[kk].co; return true; } return false; });
              if (!anyCo) { log.push('⚠️ ' + x.name + ' — 우리 회사 칸을 못 찾아 대기 못 검'); return; }
              row = Object.assign({}, row, { co: anyCo });
            }
            return freshRow(row).then(function (f) {
              var short = Math.max(0, x.qty - Math.max(0, f.mine - f.used));
              if (!short) return;
              if (f.wait >= short) { log.push('⏳ ' + x.name + ' — 대기 ' + f.wait + '개 이미 걸려 있음 · 열리면 감시가 잡고 그만큼 무름'); return; }
              return qpost({ do: 'wait', tab: whTab(row), nkey: row.key, co: row.co, qty: short })
                .then(function () { return freshRow(row); })
                .then(function (g) {
                  log.push((g.wait >= short ? '⏳ ' : '⚠️ ') + hm + ' ' + x.name + ' 대기 ' + f.wait + ' → ' + g.wait + '개'
                    + (g.wait >= short ? '' : ' (목표 ' + short + ' — 수량 웹에서 확인)'));
                });
            }).catch(function (e) { log.push('⚠️ ' + x.name + ' — 대기 실패: ' + (e.message || e)); });
          });
        }, Promise.resolve());
      }).then(function () {
        dropFromGrabBox(done);
        if (wait.length) {
          preWatch(wait.map(function (x) { return { key: x.key, name: x.name, avg: x.qty, outToday: 0, fast: 1 }; }));
          try { if (window.Notification && Notification.permission === 'default') Notification.requestPermission(); } catch (e) {}
        }
        fin(log.map(esc).join('<br>')
          + (wait.length ? (log.length ? '<br>' : '') + '<b>⏳ 열릴 때까지 지켜봅니다</b> (⚡ ' + (FAST_MS / 1000) + '초마다 · 이 탭 켜 두세요) — '
              + wait.map(function (x) { return esc(x.name) + ' ' + x.qty + '개'; }).join(' · ') : '')
          + (miss.length ? '<br><b>🔎 수량 웹에 아직 줄이 없는 이름</b> — 이름이 틀렸는지 확인해 주세요<br>'
              + miss.map(function (m) {
                  return '· ' + esc(m.name) + ' ' + m.qty + '개'
                    + (m.cand.length ? ' → 비슷한 이름: ' + m.cand.map(esc).join(' / ') : ' (비슷한 이름 없음)');
                }).join('<br>') : '')
          + (pn.bad.length ? '<br>못 읽은 줄: ' + pn.bad.map(esc).join(' / ') : ''));
        stat('📌 수동 잡기 — 잡음 ' + now.length + '건' + (wait.length ? ' · 기다림 ' + wait.length + '건' : ''));
      });
    }).catch(function (e) { fin('<div class="warn">📌 실패 — ' + esc(e.message || e) + '</div>'); });
  }

  /* 🧮 튀는 날 깎기 (2026-10-07 홍팀장 「새우가 10개씩 나가다가 어떤 업체가 특판을 해서 100개가 나갔어,
        그렇다고 평균 늘려서 내일 오바해서 잡으면 안 된다」) — 6일 중앙값의 2배를 넘는 날은 «중앙값×2» 로 깎고 평균을 낸다.
        예) 10·10·10·10·100·10 → 100 을 20 으로 → 평균 12 (그냥 평균이면 25). 깎은 날은 검산 표에 빨갛게 보인다. */
  function preEstimate(seq) {
    var s = seq.slice().sort(function (a, b) { return a - b; });
    var n = s.length, med = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
    var cap = Math.max(1, Math.ceil(med * 2));
    var raw = Math.round(seq.reduce(function (a, b) { return a + b; }, 0) / n);
    var adj = Math.round(seq.reduce(function (a, b) { return a + Math.min(b, cap); }, 0) / n);
    return { raw: raw, adj: adj, cap: cap, med: med };
  }

  /* 🗄 지난 날짜 판매 합계 = Supabase (2026-11-02 홍팀장 「맨날 느리게 시트 다시 읽지 말고, 나 매월 시트 초기화하는 거 알면서 데이터 없음 나오면 내가 이걸 왜 하냐」).
        월 시트는 달마다 비워져 지난달 탭이 사라진다 → 지나간 날은 한 번 읽어 Edge tallyput 으로 남긴다. 오늘은 바뀌는 중이라 늘 시트에서 읽는다.
        🔴 다른 사람 패널은 시트가 달라 섞이면 안 된다 — 마스터 유통 담당 브라우저(stockOn)만 쓴다. 못 읽으면 예전처럼 시트로 간다. */
  function tallyDays(n) {
    var out = [];
    for (var i = 0; i < n; i++) {
      var p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' })
        .format(new Date(Date.now() - i * 86400000)).split('/');
      out.push({ tab: p[1] + p[0], ymd: p[2] + p[1] + p[0] });
    }
    return out;
  }
  function tallyStoreCall(body) {
    body.key = QTY_KEY;
    return fetch(QTY_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); });
  }
  function tallyStoreGet(list) {
    if (!stockOn()) return Promise.resolve({});
    return tallyStoreCall({ action: 'tallyget', days: list.map(function (n) { return n.ymd; }) })
      .then(function (j) { return (j && j.ok && j.days) || {}; }, function () { return {}; });
  }
  function tallyStorePut(n, t) {
    if (!stockOn()) return Promise.resolve();
    var rows = Object.keys(t.map || {}).map(function (k) { return [t.map[k].name, t.map[k].qty]; });
    return tallyStoreCall({ action: 'tallyput', ymd: n.ymd, tab: n.tab, lines: t.lines || 0, rows: rows }).catch(function () {});
  }
  function tallyFromStore(s) {
    var map = {};
    (s.rows || []).forEach(function (r) { map[nk(r[0])] = { name: r[0], qty: r[1], each: null }; });
    return { map: map, lines: s.lines || 0, tab: s.tab };
  }
  /* 하루 한 번, 아직 안 남긴 지난 날을 뒤에서 남긴다 — 🌙 를 안 눌러도 달이 바뀌기 전에 쌓이게 */
  function tallyKeep() {
    if (!stockOn() || !SHEET_ID) return;
    var list = tallyDays(15).slice(1), today = tallyDays(1)[0].ymd;
    try { if (localStorage.getItem('qtybTallyKeep') === today) return; } catch (e) {}
    tallyStoreGet(list).then(function (store) {
      return list.filter(function (n) { return !store[n.ymd]; }).reduce(function (pr, n) {
        return pr.then(function () {
          return tallyTab(n.tab).then(function (t) { return tallyStorePut(n, t); }, function (e) {
            if (e && /찾을 수 없/.test(e.message || '')) return tallyStorePut(n, { lines: 0, map: {} });
            throw e;
          });
        });
      }, Promise.resolve());
    }).then(function () {
      try { localStorage.setItem('qtybTallyKeep', today); } catch (e) {}
    }).catch(function () { /* 못 읽었으면 다음에 패널 뜰 때 다시 */ });
  }

  function preGrab(btn) {
    var old = btn.textContent;
    btn.disabled = true;
    var box = el('qtyb-out');
    function fin(h) { btn.disabled = false; btn.textContent = old; if (h != null) box.innerHTML = h; }
    var names = tallyDays(14);
    /* ✍️ 손으로 추가 칸은 10-28 에 뺐다 — 손으로 잡을 건 📌 수동 잡기에 적는다 */
    var manMap = {};
    var days = [];
    btn.textContent = '판매 기록 읽는 중…';
    /* 📦 「재고 없음」 주문 = 오늘 못 나가서 내일 나가야 하는 몫 (2026-10-12 홍팀장 「평균이랑 아예 상관없이 그 수량만큼 더 잡아」).
          평균 대상(6일 매일 나간 상품)이 아니어도 잡는다. 못 읽으면 예전처럼 평균만. */
    var noneP = tallyTab(CFG.none, CFG.noneStart).then(function (t) {
      var m = {};
      if (t && t.map) Object.keys(t.map).forEach(function (k) { m[k] = t.map[k].qty; m['#raw:' + k] = t.map[k].name; });
      foldAlias(m);
      return m;
    }, function () { return null; });
    /* 🗄 지난 날은 Supabase 기록을 먼저 본다 — 월 시트를 비워도 남고, 시트를 다시 안 읽는다. 오늘만 시트에서 읽는다. */
    var chain = tallyStoreGet(names).then(function (store) {
      return names.reduce(function (pr, n, idx) {
        return pr.then(function () {
          if (days.length >= PRE_DAYS) return;
          var s = idx > 0 ? store[n.ymd] : null;
          if (s) { if (s.lines >= PRE_MIN_LINES) days.push(tallyFromStore(s)); return; }
          stat('🌙 ' + n.tab + ' 읽는 중 (' + days.length + '/' + PRE_DAYS + ')');
          return tallyTab(n.tab).then(function (t) {
            if (t && t.lines >= PRE_MIN_LINES) days.push(t);
            if (idx > 0) tallyStorePut(n, t);
          }, function (e) {                                  // 없는 날(주말·휴일)
            if (idx > 0 && e && /찾을 수 없/.test(e.message || '')) tallyStorePut(n, { lines: 0, map: {} });
          });
        });
      }, Promise.resolve());
    });
    chain.then(function () { return noneP; }).then(function (none) {
      var avgOk = days.length >= PRE_DAYS;
      if (!avgOk && !none) { fin('<div class="warn">🌙 최근 날짜 시트를 ' + days.length + '곳밖에 못 읽었습니다 — ' + PRE_DAYS + '곳이 있어야 «매일 나간 상품» 을 고릅니다. 잠시 뒤 다시 눌러 주세요.</div>'); return; }
      none = none || {};
      btn.textContent = '창고 긁는 중…';
      return scanAll().then(function () {
        if (!haveIdx()) { fin('<div class="hunt">🔒 창고를 못 읽었습니다 — 수량 웹 로그인을 확인해 주세요.</div>'); return; }
        // 날마다 대조와 같은 자로 합친다(연어·홍어 대표 줄)
        var per = avgOk ? days.map(function (t) {
          var m = {};
          Object.keys(t.map).forEach(function (k) { m[k] = t.map[k].qty; m['#raw:' + k] = t.map[k].name; });
          foldAlias(m);
          return m;
        }) : [];
        /* 🏷 날마다 이름 앞 창고명이 붙었다 빠졌다 한다(11-09 「생물 호래기 500g」 / 11-10~ 「연안 생물 호래기 500g」).
              수량 웹에 없는 이름이면, 그 이름으로 끝나는 수량 웹 줄이 딱 하나일 때 그 줄로 합친다(앞 머리 6자 이내만). */
        if (avgOk) {
          var idxKeys = Object.keys(IDX);
          per.forEach(function (m) {
            Object.keys(m).forEach(function (k) {
              if (k.indexOf('#raw:') === 0 || IDX[k]) return;
              var hit = idxKeys.filter(function (ik) { return ik.length > k.length && ik.length - k.length <= 6 && ik.slice(-k.length) === k; });
              if (hit.length !== 1) return;
              var to = hit[0];
              m[to] = (m[to] || 0) + m[k];
              if (!m['#raw:' + to]) m['#raw:' + to] = IDX[to].name || m['#raw:' + k];
              delete m[k]; delete m['#raw:' + k];
            });
          });
        }
        var keys = avgOk ? Object.keys(per[0]).filter(function (k) {
          return k.indexOf('#raw:') !== 0 && per.every(function (m) { return (m[k] || 0) > 0; });
        }) : [];
        /* 🐟 생물은 따로 (2026-11-13 홍팀장 「생물은 안 나와서 못 팔 수도 있는데, 나오면 수량 어느 정도 나가는 건 잡아줘야지」) —
              대상수산이 나와야 파는 호래기처럼 «매일» 이 안 된다. 6일 중 SAENG_MIN_DAYS 일 이상 나갔고
              나간 날 평균이 SAENG_MIN_AVG 개 이상이면 대상, 평균은 나간 날만으로 낸다(안 나온 날 0 을 섞지 않는다). */
        var saeng = {};
        if (avgOk) {
          var seen = {};
          per.forEach(function (m) { Object.keys(m).forEach(function (k) { if (k.indexOf('#raw:') !== 0) seen[k] = 1; }); });
          Object.keys(seen).forEach(function (k) {
            if (keys.indexOf(k) >= 0) return;
            var raw = '';
            per.some(function (m) { raw = m['#raw:' + k] || ''; return raw; });
            if (!/생물/.test(raw || k)) return;
            var sold = per.filter(function (m) { return (m[k] || 0) > 0; });
            if (sold.length < SAENG_MIN_DAYS) return;
            var seq = per.map(function (m) { return m[k] || 0; }).filter(function (q) { return q > 0; }).reverse();
            var est = preEstimate(seq);
            if (est.adj < SAENG_MIN_AVG) return;
            saeng[k] = { raw: raw, seq: seq, est: est };
            keys.push(k);
          });
        }
        // 📦 재고 없음에만 있는 상품도 대상에 넣는다(평균 0 + 재고 없음 수량)
        Object.keys(none).forEach(function (k) { if (k.indexOf('#raw:') !== 0 && none[k] > 0 && keys.indexOf(k) < 0) keys.push(k); });
        // ✍️ 손으로 추가한 상품도 대상에 넣는다(평균·재고 없음에 없어도)
        Object.keys(manMap).forEach(function (k) { if (k.indexOf('#raw:') !== 0 && manMap[k] > 0 && keys.indexOf(k) < 0) keys.push(k); });
        var items = [], skip = [];
        var NOSEQ = { raw: 0, adj: 0, cap: 0, med: 0 };
        keys.forEach(function (k) {
          var sg = saeng[k];
          var row = IDX[k], nm = (avgOk && per[0]['#raw:' + k]) || (sg && sg.raw) || none['#raw:' + k] || manMap['#raw:' + k] || k;
          var daily = avgOk && per.every(function (m) { return (m[k] || 0) > 0; });
          var seq = daily ? per.map(function (m) { return m[k]; }).reverse() : (sg ? sg.seq : []);   // 오래된 날 → 최근
          var est = daily ? preEstimate(seq) : (sg ? sg.est : NOSEQ);
          var nq = none[k] || 0, mq = manMap[k] || 0;
          // 오늘 시트로 나간 수 — «이미 쓴 몫» 은 사용 칸보다 시트가 정본이다(CLAUDE.md 재고 규칙)
          var outToday = (avgOk && days[0].tab === todayTab()) ? (per[0][k] || 0) : 0;
          if (!row) { skip.push(nm + ' (수량 웹에 없음' + (nq ? ' · 재고 없음 ' + nq + '개' : '') + (mq ? ' · 손으로 ' + mq + '개' : '') + ')'); return; }
          if (row.free) { skip.push(nm + ' (넉넉 — 안 잡아도 됨)'); return; }
          /* 🐟 당일 상품도 건다 (2026-11-02 홍팀장 「당일 상품도 수동에 걸든가 해야지, 골뱅이는 잘 나가는데」) — 오늘 줄엔 안 잡고 📌 수동 잡기로 내린다 */
          if (row.kind && row.kind !== '상시') {
            items.push({ key: k, row: row, name: row.name, seq: seq, est: est, none: nq, man: mq, outToday: 0, day: 1, open: false });
            return;
          }
          items.push({ key: k, row: row, name: row.name, seq: seq, est: est, none: nq, man: mq, outToday: outToday,
                       open: !(row.locked || row.closed || !row.co) });
        });
        if (!items.length) { fin('<div class="warn">🌙 잡을 게 없습니다 (6일 매일 나간 상품·재고 없음 주문 모두).' + (skip.length ? '<br>' + skip.map(esc).join('<br>') : '') + '</div>'); return; }
        btn.textContent = '지금 잡힌 수 확인 중…';
        // 열린 줄은 지금 상태(잡음·사용·잔여)를 다시 읽는다
        return items.reduce(function (pr, x) {
          return pr.then(function () {
            if (!x.open) return;
            return freshRow(x.row).then(function (f) {
              x.mine = f.mine; x.spare = Math.max(0, f.mine - Math.max(f.used, x.outToday)); x.left = f.left;
            }, function (e) { x.err = e.message || String(e); });
          });
        }, Promise.resolve()).then(function () {
          paintPreCheck(items, days, skip);
          fin();
        });
      });
    }).catch(function (e) { fin('<div class="warn">🌙 실패 — ' + esc(e.message || e) + '</div>'); });
  }

  /* 🧾 검산 창 — 잡기 전에 숫자를 눈으로 보고 고친다 (2026-10-07 홍팀장 「그걸 검산할 수 있는 창도 제공이 되어야 하고」).
     날짜별 판매(깎인 날 빨강) · 그냥 평균 · 튀는 날 깎은 평균(제안) · 안 쓴 여유 · 잔여 · «내일 몫» 입력칸 · 체크.
     «내일 몫» 은 내일 쓸 총수량이다 — 안 쓴 여유는 빼고 모자란 만큼만 더 잡는다. 0 이거나 체크를 풀면 안 잡는다. */
  function paintPreCheck(items, days, skip) {
    var box = el('qtyb-out');
    var dayTxt = days.map(function (t) { return t.tab; }).reverse().join('·');
    var nNone = items.filter(function (x) { return x.none > 0; }).length;
    var h = '<div style="background:#eef4ff;border:1px solid #c7d9f5;border-radius:9px;padding:9px 11px;margin:8px 0;font-size:13px">'
      + '🌙 <b>내일 몫 미리 잡기 — 검산</b> · 최근 6일(' + esc(dayTxt || '-') + ') 매일 나간 상품 + 🐟 생물(6일 중 ' + SAENG_MIN_DAYS + '일↑·나간 날 평균 ' + SAENG_MIN_AVG + '개↑, 나간 날만 평균) + 재고 없음 주문 ' + nNone + '개 상품 · 모두 ' + items.length + '개<br>'
      + '<span class="mut">빨간 숫자 = 특판처럼 튄 날(6일 중앙값의 2배 넘음) — 제안 수량에선 중앙값×2 로 깎아 셉니다. '
      + '<b>내일 몫 = 제안(평균) + 재고 없음</b> — 재고 없음은 오늘 못 나가 내일 나갈 주문이라 평균과 따로 더합니다. «내일 몫» 칸을 고치면 그 수로 잡습니다.</span></div>'
      + '<div class="tw"><table><thead><tr><th>잡기</th><th>상품명</th><th>날짜별</th><th>그냥 평균</th><th>제안</th><th>재고 없음</th><th>안 쓴 여유</th><th>잔여</th><th>내일 몫</th><th>상태</th></tr></thead><tbody>'
      + items.map(function (x, i) {
          var seqH = x.seq.length ? x.seq.map(function (q) { return q > x.est.cap ? '<b style="color:#b91c1c">' + q + '</b>' : String(q); }).join('·') : '—';
          var tgt = x.est.adj + (x.none || 0) + (x.man || 0);
          var st = x.err ? '⚠️ ' + esc(x.err) : x.day ? '🐟 당일 → 📌 수동 잡기로(내일 06시부터 감시)' : (x.open ? (x.left > 0 ? '바로 잡음' : '잔여 0 → 📌 수동 잡기로') : '안 열림 → 📌 수동 잡기로');
          return '<tr><td><input type="checkbox" data-pre-on="' + i + '"' + (x.err ? '' : ' checked') + '></td>'
            + '<td class="nm">' + esc(x.name) + '</td><td class="mut">' + seqH + '</td>'
            + '<td class="mut">' + (x.seq.length ? x.est.raw : '—') + '</td><td><b>' + (x.seq.length ? x.est.adj : '—') + '</b></td>'
            + '<td' + (x.none ? ' style="font-weight:800;color:#b45309"' : ' class="mut"') + '>' + (x.none || 0) + '</td>'
            + '<td>' + (x.open && !x.err ? x.spare : '-') + '</td><td>' + (x.open && !x.err ? x.left : '-') + '</td>'
            + '<td><input data-pre-n="' + i + '" value="' + tgt + '" inputmode="numeric" style="width:46px;text-align:center;border:1px solid #cfd6e0;border-radius:6px;padding:3px"></td>'
            + '<td class="mut">' + st + '</td></tr>';
        }).join('') + '</tbody></table></div>'
      + (skip.length ? '<div class="mut" style="margin-top:6px">뺀 것 — ' + skip.map(esc).join(' · ') + '</div>' : '')
      + '<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">'
      + '<button class="pri" id="qtyb-prego">✅ 체크한 것 잡기 · 안 열린 건 수동 잡기로</button>'
      + '<span class="mut" style="align-self:center">안 열린 건 📌 수동 잡기 칸에 적고 거기서 감시합니다 · 이 탭은 켜 두세요</span></div>'
      + '<div id="qtyb-prelog" class="mut" style="margin-top:6px"></div>';
    box.innerHTML = h;
    el('qtyb-prego').onclick = function () {
      var go = this;
      var pick = [];
      items.forEach(function (x, i) {
        var on = document.querySelector('#' + PANEL_ID + ' [data-pre-on="' + i + '"]');
        var n = parseInt((document.querySelector('#' + PANEL_ID + ' [data-pre-n="' + i + '"]') || {}).value, 10);
        if (!on || !on.checked || !(n > 0) || x.err) return;
        x.target = n;
        pick.push(x);
      });
      if (!pick.length) { alert('체크한 상품이 없습니다.'); return; }
      var now = pick.filter(function (x) { return x.open && x.left > 0; });
      var later = pick.filter(function (x) { return !(x.open && x.left > 0); });
      if (!confirm('🌙 내일 몫 미리 잡기\n\n'
          + (now.length ? '【바로 잡기 ' + now.length + '건】\n' + now.map(function (x) { return '· ' + x.name + ' 내일 몫 ' + x.target + ' (안 쓴 여유 ' + x.spare + ' → +' + Math.min(Math.max(0, x.target - x.spare), x.left) + ')'; }).join('\n') + '\n\n' : '')
          + (later.length ? '【안 열림 → 📌 수동 잡기로 ' + later.length + '건】\n' + later.map(function (x) { return '· ' + x.name + ' 내일 몫 ' + x.target; }).join('\n') + '\n\n' : '')
          + '수량 웹에 실제로 잡습니다.')) return;
      go.disabled = true;
      var log = [];
      now.reduce(function (pr, x, i) {
        return pr.then(function () {
          go.textContent = '잡는 중 ' + (i + 1) + '/' + now.length;
          return freshRow(x.row).then(function (f) {
            var spare = Math.max(0, f.mine - Math.max(f.used, x.outToday));
            var add = Math.min(Math.max(0, x.target - spare), f.left);
            if (add <= 0) { log.push('· ' + x.name + ' — ' + (x.target <= spare ? '이미 여유 ' + spare + '개, 안 잡음' : '그 사이 잔여 없어짐')); return; }
            return qpost({ do: 'set', tab: whTab(x.row), nkey: x.row.key, co: x.row.co, val: f.mine + add, name: x.row.name, how: 'pop' })
              .then(function () { log.push('· ' + x.name + ' ' + f.mine + ' → ' + (f.mine + add)); });
          }).catch(function (e) { log.push('· ' + x.name + ' — 실패: ' + (e.message || e)); });
        });
      }, Promise.resolve()).then(function () {
        go.textContent = '✅ 끝';
        el('qtyb-prelog').innerHTML = (log.length ? '<b>지금 잡은 것</b><br>' + log.map(esc).join('<br>') : '');
        stat('🌙 미리 잡기 ' + now.length + '건' + (later.length ? ' · 수동 잡기로 ' + later.length + '건' : ''));
        if (later.length) {
          toGrabBox(later.map(function (x) { return { key: x.key, name: x.name, qty: x.target }; }));
          preWatch(later.map(function (x) { return { key: x.key, name: x.name, avg: x.target, outToday: x.outToday, fast: 1, notBefore: x.day ? dayWatchFrom() : 0 }; }));
        }
      });
    };
  }

  /* ✍️ 적힌 사용 맞추기 (2026-09-29 홍팀장) :
     「실제로 3개를 잡았고 3개가 정상적으로 나갔는데 순서가 꼬였든 뭐가 잘못돼서 적힌 사용에 기재만
       안 된 거라 볼 수 있잖아. 저런 건 니가 그냥 적힌 사용도 수정해 줘」
     조건 — 전부 맞아야 고친다:
       · 날짜 시트를 제대로 읽었다(DONE_OK) — 붙여넣은 칸이나 못 읽은 날엔 안 한다
       · 시트에 나간 수량 > 적힌 사용  (적힌 게 모자란 쪽만. 전어처럼 «적힌 90 · 나감 0» 은 안 건드린다
                                        — 아직 날짜 시트로 안 넘긴 것이다)
       · 나간 수량 ≤ 잡은 수량          (잡은 것보다 많이 나간 건 기재 누락이 아니라 초과 사용 — 사람이 본다)
     쓰기 직전에 그 줄을 다시 읽어(freshRow) 그 사이 값이 바뀌었으면 건너뛴다.
     같은 줄·같은 값은 한 번만 시도한다(건너뛴 줄 때문에 점검이 계속 다시 도는 것을 막는다). */
  var USEDFIX_BUSY = false, USEDFIX_LOG = '', USEDFIX_TRIED = {};
  function usedFix(rows) {
    if (USEDFIX_BUSY || !DONE_OK) return;
    var todo = rows.filter(function (r) {
      return r.out != null && r.out > r.used && r.out <= r.got && !r.ghost
        && IDX && IDX[r.key] && IDX[r.key].co && !USEDFIX_TRIED[r.key + '#' + r.out];
    });
    if (!todo.length) return;
    todo.forEach(function (r) { USEDFIX_TRIED[r.key + '#' + r.out] = 1; });
    USEDFIX_BUSY = true;
    stat('✍️ 적힌 사용 ' + todo.length + '건 맞추는 중…');
    var done = [], skip = [];
    (function step(i) {
      if (i >= todo.length) {
        USEDFIX_BUSY = false;
        USEDFIX_LOG = '✍️ <b>적힌 사용을 시트에 나간 수량으로 맞췄습니다 — ' + done.length + '건</b>'
          + (done.length ? '<br>' + done.map(function (d) { return '· ' + esc(d.name) + ' ' + d.was + ' → ' + d.to; }).join('<br>') : '')
          + (skip.length ? '<br><span class="mut">건너뜀 ' + skip.length + '건 — ' + skip.map(esc).join(' · ') + '</span>' : '');
        stat('✍️ 적힌 사용 ' + done.length + '건 맞춤');
        checkPaint();
        USEDFIX_LOG = '';
        return;
      }
      var r = todo[i], row = IDX[r.key];
      freshRow(row).then(function (f) {
        if (f.used >= r.out) { skip.push(r.name + '(이미 ' + f.used + ')'); return; }
        if (f.mine < r.out) { skip.push(r.name + '(잡은 것 ' + f.mine + ' < 나감 ' + r.out + ')'); return; }
        return qpost({ do: 'used', tab: whTab(row), nkey: row.key, co: row.co, val: r.out }).then(function () {
          if (OURS[r.key]) OURS[r.key].used = r.out;
          done.push({ name: r.name, was: f.used, to: r.out });
        });
      }).catch(function (e) {
        skip.push(r.name + '(' + (e && e.message ? e.message : '실패') + ')');
      }).then(function () { step(i + 1); });
    })(0);
  }

  /* ══ 🧾 수량 점검 — 잡은 것 · 쓴 것 · 실제로 남은 것 ═══════════════════
     홍팀장 2026-09-28 : 「수량이 내가 얼마나 썼고 실질적으로 얼마나 남았는지를 검토해야겠다.
                          지금 나 잡은거보다 많이 쓴거 많다」
     → 우리가 잡아 둔 줄 전체를 훑어 «초과 사용»(쓴 것 > 잡은 것)을 제일 위로 올린다.
       필요수량을 붙여넣어 두었으면 발주까지 넣어 세 값을 나란히 본다. */
  /* ✏️ 나감 손보정 (2026-10-06 홍팀장 「우족사골 12kg 나가느라 6kg 2개 더 잡은 거, 이것도 쓴 수량 — 고쳐서 저장되게」).
     시트엔 «12kg» 로 적혀 6kg 줄 나감에 안 잡히는 경우처럼, 시트로는 못 세는 «실제로 쓴 수량» 을 사람이 적는다.
     기준 날짜 탭(📅)마다 따로 이 브라우저에 저장 — 수량 점검·당일 대조(judge)·재고 없음 검토가 전부 이 값을 «나감» 으로 쓴다. */
  var OFKEY = 'qtybOutFix';
  /* ✋ 오늘만 «재고 없음 → 당일» 로 안 올릴 상품 (2026-12-21 홍팀장 소머리 반두 — 업체가 재고 없다고 해 손으로 뺐는데
        잡아 둔 여유가 남아 자동이 30분마다 다시 올릴 참이었다). 날짜가 바뀌면 저절로 풀린다. {day:'12-21', keys:{상품키:1}} */
  function dayHold(k) { try { var h = JSON.parse(localStorage.getItem('qtybDayHold') || '{}') || {}; var v = h.keys && h.keys[k]; return v === '*' || (h.day === todayMDk() && !!v);   /* '*' = 풀라고 할 때까지 보류 (2026-12-26 홍팀장 대방어) */ } catch (e) { return false; } }
  function outFixAll() { try { return JSON.parse(localStorage.getItem(OFKEY) || '{}') || {}; } catch (e) { return {}; } }
  function outFix(k) { var a = outFixAll()[dayTab()] || {}; return (a[k] == null) ? null : +a[k]; }
  function outFixSet(k, n) {
    var a = outFixAll(), d = dayTab();
    a[d] = a[d] || {};
    if (n == null) delete a[d][k]; else a[d][k] = n;
    Object.keys(a).forEach(function (t) { if (t !== d && t < d && Object.keys(a).length > 7) delete a[t]; });   // 오래된 날짜는 정리
    try { localStorage.setItem(OFKEY, JSON.stringify(a)); } catch (e) {}
  }
  function checkPaint() {
    var box = el('qtyb-out');
    if (!box) return;
    var parsed = parseNeed(el('qtyb-in').value);
    foldAlias(parsed.map);
    /* 🔴 «실제로 몇 개 나갔나» 는 오늘 날짜 시트가 정본이다 (홍팀장 2026-09-28).
       수량 웹의 «사용» 칸은 사람이 손으로 적은 숫자라 실제와 다를 수 있다.
       시트 「🌐 수량 웹 정리」 의 [📋 오늘 나간 수량 복사] 를 이 칸에 붙여넣으면 그걸로 센다. */
    var doneParsed = parseNeed((el('qtyb-done') || { value: SHEET_DONE }).value || SHEET_DONE);
    foldAlias(doneParsed.map);
    /* 🐟 연어 — 다른 중량으로 대신 잡아 나간 몫을 그 줄의 «나감» 으로 옮겨 센다(안 그러면 500g 은 초과, 1kg 은 안 쓴 것으로 뜬다) */
    if (IDX) (function () {
      var d = {};
      Object.keys(IDX).concat(Object.keys(doneParsed.map)).forEach(function (k) {
        var f = famOf(k); if (!f || !(f.pool || IDX[k])) return;
        var fx = outFix(k); d[k] = fx != null ? fx : (doneParsed.map[k] || 0);
      });
      var t = famSpread(d, famHeld, IDX).t;
      Object.keys(d).forEach(function (k) { if (t[k]) { doneParsed.map[k] = t[k]; if (!doneParsed.map['#raw:' + k]) doneParsed.map['#raw:' + k] = IDX[k] ? famName(IDX[k]) : k; } else { delete doneParsed.map[k]; delete doneParsed.map['#raw:' + k]; } });
    })();
    var hasDone = Object.keys(doneParsed.map).some(function (k) { return k.indexOf('#raw:') !== 0; });
    var sheetBased = DONE_OK || hasDone;        // 시트를 읽었으면(0줄이어도) 시트가 정본

    var rows = Object.keys(OURS).map(function (k) {
      var o = OURS[k];
      var idx = IDX && IDX[k];
      var need = parsed.map[k];
      var out = doneParsed.map[k];              // 오늘 날짜 시트에서 실제로 나간 수량
      if (out == null && sheetBased) out = 0;   // 시트를 읽었는데 없으면 «안 나감» 이다 — 사용 칸으로 메우지 않는다
      var fx = famOf(k) ? null : outFix(k), sheetOut = out;   // 연어 묶음은 위에서 이미 손보정까지 나눠 담았다
      if (fx != null) out = fx;                 // ✏️ 손보정이 있으면 그 값이 나감
      return {
        fixed: fx != null, sheetOut: sheetOut,
        key: k,
        wh: o.wh || (idx ? idx.wh : ''),
        name: idx ? idx.name : k,
        got: o.got,
        used: o.used,                               // 수량 웹 «사용» 칸(손으로 적은 값)
        out: (out == null ? null : out),            // 오늘 날짜 시트에서 실제로 나간 수량
        // 실제 나간 수량을 아는 줄은 그것으로 센다 — 모르면 사용 칸으로
        rest: o.got - (out == null ? o.used : out),
        over: Math.max(0, (out == null ? o.used : out) - o.got),
        misfit: (out != null && out !== o.used),    // 사용 칸과 실제가 어긋난 줄
        need: (need == null ? null : need),
        total: idx ? idx.total : null,
        left: idx ? idx.left : null,
        ghost: idx ? (idx.stuck || (idx.closed && idx.left < 0)) : false
      };
    });
    if (!rows.length) { box.innerHTML = '<div class="warn">잡아 둔 수량이 없습니다. [🔄 창고 전부 긁기] 를 먼저 눌러 보세요.</div>'; return; }

    var over = rows.filter(function (r) { return r.over > 0; });
    var misfit = rows.filter(function (r) { return r.misfit; });
    rows.sort(function (a, b) { return (b.over - a.over) || (b.rest - a.rest); });

    var real = function (r) { return r.out == null ? r.used : r.out; };
    var sumGot = rows.reduce(function (n, r) { return n + r.got; }, 0);
    var sumUse = rows.reduce(function (n, r) { return n + real(r); }, 0);
    var sumRest = rows.reduce(function (n, r) { return n + Math.max(0, r.rest); }, 0);

    var h = '<div style="background:#eef4ff;border:1px solid #c7d9f5;border-radius:9px;padding:9px 11px;margin:8px 0;font-size:13px">'
      + '🧾 <b>' + rows.length + '개 상품</b> · 잡음 <b>' + sumGot + '</b> · 나간 것 <b>' + sumUse + '</b> · 남은 것 <b>' + sumRest + '</b>'
      + '<div class="mut" style="margin-top:3px">' + (sheetBased
          ? ('«나간 것» = <b>' + esc(DONE_TAB || dayTab()) + ' 시트</b>에 실제로 들어간 발주' + (DONE_OK ? ' (' + DONE_LINES + '줄)' : '')
             + ' — 시트에 없는 상품은 0 개로 셉니다. 기준 날짜는 위 📅 칸.')
          : '⚠️ 날짜 시트를 못 읽어 수량 웹 «사용» 칸(손으로 적은 값)으로 세고 있습니다 — 믿지 마세요. [🧾 수량 점검] 을 다시 누르세요.') + '</div></div>'
      + '<div class="mut" style="margin:6px 0 3px">📤 오늘 나간 수량 <span style="opacity:.8">(오늘 날짜 시트 — [📄 시트에서 가져오기] 로 자동)</span></div>'
      + '<textarea id="qtyb-done" style="height:70px" placeholder="[📄 시트에서 가져오기] 를 누르면 저절로 채워집니다">'
      + esc((el('qtyb-done') || { value: SHEET_DONE }).value || SHEET_DONE) + '</textarea>'
      + '<div style="margin:5px 0 0"><button class="pri" id="qtyb-recheck">🔁 이 값으로 다시 세기</button></div>';

    if (over.length) {
      h += '<div class="hunt">🚨 잡은 것보다 많이 나간 것 ' + over.length + '건 — 그만큼은 잡지 않고 나간 수량입니다<br>'
        + over.map(function (r) {
            return '· ' + esc(r.wh) + ' / ' + esc(r.name) + ' 잡음 ' + r.got + ' · 나감 ' + real(r) + ' → <b>' + r.over + '개 초과</b>';
          }).join('<br>') + '</div>';
    }
    if (misfit.length) {
      h += '<div class="warn">📋 수량 웹 «사용» 칸이 실제와 다른 것 ' + misfit.length + '건 — 칸을 실제 나간 수량으로 맞춰야 합니다<br>'
        + misfit.slice(0, 15).map(function (r) {
            return '· ' + esc(r.name) + ' 적힌 값 ' + r.used + ' · 실제 ' + r.out + ' (차이 ' + (r.out - r.used) + ')';
          }).join('<br>') + (misfit.length > 15 ? '<br>…' : '') + '</div>';
    }

    h += '<div class="tw"><table><thead><tr><th>창고</th><th>상품명</th><th>잡음</th><th>나감</th><th>적힌 사용</th><th>남은 것</th><th>발주</th><th>창고 잔여</th><th>풀기</th></tr></thead><tbody>'
      + rows.map(function (r) {
          return '<tr' + (r.over ? ' style="background:#fff1f2"' : '') + '>'
            + '<td>' + esc(r.wh) + '</td>'
            + '<td class="nm">' + esc(r.name) + cpName(r.name) + (r.ghost ? ' <span class="tag t-hunt">물건없음</span>' : '') + '</td>'
            + '<td>' + r.got + '</td>'
            + '<td style="white-space:nowrap' + (r.over ? ';color:#b91c1c;font-weight:800' : '') + '">'
            +   '<input class="ofx" data-k="' + esc(r.key) + '" type="number" min="0" value="' + (r.out == null ? r.used : r.out) + '" '
            +   'style="width:46px;border:1px solid ' + (r.fixed ? '#f59e0b;background:#fffbeb' : '#cfd6e0') + ';border-radius:5px;padding:2px 4px;font:700 12px Pretendard,sans-serif" '
            +   'title="' + (r.fixed ? '✏️ 손으로 고친 값 (시트 ' + (r.sheetOut == null ? '-' : r.sheetOut) + ')' : '시트에 나간 수량 — 고치고 💾') + '">'
            +   ' <button class="ofs" data-k="' + esc(r.key) + '" style="font-size:11px;padding:1px 5px" title="이 값을 쓴 수량으로 저장">💾</button>'
            +   (r.fixed ? ' <button class="ofr" data-k="' + esc(r.key) + '" style="font-size:11px;padding:1px 5px" title="손보정 지우고 시트 값으로">↺</button><div class="mut" style="font-size:10.5px">✏️ 시트 ' + (r.sheetOut == null ? '-' : r.sheetOut) + '</div>' : '')
            + '</td>'
            + '<td' + (r.misfit ? ' style="color:#b45309;font-weight:700"' : ' class="mut"') + '>' + r.used + '</td>'
            + '<td' + (r.rest > 0 ? ' style="font-weight:700"' : '') + '>' + r.rest + '</td>'
            + '<td>' + (r.need == null ? '<span class="mut">—</span>' : r.need) + '</td>'
            + '<td class="mut">' + (r.left == null ? '' : r.left) + '</td>'
            /* 🔓 풀기 (2026-10-12 홍팀장 햇고바멸치 — 27개 잡았는데 업체가 25개 취소) : 적은 수만큼 수량 웹 «우리 잡음» 을 실제로 줄인다 */
            + '<td style="white-space:nowrap"><input class="rlq" data-k="' + esc(r.key) + '" type="number" min="1" max="' + r.got + '" '
            +   'placeholder="' + Math.max(0, r.rest) + '" style="width:46px;border:1px solid #cfd6e0;border-radius:5px;padding:2px 4px;font:700 12px Pretendard,sans-serif">'
            +   ' <button class="rlg" data-k="' + esc(r.key) + '" style="font-size:11px;padding:1px 6px">풀기</button></td>'
            + '</tr>';
        }).join('')
      + '</tbody></table></div>'
      + '<div style="display:flex;gap:6px;margin-top:9px;flex-wrap:wrap">'
      +   '<button id="qtyb-cpover">📋 초과 사용 목록</button>'
      +   '<button id="qtyb-cprest">📋 안 쓴 것 목록</button></div>';

    if (USEDFIX_LOG) h = '<div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:9px;padding:8px 11px;margin:8px 0;font-size:13px">' + USEDFIX_LOG + '</div>' + h;
    box.innerHTML = h;
    el('qtyb-recheck').onclick = function () { checkPaint(); };
    [].forEach.call(box.querySelectorAll('.ofs'), function (b) {
      b.onclick = function () {
        var k = this.getAttribute('data-k');
        var inp = box.querySelector('.ofx[data-k="' + k.replace(/"/g, '\\"') + '"]');
        var n = parseInt(inp && inp.value, 10);
        if (isNaN(n) || n < 0) { alert('숫자로 넣어 주세요.'); return; }
        outFixSet(k, n); checkPaint();
      };
    });
    [].forEach.call(box.querySelectorAll('.ofr'), function (b) {
      b.onclick = function () { outFixSet(this.getAttribute('data-k'), null); checkPaint(); };
    });
    /* 🔓 풀기 — 누르기 직전에 그 줄을 다시 읽고(freshRow) «지금 우리 잡음 − 적은 수» 를 잡음 총량으로 보낸다.
          적힌 사용이 새 잡음보다 크면 사용도 새 잡음으로 내린다(잡은 것보다 많이 썼다고 남지 않게). */
    [].forEach.call(box.querySelectorAll('.rlg'), function (b) {
      b.onclick = function () {
        var k = this.getAttribute('data-k'), btn = this;
        var inp = box.querySelector('.rlq[data-k="' + k.replace(/"/g, '\\"') + '"]');
        var n = parseInt(inp && (inp.value || inp.getAttribute('placeholder')), 10);
        var row = IDX && IDX[k];
        if (!row || !row.co) { alert('수량 웹에서 이 줄을 못 찾았습니다 — [🔄 창고 전부 긁기] 후 다시 눌러 주세요.'); return; }
        if (isNaN(n) || n <= 0) { alert('풀 수량을 숫자로 넣어 주세요.'); return; }
        btn.disabled = true;
        freshRow(row).then(function (f) {
          if (n > f.mine) { alert('지금 우리 잡음이 ' + f.mine + '개라 ' + n + '개는 못 풉니다.'); return; }
          var to = f.mine - n;
          if (!confirm(row.name + '\n\n우리 잡음 ' + f.mine + '개 → ' + to + '개 (' + n + '개 풀기)'
              + (f.used > to ? '\n적힌 사용 ' + f.used + ' → ' + to : '') + '\n\n수량 웹에 실제로 반영합니다.')) return;
          var p = Promise.resolve();
          if (f.used > to) p = p.then(function () { return qpost({ do: 'used', tab: whTab(row), nkey: row.key, co: row.co, val: to }); });
          return p.then(function () {
            return qpost({ do: 'set', tab: whTab(row), nkey: row.key, co: row.co, val: to, name: row.name, how: 'pop' });
          }).then(function () { return freshRow(row); }).then(function (g) {
            alert('🔓 ' + row.name + ' — ' + n + '개 풀었습니다 (잡음 ' + f.mine + ' → ' + g.mine + ')');
            return loadMy().then(function () { checkPaint(); });
          });
        }).catch(function (e) { alert('못 풀었습니다 — ' + (e.message || e)); })
          .then(function () { btn.disabled = false; });
      };
    });
    usedFix(rows);
    el('qtyb-cpover').onclick = function () {
      copy(over.map(function (r) { return r.wh + '\t' + r.name + '\t잡음 ' + r.got + '\t나감 ' + real(r) + '\t초과 ' + r.over; }).join('\n'), this);
    };
    el('qtyb-cprest').onclick = function () {
      copy(rows.filter(function (r) { return r.rest > 0; })
        .map(function (r) { return r.wh + '\t' + r.name + '\t' + r.rest; }).join('\n'), this);
    };
  }

  function scanHere() {
    var rows = [];
    siteRows().forEach(function (tr) {
      var o = readRow(tr, '');
      if (o && o.key) rows.push(o);
    });
    IDX = {};
    rows.forEach(function (r) { if (!IDX[r.key]) IDX[r.key] = r; });
    LASTWH = ['(이 화면)'];
    stat('이 화면 ' + rows.length + '줄');
    return Promise.resolve();
  }

  /* 창고 18곳 × 250KB = 순차로 돌면 45초가 넘는다(2026-09-28 실측).
     4줄로 나눠 동시에 긁는다 — 남의 서버라 4줄까지만. 1,778줄이 10초 안에 들어온다. */
  var LANES = 4;
  var SCAN_FAIL = [];      // 마지막 긁기에서 못 읽은 창고 — 있으면 그 판으로 카탈로그 재고를 보내지 않는다

  var IDX_FULL = false;    // 지금 IDX 가 창고 전부를 긁은 판인가 — 일부만 긁은 판은 다른 버튼이 그대로 쓰지 않는다
  function scanAll() {
    return getChips().then(function (cs) { return scanChips(cs); }).then(function (v) { IDX_FULL = true; return v; });
  }
  function idxReady() { return (haveIdx() && IDX_FULL) ? Promise.resolve() : scanAll(); }

  /* ⚡ 창고 긁기 줄이기 (2026-10-16 홍팀장 「당일 주문에 나오는 창고만 긁고, 2분 안에 긁은 건 재사용」)
     실측: 수량 웹이 한 쪽에 1.4~1.8초, 같은 로그인은 한 번에 하나씩만 처리해 18곳 긁기가 30초.
     ① 2분 안에 긁은 창고는 다시 안 긁는다(SCAN_CACHE)
     ② 상품 → 창고를 기억해 두고(WHMAP, 이 브라우저), 당일 주문 상품이 있는 창고만 긁는다(scanFor).
        처음 보는 상품이 있거나, 기억한 창고에서 못 찾으면 전부 긁는다(그때 기억도 새로 고친다). */
  var SCAN_CACHE = {}, CACHE_MS = 2 * 60 * 1000;
  var WHK = 'qtybWhMap', NOK = 'qtybWhNone';
  var WHMAP = {}, WHNONE = {};
  try { WHMAP = JSON.parse(localStorage.getItem(WHK) || '{}') || {}; } catch (e) {}
  try { WHNONE = JSON.parse(localStorage.getItem(NOK) || '{}') || {}; } catch (e) {}
  function whSave() {
    try { localStorage.setItem(WHK, JSON.stringify(WHMAP)); localStorage.setItem(NOK, JSON.stringify(WHNONE)); } catch (e) {}
  }
  function secCached(c) {
    var e = SCAN_CACHE[c.tab];
    if (e && Date.now() - e.at < CACHE_MS) return Promise.resolve(e.rows);
    return fetchSec(c.tab).then(function (rows) {
      SCAN_CACHE[c.tab] = { at: Date.now(), rows: rows };
      rows.forEach(function (r) { if (r && r.key) { WHMAP[r.key] = c.tab; delete WHNONE[r.key]; } });
      return rows;
    });
  }
  function needKeys(names) {
    var ks = {};
    names.forEach(function (n) {
      ks[nk(n)] = 1;
      ALIAS.forEach(function (a) { if (a.hit(n)) ks[nk(a.to)] = 1; });   // 연어·홍어는 대표 줄의 창고도
    });
    return Object.keys(ks);
  }
  /* 돌려주는 값: true = 창고 전부 긁음(카탈로그 재고를 이 판으로 보내도 된다) / false = 일부만 */
  function scanFor(names) {
    return getChips().then(function (cs) {
      var today = todayTab(), keys = needKeys(names), tabs = {}, unknown = 0;
      keys.forEach(function (k) {
        if (WHMAP[k]) tabs[WHMAP[k]] = 1;
        else if (WHNONE[k] !== today) unknown++;          // 오늘 «어느 창고에도 없음» 확인된 상품은 다시 안 찾는다
      });
      var full = function () {
        return scanChips(cs).then(function () {
          IDX_FULL = true;
          keys.forEach(function (k) { if (!IDX[k]) WHNONE[k] = today; });
          whSave(); return true;
        });
      };
      if (!cs.length || unknown || !Object.keys(tabs).length) return full();
      var sub = cs.filter(function (c) { return tabs[c.tab]; });
      if (sub.length >= cs.length) return full();
      return scanChips(sub).then(function () {
        var miss = keys.filter(function (k) { return WHMAP[k] && !IDX[k]; });
        if (miss.length) { miss.forEach(function (k) { delete WHMAP[k]; }); return full(); }   // 창고가 바뀐 상품 — 전부 다시
        whSave();
        IDX_FULL = false;
        stat('필요한 창고 ' + sub.length + '/' + cs.length + '곳만 긁음 · ' + Object.keys(IDX).length + '줄 · ' + hhmm() + ' 기준');
        return false;
      });
    });
  }
  function scanChips(cs) {
    if (!cs.length) { stat('창고 칩을 못 찾음'); return Promise.resolve(); }
    IDX = {};
    var n = 0, dup = 0, done = 0, fail = [], loggedOut = false;
    var t0 = Date.now();
    stat('긁는 중 0/' + cs.length);

    function take(queue) {
      if (!queue.length) return Promise.resolve();
      var c = queue.shift();
      return secCached(c).then(function (rows) {   // ⚡ 2분 안에 긁은 창고는 재사용
        rows.forEach(function (r) {
          if (IDX[r.key]) { dup++; return; }   // 이름이 같으면 첫 것만 — 수량 웹도 이름중복은 건너뛴다
          IDX[r.key] = r; n++;
        });
      }).catch(function (e) {
        if (e && e.message === 'LOGOUT') loggedOut = true;
        fail.push(c.label || c.tab);           // 한 창고가 실패해도 나머지는 긁는다
      }).then(function () {
        done++;
        stat('긁는 중 ' + done + '/' + cs.length + ' · ' + n + '줄');
        return take(queue);
      });
    }

    var q = cs.slice();
    var lanes = [];
    for (var i = 0; i < LANES; i++) lanes.push(take(q));
    return Promise.all(lanes).then(function () {
      LASTWH = cs.map(function (c) { return c.label; });
      SCAN_FAIL = loggedOut ? ['(로그인 풀림)'] : fail.slice();
      if (loggedOut) {
        stat('🔒 로그인이 풀렸습니다');
        throw new Error('수량 웹 로그인이 풀렸습니다.\n\n이 화면에서 다시 로그인한 뒤 눌러 주세요.\n'
          + '(그냥 두면 상품을 하나도 못 찾아 전부 «못 채운 것» 으로 나옵니다)');
      }
      stat('전체 ' + n + '줄 · ' + hhmm() + ' 기준'
        + (dup ? ' · 이름중복 ' + dup + '건' : '')
        + (fail.length ? ' · ⚠️ 못 읽은 창고 ' + fail.join(',') : '')
        + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + '초)');
    });
  }

  /* ══ 📤 카탈로그 재고 보내기 (2026-09-29 홍팀장) ══════════════════════════
     「20개 미만은 소량 발주 가능, 완전히 0은 문의·재고 없음으로 노출하고 0개는 발주도 막는다.
       30분에 한 번씩 9시부터 4시까지」
     수량 웹 잔여를 창고 전부 긁어 우리 서버(Supabase)로 보낸다 → 카탈로그가 다음 굽기에 반영.
     🔴 masterc 원가표의 잔여(remain)는 못 쓴다 — 쫄깃 창고 9종을 0 으로, 연어(예외)·쭈꾸미(빈칸)도
        0 으로 준다(09-29 실측). 그대로 막으면 멀쩡한 물건이 발주가 막힌다. 그래서 여기서 보낸다.
     🔴 대조용 IDX 는 건드리지 않는다 — 홍팀장이 대조하는 도중에 30분 타이머가 돌아도 판이 안 바뀐다.
     보내는 것 : 상시 상품만(당일은 등록 토글이 기준이라 수량으로 막지 않는다).
       · 잠긴 줄(품절·안 풀림·수량최신화 전) → 0
       · 잔여 숫자 → 그 숫자
       · 넉넉 → 9999(충분) · 예외·빈칸 → 안 보냄(수량 미관리 — 막지도, 소량 딱지도 안 붙인다)
       · 홍어 삭힘정도 4종 → 「흑산도 전통 홍어 500g」 잔여 그대로
       · 연어 → 자기 잔여 + 같은 묶음 다른 중량의 무게 ÷ 그 상품 무게(FAM) */
  var QTY_API = 'https://yzttmdrlujgstfjsbser.supabase.co/functions/v1/api';
  var QTY_KEY = 'qty-mupztjvw4lefx7hsorc6';
  var STOCK_LAST = 'qtybStockLast';        // 마지막으로 보낸 시각(ms) — 탭을 새로 띄워도 이어 센다

  function stockRows() {
    return getChips().then(function (cs) {
      if (!cs.length) throw new Error('창고 칩을 못 찾음');
      var all = {}, fail = [], loggedOut = false, q = cs.slice();
      function take() {
        if (!q.length) return Promise.resolve();
        var c = q.shift();
        return fetchSec(c.tab).then(function (rows) {
          rows.forEach(function (r) { if (!all[r.key]) all[r.key] = r; });
        }).catch(function (e) {
          if (e && e.message === 'LOGOUT') loggedOut = true;
          fail.push(c.label || c.tab);
        }).then(take);
      }
      var lanes = [];
      for (var i = 0; i < LANES; i++) lanes.push(take());
      return Promise.all(lanes).then(function () {
        if (loggedOut) throw new Error('수량 웹 로그인이 풀렸습니다');
        /* 🔴 창고를 하나라도 못 읽었으면 보내지 않는다 — 그 창고 물건이 전부 «모름»으로 빠진다. */
        if (fail.length) throw new Error('못 읽은 창고: ' + fail.join(','));
        return all;
      });
    });   // 줄 묶음 그대로 — stockPush 가 시트 집계와 같이 stockMap 에 넘긴다
  }
  /* 긁은 줄 묶음(상품키 → 줄) → 보낼 재고. 따로 긁은 것(stockRows)이든 가져오기가 긁은 IDX 든 같은 규칙. */
  /* 🟢 우리 몫도 재고다 (2026-09-30 홍팀장 활 새우 — 증량 20개를 받았는데 잔여 0 이라 카탈로그가 막았다).
       재고 = 창고 잔여(잠긴 줄은 0) + 마찬 칸 중 시트에 아직 안 쓰인 것.
       «시트에 쓰인 것» = 당일 + 재고 없음 + 기준 날짜 시트의 그 상품 주문 (수량 웹 «사용» 칸은 안 본다 — 전어 사고).
       used 가 없으면(시트를 못 읽음) 예전처럼 잔여만 본다 — 모르는 몫으로 발주를 열지 않는다. */
  /* 🔢 이번 판에서 «창고는 읽었는데 일부러 안 보낸» 상시 줄 수 (2026-10-21).
     서버의 «줄어드는 저장» 가드는 줄 수로 창고 누락을 재는데, 10-20 부터 안 풀린 줄을 빼고 보내면서
     정상인 판도 개수가 뚝 떨어져 가드에 걸렸다(1361 → 581 로 막힘, 기준이 안 갱신되니 계속 막힘).
     그래서 «뺀 줄 수» 를 같이 보내 서버가 n + skip 으로 보게 한다 — 창고 누락은 그대로 잡힌다. */
  var STOCK_SKIP = 0;
  function stockMap(all, used) {
      var m = {}, skip = 0;
      Object.keys(all).forEach(function (k) {
        var r = all[k];
        /* 🐟 안 열린 수매 상품(이름에 활·생물)은 상시든 당일이든 «재고 없음» 으로 보낸다 (2026-10-28 홍팀장 「아직 안 열림이면
             당일 생물일 경우 조업 안 돼서 안 나올 수도 있는데 발주를 받으면 어케」). 생물 알도루묵 1팩이 「품절 안 풀림」 인데
             당일 줄이라 아예 안 보내져서(=모름) 가산프레시 발주가 그대로 들어왔다. 「수량최신화 전」 도 수매 상품이면 0 —
             모름으로 두는 10-20 예외(항공직송 생연어)는 이름에 활·생물이 없어 여기 안 걸린다.
             업체 전용 상품·마스터 [✅ 발주 승인] 은 서버가 이 0 보다 먼저 통과시킨다. */
        var sumaeLock = r.locked && isSumae(r);
        var ghost = r.stuck || (r.closed && r.left < 0);
        var spare = (used && !ghost) ? Math.max(0, (r.mine || 0) - (used[k] || 0)) : 0;
        /* 🙋 당일 줄은 «우리 몫»만 보낸다 (2026-11-02 홍팀장 「골뱅이 수량 있는데 왜 재고 문의 뜨냐 — 내가 수량 잡아 놓은 건 발주할 수 있게」).
             카탈로그는 당일을 masterc 잔여(총−판매)로 보는데, 우리가 잡은 것도 «판매» 로 빠져 잔여 0 → 재고 문의로 막혔다.
             잡은 것 − 시트에 나간 것이 남았으면 그 수를 보낸다 → 서버가 qtyD 로 실어 카탈로그·발주 차단을 푼다.
             0 은 안 보낸다 — 당일 0 은 여전히 masterc 잔여가 정한다(위 수매 잠김만 예외). */
        /* 🚫 단, 오늘 수량이 있었는데(총>0) 잔여 0 이고 우리 몫도 없으면 «재고 없음» 0 을 보낸다 (2026-11-08 홍팀장
             「소량은 발주 가능 / 재고 없음은 발주 불가로 하기로 했잖아」). 11-07 연안 깐멍게 15/15 를 다른 회사들이 다 잡았는데
             당일 0 은 masterc 당일 자료(변동 감시 창)만 정해서, 그 창이 안 돌던 토요일 오후 원데이웰마켓 2개가 접수됐다.
             이 패널은 그 시각에도 돌고 있었다(QTY_SNAP 18:25) — 보낼 수 있던 0 을 안 보낸 것. */
        if (r.kind !== '상시' && !sumaeLock) {
          if (spare > 0) m[k] = spare;
          else if (!r.locked && !r.free && r.leftRaw && !r.closed && r.left <= 0) m[k] = 0;
          return;
        }
        /* 🔒 안 풀린 줄(품절·안 풀림·수량최신화 전)은 «모름» 으로 둔다 — 보내지 않는다 (2026-10-20 홍팀장 「안 풀린 건 안 보내게 고쳐라」).
           예전엔 spare(=잡아둔 것 − 나간 것)를 보냈는데 잡아둔 게 없으면 그게 0 이 되어 서버에 «재고 없음» 으로 박히고
           업체 화면에서 발주가 막혔다. 출시 당일 상품은 수량이 풀리기 전까지 거의 항상 이 상태라 신상품마다 반복됐다
           (10-20 항공직송 생연어 3종 — 수량 웹엔 잔여 50 인데 카탈로그는 발주 불가).
           🔴 잡아둔 몫이 있으면 그건 진짜 팔 수 있는 수량이니 그대로 보낸다. 0 만 안 보내는 것이다.
           발주 대조(judge)는 이 함수를 안 쓴다 — 잠긴 줄을 잔여 0 으로 보고 «대기» 거는 규칙은 그대로다. */
        /* 🚫 같은 «잠김» 이라도 「품절」 배지가 붙은 것은 모름이 아니라 «재고 없음» 으로 보낸다 (2026-10-21 홍팀장).
             10-20 에 잠긴 줄을 통째로 «모름» 으로 돌렸더니, 서버는 모름을 «발주 허용» 으로 보기 때문에
             종일 안 풀리는 품절 상품까지 업체 화면에서 발주가 열렸다 — 잔여 숫자가 남아 있어도 잡기가
             열리지 않아 눌러도 안 잡히는 줄들이다(알도루묵 1팩: 주문 18개를 받아놓고 0개 잡음).
             10-20 에 고치려던 신상품은 「수량최신화 전」·「안 풀림」 쪽이고 「품절」 은 안 붙는다 —
             그래서 품절만 갈라낸다. 잡아둔 몫(spare)이 있으면 그건 진짜 팔 수 있으니 그대로 보낸다. */
        /* 🔴 2026-10-23 홍팀장 「수량 다 잡혀 있는데 왜 수량 문의로 안 풀리고 그냥 정상품으로 풀리냐」 —
             10-21 에 «품절» 만 갈라냈더니 「안 풀림」 이 여전히 모름(=발주 허용)으로 빠졌다.
             파싱부 주석에 적혀 있듯 「안 풀림」 은 **오늘 안 나온다**는 뜻이다(홍팀장 09-28) — 못 파는 것이니 0 이 맞다.
             «모름» 으로 둘 것은 「수량최신화 전」 하나뿐이다. 아직 안 열린 줄이라 0 으로 보내면
             출시 당일 신상품이 통째로 막힌다(10-20 항공직송 생연어).
             🔴 배지는 「수량최신화 전 안 풀림」 처럼 둘이 같이 붙어 온다 — 그래서 수량최신화를 **먼저** 본다.
             잡아둔 몫(spare)이 있으면 그건 진짜 팔 수 있는 수량이니 언제나 그대로 보낸다. */
        if (r.locked) {
          if (spare > 0) m[k] = spare;
          else if (sumaeLock) m[k] = 0;
          /* 🚫 2026-12-28 홍팀장 «수량최신화 전도 막아야지» — 데일리프라임샵이 수량 0·「🔒 수량최신화 전 안 풀림」 인
               속초 박달홍게 4kg 를 발주했다(모름 = 발주 허용). 위 10-20 예외(출시 당일 신상품)는 접는다 — 이제 «재고 없음» 0. */
          else if (/수량최신화|품절|안\s*풀림/.test(r.name)) m[k] = 0;
          else skip++;
          return;
        }
        /* 🟢 넉넉도 숫자로 보낸다 (2026-09-29 홍팀장 「넉넉도 혹시 모르니까 수량 넣고 가져와」) —
           «모름» 이 아니라 «충분» 이라는 게 서버에 남는다. 9999 = 넉넉 (소량·재고 없음 어디에도 안 걸림). */
        if (r.free && /넉넉/.test(r.leftRaw)) { m[k] = 9999; return; }
        if (!r.leftRaw || r.free) { skip++; return; }
        m[k] = Math.max(0, r.left) + spare;
      });
      ALIAS.forEach(function (a) {
        var base = m[nk(a.to)];
        if (base === undefined) return;
        Object.keys(all).forEach(function (k) {
          var r = all[k];
          if (r.kind !== '상시' || !a.hit(r.name)) return;
          m[k] = a.weight ? Math.floor(base / kgOf(r.name)) : base;
        });
      });
      /* 🐟 연어 — 자기 중량이 0 이어도 같은 묶음 다른 중량이 있으면 그 무게만큼 팔 수 있다. 「수량최신화 전」 은 모름 그대로. */
      FAM.forEach(function (f) {
        var ks = Object.keys(all).filter(function (k) { return f.re.test(k) && all[k].kind === '상시'; }), av = {}, dem = {};
        if (!ks.length) return;
        ks.forEach(function (k) { dem[k] = (used && used[k]) || 0; });
        var t = famSpread(dem, famHeld, all).t;
        ks.forEach(function (k) {
          var r = all[k];
          av[k] = r.free ? (f.pool ? 0 : Infinity) : (used ? Math.max(0, famHeld(r) - (t[k] || 0)) : 0) + ((r.locked || r.closed) ? 0 : Math.max(0, r.left));
        });
        ks.forEach(function (k) {
          if (/수량최신화/.test(all[k].name)) return;
          var kg = 0;
          ks.forEach(function (d) { if (d !== k && !/^이벤트/.test(d)) kg += av[d] * kgOf(d); });
          m[k] = Math.min(9999, av[k] + Math.floor(kg / kgOf(k) + 1e-9));
        });
      });
      STOCK_SKIP = skip;
      return m;
  }

  /* preset = 방금 가져오기가 긁어 둔 IDX (2026-09-29 홍팀장 「카탈로그 재고 보내기도 가져오기 누를 때 같이」).
     그걸 그대로 쓰면 창고를 두 번 긁지 않는다. 🔴 창고를 하나라도 못 읽은 판이면 보내지 않는다. */
  /* 🚚📦 수량 웹 상품 정보 → 카탈로그 (2026-10-13 홍팀장 「합포장 정보 다 취합했고 택배사 정보도 여기 다 들어 있잖아, 가져와」).
        재고 보낼 때 긁은 같은 판에서 줄마다 [상품명, 택배사, 합배송 개수, 배송비] 를 보낸다(상시·당일 모두). */
  function infoPush(all) {
    if (!all) return Promise.resolve(false);
    var rows = [];
    Object.keys(all).forEach(function (k) {
      var r = all[k];
      if (!r || !r.name) return;
      if (!r.courier && !r.hb && !r.shipRaw) return;
      /* ✂️ 이름 뒤 배지(💰 이벤트가~12-11 · 품절 안 풀림 등)를 떼고 보낸다 (12-09 홍팀장 «생새우 합배 수량 왜 안 써 있냐» —
            키가 «…1kg💰이벤트가~12-11» 로 들어가 카탈로그 상품과 안 맞았다) */
      var nm = dropTail(String(r.name).replace(/\s*💰.*$/, ''));
      rows.push([nm, r.courier || '', r.hb || 0, r.shipRaw || '']);
    });
    if (!rows.length) return Promise.resolve(false);
    return fetch(QTY_API, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'qtyinfo', key: QTY_KEY, rows: rows })
    }).then(function (r) { return r.json(); }).then(function (j) {
      var sEl = el('qtyb-stock');
      if (sEl && j && j.ok) sEl.textContent += ' · 택배사·합배송 ' + j.count + '개';
      return !!(j && j.ok);
    }).catch(function () { return false; });
  }
  /* 🆕 신상품 → 소식글 초안 (2026-10-16 홍팀장 「신상품 뜨면 소식글 초안 — 소식글 탭에 검토요청으로 넣어 놔」).
        이 페이지의 [🆕 신상품] 자료(newprodapi.php)를 그대로 서버 npsync 로. 처음 보는 신상품만 초안이 된다(서버가 거른다). */
  function npPush() {
    return fetch(new URL('newprodapi.php', location.href).href, { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.ok || !Array.isArray(j.list)) return false;
        var list = j.list.map(function (p) {
          return { gkey: p.gkey, gw: p.gw, name: p.name, day: p.day, opts: p.opts, hook: p.hook, intro: p.intro, points: p.points, ment: p.ment, spec: p.spec, url: p.url };
        });
        return fetch(QTY_API, {
          method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'npsync', key: QTY_KEY, list: list })
        }).then(function (r) { return r.json(); }).then(function (s) {
          var sEl = el('qtyb-stock');
          if (sEl && s && s.ok && s.added) sEl.textContent += ' · 🆕 신상품 소식글 초안 ' + s.added + '개';
          return !!(s && s.ok);
        });
      }).catch(function () { return false; });
  }
  /* 🛑 전 품목이 0 인 판은 보내지 않는다 (2026-10-20 홍팀장 「전체 다 내려가면 상시도 판단해서 내리는 건 아니다 —
        다 내리는 건 당일 상품만」).
     🔴 10-19 17:14, 마감 뒤라 수량 웹 1,810줄이 전부 「품절 안 풀림」·「🔒수량최신화 전 안 풀림」 으로 잠긴 판을 보냈다.
        잠김 = 0 규칙에 상시가 통째로 0 이 되어 카탈로그 637개 중 575개가 「🚫 재고 없음 · 문의」 로 굳었고,
        다음날 09:01 에 다시 보낼 때까지 업체가 거의 아무것도 담지 못했다.
        상시가 한꺼번에 다 떨어지는 일은 없다 — 그런 판은 «재고가 없는 것» 이 아니라 «아직 안 풀린 것» 이다.
        그래서 버리고 30분 뒤에 다시 본다. 전부 내려가는 건 당일 상품만 있는 일이고, 당일은 애초에 안 보낸다
        (stockMap 이 상시만 담는다 — 당일은 등록 토글이 기준). */
  var STOCK_SANE_MIN = 200;    // 이만큼은 돼야 비율을 믿는다 (상시 평소 1,300줄 남짓)
  var STOCK_SANE_MAX = 0.9;    // 0 인 줄이 9할을 넘으면 사고로 본다 (10-19 사고 99.9% · 정상인 날 6할대)
  function stockSane(rows, all) {
    if (rows.length < STOCK_SANE_MIN) return;
    var zero = 0;
    rows.forEach(function (r) { if (!r[1]) zero++; });
    if (zero / rows.length < STOCK_SANE_MAX) return;
    var lock = 0, live = 0;
    Object.keys(all || {}).forEach(function (k) {
      var r = all[k]; if (!r || r.kind !== '상시') return;
      live++; if (r.locked) lock++;
    });
    var err = new Error('상시 ' + rows.length + '개 중 ' + zero + '개가 재고 0'
      + (live ? ' · 잠긴 줄 ' + lock + '/' + live : '')
      + ' — 수량이 아직 안 풀린 판입니다. 카탈로그를 덮지 않았습니다 (수량 풀린 뒤 다시 눌러 주세요).');
    err.sane = true;   // 실패가 아니라 «일부러 안 보낸 것»
    throw err;
  }
  /* ⚠️ 상시 재고없음 급증 알림 (2026-10-20 홍팀장 「변동 감시에 상시 재고없음 급증 알림 붙여줘」).
     👀 변동 감시(mc-watch)는 masterc 만 읽는다 — 수량 웹은 다른 도메인이라 거기선 못 읽는다.
     개수를 아는 자리가 여기(보낸 판의 j.zero)라 알림도 여기서 띄운다. 알리는 두 가지:
       ① 가드가 전송을 막았을 때 — 통째로 잠긴 판(10-19 사고와 같은 모양)
       ② 막히진 않았는데 재고없음이 한 번에 크게 늘었을 때 — 9할 밑이라 가드는 안 걸리지만 수량이 덜 풀린 것
     탭이 뒤에 있어도 보이도록 브라우저 알림 · 탭 제목 · 패널 줄 세 군데에 띄운다. */
  var ZERO_LAST = 'qtybZeroLast';   // 직전에 보낸 재고없음 개수
  var ZERO_JUMP_N = 200;            // 직전보다 이만큼 늘면 알린다 (10-19 사고는 826 → 1,355)
  var ZERO_JUMP_X = 1.5;            // 또는 이 배수를 넘으면
  function titleWarn(on) {
    try {
      var t = String(document.title || '').replace(/^⚠️\s*/, '');
      document.title = (on ? '⚠️ ' : '') + t;
    } catch (e) {}
  }
  function stockAlert(msg) {
    titleWarn(true);
    try {
      if (window.Notification && Notification.permission === 'granted') {
        new Notification('⚠️ 카탈로그 재고', { body: msg, tag: 'qtyb-stock' });
      }
    } catch (e) {}
    var w = el('qtyb-stockwarn');
    if (w) { w.textContent = '⚠️ ' + hhmm() + ' ' + msg; w.style.display = 'block'; }
  }
  function stockCalm() {
    titleWarn(false);
    var w = el('qtyb-stockwarn');
    if (w) { w.style.display = 'none'; w.textContent = ''; }
  }
  function stockPush(auto, preset, fresh) {
    if (window.__QTYB_PUSHING) return Promise.resolve(false);
    var sEl = el('qtyb-stock');
    if (!stockOn()) {   // 🔒 다른 사람 브라우저에선 우리 카탈로그 재고를 덮지 않는다
      if (sEl) sEl.textContent = '📤 카탈로그 재고 보내기는 꺼져 있습니다 (마스터 유통 담당 브라우저 전용)';
      if (!auto) alert('카탈로그 재고 보내기는 마스터 유통 담당 브라우저에서만 됩니다.');
      return Promise.resolve(false);
    }
    var lastAll = null;
    window.__QTYB_PUSHING = true;
    if (sEl) sEl.textContent = '📤 보내는 중…';
    // 시트에 쓰인 주문 — 셋 중 하나라도 못 읽으면 null(우리 몫은 안 더한다)
    /* 🗓 날짜 탭이 «아직 없다» 는 답은 실패가 아니라 «아직 나간 것 0» 이다 (2026-11-24 홍팀장 「수량 잡았는데 왜 재고 없음」 — 생대구 6kg급
         우리 몫 10 인데 1124 탭이 안 만들어진 아침이라 셋 중 하나 실패 → used=null → 당일 우리 몫이 전부 0 으로 나갔다).
         읽기 자체가 실패한 경우(웹앱·프록시 먹통)는 그대로 null — 모르는 몫으로 발주를 열지 않는다. */
    var dateTally = tallyTab(dayTab()).catch(function (e) {
      if (e && /찾을 수 없/.test(e.message || '')) return { map: {}, lines: 0, tab: dayTab() };
      throw e;
    });
    var usedP = Promise.all([tallyTab(CFG.day), tallyTab(CFG.none, CFG.noneStart), dateTally]).then(function (ts) {
      var u = {};
      ts.forEach(function (t) { Object.keys(t.map).forEach(function (k) { u[k] = (u[k] || 0) + (t.map[k].qty || 0); }); });
      return u;
    }, function () { return null; });
    var src = fresh ? Promise.resolve(fresh) : preset
      ? (SCAN_FAIL.length ? Promise.reject(new Error('못 읽은 창고: ' + SCAN_FAIL.join(','))) : Promise.resolve(preset))
      : stockRows();
    return Promise.all([src, usedP]).then(function (x) { lastAll = x[0]; return stockMap(x[0], x[1]); }).then(function (m) {
      var rows = Object.keys(m).map(function (k) { return [k, m[k]]; });
      stockSane(rows, lastAll);   // 🛑 전 품목 0 인 판이면 여기서 멈춘다 (10-19 사고)
      function send(force) {
        return fetch(QTY_API, {
          method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'qtypush', key: QTY_KEY, rows: rows, skip: STOCK_SKIP, force: force || undefined })
        }).then(function (r) { return r.json(); });
      }
      /* 🔁 «줄어드는 저장» 가드에 막히면 한 번만 강제로 다시 보낸다 (2026-10-21).
         이 자리까지 왔다는 건 창고를 하나도 빠뜨리지 않고 읽었다는 뜻이다 — 못 읽은 창고가 있으면
         stockRows/SCAN_FAIL 이 위에서 이미 멈춰 세운다. 그러니 여기서 줄 수가 줄어든 이유는
         «안 풀린 줄을 일부러 뺀 것»(10-20 변경)뿐이고, 그건 막을 일이 아니다.
         🔴 막히면 서버 기준이 갱신되지 않아 그 뒤로 계속 막힌다 — 10-21 오전 내내 못 보낸 이유. */
      return send(false).then(function (j) {
        if (j && !j.ok && /많이 줄어/.test(String(j.error || ''))) {
          return send(true).then(function (j2) {
            if (j2 && j2.ok) j2.forced = String(j.error || '');
            return j2;
          });
        }
        return j;
      });
    }).then(function (j) {
      window.__QTYB_PUSHING = false;
      if (!j || !j.ok) throw new Error((j && j.error) || '서버가 거절했습니다');
      try { localStorage.setItem(STOCK_LAST, String(Date.now())); } catch (e) {}
      fpSave(fpOf(lastAll));
      if (sEl) sEl.textContent = '📤 ' + hhmm() + ' 보냄 · ' + j.count + '개 (재고없음 ' + j.zero + ' · 소량 ' + j.low + ')'
        + (STOCK_SKIP ? ' · 안 풀려서 안 보낸 줄 ' + STOCK_SKIP : '')
        + (j.forced ? ' · ⚠️ 줄 수 줄어 강제로 보냄' : '')
        + (auto ? ' · 자동' : '');
      /* ⚠️ 재고없음이 한 번에 크게 늘었으면 알린다 — 가드(9할)에 안 걸리는 급증을 사람이 보게 */
      var zeroN = +j.zero || 0, prev = -1;
      try { prev = parseInt(localStorage.getItem(ZERO_LAST) || '-1', 10); } catch (e) {}
      try { localStorage.setItem(ZERO_LAST, String(zeroN)); } catch (e) {}
      if (prev >= 0 && (zeroN - prev >= ZERO_JUMP_N || (prev > 0 && zeroN / prev >= ZERO_JUMP_X))) {
        stockAlert('상시 재고없음이 ' + prev + '개 → ' + zeroN + '개 (+' + (zeroN - prev) + ') 로 늘어 카탈로그에 반영했습니다 — 수량 웹이 덜 풀린 건지 보세요.');
      } else {
        stockCalm();
      }
      infoPush(lastAll);   // 🚚📦 같은 판으로 택배사·합배송도 (뒤에서 — 실패해도 재고 전송은 끝난 것)
      npPush();            // 🆕 신상품 → 소식글 초안 «검토요청» (뒤에서)
      return true;
    }).catch(function (e) {
      window.__QTYB_PUSHING = false;
      /* 🛑 가드가 막은 것은 «실패» 가 아니다 — 시계를 돌려 둔다. 안 돌리면 자동 전송이 1분마다
         창고 18곳을 다시 긁으며 밤새 같은 판정을 되풀이한다. 30분 뒤에 다시 본다. */
      if (e && e.sane) {
        try { localStorage.setItem(STOCK_LAST, String(Date.now())); } catch (e2) {}
        if (lastAll) fpSave(fpOf(lastAll));   // 같은 판으로 2분마다 또 막히고 또 알리지 않게
        stockAlert('카탈로그 재고를 안 보냈습니다 — ' + (e.message || e));   // ⚠️ 막은 것은 반드시 알린다
      }
      if (sEl) sEl.textContent = (e && e.sane ? '🛑 ' : '⚠️ ') + hhmm()
        + (e && e.sane ? ' 안 보냄 — ' : ' 재고 못 보냄 — ') + (e.message || e);
      if (!auto) alert((e && e.sane ? '카탈로그 재고를 보내지 않았습니다.\n\n' : '카탈로그 재고를 못 보냈습니다.\n\n') + (e.message || e));
      return false;
    });
  }

  /* 👀 바뀌면 바로 보낸다 (2026-11-02 홍팀장 「재고 보내기 30분 너무 길다, 새로운 거 있으면 감지해서 보내자 — 생굴 열린 지가 언젠데 아직도 품절」).
     👀 변동 감시(mc-watch)는 masterc 만 읽고 수량 웹은 다른 도메인이라 못 읽는다 → 감지도 이 패널이 한다.
     1분마다 창고를 긁어(1.6초) 줄 상태를 지난번 보낸 판과 대조, 바뀐 게 있으면 그 판을 그대로 보낸다.
     «상태» = 잠김 여부 + 잔여 구간(0·소량·충분·넉넉) + 우리 몫. 잔여 숫자가 1개씩 줄어드는 건 카탈로그 화면이 안 바뀌니 안 센다.
     🔴 보내면 카탈로그 사본을 다시 굽는다(시트 읽기) → 최소 2분 간격. 밤(22~06시)엔 30분 타이머만.
     30분 타이머는 그대로 둔다 — 시트에 나간 수량(우리 몫 계산)은 여기서 안 읽어서 그쪽이 맡는다. */
  var STOCK_FP = 'qtybStockFp', STOCK_FP_SCAN = 'qtybStockFpScan';
  var STOCK_GAP = 2 * 60 * 1000;
  function fpOf(all) {
    var o = {};
    Object.keys(all || {}).forEach(function (k) {
      var r = all[k]; if (!r) return;
      var st;
      if (r.locked) st = /수량최신화/.test(r.name) ? 'N' : 'L';
      else if (r.kind !== '상시') st = '';                 // 당일은 잔여를 안 보낸다 — 우리 몫만 본다
      else if (r.free) st = 'F';
      else if (!r.leftRaw) st = '-';
      else st = r.left <= 0 ? '0' : (r.left < 20 ? 'S' : 'K');
      o[k] = st + '|' + (r.mine || 0);
    });
    return o;
  }
  function fpLoad() { try { return JSON.parse(localStorage.getItem(STOCK_FP) || 'null'); } catch (e) { return null; } }
  function fpSave(fp) {
    try { localStorage.setItem(STOCK_FP, JSON.stringify(Object.assign(fpLoad() || {}, fp))); } catch (e) {}
  }
  function stockDetect(last) {
    var hh = kstHour();
    if (hh < 6 || hh >= 22) return;
    if (window.__QTYB_PUSHING || window.__QTYB_FPBUSY) return;
    if (Date.now() - last < STOCK_GAP) return;
    /* 수량 탭을 여러 개 띄워도 1분에 한 탭만 긁는다 */
    var scanned = 0;
    try { scanned = parseInt(localStorage.getItem(STOCK_FP_SCAN) || '0', 10) || 0; } catch (e) {}
    if (Date.now() - scanned < 50 * 1000) return;
    try { localStorage.setItem(STOCK_FP_SCAN, String(Date.now())); } catch (e) {}
    window.__QTYB_FPBUSY = true;
    stockRows().then(function (all) {
      var now = fpOf(all), prev = fpLoad();
      if (!prev) { fpSave(now); return; }                  // 처음 = 기준선만
      var moved = Object.keys(now).filter(function (k) { return prev[k] !== now[k]; });
      if (!moved.length) return;
      window.__QTYB_STOCKMOVE = Date.now();               // 🌙 밤 판 트리거 — 수량이 열리거나 바뀜
      var names = moved.slice(0, 3).map(function (k) { return String(all[k].name).replace(/\s*(품절|안\s*풀림|🔒?수량최신화 전)\s*/g, ' ').trim(); });
      return stockPush(true, null, all).then(function (ok) {
        var sEl = el('qtyb-stock');
        if (ok && sEl) sEl.textContent += ' · 👀 변화 ' + moved.length + '개(' + names.join(', ') + (moved.length > 3 ? ' …' : '') + ')';
      });
    }).catch(function () { /* 못 긁으면 다음 1분에 다시 — 30분 타이머가 오류를 보여 준다 */ }).then(function () {
      window.__QTYB_FPBUSY = false;
    });
  }

  /* ⏰ 30분마다 — 시간 제한 없이 (2026-10-14 홍팀장 「자동 보내기는 그냥 계속 켜 놓자, 컴 켜져 있으면」).
     예전엔 09:00~16:00 만 돌아서, 16시 뒤에 풀린 과메기가 15:54 의 «품절 안 풀림 = 0» 으로 남아 카탈로그에서 재고 없음이 됐다.
     이 탭이 켜져 있어야 돈다(서버가 수량 웹을 못 읽는다). 숨은 탭은 크롬이 타이머를 1분에 한 번으로 묶지만 30분 간격이라 상관없다.
     실패하면 다음 1분에 다시 한다(같은 30분 칸 안에서). */
  function stockTimer() {
    if (window.__QTYB_TIMER) clearInterval(window.__QTYB_TIMER);
    if (!stockOn()) { var s0 = el('qtyb-stock'); if (s0) s0.textContent = '📤 카탈로그 재고 보내기 꺼짐 (마스터 유통 담당 브라우저 전용)'; return; }
    function tick() {
      var last = 0;
      try { last = parseInt(localStorage.getItem(STOCK_LAST) || '0', 10) || 0; } catch (e) {}
      if (Date.now() - last >= 29 * 60 * 1000) { stockPush(true); return; }
      stockDetect(last);
    }
    window.__QTYB_TIMER = setInterval(tick, 60 * 1000);
    tick();
    setTimeout(tallyKeep, 90 * 1000);
  }

  function hhmm() {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false
    }).format(new Date());
  }

  function run() {
    RUN_BEG++; RUN_ERR = null;
    var p;
    try { p = Promise.resolve(runGo()); } catch (e) { p = Promise.reject(e); }
    return p.then(function (r) { RUN_END++; return r; }, function (e) { RUN_ERR = e; RUN_END++; throw e; });
  }
  function runGo() {
    var wm = parseInt(el('qtyb-wm').value, 10);
    WAIT_MAX = isNaN(wm) ? 5 : wm;
    try { if (el('qtyb-soff')) localStorage.setItem('qtyb_sumae_off', el('qtyb-soff').value || ''); } catch (e) {}
    var parsed = parseNeed(el('qtyb-in').value);
    var notes = foldAlias(parsed.map);                 // 연어·홍어처럼 한 줄에서 잡는 것들을 먼저 합친다
    var keys = Object.keys(parsed.map).filter(function (k) { return k.indexOf('#raw:') !== 0; });
    if (!keys.length) { el('qtyb-out').innerHTML = '<div class="warn">필요수량을 붙여넣어 주세요.</div>'; return; }
    needSave(el('qtyb-in').value);      // 마이페이지에서 그대로 쓰도록 담아 둔다
    DROPPED = {};                       // 새로 대조하면 ✕ 로 뺐던 것도 다시 살린다

    var go = idxReady();   // ⚡ 일부만 긁은 판이면 전부 긁는다(2분 안 창고는 재사용)
    var noneWarn = '';
    return go.then(function () { return loadMy(); }).then(function () {
      /* 재고 없음 탭 — 걸어 둔 대기가 누구 몫인지 가르는 데 쓴다. 못 읽으면 예전처럼(0) 가고 화면에 알린다. */
      return tallyTab(CFG.none, CFG.noneStart).then(function (no) {
        NONE_MAP = {};
        Object.keys(no.map).forEach(function (k) { NONE_MAP[k] = no.map[k].qty; });
      }, function () {
        NONE_MAP = {};
        noneWarn = '⚠️ 「재고 없음」 탭을 못 읽었습니다 — 걸어 둔 대기가 전부 이번 발주 몫으로 계산됐습니다(실제보다 적게 걸 수 있음).';
      });
    }).then(function () {
      /* 창고를 하나도 못 읽었으면 대조를 하지 않는다 — 하면 전부 «못 찾음» 으로 나와
         그 목록이 그대로 「재고 없음」 으로 갈 뻔한다(2026-09-28). */
      if (!haveIdx()) {
        el('qtyb-out').innerHTML = '<div class="hunt">🔒 창고를 하나도 못 읽었습니다 — 대조하지 않았습니다.<br>'
          + '수량 웹 로그인이 풀렸는지 보고, 다시 로그인한 뒤 [🔄 창고 전부 긁기] 를 눌러 주세요.</div>';
        return;
      }
      var hits = [], miss = [];
      notes = notes.concat(famPlan(parsed.map));         // 🐟 연어는 자기 중량이 모자라면 다른 중량으로
      keys = Object.keys(parsed.map).filter(function (k) { return k.indexOf('#raw:') !== 0; });
      keys.forEach(function (k) {
        var row = IDX[k];
        if (!row) { miss.push(parsed.map['#raw:' + k] || k); return; }
        var j = judge(row, parsed.map[k]);
        /* 🔴 붙여넣은 «원래 이름»을 들고 다닌다 (2026-09-28 사고).
           수량 웹 상품명에는 창고가 덧붙인 꼬리말이 있다 — 「… 500g급 품절 안 풀림」.
           그 이름으로 못 채운 목록을 내보냈더니 시트 J열과 안 맞아 한 줄도 못 내렸다.
           시트에서 줄을 찾을 때는 «시트에 적힌 이름», 즉 붙여넣은 원래 이름을 써야 한다. */
        j.raw = parsed.map['#raw:' + k] || row.name;
        hits.push(j);
      });
      if (noneWarn) notes.push(noneWarn);
      LAST_HITS = hits; LAST_MISS = miss;
      draw(hits, miss, parsed.bad, notes);
    });
  }

  /* 지금 화면에 창고가 여러 곳 섞여 있나 — 전체 창고 탭은 200줄에서 끊기니 붙여넣기에 못 쓴다. */
  function mixedView() {
    var whs = {}, n = 0;
    siteRows().forEach(function (tr) {
      var w = ctext(tr, 'wh');
      if (w && !whs[w]) { whs[w] = 1; n++; }
    });
    return n > 1;
  }

  var TAG = {
    set: ['t-set', '잡기'], 'set+wait': ['t-wait', '잡기+대기'], 'set+more': ['t-more', '잡기+증량'],
    wait: ['t-wait', '대기'], more: ['t-more', '증량요청'],
    ok: ['t-ok', '그대로'], over: ['t-ok', '여유'], release: ['t-rel', '풀어야'],
    free: ['t-free', '넉넉'],
    hunt: ['t-hunt', '🎯 구해야'], moreP: ['t-wait', '증량 답 기다림'], waitP: ['t-wait', '대기 중'],
    late: ['t-hunt', '⏰ 마감 지남']
  };

  /* ✅ [🚀 판정대로 실행] 을 눌렀는지 화면에 남긴다 (2026-10-21 홍팀장 「안 누르는 경우가 있는데 가끔 헷갈려」).
     실행이 끝나면 판을 다시 긁어 그리기 때문에 버튼 글자(「✅ N건 완료」)가 그 자리에서 사라졌다.
     → 이 표시는 **다음 대조를 가져올 때까지** 남는다(가져오기_당일·재고없음·수동 대조·비우기에서 지움). */
  /* 🔴 선언은 파일 맨 위(IIFE 최상단)에 있다 — 여기(깊은 블록)에 두면 버튼 핸들러에서 안 보인다 */
  function runDoneBadge() {
    if (!RUN_DONE) return '';
    var t = new Date(RUN_DONE.at);
    var hh = ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2);
    return '<span style="display:inline-block;background:#dcfce7;border:1px solid #16a34a;color:#166534;'
      + 'border-radius:7px;padding:3px 9px;font-size:12.5px;font-weight:800">✅ ' + hh + ' 판정대로 실행함 · '
      + RUN_DONE.ok + '건'
      + (RUN_DONE.skip ? ' · 건너뜀 ' + RUN_DONE.skip : '')
      + (RUN_DONE.bad ? ' · 실패 ' + RUN_DONE.bad : '')
      + '</span>';
  }
  /* ✅ 「재고 없음으로 이동」 도 눌렀는지 화면에 남긴다 (2026-11-02 홍팀장 「이동 버튼도 적용됐다고 확인 메시지 나오게」).
       실행 뒤 판을 다시 그리면 버튼 글자가 사라진다 — 판정대로 실행 배지와 같은 자리값으로 다음 대조까지 남긴다. */
  function sendDoneBadge() {
    if (!SEND_DONE) return '';
    var warn = SEND_DONE.miss || SEND_DONE.errs || !SEND_DONE.lines;
    var verb = CFG.mark ? '처리 메시지 남김' : '재고 없음으로 이동함';
    return '<span style="display:inline-block;background:' + (warn ? '#fef3c7' : '#dcfce7') + ';border:1px solid ' + (warn ? '#d97706' : '#16a34a')
      + ';color:' + (warn ? '#92400e' : '#166534') + ';border-radius:7px;padding:3px 9px;font-size:12.5px;font-weight:800">'
      + (warn ? '⚠️ ' : '✅ ') + SEND_DONE.at + ' ' + verb + ' · ' + SEND_DONE.lines + '줄 (' + SEND_DONE.units + '개)'
      + (SEND_DONE.miss ? ' · 못 내림 ' + SEND_DONE.miss : '')
      + (SEND_DONE.errs ? ' · 오류 ' + SEND_DONE.errs : '')
      + '</span>';
  }
  function draw(hits, miss, bad, notes) {
    // 손봐야 할 것 먼저 : 증량 → 대기 → 잡기 → 풀어야 → 그대로
    var ord = { late: 0, hunt: 0, more: 1, 'set+more': 1, wait: 2, 'set+wait': 2, moreP: 3, waitP: 3,
                set: 4, release: 5, over: 6, ok: 7, free: 8 };
    hits.sort(function (a, b) { return (ord[a.act] - ord[b.act]) || (b.need - a.need); });

    var h = '';

    /* 🎯 따로 구해야 할 수량 — 대기·증량 둘 다 막힌 몫. 오늘 못 파는 물량이라 제일 위에 둔다.
       홍팀장 2026-09-28 : 「대기 및 수량 요청 한번에 안될 경우 따로 구해야 할 수량 저장하여 노출」
       → 이 브라우저에 날짜와 함께 담아 두고, 패널을 다시 열어도 그대로 보인다. */
    huntSave(hits.filter(function (x) { return x.act === 'hunt'; }));
    huntPaint();               // 화면 표시는 한 곳에서만 — 담아 둔 것과 방금 나온 것이 갈리지 않게

    if (notes && notes.length) {
      h += '<div style="background:#eef2f7;border:1px solid #dde3ea;border-radius:8px;padding:7px 9px;margin:8px 0;font-size:12px">'
        + notes.join('<br>') + '</div>';
    }

    /* ⚠️ 잡았는데 안 쓴 것 — 마이페이지(우리가 잡은 것)를 긁어 만든다. 그래서 어느 화면에서도 보인다.
       홍팀장 2026-09-28 : 「잡은 수량 대비 사용한 상품 없는 것도 실시간으로 취합하여 알려줌」 */
    /* 🔴 2026-09-29 알도루묵 : 「사용」 칸(4)만 믿어서 «남음 1» 이라 했는데 날짜 시트엔 이미 5 가 나갔고
          이번 당일에 4 가 더 필요했다(아래 표는 잡기 9). 위아래가 딴소리를 했다.
          → 쓴 것 = max(사용 칸, 날짜 시트에 나간 것 + 이번 당일 필요). 같은 자로 센다. */
    var needBy = {};
    hits.forEach(function (x) { needBy[x.row.key] = (needBy[x.row.key] || 0) + (x.need || 0); });
    var idle = Object.keys(OURS).map(function (k) {
      var o = OURS[k];
      var out = (FAM_USED[k] != null ? FAM_USED[k] : DONE_MAP[k] != null ? DONE_MAP[k] : 0) + (needBy[k] || 0);
      var spent = Math.max(o.used, out);
      return { key: k, wh: o.wh, got: o.got, used: spent, left: o.got - spent,
               name: (IDX && IDX[k]) ? IDX[k].name : k };
    }).filter(function (o) { return o.left > 0; }).sort(function (a, b) { return b.left - a.left; });
    if (idle.length) {
      var tot = idle.reduce(function (n, o) { return n + o.left; }, 0);
      h += '<div class="warn">⚠️ 잡았는데 안 쓴 것 ' + idle.length + '건 · ' + tot + '개 — 마감까지 안 나가면 그대로 우리 몫입니다.<br>'
        + idle.slice(0, 12).map(function (o) {
            return '· ' + esc(o.wh) + ' / ' + esc(o.name) + ' 잡음 ' + o.got + ' · 쓴 것(나감+이번 발주) ' + o.used + ' → 남음 <b>' + o.left + '</b>';
          }).join('<br>')
        + (idle.length > 12 ? '<br>…' : '') + '</div>';
    }

    var rel = hits.filter(function (x) { return x.act === 'release'; });
    if (rel.length) {
      h += '<div class="warn">⏰ 마감 1시간 안 · 안 나간 몫 ' + rel.length + '건 — 풀지 않으면 그대로 우리 몫으로 남습니다.<br>' +
        rel.map(function (x) { return esc(x.row.name) + ' <b>' + x.over + '개</b>'; }).join(' · ') + '</div>';
    }
    if (miss.length) {
      h += '<div class="warn">🔎 수량 웹에서 못 찾은 상품 ' + miss.length + '건 — 이름이 한 글자라도 다르면 못 찾습니다(추측 매칭 안 함).<br>' +
        miss.map(esc).join(' · ') + '</div>';
    }
    if (bad && bad.length) {
      h += '<div class="warn">✂️ 수량을 못 읽은 줄 ' + bad.length + '건 : ' + bad.slice(0, 8).map(esc).join(' · ') + '</div>';
    }

    /* 🚀 판정대로 실제로 걸기 — 잡기 · 대기 · 증량요청 */
    var nSet = hits.filter(function (x) { return x.set; }).length;
    var nWait = hits.filter(function (x) { return x.wait; }).length;
    var nMore = hits.filter(function (x) { return x.more; }).length;
    var nUse = hits.filter(function (x) { return x.need > 0 && (x.mine + (x.set || 0)) > 0; }).length;
    if (nSet || nWait || nMore || nUse) {
      h += '<div style="background:#eef4ff;border:1px solid #c7d9f5;border-radius:9px;padding:9px 11px;margin:8px 0">'
        + '<div style="display:flex;gap:7px;align-items:center;flex-wrap:wrap">'
        +   '<button class="pri" id="qtyb-run">🚀 판정대로 실행</button>'
        +   '<span style="font-size:12.5px">잡기 <b>' + nSet + '</b> · 사용 <b>' + nUse + '</b> · 대기 <b>' + nWait + '</b> · 증량요청 <b>' + nMore + '</b></span>'
        +   runDoneBadge()                      // ✅ 이번 대조에서 이미 눌렀으면 표시
        + '</div>'
        + '<div style="margin-top:6px"><span class="mut">증량요청 사유</span> '
        +   '<input id="qtyb-why" value="' + esc(WHY_DEFAULT) + '" style="width:calc(100% - 80px);border:1px solid #cfd6e0;border-radius:6px;padding:5px 8px;font:12.5px Pretendard,sans-serif"></div>'
        + '<div id="qtyb-runlog" class="mut" style="margin-top:6px"></div></div>';
    } else if (RUN_DONE) {
      /* 다 걸어서 할 일이 없어진 판 — 그래도 «눌렀다» 는 표시는 남겨 둔다 */
      h += '<div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:9px;padding:9px 11px;margin:8px 0">'
        + runDoneBadge() + ' <span class="mut" style="font-size:12.5px">— 더 걸 것이 없습니다</span></div>';
    }

    h += '<div class="tw"><table><thead><tr><th>빼기</th><th>판정</th><th>창고</th><th>상품명</th><th>필요</th><th>잡음</th>' +
      '<th>잔여</th><th>잡기</th><th>대기</th><th>증량</th><th>마감</th></tr></thead><tbody>';
    hits.forEach(function (x) {
      var t = TAG[x.act] || TAG.ok;
      var ml = minsLeft(dlHour(x.row.dlRaw));
      h += '<tr>' +
        /* ✕ 중복이라고 판단한 줄은 실행 전에 뺀다 (홍팀장 2026-09-28 :
           「내가 중복인 걸 알면 판정대로 실행하기 전에 칸을 삭제할 수 있게 해줘」) */
        '<td><button class="drop" data-drop="' + esc(x.row.key) + '" title="이 줄 빼기">✕</button></td>' +
        '<td><span class="tag ' + t[0] + '">' + t[1] + '</span></td>' +
        '<td>' + esc(x.row.wh) + '</td>' +
        '<td class="nm">' + esc(x.row.name) + cpName(x.raw || x.row.name) + '<div class="mut">' + esc(x.why) + '</div></td>' +
        '<td><b>' + x.need + '</b></td>' +
        '<td>' + x.mine + '</td>' +
        '<td>' + x.row.left + '</td>' +
        '<td>' + (x.set ? '<b>' + ((x.ghost ? 0 : x.mine) + x.set) + '</b>' : '') + '</td>' +
        /* ✍️ 대기 총량을 손으로 늘려 바로 거는 칸 (2026-10-06 홍팀장 「대기 7·1 이 다른 발주 때 건 건데 이번에도
           필요할 수 있잖아 — 여기서 대기 수량 바꾸면 실제로 걸리게」). 칸 값 = 수량 웹에 걸린 우리 대기 «총량». */
        '<td style="white-space:nowrap">' + (x.wait ? '<b>+' + x.wait + '</b><br>' : '') +
          '<input class="wq" data-wk="' + esc(x.row.key) + '" type="number" min="0" value="' + waitNow(x.row.key) + '" ' +
          'style="width:46px;border:1px solid #cfd6e0;border-radius:5px;padding:2px 4px;font:12px Pretendard,sans-serif" title="걸어 둘 대기 총량">' +
          ' <button class="wgo" data-wk="' + esc(x.row.key) + '" style="font-size:11px;padding:2px 6px">걸기</button>' +
          (waitNow(x.row.key) > 0 ? '<br><button class="w2m" data-wk="' + esc(x.row.key) + '" style="font-size:11px;padding:2px 6px;margin-top:3px" title="대기는 그대로 두고 증량요청을 더 건다">＋ 증량</button>' : '') +
          '</td>' +
        '<td>' + (x.more || '') + '</td>' +
        '<td class="mut">' + esc(x.row.dlRaw.replace(/^.*?:\s*/, '')) + (ml != null && ml <= 120 ? ' <b>' + ml + '분</b>' : '') + '</td>' +
        '</tr>';
    });
    h += '</tbody></table></div>';

    // 붙여넣기용 — 지금 화면 표 순서 그대로 세로 한 줄
    /* 📋 못 채운 목록 — 시트에서 「재고 없음」 으로 내릴 몫.
       🔴 증량요청 건 것만 뽑으면 안 된다(홍팀장 2026-09-28) : 꽃게처럼 290개 필요한데 잔여가 모자라
          130개만 잡은 줄은 증량·대기 어디에도 안 걸려 있어도 «160개는 못 채운 것»이다.
          → 판정이 무엇이든 «못 메운 몫(hole)» 이 있으면 전부 여기 담는다. */
    var holes = hits.filter(function (x) { return (x.hole || 0) > 0; });
    /* 🔴 아직 «잡지 않은 것»이 남아 있으면 못 채운 목록을 못 뽑게 막는다 (2026-09-28 사고).
       잡기 전에 뽑으면 전 품목이 부족분으로 나온다 — 그 목록을 시트에 넣어 당일 271줄이
       통째로 「재고 없음」 으로 내려갔다. 잡을 수 있었던 것까지 빠졌다.
       먼저 [🚀 판정대로 실행] 으로 잡고, 그러고도 남는 몫만 내려야 한다. */
    /* 🔴 막는 것은 «잡을 수 있는데 아직 안 잡은 것(nSet)» 뿐이다.
       대기·증량요청은 걸어 두어도 오늘 물건이 오는 것이 아니니 못 채운 몫에 들어가는 것이 맞다.
       (2026-09-28 : 셋 다 막았더니 증량요청이 남아 목록을 영영 못 뽑았다) */
    var pending = nSet;
    h += '<div style="display:flex;gap:6px;margin-top:9px;flex-wrap:wrap;align-items:center">' +
      '<button class="pri" id="qtyb-send">🚫 재고 없음으로 이동' + (holes.length ? ' (' + holes.length + ')' : '') + '</button>' +
      '<span id="qtyb-sendmark">' + sendDoneBadge() + '</span></div>' +
      '<div class="mut" style="margin-top:5px">잡고도 남은 몫 전부(대기·증량 걸어 둔 것 포함)가 시트 「당일」 에서 「재고 없음」 으로 내려갑니다.</div>';

    el('qtyb-out').innerHTML = h;

    var byKey = {};
    hits.forEach(function (x) { byKey[x.row.key] = x; });

    /* ✕ 줄 빼기 — 중복이라고 판단한 줄을 실행 전에 뺀다. 뺀 줄은 잡기·대기·증량·내리기에서 모두 빠진다. */
    [].forEach.call(document.querySelectorAll('#' + PANEL_ID + ' [data-drop]'), function (b) {
      b.onclick = function () {
        var k = this.getAttribute('data-drop');
        DROPPED[k] = 1;
        draw(hits.filter(function (x) { return !DROPPED[x.row.key]; }), miss, bad, notes);
      };
    });

    /* ✍️ 대기 총량 손으로 걸기 — 걸기 직전 그 줄을 다시 읽어(freshRow) 지금 걸린 수보다 «늘릴 때만» 보낸다.
       do=wait 의 qty 는 우리 회사 대기 총량이다(actWait 주석). 줄이기는 수량 웹 동작을 확인 못 해서 막아 둔다 — 수량 웹에서 직접. */
    [].forEach.call(document.querySelectorAll('#' + PANEL_ID + ' .wgo'), function (b) {
      b.onclick = function () {
        var k = this.getAttribute('data-wk'), x = byKey[k];
        var inp = document.querySelector('#' + PANEL_ID + ' .wq[data-wk="' + k.replace(/"/g, '\\"') + '"]');
        var n = parseInt(inp && inp.value, 10);
        if (!x || isNaN(n) || n < 0) { alert('대기 수량을 숫자로 넣어 주세요.'); return; }
        var btn = this; btn.disabled = true;
        freshRow(x.row).then(function (f) {
          if (n === f.wait) { alert('이미 대기 ' + f.wait + '개가 걸려 있습니다.'); return; }
          if (n < f.wait) { alert('지금 걸린 대기 ' + f.wait + '개보다 적게는 여기서 못 줄입니다 — 수량 웹에서 직접 줄여 주세요.'); return; }
          if (!confirm(x.row.name + '\n\n대기 ' + f.wait + '개 → ' + n + '개 (' + (n - f.wait) + '개 추가)\n수량 웹에 실제로 겁니다.')) return;
          return qpost({ do: 'wait', tab: whTab(x.row), nkey: x.row.key, co: x.row.co, qty: n }).then(function () {
            return loadMy().then(function () { run(); });
          });
        }).catch(function (e) { alert('대기를 못 걸었습니다 — ' + (e.message || e)); })
          .then(function () { btn.disabled = false; });
      };
    });

    /* ⇄ 대기 → 증량 전환 (2026-10-14 홍팀장 「대기가 너무 많은 건 증량으로 전환하는 버튼」).
       🔴 대기와 증량이 둘 다 살아 있으면 타이밍 따라 두 번 받는 참사가 난다(홍팀장) →
          ① 잔여가 남아 있으면 증량이 안 걸리니 아무것도 안 한다 ② 대기를 먼저 줄이고 다시 읽어
          «정말 줄었는지» 확인 ③ 줄었을 때만 그만큼 증량을 건다. 대기가 안 줄었으면 증량은 안 건다. */
    [].forEach.call(document.querySelectorAll('#' + PANEL_ID + ' .w2m'), function (b) {
      b.onclick = function () {
        var k = this.getAttribute('data-wk'), x = byKey[k];
        if (!x) return;
        var btn = this; btn.disabled = true;
        freshRow(x.row).then(function (f) {
          if (!f.wait) { alert('걸려 있는 대기가 없습니다.'); return; }
          if (f.left > 0) { alert('잔여 ' + f.left + '개가 남아 있어 증량요청을 걸 수 없습니다(수량 웹 규칙) — 대기를 그대로 둡니다.'); return; }
          /* 🔴 2026-11-12 홍팀장 「증량 안 됐으면 대기라도 걸어야지, 우선순위 밀리잖아」 — 대기는 줄이지 않는다.
                증량만 «더» 건다. 둘 다 받으면 dedupRun 이 남은 쪽을 무른다(10-26). */
          var s = prompt(x.row.name + '\n\n지금 대기 ' + f.wait + '개' + (f.more ? ' · 답 기다리는 증량 ' + f.more + '개' : '')
            + '\n증량요청 몇 개를 더 걸까요? (대기는 그대로 둡니다 — 줄 자리 유지)', String(f.wait));
          if (s == null) return;
          var n = parseInt(s, 10);
          if (isNaN(n) || n <= 0) return;
          var why = (el('qtyb-why') && el('qtyb-why').value.trim()) || WHY_DEFAULT;
          return qpost({ do: 'more', tab: whTab(x.row), nkey: x.row.key, co: x.row.co, qty: f.more + n, why: why })
            .then(function () { alert('대기 ' + f.wait + '개는 그대로, 증량요청 ' + (f.more + n) + '개로 걸었습니다.'); })
            .then(function () { return loadMy().then(function () { run(); }); });
          /* (옛 전환 코드 — 대기를 줄이고 증량. 11-12 폐기, 안 탄다) */
          return qpost({ do: 'wait', tab: whTab(x.row), nkey: x.row.key, co: x.row.co, qty: f.wait - n })
            .then(function () { return freshRow(x.row); })
            .then(function (g) {
              if (g.wait !== f.wait - n) throw new Error('대기가 ' + f.wait + ' → ' + g.wait + '개로 남아 있어 증량은 걸지 않았습니다 — 수량 웹에서 대기를 확인해 주세요');
              return qpost({ do: 'more', tab: whTab(x.row), nkey: x.row.key, co: x.row.co, qty: g.more + n, why: why })
                .then(function () { alert('대기 ' + f.wait + ' → ' + g.wait + '개, 증량요청 ' + (g.more + n) + '개로 바꿨습니다.'); });
            })
            .then(function () { return loadMy().then(function () { run(); }); });
        }).catch(function (e) { alert('전환 실패 — ' + (e.message || e)); })
          .then(function () { btn.disabled = false; });
      };
    });

    var runBtn = el('qtyb-run');
    if (runBtn) runBtn.onclick = function () {
      /* 할 일을 한 줄로 늘어놓는다 — 잡기부터. 잔여를 먼저 먹고 나서 대기·증량을 걸어야
         「잡을 수 있었는데 대기를 건」 일이 안 생긴다. */
      var jobs = [];
      hits.forEach(function (x) { if (x.set)  jobs.push({ t: '잡기',   x: x, n: x.mine + x.set, f: function () { return actSet(x); } }); });
      /* 잡은 뒤 «사용» 을 채운다 — 잡아만 두고 안 썼다고 잡히면 마감 때 풀라는 경고가 뜬다.
         잡기가 없던 줄(이미 넉넉히 잡아 둔 것)도 채워야 하므로 필요수량이 있는 줄 전부를 본다. */
      hits.forEach(function (x) { if (x.need > 0) jobs.push({ t: '사용', x: x, n: Math.min((x.used || 0) + x.need, x.mine + (x.set || 0)), f: function () { return actUsed(x); } }); });
      hits.forEach(function (x) { if (x.wait) jobs.push({ t: '대기',   x: x, n: x.wait,        f: function () { return actWait(x); } }); });
      var why = (el('qtyb-why') && el('qtyb-why').value.trim()) || WHY_DEFAULT;
      hits.forEach(function (x) { if (x.more) jobs.push({ t: '증량요청', x: x, n: x.more,      f: function () { return actMore(x, why); } }); });
      if (!jobs.length) return;
      if (!confirm('수량 웹에 실제로 겁니다 — ' + jobs.length + '건\n\n'
          + jobs.slice(0, 15).map(function (j) { return '· [' + j.t + '] ' + j.x.row.name + ' ' + j.n; }).join('\n')
          + (jobs.length > 15 ? '\n…' : '')
          + '\n\n증량요청 사유 : ' + why)) return;

      var btn = this, ok = 0, bad = [], badX = [], skip = [];
      btn.disabled = true;
      var log = el('qtyb-runlog');
      (function step(i) {
        /* ⏹ 자동 발주 중지(12-03 홍팀장 「누른 순간에 멈추고 어디까지 했는지 보고」) — 다음 건을 걸기 전에 끊고, 건 것만 남긴다 */
        if (i < jobs.length && AF.stop) {
          AF.runCut = { done: i, total: jobs.length, list: jobs.slice(0, i).map(function (j) { return '[' + j.t + '] ' + j.x.row.name + ' ' + j.n; }) };
          RUN_DONE = { at: Date.now(), ok: ok, skip: skip.length, bad: bad.length, cut: true };
          btn.disabled = false; btn.textContent = '⏹ ' + i + '/' + jobs.length + '건에서 멈춤';
          return;
        }
        if (i >= jobs.length) {
          btn.textContent = (bad.length ? '⚠️ ' : '✅ ') + ok + '건 완료'
            + (skip.length ? ' · ' + skip.length + '건 건너뜀' : '')
            + (bad.length ? ' · ' + bad.length + '건 실패' : '');
          /* ✅ 눌렀다는 표시를 다음 대조까지 남긴다 — 바로 아래 scanAll 이 화면을 새로 그려도 안 지워진다 */
          RUN_DONE = { at: Date.now(), ok: ok, skip: skip.length, bad: bad.length, skipList: skip.slice(), badList: bad.slice(), badX: badX.slice() };
          var h2 = '';
          if (bad.length)  h2 += '<b style="color:#b91c1c">안 된 것</b><br>' + bad.map(esc).join('<br>');
          if (skip.length) h2 += (h2 ? '<br><br>' : '') + '<b>건너뛴 것</b> — 이미 되어 있어 다시 걸지 않았습니다<br>' + skip.map(esc).join('<br>');
          log.innerHTML = h2 || '다 걸었습니다. 다시 세는 중…';
          /* 끝나면 바로 다시 긁어 판정을 새로 낸다 — 방금 건 것이 반영된 화면을 보여 주고,
             두 번 눌러도 «할 일 없음» 이 되게 한다. */
          /* 🔴 12-14 추어탕 등 7건: 2분 안에 긁은 창고를 재사용(SCAN_CACHE)해서, 다 잡아 놓고도 옛 숫자로
             «잡을 수 있는데 안 잡은 것 7건» 이라며 자동이 멈췄다(12-11 09:37 도 같은 증상) → 실행 뒤엔 반드시 새로 긁는다. */
          SCAN_CACHE = {};
          scanAll().then(function () { return loadMy(); }).then(function () {
            btn.disabled = false;
            run();
          });
          return;
        }
        var j = jobs[i];
        btn.textContent = '거는 중 ' + (i + 1) + '/' + jobs.length;
        log.textContent = '[' + j.t + '] ' + j.x.row.name + ' ' + j.n;
        j.f().then(function (r) {
          if (r && r.skip) skip.push('· [' + j.t + '] ' + j.x.row.name + ' — ' + r.skip);
          else ok++;
        }, function (e) {
          bad.push('· [' + j.t + '] ' + j.x.row.name + ' — ' + (e.message || e));
          badX.push({ t: j.t, n: j.n, x: j.x, err: String((e && e.message) || e) });
        }).then(function () { setTimeout(function () { step(i + 1); }, 320); });
      })(0);
    };

    /* 🚫 시트에 바로 보내기 — 복사·붙여넣기 없이 「재고 없음」 으로 내린다 */
    el('qtyb-send').onclick = function () {
      if (!holes.length) { alert('못 채운 것이 없습니다 — 내릴 줄이 없습니다.'); return; }
      if (pending && !confirm('아직 «잡을 수 있는데 안 잡은 것» 이 ' + pending + '건 남아 있습니다.\n'
          + '이대로 내리면 그만큼도 「재고 없음」 으로 갑니다.\n\n그래도 내릴까요?')) return;
      var btn = this, old = btn.textContent;
      btn.disabled = true; btn.textContent = '수량 다시 확인 중…';
      recheckHoles(holes).then(function (chk) {
        var savedTxt = chk.saved.length
          ? '🟢 그 사이 수량이 생겨 덜 내림 — 잔여가 있는 줄은 다시 대조해서 잡으세요\n'
            + chk.saved.map(function (s) { return '· ' + s.name + ' ' + s.from + '개 → ' + s.to + '개 (우리 잡음 ' + s.mine + ' · 잔여 ' + s.left + ')'; }).join('\n') + '\n\n'
          : '';
        var unreadTxt = chk.unread.length ? '⚠️ 수량을 다시 못 읽어 대조 때 값으로 내림: ' + chk.unread.join(', ') + '\n\n' : '';
        if (!chk.list.length) {
          btn.disabled = false; btn.textContent = old;
          alert(savedTxt + '내릴 줄이 없습니다.');
          return;
        }
        var list = chk.list.map(function (c) { return { name: (c.x.raw || c.x.row.name), qty: c.qty, msg: markMsg(c.x) }; });
        if (!confirm(savedTxt + unreadTxt + (CFG.mark ? '주문 줄 ' + CFG.mark + '열에 처리 메시지를 남깁니다 — ' : '「재고 없음」 으로 내립니다 — ') + list.length + '건\n\n'
            + list.slice(0, 15).map(function (r) { return '· ' + r.name + ' ' + r.qty + '개' + (CFG.mark ? ' → ' + r.msg : ''); }).join('\n')
            + (list.length > 15 ? '\n…' : ''))) { btn.disabled = false; btn.textContent = old; return; }
        btn.textContent = '시트에 보내는 중…';
        sendOut(list);
      });
      function sendOut(list) {
      sheetPost('out', list).then(function (j) {
        btn.disabled = false;
        btn.textContent = '✅ ' + j.done.length + '건 내림';
        SEND_DONE = {
          at: hhmm(),
          lines: j.done.reduce(function (s, d) { return s + (+d.moved || 0); }, 0),
          units: j.done.reduce(function (s, d) { return s + (+d.units || 0); }, 0),
          miss: j.miss.length, errs: j.errs.length, done: j.done
        };
        var mark = el('qtyb-sendmark'); if (mark) mark.innerHTML = sendDoneBadge();
        var m = (CFG.mark ? '📝 처리 메시지를 남겼습니다 (' + CFG.mark + '열)\n\n' : '🚫 재고 없음으로 내렸습니다\n\n')
          + (j.done.length ? j.done.map(function (d) { return '· ' + d.name + ' — ' + d.moved + '줄 (' + d.units + '개)'; }).join('\n') : '(없음)')
          + (j.miss.length ? ('\n\n못 내린 것(당일에 그 상품 줄이 없음)\n' + j.miss.map(function (d) { return '· ' + d.name + ' ' + d.want + '개'; }).join('\n')) : '')
          + (j.errs.length ? ('\n\n오류\n' + j.errs.join('\n')) : '')
          + '\n\n당일에 남은 주문 ' + j.left + '줄';
        alert(m);
        if (j.done.length) usedAfterOut(j.done);
      }, function (e) {
        btn.disabled = false; btn.textContent = old;
        alert('시트에 보내지 못했습니다 — ' + (e.message || e));
      });
      }
    };
  }

  /* ✍️ 재고 없음으로 내린 뒤 «사용» 을 실제로 나가는 수량으로 내린다 (2026-10-06 홍팀장 다슬기 :
     잡음 3 · 필요 4(2개짜리 주문 2건) → 실행이 사용 3 을 적고, 주문 1건(2개)이 재고 없음으로 내려가
     실제로 나가는 건 2개뿐인데 사용은 3 으로 남았다. 주문은 쪼갤 수 없어 남는 1개는 아직 우리 몫이다).
     사용 = 날짜 시트에 나간 것 + 당일에 남은 것 (잡은 것까지). 적힌 게 그보다 크면 그 값으로 내린다.
     연어·홍어처럼 여러 이름을 한 줄로 합치는 상품은 시트 이름과 줄이 달라 건드리지 않는다. */
  function usedAfterOut(done) {
    tallyTab(CFG.day).then(function (dg) {
      var todo = [];
      done.forEach(function (d) {
        var k = nk(d.name), row = IDX && IDX[k];
        if (!row || !row.co) return;
        if (famOf(k) || ALIAS.some(function (a) { return a.hit(d.name) || nk(a.to) === k; })) return;
        var target = (DONE_MAP[k] || 0) + ((dg.map[k] && dg.map[k].qty) || 0);
        todo.push({ name: d.name, row: row, target: target });
      });
      var log = [];
      return todo.reduce(function (p, t) {
        return p.then(function () {
          return freshRow(t.row).then(function (f) {
            var v = Math.min(t.target, f.mine);
            if (f.used <= v) return;
            return qpost({ do: 'used', tab: whTab(t.row), nkey: t.row.key, co: t.row.co, val: v })
              .then(function () { log.push(t.name + ' ' + f.used + ' → ' + v); });
          }).catch(function (e) { log.push(t.name + ' — 사용 못 고침(' + (e.message || e) + ')'); });
        });
      }, Promise.resolve()).then(function () {
        if (log.length) alert('✍️ 사용 수량을 실제로 나가는 만큼으로 고쳤습니다\n\n' + log.join('\n'));
      });
    }).catch(function (e) {
      alert('✍️ 사용 수량 맞추기 실패 — 당일 탭을 못 읽었습니다(' + (e.message || e) + '). 사용 칸은 손으로 확인해 주세요.');
    });
  }

  /* 🎯 구해야 할 수량 담아 두기 — 브라우저에 오늘 날짜로만 남긴다(어제 것이 섞이면 헷갈린다).
     🔴 사생활 보호 창 등에서 localStorage 가 막히면 던진다 → 통째로 감싼다. 담지 못해도 화면은 돌아야 한다. */
  var HKEY = 'qtybHunt';
  function today() {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
  }
  function huntSave(list) {
    try {
      localStorage.setItem(HKEY, JSON.stringify({
        date: today(), at: hhmm(),
        items: list.map(function (x) {
          return { wh: x.row.wh, name: x.row.name, qty: x.hunt || x.hole || 0, why: x.why };
        })
      }));
    } catch (e) {}
  }
  function huntLoad() {
    try {
      var o = JSON.parse(localStorage.getItem(HKEY) || 'null');
      if (o && o.date === today() && o.items && o.items.length) return o;
    } catch (e) {}
    return null;
  }
  function huntPaint() {
    var box = el('qtyb-hunt');
    if (!box) return;
    var o = huntLoad();
    if (!o) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="hunt">🎯 오늘 따로 구해야 할 수량 ' + o.items.length + '건 <span style="opacity:.7;font-size:11.5px">('
      + esc(o.at) + ' 대조)</span><br>'
      + o.items.map(function (i) {
          return '· ' + esc(i.wh) + ' / ' + esc(i.name) + ' <b>' + i.qty + '개</b>';
        }).join('<br>')
      + '<div style="margin-top:6px"><button id="qtyb-hclr" style="background:#374151;color:#fff;border-color:#4b5563">구한 것 지우기</button></div></div>';
    var b = el('qtyb-hclr');
    if (b) b.onclick = function () { try { localStorage.removeItem(HKEY); } catch (e) {} huntPaint(); };
  }

  /* 📋 상품명 옆 복사 버튼 (2026-09-29 홍팀장) — 시트·수량 웹에서 찾을 때 쓴다.
     수량 웹 상품명에 붙는 「품절 안 풀림」·「수량최신화 전」 꼬리말은 떼고 복사한다(그대로면 검색이 안 걸린다). */
  function cpName(name) {
    var n = String(name || '').replace(/(\s*(품절|안\s*풀림|수량최신화\s*전))+\s*$/, '').trim();
    return ' <button type="button" class="qtyb-cp" data-cp="' + esc(n) + '" title="상품명 복사"'
      + ' style="border:1px solid #cfd6e0;background:#fff;border-radius:5px;padding:0 5px;font-size:11px;cursor:pointer;vertical-align:1px">📋</button>';
  }
  if (!window.__QTYB_CPBOUND) {
    window.__QTYB_CPBOUND = true;
    document.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('.qtyb-cp') : null;
      if (!b) return;
      e.preventDefault(); e.stopPropagation();
      var t = b.getAttribute('data-cp') || '';
      var fin = function (ok) { b.textContent = ok ? '✅' : '❌'; setTimeout(function () { b.textContent = '📋'; }, 1200); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { fin(true); }, function () { fin(false); });
      else fin(false);
    }, true);
  }

  function copy(text, btn, extra) {
    var old = btn.textContent;
    function done(ok) {
      btn.textContent = ok ? ('✅ 복사됨' + (extra ? ' (' + extra + ')' : '')) : '❌ 복사 실패';
      setTimeout(function () { btn.textContent = old; }, 1800);
    }
    if (!text) { btn.textContent = '비어 있음'; setTimeout(function () { btn.textContent = old; }, 1400); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { fallback(); });
    } else fallback();
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px';
      document.body.appendChild(ta); ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove(); done(ok);
    }
  }

  /* 🤖 자동 발주 (2026-12-03 홍팀장 「10분에 한 번 긁어 온 주문 → 발주대조 → 재고 없음 → 발주 웹 F3 → 이상 없으면 F4,
        F3 에서 안 넘어가면 폰으로 알림」 · 「발주는 짧게 자주 — 수량 구하기도 좋고 관리팀 부하도 안 걸린다」).
     차례 : 서버 자동 보내기(10분)가 당일 시트에 새 줄을 붙이면(AUTOPUSH_LAST_SENT 가 바뀌면) 이 패널이
       ① [📄 가져오기_당일] → ② [🚀 판정대로 실행] → ③ [🚫 재고 없음으로 이동]  (사람이 누르는 버튼 그대로, 확인창만 대신 답함)
       ④ 상설 웹앱 autorows 로 당일 E:N 읽기 → ⑤ 발주 웹(wk.php)을 숨은 틀에 띄워 붙여넣기 → F3 → 이상 없으면 F4
       ⑥ 등록된 줄만 오늘 날짜 탭으로(automove — 「➡️ 오늘 시트로 이동」 과 같은 처리: 10칸→9칸·원가·마진 색)
     막히면 서버에 «멈춤»을 적고(AUTOFLOW_HOLD → 폰 알림) 10분마다 다시 시도한다.
     12-15 «잡을 수 있는데 안 잡힌 것» 은 한 번 더 잡고, 그래도 안 되면 그 상품 줄만 당일에 남기고 나머지는 등록까지 간다.
     스위치 = 서버 AUTOFLOW_ON ('0' 꺼짐 / 'f3' 발주체크까지만 / '1' 등록까지). 홍팀장 브라우저(qtybStockOn)에서만 돈다. */
  var AF = { busy: false, log: [] };
  function afSay(t) { AF.log.push(hhmm() + ' ' + t); if (AF.log.length > 40) AF.log.shift(); try { console.log('[자동 발주] ' + t); } catch (e) {} var s = el('qtyb-af'); if (s) s.textContent = '🤖 ' + hhmm() + ' ' + t; }
  function afApi(action, extra) {
    var b = { action: action, key: QTY_KEY }; if (extra) Object.keys(extra).forEach(function (k) { b[k] = extra[k]; });
    return fetch(QTY_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(b) }).then(function (r) { return r.json(); });
  }
  /* stopState 를 주면 기다리는 동안 중지가 눌렸을 때 그 글로 멈춘다(이미 보낸 요청은 못 거두니 «결과 확인 필요» 를 적어 둔다) */
  function afWait(test, ms, step, stopState) {
    var t0 = Date.now();
    return new Promise(function (res, rej) {
      (function poll() {
        var v; try { v = test(); } catch (e) { v = null; }
        if (v) return res(v);
        if (stopState && AF.stop) return rej(afStopErr(stopState));
        if (Date.now() - t0 > ms) return rej(new Error('시간 초과 (' + Math.round(ms / 1000) + '초)'));
        setTimeout(poll, step || 400);
      })();
    });
  }
  function afSleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function afKst() { return new Date(Date.now() + 9 * 3600000); }
  /* 🌙 12-11 홍팀장 «시간 제한 두지 말고 들어온 발주 감시해 · 4시 이후 주문은 당일에만 잡아두고 수량만 잡아야 해 ·
        다음날 9시 반 처음 돌릴 때 그 날짜로 실제 발주 넣고 넘겨 · 먼저 잡아뒀으면 수량도 안 잡아야 해».
     낮 판 = 평일 09:30~16:00 — 예전 그대로(대조 → 재고 없음 → F3·F4 → 오늘 탭).
     밤 판 = 그 밖 전부 — 대조 + 판정대로 실행(잡기·대기)만. 재고 없음 이동·발주 웹·오늘 탭 이동·재고 없음 다시 보기는 안 한다.
       기준 날짜 = 다음 영업일 탭(평일 09:30 전이면 오늘 탭). 그 탭이 없으면 «나간 것 0» — 밤에 잡은 몫은 아침 판이 여유로 보고 또 안 잡는다. */
  function afNightNow() {
    if (AF.nightOnly) return true;   // 🌙 2027-01-01 AUTOFLOW_ON='night' — 서버가 «업무 시간 밖»(공휴일 포함)이라고 한 때만 돈다, 판은 늘 밤 판
    var k = afKst(), wd = k.getUTCDay(), hm = k.getUTCHours() * 60 + k.getUTCMinutes();
    return !(wd >= 1 && wd <= 5 && hm >= 9 * 60 + 30 && hm < 16 * 60);
  }
  function afNightTab() {
    var k = afKst(), wd = k.getUTCDay(), hm = k.getUTCHours() * 60 + k.getUTCMinutes();
    if (wd >= 1 && wd <= 5 && hm < 9 * 60 + 30) return todayTab();
    var d = new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()));
    do { d = new Date(d.getTime() + 86400000); } while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
    return ('0' + (d.getUTCMonth() + 1)).slice(-2) + ('0' + d.getUTCDate()).slice(-2);
  }
  /* 🌙 밤 판에서 아직 못 채운 줄 수(잡기·대기 다 걸었어도 우리 몫이 모자란 것) — 0 이면 밤엔 새 주문 올 때만 돈다 */
  function afShortCount() {
    return (LAST_HITS || []).filter(function (h) { return h && (h.need || 0) > (h.avail || 0) && h.act !== 'free'; }).length;
  }
  /* 🧾 12-11 «잡을 수 있는데 안 잡은 것» 으로 멈추면 어느 상품인지 기록에 남긴다(09:37 7건 — 이유를 못 댔다) */
  function afSetList() {
    return (LAST_HITS || []).filter(function (h) { return h && h.set > 0; }).map(function (h) {
      var r = h.row || {};
      return (h.raw || r.name) + ' (필요 ' + h.need + ' · 잡은 ' + h.mine + ' − 나감 ' + h.used + ' · 창고 잔여 ' + r.left + (r.locked ? ' 잠김' : '') + ' → 잡기 ' + h.set + ')';
    });
  }
  /* ✋ 12-15 홍팀장 «다시 잡던가 그것만 남기고 진행을 하면 되잖아» — 한 번 더 잡아도 안 잡힌 상품. 이 상품이 든 당일 줄은 등록에서 뺀다 */
  function afHeldHits() { return (LAST_HITS || []).filter(function (h) { return h && h.set > 0; }); }
  function afHeldMap(hs) {
    var m = {};
    hs.forEach(function (h) { m[h.row.key] = 1; if (h.raw) m[nk(h.raw)] = 1; });
    return m;
  }
  function afHeldLine(k, held) {                                 // 당일 줄(E:N)에 안 잡힌 상품이 들어 있나
    return String(String(k).split('\t')[5] || '').split(' / ').some(function (p) {
      p = noJeju(p); if (!p) return false;
      var m = p.match(/^(.*?)\s*[xX×]\s*(\d+)\s*(?:[(（][^)）]*[)）]?\s*)*$/);   // afLateItem 과 같은 셈
      var nm = m ? m[1].trim() : p;
      return !!held[nk(nm)] || ALIAS.some(function (a) { return a.hit(nm) && held[nk(a.to)]; });   // 연어·홍어는 대표 줄로
    });
  }
  /* 확인창·알림창을 대신 받는다 — answer(msg) 가 true/false 를 정한다. 받은 글은 전부 남긴다. */
  function afDialogs(w, answer) {
    var oc = w.confirm, oa = w.alert, got = { confirms: [], alerts: [], refused: [] };
    w.confirm = function (m) { m = String(m); var ok = !!answer(m); got.confirms.push(m); if (!ok) got.refused.push(m); return ok; };
    w.alert = function (m) { got.alerts.push(String(m)); };
    got.restore = function () { w.confirm = oc; w.alert = oa; };
    return got;
  }
  /* ①~③ 수량 웹 쪽 */
  /* ⏹ 단계 문턱 — 단계마다 서버에 «지금 이것 하는 중» 을 적고, 그 사이 스위치가 꺼졌으면 여기서 멈춘다.
     state = 여기서 멈추면 남는 상태(수습용 안내, 12-03 홍팀장 「어떤 작업 중에 멈췄다고 알려줘야 수습 가능」).
     F4 를 누른 뒤엔 문턱이 없다 — 등록됐는데 오늘 탭 이동이 안 된 상태가 제일 수습하기 어려워서 끝까지 간다. */
  /* 🖥🖥 이 브라우저 이름표 — 회사 PC·노트북이 같이 켜져 있어도 서버 찜(claim)으로 한 판은 한 대만 돈다 */
  function afId() { var v = localStorage.getItem('qtybAfId'); if (!v) { v = 'pc' + Math.random().toString(36).slice(2, 10); localStorage.setItem('qtybAfId', v); } return v; }
  function afPc() { return localStorage.getItem('qtybPcName') || (/Windows/.test(navigator.userAgent) ? 'Windows' : 'PC') + '·' + afId().slice(-4); }
  function afStopErr(state, where) { var e = new Error(state); e.stopped = true; e.where = where || AF.where || ''; return e; }
  function afGate(step, state) {
    if (AF.stop) return Promise.reject(afStopErr(state, step));
    AF.where = step;
    afSay(step);
    return afApi('autoflowstep', { step: step, id: afId(), pc: afPc() }).then(function (s) {
      if (s && s.ok && s.on === '0') AF.stop = true;
      if (AF.stop) throw afStopErr(state, step);
    }, function (e) { if (e && e.stopped) throw e; });      // 기록이 안 돼도 흐름은 그대로
  }
  /* ⏹ 판이 도는 동안 4초마다 스위치를 본다 — 끄면 AF.stop, 각 단계·기다림·판정대로 실행 한 건마다 바로 멈춘다 */
  function afWatchStart() {
    AF.stop = false;
    if (AF.watch) clearInterval(AF.watch);
    AF.watch = setInterval(function () {
      afApi('autoflowget').then(function (s) { if (s && s.ok && s.on === '0') AF.stop = true; }).catch(function () {});
    }, 4000);
  }
  function afWatchEnd() { if (AF.watch) clearInterval(AF.watch); AF.watch = null; }
  function afQty() {
    if (!el(PANEL_ID)) build();
    var dlg = afDialogs(window, function (m) {
      if (/^수량 웹에 실제로 겁니다/.test(m)) return true;
      if (/「재고 없음」 으로 내립니다/.test(m)) return true;
      /* 12-15 한 번 더 잡아 본 뒤(out.held)에만 «예» — 내려가는 건 못 채운 몫(hole)뿐이고, 안 잡힌 상품 줄은 당일에 남겨 등록에서 뺀다 */
      if (/^아직 «잡을 수 있는데 안 잡은 것»/.test(m)) return !!(out.held && out.held.length);
      return false;                                         // 나머지는 전부 멈춤
    });
    var out = { dlg: dlg, held: [] };
    /* 🔴 12-15 10:56·11:20 : [가져오기] 버튼은 시트·창고만 읽으면 풀리고 판정(run)은 그 뒤에 그려진다. 버튼만 보고 넘어가서
       10:56 엔 «지난 판 화면» 의 [판정대로 실행] 을 눌렀고(이번 판 오징어·굴비는 안 잡힌 채 멈춤), 11:20 엔 실행을 통째로 건너뛰었다.
       → 판정이 다 그려질 때까지(RUN_END = RUN_BEG) 기다린다. 판정이 없으면 그냥 넘어가지 않고 멈춘다. */
    var drawn = function () { return RUN_END === RUN_BEG; };
    var needDraw = function () {
      if (RUN_ERR) throw new Error('대조가 중간에 끊겼습니다 — ' + (RUN_ERR.message || RUN_ERR));
      if (!el('qtyb-send')) throw new Error('대조 결과가 안 나왔습니다 — ' + ((el('qtyb-out') || {}).textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200));
    };
    /* 🚀 판정대로 실행 한 번 → 다시 긁어 새 판정이 그려질 때까지 */
    var runOnce = function () {
      var rb = el('qtyb-run'), t1 = Date.now(), c0 = dlg.confirms.length;
      rb.click();
      if (dlg.confirms.length === c0) throw new Error('판정대로 실행 확인창이 안 떴습니다');
      return afWait(function () { return RUN_DONE && RUN_DONE.at >= t1 && drawn() && !document.querySelector('#qtyb-run[disabled]') && !el('qtyb-sheet').disabled; }, 600000, 800)
        .then(function () {
          if (RUN_DONE && RUN_DONE.cut && AF.runCut) {
            var c = AF.runCut;
            throw afStopErr('수량 웹에 ' + c.done + '/' + c.total + '건 걸고 멈춤 — 건 것: ' + (c.list.join(', ') || '없음') + ' · 재고 없음 이동·발주 웹은 안 했고 당일 시트 그대로', '판정대로 실행');
          }
          needDraw();
          out.run = { ok: ((out.run && out.run.ok) || 0) + RUN_DONE.ok, skip: RUN_DONE.skip, bad: RUN_DONE.bad, badList: RUN_DONE.badList || [], badX: RUN_DONE.badX || [], skipList: RUN_DONE.skipList || [] };
        });
    };
    return afGate('당일 읽고 대조', '아무것도 안 했습니다 — 당일 시트·수량 웹 그대로').then(function () {
      var b = el('qtyb-sheet'), t0 = Date.now();
      b.click();
      return afWait(function () { return !el('qtyb-sheet').disabled && drawn() && Date.now() - t0 > 800; }, 240000, 400, '당일 읽고 대조하던 중 — 수량 웹엔 아무것도 안 걸었고 당일 시트 그대로');
    }).then(function () {
      if (dlg.alerts.length) throw new Error('대조 중 알림: ' + dlg.alerts.join(' / '));
      if (/가져올 주문이 없습니다/.test((el('qtyb-out') || {}).textContent || '')) { out.empty = true; return; }
      needDraw();
      var rb = el('qtyb-run');
      if (rb && !rb.disabled) return afGate('판정대로 실행', '대조만 했습니다 — 수량 웹엔 아무것도 안 걸었고 당일 시트 그대로').then(runOnce).then(function () {
        if (!afHeldHits().length && !out.run.bad) return;
        rb = el('qtyb-run');
        if (!rb || rb.disabled) return;
        afSay('🔁 안 잡힌 것 ' + afHeldHits().length + '건 — 한 번 더 잡는 중');
        return afGate('안 잡힌 것 다시 잡기', '수량 웹에 판정대로 걸었습니다 — 재고 없음 이동·발주 웹은 안 했고 당일 시트 그대로').then(runOnce);
      }).then(function () {
        /* 못 잡은 상품은 남기고 간다.
           🔴 2026-12-17 홍팀장 «실패한 건 재고 없음으로 이동시켜, 어떤 상품인지 알려주고, 그럼 내가 수동으로 확인» —
              대기·증량이 실패해도 판을 멈추지 않는다. 못 채운 몫(hole)은 아래 재고 없음 이동이 그대로 내리고, 나머지는 등록까지 간다.
              🌙 밤 판은 내리지도 등록하지도 않으니 예전처럼 실패로 적고 10분 뒤 다시 건다. */
        var other = out.run.badList.filter(function (x) { return !/^· \[잡기\]/.test(x); });
        out.fail = out.run.badX.filter(function (b) { return b.t !== '잡기'; });
        if (other.length && !AF_NIGHT) afSay('✋ 수량 웹에 못 건 것 ' + other.length + '건 — 멈추지 않고 계속: ' + other.join(' ').slice(0, 300));
        if (other.length && AF_NIGHT) throw new Error('수량 웹에 못 건 것 ' + other.length + '건 — ' + other.join(' ').slice(0, 300));
        out.held = afHeldHits();
        if (out.held.length) {
          out.heldWhy = afSetList().join(' / ') + (out.run.badList.length ? ' · 실패: ' + out.run.badList.join(' ') : '');
          afSay('✋ 안 잡혀 당일에 남김: ' + out.heldWhy.slice(0, 300));
        }
      });
    }).then(function () {
      if (out.empty) return;
      /* 실행 뒤에도 버튼은 남는다(«사용» 줄은 늘 세고 ✅ 딱지만 붙음 — 12-03 첫 판 오판). 실행을 못 했을 때만 멈춘다 */
      var rb2 = el('qtyb-run');
      if (rb2 && !out.run) throw new Error('판정대로 실행 버튼이 ' + (rb2.disabled ? '잠겨' : '남아') + ' 있는데 실행을 못 했습니다 — 사람이 봐야 합니다');
      if (AF_NIGHT) return;                                  // 🌙 밤 판은 수량만 — 재고 없음으로 안 내린다(다음 영업일 첫 판이 한다)
      var sb = el('qtyb-send'), n = +(((sb && sb.textContent) || '').match(/\((\d+)\)/) || [])[1] || 0;
      if (!n) return;
      return afGate('재고 없음 이동 (' + n + '건)', '수량 웹에 판정대로 걸었습니다(' + (out.run ? out.run.ok : 0) + '건) — 재고 없음으로는 안 내렸고 당일 시트 그대로. 수량 패널 [🚫 재고 없음으로 이동] 부터 손으로').then(function () {
      sb = el('qtyb-send');
      var a0 = dlg.alerts.length; sb.click();
      return afWait(function () { return dlg.refused.length || dlg.alerts.length > a0; }, 180000, 600, '재고 없음 이동을 시트에 보낸 뒤 결과를 기다리던 중 — 내려갔을 수 있으니 당일·재고 없음 탭 확인, 발주 웹은 안 했음').then(function () {
        if (dlg.refused.length) {
          var sl = afSetList(), rl = ((el('qtyb-runlog') || {}).textContent || '').replace(/\s+/g, ' ').trim();
          throw new Error('재고 없음 이동 멈춤: ' + dlg.refused[dlg.refused.length - 1].split('\n')[0].slice(0, 120)
            + (sl.length ? ' · 잡을 수 있는데 안 잡은 것 ' + sl.length + '건: ' + sl.join(' / ') : '')
            + ' · 방금 판정대로 실행 ' + (out.run ? out.run.ok + '건 걸음' + (out.run.bad ? ' · 실패 ' + out.run.bad : '') + (out.run.skip ? ' · 건너뜀 ' + out.run.skip : '') : '안 함')
            + (rl ? ' · 실행 기록: ' + rl.slice(0, 400) : '')
            + (function () { var g = ((out.run && out.run.skipList) || []).filter(function (x) { return /\[잡기\]/.test(x); }); return g.length ? ' · 잡기 건너뛴 이유: ' + g.join(' / ').slice(0, 600) : ''; })());
        }
        var m = dlg.alerts[dlg.alerts.length - 1];
        if (/내릴 줄이 없습니다/.test(m)) { out.noout = true; return; }          // 다시 세어 보니 그 사이 수량이 생김
        if (!/재고 없음으로 내렸습니다/.test(m)) throw new Error('재고 없음 이동: ' + m.slice(0, 300));
        out.sent = SEND_DONE;
        if (SEND_DONE && (SEND_DONE.errs)) throw new Error('재고 없음 이동 오류 ' + SEND_DONE.errs + '건 — ' + m.slice(0, 300));
      }).then(function () { return afSleep(4000); });       // 뒤따르는 «사용 수량 맞추기» 가 끝나게 잠깐
      });
    }).then(function () { AF.dlg = dlg; return out; }, function (e) { AF.dlg = dlg; throw e; });   // 확인창 대신 받기는 판이 끝나고 15초 뒤 푼다(뒤늦은 «사용 수량» 알림창이 빈 탭을 막지 않게)
  }
  /* ✋ 12-17 못 건 상품 → 한 상품에 한 줄. 어디로 갔는지는 시트가 돌려준 결과(SEND_DONE.done)로만 말한다 */
  function afFailList(fail, sent) {
    var by = {}, order = [], moved = {};
    ((sent && sent.done) || []).forEach(function (d) { moved[nk(d.name)] = (moved[nk(d.name)] || 0) + (+d.units || 0); });
    (fail || []).forEach(function (b) {
      var nm = b.x.raw || b.x.row.name, k = nk(nm);
      if (!by[k]) { by[k] = { raw: nm, row: b.x.row, t: [], err: b.err, need: moved[k] || b.x.hole || 0, out: moved[k] || 0, short: 0 }; order.push(k); }
      by[k].t.push(b.t);
      if (b.t !== '사용') { by[k].short = 1; by[k].err = b.err; }
    });
    return order.map(function (k) { return by[k]; });
  }
  function afFailText(l) {
    return l.map(function (f) {
      return f.raw + ' ' + f.t.join('·') + ' 실패 → ' + (f.out ? f.out + '개 재고 없음으로 내림' : f.short ? '재고 없음으로 안 내려감, 당일 확인' : '사용 수량만 못 적음') + ' (' + f.err.slice(0, 120) + ')';
    }).join(' / ');
  }
  /* ⑤ 발주 웹 — 숨은 틀(같은 사이트라 바로 만질 수 있다). 사람 탭(wk.php)은 건드리지 않는다. */
  /* ⚖️ F4 확인창 «수량웹에서 잡은 수량보다 많이 넣는 발주가 있습니다» 줄 읽기 — 발주 웹 wk.js 문구 그대로:
     «· 상품 [창고] 잡은 수량 3 / 오늘 이미 2 + 이번 2 = 4 (1개 초과)» */
  function afOverParse(m) {
    var out = [];
    String(m).split('\n').forEach(function (ln) {
      var x = ln.match(/^\s*·\s*(.+?)\s*\[([^\]]*)\]\s*잡은 수량\s*(-?\d+)\s*\/\s*오늘 이미\s*(-?\d+)\s*\+\s*이번\s*(-?\d+)\s*=\s*(-?\d+)\s*\((-?\d+)개 초과\)/);
      /* «[품절칸] 초대왕 생대구» 머리표 떼기 — 붙은 채로 재고 없음 보내면 당일에서 못 찾는다(12-08) */
      if (x) out.push({ item: x[1].replace(/^(\s*\[[^\]]*\]\s*)+/, '').replace(/^\s*\(제주\)\s*/, ''), co: x[2], got: +x[3], sent: +x[4], add: +x[5], excess: +x[7] });
    });
    return out;
  }
  /* ✂️ 2026-12-18 홍팀장 «활 홍가리비 만큼은 업체들도 소분 확인하고 넣는 거 같으니 소분 안 한다로 넘기고 발주 넣자» —
     발주 웹 확인창 «[소분 표기가 없습니다] 2행: 활 홍가리비 1kg 은(는) 소분 표기가 없으면 대분(대봉)으로 …» 에 «예»(대봉).
     걸린 줄이 전부 활 홍가리비일 때만. 다른 소분 상품(횟감 단새우 등)이 섞였거나, 상품 칸엔 없는데 배송메시지 같은 다른 칸에 «소분» 을 적어 왔으면 예전처럼 멈춘다. */
  function afSobunOk(m, tsv) {
    var ls = String(m).split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
    if (ls[0] !== '[소분 표기가 없습니다]') return false;
    var hit = 0;
    var ok = ls.slice(1).every(function (x) {
      if (/^계속 진행할까요\?$/.test(x)) return true;
      if (/^\d+행:\s*(?:\(제주\)\s*)?활 홍가리비(\s+\S+)?\s*은\(는\)\s*소분 표기가 없으면/.test(x)) { hit++; return true; }
      return false;
    });
    if (!ok || !hit) return false;
    return !String(tsv).split('\n').some(function (l) {
      var p = String(l.split('\t')[5] || '');
      return /활\s*홍가리비/.test(p) && !/소분/.test(p) && /소분/.test(l);
    });
  }
  function afWk(tsv, mode, gate, overOk) {
    var fr = document.getElementById('qtyb-af-wk');
    if (fr) fr.remove();
    fr = document.createElement('iframe');
    fr.id = 'qtyb-af-wk';
    fr.style.cssText = 'position:fixed;left:-3000px;top:0;width:1600px;height:900px;border:0;visibility:hidden';
    fr.src = '/gw2/wk.php?af=' + Date.now();
    document.body.appendChild(fr);
    var w, d, dlg, res = { lines: tsv.split('\n').length };
    function $w(id) { return d.getElementById(id); }
    function msgsTxt() { var m = $w('msgs'); return m ? m.textContent.replace(/\s+/g, ' ').trim() : ''; }
    return afWait(function () {
      w = fr.contentWindow; d = fr.contentDocument;
      var g = d && d.getElementById('gin');
      return g && g.querySelector('input[data-r="0"][data-c="0"]') && $w('bChk') && $w('bIns');
    }, 60000, 500, '발주 웹을 여는 중 — 아직 아무것도 안 넣음, 당일 시트 그대로').then(function () {
      if (/login|로그인/i.test(w.location.href) && !$w('gin')) throw new Error('발주 웹 로그인이 풀렸습니다');
      dlg = afDialogs(w, function (m) {                    // 나눠 등록만 «예», 나머지는 멈춤
        if (/대표유통사별로 나뉘어 등록됩니다/.test(m)) return true;
        if (afSobunOk(m, tsv)) { afSay('✂️ 활 홍가리비 소분 표기 없음 → 소분 안 함(대봉)으로 진행'); return true; }
        /* ⚖️ 12-08 잡은 수량보다 많이 — 전부 «그대로 넘겨도 되는 상품»(넉넉·수량 웹에 없음)일 때만 «예». 아니면 «아니오» 하고 목록을 들고 나가 더 잡거나 재고 없음으로 */
        if (/수량웹에서 잡은 수량보다 많이 넣는 발주가 있습니다/.test(m)) {
          var ov = afOverParse(m);
          res.over = ov;
          return ov.length > 0 && ov.every(function (o) { return overOk && overOk[nk(o.item)]; });
        }
        return false;
      });
      ['h1', 'h2', 'h3'].forEach(function (id) { var x = $w(id); if (x && !x.checked) { x.checked = true; x.dispatchEvent(new w.Event('change', { bubbles: true })); } });
      return afSleep(400);
    }).then(function () {
      var gin = $w('gin');
      var had = Array.prototype.filter.call(gin.querySelectorAll('input[data-k="ord_nm"]'), function (x) { return String(x.value || '').trim() !== ''; }).length;
      if (had) throw new Error('발주 웹 새 표에 이미 ' + had + '줄이 있습니다 — 손대지 않았습니다');
      var el0 = gin.querySelector('input[data-r="0"][data-c="0"]');
      var txt = tsv;
      if (el0.getAttribute('data-k') !== 'ord_co_nm') txt = tsv.split('\n').map(function (l) { return l.split('\t').slice(1).join('\t'); }).join('\n');
      var dt = new w.DataTransfer(); dt.setData('text/plain', txt + '\n');
      el0.dispatchEvent(new w.ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      return afSleep(600);
    }).then(function () {
      var n = Array.prototype.filter.call($w('gin').querySelectorAll('input[data-k="ord_nm"]'), function (x) { return String(x.value || '').trim() !== ''; }).length;
      if (n !== res.lines) throw new Error('발주 웹에 ' + res.lines + '줄 넣었는데 ' + n + '줄만 들어갔습니다');
      afSay('발주체크(F3) ' + n + '줄');
      $w('msgs').innerHTML = '';
      $w('bChk').click();
      return afWait(function () { return !$w('bChk').classList.contains('busy') && (msgsTxt() || dlg.alerts.length || dlg.confirms.length) && !/검사하는 중/.test(msgsTxt()); }, 180000, 500, 'F3 발주체크 중 — 등록(F4)은 안 했음, 당일 시트 그대로');
    }).then(function () {
      var t = msgsTxt();
      res.check = t;
      if (dlg.alerts.length) throw new Error('F3 알림: ' + dlg.alerts.join(' / ').slice(0, 600));
      if (dlg.refused.length) throw new Error('F3 확인창(멈춤): ' + dlg.refused.join(' / ').slice(0, 600));
      if ($w('bIns').disabled || !/\[발주등록\]\(F4\)을 누를 수 있습니다/.test(t)) throw new Error('F3 통과 못 함: ' + t.slice(0, 600));
      if (/수량을 잡지 않은|등록이 막히는/.test(t)) throw new Error('F3 수량 경고: ' + t.slice(0, 600));
      /* «잡은 수량보다 많이 넣는 줄»(수량 관리 안 하는 상품·마감 뒤)은 F4 를 눌러 그 확인창에서 상품 목록을 받는다 — 거기서 손본다(12-08) */
      if (mode !== '1') { res.f3only = true; return; }
      return (gate ? gate() : Promise.resolve()).then(function () {
      afSay('발주등록(F4)');
      $w('msgs').innerHTML = '';
      $w('bIns').click();
      return afWait(function () { return !$w('bChk').classList.contains('busy') && (/발주 등록되었습니다|이미 등록된 건입니다|등록하지 않았습니다|등록하지 못했습니다/.test(msgsTxt()) || dlg.alerts.length || dlg.refused.length); }, 180000, 500,
          '🚨 F4 등록을 누른 뒤 결과를 기다리던 중 — 등록됐을 수 있습니다! 발주 웹 [발주 조회]에서 확인, 오늘 탭 이동은 안 했고 당일 시트 그대로')
        .then(function () {
          var t2 = msgsTxt(); res.insert = t2;
          var lastNo = dlg.refused.length ? dlg.refused[dlg.refused.length - 1] : '';
          if (lastNo && /수량웹에서 잡은 수량보다 많이 넣는 발주가 있습니다/.test(lastNo) && res.over && res.over.length) {
            if (dlg.refused.length > 1 || /발주 등록되었습니다/.test(t2)) throw new Error('F4 확인창(멈춤): ' + dlg.refused.join(' / ').slice(0, 600));
            return;                                          // ⚖️ 등록 안 됨(«아니오») — res.over 들고 나가 손본다
          }
          /* ⏰ 12-14 마감 지난 줄 — «아니오» 하고 나가서 그 줄만 재고 없음으로 빼고 나머지를 다시 넣는다. 정말 등록이 안 됐는지 잠깐 뒤 한 번 더 본다 */
          if (dlg.refused.length === 1 && !dlg.alerts.length && /마감\s*시간이 지난 건이 있습니다/.test(lastNo)) {
            return afSleep(1500).then(function () {
              if (/발주 등록되었습니다|이미 등록된 건입니다/.test(msgsTxt())) throw new Error('F4 확인창(멈춤): 마감 지난 건에 «아니오» 했는데 등록됐다고 나옴 — 발주 웹 [발주 조회] 확인');
              res.late = true;
            });
          }
          if (dlg.refused.length) throw new Error('F4 확인창(멈춤): ' + lastNo.slice(0, 600));
          if (dlg.alerts.length) throw new Error('F4 알림: ' + dlg.alerts.join(' / ').slice(0, 600));
          if (!/발주 등록되었습니다|이미 등록된 건입니다/.test(t2)) throw new Error('F4 결과 확인 못 함: ' + t2.slice(0, 600));
          res.done = true;
        });
      });
    }).then(function () { try { dlg.restore(); } catch (e) {} fr.remove(); return res; },
            function (e) { try { dlg && dlg.restore(); } catch (x) {} fr.remove(); throw e; });
  }
  /* 🚨 2026-12-14 홍팀장 「10시 마감 주문이 오류나서 발주를 안 넘기면 오늘 못 보내잖아, 그런 게 있을 때는 알림을 달라니까」
     (09:57 추어탕 등 7건이 대조에서 멈췄는데 화면 글자뿐이라 놓칠 뻔) — 막히면 윈도우 알림 + 소리 + 열려 있는 수량 웹 탭 전부에 빨간 띠.
     1시간 안에 마감인 상품이 걸려 있으면 막힐 때마다, 아니면 같은 사유 한 번만. 띠는 [확인] 누를 때까지 남는다. */
  var ALARM = 'qtybAlarm';
  function afDlNext() {                                        // 1시간 안에 닥친 발주 마감(평일 10·12·14·16시), 없으면 0
    var k = afKst(), wd = k.getUTCDay(), h = k.getUTCHours() + 1;
    return wd >= 1 && wd <= 5 && [10, 12, 14, 16].indexOf(h) >= 0 ? h : 0;
  }
  function afDlItems() {                                       // 이번 판 대조에 있던 것 중 1시간 안에 마감인 상품
    return (LAST_HITS || []).filter(function (x) {
      if (!x || !(x.need > 0) || !x.row) return false;
      var ml = minsLeft(dlHour(x.row.dlRaw));
      return ml != null && ml >= 0 && ml <= 60;
    }).map(function (x) { return (x.raw || x.row.name) + ' ' + x.need + '개(' + dlHour(x.row.dlRaw) + '시)'; });
  }
  function afAlarmBar(a) {
    var old = document.getElementById('qtyb-alarm'); if (old) old.remove();
    if (!a) return;
    var d = document.createElement('div');
    d.id = 'qtyb-alarm';
    d.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:2147483647;background:#b42318;color:#fff;padding:12px 18px;font:700 15px/1.5 sans-serif;box-shadow:0 3px 14px rgba(0,0,0,.35);white-space:pre-wrap';
    var t = document.createElement('div'); t.textContent = a.title + '\n' + a.body; d.appendChild(t);
    var b = document.createElement('button');
    b.textContent = '확인'; b.style.cssText = 'margin-top:6px;padding:5px 18px;border:0;border-radius:6px;background:#fff;color:#b42318;font-weight:800;cursor:pointer';
    b.onclick = function () { try { localStorage.removeItem(ALARM); } catch (e) {} afAlarmBar(null); };
    d.appendChild(b); document.body.appendChild(d);
  }
  function afBeep() {
    try {
      var C = window.AudioContext || window.webkitAudioContext, c = new C();
      [0, 0.35, 0.7, 1.4, 1.75, 2.1].forEach(function (at) {
        var o = c.createOscillator(), g = c.createGain();
        o.frequency.value = 880; g.gain.value = 0.25; o.connect(g); g.connect(c.destination);
        o.start(c.currentTime + at); o.stop(c.currentTime + at + 0.22);
      });
      setTimeout(function () { try { c.close(); } catch (e) {} }, 3500);
    } catch (e) {}
  }
  function afAlarm(title, body, kind) {
    var a = { title: title, body: String(body || '').slice(0, 700), at: Date.now(), k: kind || '' };
    try { localStorage.setItem(ALARM, JSON.stringify(a)); } catch (e) {}      // 다른 수량 탭은 storage 이벤트로 같이 뜬다
    try { afAlarmBar(a); } catch (e) {}
    afBeep();
    try {
      if (window.Notification && Notification.permission === 'granted') {
        var nt = new Notification(title, { body: a.body.slice(0, 250), tag: 'qtyb-alarm', renotify: true, requireInteraction: true });
        nt.onclick = function () { window.focus(); nt.close(); };
        AF.alarmNt = nt;
      }
    } catch (e) {}
  }
  /* 🔕 2026-12-18 홍팀장 «다 된 거 같은데 왜 빨간 창이 떠 있냐» — 11:56 «아직 안 끝남» 띠가 11:57 등록이 끝난 뒤에도 남아 있었다.
     그 띠(k='slow')만 등록·판이 끝나면 저절로 닫는다. 막힘·못 건 상품·마감 지남 띠는 [확인] 누를 때까지 그대로. 다른 수량 탭은 storage 이벤트로 같이 닫힌다. */
  function afSlowClear() {
    try {
      var a = JSON.parse(localStorage.getItem(ALARM) || 'null');
      if (!a || a.k !== 'slow') return;
      localStorage.removeItem(ALARM); afAlarmBar(null);
      if (AF.alarmNt) { AF.alarmNt.close(); AF.alarmNt = null; }
    } catch (e) {}
  }
  function afAlarmLoad(raw) {
    var a = null; try { a = JSON.parse(raw || 'null'); } catch (e) {}
    if (a && Date.now() - a.at > 12 * 3600000) a = null;
    if (document.body) afAlarmBar(a);
  }
  if (window.__QTYB_ALARM_H) window.removeEventListener('storage', window.__QTYB_ALARM_H);
  window.__QTYB_ALARM_H = function (ev) { if (ev.key === ALARM) afAlarmLoad(ev.newValue); };
  window.addEventListener('storage', window.__QTYB_ALARM_H);
  try { afAlarmLoad(localStorage.getItem(ALARM)); } catch (e) {}
  /* 🔁 중복 발주 띠 (2026-12-17 홍팀장 «중복 발주 발견하면 나한테 바로 알려줘, 왜 중복인지도»)
     판정은 서버 dupscan(발주 서버 dupscan.ts). 빨간 막힘 띠와 따로 둔다 — 그쪽은 다음 알림이 오면 덮여서 버튼이 사라진다.
     [둘 다 맞음] = 멈춘 줄을 풀고 바로 다음 판에 내보낸다 · [확인] = 띠만 닫는다(멈춘 줄은 계속 멈춰 있다). */
  var DUP = 'qtybDup', DUPSEEN = 'qtybDupSeen';
  function dupRead(k) { var o = null; try { o = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) {} return o && o.d === afKst().toISOString().slice(0, 10) ? o : { d: afKst().toISOString().slice(0, 10), l: [] }; }
  function dupText(x) {
    return x.v + ' / ' + x.who + ' / ' + x.item + '\n이유: ' + x.why + '\n위치: ' + x.places
      + '\n' + (x.hold ? '→ 겹친 ' + x.hold + '줄은 등록 안 하고 당일에 멈춰 둠. 하나만 맞으면 당일에서 그 줄을 지우세요.'
        : /당일|재고 없음/.test(x.places) ? '→ 하나만 맞으면 남은 줄을 시트에서 지우세요.' : '→ 이미 모두 나감. 하나만 맞으면 발주 웹에서 취소하고 시트 줄도 지우세요.');
  }
  function dupBar() {
    var old = document.getElementById('qtyb-dup'); if (old) old.remove();
    if (!document.body) return;
    var seen = dupRead(DUPSEEN).l, list = dupRead(DUP).l.filter(function (x) { return seen.indexOf(x.sig) < 0; });
    if (!list.length) return;
    var d = document.createElement('div'); d.id = 'qtyb-dup';
    d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483646;max-height:45vh;overflow:auto;background:#7c2d12;color:#fff;padding:10px 18px;font:600 14px/1.5 sans-serif;box-shadow:0 -3px 14px rgba(0,0,0,.35)';
    var h = document.createElement('div'); h.style.cssText = 'font-size:15px;font-weight:800'; h.textContent = '🔁 중복 발주 의심 ' + list.length + '건'; d.appendChild(h);
    list.forEach(function (x) {
      var r = document.createElement('div'); r.style.cssText = 'margin-top:8px;white-space:pre-wrap;border-top:1px solid rgba(255,255,255,.3);padding-top:6px';
      r.appendChild(document.createTextNode(dupText(x) + '\n'));
      var btn = function (t, f) { var b = document.createElement('button'); b.textContent = t; b.style.cssText = 'margin:5px 8px 0 0;padding:4px 14px;border:0;border-radius:6px;background:#fff;color:#7c2d12;font-weight:800;cursor:pointer'; b.onclick = function () { f(b); }; r.appendChild(b); };
      var close = function () { var o = dupRead(DUPSEEN); o.l.push(x.sig); localStorage.setItem(DUPSEEN, JSON.stringify(o)); dupBar(); };
      if (x.hold) btn('둘 다 맞음 — 보내기', function (b) {
        b.disabled = true; b.textContent = '푸는 중…';
        afApi('dupscanok', { sig: x.sig }).then(function (j) {
          if (!j || !j.ok) throw new Error((j && j.error) || '응답 없음');
          localStorage.setItem('qtybAfLater', '1'); close();          // 자동 탭이 1분 안에 한 판 돈다
        }).catch(function (e) { b.disabled = false; b.textContent = '못 풀었습니다 — 다시 누르기'; afSay('🔁 중복 풀기 실패: ' + ((e && e.message) || e)); });
      });
      btn('확인', close);
      d.appendChild(r);
    });
    document.body.appendChild(d);
  }
  if (window.__QTYB_DUP_H) window.removeEventListener('storage', window.__QTYB_DUP_H);
  window.__QTYB_DUP_H = function (ev) { if (ev.key === DUP || ev.key === DUPSEEN) dupBar(); };
  window.addEventListener('storage', window.__QTYB_DUP_H);
  setTimeout(function () { try { dupBar(); } catch (e) {} }, 0);
  /* 등록 직전 — 멈출 줄을 빼고 돌려준다. 확인을 못 하면 발주는 그대로 가되 «확인 못 함» 을 알린다 */
  function afDup(rows) {
    var lim = new Promise(function (_, rej) { setTimeout(function () { rej(new Error('40초 동안 답이 없음')); }, 40000); });
    return Promise.race([afApi('dupscan'), lim]).then(function (j) {
      if (!j || !j.ok || !Array.isArray(j.list) || !Array.isArray(j.keys)) throw new Error((j && j.error) || '응답 없음');
      var r = afDupCut(rows, j.keys), was = dupRead(DUP).l.map(function (x) { return x.sig; });
      var nw = j.list.filter(function (x) { return was.indexOf(x.sig) < 0; });
      try { localStorage.setItem(DUP, JSON.stringify({ d: afKst().toISOString().slice(0, 10), l: j.list })); } catch (e) {}
      dupBar();
      if (nw.length) {
        afBeep(); afSay('🔁 중복 발주 의심 ' + nw.length + '건: ' + nw.map(function (x) { return x.v + ' ' + x.who + ' ' + x.item; }).join(' / ').slice(0, 300));
        try { if (window.Notification && Notification.permission === 'granted') new Notification('🔁 중복 발주 의심 ' + nw.length + '건', { body: nw.map(dupText).join('\n\n').slice(0, 250), tag: 'qtyb-dup', renotify: true, requireInteraction: true }); } catch (e) {}
      }
      return { rows: r.rows, cut: r.cut, n: j.list.length };
    }).catch(function (e) {
      var m = (e && e.message) || String(e);
      afSay('🔁 중복 확인 못 함 — ' + m);
      var sig = afKst().toISOString().slice(0, 13);
      if (localStorage.getItem('qtybDupErr') !== sig) { localStorage.setItem('qtybDupErr', sig); afAlarm('🔁 중복 발주 확인을 못 했습니다', '발주는 그대로 넣습니다. 겹친 주문이 있는지 직접 봐 주세요 — ' + m); }
      return { rows: rows, cut: 0, n: 0, err: m };
    });
  }
  function afDupCut(rows, keys) {                               // 같은 글자 줄이 여럿이면 멈추라는 개수만큼만, 아래 줄부터
    var left = {}, cut = 0, t = function (k) { return String(k).replace(/\t+$/, ''); };
    keys.forEach(function (k) { left['k' + t(k)] = (left['k' + t(k)] || 0) + 1; });
    var out = rows.slice().reverse().filter(function (r) { var k = 'k' + t(r.k); if (left[k] > 0) { left[k]--; cut++; return false; } return true; }).reverse();
    return { rows: out, cut: cut };
  }
  /* 판이 막혔을 때 — 마감 걸린 상품을 맨 앞에 적은 글을 돌려준다(서버 기록·폰 알림도 이 글을 쓴다) */
  function afFailAlarm(step, msg) {
    if (AF_NIGHT) return msg;
    var reg = step === '오늘 탭 이동';                           // 발주 웹 등록은 끝난 뒤
    var dl = afDlNext(), items = reg ? [] : afDlItems(), head = '';
    if (items.length) head = '⏰ 마감 임박 ' + items.length + '건 발주 안 넘어감: ' + items.join(', ');
    else if (dl && !reg && !(LAST_HITS || []).length) head = '⏰ ' + dl + '시 마감 전인데 발주가 막힘(대조 전이라 상품은 모름)';
    var sig = step + '|' + msg, same = false;
    try { same = localStorage.getItem('qtybAlarmSig') === sig; localStorage.setItem('qtybAlarmSig', sig); } catch (e) {}
    if (head || !same) afAlarm(head ? '🚨 마감 전 발주 안 넘어감 — 지금 손으로 넣어야 합니다' : step === '일부 남김' ? '✋ 못 건 상품 있음 — 직접 확인해 주세요 (나머지는 진행함)' : '⛔ 자동 발주 막힘', (head ? head + '\n' : '') + step + ' — ' + msg);
    return (head ? head + ' · ' : '') + msg;
  }
  /* 판이 끝나지 않고 마감이 닥칠 때(:56, 16시 마감은 :58) — 기다리다 마감을 넘기지 않게 한 번 */
  function afSlowAlarm() {
    var k = afKst(), dl = afDlNext(), mm = k.getUTCMinutes();
    if (!dl || mm < (dl === 16 ? 58 : 56)) return;
    if (AF.reg) return;      // 🔕 12-17 홍팀장 «등록 끝난 뒤엔 울리지 마» — 시트만 옮기는 중. 옮기기가 실패하면 afFailAlarm 이 따로 알린다
    var key = k.toISOString().slice(0, 13);
    if (AF.slowKey === key) return;
    AF.slowKey = key;
    var it = afDlItems();
    afAlarm('🚨 ' + dl + '시 마감 직전인데 자동 발주가 아직 안 끝남', '지금 단계: ' + (AF.where || '시작') + (it.length ? '\n마감 임박: ' + it.join(', ') : '') + '\n등록 중일 수 있으니 발주 웹 [발주 조회] 먼저 확인하세요.', 'slow');
  }
  function afRun(why) {
    if (AF.busy) return Promise.resolve({ skip: 'busy' });
    var lk = +localStorage.getItem('qtybAfLock') || 0;
    if (Date.now() - lk < 15 * 60000) return Promise.resolve({ skip: 'lock' });   // 다른 수량 탭이 도는 중
    localStorage.setItem('qtybAfLock', String(Date.now())); localStorage.setItem('qtybAfLockBy', myTabId());
    AF.busy = true;
    var mode = AF.mode, step = '대조', n = {};
    AF.runCut = null; AF.where = '';
    var unbusy = function () { AF.busy = false; localStorage.removeItem('qtybAfLock'); localStorage.removeItem('qtybAfRunning'); };
    return afApi('autoflowstep', { step: '시작', claim: 1, id: afId(), pc: afPc() }).then(function (c) {
      if (c && c.busy) { afSay('다른 PC(' + c.by + ')가 돌리는 중 — 이 PC 는 쉼'); unbusy(); return { skip: 'other' }; }
      if (c && c.on === '0') { unbusy(); return { skip: 'off' }; }
      return afRunGo(why, mode, step, n);
    }, function () { unbusy(); return { skip: 'claimfail' }; });
  }
  /* 📦 재고 없음 30분마다 다시 보기 (2026-12-08 홍팀장 「재고 없음은 30분마다 한 번씩 봐줘」 — 손으로 끌어올리다 자동 판과 겹침).
     판 맨 앞에서 [📦 가져오기_재고없음] → (빠진 대기·증량은 그 버튼이 원래 스스로 건다) → [↩️ 여유분 당일로 올리기] 를 누른다.
     그다음 평소처럼 당일 대조~F4 로 가니 올린 줄도 같은 판에 실린다. 실패해도 판은 막지 않는다(당일 몫은 그대로 돈다). */
  var AF_NONE_EVERY = 30 * 60000;
  var AF_PEND = 'qtybAfPendMove';   // 🔒 12-08 등록(F4)했는데 아직 오늘 탭으로 못 옮긴 줄 열쇠
  function afNoneDue() { return Date.now() - (+localStorage.getItem('qtybAfNone') || 0) >= AF_NONE_EVERY; }
  function afNone() {
    if (!el(PANEL_ID)) build();
    localStorage.setItem('qtybAfNone', String(Date.now()));          // 실패해도 30분 뒤에 다시(1분마다 되풀이 안 하게)
    var dlg = afDialogs(window, function (m) { return /^「재고 없음」 에서 「당일」 로 올립니다/.test(m); });
    var out = { up: 0, msg: '' };
    var busyNow = function () {
      var nb = el('qtyb-none'), ag = el('qtyb-actgo'), lg = (el('qtyb-uplog') || {}).textContent || '';
      return (nb && nb.disabled) || (ag && ag.disabled) || /거는 중|다시 읽는 중/.test(lg);
    };
    var settled = function () {                                        // 2.5초 동안 조용하면 끝(대기·증량 건 뒤 다시 읽기까지 기다림)
      var calm = 0;
      return afWait(function () { if (busyNow()) { calm = 0; return false; } calm += 500; return calm >= 2500; }, 300000, 500, '재고 없음 다시 보던 중 — 당일로 올렸을 수 있으니 당일·재고 없음 탭 확인');
    };
    return afGate('재고 없음 다시 보기', '아무것도 안 올렸습니다 — 재고 없음·당일 시트 그대로').then(function () {
      var t0 = Date.now(); el('qtyb-none').click();
      return afWait(function () { return !el('qtyb-none').disabled && Date.now() - t0 > 800; }, 240000, 400);
    }).then(settled).then(function () {
      if (dlg.alerts.length) throw new Error(dlg.alerts.join(' / ').slice(0, 300));
      var up = el('qtyb-upgo');
      if (!up) { out.msg = /비어 있습니다/.test((el('qtyb-out') || {}).textContent || '') ? '비어 있음' : '올릴 것 없음'; return; }
      return afGate('재고 없음 → 당일 올리기', '재고 없음을 읽기만 했습니다 — 당일로는 안 올림').then(function () {
        up = el('qtyb-upgo'); var t1 = Date.now(); up.click();
        if (!dlg.confirms.length) throw new Error('당일로 올리기 확인창이 안 떴습니다');
        return afWait(function () { var u = el('qtyb-upgo'), lg = (el('qtyb-uplog') || {}).textContent || ''; return Date.now() - t1 > 800 && u && !u.disabled && /올린 것|\S/.test(lg); }, 300000, 600,
          '재고 없음 → 당일 올리던 중 — 올라갔을 수 있으니 당일 탭 확인');
      }).then(function () {
        var lg = (el('qtyb-uplog') || {}).textContent || '';
        var m = lg.match(/— (\d+)줄/g) || [];
        out.up = m.reduce(function (s, x) { return s + (+x.replace(/\D/g, '') || 0); }, 0);
        out.msg = '올림 ' + out.up + '줄' + (/못 올린 것/.test(lg) ? ' (못 올린 것 있음)' : '');
      });
    }).then(function () { dlg.restore(); return out; }, function (e) { dlg.restore(); throw e; });
  }
  function afSnapMap(rows) { var m = {}; rows.forEach(function (r) { m['k' + r.k] = (m['k' + r.k] || 0) + 1; }); return m; }
  /* 적어 둔 줄만 고른다 — 글자가 똑같은 줄이 여럿이면 적어 둔 개수까지만. 적어 둔 게 없으면 하나도 안 고른다 */
  function afSnapPick(rows, snap) {
    var left = {}, out = [];
    Object.keys(snap || {}).forEach(function (k) { left[k] = snap[k]; });
    rows.forEach(function (r) { if (left['k' + r.k] > 0) { left['k' + r.k]--; out.push(r); } });
    return { rows: out, later: rows.length - out.length };
  }
  /* 🔒 2026-12-16 홍팀장 «애초에 안 잡고 나간 것이 존재하면 안 된다, 넉넉으로 되어 있는 것만 예외».
     발주 웹에 넣기 직전의 마지막 문 — 줄마다 «오늘 이미 나간 것 + 이번» 이 지금 잡은 수량 안인지 본다.
     모자라거나 수량 웹에 없는 상품이 든 줄은 등록하지 않고 당일에 남긴다(합포장 줄은 하나라도 모자라면 줄째로).
     done = 오늘 탭에서 나간 {열쇠: {name, qty}} · look(k) = 수량 웹 줄 · fix(k) = 나감 손보정(없으면 null) */
  function afHoldItems(k) {                                     // 당일 줄(E:N) → [{n, q}]
    var out = [];
    String(String(k).split('\t')[5] || '').split(' / ').forEach(function (p) {
      p = noJeju(p); if (!p) return;
      var m = p.match(/^(.*?)\s*[xX×]\s*(\d+)\s*(?:[(（][^)）]*[)）]?\s*)*$/);   // afLateItem 과 같은 셈
      var nm = m ? m[1].trim() : p;
      out.push({ n: dropTail(nm) || nm, q: m ? +m[2] : 1 });
    });
    return out;
  }
  function afHoldPick(rows, done, look, fix, idx) {
    idx = idx || IDX || {};
    var famDem = function (m) {                               // 🐟 연어 묶음 몫만 — 나감 손보정까지 먹인 개수
      var d = {};
      Object.keys(idx).concat(Object.keys(m)).forEach(function (k) {
        var f = k.indexOf('#raw:') === 0 ? null : famOf(k); if (!f || !(f.pool || idx[k])) return;
        var fx = fix ? fix(k) : null;
        d[k] = (m[k] || 0) + (fx == null ? 0 : fx - (base0[k] || 0));
      });
      return d;
    };
    var fold = function (list) {                                // 연어·홍어는 대표 줄로 합친 개수
      var m = {};
      list.forEach(function (x) { var k = nk(x.n); m[k] = (m[k] || 0) + x.q; if (!m['#raw:' + k]) m['#raw:' + k] = x.n; });
      foldAlias(m);
      return m;
    };
    var base = Object.keys(done || {}).map(function (k) { return { n: done[k].name, q: done[k].qty }; });
    var base0 = fold(base), took = base.slice(), ok = [], bad = {};
    rows.forEach(function (r) {
      var items = afHoldItems(r.k), all = fold(took.concat(items)), mineK = fold(items), fails = [], fb = null, fa = null, bor = false;
      Object.keys(mineK).forEach(function (k) {
        if (k.indexOf('#raw:') === 0) return;
        var row = look(k), raw = mineK['#raw:' + k] || k, fam = famOf(k);
        if (fam && (fam.pool || row)) {                          // 🐟 다른 중량으로 잡은 것까지 합쳐 모자라지 않으면 통과
          if (!fa) { fa = famDem(all); fb = famSpread(famDem(fold(took)), famHeld, idx); }
          var fs = famSpread(fa, famHeld, idx);
          if (fs.res[fam.name] > (fb.res[fam.name] || 0) + 1e-9) fails.push({ k: k, raw: raw, q: mineK[k], row: row, why: '다른 중량까지 합쳐도 잡은 수량 부족' });
          else if (fs.bor.some(function (b) { return b.k === k; })) bor = true;
          return;
        }
        if (row && /넉넉/.test(row.leftRaw || '')) return;       // 유일한 예외
        var fx = fix ? fix(k) : null;
        var out = all[k] + (fx == null ? 0 : fx - (base0[k] || 0));
        var got = !row || row.stuck || (row.closed && row.left < 0) ? 0 : (row.mine || 0);   // 물건 없는 줄은 judge 와 같이 0
        if (!row || out > got) fails.push({ k: k, raw: raw, q: mineK[k], row: row, why: row ? '잡은 ' + got + ' < 나갈 ' + out : '수량 웹에서 못 찾음' });
      });
      if (!items.length) fails.push({ k: '#none', raw: '(상품명 없는 줄)', q: 1, row: null, why: '상품명 없음' });
      if (!fails.length) { r.bor = bor; ok.push(r); took = took.concat(items); return; }
      fails.forEach(function (x) {
        var b = bad[x.k] = bad[x.k] || { raw: x.raw, need: 0, row: x.row || { name: x.raw, dlRaw: '' }, why: x.why, gate: 1 };
        b.need += x.q; b.why = x.why;
      });
    });
    return { rows: ok, bad: Object.keys(bad).map(function (k) { return bad[k]; }) };
  }
  function afHoldGate(rows, today) {
    if (!rows.length) return Promise.resolve({ rows: rows, bad: [] });
    var names = [];
    rows.forEach(function (r) { afHoldItems(r.k).forEach(function (x) { names.push(x.n); }); });
    SCAN_CACHE = {};                                            // 잡은 수량은 «지금» 것으로 본다
    var look = function (k) { return IDX && IDX[k]; };
    return Promise.all([tallyTab(today), scanFor(names)]).then(function (v) {
      var lost = needKeys(names).some(function (k) { return !look(k); });
      return (lost && !IDX_FULL ? scanAll() : Promise.resolve()).then(function () {
        if (!haveIdx()) throw new Error('수량 웹을 못 읽어 잡은 수량을 확인하지 못했습니다 — 등록 안 함');
        return afHoldPick(rows, v[0].map, look, dayTab() === today ? outFix : null);
      });
    });
  }
  function afRunGo(why, mode, step, n) {
    afWatchStart();
    var NOW = !!AF.now, nowShown = false;                                       // ⚡ 12-17 버튼으로 시작한 판 = 당일 수량부터
    var SNAP = null;                                                           // 🔒 12-16 대조 직전 당일 줄(E:N 글자 → 개수) — 여기 있던 줄만 등록한다
    try { localStorage.removeItem('qtybAfLater'); } catch (e) {}
    var GATED = [];                                                            // 🔒 12-16 등록 직전 확인에서 걸려 당일에 남긴 상품
    var FAILS = [];                                                            // ✋ 12-17 대기·증량·사용을 못 건 상품 — 판은 계속 가고 끝에 알린다
    var HELD = null, heldHits = [];                                            // ✋ 12-15 안 잡혀 당일에 남기는 상품
    AF.reg = false; AF.late = null; LAST_HITS = [];                                            // 🚨 12-14 지난 판 상품이 이번 판 알림에 섞이지 않게
    var night = afNightNow();
    AF_NIGHT = night; AF_DAYTAB = night ? afNightTab() : '';
    try { localStorage.setItem('qtybAfLastMode', night ? 'night' : 'day'); } catch (e) {}
    afSay((night ? '🌙 밤 판 — 수량만(기준 ' + AF_DAYTAB + ') ' : '') + '시작 (' + why + ')');
    var noneP = function () {        // 지난 판 등록분 옮기기가 끝난 뒤에 돈다(동시에 돌면 당일 줄이 엉킨다)
      return afNoneDue() ? afNone().then(function (r) { n.none = r.msg; afSay('📦 재고 없음 ' + r.msg); },
        function (e) { if (e && e.stopped) throw e; n.none = '실패: ' + ((e && e.message) || e); afSay('📦 재고 없음 다시 보기 실패 — ' + n.none + ' (당일 몫은 그대로 진행)'); })
        : Promise.resolve();
    };
    /* 🔒 12-08 지난 판에 발주 웹 등록(F4)까지 하고 오늘 탭으로 못 옮긴 줄이 있으면 그것부터 옮긴다.
       안 옮기고 다음 판을 돌리면 당일에 남은 그 줄을 또 등록한다(두 번 등록). 못 옮기면 이 판은 멈춘다. */
    var pendP = (function () {
      var pm = null;
      try { pm = JSON.parse(localStorage.getItem(AF_PEND) || 'null'); } catch (e) {}
      if (!pm || !pm.keys || !pm.keys.length) return Promise.resolve();
      step = '지난 판 등록분 옮기기';
      return sheetPost('automove', [], { keys: pm.keys }, 120000).then(function (m) {
        if (!m || !m.ok) throw new Error('지난 판에 발주 웹 등록까지 한 ' + pm.keys.length + '줄을 오늘 탭으로 못 옮겼습니다 — ' + ((m && m.error) || '응답 없음') + ' (두 번 등록 막으려고 이번 판 멈춤)');
        localStorage.removeItem(AF_PEND);
        n.pend = (m.moved || 0) + '줄';
        afSay('📦 지난 판 등록분 ' + (m.moved || 0) + '줄 오늘 탭으로' + (m.miss ? ' (당일에 없던 ' + m.miss + '줄은 이미 옮겨져 있던 것)' : ''));
      });
    })();
    /* ⚖️ 12-08 F3 «잡은 수량보다 많이 넣는 줄» (홍팀장 「이게 뜨면 하나 더 잡고 넣으면 되잖아 — 아니면 대기·증량 넣고 재고 없음으로, 멈출 이유가 없다」)
       F4 확인창에 뜬 상품마다: ① 넉넉 → 그대로 등록(12-16 부터 «수량 웹에 없는 상품» 은 안 넘긴다)
       ② 열려 있고 잔여가 있으면 모자란 만큼 더 잡기 ③ 못 잡은 몫은 그 상품 줄을 재고 없음으로 내리고 다음 판 «재고 없음 다시 보기»를 당겨
       (그 버튼이 대기·증량을 건다) → 당일을 다시 읽어 한 번 더 F3·F4. 두 번째에도 같은 경고면 그때 멈춘다. */
    var NOBOR = false;                                                         // 🐟 발주 웹이 «다른 중량으로 잡은 줄» 을 막았다 → 그 줄만 당일에 남긴다
    function regRound(tryN, overOk, skipLate) {
      step = '당일 읽기';
      return sheetPost('autorows', [], null, 60000).then(function (j) { return regGo(j, tryN, overOk || {}, !!skipLate); });
    }
    /* 🔒 2026-12-16 대조를 거친 줄만 등록한다 (홍팀장 «구십미전복 잡은 수량 없는데 왜 발주 넣었냐»).
       09:55 판: 대조한 뒤 등록 직전에 당일을 다시 읽는데, 그 사이 서버 자동 보내기가 넣은 4줄이 수량도 안 본 채 같이 등록됐다.
       → 대조 «직전» 줄을 적어 두고, 거기 없던 줄은 당일에 남겨 바로 다음 판(1분 안)이 대조부터 한다. */
    function afSnap() {
      step = '당일 줄 적어 두기';
      return sheetPost('autorows', [], null, 60000).then(function (j) {
        if (!j || !j.ok || !Array.isArray(j.rows)) throw new Error('대조 전 당일 줄을 못 읽었습니다 — ' + ((j && j.error) || '응답 없음'));
        SNAP = afSnapMap(j.rows);
      });
    }
    function regGo(j, tryN, overOk, skipLate) {
      var rows = (j && j.rows) || [];
      var sp = afSnapPick(rows, SNAP); rows = sp.rows; n.later = sp.later;
      if (n.later) {
        try { localStorage.setItem('qtybAfLater', '1'); } catch (e) {}
        afSay('🆕 대조 뒤에 들어온 ' + n.later + '줄은 이번에 등록 안 함 — 다음 판이 대조부터');
      }
      if (skipLate) rows = rows.filter(function (r) { return !afLateItem(r.k); });   // ⏰ 재고 없음으로 못 내렸어도 나머지는 등록한다
      if (HELD) { var all = rows.length; rows = rows.filter(function (r) { return !afHeldLine(r.k, HELD); }); n.heldRows = all - rows.length; }   // ✋ 안 잡힌 상품 줄은 당일에 남긴다
      step = '중복 확인';
      return afDup(rows).then(function (du) {                                  // 🔁 12-17 날짜가 달라도 겹치는 주문은 멈추고 알린다
      rows = du.rows; n.dup = du.cut; n.dupN = du.n; if (du.err) n.dupErr = du.err;
      if (rows.length && !j.hasToday) throw new Error('오늘 날짜 탭(' + j.today + ')이 없습니다 — 「📅 오늘 날짜 시트 생성」 먼저');
      step = '잡은 수량 확인';
      return afHoldGate(rows, j.today).then(function (g) {
        GATED = g.bad;
        if (NOBOR) {
          g.rows.filter(function (r) { return r.bor; }).forEach(function (r) {
            afHoldItems(r.k).filter(function (x) { return famOf(nk(x.n)); }).forEach(function (x) {
              GATED.push({ raw: x.n, need: x.q, row: (IDX && IDX[nk(x.n)]) || { name: x.n, dlRaw: '' }, why: '다른 중량으로 잡아 뒀는데 발주 웹이 막음 — 손으로 등록', gate: 1 });
            });
          });
          g.rows = g.rows.filter(function (r) { return !r.bor; });
        }
        if (g.bad.length) afSay('🔒 안 잡혀서 등록 안 함: ' + g.bad.map(function (b) { return b.raw + ' ' + b.need + '개(' + b.why + ')'; }).join(' / ').slice(0, 400));
        return regPut(j, g.rows, tryN, overOk, skipLate);
      });
      });
    }
    function regPut(j, rows, tryN, overOk, skipLate) {
      n.rows = rows.length;
      if (j && j.manual) { n.manual = j.manual; afSay('✋ 손으로 발주 웹에 보낸 ' + j.manual + '줄은 건너뜀(「오늘 시트로 이동」이 옮김)'); }
      if (!rows.length) return { nothing: true };
      step = '발주 웹';
      var keys = rows.map(function (r) { return r.k; });
      var before = '재고 없음 이동까지 끝(' + (n.out || 0) + '줄)';
      return afGate('발주 웹 F3 (' + keys.length + '줄)', before + ' — 당일 ' + keys.length + '줄은 발주 웹에 안 넣었습니다').then(function () {
        /* 🏝 제주로 가는 줄은 **상품명 앞에** «(제주) » (12-21 홍팀장 「주소 앞이 아니라 상품명 앞에 (제주)」 — 12-10 에 주소 앞으로 잘못 넣었던 것 바로잡음) — 발주 웹이 제주 주소를 F3 에서 막는다(1210 에스에이치리테일 애월읍 줄 하나로 37줄 정지).
           발주 웹에 붙여넣는 글자만 바꾼다. keys(당일 줄 열쇠)는 그대로 둬야 오늘 탭 이동이 줄을 찾는다. 주소 = E:N 의 8번째 칸, 상품명 = 6번째 칸. 합포장 줄은 맨 앞에 한 번만. */
        var jeju = 0;
        var tsv = keys.map(function (k) {
          var c = k.split('\t');
          if (c.length > 7 && /제주특별자치도|제주도|제주시|서귀포시|^\s*(?:[(\[]?\d{5}[)\]]?)?\s*제주/.test(c[7]) && !/^\s*\(제주\)/.test(c[5])) { c[5] = '(제주) ' + c[5].trim(); jeju++; }
          return c.join('\t');
        }).join('\n');
        if (jeju) afSay('🏝 제주 발송 ' + jeju + '줄 상품명 앞에 (제주) 붙임');
        return afWk(tsv, mode, function () {
          return afGate('발주 웹 F4 (' + keys.length + '줄)', before + ' · F3 통과 — 등록(F4)은 안 했습니다, 당일 ' + keys.length + '줄 그대로');
        }, overOk).catch(function (e) {
          if (NOBOR || !rows.some(function (r) { return r.bor; }) || !/^F3 (수량 경고|통과 못 함)/.test((e && e.message) || '')) throw e;
          return { borBlock: e.message };                       // F3 에서 막힌 것 — 아직 아무것도 등록 안 됐다
        });
      }).then(function (w) {
        if (w.borBlock) {
          NOBOR = true;
          afSay('🐟 다른 중량으로 잡은 연어 줄을 발주 웹이 막아 그 줄만 남기고 다시 — ' + w.borBlock.slice(0, 200));
          return regRound(tryN, overOk, skipLate);
        }
        if (w.over && !w.done) {                            // ⚖️ 잡은 수량보다 많이 — 등록 안 함, 고치고 한 번 더
          if (tryN >= 1) throw new Error('F3 수량 경고가 손본 뒤에도 남음: ' + w.over.map(function (o) { return o.item + ' ' + o.excess + '개 초과'; }).join(', '));
          step = '수량 더 잡기';
          return afFixOver(w.over).then(function (fx) {
            n.over = fx.msg;
            afSay('⚖️ ' + fx.msg);
            return regRound(tryN + 1, fx.ok, skipLate);
          });
        }
        if (w.late && !w.done) {                            // ⏰ 마감 지난 줄만 빼고 나머지 다시
          if (skipLate) throw new Error('F4 확인창(멈춤): 마감 지난 줄을 뺐는데도 «마감시간이 지난 건이 있습니다» 가 또 뜸 — 발주 웹과 수량 웹 마감시각이 다른 상품이 있습니다');
          step = '마감 지난 줄 빼기';
          return afLateOut(rows, j.manual).then(function (lt) {
            AF.late = lt;
            afSay('⏰ 마감 지나 뺌: ' + afLateText(lt));
            return regRound(tryN, overOk, true);
          });
        }
        if (!w.done) return { f3only: true, w: w };
        AF.reg = true;                                      // 발주 웹 등록(F4) 끝 — 마감 직전 알림은 여기까지만
        afSlowClear();
        /* 🔒 12-08 등록(F4) 끝 — 옮기기 전에 적어 둔다. 이 뒤에 끊기거나(새로고침·끄기) 옮기기가 실패해도 다음 판이 먼저 옮긴다(두 번 등록 방지) */
        try { localStorage.setItem(AF_PEND, JSON.stringify({ keys: keys, at: Date.now() })); } catch (e) {}
        step = '오늘 탭 이동';
        /* F4 뒤라도 끄면 넘기지 않는다 (12-03 홍팀장 「취소해야 하는 주문이면 어떻게 할라고 넘기기까지 다 하고 멈추냐」) */
        return afGate('오늘 탭 이동 (' + keys.length + '줄)', '🚨 발주 웹 등록(F4)까지 끝 — ' + keys.length + '줄 등록됨. 오늘 날짜 탭으로는 안 옮겼고 당일 시트 그대로. 취소할 주문이면 발주 웹 [발주 조회]에서 취소').then(function () {
          return sheetPost('automove', [], { keys: keys }, 120000);
        }).then(function (m) {
          if (!m || !m.ok) throw new Error(((m && m.error) || '오늘 탭으로 못 옮겼습니다') + ' (발주는 등록됨 — 다음 판이 먼저 옮깁니다)');
          localStorage.removeItem(AF_PEND);
          n.moved = m.moved;
          if (m.dup) throw new Error('오늘 탭으로 옮긴 ' + m.dup + '줄을 당일에서 못 찾아 못 지웠습니다(그 사이 다른 곳이 옮김) — 오늘 탭 ' + m.row + '행부터 같은 줄이 두 번 있는지 확인');
          if (m.miss) throw new Error('발주는 등록됐는데 ' + m.miss + '줄을 당일에서 못 찾아 못 옮겼습니다');
          return { w: w, m: m };
        });
      });
    }
    return pendP.then(night || NOW ? function () {} : noneP)   // ⚡ 버튼 판은 재고 없음을 나중에(다음 1분 확인 때 따로 돈다)
      .then(night ? function () {} : afSnap).then(function () { step = '대조'; return afQty(); }).then(function (q) {
      n.run = q.run ? q.run.ok : 0; n.out = q.sent ? q.sent.lines : 0;
      FAILS = afFailList(q.fail, q.sent); if (FAILS.length) n.fail = afFailText(FAILS).slice(0, 1500);
      if (NOW) { nowShown = true; afNowResult(!!q.empty); }                       // 등록(F3·F4)보다 먼저 결과부터 보여 준다
      try { localStorage.setItem('qtybAfShort', String(q.empty ? 0 : afShortCount())); } catch (e) {}
      if (night) return { night: true, empty: !!q.empty };
      if (q.held && q.held.length) { heldHits = q.held; HELD = afHeldMap(heldHits); n.heldWhy = String(q.heldWhy || '').slice(0, 1500); }
      return regRound(0, null);
    }).then(function (r) {
      if (r.night) {
        var nm = r.empty ? '당일에 줄 없음' : ('대조 실행 ' + (n.run || 0) + ' · 아직 모자란 ' + (localStorage.getItem('qtybAfShort') || 0) + '건(수량 열리면 다시)');
        nm = '🌙 밤 판(기준 ' + AF_DAYTAB + ') — ' + nm + ' · 등록·오늘 탭 이동은 다음 영업일 09:30 첫 판';
        afSay('✅ ' + nm);
        return afApi('autoflowlog', { ok: true, step: '밤', msg: nm, n: n });
      }
      AF.reg = true; afSlowClear();                             // 🔕 12-18 판이 끝났다 — 남긴 것이 있으면 아래가 따로 알린다
      if (GATED.length) {                                       // 🔒 12-16 «일부 남김» 으로 같이 알리고 10분 뒤 다시 잡는다
        var had = {}; heldHits.forEach(function (h) { had[nk(h.raw || h.row.name)] = 1; });
        heldHits = heldHits.concat(GATED.filter(function (b) { return !had[nk(b.raw)]; }));
        n.gate = GATED.map(function (b) { return b.raw + ' ' + b.need + '개 ' + b.why; }).join(' / ').slice(0, 1500);
      }
      var msg = r.nothing ? '당일에 보낼 줄 없음' : r.f3only ? ('F3 통과 ' + n.rows + '줄 — F4 는 꺼져 있어 멈춤') : ('등록 ' + n.rows + '줄 · 오늘 탭 ' + n.moved + '줄');
      if (n.later) msg += ' · 🆕 대조 뒤 들어온 ' + n.later + '줄은 다음 판으로';
      if (n.dup) msg += ' · 🔁 중복 의심 ' + n.dup + '줄은 당일에 멈춰 둠';
      if (n.dupErr) msg += ' · 🔁 중복 확인 못 함';
      if (n.manual) msg += ' · 손으로 보낸 ' + n.manual + '줄 건너뜀';
      if (AF.late) msg += ' · ⏰ 마감 지나 못 보냄: ' + afLateText(AF.late);
      msg = (n.pend ? '지난 판 등록분 ' + n.pend + ' 옮김 · ' : '') + (n.none ? '📦 재고 없음 ' + n.none + ' · ' : '') + (n.over ? '⚖️ ' + n.over + ' · ' : '') + '대조 실행 ' + (n.run || 0) + ' · 재고 없음 ' + (n.out || 0) + '줄 · ' + msg;
      if (heldHits.length || FAILS.length) {
        /* ✋ 남긴 것이 있으면 «막힘» 으로 적는다 → 10분 뒤 다시 잡고, 알림은 남은 것만. 잔여 숫자는 판마다 바뀌어 알림이 되풀이되니 글에 안 싣는다(n.heldWhy) */
        n.msg = msg;
        LAST_HITS = heldHits.concat(FAILS.filter(function (f) { return f.short; }));
        var hm = (FAILS.length ? '못 건 상품 ' + FAILS.length + '건: ' + n.fail : '') + (FAILS.length && heldHits.length ? ' · ' : '')
          + (heldHits.length ? '안 잡힌 ' + heldHits.length + '건만 당일에 남김: ' + heldHits.map(function (h) { return (h.raw || h.row.name) + ' ' + h.need + '개'; }).join(' / ') : '')
          + (n.moved ? ' · 나머지 ' + n.moved + '줄은 등록함' : '');
        afSay('✋ ' + hm);
        try { hm = afFailAlarm('일부 남김', hm); } catch (x) {}
        return afApi('autoflowlog', { ok: false, step: '일부 남김', msg: hm, n: n, late: afLateNew(AF.late), reg: n.moved || 0 }).then(function (s) { afLateTold(AF.late, s); });
      }
      afSay('✅ ' + msg);
      try { localStorage.removeItem('qtybAlarmSig'); } catch (e) {}
      return afApi('autoflowlog', r.f3only ? { ok: false, step: 'F3 까지만', msg: msg, n: n } : { ok: true, step: '끝', msg: msg, n: n, late: afLateNew(AF.late), reg: n.moved || 0 }).then(function (s) { afLateTold(AF.late, s); });
    }, function (e) {
      var msg = (e && e.message) || String(e);
      if (NOW && !nowShown) afNowFail(step, msg, !!(e && e.stopped));
      if (e && e.stopped) {                                   // ⏹ 사람이 껐다 — 막힘 아님, 어디서 멈췄는지만 남긴다
        var sm = '⏹ 중지 — «' + e.where + '» 에서 멈춤 · ' + msg;
        afSay(sm);
        return afApi('autoflowlog', { stopped: 1, step: '중지', msg: sm, n: n }).catch(function () {});
      }
      if (n.over) msg = '⚖️ ' + n.over + ' · ' + msg;
      if (n.fail) msg += ' · ✋ 못 건 상품: ' + n.fail;
      afSay('⛔ ' + step + ' — ' + msg);
      try { msg = afFailAlarm(step, msg); } catch (x) {}
      return afApi('autoflowlog', { ok: false, step: step, msg: msg, n: n, late: afLateNew(AF.late) }).then(function (s) { afLateTold(AF.late, s); }).catch(function () {});
    }).then(function () {
      sheetPost('autoidle', [], null, 30000).catch(function () {});   // 🔒 12-08 「자동 발주 넣는 중」 표시 지우기(사람 「🚚 발주 웹으로 보내기」 다시 열림)
      AF_NIGHT = false; AF_DAYTAB = '';
      afWatchEnd(); AF.stop = false;
      AF.busy = false; localStorage.removeItem('qtybAfLock'); localStorage.removeItem('qtybAfRunning');
      var dg = AF.dlg; AF.dlg = null; if (dg) setTimeout(function () { if (dg.alerts.length) afSay('알림창 ' + dg.alerts.length + '개 받음'); dg.restore(); }, 15000);
    });
  }
  /* ⚖️ 12-08 F4 확인창 «잡은 수량보다 많이 넣는 발주» 상품 손보기 — over = [{item, co, got, sent, add, excess}]
     돌려주는 ok = 다음 F4 때 그대로 넘겨도 되는 상품(넉넉만 — 12-16), msg = 한 일 한 줄 */
  function afFixOver(over) {
    var ok = {}, log = [], outs = [];
    var ready = idxReady();   // 12-16 창고 일부만 긁은 판이면 전부 긁는다 — 안 긁은 창고 상품을 «수량 웹에 없음 → 그대로 등록» 으로 보던 것
    return ready.then(function () {
      return over.reduce(function (pr, o) {
        return pr.then(function () {
          var k = nk(o.item), row = IDX[k], ex = Math.max(1, o.excess || 1);
          /* 🔒 12-16 홍팀장 «넉넉만 예외» — 수량 웹에 없는 상품은 그대로 넘기지 않는다(예전엔 통과시켰다) */
          if (!row) { log.push(o.item + ' 수량 웹에 없음 → 등록 안 함'); return; }
          if (row.free) { ok[k] = 1; log.push(o.item + ' 넉넉 → 그대로 등록'); return; }
          if (famOf(k)) { ok[k] = 1; log.push(o.item + ' 다른 중량으로 잡아 둠 → 그대로 등록'); return; }   // 🐟 줄마다 afHoldGate 가 묶음으로 이미 확인했다
          return freshRow(row).then(function (f) {
            var add = (f.open && !row.locked && !row.closed && row.co) ? Math.min(ex, f.left) : 0;
            var p = add > 0 ? qpost({ do: 'set', tab: whTab(row), nkey: row.key, co: row.co, val: f.mine + add, name: row.name, how: 'pop' }) : Promise.resolve();
            return p.then(function () {
              if (add > 0) log.push(o.item + ' ' + add + '개 더 잡음(' + f.mine + '→' + (f.mine + add) + ')');
              if (add < ex) { outs.push({ name: o.item, qty: ex - add }); log.push(o.item + ' ' + (ex - add) + '개 못 잡음 → 재고 없음으로'); }
            });
          }).catch(function (e) { outs.push({ name: o.item, qty: ex }); log.push(o.item + ' 읽기 실패(' + ((e && e.message) || e) + ') → 재고 없음으로'); });
        });
      }, Promise.resolve());
    }).then(function () {
      if (!outs.length) return;
      return sheetPost('out', outs, null, 120000).then(function (r) {
        if (!r || !r.ok) throw new Error('재고 없음으로 못 내림: ' + ((r && r.error) || '응답 없음'));
        (r.miss || []).forEach(function (m) { log.push(m.name + ' 당일에서 못 찾음'); });
        (r.errs || []).forEach(function (m) { log.push(m); });
        try { localStorage.setItem('qtybAfNone', '0'); } catch (e) {}   // 다음 판 맨 앞 «재고 없음 다시 보기»가 대기·증량을 건다
      });
    }).then(function () { return { ok: ok, msg: '잡은 수량 초과 ' + over.length + '건: ' + log.join(' · ') }; });
  }
  /* ⏰ 12-14 홍팀장 「그걸 재고 없음으로 보내고 나머지는 발주 넣고 알림에 영성꺼 못 보냈다고 알려주면 되잖아, 왜 다 멈추는데」
     (10:24 에 들어온 10시 마감 구운계란 1줄 때문에 35줄이 통째로 멈춤 — 넉넉·이미 잡은 상품은 대조가 마감을 안 본다)
     발주 웹 F4 가 «마감시간이 지난 건» 을 말했을 때만 돈다. 어느 줄인지는 수량 웹 발주마감으로 찾는다. */
  function afLateItem(k) {                                       // 당일 줄(E:N)에서 마감 지난 상품 — 없으면 null
    var parts = String(String(k).split('\t')[5] || '').split(' / ');
    for (var i = 0; i < parts.length; i++) {
      var p = noJeju(parts[i]); if (!p) continue;
      var m = p.match(/^(.*?)\s*[xX×]\s*(\d+)\s*(?:[(（][^)）]*[)）]?\s*)*$/);   // 웹앱 qtyMoveOut_ 와 같은 셈
      var nm = m ? m[1].trim() : p, row = IDX && IDX[nk(nm)], ml = row ? minsLeft(dlHour(row.dlRaw)) : null;
      if (ml != null && ml < 0) return { name: nm, dl: dlHour(row.dlRaw) };
    }
    return null;
  }
  function afLateOut(rows, manual) {
    return (haveIdx() ? Promise.resolve() : scanAll()).then(function () {
      var list = [], outs = {};
      rows.forEach(function (r) {
        var it = afLateItem(r.k); if (!it) return;
        var c = String(r.k).split('\t'), q = 0;
        String(c[5]).split(' / ').forEach(function (p) {
          p = noJeju(p);
          var m = p.match(/^(.*?)\s*[xX×]\s*(\d+)\s*(?:[(（][^)）]*[)）]?\s*)*$/);
          if ((m ? m[1].trim() : p) === it.name) q += m ? +m[2] : 1;
        });
        list.push({ k: r.k, v: (c[1] || c[0] || '').trim(), n: it.name, q: q, dl: it.dl, out: 0 });
        outs[it.name] = (outs[it.name] || 0) + q;
      });
      if (!list.length) throw new Error('F4 확인창(멈춤): 마감시간이 지난 건이 있다는데 어느 상품인지 못 찾았습니다 — 당일 시트 확인');
      /* 손으로 발주 웹에 보낸 줄이 당일에 남아 있으면, 같은 상품은 내리지 않는다(이미 등록한 줄이 대신 내려갈 수 있다) — 등록에서만 뺀다 */
      var guard = manual ? sheetPost('tally', [], { tab: '당일' }, 60000).then(function (t) {
        if (!t || !t.ok) throw new Error('당일 다시 세기 실패');
        var sum = {}; (t.rows || []).forEach(function (x) { sum[nk(x.name)] = x.qty; });
        Object.keys(outs).forEach(function (nm) { if (sum[nk(nm)] !== outs[nm]) delete outs[nm]; });
      }) : Promise.resolve();
      return guard.then(function () {
        var send = Object.keys(outs).map(function (nm) { return { name: nm, qty: outs[nm] }; });
        if (!send.length) return;
        return sheetPost('out', send, null, 120000).then(function (r) {
          if (!r || !r.ok) throw new Error((r && r.error) || '응답 없음');
          var done = {}; (r.done || []).forEach(function (d) { done[d.name] = 1; });
          list.forEach(function (x) { if (done[x.n]) x.out = 1; });
        });
      }).catch(function (e) { afSay('⏰ 재고 없음으로 못 내림(당일에 남김) — ' + ((e && e.message) || e)); }).then(function () { return list; });
    });
  }
  function afLateText(l) { return (l || []).map(function (x) { return x.v + ' ' + x.n + ' ' + x.q + '개(' + x.dl + '시 마감, ' + (x.out ? '재고 없음으로' : '당일에 남음') + ')'; }).join(', '); }
  /* 같은 줄은 하루 한 번만 알린다 */
  function afLateSeen() { var o = null; try { o = JSON.parse(localStorage.getItem('qtybAfLateTold') || 'null'); } catch (e) {} var d = afKst().toISOString().slice(0, 10); return o && o.d === d ? o : { d: d, k: [] }; }
  function afLateNew(l) {
    var seen = afLateSeen().k;
    return (l || []).filter(function (x) { return seen.indexOf(x.k) < 0; }).map(function (x) { return { v: x.v, n: x.n, q: x.q, dl: x.dl, out: x.out }; });
  }
  function afLateTold(l, s) {
    var nw = afLateNew(l); if (!nw.length || !s || !s.ok) return;
    var o = afLateSeen(); l.forEach(function (x) { if (o.k.indexOf(x.k) < 0) o.k.push(x.k); });
    try { localStorage.setItem('qtybAfLateTold', JSON.stringify(o)); } catch (e) {}
    afAlarm('⏰ 마감 지나 못 보낸 발주 ' + nw.length + '건', afLateText(nw));
  }
  /* ⚡ 2026-12-17 홍팀장 «아침에 출근하자마자 이 탭이 자동발주 탭 누르는 순간 당일에 있는 건들 수량부터 잡아 즉시»
     [🤖 이 탭에서 돌리기]를 누르면 조건(새 주문·30분·사람 작업 3분 쉼) 없이 바로 한 판 — 재고 없음보다 당일 수량이 먼저.
     못 시작하면 조용히 넘기지 않는다: 기다리는 이유를 적고 2초마다 다시, 끝내 못 잡으면 빨간 알림. */
  function afNowPaint() {
    var b = el('qtyb-nowbox'); if (!b) return;
    var x = AF.nowBox;
    if (!x) { b.style.display = 'none'; return; }
    b.style.cssText = 'margin-top:6px;padding:8px 10px;border-radius:8px;line-height:1.55;font-size:12.5px;'
      + (x.c === 'bad' ? 'background:#fef2f2;border:2px solid #dc2626;color:#991b1b' : x.c === 'ok' ? 'background:#ecfdf5;border:1px solid #16a34a;color:#166534' : 'background:#eff6ff;border:1px solid #93c5fd;color:#1e40af');
    b.innerHTML = x.h;
  }
  function afNowBox(c, h) { AF.nowBox = { c: c, h: h }; afNowPaint(); }
  function afNowFail(step, msg, stopped) {
    afNowBox('bad', '<b>⛔ ' + hhmm() + ' 수량을 못 잡았습니다</b><br>' + esc(step + ' — ' + msg) + (stopped ? '' : '<br>10분마다 다시 시도합니다. 급하면 [📄 가져오기_당일] → [🚀 판정대로 실행] 을 직접 누르세요.'));
    if (!stopped) afAlarm('⛔ 당일 수량을 못 잡았습니다', step + ' — ' + msg);
  }
  function afNowList(hits, miss) {                        // 모자란 것 먼저
    var bad = [], ok = [];
    (hits || []).forEach(function (h) {
      var nm = h.raw || (h.row && h.row.name) || '';
      if (h.act === 'free') { ok.push({ n: nm, t: '넉넉' }); return; }
      var got = Math.min(h.need, h.avail || 0), w = h.row && WAIT[h.row.key];
      var t = '필요 ' + h.need + ' · 잡음 ' + got;
      if (got < h.need) bad.push({ n: nm, t: t + ' · 모자람 ' + (h.need - got) + (w && w.pend ? ' (대기 ' + w.qty + ')' : '') + (h.act === 'late' ? ' (마감 지남)' : '') });
      else ok.push({ n: nm, t: t });
    });
    (miss || []).forEach(function (m) { bad.push({ n: m, t: '수량 웹에서 못 찾음' }); });
    return { bad: bad, ok: ok };
  }
  function afNowResult(empty) {
    if (empty) { afNowBox('ok', '<b>✅ ' + hhmm() + ' 당일에 잡을 주문이 없습니다</b>'); return; }
    var r = afNowList(LAST_HITS, LAST_MISS);
    var line = function (x) { return esc(x.n) + ' — ' + esc(x.t); };
    afNowBox(r.bad.length ? 'bad' : 'ok', '<b>' + (r.bad.length ? '⚠️ ' + hhmm() + ' 당일 수량 잡음 — 모자란 것 ' + r.bad.length + '건' : '✅ ' + hhmm() + ' 당일 수량 전부 잡음 ' + r.ok.length + '건') + '</b>'
      + (r.bad.length ? '<br>' + r.bad.map(line).join('<br>') : '')
      + (r.ok.length ? '<details style="margin-top:4px"><summary style="cursor:pointer">다 채운 것 ' + r.ok.length + '건</summary>' + r.ok.map(line).join('<br>') + '</details>' : ''));
  }
  /* 지난 판이 끊기며 남긴 잠금(최대 15분)을 푼다 — 정말 도는 다른 탭의 잠금은 그대로 둔다(두 번 등록 방지) */
  function afLockFree() {
    if (AF.busy || !localStorage.getItem('qtybAfLock')) return;
    if (localStorage.getItem('qtybAfLockBy') === myTabId() || beatAge() >= BEAT_OLD) localStorage.removeItem('qtybAfLock');
  }
  function afGrabNow() {
    if (AF.nowOn) return;                                 // 이미 잡는 중·기다리는 중
    if (!stockOn() || useMine()) { afNowFail('시작 못 함', '이 브라우저는 자동 발주 PC 로 설정돼 있지 않습니다', true); return; }
    if (!SHEET_ID) { afNowFail('시작 못 함', NO_SHEET, true); return; }
    AF.nowOn = true;
    var t0 = Date.now(), errs = 0;
    var end = function () { AF.now = false; AF.nowOn = false; };
    var again = function (why) {
      if (Date.now() - t0 > 20 * 60000) { end(); afNowFail('시작 못 함', why + ' — 20분 기다림'); return; }
      afNowBox('wait', '<b>⏳ 바로 시작 못 함 — ' + esc(why) + '</b><br>풀리는 즉시 당일 수량부터 잡습니다.');
      setTimeout(go, 2000);
    };
    function go() {
      if (!autoTab()) { end(); AF.nowBox = null; afNowPaint(); return; }      // 그 사이 다른 탭이 가져갔거나 껐다
      if (AF.busy) return again('지금 도는 판(' + (AF.where || '시작') + ')이 끝나야 합니다');
      if (humanAge() < 60000) return again('다른 탭에서 방금 누른 작업이 끝나길 기다립니다(최대 1분)');
      AF.mode = '1'; AF.now = true;
      localStorage.setItem('qtybAfTry', String(Date.now()));
      afNowBox('wait', '<b>🔄 ' + hhmm() + ' 당일 수량부터 잡는 중…</b>');
      afRun('버튼 — 당일 수량부터').then(function (r) {
        AF.now = false;
        var k = r && r.skip;
        if (!k) { end(); return; }
        if (k === 'off') { end(); afNowFail('시작 못 함', '자동 발주 스위치가 꺼져 있습니다 — 카탈로그 ⚙️ [🤖 자동 발주]를 켜고 다시 누르세요', true); return; }
        if (k === 'claimfail' && ++errs >= 10) { end(); afNowFail('시작 못 함', '서버에 연결이 안 됩니다(인터넷 확인)'); return; }
        again(k === 'other' ? '다른 PC 가 돌리는 중입니다' : k === 'claimfail' ? '서버 연결을 다시 시도합니다' : '다른 탭이 돌리는 중입니다');
      }, function (e) { end(); afNowFail('시작 못 함', (e && e.message) || String(e)); });
    }
    go();
  }
  function afTick() {
    /* 💓 업무 시간 밖(09:30 전 등)에도 «살아 있음» 은 찍는다 (12-09 — 아침에 판을 안 도니 표시가 끊겨
          다른 탭마다 «도는 탭이 없습니다» 가 떴다). 버튼 글자도 같이 다시 그린다. */
    afBeat();
    try { afTabPaint(); } catch (e) {}
    if (AF.busy) { try { afSlowAlarm(); } catch (e) {} }
    if (AF.busy || !stockOn() || useMine() || !SHEET_ID) return;     // 🌙 12-11 시간 제한 없음 — 밤엔 수량만(afNightNow)
    afApi('autoflowget').then(function (s) {
      if (!s || !s.ok) return;
      AF.mode = '1';                                              // 켜짐 = 등록 + 오늘 탭 이동까지 한 판(«F3까지만» 은 12-03 폐기)
      var dot = el('qtyb-af');
      /* 🤖 ① 자동은 «자동 탭» 에서만 — 사람 탭은 상태만 보여 주고 아무것도 안 한다 (12-04).
         사람 탭에서는 localStorage 도 건드리지 않는다: qtybAfOn 을 먼저 써 버리면 자동 탭의 «껐다 켬» 판정이 깨진다. */
      if (!autoTab()) {
        if (dot) dot.textContent = s.on === '0' ? ''
          : (beatAge() < BEAT_OLD ? '🤖 자동 발주는 다른 탭에서 돕니다 — 이 탭은 편히 쓰세요'
                                  : '🤖⛔ 자동 발주 켜짐인데 도는 탭이 없습니다 — 아래 [🤖 이 탭에서 돌리기]');
        afTabPaint();
        return;
      }
      afBeat();
      var wasOn = localStorage.getItem('qtybAfOn');
      if (s.on === '0') { localStorage.setItem('qtybAfOn', '0'); if (dot) dot.textContent = ''; return; }
      /* 🌙 2027-01-01 홍팀장 «업무 시간 외에 들어오는 주문은 수량 잡아 놓게» — 'night' = 업무 시간(평일 09:30~16:00, 공휴일 빼고)엔 쉬고,
         그 밖엔 밤 판(대조 + 잡기·대기만)만. 업무 시간엔 qtybAfOn 을 '0' 으로 둬서 16시가 되면 «켜짐» 판이 한 번 바로 돈다. */
      AF.nightOnly = s.on === 'night';
      if (AF.nightOnly && s.work) { localStorage.setItem('qtybAfOn', '0'); if (dot) dot.textContent = '🌙 업무 시간 외에만 — 지금은 쉼(16시 뒤·주말·공휴일에 수량만 잡음)'; return; }
      /* 🙋 ② 사람이 수량 웹을 쓰는 동안은 한 턴 쉰다 (12-04 홍팀장 「중간에 수량 확인해야 하는데 그럴 때마다 끌 수도 없고」).
         qtybAfOn 은 여기서 쓰지 않는다 — 쉬는 사이에 «껐다 켬» 신호가 사라지면 켜도 안 도는 것처럼 보인다.
         이미 돌고 있는 판은 끊지 않는다(중간에 끊는 쪽이 더 위험하다) — 시작만 미룬다. */
      /* ⚡ 껐다 켜면 바로 한 판 / ⏰ 마감(10·12·14·16시) 10분 전엔 무조건 한 판 (12-03 홍팀장).
         서버가 켜는 순간·:50 에 취합(보내기)을 하고, 여기선 새 주문이 없어도 당일에 남은 줄까지 한 판 돈다.
         ⏰ 16시(전체 마감)는 15:55 에 (12-08 홍팀장 「4시에 딱 걸쳐 하면 문제 — 3시 55분에 마감 발주」). */
      var k = afKst(), hh = k.getUTCHours(), mm = k.getUTCMinutes();
      /* ⏰ 12-14 홍팀장 «마감 10분 전에는 알려줘야 된다» — 서버가 :50 에 남은 발주를 폰으로 알리니, 그 전(:46)에 한 판을 먼저 돈다. 16시 마감은 :55 에 한 번 더 */
      var dlAt = 46;
      var dlKey = ([9, 11, 13, 15].indexOf(hh) >= 0 && mm >= 46) ? k.toISOString().slice(0, 10) + '-' + hh + (hh === 15 && mm >= 55 ? 'b' : '') : '';
      /* ⏰ 12-14 홍팀장 «마감 30분 전에는 꼭 재고 없음·당일 전체적으로 마감 임박 상품 있는지 봐야 된다» — 서버가 :30 에 남은 것을 폰으로 알리니
         그 직전(:26)에 재고 없음 다시 보기까지 넣어 한 판을 꼭 돈다. 10시 마감은 09:30 아침 첫 판이 그 몫이다. */
      var hfKey = (!afNightNow() && [11, 13, 15].indexOf(hh) >= 0 && mm >= 26 && mm < 46) ? k.toISOString().slice(0, 10) + '-' + hh : '';
      var half = !!hfKey && localStorage.getItem('qtybAfHf') !== hfKey;
      var turnedOn = wasOn === '0';
      var deadline = dlKey && localStorage.getItem('qtybAfDl') !== dlKey && mm >= dlAt;
      /* 🙋 사람이 패널 버튼을 누른 지 3분 안이면 쉰다. 단 마감 판은 사람 작업이 끝나기만(마지막 버튼 1분) 기다리고 돈다 (12-08). */
      var hAge = humanAge();
      if (hAge < HUMAN_QUIET && !((deadline || half) && hAge >= 60000)) {
        if (dot) dot.textContent = '🤖 사람 작업 중 — 자동은 쉬는 중 (' + Math.ceil((((deadline || half) ? 60000 : HUMAN_QUIET) - hAge) / 1000) + '초 뒤 재개)';
        return;
      }
      localStorage.setItem('qtybAfOn', '1');
      var seen = localStorage.getItem('qtybAfSent') || '';
      var cut = localStorage.getItem('qtybAfRunning');            // 지난 판이 페이지 이동으로 끊겼으면 다시
      /* ⛔ 막혀 있어도 멈추지 않는다 (12-03 홍팀장 「10분 뒤에는 어떻게 할라고」) — 10분마다 다시 시도,
         사람이 당일·발주 웹을 고치면 저절로 이어진다. 폰 알림은 서버가 같은 사유면 한 번만. */
      var lastTry = +localStorage.getItem('qtybAfTry') || 0;
      var fresh = s.sent && s.sent !== seen;
      var retry = s.hold && Date.now() - lastTry >= 10 * 60000;
      /* ✍️ 수동 발주 = 대신 발주 [📤 발주 넣고 당일 시트로 바로 보내기]를 누르면 서버가 AUTOFLOW_KICK 을 찍는다 → 바로 한 판(대조로 재고 파악부터 F4까지)
         (12-03 홍팀장 「수동은 받을 때 재고를 안 보고 바로 시트로 가니 그 버튼이 재고 파악부터 F4까지 하게」) */
      var kick = s.kick && s.kick !== (localStorage.getItem('qtybAfKick') || '');
      var night = afNightNow();
      var noneDue = !night && afNoneDue();                           // 📦 재고 없음 30분마다 (12-08) — 밤엔 안 함
      /* 🌙 밤: 못 채운 줄이 남아 있으면 수량이 바뀌는 순간(2분 간격) 또는 10분마다 다시 잡으러 간다 */
      var shortN = +localStorage.getItem('qtybAfShort') || 0;
      var sinceTry = Date.now() - lastTry;
      var nightDue = night && shortN > 0 && ((+window.__QTYB_STOCKMOVE || 0) > lastTry && sinceTry >= 2 * 60000 || sinceTry >= 10 * 60000);
      /* ☀️ 밤 판 뒤 첫 낮 판(평일 09:30) — 밤새 당일에 잡아 둔 줄을 그날 날짜로 등록·이동 */
      var dayStart = !night && localStorage.getItem('qtybAfLastMode') === 'night';
      var later = !night && localStorage.getItem('qtybAfLater') === '1';   // 🔒 12-16 지난 판 대조 뒤에 들어와 남겨 둔 줄
      if (fresh || cut || retry || turnedOn || deadline || half || kick || noneDue || nightDue || dayStart || later) {
        if (half) { localStorage.setItem('qtybAfHf', hfKey); localStorage.setItem('qtybAfNone', '0'); }   // 이 판에 재고 없음 다시 보기를 꼭 넣는다
        if (s.sent) localStorage.setItem('qtybAfSent', s.sent);
        if (s.kick) localStorage.setItem('qtybAfKick', s.kick);
        if (dlKey) localStorage.setItem('qtybAfDl', dlKey);            // :50 이후 한 판 돌았으면 마감 몫은 끝
        localStorage.setItem('qtybAfRunning', '1');
        localStorage.setItem('qtybAfTry', String(Date.now()));
        afRun(fresh ? '새 주문' : kick ? '수동 발주 바로 보내기' : cut ? '끊긴 판 다시' : turnedOn ? '켜짐' : deadline ? '마감 10분 전' : half ? '마감 30분 전' : retry ? '막힌 판 다시' : dayStart ? '아침 첫 판' : nightDue ? '🌙 수량 다시 보기' : later ? '남겨 둔 새 주문' : '재고 없음 30분');
      } else if (dot) dot.textContent = s.hold ?('🤖⛔ 막힘 ' + String(s.hold.at).slice(11, 16) + ' ' + s.hold.step + ' — 10분마다 다시 시도') : '🤖 켜짐 · 대기';
    }).catch(function () {});
  }
  /* 📌 상시 잡기 (2026-12-16 홍팀장 「재고 뜨면 잡는 상품으로 인식해주고 비서에도 · 나한테 알림으로」)
     목록은 비서 [↩️ 업체 회신할 것] → 서버. 🤖 자동 탭 한 곳에서만 1초마다 보고(밤 1분), 재고가 뜨면 목표까지 잡는다.
     · 시작은 그날 마감 뒤(서버 from) — 마감 전 것은 stdget 이 안 준다.
     · 못 잡는 동안(잠김·다 나감)은 마감 뒤 한 번, 다음 날 아침 한 번 대기를 건다. 증량요청은 안 보낸다.
     · 우리 칸이 늘어난 만큼(직접 잡음·대기로 받음·손으로 잡음) 세어 서버에 알린다 → 폰 알림·비서. 목표를 채우면 멈춘다.
     · 사람이 일부러 줄인 수량은 다시 안 채운다(세어 둔 got 은 안 줄인다).
     · 당일 상품도 17시 뒤에 열려 있으면 내일 몫이니 바로 잡는다(12-16 홍팀장 «5시 이후에 열리면 내일 나온다는 거니까 그냥 잡아»). 16시대만 대기 — 끝난 판 잔여를 잡지 않게.
     · 📌 수동 잡기(qtybWatch)와 섞지 않는다 — 그건 여러 탭이 이어받아 알림이 두 번 간다. */
  var STD = { list: [], busy: false, last: 0, scan: 0, sending: false, mem: {} };
  try { STD.mem = JSON.parse(localStorage.getItem('qtybStd') || '{}') || {}; } catch (e) {}
  function stdSave() { try { localStorage.setItem('qtybStd', JSON.stringify(STD.mem)); } catch (e) {} }
  function stdWant(qty, got, f) { return Math.max(0, Math.min(qty - got, qty - Math.max(0, f.mine - f.used))); }
  function stdSlot(h) { return new Date(Date.now() + 17 * 3600000).toISOString().slice(0, 10) + (h >= 6 && h < 16 ? 'd' : 'n'); }   // 16시에 다음 날로 넘어간다
  function stdGrpPend(g) { return STD.list.reduce(function (a, y) { return a + (y.grp === g ? ((STD.mem[y.id] || {}).pend || 0) : 0); }, 0); }
  function stdLoad() {
    if (!autoTab()) { STD.list = []; return; }
    afApi('stdget').then(function (j) {
      if (!j || !j.ok) return;
      STD.list = (j.list || []).map(function (x) { return { id: x.id, key: nk(x.n), name: x.n, qty: +x.qty, got: +x.got, grp: x.grp || '' }; });
      stdSend();
    }).catch(function () {});
  }
  function stdSend() {                                   // 못 보낸 것은 적어 두고 1분마다 다시 보낸다
    if (STD.sending) return;
    var id = Object.keys(STD.mem).filter(function (k) { return STD.mem[k].pend > 0; })[0]; if (!id) return;
    var m = STD.mem[id];
    if (!m.rid) { m.rid = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); m.sendN = m.pend; stdSave(); }
    STD.sending = true;
    var n = m.sendN, ok = false;
    afApi('stdgot', { id: id, add: n, rid: m.rid }).then(function (j) {
      if (!j || !j.ok) throw new Error((j && j.error) || '응답 없음');
      m.pend = Math.max(0, m.pend - n); m.rid = ''; m.sendN = 0; stdSave(); ok = true;
      var me = STD.list.filter(function (x) { return x.id === id; })[0];
      STD.list.forEach(function (x) { if (x.id === id && !x.grp) x.got = +j.got; else if (me && me.grp && x.grp === me.grp) x.got += n; });   // 🧺 묶음은 got 이 묶음 합
    }).catch(function (e) { afSay('📌 상시 잡기 알림 못 보냄 — 1분 뒤 다시 (' + (e.message || e) + ')'); })
      .then(function () { STD.sending = false; if (ok) stdSend(); });
  }
  function stdOne(x) {
    var row = IDX && IDX[x.key]; if (!row) return Promise.resolve();
    if (!row.co) {
      var c = ''; Object.keys(IDX).some(function (k) { c = IDX[k].co || ''; return !!c; });
      if (!c) return Promise.resolve();
      row = Object.assign({}, row, { co: c });
    }
    var tab = whTab(row), h = kstHour(), m = STD.mem[x.id] || (STD.mem[x.id] = { pend: 0 });
    var off = row.kind === '당일' && h === 16, slot = stdSlot(h);   // off = 오늘 판이 막 끝난 16시대(대기만)
    return freshRow(row).then(function (f) {
      if (m.lm == null) { m.lm = f.mine; stdSave(); }                                  // 처음 본 값 = 기준선
      if (f.mine > m.lm) { m.pend += f.mine - m.lm; afSay('📌 ' + x.name + ' +' + (f.mine - m.lm) + '개'); }
      if (f.mine !== m.lm) { m.lm = f.mine; stdSave(); stdSend(); }
      var used = x.got + (x.grp ? stdGrpPend(x.grp) : (m.pend || 0));               // 🧺 묶음 = 같은 grp 의 못 보낸 것까지 합쳐 센다
      var need = off ? Math.max(0, x.qty - used) : stdWant(x.qty, used, f);
      /* 🧺 묶음 대기 (12-28 홍팀장 «6종류에 내가 필요한 수량만큼 다 걸고 구해지는 대로 수량 줄이라고»)
           상품마다 대기 = 묶음 남은 수. 어디서든 구해지면(잡음·대기로 받음) 남은 수가 줄고, 나머지 상품 대기도 그만큼 내린다. 다 채우면 대기 전부 무름.
           줄이기는 30초에 한 번만(수량 웹이 안 받아 주면 1초마다 두드리지 않게). */
      if (x.grp && f.wait > need && Date.now() - (m.wr || 0) > 30000) {
        m.wr = Date.now(); stdSave();
        var was = f.wait;
        return (need > 0 ? qpost({ do: 'wait', tab: tab, nkey: row.key, co: row.co, qty: need }) : unN('unwait', f.waitList, f.wait))
          .then(function () { afSay('🧺 ' + x.name + ' 대기 ' + was + ' → ' + need + ' (묶음 남은 수)'); });
      }
      if (!need) return;
      var add = f.open && !off ? Math.min(need, f.left) : 0;
      if (add > 0)
        return qpost({ do: 'set', tab: tab, nkey: row.key, co: row.co, val: f.mine + add, name: row.name, how: 'pop' }).then(function () {
          m.lm = f.mine + add; m.pend = (m.pend || 0) + add; stdSave(); stdSend();
          afSay('📌 ' + hhmm() + ' ' + x.name + ' 상시 잡기 ' + f.mine + ' → ' + (f.mine + add));
          try { if (window.Notification && Notification.permission === 'granted') new Notification('📌 수량 잡았습니다', { body: x.name + ' ' + (f.mine + add) + '개', tag: 'qtyb-std-' + x.id }); } catch (e) {}
          var un = Math.min(add, f.wait);                                              // 두 번 받지 않게 그만큼 대기를 무른다
          if (un > 0) return unN('unwait', f.waitList, un);
        });
      /* ♾ qty 500(비서 최대값) = «나오는 거 다 잡기» (12-28 홍팀장 소머리 반두 «그냥 나오는거 다 잡아 매일») — 잔여 뜨면 전부 잡고, 대기는 안 건다 */
      if (x.qty >= 500) return;
      if (m.fb !== slot && f.wait < need) {                                           // 묶음도 상품마다 남은 수만큼 건다(넘치는 건 위에서 내린다)
        m.fb = slot; stdSave();
        return qpost({ do: 'wait', tab: tab, nkey: row.key, co: row.co, qty: need })
          .then(function () { afSay('📌 ' + x.name + ' 대기 ' + f.wait + ' → ' + need); });
      }
    });
  }
  function stdTick() {
    if (STD.busy || !STD.list.length || !autoTab()) return;
    var h = kstHour(), gap = (h >= FAST_DAY_H[0] && h < FAST_DAY_H[1]) ? 1000 : FAST_NIGHT_MS;
    if (Date.now() - STD.last < gap - 50) return;
    STD.busy = true; STD.last = Date.now();
    var p = Promise.resolve();
    if (Date.now() - STD.scan > 60000) {                 // 1분마다 그 창고만 다시 읽는다 — 판이 바뀌어 안 보이면 전부
      STD.scan = Date.now();
      var tabs = {}, lost = !haveIdx();
      STD.list.forEach(function (x) { var r = IDX && IDX[x.key]; if (r) tabs[whTab(r)] = 1; else lost = true; });
      var seen = {};
      p = lost ? scanAll() : Object.keys(tabs).reduce(function (q, t) {
        return q.then(function () { return fetchSec(t); }).then(function (rows) { rows.forEach(function (r) { IDX[r.key] = r; WHMAP[r.key] = t; seen[r.key] = 1; }); });
      }, p).then(function () { if (STD.list.some(function (x) { return !seen[x.key]; })) { SCAN_CACHE = {}; return scanAll(); } });
    }
    p.then(function () {
      return STD.list.reduce(function (q, x) {
        return q.then(function () { return stdOne(x); }).catch(function (e) { try { console.debug('[qtyb] 상시 잡기', x.name, e && e.message || e); } catch (_) {} });
      }, Promise.resolve());
    }).catch(function () {}).then(function () { STD.busy = false; });
  }
  if (window.__QTYB_STD) window.__QTYB_STD.forEach(clearInterval);
  window.__QTYB_STD = [setInterval(stdLoad, 60 * 1000), setInterval(stdTick, 500)];
  setTimeout(stdLoad, 9000);

  if (window.__QTYB_AF) clearInterval(window.__QTYB_AF);
  window.__QTYB_AF = setInterval(afTick, 60 * 1000);
  setTimeout(afTick, 8000);

  window.__QTYB = {
    open: function () { if (!el(PANEL_ID)) build(); },
    scanAll: scanAll, scanHere: scanHere, judge: judge, nk: nk,
    idx: function () { return IDX; },
    stockPush: stockPush, stockRows: stockRows,
    auto: function (why) { return afRun(why || '손으로'); }, autoLog: function () { return AF.log.slice(); }, alarmTest: function () { afAlarm('🔔 알림 시험', '막히면 이렇게 뜹니다 — [확인]을 누르면 사라집니다'); },
    autoWk: afWk                                   // 시험용: 발주 웹 틀만 (mode '1' 이 아니면 F3 까지만)
  };
  /* 🧾 업체DB(계산서) → Supabase BIZ_DB (2026-11-10 홍팀장 「업체명 넣으면 사업자번호 나오게」).
     외부유통 현황(mastercco-ext)이 같은 사이트라 그 로그인 토큰(rk_token)으로 읽힌다. 6시간에 한 번, 조용히.
     거래명세서.html 이 업체명으로 사업자번호를 찾을 때 쓴다(Edge bizget). 실패해도 패널엔 아무 영향 없다. */
  function bizSync() {
    try {
      var tok = localStorage.getItem('rk_token'); if (!tok) return;
      var last = +localStorage.getItem('qtyb_biz_at') || 0; if (Date.now() - last < 6 * 3600000) return;
      localStorage.setItem('qtyb_biz_at', String(Date.now()));
      fetch('/mastercco-ext/api/public/index.php?r=' + encodeURIComponent('/tax-db'), { headers: { Authorization: 'Bearer ' + tok } })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          var items = (j && j.data && j.data.items) || [];
          var rows = items.filter(function (x) { return String(x.is_active) !== '0'; }).map(function (x) {
            return { n: x.company_name, a: x.company_abbr_name, b: x.business_name, no: x.business_number, ceo: x.ceo_name,
                     addr: x.biz_addr, type: x.biz_type, item: x.biz_item, mail: x.tax_email };
          });
          if (rows.length < 50) { localStorage.removeItem('qtyb_biz_at'); return; }
          return fetch('https://yzttmdrlujgstfjsbser.supabase.co/functions/v1/api', { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ action: 'bizput', key: 'mc-zq3px7mypqwbfs3cfkjg', rows: rows }) });
        })
        .catch(function () { localStorage.removeItem('qtyb_biz_at'); });
    } catch (e) {}
  }
  /* 📄 행복한밥상 거래명세서 자동 (2026-12-02 홍팀장 «4시 마감하고 30분에 체크해서 명세서 무조건 만들어놔»).
     서울 16:30~23:00 에 10분마다 보드 정산달력 그날 주문 줄(상품 x 수량 · 금액)을 읽어 Edge gmsput 으로 보낸다.
     주문 없으면 안 보냄. 바뀐 게 없으면 서버가 «same» 으로 넘긴다(사람이 고친 건 서버가 따로 둬서 안 덮인다). 거래명세서.html 이 읽는다. */
  var GMS_BUYERS = [{ id: 3503, name: '행복한밥상' }];
  function gmsSync() {
    try {
      var tok = localStorage.getItem('rk_token'); if (!tok) return;
      var k = new Date(Date.now() + 9 * 3600000), hm = k.getUTCHours() * 100 + k.getUTCMinutes();
      if (hm < 1630 || hm >= 2300) return;
      var ymd = k.toISOString().slice(0, 10).replace(/-/g, '');
      GMS_BUYERS.forEach(function (b) {
        fetch('/mastercco-ext/api/public/index.php?r=' + encodeURIComponent('/clients/' + b.id + '/settlement-calendar/day') + '&date=' + ymd,
          { headers: { Authorization: 'Bearer ' + tok } })
          .then(function (r) { return r.json(); })
          .then(function (j) {
            var items = (j && j.data && j.data.items) || [];
            var lines = items.map(function (x) { return { n: String(x.ord_nm || '').trim(), amt: +x.amt || 0, trk: String(x.trk_no || '') }; }).filter(function (x) { return x.n; });
            if (!lines.length) return;
            var sig = ymd + '|' + JSON.stringify(lines);
            if (localStorage.getItem('qtyb_gms_' + b.id) === sig) return;
            return fetch('https://yzttmdrlujgstfjsbser.supabase.co/functions/v1/api', { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
              body: JSON.stringify({ action: 'gmsput', key: 'mc-zq3px7mypqwbfs3cfkjg', buyer: b.name, date: ymd, lines: lines }) })
              .then(function (r) { return r.json(); })
              .then(function (o) { if (o && o.ok) localStorage.setItem('qtyb_gms_' + b.id, sig); });
          })
          .catch(function () {});
      });
    } catch (e) {}
  }
  build();
  bizSync();
  gmsSync(); setInterval(gmsSync, 10 * 60000);
  stockTimer();
  dedupTimer();
})();
