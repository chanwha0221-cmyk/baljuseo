/* ══════════════════════════════════════════════════════════════════
   🧾 발주 (카탈로그 부착) — 1단계: 화면 · 검증 · 우리 양식 변환까지
   ──────────────────────────────────────────────────────────────────
   왜 만드나 (사장님 2026-08-20):
     지금까지는 업체가 발주 게시판에 자유롭게 적어 보내면 우리가 고쳐서 발주했다.
     그 과정에서 "저쪽이 요청한 게 아닌데 다르게 해석"되는 일이 생겼고, 되묻는 왕복이 붙었다.
     → 앞으로는 **우리 양식에 완벽히 맞을 때까지 업체가 고쳐서 내는** 구조로 간다.
        틀린 발주는 아예 제출이 안 된다. 편리함은 부수효과고, 목적은 해석의 여지를 없애는 것.

   설계 원칙 (건드리기 전에 읽을 것):
     1. 🔴 상품명은 추측해서 붙이지 않는다. 공백 제거·소문자 후 **완전일치**만 통과.
        비슷한 건 후보로 보여주되 **자동 선택 금지** — 업체가 직접 고르기 전엔 그 행은 계속 빨간색.
        후보엔 **단가와 사진**을 같이 띄운다. 이름만 보여주면 "이건가보다" 하고 그냥 누른다(사장님).
     2. 창고명은 나가는 칸에선 **빈칸**이다(리모컨에서 확인 — 사장님 2026-08-20).
        ⚠️ 그래도 칸 자체는 남긴다. 칸을 빼면 뒤 컬럼이 전부 한 칸씩 밀린다(청년수산 10칸 사고).
        내부적으로는 창고를 계속 쓴다 — 합포장은 같은 창고끼리만 되고, 마감시간도 창고별이라서.
     3. 9칸/10칸 판정: 업체명 칸이 **공란이면 9칸**, 적혀 있으면 **10칸**.
        10칸 순서 = [정산업체명(로그인 계정)] [송장업체명(업체가 적은 것)] … (사장님 2026-08-20 정정)
        예) 마우셀(사업자·정산) / 청년수산(그 채널명·송장).
     4. 합포장 병합은 **주소가 확실히 같을 때만**. 애매하면 합치지 않고 화면에 알린다.
        잘못 합치는 것이 안 합치는 것보다 나쁘다.
     5. 이 파일은 화면·검증·변환까지만 한다. **시트에 쓰지 않는다**(업체정보 저장 제외).
        발주 제출·내역 조회는 2단계에서 Apps Script 웹앱이 맡는다 — 정적 페이지에 열쇠를 둔 채
        남의 발주를 다루면 안 되기 때문(발주엔 받는분 성함·주소·연락처가 들어간다).

   이 파일이 쓰는 카탈로그 전역: ALL, MEDIA, HAP, LINKS, ME, DOGU_ID, ACC_TAB,
                                 pkey, esc, won, toast, subHead, thumbUrl, getAccessToken
   ══════════════════════════════════════════════════════════════════ */
(function(){
'use strict';

const NS = window.ORDER_NS || '';           // localStorage 접두어 (테스트본 = 'TEST_')
const DK = NS + 'order_draft_v1';
const TEL_HELP = '010-2455-4156 홍찬화 팀장';

// 웹앱(Apps Script)이 붙어 있는지 — 발주 제출·내역은 웹앱이 있어야 열린다.
// api·API는 catalog 쪽에 선언돼 있다(같은 문서의 다른 script 태그라 그대로 보인다).
const hasApi = () => { try{ return !!API && !!(ME && ME.token); }catch(e){ return false; } };

const FIELDS = ['biz','name','qty','rcv','addr','tel','msg'];
const HEADS  = ['업체명','상품명','수량','받는분 성함','받는분 주소','받는분 연락처','배송메시지'];

let ROWS = [];        // {biz,name,qty,rcv,addr,tel,msg}
let OPEN = -1;        // 후보 목록을 펼친 행 index
/* 📦 합포장은 묻고 묶는다 (2026-12-11 홍팀장 「합포장 할 거냐 물어보는 것도 없고 왜 니 맘대로 합포장 하냐 — 전 업체 묻게 바꿔」,
   대상수산 O261211-050 최병윤 홍합+생굴). 기본 = 줄마다 따로. [발주 넣기] 때 같은 분·같은 창고 여러 줄이면 confirm 으로 묻고,
   [확인]일 때만 이 값을 잠깐 true 로 두고 buildOut 을 다시 돌린다. */
let HAP_YES = false;
let TELROWS = false;  // 📮 표에 업체번호(otel)가 들어온 적 있으면 업체명 칸 밑에 ☎ 업체번호 칸을 보인다 (12-28)

/* 👥 대신 발주 (마스터 전용, 홍팀장 2026-08-21)
   "아직도 카톡이나 엑셀 파일로 발주 주는 업체들이 있다. 파일 바로 넣어서 발주하고,
    우리가 바로 확인하니 당일로 넘기기가 바로 되면 된다."
   → 마스터 화면에선 **어느 업체 발주인지 먼저 고르고** 나머지는 업체용 화면과 똑같이 쓴다.
   🔴 업체를 고르는 이유: 정산업체명·주문처 주소·연락처가 그 업체 것으로 박혀야 한다.
      안 고르면 마스터 계정 이름이 그대로 발주서에 나간다(그래서 예전엔 이 화면을 막아뒀다). */
const FK = NS + 'order_for_v1';
let FOR = null;                 // {id,name,addr,phone} — 지금 대신 넣어주는 업체
let CLIENTS = null;             // 계정 시트 업체 목록 (마스터만 받아온다)
const amMaster = () => !!(typeof ME !== 'undefined' && ME && ME.master);
/* 🔒 브라우저에 남아 있던 옛 값도 들어올 때 한 번 걸러낸다 (홍팀장 2026-09-04) —
   식봄 주소가 계속 따라 나온 게 여기 남아 있던 값 때문이다. */
function loadFor(){ try{ const j = JSON.parse(localStorage.getItem(FK) || 'null'); if(j && j.name){ j.addr = outAddr(j.name, j.addr); FOR = j; } }catch(e){} }
function saveFor(){ try{ FOR ? localStorage.setItem(FK, JSON.stringify(FOR)) : localStorage.removeItem(FK); }catch(e){} }

// ── 작은 도구들 ──────────────────────────────────────────────────
const S = v => String(v == null ? '' : v).trim();
const D = v => S(v).replace(/[^0-9]/g, '');
function blank(){ return {biz:'',name:'',qty:'',rcv:'',addr:'',tel:'',msg:'',otel:''}; }
function loadDraft(){
  try{ const j = JSON.parse(localStorage.getItem(DK) || '[]'); if(Array.isArray(j)&&j.length) return j.map(r=>Object.assign(blank(), r)); }catch(e){}
  return [];
}
function saveDraft(){ try{ localStorage.setItem(DK, JSON.stringify(ROWS)); }catch(e){} }

/* 연락처는 우리가 하이픈을 넣어 정리해서 발주서에 넣는다 (사장님 2026-08-20).
   발주서 변환기(vendor/index.html)의 formatPhone과 같은 규칙.
   ⚠️ 정리할 수 없는 번호는 null을 돌려준다 — 그런 번호는 업체가 고쳐야 하므로 그 행을 막는다.
   0504 안심번호(12자리)는 하이픈이 빠지면 발주가 통째로 새는 사고가 있었어서 반드시 포함. */
function fmtTel(raw){
  let n = D(raw);
  if(!n) return null;
  /* 🌏 국제번호 «+82 010 9623 0242» (홍팀장 2026-11-25 테무 발주서). 82 로 시작하는 12~13자리는 국내번호에 없다 → 82 떼고 0 붙인다. 번호 함수 4벌 같이(fp×3·formatPhone). */
  if(/^82\d{10,11}$/.test(n)){ n = n.slice(2); if(n[0] !== '0') n = '0' + n; }
  /* 🔢 앞자리 0 살리기 — 엑셀이 하이픈 없는 번호를 **숫자로 먹어서** 앞의 0을 떨어뜨린다.
     `01058468751` → `1058468751` 로 들어오는 일이 실제로 흔하다(사장님 2026-08-20).
     0으로 시작하지 않는 9~11자리는 0이 떨어진 것으로 보고 되붙인다.
     ⚠️ 8자리 대표번호(1588-1588 등)는 원래 0이 없으므로 건드리지 않는다. */
  if(n[0] !== '0' && n.length >= 9 && n.length <= 11) n = '0' + n;
  if(n.length === 12 && n.slice(0,3) === '050') return n.slice(0,4) + '-' + n.slice(4,8) + '-' + n.slice(8);
  /* 050 안심·평생번호는 국번이 네 자리(0505·0507)다 — 11자리면 4-3-4로 끊는다 (홍팀장 2026-09-01).
     아래 일반 11자리 규칙(3-4-4)에 걸리면 0505-123-4567 이 050-5123-4567 로 나간다. */
  if(n.length === 11 && n.slice(0,3) === '050') return n.slice(0,4) + '-' + n.slice(4,7) + '-' + n.slice(7);
  if(n.length === 11 && n[0] === '0') return n.slice(0,3) + '-' + n.slice(3,7) + '-' + n.slice(7);
  if(n.length === 10 && n.slice(0,2) === '02') return n.slice(0,2) + '-' + n.slice(2,6) + '-' + n.slice(6);
  // 🔴 010은 반드시 11자리다. 10자리 010은 한 자리 빠진 오타이므로 통과시키지 않는다
  //    (통과시키면 010-245-5415 같은 그럴듯한 번호가 되어 그대로 발주로 나간다).
  if(n.length === 10 && n.slice(0,3) === '010') return null;
  if(n.length === 10 && n[0] === '0') return n.slice(0,3) + '-' + n.slice(3,6) + '-' + n.slice(6);
  if(n.length === 9 && n.slice(0,2) === '02') return n.slice(0,2) + '-' + n.slice(2,5) + '-' + n.slice(5);
  if(n.length === 8 && n[0] === '1') return n.slice(0,4) + '-' + n.slice(4);
  return null;
}

// 주소 비교용 열쇠 — 공백·쉼표·하이픈만 지운다.
// ⚠️ '동/호/번지'까지 지우면 서로 다른 집을 같은 집으로 볼 수 있다. 합포장을 잘못 묶는 것이
//    안 묶는 것보다 나쁘므로, 여기선 일부러 보수적으로만 정규화한다.
const addrKey = s => S(s).replace(/[\s,\-()]/g, '');
/* 🏠 주소의 '/' → 한 칸 띄어쓰기 (홍팀장 2026-09-02 규칙, 업체 발주에도 적용 2026-09-14).
   「청암로 161 305/1303」 — 변환기(convert-core addrSlash)에만 있어서 업체가 직접 넣은 발주는 슬래시가 그대로 나갔다. */
const addrNoSlash = s => S(s).replace(/\s*\/\s*/g, ' ').replace(/ {2,}/g, ' ').trim();

/* 🔒 "이 업체는 주소를 안 쓴다"는 우리와 업체 사이의 약속이다 — 발주서를 만드는 쪽이 이걸 이긴다.
   거래처 표(CC — convert-core.js / data/clients.js)에 `address:""` 로 박아둔 업체는
   **어디에 무슨 주소가 저장돼 있든**(계정 시트·출고지 명부·이 브라우저에 남은 값) 발주서에 출고지 주소를 싣지 않는다.
   2026-09-04 식봄 발주에 우리 회사 출고지 주소가 실려 나간 사고 — 변환기만 이 규칙을 보고
   발주 화면은 안 봐서, 위에서 "안 씀"이라고 해놓고 아래에서 비슷한 주소를 채워 넣었다.
   규칙이 한 곳에만 있으면 규칙이 아니다. CC 는 convert-core.js 가 먼저 실리면서 들어온다. */
/* ⚠️ CC 는 convert-core.js 의 IIFE 안에 있어 전역으로는 안 보인다 — `window.CONVERT.CC` 로만 나온다.
   (전역 CC 로 찾으면 규칙이 조용히 통째로 꺼진다. 2026-09-04 이 함정에 한 번 빠졌다.) */
let CCIDX = null;
function ccTable(){
  try{
    if(window.CONVERT && window.CONVERT.CC) return window.CONVERT.CC;
    if(typeof CC !== 'undefined' && CC) return CC;      // 변환기 없이 clients.js 만 실린 화면용
  }catch(e){}
  return null;
}
function ccOf(name){
  const k = pkey(name);
  if(!k) return null;
  const t = ccTable();
  if(!t) return null;                                    // 표가 아직 없으면 캐시도 만들지 않는다
  if(!CCIDX){ CCIDX = new Map(); Object.keys(t).forEach(n => CCIDX.set(pkey(n), t[n])); }
  return CCIDX.get(k) || null;
}
// address 키가 **있는데 값이 비어 있으면** = 주소를 안 쓰기로 한 업체 (키가 아예 없는 건 '정한 적 없음')
function noAddrClient(name){
  const c = ccOf(name);
  return !!(c && Object.prototype.hasOwnProperty.call(c, 'address') && !S(c.address));
}
// 발주서에 실을 출고지 주소 — 규칙이 먼저다. 규칙이 없을 때만 저장해둔 값을 쓴다.
function outAddr(name, addr){ return noAddrClient(name) ? '' : S(addr); }

/* 📦 합포장 안 되는 상품 — 서버(app_config NO_HAP)에 남는다 (홍팀장 2026-08-28).
   지정은 마스터만, 적용은 모두에게. 업체가 직접 넣어도 나뉘어야 창고가 그대로 보낸다. */
let NOHAP = new Set();
const isNoHap = n => NOHAP.has(pkey(n));
async function loadNoHap(){
  try{
    if(!(typeof ME !== 'undefined' && ME && ME.token)) return;
    const j = await api('nohap', {token: ME.token});
    NOHAP = new Set((j.rows || []).map(r => pkey(r.name)));
  }catch(e){ /* 못 받으면 예전대로 합쳐 나간다 — 모르면서 나누는 것보다 낫다 */ }
}
window.loadNoHap = loadNoHap;

/* 📑 업체별 발주서 읽는 법 — 서버(vendor_rules)에 남는다 (홍팀장 2026-09-02).
   "지금까지는 다 휘발 됐었는데 이거 supabase에 저장해서 아크미는 이 규칙을 계속 쓸 수 있게."
   업체마다 칸 이름과 수량 표기가 다르다. 그 차이를 코드가 아니라 데이터로 들고 있는다.
   ⚠️ 여기 담기는 것은 **그 업체 발주서를 읽는 법**뿐이다. 홍어 삭힘정도·옵션 배수 같은
      상품 규칙은 어느 업체가 넣든 같으므로 아래 「전체 규칙」에 둔다. */
let VRULES = [];
async function loadVRules(){
  try{
    if(!(typeof ME !== 'undefined' && ME && ME.token)) return;
    const j = await api('vrules', {token: ME.token});
    VRULES = (j.rows || []).filter(r => r.enabled !== false);
  }catch(e){ /* 못 받으면 규칙 없이 예전대로 읽는다 */ }
}
window.loadVRules = loadVRules;
/* ══ 🏷 업체별 상품명 별칭 — 한 번 고른 이름은 다음부터 저절로 붙는다 (홍팀장 2026-09-16) ══
   "지금 저 상품명으로 들어와서 수정해서 발주하면 앞으로 저 상품명은 저걸로 매칭되는 기능 있는거지?"
   업체가 자기 옵션명(두름 「반건조 갑 오징어 대 1미」)으로 보내면 매번 후보에서 골라야 했다.
   고른 그 선택을 서버(vendor_aliases)에 남기고, 다음에 같은 이름이 오면 그 상품으로 바로 붙인다.
   🔴 **배우는 건 사람이 후보를 고른 순간뿐이다.** 비슷하다고 코드가 스스로 만들지 않는다(§3-3 추측 매칭 금지).
   🔴 업체별로 따로다 — 같은 「대」가 업체마다 다른 상품이다.
   🔴 바꾼 것은 **반드시 화면에 적는다.** 조용히 다른 상품으로 바뀌는 것이 제일 나쁘다. */
let VALIAS = {};                 // pkey(업체가 보낸 이름) → 그때 고른 우리 상품명
let VALIAS_FOR = '';             // 지금 담긴 별칭이 누구 것인지 (마스터가 업체를 바꿔 고르면 다시 받는다)
let VALIAS_ROWS = [];            // 🏷 원문 그대로의 목록 — [🏷 상품명 매칭] 창이 보여주고 고치는 자료
function aliasWho(){
  const who = amMaster() ? (FOR || {}) : ((typeof ME !== 'undefined' && ME) ? ME : {});
  return S(who.id || '');
}
async function loadVAlias(){
  try{
    if(!(typeof ME !== 'undefined' && ME && ME.token)) return;
    const id = aliasWho();
    if(!id){ VALIAS = {}; VALIAS_ROWS = []; VALIAS_FOR = ''; return; }
    const j = await api('valias', { token: ME.token, accountId: amMaster() ? id : '' });
    const m = {};
    (j.rows || []).forEach(r => { const k = pkey(S(r.raw)); if(k) m[k] = S(r.name); });
    VALIAS = m; VALIAS_FOR = id;
    VALIAS_ROWS = (j.rows || []).map(r => ({raw: S(r.raw), name: S(r.name)})).filter(r => r.raw);
  }catch(e){ /* 못 받으면 예전대로 후보에서 고른다 — 발주는 막지 않는다 */ }
}
window.loadVAlias = loadVAlias;
function aliasReady(){ return !!VALIAS_FOR && VALIAS_FOR === aliasWho(); }
/* 📦 업체가 합포장을 상품명 한 칸에 적어 온 것 — 「A 2kg x 1 / B 2.5kg x 1」 (홍팀장 2026-11-16, 가족농수산).
   한 상품으로 읽으면 상품을 못 찾는다. 상품마다 한 줄로 풀어 넣고, 받는분·주소가 같으니 발주서에서 다시 합포장으로 묶인다.
   🔴 ` / `(앞뒤 띄어쓰기)로 나뉘고 **조각마다 끝에 x 수량**이 있을 때만 푼다 — 이름 속 「3/4」 같은 건 건드리지 않는다.
   수량 칸이 2 이상이면 조각 수량에 곱한다(같은 묶음을 그만큼). */
function splitHapRows(rows){
  const out = []; let n = 0;
  (rows || []).forEach(r => {
    const parts = S(r.name).split(/\s+\/\s+/);
    const its = parts.map(t => t.match(/^(.*?\S)\s*[xX×*]\s*(\d{1,3})\s*$/));
    if(parts.length < 2 || its.some(m => !m)){ out.push(r); return; }
    const mul = parseInt(D(r.qty), 10) > 1 ? parseInt(D(r.qty), 10) : 1;
    its.forEach(m => out.push(Object.assign({}, r, { name: S(m[1]), qty: String((parseInt(m[2], 10) || 1) * mul) })));
    n++;
  });
  return { rows: out, n };
}
/* 들어온 줄에 별칭을 입힌다. 바꾼 목록을 돌려줘서 화면에 그대로 적는다. */
function applyAlias(rows){
  const done = [];
  if(!aliasReady()) return done;
  (rows || []).forEach(r => {
    const raw = S(r.name); if(!raw) return;
    const hit = VALIAS[pkey(raw)];
    if(!hit || pkey(hit) === pkey(raw)) return;
    /* 🙈 숨긴 창고(HIDALL) 상품으로는 별칭이 저절로 붙지 않는다 (2026-10-01 대상수산 6만원 사고 —
       선물세트 시즌에 배운 「임금님 5~6미 전복 1k → …선물세트」 가 숨김 뒤 마스터 발주에서 되살아나 2kg 선물세트로 나갔다).
       숨긴 상품은 마스터가 이름을 직접 적었을 때만 잡힌다. */
    if(Array.isArray(window.HIDALL) && window.HIDALL.some(p => pkey(p.name) === pkey(hit))) return;
    // ⚖️ 원문 무게와 안 맞는 별칭은 안 붙인다 — 1k 원문이 2kg 상품으로 가는 일을 구조로 막는다(kgClash 참고)
    if(kgClash(raw, hit)) return;
    /* 🐟 삭힘정도·🦴 뼈머리는 업체가 적어 온 것을 살린다 — 후보를 손으로 고를 때와 같은 규칙 */
    r.name = withSobun(withBone(withAge(hit, needAge(hit) ? ageOf(raw) : ''), canBone(hit) && hasBone(raw)), needSobun(hit) && hasSobun(raw));
    r._raw = raw;                 // 원문을 들고 있는다 — 다시 고치면 이 이름의 별칭을 갱신해야 한다
    /* ⚖️ 원문 무게 ÷ 붙인 상품 규격 = 수량 (홍팀장 2026-09-17 — 「. 비만 바다 장어 2k」가 「비만 바다장어 1kg」 1개로 들어갔다).
       후보를 손으로 고를 때는 이 셈을 하는데 **별칭으로 저절로 붙는 길에는 없었다** — 별칭을 넣을수록 수량이 조용히 반이 된다.
       🔴 나눠 떨어질 때만 바꾼다. 규격이 안 적힌 상품(「…선물세트」)은 unit=0 이라 건드리지 않는다.
       예) 2k→1kg = 2개 / 2k→선물세트 2kg = 1개(같은 무게) / 7k→7kg = 1개. */
    let qmsg = '';
    const unit = kgOf(r.name), src = kgOf(raw);
    if(unit > 0 && src > unit){
      const n = Math.round(src / unit);
      if(n > 1 && Math.abs(src / unit - n) < 0.001){
        const base = parseInt(S(r.qty), 10);
        r.qty = String((base > 0 ? base : 1) * n);
        qmsg = ' (' + src + 'kg ÷ ' + unit + 'kg = x ' + r.qty + ')';
      }
    }
    /* 🔢 원문 끝 개수(「…야채풀세트 2세트」)를 별칭이 버리면 수량이 조용히 반이 된다 (2026-11-12 대상수산 김정웅 —
       2세트가 1개로 나갈 뻔했다, 홍팀장 「물어보기라도 했어야지」). 곱할지 말지는 사람이 고른다 — 그 줄을 막고 묻는다. */
    const cn = cntOf(raw);
    if(cn.n > 1 && cntOf(r.name).n !== cn.n){
      r._cnt = cn.n; r._cntU = cn.u;
      qmsg += ' ⚠️ 원문 ' + cn.n + cn.u + ' — 수량 확인 필요';
    }
    done.push(raw + ' → ' + r.name + qmsg);
  });
  return done;
}
/* 원문 이름 끝의 개수 — 「2세트」「3팩」「2개」 (「10개입」은 한 팩 안의 개수라 뺀다) */
function cntOf(s){
  const m = stripAge(stripBone(S(s))).match(/(\d{1,3})\s*(세트|SET|팩|박스|봉|통|마리|EA|개)(?!입)\s*$/i);
  return m ? { n: parseInt(m[1], 10) || 0, u: m[2] } : { n: 0, u: '' };
}
/* ⚖️ 원문 무게 vs 상품 규격이 어긋나나 (2026-10-01 대상수산 — 09-17에 이어 두 번째 「임금님 전복」 사고).
   둘 다 무게가 적혀 있는데 원문이 규격보다 작거나(1k → 2kg), 나눠 떨어지지 않으면(2k → 1.5kg) 어긋난 것이다.
   어긋난 별칭은 붙이지도(applyAlias) 배우지도(saveVAlias) 않는다 — 화면에서 사람이 직접 고르게 둔다. */
function kgClash(raw, name){
  const src = kgOf(raw), unit = kgOf(name);
  if(!(src > 0 && unit > 0)) return false;
  const n = Math.round(src / unit);
  return n < 1 || Math.abs(src / unit - n) > 0.001;
}
/* 후보를 고른 순간 그 선택을 남긴다 — 이것이 유일한 학습 경로다 */
function saveVAlias(raw, name){
  try{
    if(!(typeof ME !== 'undefined' && ME && ME.token)) return;
    const id = aliasWho(); if(!id) return;
    const a = S(raw), b = S(name);
    if(!a || !b || pkey(a) === pkey(b)) return;
    /* 🚫 배우면 안 되는 것 (2026-10-01 — 같은 사고 두 번째):
       ① 숨긴 창고 상품 — 시즌 끝난 선물세트로 배워 두면 숨김을 풀거나 마스터가 발주할 때 되살아난다
       ② 원문 무게와 안 맞는 상품 — 「1k → 2kg」
       ③ 무게도 규격도 없는 이름 조각(「임금님」·「임금님 5-6미」) — 원문이 상품 이름보다 한참 짧으면 조각이다 */
    if(Array.isArray(window.HIDALL) && window.HIDALL.some(p => pkey(p.name) === pkey(b))) return;
    if(kgClash(a, b)) return;
    if(!kgOf(a) && kgOf(b) && pkey(a).length * 1.5 < pkey(b).length) return;
    VALIAS[pkey(a)] = b; VALIAS_FOR = id;      // 이번 화면에서 바로 먹게(서버 응답을 기다리지 않는다)
    api('valiasset', { token: ME.token, accountId: amMaster() ? id : '', raw: a, name: b })
      .catch(() => {});                        // 저장이 실패해도 발주는 그대로 나간다
  }catch(e){}
}

/* 지금 이 발주가 누구 것인지로 규칙을 고른다 — 마스터면 고른 업체, 업체면 자기 계정.
   한 업체가 양식을 여러 개 쓰면 머리글이 더 많이 맞는 규칙을 쓴다. */
/* 🚩 업체 특성 깃발 — 칸 매핑(headers)과 별개로, 그 업체 규칙들 중 **하나라도** 켜 둔 값을 본다 (2026-09-15).
   예: 티알에스큐 {emptyOtel:'rcv'} = 주문처 연락처가 비면 받는분 연락처. 양식 규칙이 여러 개여도 깃발은 업체 단위다. */
function vflag(key){
  const who = (typeof amMaster === 'function' && amMaster())
    ? (FOR || {}) : ((typeof ME !== 'undefined' && ME) ? ME : {});
  const id = pkey(S(who.id || ''));
  if(!id) return undefined;
  const hit = VRULES.find(r => pkey(S(r.account_id)) === id && r.rule && r.rule[key] !== undefined);
  return hit ? hit.rule[key] : undefined;
}
function vrule(head){
  const who = (typeof amMaster === 'function' && amMaster())
    ? (FOR || {}) : ((typeof ME !== 'undefined' && ME) ? ME : {});
  const id = pkey(S(who.id || ''));
  if(!id) return null;
  const mine = VRULES.filter(r => pkey(S(r.account_id)) === id && r.rule);
  if(!mine.length) return null;
  if(mine.length === 1 || !head) return mine[0].rule;
  // 머리글이 그대로 일치하는 규칙이 있으면 그게 답이다 (같은 업체가 양식을 여러 개 쓰는 경우)
  const fp = head.filter(Boolean).map(x => pkey(x)).join('|');
  const exact = mine.find(r => S(r.fingerprint) && S(r.fingerprint) === fp);
  if(exact) return exact.rule;
  const score = r => {
    const hs = (r.rule && r.rule.headers) || {};
    let n = 0;
    Object.keys(hs).forEach(f => { (hs[f] || []).forEach(k => { if(head.indexOf(k) >= 0) n++; }); });
    return n;
  };
  return mine.slice().sort((a, b) => score(b) - score(a))[0].rule;
}

/* ── 전체 규칙 (업체와 무관하게 항상 같다) ──────────────────────────────
   🐟 홍어 삭힘정도 · 📦 옵션에 붙은 배수. 홍팀장 2026-09-02:
      "민장 규칙 / 홍어 규칙은 어떤 업체께 아니고 전체로 저장해라."
   · 배수: 「특왕 민물장어 1kg*2」 = 1kg 두 개. 옵션 설명도 "손질 전 2kg"으로 그렇게 말한다.
     이걸 안 읽으면 수량이 절반으로 들어간다.
   · 삭힘정도: 「…500g(중수) x 1」·「선택=중수 (식당에서 드시는…)」 어느 쪽에 적혀 있든 뽑아낸다. */
const OPT_MULT = /[*×xX]\s*(\d{1,3})\s*$/;
const multOf = s => { const m = S(s).match(OPT_MULT); const n = m ? parseInt(m[1], 10) : 0; return n > 0 ? n : 0; };
const ageFromOpt = s => { const m = S(s).match(/(초고수|초수|중수|고수)/); return m ? m[1] : ''; };
/* 📦 옵션이 **어느 칸에 있는지 규칙에 없어도** 찾아낸다 (홍팀장 2026-09-02).
   "이미 홍어 500g에 (중수)라고 되어 있는데 이건 강제 선택하라고 할 게 아니라 중수를 택해야지.
    발주서로 넣었는데 선택하라 하면 다시 발주서를 열어서 중수를 써야 한다는 건데 그건 비효율이잖아."
   업체 파일은 대개 「흑산도 전통 홍어 500g(중수) x 1」처럼 상품명·옵션·개수를 한 칸에 적어 온다.
   → 그 줄에서 **상품명을 통째로 품고 있는 다른 칸**을 옵션 칸으로 본다.
   ⚠️ 상품명을 품은 칸만 본다. 주소나 배송메모에 우연히 들어간 글자를 옵션으로 읽지 않기 위해서다. */
function optCell(cells, nm0){
  const key = pkey(nm0);
  if(key.length < 3) return '';
  for(let i = 0; i < cells.length; i++){
    const v = S(cells[i]), k = pkey(v);
    if(k && k !== key && k.indexOf(key) >= 0) return v;
  }
  return '';
}
/* 📦 배수를 건지는 마지막 그물 (홍팀장 2026-09-02 — "업데이트했는데 왜 또 하나로 들어가냐").
   아크미 파일: 상품명 「강화 사자발 약쑥인절미 12개입」 / 옵션(수집) 「강화 사자발 약쑥 떡 12개*2」.
   옵션 칸 문구는 몰에서 수집한 원문이라 **우리 상품명과 글자가 아예 다르다.** 그래서
   optCell(상품명을 품은 칸 찾기)이 빈손으로 오고, *2 를 못 읽어 두 개짜리가 한 개로 들어갔다.
   → 칸 이름이 뭐든 **끝이 *N 인 칸**을 찾아 배수만 읽는다. 규칙 등록을 깜빡해도 절반 발주는 막힌다.
   ⚠️ 우리 7칸으로 이미 쓰이는 칸(상품명·수량·주소·연락처…)은 건너뛴다 — 거기 붙은 별표는 옵션이 아니고,
      상품명 칸의 배수는 예전부터 안 읽던 자리다(읽기 시작하면 조용히 두 배가 되는 줄이 생긴다). */
function multCell(cells, at){
  const used = new Set(Object.keys(at).filter(f => f !== 'opt' && f !== 'final').map(f => at[f]).filter(i => i >= 0));
  for(let i = 0; i < cells.length; i++){
    if(used.has(i)) continue;
    if(multOf(cells[i]) > 0) return S(cells[i]);
  }
  return '';
}

// ── 상품 찾기 (완전일치만) ───────────────────────────────────────
/* 🔴 인덱스를 **한 번 만들고 영원히 안 버리던** 자리였다 (홍팀장 2026-09-10:
     "탑에 1 있는데 왜 없다 하냐" — 카탈로그 검색엔 「명품게장 선물세트」가 뜨는데
     발주에서는 「카탈로그에 없는 상품명입니다」였다).
   카탈로그는 **저장된 화면(캐시)으로 먼저 그리고** 최신 상품이 도착하면 다시 그린다(buildAll).
   그 사이에 발주 화면을 한 번이라도 열면 인덱스가 **옛 목록으로 굳어**, 오늘 새로 올라온 상품은
   화면에 보이는데도 계속 「없는 상품명」이 된다.
   → 상품 목록이 다시 만들어질 때마다 버린다(catalog.html buildAll 끝에서 resetProdIndex 호출).
      혹시 그 호출이 빠진 경로가 있어도 개수가 달라지면 여기서 스스로 다시 만든다. */
let PIDX = null, WHS = null, PIDX_N = -1;
function prodIndex(){
  // 🙈 HIDALL = 숨긴 창고 상품(마스터 화면에만 채워짐) — 목록엔 없어도 마스터 발주는 이름으로 잡는다(2026-10-01)
  const hid = Array.isArray(window.HIDALL) ? window.HIDALL : [];
  const n = ((typeof ALL !== 'undefined' && ALL) ? ALL.length : 0) + hid.length;
  if(PIDX && n === PIDX_N) return PIDX;
  PIDX = new Map(); PIDX_N = n;
  (typeof ALL !== 'undefined' ? ALL : []).concat(hid).forEach(p => { const k = pkey(p.name); if(!PIDX.has(k)) PIDX.set(k, p); });
  WHS = Array.from(new Set((typeof ALL !== 'undefined' ? ALL : []).map(p => p.effWh || p.group).filter(Boolean)));
  return PIDX;
}
// 상품 목록이 새로 만들어졌다 — 다음에 찾을 때 인덱스를 다시 짓는다 (catalog.html buildAll 이 부른다)
window.resetProdIndex = function(){ PIDX = null; WHS = null; PIDX_N = -1; };
/* 창고명 접두어만 예외로 떼어낸다 — 업체가 "인천 갈치 1kg"처럼 창고를 앞에 붙여 적는 일이 잦다.
   그 밖의 "비슷한 이름"은 절대 자동으로 붙이지 않는다. */
function stripWh(raw){
  const t = S(raw).replace(/^[\[(]([^\])]{1,10})[\])]\s*/, '$1 ');
  for(const w of (WHS||[])){
    if(t.length > w.length && t.slice(0, w.length) === w) return t.slice(w.length).trim();
  }
  return null;
}
/* 🐟 홍어 삭힘정도 (홍팀장 2026-09-02 — "삭힘정도 없으면 출고 안 됨").
   삭힘정도는 **상품이 아니라 옵션**이다. 상품은 카탈로그 이름으로 완전일치 매칭하고(§상품명 완전일치),
   고른 단계는 이름 뒤 괄호로 붙여 당일 시트까지 그대로 내보낸다 — 변환기(convert-core.js)가
   홍어 삭힘 괄호를 보존하는 것과 같은 규칙. 여기선 한 발 더 나가 **고르지 않으면 발주를 막는다.**
   ⚠️ 괄호를 무시하는 매칭은 이 네 단계에만 연다. 그 밖의 괄호는 여전히 다른 상품이다. */
const AGE_LEVELS = ['초수','중수','고수','초고수'];
const AGE_RE = /\s*[\(（]\s*(초고수|초수|중수|고수)\s*[\)）]\s*$/;
/* 🐟 「연안 대청홍어 200g」 은 삭힘정도 선택이 없는 상품 — 이름 그대로만 나간다 (2026-10-06 홍팀장, (중수)가 붙어 들어옴) */
const needAge  = nm => /홍어/.test(S(nm)) && !/홍어애|무침|삼합|대청홍어/.test(S(nm));
// ✂️ 뒤에 (뼈,머리 포함)·(소분 요청 드립니다)가 붙어 있어도 삭힘정도를 읽고, 바꿀 때 그 괄호들을 살린다
const ageOf    = nm => { const m = stripBone(nm).match(AGE_RE); return m ? m[1] : ''; };
const stripAge = nm => S(nm).replace(AGE_RE, '').trim();
const withAge  = (nm, age) => {
  const bo = hasBone(nm), so = hasSobun(nm), base = stripAge(stripBone(nm));
  const r = age ? (base + ' (' + age + ')') : base;
  return withSobun(bo ? (r + ' (' + BONE_TAG + ')') : r, so);
};
/* 🦴 민장 민물장어 뼈·머리 (홍팀장 2026-09-11 — "민장창고 민물장어는 머리뼈를 넣어달라고 해야 넣어준다").
   삭힘정도와 같은 방식이다: 고르면 상품명 뒤에 「(뼈,머리 포함)」이 붙어 당일 시트까지 그대로 나가고,
   상품은 괄호를 뗀 정식 이름으로 찾는다. ⚠️ 삭힘정도와 달리 **안 골라도 발주는 된다**(기본은 안 넣음).
   대상은 아래 다섯 개 이름 그대로 — 선물세트·다른 창고 장어는 아니다. 늘릴 땐 이름을 정확히 적을 것. */
const BONE_TAG   = '뼈,머리 포함';
/* 업체마다 적는 모양이 다르다 — 「(머리,뼈 포함)」「머리뼈포함」「[뼈/머리]」 전부 같은 뜻으로 받는다
   (홍팀장 2026-09-11 "비슷한 거 들어가 있으면 거르지 말고 발주 들어가게"). 괄호는 있어도 없어도 된다.
   발주서엔 언제나 「(뼈,머리 포함)」 한 가지로 나간다(withBone 이 떼고 다시 붙인다). */
const BONE_RE    = /\s*[\(（\[]?\s*(?:뼈\s*[,·/&+]?\s*머리|머리\s*[,·/&+]?\s*뼈)\s*(?:포함|같이|넣어\s*주세요|넣어)?\s*[\)）\]]?\s*$/;
const BONE_ITEMS = ['갓성비 민물장어 1kg', '통실 민물장어 1kg', '특왕 민물장어 1kg', '프리미엄 민물장어 2kg', '민물장어 1kg'];
const BONE_SET   = new Set(BONE_ITEMS.map(x => String(x).replace(/\s+/g, '').toLowerCase()));
/* ✂️ 소분 요청 (홍팀장 2026-11-06 — 「소분 필요한 상품은 업체가 발주할 때 소분 표기해야 소분된다, 경고 뜨게 /
   소분 버튼 누르면 뒤에 (소분 요청 드립니다) 들어가게」). 뼈·머리와 같은 방식: 화면 안에선 이름 끝에 들고 다니고,
   글자로 낼 때는 수량 뒤에 붙는다 → 「상품 x 1 (소분 요청 드립니다)」. 상품은 괄호를 뗀 정식 이름으로 찾는다.
   대상 = 마스터가 카탈로그 카드 [✂️ 소분 상품]으로 지정한 상품(app_config SOBUN → window.SOBUN_LIST).
   ⚠️ 안 눌러도 발주는 된다(경고만). 업체가 「소분」「(소분 요청)」처럼 적어 와도 같은 뜻으로 받는다.
   🔴 순서는 언제나 「이름 (뼈,머리 포함) (소분 요청 드립니다)」 — 소분 괄호가 맨 끝이다. */
/* 🔁 (2026-11-23 홍팀장) 표기를 「(소분 요청)」으로 — 「활 홍가리비 1kg x 3 (소분 요청)」. 옛 「(소분 요청 드립니다)」도 계속 읽는다.
   · 경고 = «소분 요청 안 하시면 대봉으로 나갑니다», [소분 안 함]을 누르면 확인창으로 한 번 더 대봉 경고.
   · 소분은 총 8kg 까지만 — 9kg·10kg(상품 무게 × 수량)이면 «소분 불가», 소분 요청은 빼고 대봉으로 나간다(10kg 은 대봉이라야 나감). */
const SOBUN_TAG  = '소분 요청';
const SOBUN_MAX_KG = 8;
const SOBUN_OUT_RE = /\s*[\(（]\s*소분\s*요청(?:\s*드립니다)?\s*[\)）]\s*$/;   // 글자로 나간 꼬리(옛·새 표기 둘 다)
const SOBUN_RE   = /\s*[\(（\[]?\s*소분\s*(?:요청)?\s*(?:드립니다|부탁\s*(?:드립니다|해요|합니다)?|해\s*주세요|요망|필요)?\s*[\)）\]]?\s*$/;
const stripSobun = nm => S(nm).replace(SOBUN_RE, '').trim();
const hasSobun   = nm => SOBUN_RE.test(S(nm));
const withSobun  = (nm, on) => on ? (stripSobun(nm) + ' (' + SOBUN_TAG + ')') : stripSobun(nm);
let SOBUN_SRC = null, SOBUN_SET = new Set();
function sobunSet(){
  const a = Array.isArray(window.SOBUN_LIST) ? window.SOBUN_LIST : [];
  if(a !== SOBUN_SRC){ SOBUN_SRC = a; SOBUN_SET = new Set(a.map(x => String(x || '').replace(/\s+/g, '').toLowerCase()).filter(Boolean)); }
  return SOBUN_SET;
}
const stripBone  = nm => stripSobun(nm).replace(BONE_RE, '').trim();          // ✂️ 소분 괄호도 같이 뗀다(찾기용)
const hasBone    = nm => BONE_RE.test(stripSobun(nm));
const canBone    = nm => BONE_SET.has(String(stripAge(stripBone(nm))).replace(/\s+/g, '').toLowerCase());
const needSobun  = nm => sobunSet().has(String(stripAge(stripBone(nm))).replace(/\s+/g, '').toLowerCase());
// ✂️ 총 무게(kg) = 상품 이름 무게 × 수량. 이름에 무게가 없으면 0(한도 안 따짐)
const sobunKg    = (pn, qty) => { const w = kgOf(pn), q = parseInt(String(qty == null ? '' : qty).replace(/[^0-9]/g, ''), 10) || 1; return w > 0 ? Math.round(w * q * 100) / 100 : 0; };
const sobunOk    = (pn, qty) => sobunKg(pn, qty) <= SOBUN_MAX_KG;
const withBone   = (nm, on) => withSobun(on ? (stripBone(nm) + ' (' + BONE_TAG + ')') : stripBone(nm), hasSobun(nm));
/* 🦴 발주서 표기는 「특왕 민물장어 1kg x 1 (뼈,머리 포함)」 — 수량 **뒤**에 붙인다 (홍팀장 2026-09-15).
   예전엔 「… 1kg (뼈,머리 포함) x 1」로 나갔다. 화면 안에서는 이름에 붙여 들고 다니고, 글자로 내보낼 때만 뒤로 뺀다.
   🔴 읽어 들이는 곳(발주내역 중복검사·수량수정·서버 이름대조)은 boneBack 으로 **옛/새 표기 둘 다** 같은 상품으로 본다. */
const itemText   = (nm, qty) => (hasBone(nm) || hasSobun(nm))
  ? (stripBone(nm) + ' x ' + qty + (hasBone(nm) ? ' (' + BONE_TAG + ')' : '') + (hasSobun(nm) ? ' (' + SOBUN_TAG + ')' : ''))
  : (S(nm) + ' x ' + qty);
/* 글자 → 화면: 수량 뒤 괄호(뼈·머리, 소분)를 이름 쪽으로 되돌린다. 수정·중복검사가 이걸로 읽는다. */
const boneBack   = s => {
  let t = S(s); const so = SOBUN_OUT_RE.test(t);
  if(so) t = t.replace(SOBUN_OUT_RE, '');
  t = t.replace(/\s*[xX×]\s*(\d+)\s*[\(（]\s*뼈\s*,\s*머리\s*포함\s*[\)）]\s*$/, ' (' + BONE_TAG + ') x $1');
  return so ? t.replace(/\s*[xX×]\s*(\d+)\s*$/, ' (' + SOBUN_TAG + ') x $1') : t;
};
/* ✖ 상품명 **끝**에 붙은 배수 — 「특왕 민물장어 1kg*2 (머리뼈포함)」 = 1kg 두 개 (홍팀장 2026-09-11, 아따).
   파일로 읽을 때(headerItems)만 떼던 것을 줄 확인(checkRow)·상품 찾기(findProd)에서도 뗀다 — 표에 그대로
   들어온 줄은 상품도 못 찾고 수량도 안 곱해졌다. 뒤에 (뼈,머리 포함)·(중수)가 붙어 있어도 그걸 걷어내고 본다.
   ⚠️ 「*숫자」「×숫자」가 맨 끝일 때만. 이름 한가운데의 3x4 같은 규격은 건드리지 않는다. */
const TAIL_MULT_RE = /\s*[*×]\s*(\d{1,3})\s*$/;
function tailMult(nm){ const m = stripAge(stripBone(S(nm))).match(TAIL_MULT_RE); return m ? (parseInt(m[1], 10) || 0) : 0; }

/* 🐟 카탈로그에서 내렸지만 발주는 받아주는 상품 (홍팀장 2026-09-02).
   '몸뱃살'은 뱃살 위주로 나가되 100% 뱃살이 아니다 — 그렇게 커팅이 안 된다고 한다.
   "뱃살 시켰는데 등살·꼬리살 왜 오냐"는 항의가 반복돼 **옵션을 아예 내렸는데**,
   그걸 감안하고라도 넣겠다는 업체가 아직 있다.
   → 이 이름으로 들어오면 발주를 받아주되, 무엇을 감안하는 것인지 화면에 한 줄 띄운다.
   ⚠️ 후보·검색 목록에는 **띄우지 않는다.** 골라 담으라고 내미는 물건이 아니라,
      아는 업체가 이름을 정확히 적어 넣을 때만 통과하는 물건이다. */
const OFFCAT = [
  {name:'연안 몸뱃살연어 1kg',  wh:'인천'},
  {name:'연안 몸뱃살연어 500g', wh:'인천'},
  /* 🐟 납품용 대구 (홍팀장 2026-09-03) — 동글지구가 넣는 냉동 15kg 벌크.
     정식 상품이 아니라 카탈로그에 올릴 물건이 아닌데, 정식이 아니라는 이유로 발주가 막혀 있었다. */
  {name:'납품용 대구 15kg', wh:'동해', only:['지구식품','동글지구'],
   note:'카탈로그에 없는 납품용 규격입니다 — 냉동 15kg 벌크 단위로 나갑니다.'},
];
const OFFCAT_NOTE = '뱃살 위주로 나가지만 100% 뱃살은 아닙니다 — 등살·꼬리살이 섞일 수 있습니다. 그대로 받으시는 조건으로 발주를 받습니다.';
/* 🔐 도구에서 열어준 «이 업체 전용 상품» (2026-09-09 홍팀장 — "업체명·상품명만 넣으면 그 업체만 되게").
   상품도구 [🔐 업체 전용 상품]에 등록하면 도구시트 '업체전용상품' 탭에 쌓이고,
   서버가 **그 업체 계정에게만** 실어 보낸다(window.VONLY). 소스를 고쳐 배포할 일이 없다.
   OFFCAT(코드에 박힌 것)과 하는 일은 같다 — 카탈로그 상품 목록엔 없고, 발주에서만 통한다. */
function vonly(){ try{ return (window.VONLY||[]).filter(o=>o&&o.name); }catch(e){ return []; } }
/* 도구에서 열어준 상품에 안내문을 따로 안 적었을 때 뜨는 기본 문구 (홍팀장 2026-09-10).
   🔴 예전엔 OFFCAT_NOTE(연어 뱃살 얘기)가 대신 떴고, 카탈로그에서 예외로 빼둔 상품이면
      「오늘 판매하지 않습니다」라는 **차단 문구**가 떠서 업체가 놀랐다. 열어준 물건은 발주가 돼야 한다. */
const VONLY_NOTE = '금일 인상 및 소량 입고 상품이라 카탈로그에는 노출하지 않았습니다. 발주 후 담당에게 수량 공유 주시면 감사 드리겠습니다.';
const vonlyOpen = name => { const k = pkey(S(name)); return vonly().some(o => pkey(o.name) === k); };
/* 🧑‍💼 마스터 대신 발주 — 카탈로그 카드가 없어도 수량 웹에 있는 상품명이면 그 이름으로 받는다 (2026-11-08 홍팀장
   「국내산 돈두 슬라이스 왜 발주 안 되냐 — 내가 넣겠다 하면 되게 하라니까, 당일 시트에서 한 번 거를 수 있어」).
   재고 0 이라 masterc 가 상품리스트·원가표에서 아예 빼 버린 상품은 카드가 없어 「카탈로그에 없는 상품명」 이 됐다.
   🔴 이름은 수량 웹(QTY_SNAP 재고 0 목록)과 공백만 빼고 완전일치일 때만 — 비슷한 이름은 여전히 안 붙인다. 업체 화면은 그대로 막힌다. */
function qtyKnown(raw){
  if(!amMaster()) return null;
  const k = pkey(S(raw));
  const z = (typeof SNAP !== 'undefined' && SNAP && SNAP.qtyZ) || [];
  return (k && z.some(x => pkey(x) === k)) ? {name:S(raw), group:'', qtyOnly:true} : null;
}
function offcat(raw){
  const k = pkey(S(raw));
  const v = vonly().find(o => pkey(o.name) === k);
  if(v) return {name:v.name, group:v.wh || '', offcat:true, vonly:true, note:v.note || ''};
  const m = OFFCAT.find(o => pkey(o.name) === k);
  return m ? {name:m.name, group:m.wh, offcat:true, note:m.note || ''} : null;
}
/* 👤 **그 업체 화면에서만** 보이는 물건 (홍팀장 2026-09-09 — "동글지구 혼자 쓰는 상품인데 검색하니 안 나온다").
   only 가 붙은 OFFCAT 은 이름을 정확히 적어야만 통과하던 물건이라, 정작 그 업체가 화면에서 찾지 못했다.
   → 적힌 업체가 로그인했을 때만 후보·검색에 띄운다. 다른 업체 화면에는 여전히 없는 물건이다.
   ⚠️ 카탈로그 상품 카드(catalog.html)에는 올리지 않는다 — 유통시트에 없는 규격이라 단가가 없다. */
function offcatMine(){
  const me = (typeof ME !== 'undefined' && ME) ? ME : null;
  const nm = me ? pkey(S(me.name)) : '';
  const hard = nm ? OFFCAT.filter(o => (o.only || []).some(x => pkey(x) === nm)) : [];
  // 도구에서 등록한 것은 서버가 이미 내 계정 것만 걸러서 보냈다 — 여기서 또 거를 필요가 없다
  return hard.concat(vonly());
}

/* ✂️ 상품명 끝에 매달려 온 수량 구분자 (홍팀장 2026-09-03 — 지구식품 「납품용 대구 15kg x」).
   업체 파일이 「상품명 x  수량」으로 적혀 있으면 칸을 나눌 때 x 가 상품명 쪽에 남는다.
   글자 하나 때문에 완전일치가 깨져, 방금 발주 되게 열어준 물건도 「카탈로그에 없는 상품명」이 됐다.
   ⚠️ 떼는 건 **끝에 매달린 구분자뿐**이다 — 앞에 공백이 있고, 뒤엔 아무것도 없거나 숫자만.
      이름 한가운데의 x(3x4 같은 규격)는 건드리지 않는다. */
const TAIL_X = /\s+[*×xX]\s*\d{0,3}\s*$/;
const stripTailX = s => { const t = S(s); return TAIL_X.test(t) ? t.replace(TAIL_X, '').trim() : ''; };
function findProd(raw){
  const idx = prodIndex();
  const t = S(raw);
  if(!t) return {p:null, cands:[]};
  const hit = k => idx.get(pkey(k)) || offcat(k) || qtyKnown(k);
  let p = hit(t);
  if(p) return {p, cands:[]};
  const x = stripTailX(t);                                  // ✂️ 「… 15kg x」 꼬리부터 떼고 다시 찾는다
  if(x){ p = hit(x); if(p) return {p, cands:[]}; }
  const a = stripAge(stripBone(x || t)).replace(TAIL_MULT_RE, '').trim();   // 🐟🦴✖ 삭힘정도·(뼈,머리 포함)·끝의 *2 는 떼고 찾는다
  if(a !== (x || t)){ p = hit(a); if(p) return {p, cands:[]}; }
  const s = stripWh(a);
  if(s){ p = hit(s); if(p) return {p, cands:[]}; }
  return {p:null, cands:candidates(a)};
}
/* 🕓 품절처리(장기 미입고)된 상품인가 — findProd 와 같은 꼬리·창고명 떼기만 하고 완전일치로 본다 (2026-12-16) */
function goneOf(raw){
  if(typeof goneInfo !== 'function') return null;
  const t = S(raw); if(!t) return null;
  const x = stripTailX(t) || t;
  const a = stripAge(stripBone(x)).replace(TAIL_MULT_RE, '').trim();
  return goneInfo(t) || goneInfo(x) || goneInfo(a) || goneInfo(stripWh(a) || '') || null;
}
/* 🚫 오늘 못 파는 물건인가 — 후보·검색 어디에도 띄우지 않는다 (홍팀장 2026-09-01).
   예전엔 후보에 그대로 떠서, 눌러도 「예외로 빼놓은 상품입니다」 만 나왔다. 누를 수 있게 보여주고
   누르면 막는 건 함정이다. 마스터도 마찬가지 — checkRow 가 대신 발주도 막는다(§예외).
   ⚠️ 이름을 **정확히 쳤을 때**는 findProd 가 그대로 찾아내고 checkRow 가 이유를 말해준다.
      그 길은 건드리지 않는다. 여기서 거르는 건 "골라 담으라고 내미는 목록"뿐이다. */
/* 🔐 도구로 열어준 상품은 예외에 걸려 있어도 보여준다 (홍팀장 2026-09-10) —
   카탈로그에서 내리려고 예외로 빼둔 물건을 [🔐 업체 전용 상품]으로 다시 연 경우다. */
/* 🚫 재고 없음(수량 웹 잔여 0) — 카탈로그가 매긴다(isZeroQ).
   📞 당일도 막는다 (2026-10-29 홍팀장 「소량은 발주 가능, 재고 문의는 발주 불가」) — 당일은 오늘 잡힌 수량이 다 나간 것(총>0·잔여 0)만 MCZERO 에 들어온다. */
const zeroNow = p => !!p && typeof isZeroQ === 'function' && isZeroQ(p.name) && !vonlyOpen(p.name);
const sellable = p => (!(p && typeof isExc === 'function' && isExc(p.name)) || vonlyOpen(p && p.name)) && !zeroNow(p);
/* 🧑‍💼 마스터(대신 발주)는 재고 없음·예외 상품도 후보·직접 찾기에 띄운다 (2026-10-15 홍팀장 「일단 입력 가능하게 —
   강제로 할지 패스할지 내가 정한다, 수량 구해놓고 직접 발주하는 걸 수도 있잖아」). 고르면 checkRow 가 사유를 띄우고
   [✅ 발주 승인]을 눌러야 나간다. 업체 화면은 그대로 sellable 만. */
const pickable = p => amMaster() || sellable(p);
function blockTag(p){
  if(!amMaster() || sellable(p)) return '';
  return (typeof isExc === 'function' && isExc(p.name) && !vonlyOpen(p.name)) ? '🚫 예외' : '🚫 재고 없음';
}

/* 🚫 업체 화면의 «품절이라 못 넣는 상품» 목록 (2026-12-21 홍팀장 「품절상품 발주할 때도 나오게 해, 업체들」).
   여태 후보·직접 찾기에서 통째로 빼서, 업체가 품절 상품을 찾으면 «없는 상품» 으로 읽고 엉뚱한 상품을 골랐다.
   → 이름 옆에 품절이라고 적어 보여만 준다. **누를 수 없는 칸**이다 — 누르게 해 놓고 막는 건 함정이다(09-01).
   재고 없음·금일 판매 완료·품절로 목록에서 빠진 상시(p.gone) + 장기 미입고(STALEGONE). 역마진 보류는 안 나온다.
   마스터는 예전처럼 눌러서 넣는다(pickable) → 여기선 빈 목록. */
function soldList(){
  if(amMaster()) return [];
  const out = (typeof ALL !== 'undefined' ? ALL : []).filter(p => p && zeroNow(p) && !(typeof isExc === 'function' && isExc(p.name)));
  const have = new Set(out.map(p => pkey(p.name)));
  if(typeof STALEGONE !== 'undefined') STALEGONE.forEach((n, k) => {
    if(have.has(k) || vonlyOpen(n)) return;
    const g = goneInfo(n) || {};
    if(typeof HIDE_WH !== 'undefined' && HIDE_WH.has(g.wh)) return;
    out.push({name:n, group:g.wh || '', stale:g});
  });
  return out;
}
function soldWhy(p){
  if(p.stale) return '🚫 ' + goneMsg(p.stale);
  if(p.gone) return '🚫 품절';
  if(typeof DAYDONE !== 'undefined' && DAYDONE.has(pkey(p.name))) return '🌇 금일 판매 완료';
  return '🚫 재고 없음';
}
function soldBtn(p){
  const im = imgOf(p), pz = priceText(p);
  return '<div class="ordcd sold" aria-disabled="true">'
    + (im ? '<img src="' + esc(im) + '" alt="">' : '<img src="" alt="" style="visibility:hidden">')
    + '<span><span class="nm">' + esc(p.name) + '</span>'
    + (pz ? '<span class="pz">' + esc(pz) + '</span>' : '')
    + '<span class="wh soldwhy">' + esc(soldWhy(p)) + '</span>'
    + (whOf(p) ? '<span class="wh">📦 ' + esc(whOf(p)) + '</span>' : '') + '</span></div>';
}
const soldBlock = list => list.length ? '<div class="ordask">🚫 지금 발주가 안 되는 상품입니다 — 재입고·수량 문의: ' + TEL_HELP + '</div>'
  + '<div class="ordcand">' + list.map(soldBtn).join('') + '</div>' : '';
/* 후보 자리의 품절 상품 — 지금 파는 후보보다 더 비슷하거나 똑같이 비슷할 때만, 셋까지 */
function soldCands(raw){
  const a = stripAge(stripBone(stripTailX(raw) || S(raw))).replace(TAIL_MULT_RE, '').trim();
  // 무게만 같은 것(1.5kg ↔ 1.5kg)은 비슷한 게 아니다 — 이름 글자가 겹쳐야 한다
  const t = pkey(a), words = S(a).split(/[\s,/]+/).map(pkey).filter(w => w.length >= 2 && !/^\d/.test(w));
  const like = n => { const k = pkey(n); return k.indexOf(t) >= 0 || words.some(w => k.indexOf(w) >= 0) || !!(window.SEARCHSYN && SEARCHSYN.match(n, a)); };
  const sold = scoreList(a, soldList()).filter(x => x.sc >= 2 && like(x.p.name));
  if(!sold.length) return [];
  const top = scoreList(a, (typeof ALL !== 'undefined' ? ALL : []).filter(pickable)).reduce((m, x) => Math.max(m, x.sc), 0);
  return sold.filter(x => x.sc >= top).slice(0, 3).map(x => x.p);
}

/* 후보: 참고용일 뿐이다. 점수로 자동 선택하지 않는다. */
const candSort = (a, b) => b.sc - a.sc || a.p.name.length - b.p.name.length;
function scoreList(raw, list){
  const t = pkey(raw);
  if(t.length < 2) return [];
  const toks = S(raw).split(/[\s,/]+/).filter(x => x.length >= 2).map(x => pkey(x));
  const out = [];
  list.forEach(p => {
    const k = pkey(p.name);
    let sc = 0;
    if(k.indexOf(t) >= 0 || t.indexOf(k) >= 0) sc += 6;
    // 🔎 별칭으로 걸린 것도 후보에 올린다 — '꽃게'로 적어 와도 '연안 활 대숫게 1kg'이 뜬다
    //    (사전은 search-syn.js. 글자 그대로 맞은 것보다는 한 칸 낮게 준다.)
    else if(window.SEARCHSYN && SEARCHSYN.match(p.name, raw)) sc += 5;
    toks.forEach(tk => { if(k.indexOf(tk) >= 0) sc += 2; });
    // 앞 두 글자가 같으면 같은 계열일 확률이 높다(갈치/갈치살…)
    if(t.length >= 2 && k.slice(0, 2) === t.slice(0, 2)) sc += 1;
    if(sc > 0) out.push({p, sc});
  });
  return out.sort(candSort);
}
function candidates(raw){
  const t = pkey(raw);
  if(t.length < 2) return [];
  const toks = S(raw).split(/[\s,/]+/).filter(x => x.length >= 2).map(x => pkey(x));
  const out = scoreList(raw, (typeof ALL !== 'undefined' ? ALL : []).filter(pickable));
  // 👤 그 업체에게만 열어둔 물건도 후보에 올린다(다른 업체 화면에는 안 뜬다)
  offcatMine().forEach(o => {
    const k = pkey(o.name);
    if(out.some(x => pkey(x.p.name) === k)) return;      // 카탈로그에도 있는 이름이면 두 번 올리지 않는다
    if(k.indexOf(t) >= 0 || t.indexOf(k) >= 0 || toks.some(tk => k.indexOf(tk) >= 0))
      out.push({p:{name:o.name, group:o.wh, offcat:true, vonly:true, note:o.note || ''}, sc:7});
  });
  return out.sort(candSort).slice(0, 5).map(x => x.p);
}
function whOf(p){ return p ? (p.effWh || p.srcWh || p.group || '') : ''; }
function hapLimit(name){ try{ return (typeof HAP !== 'undefined' && HAP) ? (HAP[pkey(name)] || 0) : 0; }catch(e){ return 0; } }
/* 🚚 단독(무) 탭 = 무료배송 상품 — 한 개씩 따로 출고한다 (홍팀장 2026-09-14).
   「단독(무) 상품 x 2」로 들어오면 「x 1」 두 건으로 나간다. 다른 상품과도 한 줄로 묶지 않는다.
   업체가 **넣는 순간** 줄 아래에 알리고, 발주서도 그대로 잘라서 낸다(아래 buildOut). */
/* 🎁 2026-09-15 홍팀장 — 단독(선물) 탭도 전부 무료배송 선물세트라 똑같이 1개씩 나눠 나간다
   ("VIP 굴비 선물세트 x 9 → 9줄"). 탭이 더 생기면 이 목록에만 넣는다. */
const FREE_WHS = ['단독(무)', '단독(선물)'];
/* 🔴 2026-09-30 홍팀장 「일품 박달홍게 무료배송인데 합포장 되는 거 맞냐? 1개씩 나눠야지」 —
   masterc 로 넘어오면서 무료배송 상품이 단독(무) 탭 밖(계홍 등 자기 창고)에도 생겼다. 탭만 보면 빠진다.
   → 카드에 «무료배송»(배송비 0)으로 나가는 상품이면 탭과 상관없이 1개씩. 배송비를 모르는 상품(-1)은 안 나눈다.
   서버(doPush)도 당일 시트로 보낼 때 같은 기준으로 한 번 더 나눈다 — 옛 탭·이미 접수된 발주 대비. */
const isFreeShip = p => !!p && (FREE_WHS.indexOf(S(p.group)) >= 0 || p.ship === 0);
/* 📦 26개를 한 상자 10개 기준으로 → [10,10,6]. 검증 경고와 실제 발주서 분리가 **같은 셈**을 써야
   "이렇게 나눠 넣습니다"와 실제 나간 줄이 어긋나지 않는다 (홍팀장 2026-09-10). */
function capChunks(qty, cap){
  const out = [];
  if(!(cap > 0)) return [qty];
  for(let left = qty; left > 0; left -= cap) out.push(Math.min(cap, left));
  return out;
}
/* 📦 원본 줄 단위를 살려서 나눈다 (홍팀장 2026-09-15 — 김태서 「大숫꽃게 5k」 두 줄이 합쳐져 한도 8로 8+2가 됐다:
   "넣어주신 원본 최대한 맞춰서 키로수 맞추자"). 원본 줄(parts)을 쪼개지 않고 앞에서부터 한 상자(cap)에 들어가는 만큼만 묶는다.
   5+5 (한도 8) → 5 / 5 · 1개짜리 26줄 (한도 10) → 10 / 10 / 6. 한 줄이 한도보다 크면 그 줄만 capChunks 로 자른다. */
function packParts(parts, cap){
  if(!(cap > 0) || !Array.isArray(parts) || parts.length < 2) return null;
  const out = [];
  let cur = 0;
  parts.forEach(n => {
    if(n > cap){ if(cur){ out.push(cur); cur = 0; } capChunks(n, cap).forEach(x => out.push(x)); return; }
    if(cur + n > cap){ out.push(cur); cur = 0; }
    cur += n;
  });
  if(cur) out.push(cur);
  return out;
}
/* 💰 단가숨김 업체 (홍팀장 2026-08-31, 빅피쉬) — 카탈로그 쪽 noPrice()와 같은 뜻.
   이름을 달리 쓰는 건 catalog.html이 전역 const noPrice 를 이미 잡고 있어서다
   (같은 이름으로 또 선언하면 order.js가 통째로 안 돌아간다 — 발주가 죽는다). */
const amNoPrice = () => !!(typeof ME !== 'undefined' && ME && ME.noprice);
function priceText(p){
  if(amNoPrice()) return '단가 별도 안내';
  const c = p && p.price ? p.price.cur : null;
  if(c == null) return '';
  const tx = (p.tax && p.tax.indexOf('과세') >= 0 && p.tax.indexOf('면') < 0) ? '과세' : (p.tax ? '면세' : '');
  return won(c) + '원' + (tx ? ' · ' + tx : '');
}
function imgOf(p){
  try{
    const m = MEDIA['n:' + pkey(p.name)] || (p.url ? (MEDIA[(p.url.match(/(\d{5,})/) || [])[1]] || null) : null);
    return (m && m.img) ? thumbUrl(m.img) : '';
  }catch(e){ return ''; }
}
// 발주마감 — "연장마감 : 16시", "16시" 같은 표기에서 시(時)만 뽑는다
function cutHour(p){
  const m = S(p && p.cut).match(/(\d{1,2})\s*시/);
  return m ? parseInt(m[1], 10) : null;
}
/* ⏰ 마감 임박 — 그 상품 마감까지 NEAR_CUT_MIN 분 이하 남았다 (2026-09-29 홍팀장
   「2시 마감건 2시 다 돼서 발주하면, 이거 2시 마감건이라고 발주하고 담당한테 말하라고 알려줘」).
   막지 않는다 — 알리기만 한다. 넣은 뒤 담당자가 창고에 바로 챙겨야 들어간다. 한국 시간으로 센다. */
const NEAR_CUT_MIN = 30;
function minsToCut(p){
  const h = cutHour(p);
  if(h == null) return null;
  const k = new Date(Date.now() + 9 * 3600 * 1000);
  return h * 60 - (k.getUTCHours() * 60 + k.getUTCMinutes());
}
function nearCut(p){ const m = minsToCut(p); return m != null && m > 0 && m <= NEAR_CUT_MIN; }
function nearCutMsg(p){
  return '⏰ ' + cutHour(p) + '시 마감 상품입니다 (마감 ' + minsToCut(p) + '분 전) — 발주 넣으신 뒤 담당자에게 '
    + '「' + cutHour(p) + '시 마감건 발주했다」고 꼭 말씀해 주세요. ' + TEL_HELP;
}
function isLate(p){
  const h = cutHour(p);
  if(h == null) return false;
  const now = new Date();
  return (now.getHours() > h) || (now.getHours() === h && now.getMinutes() > 0);
}

// ── 행 검증 ─────────────────────────────────────────────────────
/* 통과 못한 행이 하나라도 있으면 발주 버튼이 잠긴다. 이게 이 도구의 핵심이다. */
/* ✅ 마스터 승인 목록 — 상품키 → 정식 이름. 발주를 넣으면 비운다. */
let APPROVED = {};
const apprOk = p => !!(p && amMaster() && APPROVED[pkeyO(p.name)]);
function checkRow(r){
  const errs = [], warns = [];
  let apprWhy = '';                                  // 마스터가 승인으로 넘길 수 있는 사유(있으면 버튼)
  const res = findProd(r.name);
  const p = res.p;
  if(!S(r.name)) errs.push('상품명을 넣어주세요.');
  else if(!p){
    /* 🕓 장기 미입고로 품절처리된 상품은 업체 목록(ALL)에서 빠져 있어 «없는 상품명» 으로 나갔다 (2026-12-16 생물 방게 3kg —
       업체가 품절인 줄 모르고 «발주가 안 된다»고 문의). 이름이 완전히 같을 때만 품절이라고 말한다. */
    const g = goneOf(r.name);
    errs.push(g ? '🚫 품절 상품입니다 — 「' + g.n + '」 ' + goneMsg(g) + ' 재입고 문의: 010-2455-4156 홍찬화 팀장'
                : '카탈로그에 없는 상품명입니다. 아래에서 정확한 상품을 골라주세요.');
  }
  /* 🚫 예외로 뺀 상품은 대신 발주로도 못 나간다 (홍팀장 2026-08-28).
     마스터 화면에는 카드가 남아 있어(되돌리려고) 이름으로 찾아진다 — 여기서 막지 않으면
     "업체 화면엔 안 보이는데 우리가 넣어버리는" 일이 생긴다. */
  /* 🔐 단, 도구에서 열어준 상품은 예외에 걸려 있어도 받는다 (홍팀장 2026-09-10).
     카탈로그에 안 올리려고 예외로 뺀 물건을 [🔐 업체 전용 상품]으로 다시 열어준 것이라,
     여기서 막으면 **열어준 의미가 없다.** 업체 화면엔 아래 ℹ️ 안내가 대신 뜬다. */
  else {
    /* ✅ 마스터 승인 (2026-10-06 홍팀장 「사유 알려주고 그래도 불구하고 내가 발주 승인 누르면 발주 가능하게」)
       예외·재고 없음은 대신 발주(마스터)에서만 [✅ 발주 승인]으로 넘길 수 있다. 업체 화면은 그대로 막는다.
       승인은 상품 이름 단위로 이 화면에만 남고, 서버(doSubmit)도 마스터가 보낸 승인 목록만 믿는다. */
    const why = [];
    if(typeof isExc === 'function' && isExc(p.name) && !vonlyOpen(p.name))
      why.push(amMaster() ? (goneOf(p.name) ? '🚫 품절처리된 상품 (장기 미입고' + (goneOf(p.name).last ? ', 마지막 입고 ' + goneMd(goneOf(p.name).last) : '') + ')' : '🚫 예외로 빼놓은 상품 (오늘 판매 안 함)') : '🚫 예외로 빼놓은 상품입니다 — 오늘 판매하지 않습니다. 판매하려면 카탈로그에서 [↩ 판매 재개]를 먼저 누르세요.');
    /* 🚫 재고 없음 — 발주도 막는다 (2026-09-29 홍팀장 "0개는 발주도 막는다"). 서버(doSubmit)도 한 번 더 막는다. */
    else if(zeroNow(p))
      why.push(amMaster() ? '🚫 재고 없음 (수량 웹 잔여 0)' : p.gone ? '🚫 품절 상품입니다 — 재입고 문의: 010-2455-4156 홍찬화 팀장' : '🚫 재고 없음 — 지금 수량이 없는 상품입니다. 수량 문의: 010-2455-4156 홍찬화 팀장');
    /* 🧑‍💼 마스터(대신 발주)는 재고 없음으로 막지 않는다 (2026-11-03 홍팀장 「발주 넣을 때는 수량 신경 쓰지 말고
       일단 넣으라고 했지, 내가 보고 넣는데 왜 막냐」). 알려만 주고 그대로 넣는다 — 서버로도 승인 목록에 실어 보낸다.
       🚫 예외(오늘 판매 안 함)는 그대로 [✅ 발주 승인]을 거친다. 업체 화면은 예전대로 막는다. */
    if(amMaster() && why.length && !(typeof isExc === 'function' && isExc(p.name) && !vonlyOpen(p.name))){
      warns.push('ℹ️ 수량 웹 잔여 0 — 마스터 발주라 그대로 넣습니다');
      why.length = 0;
    }
    if(why.length){
      if(apprOk(p)) warns.push('✅ 마스터 승인으로 넣습니다 — ' + why.join(' · '));
      else errs.push(why.join(' · ') + (amMaster() ? ' — 그래도 넣으려면 [✅ 발주 승인]' : ''));
    }
    /* 🐟 홍어는 삭힘정도가 없으면 창고가 출고를 못 한다 (홍팀장 2026-09-02).
       경고로 두면 그냥 지나쳐 발주가 나가버린다 — 막는다. */
    if(!why.length || apprOk(p)){
      if(needAge(p.name) && !ageOf(r.name))
        errs.push('🐟 삭힘정도를 골라주세요 — 삭힘정도가 없으면 출고되지 않습니다.');
    }
    apprWhy = (why.length && amMaster()) ? why.join(' · ') : '';
  }

  /* 🦴 뼈·머리를 적어 왔는데 민장 민물장어 다섯 개가 아니면 — 막지는 않되 그 요청이 빠진다는 걸 말한다.
     조용히 떼어 버리면 업체는 넣어 달라고 한 줄 알고 기다린다. */
  if(p && hasBone(r.name) && !canBone(p.name))
    warns.push('🦴 「뼈·머리 포함」은 민장 민물장어(갓성비·통실·특왕 1kg, 프리미엄 2kg, 민물장어 1kg)만 됩니다 — 이 상품은 빼고 넣습니다.');
  /* ✂️ 소분 상품인데 소분 요청이 없으면 경고 — 막지는 않는다. 소분 상품이 아닌데 적어 왔으면 빠진다는 걸 말한다. */
  if(p && needSobun(p.name)){
    const kg = sobunKg(p.name, r.qty);
    if(kg > SOBUN_MAX_KG)
      warns.push('✂️ 소분 불가 — 총 ' + kg + 'kg 입니다. 소분은 ' + SOBUN_MAX_KG + 'kg 까지만 되고, 그 이상은 대봉으로 나갑니다.');
    else if(r._noSobun && !hasSobun(r.name))
      warns.push('⚠️ 소분 안 함 — 대봉으로 나갑니다.');
    else if(!hasSobun(r.name))
      warns.push('✂️ 소분 요청 안 하시면 대봉으로 나갑니다 — 소분이 필요하면 아래 [✂️ 소분 요청]을 눌러주세요.');
  }
  if(p && hasSobun(r.name) && !needSobun(p.name))
    warns.push('✂️ 이 상품은 소분 대상이 아니라 「소분 요청」은 빼고 넣습니다.');
  // 🐟 카탈로그에서 내린 상품을 받아주는 경우 — 무엇을 감안하는 것인지 그 자리에서 알린다
  if(p && p.offcat) warns.push('ℹ️ ' + (p.note || (p.vonly ? VONLY_NOTE : OFFCAT_NOTE)));
  // 카탈로그에도 이름이 있는 상품을 도구로 열어둔 경우(=예외로 빼둔 것을 다시 연 것)도 같은 안내
  else if(p && vonlyOpen(p.name)) warns.push('ℹ️ ' + VONLY_NOTE);

  if(r._cnt > 1) errs.push('🔢 원문은 「' + S(r._raw) + '」 — ' + r._cnt + (r._cntU || '') + '를 어떻게 넣을지 아래에서 골라주세요.');
  const q0 = parseInt(D(r.qty), 10);
  const nx = tailMult(r.name);                     // ✖ 상품명 끝 *2 — 수량 칸이 비어 있으면 1건으로 본다
  if(!S(r.qty) && !nx) errs.push('수량을 넣어주세요.');
  else if(S(r.qty) && !(q0 > 0)) errs.push('수량은 1 이상 숫자로 넣어주세요.');
  const q = ((q0 > 0) ? q0 : (nx ? 1 : 0)) * (nx || 1);   // 이하 합포장·발주서는 곱한 수량으로
  if(nx > 1 && q > 0) warns.push('✖ 상품명 끝 *' + nx + ' — ' + nx + '개 묶음이라 수량을 ' + q + '개로 넣습니다'
    + ((q0 > 1) ? ' (수량 칸 ' + q0 + ' × ' + nx + '). 맞는지 확인해 주세요.' : '.'));

  if(!S(r.rcv)) errs.push('받는분 성함을 넣어주세요.');

  /* 업체명 칸에 **자기 업체명**을 적는 경우 (2026-08-24 에버몰).
     그 칸은 "송장에 다른 이름이 나가야 할 때만" 쓰는 칸이라, 자기 이름을 적으면
     같은 업체 발주가 어떤 건 9칸 어떤 건 10칸으로 갈린다. 알려주고 비운다. */
  if(S(r.biz) && ME && pkey(r.biz) === pkey(ME.name)){
    warns.push('ℹ️ 업체명 칸은 비워두셔도 됩니다 — ' + S(ME.name) + ' 으로 나갑니다.');
  }

  const ad = S(r.addr);
  if(!ad) errs.push('받는분 주소를 넣어주세요.');
  else if(ad.length < 10 || !/\d/.test(ad)) errs.push('주소가 너무 짧습니다. 건물·동·호수까지 넣어주세요.');

  const tel = D(r.tel), telFix = fmtTel(r.tel);
  if(!tel) errs.push('받는분 연락처를 넣어주세요.');
  else if(!telFix) errs.push('연락처를 다시 확인해 주세요 (' + tel.length + '자리). 010-0000-0000 처럼 넣어주시면 됩니다.');
  else if(telFix !== S(r.tel)){
    // 앞자리 0이 빠진 채로 들어온 건은 왜 바뀌었는지 분명히 말해준다 (엑셀이 숫자로 먹은 경우)
    warns.push(tel[0] !== '0'
      ? '☎ 앞자리 0이 빠져 있어 ' + telFix + ' 로 고쳤습니다. 맞는지 확인해 주세요.'
      : '☎ 연락처는 ' + telFix + ' 로 정리해서 넣습니다.');
  }

  if(p){
    if(isLate(p)) warns.push('⏰ ' + (whOf(p) || '이 창고') + ' 마감(' + S(p.cut) + ')이 지났습니다 — 내일 출고됩니다.');
    else if(nearCut(p)) warns.push(nearCutMsg(p));
    /* 📦 한 상자에 담기는 개수를 넘겼다 — **어떻게 나눠 넣는지까지** 말해준다 (홍팀장 2026-09-10).
       예전엔 "박스가 나뉩니다"까지만 알리고 발주서는 「x 26」 한 줄로 나갔다. */
    const lim = hapLimit(p.name);
    if(isFreeShip(p)){
      if(q > 1) warns.push('🚚 무료배송 상품이라 x 1 / ' + q + '건으로 나눠 출고합니다.');
    }
    else if(lim && q > lim) warns.push('📦 ' + p.name + ' 는 한 상자에 ' + lim + '개까지입니다 — '
      + capChunks(q, lim).join('+') + ' 로 나눠 넣습니다.');
  }
  return {p, errs, warns, cands: res.cands, qty: (q > 0 ? q : 0), apprWhy};
}

// ── 우리 양식으로 변환 ───────────────────────────────────────────
/* 주소·성함·연락처·송장업체명·창고가 모두 같으면 한 줄로 합친다(합포장).
   9칸과 10칸은 컬럼 수가 달라 섞어서 붙여넣으면 시트가 밀린다 → 블록을 나눠서 낸다. */
/* 지금 이 발주의 '주문처' — 마스터면 고른 업체, 업체면 자기 계정.
   발주서에 박히는 주문처이자 [받는분 = 주문 업체와 동일] 버튼이 퍼 오는 곳이다. */
function orderer(){
  if(amMaster()) return (FOR || {name:'', addr:'', phone:''});
  const me = (typeof ME !== 'undefined' && ME) ? ME : {name:'', addr:'', phone:''};
  const alt = altOf();   // 🏢 추가 사업자를 골랐으면 그 이름이 주문처(정산업체)
  return alt ? Object.assign({}, me, {name: alt.name, phone: alt.phone || me.phone, addr: alt.addr || me.addr}) : me;
}
function buildOut(){
  // 대신 발주(마스터)면 발주서에 박히는 주문처는 **고른 업체**다 — 마스터 계정이 아니라.
  const me = orderer();
  let groups = new Map();
  const notes = [];
  ROWS.forEach((r, i) => {
    const c = checkRow(r);
    if(c.errs.length || !c.p) return;
    const wh = whOf(c.p);
    /* 🔴 묶는 열쇠는 **발주서에 실제로 나가는 값**으로 (2026-10-27 다정한공간 O261027-007 — 알도루묵·양미리가 한 집인데 두 줄).
       아래 put 은 자기 업체명 송장명을 비우고, 빈 주문처 연락처를 출고지·계정 번호로 채운다. 그런데 열쇠는 원본 칸을 봐서
       「한 줄은 연락처 빈칸 / 한 줄은 계정 번호」 같은 차이만으로 다른 집으로 갈렸다 — 시트엔 똑같이 찍히는데 합포장이 안 됐다. */
    const kBiz = (S(r.biz) && pkey(r.biz) === pkey(me.name)) ? '' : S(r.biz);
    const kSh = kBiz ? shipOf(kBiz) : null;
    const kOtel = D(r.otel) || ((kBiz && vflag('emptyOtel') === 'rcv') ? D(r.tel) : '') || D(kSh && kSh.phone) || D(me.phone);
    const key = [pkey(kBiz), kOtel, S(r.rcv), addrKey(r.addr), D(r.tel), wh].join('');
    if(!groups.has(key)) groups.set(key, {biz:S(r.biz), otel:S(r.otel), rcv:S(r.rcv), addr:S(r.addr), tel:S(r.tel), msg:'', wh, items:[]});
    const g = groups.get(key);
    /* 🐟 발주서에 나가는 이름 = 카탈로그 정식 이름 + 고른 삭힘정도.
       합포장 한도·합포장 불가 판정은 괄호 없는 정식 이름(base)으로 봐야 한다 — 괄호가 붙으면 못 찾는다. */
    // 🦴 민장 민물장어는 (뼈,머리 포함)을 골랐으면 그 괄호도 달고 나간다 — 합포장·한도는 여전히 정식 이름(base)으로
    // ✂️ 소분 상품은 (소분 요청)을 눌렀으면 그 괄호도 — 소분 상품이 아니면 뗀다(checkRow 가 알린다), 총 8kg 넘으면 빼고 대봉(11-23)
    g.items.push({name:withSobun(withBone(withAge(c.p.name, needAge(c.p.name) ? ageOf(r.name) : ''), canBone(c.p.name) && hasBone(r.name)), needSobun(c.p.name) && hasSobun(r.name) && sobunOk(c.p.name, c.qty)), base:c.p.name, qty:c.qty, lim:hapLimit(c.p.name), free:isFreeShip(c.p), ri:i, msg:S(r.msg)});
    if(S(r.msg) && !g.msg) g.msg = S(r.msg);
    else if(HAP_YES && S(r.msg) && g.msg && g.msg !== S(r.msg)) notes.push((i+1) + '번 행: 같은 배송지에 배송메시지가 둘이라 첫 번째 것만 넣었습니다.');
  });

  /* 📦 합포장 후보 = 서로 다른 줄 2개 이상이 같은 집(받는분·주소·연락처·창고)으로 가는 묶음.
     묻기 전(HAP_YES=false)엔 줄마다 따로 나간다 — 묶는 건 [발주 넣기]에서 «합포장할까요?»에 [확인]했을 때만. */
  /* 🚫 업체 규칙 hap:'no' = 묻지도 묶지도 않는다, 늘 줄마다 따로 (2026-12-17 홍팀장 「대상수산 시키지도 않는데 왜 자꾸 합포장 하냐」 —
     대신 발주에서 [확인]을 이어 누르다 12-14·12-17 또 묶임). 다른 업체는 예전대로 묻는다. */
  const noHap = vflag('hap') === 'no';
  const hap = [];
  groups.forEach(g => {
    const rs = new Set(g.items.map(it => it.ri));
    if(rs.size > 1) hap.push({rcv:S(g.rcv), lines:g.items.map(it => itemText(it.name, it.qty))});
  });
  if((!HAP_YES || noHap) && hap.length){
    const g2 = new Map();
    groups.forEach((g, key) => {
      if(new Set(g.items.map(it => it.ri)).size <= 1){ g2.set(key, g); return; }
      g.items.forEach(it => {
        const k = key + '#' + it.ri;
        if(!g2.has(k)) g2.set(k, Object.assign({}, g, {msg:it.msg || '', items:[], _split:true}));
        g2.get(k).items.push(it);
      });
    });
    groups = g2;
  }

  // 합포장 후보인데 주소 표기만 달라 못 합친 경우를 잡아 알려준다(업체가 표기를 통일하게)
  // ⚠️ 위에서 «묻기 전이라 따로» 나눈 묶음(_split)은 주소가 같으니 세지 않는다
  const seen = new Map();
  groups.forEach(g => {
    if(g._split) return;
    const soft = (S(g.rcv) + '|' + D(g.tel) + '|' + g.wh);
    if(!seen.has(soft)) seen.set(soft, []);
    seen.get(soft).push(g.addr);
  });
  seen.forEach((list, k) => {
    if(list.length > 1) notes.push('같은 분(' + k.split('|')[0] + ')께 가는 건이 주소 표기가 서로 달라 합포장으로 묶지 않았습니다: ' + list.join(' / '));
  });

  const nine = [], ten = [], warn = [], merged = [], split = [];
  groups.forEach(g => {
    /* 🔢 같은 상품이 두 줄로 들어온 것 (홍팀장 2026-08-28 — 「점보 닭다리 1kg x 2 / 점보 닭다리 1kg x 2」).
       예전엔 그대로 이어붙여 발주서에 같은 상품이 두 번 나갔다. 창고가 두 번 읽을 표기다.
       → **수량을 합쳐 한 번만 적는다.** 다만 4개가 맞는지는 업체만 아니까 **경고로 반드시 알린다.**
       🔴 상품명이 완전히 같을 때만 합친다(§3-3). 1kg / 500g 처럼 규격이 다르면 각각 남는다.
       ⚠️ 합포장 한도(박스 분리)도 **합친 뒤 수량**으로 본다 — 나눠 적힌 걸 따로 세면 한도를 넘겨도 안 걸린다. */
    const items = [];
    g.items.forEach(it => {
      const hit = items.find(m => pkey(m.name) === pkey(it.name));
      if(hit){ hit.qty += it.qty; hit.parts.push(it.qty); }
      else items.push({name:it.name, base:it.base, qty:it.qty, lim:it.lim, free:it.free, parts:[it.qty]});
    });
    /* 합쳤다는 말은 **보는 사람에 따라 다르다** (홍팀장 2026-08-28).
       대신 발주면 답을 아는 사람은 업체다 → "업체에 확인해 주세요".
       업체가 직접 넣는 중이면 답을 아는 사람이 지금 화면 앞에 있다 → 보내기 직전에 그 자리에서 묻는다. */
    items.forEach(it => {
      if(it.parts.length > 1){
        merged.push({name:it.name, base:it.base, parts:it.parts.slice(), qty:it.qty, rcv:S(g.rcv)});
        warn.push('🔢 ' + it.name + ' — 같은 상품이 ' + it.parts.length + '줄(' + it.parts.join('+') + ')이라 '
          + 'x ' + it.qty + ' 로 합쳤습니다. ' + it.qty + '개가 맞는지 '
          + (amMaster() ? '업체에 확인해 주세요.' : '확인해 주세요.'));
      }
    });
    // (한도 초과 경고는 아래에서 **실제로 나눈 결과**와 함께 낸다 — 같은 말을 두 번 하지 않는다)
    const tel = fmtTel(g.tel) || g.tel;                     // 받는분 연락처는 하이픈 넣어 정리
    const myTel = fmtTel(me.phone) || S(me.phone);          // 주문처 연락처도 같은 규칙
    // 자기 업체명을 적은 건 10칸으로 치지 않는다 — 같은 업체 발주가 날마다 갈리는 원인 (2026-08-24)
    const biz = (S(g.biz) && pkey(g.biz) === pkey(me.name)) ? '' : S(g.biz);
    /* 🏷 출고지에 저장해둔 연락처가 있으면 **그 번호로 나간다** (홍팀장 2026-09-03).
       한상***으로 찍힌 송장에 용감***의 번호가 나가면 그쪽이 전화를 못 받는다.
       저장된 게 없으면 예전대로 주문처(계정) 연락처로 나간다 — 발주를 막지는 않는다. */
    const sh = biz ? shipOf(biz) : null;
    const fTel = S(g.otel);                                 // ☎ 파일에 적혀 온 그 채널의 주문 연락처
    /* ☎ 주문처 연락처 규칙 (홍팀장 2026-09-15 확정 — "번호가 채워져 있으면 그걸 써, 비어 있는 것만 생각하면 된다"):
         ① 파일에 번호가 있으면 그 번호  ② 비어 있으면 원래 업체(주문처) 연락처
         ③ 예외는 **업체 규칙(Supabase vendor_rules)의 emptyOtel:'rcv'** 인 업체만 — 비어 있으면 받는분 연락처 (티알에스큐).
       🔴 업체 특성은 코드에 박지 말고 그 업체 규칙에 저장한다. 처음엔 「주문처=받는분이면 받는분 번호」를 모든 업체 공통으로 박았다가 질책받았다. */
    const rcvTel = (!fTel && biz && vflag('emptyOtel') === 'rcv') ? tel : '';
    const oTel = fTel ? (fmtTel(fTel) || fTel)
                : rcvTel ? rcvTel
                : (sh && S(sh.phone)) ? (fmtTel(sh.phone) || S(sh.phone))
                : myTel;
    /* 🔒 주소는 거래처 표의 "안 씀" 규칙을 먼저 통과해야 실린다 (홍팀장 2026-09-04).
       출고지 업체가 안 쓰는 곳이면 주문처 주소로 **폴백하지 않는다** — 빈칸이 답이다. */
    const oAddr = (sh && S(sh.addr)) ? outAddr(biz, sh.addr) : outAddr(me.name, me.addr);
    const put = prod => {
      if(biz) ten.push([me.name || '', biz, addrNoSlash(oAddr), oTel, '', prod, g.rcv, addrNoSlash(g.addr), tel, g.msg]);
      else    nine.push([me.name || '', addrNoSlash(outAddr(me.name, me.addr)), fTel ? (fmtTel(fTel) || fTel) : myTel, '', prod, g.rcv, addrNoSlash(g.addr), tel, g.msg]);   // 📮 업체번호 양식: 업체명 없이 번호만 적어도 그 번호
    };
    /* 📦 한 상자에 못 담는 만큼 **발주서에서부터 줄을 나눈다.**
       ① 합포장 안 되는 상품은 1개씩 (홍팀장 2026-08-28 — 참치 오마카세 한판)
       ② 합포장 한도가 있는 상품은 그 개수씩 (홍팀장 2026-09-10 — 「활 새우 500g」 합포장 10개에
          26개가 들어왔다: "10 10 6으로 나누든 해서 발주 분리한다고 말해 줬어야 하는 거 아니냐").
       예전엔 ②를 경고만 하고 「x 26」 한 줄로 내보냈다 — 창고는 적힌 대로 담으므로 결국 사람이 손으로 나눴다.
       ⚠️ 나누는 셈은 checkRow 경고와 같은 capChunks 를 쓴다. 두 곳이 갈리면 화면 말과 발주서가 어긋난다. */
    const solo = [], rest = [];
    items.forEach(it => {
      /* 🔴🔴 2026-09-14 홍팀장 확정 — 1개씩 나누는 건 **단독(무) 무료배송 상품만.** 「합포장 안 되는 상품」 목록(NOHAP)으로 나누지 않는다.
         "단독(무)에 있는 상품만 그렇게 하라고 했지 온 동네방네 합포장을 풀고 있어" / "비만 바다장어는 합포장이 되는 건데".
         그 목록은 8/28 [합포장 안 됨으로 지정] 버튼으로 쌓였다(원비씨가 바다장어 2종을 눌러 넣음) — 버튼도 숨겼다.
         ⚠️ 이날 한 번 끈 뒤 말을 거꾸로 알아듣고 되살렸다가 다시 껐다. **되살리지 말 것.** 박스 한도(lim)로 나누기는 그대로. */
      const cap = it.free ? 1 : (it.lim || 0);
      // 🚚 무료배송은 1개여도 제 줄로 — 다른 상품 뒤에 「/」로 붙으면 창고가 한 상자로 묶는다
      if(it.free || (cap && it.qty > cap)) solo.push({name:it.name, base:it.base, qty:it.qty, cap:cap, free:it.free, parts:it.parts});
      else rest.push(it);
    });
    if(rest.length) put(rest.map(it => itemText(it.name, it.qty)).join(' / '));
    solo.forEach(it => {
      // 두 줄 이상이 합쳐진 거면 원본 줄 단위로(packParts), 아니면 한도대로(capChunks). 무료배송은 늘 1개씩.
      const chunks = (!it.free && packParts(it.parts, it.cap)) || capChunks(it.qty, it.cap);
      chunks.forEach(n => put(itemText(it.name, n)));
      if(it.free && it.qty <= 1) return;
      warn.push(it.free
        ? '🚚 ' + it.name + ' — 무료배송 상품이라 x 1 / ' + it.qty + '건으로 나눠 넣었습니다.'
        : it.cap === 1
        ? '📦 ' + it.name + ' — 합포장이 안 되는 상품이라 ' + it.qty + '줄로 나눠 넣었습니다.'
        : '📦 ' + it.name + ' — 한 상자에 ' + it.cap + '개까지라 ' + chunks.join('+') + ' 로 '
          + chunks.length + '줄로 나눠 넣었습니다.');
      split.push({name:it.name, qty:it.qty, cap:it.cap, chunks:chunks.slice(), rcv:S(g.rcv)});
    });
  });
  return {nine, ten, notes, warn, merged, split, hap: noHap ? [] : hap};
}
const tsv = rows => rows.map(r => r.join('\t')).join('\n');

// ── 화면 ────────────────────────────────────────────────────────
function css(){
  if(document.getElementById('ordcss')) return;
  const s = document.createElement('style');
  s.id = 'ordcss';
  s.textContent = `
.ordwrap{margin-top:12px}
.ordbar{display:flex;gap:7px;flex-wrap:wrap;margin:10px 0}
.ordb2{border:1.5px solid var(--line);background:var(--card);color:var(--ink);padding:8px 14px;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit}
.ordb2:hover{border-color:var(--accent);color:var(--accent-d)}
.ordb2.pri{background:var(--accent);border-color:var(--accent);color:#fff}
.ordb2.pri:disabled{background:var(--chip);border-color:var(--line);color:var(--muted);cursor:not-allowed}
.ordbox{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:13px 15px;box-shadow:var(--shadow);margin-bottom:12px}
.ordbox h3{font-size:13px;font-weight:800;margin-bottom:8px;letter-spacing:-.3px}
.ordbox .hint{font-size:11.5px;color:var(--muted);line-height:1.6}
.ordtip{margin:8px 0;padding:9px 12px;border-radius:10px;background:var(--chip);border:1px solid var(--line);font-size:12.5px;font-weight:700;line-height:1.55;color:var(--ink)}
.ordtip span{display:block;margin-top:3px;font-size:11.5px;font-weight:600;color:var(--muted);line-height:1.6}
.ordtip span b{color:var(--ink)}
.ordtip.big{font-size:15px;font-weight:800;letter-spacing:-.3px;background:var(--soft);border:2px solid var(--accent);color:var(--accent-d);padding:12px 14px}
.ordtip.big span{font-size:12.5px;color:var(--accent-d);font-weight:600;opacity:.9}
.ordtip.big span b{color:var(--accent-d)}
@media(prefers-color-scheme:dark){.ordtip.big{color:var(--accent)}.ordtip.big span,.ordtip.big span b{color:var(--accent)}}
.ordme{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:13px}
.ordme b{font-weight:800}
.ordme .k{color:var(--muted);font-size:11.5px;display:block}
.ordin{border:1.5px solid var(--line);border-radius:9px;padding:8px 10px;font-size:13px;background:var(--card);color:var(--ink);outline:none;font-family:inherit;width:100%}
/* 📇 고른 업체 연락처·출고지 즉석 수정 (홍팀장 2026-08-25) — 비어 있으면 저절로 펼쳐진다 */
.ordfix{margin-top:9px;border:1px dashed var(--line);border-radius:10px;padding:9px 11px;background:var(--bg)}
.ordfix[open]{border-style:solid}
.ordfix>summary{cursor:pointer;font-size:12.5px;font-weight:700;color:var(--ink);list-style:none}
.ordfix>summary::-webkit-details-marker{display:none}
/* 🔎 대신 발주 — 업체 쳐서 찾기 목록 (드롭다운은 업체가 200곳 넘으면 못 고른다) */
.forlist{display:none;position:absolute;left:0;right:0;top:100%;z-index:30;margin-top:4px;background:var(--card);
  border:1.5px solid var(--line);border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.14);max-height:290px;overflow:auto}
.foritem{padding:9px 11px;font-size:13px;cursor:pointer;border-bottom:1px solid var(--line);line-height:1.45}
.foritem:last-child{border-bottom:none}
.foritem:hover{background:var(--soft)}
.foritem b{font-weight:800;display:block}
.foritem span{color:var(--muted);font-size:11.5px}
.foritem.none{cursor:default;color:var(--muted)}
.foritem.none:hover{background:none}
.foritem.none b{color:var(--up)}
.foritem span{display:block}
.ftag{font-size:10px;font-weight:800;padding:1px 6px;border-radius:20px;margin-left:6px;vertical-align:middle}
.ftag.on{background:var(--soft);color:var(--accent-d)}
.ftag.off{background:color-mix(in srgb,var(--gold) 16%,transparent);color:var(--gold)}
.fno{color:var(--up);font-weight:700}
@media(prefers-color-scheme:dark){.ftag.on{color:var(--accent)}}
.ordin:focus{border-color:var(--accent)}
.ordtblwrap{overflow-x:auto;border:1px solid var(--line);border-radius:var(--radius);background:var(--card);box-shadow:var(--shadow)}
table.ordtbl{border-collapse:collapse;width:100%;min-width:920px;font-size:12.5px}
table.ordtbl th{background:var(--chip);color:var(--muted);font-size:11px;font-weight:800;padding:7px 8px;text-align:left;border-bottom:1px solid var(--line);white-space:nowrap}
table.ordtbl td{border-bottom:1px solid var(--line2);padding:5px 6px;vertical-align:top}
table.ordtbl tr.bad td{background:color-mix(in srgb,var(--up) 7%,transparent)}
table.ordtbl input{width:100%;border:1.5px solid transparent;border-radius:7px;padding:6px 7px;font-size:12.5px;background:transparent;color:var(--ink);outline:none;font-family:inherit}
table.ordtbl input:focus{border-color:var(--accent);background:var(--card)}
table.ordtbl tr.bad input{border-color:color-mix(in srgb,var(--up) 35%,transparent)}
.ordnum{color:var(--muted);font-size:11px;padding-top:12px !important;text-align:center;width:30px}
.orddel{border:none;background:none;color:var(--muted);cursor:pointer;font-size:14px;padding:6px}
.orddel:hover{color:var(--up)}
.orderr{font-size:11.5px;color:var(--up);font-weight:700;line-height:1.6;padding:2px 8px 8px}
.ordwarn{font-size:11.5px;color:var(--gold);font-weight:700;line-height:1.6;padding:2px 8px 8px}
/* 📂 파일 끌어다 놓는 자리 */
.ordcvdrop{border:1.5px dashed var(--line);border-radius:10px;padding:12px;text-align:center;font-size:12px;color:var(--muted);margin-bottom:8px;transition:.15s}
.ordcvdrop.on{border-color:var(--accent);color:var(--accent-d);background:rgba(45,140,85,.07)}
/* 🔄 업체 양식 변환 결과 — 변환기의 원문 대조 바를 그대로 옮겨 담는다(누락 감지가 여기 뜬다) */
.ordrecon{font-size:12px;line-height:1.7;margin-top:8px;padding:9px 11px;border-radius:9px;border:1px solid var(--line);background:var(--card)}
.ordrecon.ok{border-color:#a9d5bb;background:rgba(45,140,85,.08)}
.ordrecon.bad{border-color:#e8b4b4;background:rgba(200,40,40,.08)}
.ordrecon.warn{border-color:#e8cfa0;background:rgba(190,140,20,.10)}
.ordrecon b{font-weight:800}
.ordrecon .recon-list{margin-top:6px;font-size:11.5px;line-height:1.75;word-break:break-all}
.ordrecon .recon-note,.ordrecon .recon-warn{margin-top:5px;font-size:11.5px}
.ordrecon .recon-warn{color:#c62828;font-weight:700}
.ordcand{padding:4px 8px 10px;display:flex;gap:7px;flex-wrap:wrap}
/* 🌙 color 를 안 주면 버튼은 브라우저 기본 검정 글씨 → 다크모드 폰에서 상품명이 안 보였다 (홍팀장 2026-09-02) */
.ordcd{display:flex;gap:8px;align-items:center;border:1.5px solid var(--line);border-radius:10px;padding:6px 10px 6px 6px;background:var(--card);color:var(--ink);cursor:pointer;font-family:inherit;text-align:left;max-width:290px}
.ordcd:hover{border-color:var(--accent)}
.ordcd.sold{cursor:default;border-style:dashed;background:var(--chip)}
.ordcd.sold:hover{border-color:var(--line)}
.ordcd.sold img{opacity:.5}
.ordcd.sold .nm,.ordcd.sold .pz{color:var(--muted)}
.ordcd .wh.soldwhy{display:block;color:var(--up);font-weight:700}
.ordcd img{width:40px;height:40px;border-radius:7px;object-fit:cover;background:var(--chip);flex:none}
.ordcd .nm{font-size:12.5px;font-weight:700;line-height:1.3;letter-spacing:-.3px}
.ordcd .pz{font-size:11.5px;color:var(--accent-d);font-weight:800;margin-top:2px}
.ordcd .wh{font-size:10.5px;color:var(--muted)}
.ordask{font-size:11.5px;color:var(--muted);padding:0 8px 9px;line-height:1.6}
/* 🔎 직접 찾기 — 후보가 빗나갔을 때의 마지막 출구라 눈에 띄어야 한다 */
.ordfind{padding:0 8px 10px}
.ordfindin{width:100%;max-width:420px;border:1.5px solid var(--accent);border-radius:9px;padding:8px 11px;
  font-size:12.5px;background:var(--card);color:var(--ink);font-family:inherit;outline:none}
.ordfindin::placeholder{color:var(--muted);font-weight:600}
.ordfindin:focus{box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 18%,transparent)}
.ordfindn{font-size:11px;font-weight:800;color:var(--accent-d);margin:7px 0 0}
/* 📋 같은 이름 N줄 — 누르기 전에 몇 줄이 바뀌는지 알려주는 줄. 놓치면 안 되니 색을 준다 */
.ordsame{margin:0 8px 8px;padding:7px 10px;border-radius:9px;font-size:12px;line-height:1.6;font-weight:700;
  background:var(--soft);border:1.5px solid var(--accent);color:var(--accent-d)}
.ordfind .ordcand{padding:4px 0 0}
.ordfind .ordask{padding:7px 0 0}
.ordout{width:100%;min-height:90px;border:1.5px solid var(--line);border-radius:10px;padding:10px 12px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;background:var(--bg);color:var(--ink);white-space:pre;overflow-x:auto}
.ordnote{font-size:12px;color:var(--gold);font-weight:700;line-height:1.7}
.ordsum{font-size:12.5px;color:var(--muted);margin:8px 0 4px}
.ordsum b{color:var(--ink)}
/* 📅 날짜 구분 줄 — 목록이 날짜로 끊겨 보이게 (홍팀장 2026-09-07) */
.ordday{display:flex;align-items:center;gap:8px;margin:16px 0 2px;font-size:13px;font-weight:800;color:var(--ink)}
.ordday::after{content:"";flex:1;height:1px;background:var(--line)}
.ordday span{font-size:11.5px;font-weight:700;color:var(--muted)}
.ordbad{color:var(--up)}
.ordbox.srch{padding:11px 13px}
.ordb2.fbtn{padding:5px 13px;font-size:12px;border-radius:20px}
.ordb2.fbtn.on{background:var(--accent);border-color:var(--accent);color:#fff}
.opager{display:flex;gap:5px;justify-content:center;align-items:center;flex-wrap:wrap;margin:14px 0 4px}
.opager .ordb2{padding:6px 11px;font-size:12px}
.opager .ordb2.pg.on{background:var(--accent);border-color:var(--accent);color:#fff}
.opager .ordb2:disabled{opacity:.4;cursor:default}
.odots{color:var(--muted);font-size:12px;padding:0 2px}
/* 🏷 출고지 연락처 — 한 줄에 [이름][연락처][주소][저장] (홍팀장 2026-09-03) */
.shiprow{display:grid;grid-template-columns:minmax(96px,auto) 150px 1fr auto;gap:7px;align-items:center;margin-top:7px}
.shiprow b{font-size:13px;font-weight:800;color:var(--accent-d);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.shiprow .hint{grid-column:1/-1;margin:0}
@media(max-width:640px){.shiprow{grid-template-columns:1fr}}
.ordbox.cfg{border-style:dashed}
.cfgst{font-size:11.5px;font-weight:700;margin-left:8px;vertical-align:middle}
.cfgst.ok{color:var(--accent-d)}
.cfgst.bad{color:var(--up)}
@media(prefers-color-scheme:dark){.cfgst.ok{color:var(--accent)}}
/* 발주 내역 카드 — 보낸 건은 초록, 취소는 흐리게. 한눈에 구분돼야 중복 발주가 안 난다. */
.ordcard{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:13px 15px;box-shadow:var(--shadow);margin-bottom:12px}
.ordcard.sent{border:2px solid var(--accent);background:color-mix(in srgb,var(--soft) 55%,var(--card))}
.ordcard.dead{opacity:.55}
.ordhd{display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:9px}
.ordhd .ono{font-size:15px;font-weight:800;letter-spacing:-.3px;font-family:ui-monospace,Menlo,Consolas,monospace}
.ordhd .ometa{font-size:11.5px;color:var(--muted)}
.ordhd .ometa b{color:var(--ink)}
table.olist{min-width:640px}
table.olist td{font-size:12.5px;vertical-align:middle;padding:7px 8px}
table.olist td.pd{font-weight:700}
table.olist td.ad{max-width:280px;white-space:normal;line-height:1.4}
table.olist td.tl{font-family:ui-monospace,Menlo,Consolas,monospace;white-space:nowrap}
table.olist th.ck,table.olist td.ck{width:34px;text-align:center;padding-left:4px;padding-right:4px}
table.olist input[type=checkbox]{width:16px;height:16px;accent-color:var(--accent);cursor:pointer}
table.olist tr.xrow td{text-decoration:line-through;color:var(--muted)}
table.olist tr.erow td{background:color-mix(in srgb,var(--gold) 8%,transparent)}
table.olist input.ein{padding:6px 8px;font-size:12.5px;min-width:120px}
.qline{display:block;white-space:nowrap;line-height:2}
.qline b{color:var(--muted);font-weight:600;margin:0 1px}
input.qin{width:58px;padding:4px 6px;font-size:12.5px;text-align:center;display:inline-block}
table.olist td.ad input.ein{min-width:230px}
.lock{font-size:12px;opacity:.6}
.ordb2.done{background:var(--soft);border-color:var(--accent);color:var(--accent-d);font-weight:800;opacity:1;cursor:default}
.ordb2.warn{color:var(--up);border-color:color-mix(in srgb,var(--up) 35%,transparent)}
.ordb2.warn:hover{background:color-mix(in srgb,var(--up) 10%,transparent);color:var(--up)}
.ordst{font-size:11px;font-weight:800;padding:2px 8px;border-radius:20px;vertical-align:middle;margin-left:4px}
.ordst.new{background:var(--soft);color:var(--accent-d)}
.ordst.go{background:color-mix(in srgb,var(--gold) 16%,transparent);color:var(--gold)}
.ordst.no{background:color-mix(in srgb,var(--up) 12%,transparent);color:var(--up)}
.ordpaste{width:100%;min-height:120px;border:1.5px solid var(--line);border-radius:10px;padding:10px 12px;font-size:13px;background:var(--card);color:var(--ink);font-family:inherit;outline:none}
.ordpaste:focus{border-color:var(--accent)}
.ordb{margin-top:6px;width:100%;border:1.5px solid var(--accent);background:var(--soft);color:var(--accent-d);padding:6px 0;border-radius:9px;font-size:12px;font-weight:800;cursor:pointer;font-family:inherit}
.ordb:hover{background:var(--accent);color:#fff}
/* 🖼 상세페이지 만들기 — 발주담기 바로 밑. 주인공은 발주담기라 한 톤 낮춰 둔다 (홍팀장 2026-09-03) */
.mkb{margin-top:5px;width:100%;border:1.5px solid var(--line);background:var(--card);color:var(--muted);
  padding:5px 0;border-radius:9px;font-size:11.5px;font-weight:800;cursor:pointer;font-family:inherit}
.mkb:hover{border-color:var(--accent);color:var(--accent-d)}
/* 🚫 예외 등록 — 마스터에게만 보이는 버튼이라 눈에 덜 띄는 회색으로 (홍팀장 2026-08-28) */
.excb{margin-top:5px;width:100%;border:1.5px dashed var(--line);background:transparent;color:var(--muted);
  padding:5px 0;border-radius:9px;font-size:11.5px;font-weight:800;cursor:pointer;font-family:inherit}
.excb:hover{border-color:#c0392b;color:#c0392b;border-style:solid}
.excb.off{border-color:var(--accent);color:var(--accent-d);border-style:solid}
.excb.off:hover{background:var(--accent);color:#fff}
.excnote{margin-top:6px;padding:6px 0;text-align:center;border-radius:9px;font-size:11.5px;font-weight:800;
  color:#c0392b;background:rgba(192,57,43,.08)}
.excbar{background:#fff7f7;border:1px solid #e8b4b4;border-radius:var(--radius);padding:11px 14px;margin-bottom:11px;
  font-size:12.5px;line-height:1.7;color:#c0392b;font-weight:700}
.excbar .gh{display:inline-flex;gap:6px;align-items:center;background:#fff;border:1px solid #f0d4d4;
  border-radius:14px;padding:3px 6px 3px 10px;margin:4px 5px 0 0;font-size:12px}
.excbar .gh button{border:none;background:transparent;color:var(--accent-d);font-weight:800;cursor:pointer;font-family:inherit;font-size:12px}
/* 🔔 감춰둔 사이에 시트가 움직인 예외 상품 (홍팀장 2026-09-09) — 마스터 화면에만 뜬다 */
.excalert{margin-top:9px;background:#fff;border:1.5px solid #e8b4b4;border-radius:10px;padding:9px 12px;font-size:12.5px;color:#c0392b;font-weight:700}
.excmv{margin-top:7px;background:#fff8e6;border:1.5px solid #e6c66a;border-radius:9px;padding:8px 10px;
  font-size:12px;font-weight:800;color:#8a6100;line-height:1.6;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.excack{border:1px solid #d9b45a;background:#fff;color:#8a6100;font-weight:800;font-family:inherit;font-size:11.5px;
  border-radius:8px;padding:5px 10px;cursor:pointer;white-space:nowrap}
.excack:hover{background:#fdf3d8}
/* 🔔 새 발주 알림 — 오른쪽 아래 팝업 + 내역 카드 NEW 표시 (홍팀장 2026-08-24) */
.ordpop{position:fixed;right:16px;bottom:24px;z-index:120;background:var(--card);border:2px solid var(--accent);border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,.28);padding:13px 34px 12px 15px;max-width:330px;cursor:pointer;animation:ordpopin .25s;font-family:inherit}
@keyframes ordpopin{from{transform:translateY(14px);opacity:0}to{transform:none;opacity:1}}
.ordpop .opt{font-size:14px;font-weight:800;letter-spacing:-.3px;color:var(--ink)}
.ordpop .opl{font-size:12px;color:var(--muted);margin-top:5px;line-height:1.65}
.ordpop .opl b{color:var(--ink)}
.ordpop .oph{font-size:11px;color:var(--accent-d);font-weight:700;margin-top:7px}
@media(prefers-color-scheme:dark){.ordpop .oph{color:var(--accent)}}
.ordpop .opx{position:absolute;top:3px;right:5px;border:none;background:none;color:var(--muted);font-size:14px;cursor:pointer;padding:5px}
.onewb{font-size:10px;font-weight:800;color:#fff;background:var(--up);padding:2px 7px;border-radius:20px;margin-left:6px;vertical-align:middle}
/* 👀 누가 확인했나 (사장님 2026-08-25 — 찬화·원비 둘 다 눌러야 알림이 꺼진다) */
.ordst.wait{background:color-mix(in srgb,var(--up) 12%,transparent);color:var(--up)}
.ackline{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:9px;padding-top:9px;border-top:1px dashed var(--line);font-size:11.5px}
.ackline .ackok{color:var(--muted);font-weight:700}
.ackline .ackok b{color:var(--accent-d);font-weight:700}
.ackline .ackno{color:var(--up);font-weight:800}
.ordb2.ackb{margin-left:auto;border-color:var(--accent);color:var(--accent-d);font-weight:800}
.ordb2.ackb:hover{background:var(--accent);color:#fff}
.badnow{display:inline-block;margin-left:6px;font-size:10.5px;font-weight:800;color:#fff;background:#c0392b;padding:2px 7px;border-radius:5px;white-space:nowrap}
.ordb2.ocpb{margin-left:auto;padding:6px 12px;font-size:12px}
.ordb2.ocpb + .ordb2.ackb{margin-left:0}
`;
  document.head.appendChild(s);
}

let EDIT = false;   // 주문처 정보 수정 중인가
/* 🏢 추가 사업자 (2026-09-30 홍팀장 — 영성: 사업자 둘로 다 발주한다, 아이디를 하나 더 만들라 할 순 없다).
   고르면 그 사업자가 **정산업체**로 들어간다(송장명 칸과 다르다). 목록은 서버 ALT_BIZ, 마스터가 계정관리에서 고친다.
   🔴 발주를 넣으면 기본(로그인 업체)으로 되돌린다 — 다음 발주가 엉뚱한 사업자로 정산되지 않게(대신 발주의 FOR 와 같은 규칙). */
let ALTS = [], ASBIZ = '';
/* 🔁 고른 사업자는 계속 간다 (2026-10-30 홍팀장 — 강씨네밥상 kangsfood99). 처음 발주할 때 «이 사업자로 발주 맞으실까요?»로
   한 번 고르면 이 브라우저에 기억해서 다음 발주도 그 사업자로 나간다. 바꾸려면 위 「발주 사업자」 칸에서.
   (09-30 엔 발주 뒤 기본으로 되돌렸다 — 지금은 사업자마다 따로 쓰는 업체라 매번 고르게 하면 더 헷갈린다.)
   ➕ 사업자 추가는 **마스터만**(계정관리) — 업체 화면엔 «담당자에게 요청» 안내만. */
const ALT_PICK_KEY = 'ord_asbiz_v1';
function altPickGet(){ try{ const m = JSON.parse(localStorage.getItem(ALT_PICK_KEY) || '{}'); return (ME && m[ME.id] != null) ? m[ME.id] : null; }catch(e){ return null; } }
function altPickSet(v){ try{ const m = JSON.parse(localStorage.getItem(ALT_PICK_KEY) || '{}'); m[ME.id] = v; localStorage.setItem(ALT_PICK_KEY, JSON.stringify(m)); }catch(e){} }
async function loadAlts(){
  try{
    const j = await api('altbiz', {token: ME.token});
    ALTS = (j && j.list) || [];
    const saved = altPickGet();
    if(saved != null) ASBIZ = saved;
    if(ASBIZ && !ALTS.some(a => pkey(a.name) === pkey(ASBIZ))) ASBIZ = '';
    const box = document.getElementById('ordme');
    if(box && !EDIT){ box.outerHTML = meCard(); if(window.__bindMe) window.__bindMe(); }
  }catch(e){}
}
function altOf(){ return ASBIZ ? ALTS.find(a => pkey(a.name) === pkey(ASBIZ)) || null : null; }
function bizNow(){ const a = altOf(); return a ? a.name : ((typeof ME !== 'undefined' && ME) ? ME.name : ''); }
/* 🏢 «이 사업자로 발주 맞으실까요?» — 버튼으로 고른다. 고르면 기억(altPickSet). 닫으면 null(발주 안 넣음). */
function chooseBiz(){
  return new Promise(res => {
    const base = (typeof ME !== 'undefined' && ME) ? ME.name : '';
    const opts = [{v: '', n: base, t: '기본'}].concat(ALTS.map(a => ({v: a.name, n: a.name, t: ''})));
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px';
    ov.innerHTML = '<div style="background:#fff;border-radius:12px;max-width:420px;width:100%;padding:18px 18px 14px;box-shadow:0 8px 30px rgba(0,0,0,.25)">'
      + '<div style="font-weight:800;font-size:16px;margin-bottom:4px">🏢 이 사업자로 발주 맞으실까요?</div>'
      + '<div style="font-size:12.5px;color:#666;margin-bottom:12px">고르신 사업자로 정산·계산서가 나갑니다. 한 번 고르시면 다음 발주에도 계속 이 사업자로 들어가고, 위 「발주 사업자」 칸에서 언제든 바꾸실 수 있습니다.</div>'
      + opts.map((o, i) => '<button data-i="' + i + '" style="display:block;width:100%;text-align:left;padding:11px 12px;margin:6px 0;border:1.5px solid ' + (pkey(o.v) === pkey(ASBIZ) ? '#2b5cd6' : '#ddd') + ';border-radius:8px;background:#fafafa;font-size:14px;cursor:pointer">'
          + esc(o.n) + (o.t ? ' <span style="color:#888;font-size:12px">(' + o.t + ')</span>' : '') + '</button>').join('')
      + '<div style="text-align:right;margin-top:8px"><button data-x="1" style="padding:7px 14px;border:0;background:#eee;border-radius:6px;cursor:pointer">취소</button></div></div>';
    document.body.appendChild(ov);
    ov.onclick = e => {
      const b = e.target.closest('button');
      if(!b && e.target !== ov) return;
      ov.remove();
      if(!b || b.dataset.x){ res(null); return; }
      const o = opts[+b.dataset.i];
      ASBIZ = o.v; altPickSet(o.v); res(o.v);
    };
  });
}
function altRow(){
  const base = (typeof ME !== 'undefined' && ME) ? ME.name : '';
  return '<div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--line,#e5e2dc)">'
    + (ALTS.length
        ? '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">'
          + '<span class="k" style="font-size:11.5px;color:var(--muted)">발주 사업자</span>'
          + '<select class="ordin" id="ord_asbiz" style="width:auto;min-width:160px">'
          + '<option value="">' + esc(base) + ' (기본)</option>'
          + ALTS.map(a => '<option value="' + esc(a.name) + '"' + (pkey(a.name) === pkey(ASBIZ) ? ' selected' : '') + '>' + esc(a.name) + '</option>').join('')
          + '</select></div>'
          /* ☎️ 추가 사업자 연락처는 업체가 직접 (2026-10-30 홍팀장) — 비우면 기본(로그인 업체) 연락처로 나간다 */
          + (altOf()
              ? '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:8px">'
                + '<span class="k" style="font-size:11.5px;color:var(--muted)">' + esc(altOf().name) + ' 연락처</span>'
                + '<input class="ordin" id="ord_altph" style="width:150px" inputmode="tel" value="' + esc(altOf().phone || '') + '" placeholder="' + esc((ME && ME.phone) || '') + '">'
                + '<button class="ordb2" id="ord_altphsave" style="padding:4px 10px;font-size:12px">저장</button>'
                + '<span class="hint" id="ord_altphmsg">' + (altOf().phone ? '' : '비우면 기본 연락처로 나갑니다') + '</span></div>'
              : '')
          + '<div class="hint" style="margin-top:6px">고르신 사업자로 <b>정산·계산서</b>가 나가고, 다음 발주에도 계속 유지됩니다. '
          + '송장에 다른 이름을 찍는 기능이 아닙니다 — 그건 아래 발주서 맨 앞 <b>업체명</b> 칸에 적으세요.</div>'
        : '')
    + '<div class="hint" style="margin-top:6px">🏢 사업자를 여러 개 쓰시나요? <b>사업자 추가는 담당자에게 요청</b>해 주세요. (010-2455-4156 홍찬화 팀장)</div>'
    + '</div>';
}
function meCard(){
  const me0 = (typeof ME !== 'undefined' && ME) ? ME : null;
  if(!me0) return '';
  const alt = (!EDIT && altOf()) || null;
  const me = alt ? {name: alt.name, phone: alt.phone || me0.phone, addr: alt.addr || me0.addr} : me0;
  // 출고지(주문처 주소)는 안 쓰는 업체가 있다 → 연락처만 필수 (사장님 2026-08-20)
  const need = EDIT || !S(me.phone);
  // 🔒 거래처 표에 "주소 안 씀"으로 약속된 업체 — 칸을 아예 잠근다. 채워도 발주서엔 안 실린다.
  const lock = noAddrClient(me.name);
  if(need){
    /* 문구는 사장님이 준 그대로 쓴다 (2026-08-25) — 바꿔 쓰지 말 것.
       업체가 이 칸을 그냥 지나쳐서 주문처 주소·연락처가 둘 다 빈 발주가 계속 들어왔다. */
    return '<div class="ordbox" id="ordme">'
      + '<h3>📇 업체 정보를 한 번만 넣어주세요</h3>'
      + '<div class="hint">발주서의 <b>주문처 연락처·출고지</b>로 들어갑니다.<br>'
      +   '<b>저장해 놓으시면 계속 해당 정보로 입력 됩니다.(수정 가능)</b></div>'
      + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">'
      + '<div><span class="k" style="font-size:11.5px;color:var(--muted)">업체명</span><input class="ordin" value="' + esc(me.name || '') + '" disabled></div>'
      + '<div><span class="k" style="font-size:11.5px;color:var(--muted)">주문처 연락처 <b style="color:var(--up)">*필수</b></span><input class="ordin" id="ord_ph" value="' + esc(me.phone || '') + '" placeholder="02-000-0000 / 010-0000-0000 / 1533-0000"></div>'
      + '<div style="grid-column:1/-1"><span class="k" style="font-size:11.5px;color:var(--muted)">주문처 주소 <b style="color:var(--accent-d)">(선택)</b></span>'
      +   (lock
            ? '<input class="ordin" id="ord_ad" value="" placeholder="이 업체는 주소를 쓰지 않기로 되어 있습니다" disabled>'
              + '<div class="hint" style="margin-top:5px">🔒 <b>주소를 쓰지 않는 업체</b>로 등록돼 있어 발주서에 출고지 주소가 나가지 않습니다.</div></div>'
            : '<input class="ordin" id="ord_ad" value="' + esc(me.addr || '') + '" placeholder="주소는 생략 가능합니다">'
              + '<div class="hint" style="margin-top:5px">주소는 생략 가능합니다. 송장에 주소를 노출하지 않으시려면 빈칸으로 두세요.</div></div>')
      + '</div>'
      + '<div class="ordbar" style="margin-bottom:0"><button class="ordb2 pri" id="ord_save">💾 저장</button>'
      + (EDIT ? '<button class="ordb2" id="ord_cancel">취소</button>' : '')
      + '<span class="hint" id="ord_msg" style="align-self:center"></span></div>'
      + '</div>';
  }
  return '<div class="ordbox" id="ordme">'
    + '<h3>📇 주문처 정보 <button class="ordb2" id="ord_edit" style="padding:3px 10px;font-size:11.5px;margin-left:6px">수정</button></h3>'
    + '<div class="ordme">'
    + '<div><span class="k">업체명(정산)</span><b>' + esc(me.name || '') + '</b></div>'
    + '<div><span class="k">연락처</span><b>' + esc(me.phone || '') + '</b></div>'
    + '<div><span class="k">출고지</span><b>' + (lock
        ? '<span style="color:var(--muted);font-weight:600">🔒 안 씀 (주소를 쓰지 않는 업체)</span>'
        : (S(me.addr) ? esc(me.addr) : '<span style="color:var(--muted);font-weight:600">안 씀 (비워두셔도 발주됩니다)</span>')) + '</b></div>'
    + '</div>'
    + (alt ? '<div class="hint" style="margin-top:6px;color:var(--up)">🏢 지금 <b>' + esc(alt.name) + '</b>(추가 사업자)로 발주합니다 — 정산업체명이 이 이름으로 들어갑니다.</div>' : '')
    + altRow()
    + '</div>';
}

/* 👥 어느 업체 발주인가 — 마스터 대신 발주 화면의 첫 칸.
   계정이 있는 업체는 골라 쓰고(주소·연락처가 자동으로 따라온다),
   카탈로그 계정이 아직 없는 업체는 직접 적는다. 둘 다 안 되면 발주 버튼이 잠긴다. */
function forCard(){
  const f = FOR || {};
  const manual = !!(f && f.manual);
  // 🔒 거래처 표에 "주소 안 씀"으로 약속된 업체는 마스터가 대신 넣을 때도 주소 칸이 잠긴다
  const lock = noAddrClient(f.name);
  if(CLIENTS === false){
    return '<div class="ordbox" id="ordfor">'
      + '<h3>⚠️ 발주 웹앱을 먼저 올려주세요</h3>'
      + '<div class="hint">지금 붙어 있는 웹앱은 <b>대신 발주를 모르는 옛 버전</b>입니다. 이대로 넣으면 정산업체명이 <b>마스터 계정 이름</b>으로 박혀 발주가 틀어지므로 잠가뒀습니다.<br>'
      + '<b>발주웹앱_AppsScript_최신코드.txt</b> 전체를 Apps Script 편집기에 붙여넣고 <b>새 버전으로 배포</b>한 뒤 이 화면을 새로고침해 주세요.</div></div>';
  }
  return '<div class="ordbox" id="ordfor">'
    + '<h3>👥 어느 업체 발주인가요?</h3>'
    + '<div class="hint">카톡·엑셀로 받은 발주를 <b>대신 넣는 화면</b>입니다. 고른 업체 이름·연락처·출고지가 그대로 발주서에 들어갑니다.</div>'
    /* 🔎 업체가 200곳이 넘어가면 드롭다운으로는 못 고른다(홍팀장 2026-08-21) → 쳐서 찾는다.
       ⚠️ input에 name을 넣지 않는다 — 크롬이 폼 필드로 보고 저장된 아이디를 꽂아버린다(2026-08-19 검색칸 사고). */
    + '<div style="margin-top:10px;position:relative">'
    /* ⏳ 목록이 아직 안 왔어도 **입력칸은 먼저 그린다** (홍팀장 2026-08-26: "로딩 걸리면서 좀 늦게 뜨거든").
       예전엔 목록이 도착해야 칸이 생겨서 그때까지 아무것도 칠 수 없었다. 지금은 먼저 쳐 두면
       목록이 도착하는 순간 그 글자로 후보가 뜬다(친 글자·커서는 view() 쪽에서 그대로 살린다). */
    +   '<input class="ordin" id="for_q" autocomplete="off" placeholder="업체명 또는 아이디를 치세요 (예: 청년수산 / mausel)" value="">'
    +   '<div id="for_list" class="forlist"></div>'
    +   '<div class="hint" style="margin-top:6px">'
    +     (CLIENTS ? '등록된 업체 ' + CLIENTS.length + '곳' : '⏳ 업체 목록 불러오는 중 — 먼저 치고 계셔도 됩니다')
    +   '</div>'
    + '</div>'
    + '<div class="ordbar" style="margin:8px 0 0"><button class="ordb2" id="for_manual">' + (manual ? '↩ 목록에서 고르기' : '✍️ 계정 없는 업체 직접 넣기') + '</button></div>'
    + (manual
        ? '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">'
          + '<div><span class="k" style="font-size:11.5px;color:var(--muted)">업체명(정산)</span><input class="ordin" id="for_nm" value="' + esc(f.name || '') + '" placeholder="세금계산서 나가는 상호"></div>'
          + '<div><span class="k" style="font-size:11.5px;color:var(--muted)">주문처 연락처</span><input class="ordin" id="for_ph" value="' + esc(f.phone || '') + '" placeholder="02-000-0000"></div>'
          + '<div style="grid-column:1/-1"><span class="k" style="font-size:11.5px;color:var(--muted)">출고지 주소 (선택)</span>'
          +   (lock
                ? '<input class="ordin" id="for_ad" value="" placeholder="이 업체는 주소를 쓰지 않기로 되어 있습니다" disabled>'
                  + '<div class="hint" style="margin-top:5px">🔒 거래처 표에 <b>주소 안 씀</b>으로 되어 있어 발주서에 출고지 주소가 나가지 않습니다.</div>'
                : '<input class="ordin" id="for_ad" value="' + esc(f.addr || '') + '" placeholder="안 쓰는 업체는 비워두세요">')
          + '</div>'
          + '</div>'
          /* 한 번 저장해두면 다음에 그 업체가 또 카톡으로 발주를 줘도 이름만 쳐서 불러온다
             (홍팀장 2026-08-21). 저장 안 해도 이번 발주는 그냥 나간다. */
          + '<div class="ordbar" style="margin:8px 0 0"><button class="ordb2 pri" id="for_save">💾 이 업체 저장</button>'
          + '<span class="hint" id="for_msg" style="align-self:center">저장해두면 다음부터 이름만 쳐서 불러옵니다</span></div>'
        : '')
    + (S(f.name)
        ? '<div class="ordme" style="margin-top:10px">'
          + '<div><span class="k">업체명(정산)</span><b>' + esc(f.name) + '</b></div>'
          + '<div><span class="k">연락처</span><b>' + (S(f.phone) ? esc(f.phone) : '<span style="color:var(--up)">⚠️ 넣어주세요 (필수)</span>') + '</b></div>'
          + '<div><span class="k">출고지</span><b>' + (lock
              ? '<span style="color:var(--muted);font-weight:600">🔒 안 씀 (주소를 쓰지 않는 업체)</span>'
              : (S(f.addr) ? esc(f.addr) : '<span style="color:var(--muted);font-weight:600">안 씀</span>')) + '</b></div>'
          + '</div>'
          + (manual ? '' : fixCard(f))
          + (manual ? '' : aliasCard(f))
        : '')
    + '</div>';
}

/* 🏷 이 업체 상품명 매칭 고치기 (홍팀장 2026-09-17 — "매칭되어 있는 거 수정할 수 있는 창을 만들어 주든지").
   한 번 고른 이름은 vendor_aliases 에 남아 다음부터 저절로 붙는다([[발주 별칭 학습]]). 편한 만큼,
   **잘못 배운 한 줄이 조용히 계속 따라다닌다** — 「임금님 5-6미 → …2kg」 처럼 이름 조각만 배운 것도 쌓인다.
   그래서 배운 것을 눈으로 보고 그 자리에서 고치거나 뗄 수 있어야 한다.
   ⚠️ 오른쪽은 **카탈로그 이름과 완전일치**만 저장한다(§3-3 추측 매칭 금지). 한 글자만 달라도 거절한다.
   ⚠️ 여기서 고쳐도 **이미 표에 들어온 줄은 안 바뀐다** — 파일을 다시 넣어야 새 매칭으로 읽는다. */
function aliasCard(f){
  if(!aliasReady()) return '';
  const rows = VALIAS_ROWS.slice().sort((a, b) => a.raw.localeCompare(b.raw));
  const dl = '<datalist id="alprods">'
    + (typeof ALL !== 'undefined' ? ALL : []).map(p => '<option value="' + esc(p.name) + '">').join('') + '</datalist>';
  return '<details class="ordfix" id="for_alias">'
    + '<summary>🏷 이 업체 상품명 매칭 ' + rows.length + '건 — 잘못 배운 것 고치기</summary>'
    + '<div class="hint">업체가 보낸 이름(왼쪽)을 우리 상품(오른쪽)으로 바꿔 읽습니다. '
    + '오른쪽을 고쳐 <b>[💾]</b>, 아예 안 쓰려면 <b>[🗑]</b>. 카탈로그 이름과 <b>한 글자라도 다르면</b> 저장되지 않습니다.<br>'
    + '고친 것은 <b>다음에 파일을 넣을 때부터</b> 적용됩니다 — 지금 표에 들어와 있는 줄은 그대로입니다.</div>'
    + (rows.length
      ? dl + rows.map(r =>
          '<div class="alrow" data-alraw="' + esc(r.raw) + '" style="display:flex;gap:6px;align-items:center;margin-top:7px;flex-wrap:wrap">'
          + '<span style="flex:1 1 200px;min-width:0;font-size:12.5px;word-break:break-all">' + esc(r.raw) + '</span>'
          + '<span style="color:var(--muted)">→</span>'
          + '<input class="ordin alnm" list="alprods" value="' + esc(r.name) + '" style="flex:1 1 230px;margin:0">'
          + '<button class="ordb2 alsave" type="button" title="이 매칭 저장">💾</button>'
          + '<button class="ordb2 warn aldel" type="button" title="이 매칭 지우기">🗑</button>'
          + '<span class="almsg" style="font-size:11.5px;color:var(--muted)"></span>'
          + '</div>').join('')
      : '<div class="hint" style="margin-top:6px">아직 배운 매칭이 없습니다.</div>')
    + '</details>';
}
function bindAlias(){
  const box = document.getElementById('for_alias'); if(!box) return;
  const who = () => S((FOR || {}).id || '');
  box.querySelectorAll('.alrow').forEach(row => {
    const raw = row.getAttribute('data-alraw');
    const inp = row.querySelector('.alnm'), msg = row.querySelector('.almsg');
    const save = row.querySelector('.alsave'), del = row.querySelector('.aldel');
    save.onclick = async () => {
      const nm = S(inp.value);
      if(!nm){ msg.textContent = '⚠️ 상품명을 넣어주세요'; return; }
      // 🔴 카탈로그에 그 이름이 실제로 있어야 저장한다 — 없는 이름을 배워두면 그 업체 발주가 계속 빨갛게 뜬다
      const f = findProd(nm);
      if(!f.p || pkey(f.p.name) !== pkey(nm)){ msg.textContent = '⚠️ 카탈로그에 그 이름이 없습니다'; inp.style.borderColor = '#dc2626'; return; }
      inp.style.borderColor = ''; save.disabled = true; msg.textContent = '저장 중…';
      try{
        await api('valiasset', { token: ME.token, accountId: amMaster() ? who() : '', raw, name: nm });
        VALIAS[pkey(raw)] = nm;
        const hit = VALIAS_ROWS.find(x => x.raw === raw); if(hit) hit.name = nm;
        msg.textContent = '✅ 저장했습니다';
      }catch(e){ msg.textContent = '⚠️ ' + e.message; }
      save.disabled = false;
    };
    del.onclick = async () => {
      if(!confirm('이 매칭을 지울까요?\n\n「' + raw + '」 는 다음부터 그대로 들어와 후보에서 다시 고르시게 됩니다.')) return;
      del.disabled = true; msg.textContent = '지우는 중…';
      try{
        await api('valiasset', { token: ME.token, accountId: amMaster() ? who() : '', raw, del: true });
        delete VALIAS[pkey(raw)];
        VALIAS_ROWS = VALIAS_ROWS.filter(x => x.raw !== raw);
        row.remove();
        const sm = box.querySelector('summary');
        if(sm) sm.textContent = '🏷 이 업체 상품명 매칭 ' + VALIAS_ROWS.length + '건 — 잘못 배운 것 고치기';
      }catch(e){ msg.textContent = '⚠️ ' + e.message; del.disabled = false; }
    };
  });
}

/* 📇 고른 업체의 연락처·출고지를 그 자리에서 채워 넣는 칸 (홍팀장 2026-08-25)
   계정은 있는데 연락처가 비어 있는 업체가 대부분이라(77곳 중 65곳) 발주가 거기서 막혔다.
   계정 시트를 따로 열어 고치면 어느 줄인지 찾다가 엉뚱한 줄을 건드린다 → 고른 자리에서 바로.
   저장을 누르면 웹앱 updclient 로 **계정 시트 I(연락처)·J(출고지)** 두 칸만 갱신한다.
   저장 안 하고 그냥 두면 이번 발주에만 쓰이고 시트는 그대로다.
   ⚠️ 직접 넣기(manual) 모드에는 안 붙인다 — 거긴 미가입 명부용 저장이 따로 있다. */
function fixCard(f){
  const need = !S(f.phone);
  const lock = noAddrClient(f.name);   // 🔒 주소 안 쓰는 업체는 계정 시트에도 주소를 넣지 않는다
  return '<details class="ordfix" id="for_fix"' + (need ? ' open' : '') + '>'
    + '<summary>' + (need
        ? '⚠️ <b>연락처가 비어 있습니다</b> — 여기서 바로 넣고 저장하세요'
        : '✏️ 연락처·출고지 고치기')
    + '</summary>'
    + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">'
    +   '<div><span class="k" style="font-size:11.5px;color:var(--muted)">주문처 연락처 <b style="color:var(--up)">필수</b></span>'
    +     '<input class="ordin" id="fix_ph" autocomplete="off" value="' + esc(f.phone || '') + '" placeholder="02-000-0000 / 010-0000-0000"></div>'
    +   '<div><span class="k" style="font-size:11.5px;color:var(--muted)">출고지 주소 (선택)</span>'
    +     (lock
            ? '<input class="ordin" id="fix_ad" autocomplete="off" value="" placeholder="이 업체는 주소를 쓰지 않기로 되어 있습니다" disabled>'
              + '<div class="hint" style="margin-top:5px">🔒 거래처 표에 <b>주소 안 씀</b>으로 되어 있습니다.</div>'
            : '<input class="ordin" id="fix_ad" autocomplete="off" value="' + esc(f.addr || '') + '" placeholder="안 쓰는 업체는 비워두세요">')
    +   '</div>'
    + '</div>'
    + '<div class="ordbar" style="margin:8px 0 0"><button class="ordb2 pri" id="fix_save">💾 계정 시트에 저장</button>'
    +   '<span class="hint" id="fix_msg" style="align-self:center">저장하면 다음부터 자동으로 따라옵니다</span></div>'
    + '</details>';
}

function view(){
  css();
  const master = amMaster();
  if(master && !CLIENTS && hasApi()){
    // 업체 목록은 화면을 그린 뒤 채운다 — 기다리게 하지 않는다
    /* 🔴 이 호출은 업체 목록을 받는 동시에 **웹앱이 대신 발주를 아는 버전인지** 확인하는 자물쇠다.
       구버전 웹앱은 'clients'를 모른다 → 그 상태로 발주를 넣으면 대상 업체 필드가 통째로 무시되고
       정산업체명이 마스터 계정 이름으로 박힌다. 그래서 실패하면 false로 두고 발주 버튼을 잠근다. */
    api('clients', {token: ME.token}).then(j => {
      CLIENTS = j.rows || [];
    }).catch(() => { CLIENTS = false; }).then(() => {
      const box = document.getElementById('ordfor');
      if(box){
        /* 🔴 목록이 도착했다고 치던 글자를 날리지 않는다 — 먼저 칠 수 있게 해놓고 지우면 더 나쁘다.
           카드를 다시 그린 뒤 값·커서를 되돌리고, 그 글자로 후보를 바로 띄운다. */
        const q0 = document.getElementById('for_q');
        const kept = q0 ? q0.value : '';
        const focused = !!(q0 && document.activeElement === q0);
        box.outerHTML = forCard(); bindFor();
        const q1 = document.getElementById('for_q');
        if(q1 && kept){
          q1.value = kept;
          if(focused){ q1.focus(); try{ q1.setSelectionRange(kept.length, kept.length); }catch(e){} }
          if(q1.oninput) q1.oninput();
        }
      }
      paint();
    });
  }
  if(!ROWS.length){ ROWS = loadDraft(); }
  if(!ROWS.length){ ROWS = [blank(), blank(), blank()]; }
  if(master) loadFor();
  // 📑 발주 화면을 열 때마다 업체 규칙·합포장 불가·🏷 별칭을 새로 받는다 — 낮에 바뀌어도 새로고침 없이 먹게
  // (별칭은 loadFor() 뒤에 받는다 — 마스터는 «고른 업체» 것이라 FOR 가 정해져야 누구 것인지 안다)
  if(hasApi() && ME && ME.token){ loadVRules(); loadNoHap(); loadVAlias(); if(!master) loadAlts(); }
  return subHead(master ? '🧾 대신 발주' : '🧾 발주하기',
                 master ? '카톡·엑셀로 받은 발주를 넣고 바로 당일 시트로 보냅니다'
                        : '카탈로그 상품을 담거나, 엑셀에서 복사해 붙여넣으세요')
    + '<div class="ordwrap">'
    + (master ? forCard() : meCard())
    + '<div class="ordbox">'
    +   '<h3>발주서</h3>'
    // 📢 안내는 업체가 실제로 읽어야 뜻이 있다 — 특히 업체명 칸은 가장 크게 (사장님 2026-08-20)
    +   '<div class="ordtip big">📮 <b>송장에 다른 이름으로 나가야 하는 업체만</b> 맨 앞 <b>업체명</b> 칸을 적어주세요.'
    +      '<span>택배 송장에 <b>지금 로그인하신 업체명이 아닌 다른 이름</b>이 찍혀야 하는 경우입니다. 필요 없으시면 <b>비워두세요</b> — 비워두시면 로그인하신 업체명으로 나갑니다.</span></div>'
    +   '<div class="ordtip">🔎 상품명은 <b>카탈로그에 있는 이름 그대로</b>여야 합니다.'
    +      '<span>헷갈리시면 카탈로그에서 <b>[+ 발주담기]</b>를 누르시면 정확한 이름이 그대로 들어갑니다.</span></div>'
    +   '<div class="ordtip">📦 같은 분께 가는 여러 상품은 <b>줄을 나눠</b> 적어주세요.'
    +      '<span>같은 주소 · 같은 창고 상품이면 발주 넣을 때 <b>합포장할지 여쭙니다</b>.</span></div>'
    /* 📂 파일 안내 (홍팀장 2026-09-01 나행상회).
       예전엔 업체한테 "칸 순서를 우리 양식으로 맞춰 오라"고 했다. 그래서 쇼핑몰에서 내려받은
       15칸짜리 파일을 그대로 올리면 칸이 통째로 밀려(상품명 자리에 주소, 받는분 자리에 상품명)
       한 줄도 못 썼다. 이제는 **맞출 필요가 없다** — 마스터 대신 발주가 쓰던 변환기를 업체도 쓴다. */
    +   '<div class="ordtip">📂 쓰시던 <b>엑셀 파일을 그대로 올리셔도</b> 됩니다.'
    +      '<span>엑셀(xlsx)·CSV 모두 됩니다. '
    +      (hasEngine()
        ? '<b>칸 순서를 맞추지 않으셔도 됩니다</b> — 쇼핑몰에서 내려받은 파일 그대로 올리시면 저희 양식으로 알아서 바꿔 읽습니다. 읽고 나면 아래 표에서 눈으로 확인하실 수 있습니다.'
        : '칸 순서만 <b>업체명 / 상품명 / 수량 / 성함 / 주소 / 연락처 / 배송메시지</b> 로 맞춰주세요. 위 <b>[📥 발주 양식 받기]</b>를 쓰시면 가장 확실합니다.')
    +      '</span></div>'
    +   '<div class="ordbar">'
    +     (hasEngine() ? '<button class="ordb2 pri" id="ord_conv">🔄 ' + (master ? '업체 양식 그대로 넣기' : '쓰시던 양식 그대로 넣기') + '</button>' : '')
    +     '<button class="ordb2" id="ord_tpl">📥 발주 양식 받기</button>'
    +     '<button class="ordb2" id="ord_tpl_tel" title="업체명 옆에 업체번호 칸이 있는 양식 — 적은 번호가 주문처 연락처로 나갑니다">📥 업체번호 양식 받기</button>'
    +     '<button class="ordb2' + (master || hasEngine() ? '' : ' pri') + '" id="ord_pick">📂 파일 넣기</button>'
    +     '<input type="file" id="ord_file" accept=".csv,.tsv,.txt,.xlsx,.xls" style="display:none">'
    +     '<button class="ordb2" id="ord_paste">📋 붙여넣기</button>'
    +     '<button class="ordb2" id="ord_add">+ 줄 추가</button>'
    +     '<button class="ordb2" id="ord_clr">🗑 전체 비우기</button>'
    +   '</div>'
    /* 🔄 받은 양식 그대로 — 발주서 변환기 엔진이 우리 양식으로 바꿔 표에 채운다.
       마스터(대신 발주)와 업체(직접 발주)가 **같은 엔진·같은 화면**을 쓴다 (홍팀장 2026-09-01):
       "마스터가 알고 있는 건 업체 발주도 공유 받아도 되잖아." — 맞다. 갈라놓을 이유가 없었다. */
    +   (hasEngine()
        ? '<div id="ord_convbox" style="display:none;margin-bottom:10px">'
        +   '<div class="ordtip big">🔄 <b>' + (master ? '업체가 보낸 그대로' : '쓰시던 파일 그대로') + '</b> 붙여넣으세요 — 카톡·엑셀·게시판 어느 양식이든 됩니다.'
        +     '<span>발주서 변환기(v' + (window.CONVERT.VERSION || '') + ')와 <b>같은 엔진</b>으로 읽습니다. 읽은 결과는 아래 표에 채워지고, 상품명이 안 맞으면 빨갛게 표시됩니다.</span></div>'
        // 📂 파일로 주는 업체는 파일째로 — 열어서 다시 복붙하는 건 두 번 일이다 (홍팀장 2026-08-24)
        +   '<div class="ordbar" style="margin-bottom:8px">'
        +     '<button class="ordb2 pri" id="ord_cvpick">📂 파일에서 읽기</button>'
        +     '<input type="file" id="ord_cvfile" accept=".csv,.tsv,.txt,.xlsx,.xls" style="display:none">'
        +     '<span class="hint" style="align-self:center">엑셀·CSV 그대로 / 카톡은 아래에 붙여넣기</span>'
        +   '</div>'
        +   '<div id="ord_cvdrop" class="ordcvdrop">여기에 <b>파일을 끌어다 놓아도</b> 됩니다</div>'
        +   '<textarea class="ordpaste" id="ord_cv" style="min-height:170px" placeholder="' + (master ? '업체가 카톡·메일·엑셀로 보낸 발주를' : '쇼핑몰에서 내려받은 표를') + ' 그대로 붙여넣으세요 (Ctrl+V)&#10;양식을 맞출 필요 없습니다 — 변환기가 읽습니다."></textarea>'
        +   '<div class="ordbar"><button class="ordb2 pri" id="ord_cvok">변환해서 표에 넣기</button>'
        +     '<button class="ordb2" id="ord_cvadd">기존 줄 아래에 이어붙이기</button>'
        +     '<button class="ordb2" id="ord_cvno">취소</button></div>'
        +   '<div id="ord_cvlog"></div>'
        + '</div>'
        : '')
    +   '<div id="ord_pastebox" style="display:none;margin-bottom:10px">'
    +     '<textarea class="ordpaste" id="ord_pt" placeholder="엑셀에서 표를 복사해 여기에 붙여넣으세요 (Ctrl+V)&#10;업체명 / 상품명 / 수량 / 받는분 성함 / 받는분 주소 / 받는분 연락처 / 배송메시지"></textarea>'
    +     '<div class="ordbar"><button class="ordb2 pri" id="ord_ptok">가져오기</button><button class="ordb2" id="ord_ptno">취소</button></div>'
    +   '</div>'
    /* 👤 받는분 = 주문 업체 (홍팀장 2026-08-25)
       반찬가게처럼 **사장님이 자기 가게로 받는** 발주가 흔하다. 그런 발주는 카톡에 상품·수량만 오고
       받는분 칸이 통째로 비어 온다 → 매번 손으로 옮겨 적던 것을 한 번에 채운다.
       ⚠️ 비어 있는 칸만 채운다 — 이미 적힌 받는분을 덮어쓰면 남의 주소로 나갈 수 있다. */
    +   '<div class="ordbar" style="margin:0 0 8px"><button class="ordb2" id="ord_self">👤 받는분 = 주문 업체와 동일</button>'
    +     '<span class="hint" id="ord_selfmsg" style="align-self:center">사장님이 자기 가게로 받는 발주면 눌러서 한 번에 채우세요 (빈 칸만)</span></div>'
    +   '<div class="ordtblwrap"><table class="ordtbl"><thead><tr><th></th>'
    +     HEADS.map((h, i) => '<th' + (i === 2 ? ' style="width:70px"' : (i === 0 ? ' style="color:var(--accent-d);min-width:120px"' : '')) + '>' + h + (i === 0 ? '<span style="display:block;font-weight:700;color:var(--accent-d)">송장에 다른 이름<br>나갈 때만</span>' : '') + '</th>').join('')
    +     '<th style="width:34px"></th></tr></thead><tbody id="ordbody"></tbody></table></div>'
    +   '<div id="ordsum" class="ordsum"></div>'
    +   '<div id="ordships"></div>'
    + '</div>'
    + '<div class="ordbox" id="ordoutbox"></div>'
    + '<div class="ordbox"><h3>도움이 필요하시면</h3><div class="hint">상품명이 안 맞거나 발주서가 만들어지지 않으면 <b>' + TEL_HELP + '</b> 으로 연락 주세요.</div></div>'
    + '</div>';
}

/* 후보 한 칸 — 이름·단가·창고·사진. 자동 후보와 직접 찾기가 **같은 버튼**을 쓴다.
   생김새가 다르면 "위에 뜬 건 추천이고 아래는 뭐지" 하고 한 번 더 망설인다. */
function candBtn(p, i){
  const im = imgOf(p);
  const card = nm => '<button class="ordcd" data-pick="' + esc(nm) + '" data-i="' + i + '">'
    + (im ? '<img src="' + esc(im) + '" alt="">' : '<img src="" alt="" style="visibility:hidden">')
    + '<span><span class="nm">' + esc(nm) + '</span>'
    + '<span class="pz">' + esc(priceText(p)) + '</span>'
    + (blockTag(p) ? '<span class="wh" style="color:#b91c1c;font-weight:700">' + esc(blockTag(p)) + ' — 고르면 [✅ 발주 승인]</span>' : '')
    + '<span class="wh">📦 ' + esc(whOf(p)) + (p.cut ? ' · ' + esc(p.cut) : '') + '</span></span></button>';
  /* 🦴 민장 민물장어는 「(뼈,머리 포함)」 카드를 바로 옆에 하나 더 붙인다 (홍팀장 2026-09-11 —
     "밑에 선택하는 상품명에 민물장어 (뼈,머리 포함) 이거 딸려 나오게"). 단가·창고는 같은 상품이다. */
  return card(p.name) + (canBone(p.name) ? card(withBone(p.name, true)) : '');
}

/* 🔎 직접 찾기 (사장님 2026-09-01)
   "아예 예상치도 못한 상품을 판 걸 수도 있지 않냐 — 여기도 없으면 검색창을 하나 만들어라."
   맞다. 위의 후보는 **글자가 겹칠 때만** 뜬다. 쿠팡 '마)이성500' 처럼 업체 코드로 들어오면
   겹치는 글자가 없어 후보가 통째로 빗나간다(실제로 도래창·돈뽈항정이 떴다).
   그때 이 칸이 없으면 업체는 발주를 하다 말고 카탈로그로 나갔다가 돌아와야 한다.
   🔴 여기서도 자동 선택은 없다(§1). 찾아서 **직접 누른** 것만 상품명이 된다.
   🚫 예외 상품은 안 보여준다 — sellable() 참고. */
const FIND = {};                     // 행 index → 직접 찾기에 친 글자
function clearFind(){ Object.keys(FIND).forEach(k => { delete FIND[k]; }); }
// 표 안에 같은 상품명이 몇 줄인가 — 일괄 수정 안내·적용이 같은 셈을 쓴다
// ⚖️ 무게(2k·1.5kg·500g)를 뺀 이름 — 무게만 다른 줄을 한 묶음으로 보려고 (2026-09-15 대상수산)
function nameNoKg(s){ return pkey(String(s || '').replace(/(\d+(?:\.\d+)?)\s*(kg|k|g)(?![a-z])/gi, '')); }
/* ⚖️ 이름 끝에 적힌 무게(kg) — 「… 2k」·「… 1.5kg」·「… 500g」. 없으면 0.
   후보를 고를 때 쓰던 것을 밖으로 뺐다 — 별칭으로 붙는 줄도 같은 셈을 써야 한다(2026-09-17). */
function kgOf(s){
  const all = [...String(s || '').matchAll(/(\d+(?:\.\d+)?)\s*(kg|k|g)(?![a-z])/gi)];
  if(!all.length) return 0;
  const m = all[all.length - 1], v = parseFloat(m[1]);
  return /^g$/i.test(m[2]) ? v / 1000 : v;
}
function sameName(name){
  const k = pkey(name);
  if(!k) return 0;
  const kw = nameNoKg(name);
  // 이름이 똑같은 줄 + 무게만 다르고 아직 상품이 안 잡힌 줄 (고르면 같이 바뀌는 범위와 똑같이 센다)
  return ROWS.filter(r => { const n = S(r.name); return pkey(n) === k || (kw && nameNoKg(n) === kw && !checkRow(r).p); }).length;
}
function findHits(kw, sold){                 // sold=true → 품절이라 못 넣는 것만 (업체 화면, 2026-12-21)
  const k = pkey(kw);
  if(k.length < 2) return [];
  const out = [];
  (sold ? soldList() : (typeof ALL !== 'undefined' ? ALL : []).filter(pickable)).forEach(p => {
    // 🔎 별칭 사전(search-syn.js)까지 쳐서 찾는다 — '꽃게'로 쳐도 숫게·대숫게가 나온다
    if(window.SEARCHSYN ? !SEARCHSYN.match(p.name, kw) : pkey(p.name).indexOf(k) < 0) return;
    out.push(p);
  });
  // 짧은 이름이 먼저 — 친 글자에 가까운 쪽이다 ('오징어' → '오징어 1kg' 이 '통통 생물 오징어 1kg' 보다 앞)
  return out.sort((a, b) => a.name.length - b.name.length).slice(0, 12);
}
function findResHtml(i){
  const kw = S(FIND[i]);
  if(pkey(kw).length < 2) return '';
  const hits = findHits(kw), sold = soldBlock(findHits(kw, true));
  if(!hits.length && sold) return '<div class="ordask">「' + esc(kw) + '」 — 지금 발주할 수 있는 상품이 없습니다.</div>' + sold;
  if(!hits.length) return '<div class="ordask">「' + esc(kw) + '」 로 찾은 상품이 없습니다 — 글자를 줄여서 다시 쳐보세요(예: 오징어). 그래도 없으면 ' + TEL_HELP + ' 으로 문의해 주세요.</div>';
  return '<div class="ordfindn">' + hits.length + '건 찾았습니다 — 눌러서 넣으세요</div>'
    + '<div class="ordcand">' + hits.map(p => candBtn(p, i)).join('') + '</div>' + sold;
}
function findBox(i){
  return '<div class="ordfind">'
    + '<input class="ordfindin" data-fs="' + i + '" value="' + esc(S(FIND[i])) + '"'
    + ' placeholder="🔎 여기에도 없나요? 상품명 일부를 쳐서 직접 찾으세요 (예: 오징어)">'
    + '<div class="ordfindres" data-fsres="' + i + '">' + findResHtml(i) + '</div>'
    + '</div>';
}

function rowHtml(r, i){
  const c = checkRow(r);
  const filled = FIELDS.some(f => S(r[f]));
  const bad = filled && c.errs.length > 0;
  let h = '<tr class="' + (bad ? 'bad' : '') + '" data-i="' + i + '">'
    + '<td class="ordnum">' + (i + 1) + '</td>'
    + FIELDS.map(f => '<td><input data-f="' + f + '" data-i="' + i + '" value="' + esc(r[f] || '') + '"'
        + (f === 'biz' ? ' placeholder="(비워두셔도 됩니다)"' : '')
        + (f === 'qty' ? ' inputmode="numeric"' : '')
        + (f === 'tel' ? ' inputmode="tel"' : '') + '>'
        /* 📮 업체번호 (2026-12-28 홍팀장 «엑셀에 넣었는데 왜 번호 안 떠? 하는 사람 있다 — 들어간 게 보여야 해»)
             표에 번호가 하나라도 있으면 업체명 칸 밑에 줄마다 보여 주고 고칠 수 있게 한다. 이 번호가 주문처 연락처로 나간다. */
        + (f === 'biz' && TELROWS ? '<div style="display:flex;align-items:center;gap:3px;margin-top:3px"><span style="font-size:11px;font-weight:800;color:var(--accent-d);white-space:nowrap">☎ 업체번호</span>'
            + '<input data-f="otel" data-i="' + i + '" value="' + esc(r.otel || '') + '" inputmode="tel" placeholder="비우면 계정 번호" style="font-size:12px;padding:2px 4px;' + (S(r.otel) ? 'background:rgba(31,111,214,.08);font-weight:700' : '') + '"></div>' : '')
        + '</td>').join('')
    + '<td><button class="orddel" data-del="' + i + '" title="이 줄 삭제">✕</button></td></tr>';
  const askAge = c.p && needAge(c.p.name);        // 🐟 홍어 줄은 고른 뒤에도 단계를 바꿀 수 있게 계속 펼쳐 둔다
  const askBone = c.p && canBone(c.p.name);       // 🦴 민장 민물장어 줄도 뼈·머리를 고를 수 있게 펼쳐 둔다
  const askSobun = c.p && needSobun(c.p.name);    // ✂️ 소분 상품 줄은 소분 요청을 넣고 뺄 수 있게 펼쳐 둔다
  if(filled && (c.errs.length || c.warns.length || askAge || askBone || askSobun ||(OPEN === i && c.cands.length))){
    h += '<tr class="' + (bad ? 'bad' : '') + '"><td></td><td colspan="7" style="padding-top:0">';
    if(c.errs.length) h += '<div class="orderr">⚠️ ' + c.errs.map(esc).join('<br>⚠️ ') + '</div>';
    if(c.warns.length) h += '<div class="ordwarn">' + c.warns.map(esc).join('<br>') + '</div>';
    /* ✅ 마스터 승인 버튼 — 사유를 확인창으로 한 번 더 보여 주고 누르면 이 상품을 넣을 수 있게 된다 */
    /* 🔢 원문 개수 확인 — 별칭이 「2세트」를 떼어 낸 줄 */
    if(r._cnt > 1){
      const b = parseInt(D(r.qty), 10) > 0 ? parseInt(D(r.qty), 10) : 1;
      h += '<div class="ordcand">'
        + '<button class="ordb2 pri" data-cnt="mul" data-i="' + i + '" style="margin:3px 5px 0 0">✖ 수량 ' + (b * r._cnt) + '개로 (' + b + ' × ' + r._cnt + ')</button>'
        + '<button class="ordb2" data-cnt="keep" data-i="' + i + '" style="margin:3px 5px 0 0">수량 ' + b + '개 그대로</button>'
        + '</div>';
    }
    if(c.apprWhy && c.p) h += '<div class="ordcand"><button class="ordb2' + (apprOk(c.p) ? '' : ' pri') + '" data-appr="' + i
      + '" style="margin:3px 5px 0 0">' + (apprOk(c.p) ? '↩ 승인 취소' : '✅ 발주 승인') + '</button></div>';
    /* 🐟 삭힘정도 고르기 — 고른 단계는 상품명 뒤에 (중수) 로 붙어 당일 시트까지 그대로 나간다.
       업체가 이미 「홍어 500g (중수)」로 적어 왔으면 그 단계가 눌린 채로 뜬다. */
    if(askAge){
      const cur = ageOf(r.name);
      h += '<div class="ordask">🐟 <b>삭힘정도</b>를 골라주세요' + (cur ? '' : ' — 없으면 출고되지 않습니다.') + '</div>'
        + '<div class="ordcand">'
        + AGE_LEVELS.map(a => '<button class="ordb2' + (a === cur ? ' pri' : '') + '" data-age="' + a
            + '" data-i="' + i + '" style="margin:3px 5px 0 0">' + a + '</button>').join('')
        + '</div>';
    }
    /* 🦴 민장 민물장어 뼈·머리 — 요청해야 넣어주는 물건이라 기본은 「빼기」다. 누르면 상품명 뒤 괄호만 갈아 끼운다. */
    if(askBone){
      const on = hasBone(r.name);
      h += '<div class="ordask">🦴 <b>뼈·머리</b>는 요청하셔야 넣어 드립니다 — 필요하면 「포함」을 눌러주세요.</div>'
        + '<div class="ordcand">'
        + '<button class="ordb2' + (on ? ' pri' : '') + '" data-bone="1" data-i="' + i + '" style="margin:3px 5px 0 0">🦴 뼈·머리 포함</button>'
        + '<button class="ordb2' + (on ? '' : ' pri') + '" data-bone="0" data-i="' + i + '" style="margin:3px 5px 0 0">빼기 (기본)</button>'
        + '</div>';
    }
    /* ✂️ 소분 요청 — 누르면 상품명 뒤에 「(소분 요청 드립니다)」가 붙어 발주서에 「… x 1 (소분 요청 드립니다)」로 나간다 */
    if(askSobun && sobunOk(c.p.name, r.qty)){   // 8kg 넘으면 버튼 없음(소분 불가 경고만)
      const on = hasSobun(r.name), off = !on && !!r._noSobun;
      h += '<div class="ordcand">'
        + '<button class="ordb2' + (on ? ' pri' : '') + '" data-sobun="1" data-i="' + i + '" style="margin:3px 5px 0 0">✂️ 소분 요청' + (on ? ' ✓' : '') + '</button>'
        + '<button class="ordb2' + (off ? ' pri' : '') + '" data-sobun="0" data-i="' + i + '" style="margin:3px 5px 0 0">소분 안 함 (대봉)' + (off ? ' ✓' : '') + '</button>'
        + '</div>';
    }
    if(!c.p && S(r.name)){
      /* 📋 같은 이름이 여러 줄 (홍팀장 2026-09-01)
         "새우를 새유로 올렸으면 이 사람 발주는 다 새유로 되어 있을 거 아니야."
         맞다. 업체가 자기 몰에 등록한 이름 하나가 틀리면 그날 발주 20줄이 전부 같이 틀린다.
         한 줄씩 20번 고르게 하면 그건 도구가 아니라 노동이다.
         🔴 그래도 **몰래** 20줄을 바꾸지는 않는다 — 누르기 **전에** 몇 줄이 같이 바뀌는지 먼저 말한다. */
      const same = sameName(r.name);
      if(same > 1) h += '<div class="ordsame">📋 <b>같은 이름이 ' + same + '줄</b> 있습니다 — 하나를 고르시면 <b>' + same + '줄이 한꺼번에</b> 바뀝니다.</div>';
      if(c.cands.length){
        h += '<div class="ordask">혹시 이 상품 말씀이신가요? '
          + (amNoPrice() ? '<b>상품명·창고를 꼭 확인</b>하시고 골라주세요.' : '<b>단가를 꼭 확인</b>하시고 골라주세요.')
          + '</div><div class="ordcand">'
          + c.cands.map(p => candBtn(p, i)).join('') + '</div>';
      }else{
        h += '<div class="ordask">비슷한 상품을 찾지 못했습니다 — 아래에서 직접 찾아보세요.</div>';
      }
      h += soldBlock(soldCands(r.name));   // 🚫 찾던 게 품절이면 그렇다고 말해 준다 (누를 수는 없음)
      h += findBox(i);
    }
    h += '</td></tr>';
  }
  return h;
}

/* ══════════════════════════════════════════════════════════════════
   🏷 출고지 연락처 (홍팀장 2026-09-03)
     "사업자는 하나인데 채널이 여러개인 애가 있어. 출고지명이 완비 / 월비 이런거야.
      그럼 완비도 연락처가 있고 월비도 연락처가 있겠지. 업체에서 이런경우 연락처를
      계속 넣어야 할거 아냐 — 사용하는 출고지명이랑 연락처 저장할 수 있게 해줘."
   ──────────────────────────────────────────────────────────────────
   10칸 발주는 「주문처명 | 출고지명 | 주문처주소 | 주문처연락처 | …」로 나간다.
   예전엔 출고지가 뭐든 **주문처 연락처가 계정 하나 값으로 고정**이라, 한상***으로 나간 송장에도
   용감***의 연락처가 찍혔다. 출고지마다 받는 전화가 다른데 한 번호로 나가면 그쪽이 전화를 못 받는다.

   저장 자리는 **업체 명부(CLIENTS)** 를 그대로 쓴다 — 담기는 게 「이름 · 연락처 · 주소」로 똑같고,
   출고지명은 실제로 송장에 찍히는 업체명이라 명부에 있는 게 자연스럽다. 새 표를 만들지 않는 편이
   ①서버를 안 건드리고 ②마스터가 그 이름으로 대신 발주도 할 수 있어 낫다.
   ⚠️ 명부는 마스터 화면에만 내려온다 — 그래서 이 카드도 마스터에게만 보인다. */
function shipOf(name){
  const k = pkey(S(name));
  if(!k || !Array.isArray(CLIENTS)) return null;
  return CLIENTS.find(c => pkey(S(c.name)) === k) || null;
}
// 지금 표에 적힌 출고지명들 — 자기(주문처) 이름은 10칸이 아니므로 뺀다
/* 🔴 2026-09-15 티알에스큐 — 파일에 「주문처 연락처」가 이미 들어 있는데 5곳 전부 "이 출고지 연락처 넣으라"고 물었다
   (홍팀장: "파일에 있잖아, 들어가 있는 거 사용해"). 번호가 이미 정해지는 이름은 묻지 않는다:
     ① 그 이름의 줄마다 파일에서 온 주문처 연락처(otel)가 있다 → 그 번호로 나간다
     ② 업체 규칙이 emptyOtel:'rcv'(티알에스큐) → 비어 있으면 받는분 연락처로 나간다(buildOut 참고) */
function shipsInRows(){
  const me = orderer(), out = [];
  const byName = new Map();
  const rcvRule = vflag('emptyOtel') === 'rcv';
  ROWS.forEach(r => {
    const b = S(r.biz);
    if(!b) return;
    if(S(me.name) && pkey(b) === pkey(me.name)) return;
    const k = pkey(b);
    if(!byName.has(k)) byName.set(k, {name:b, need:false});
    const telDecided = S(r.otel) || (rcvRule && S(r.tel));
    if(!telDecided) byName.get(k).need = true;
  });
  byName.forEach(v => { if(v.need) out.push(v.name); });
  return out;
}
function shipCard(){
  if(!amMaster()) return '';
  const list = shipsInRows();
  if(!list.length) return '';
  const rows = list.map(nm => {
    const s = shipOf(nm), tel = s ? S(s.phone) : '', ad = s ? S(s.addr) : '';
    const key = encodeURIComponent(nm);
    return '<div class="shiprow" data-ship="' + esc(nm) + '">'
      + '<b>' + esc(nm) + '</b>'
      + '<input class="ordin" id="sh_t_' + key + '" placeholder="이 출고지 연락처" value="' + esc(tel) + '">'
      + '<input class="ordin" id="sh_a_' + key + '" placeholder="출고지 주소 (선택)" value="' + esc(ad) + '">'
      + '<button class="ordb2" data-shipsave="' + esc(nm) + '">💾 저장</button>'
      + '<span class="hint" id="sh_m_' + key + '">' + (tel ? '저장돼 있습니다 — 이 번호로 나갑니다' : '아직 없습니다 — 넣어두면 다음부터 자동입니다') + '</span>'
      + '</div>';
  }).join('');
  return '<div class="ordbox" style="margin-top:10px"><h3>🏷 출고지 연락처</h3>'
    + '<div class="hint">사업자는 하나인데 <b>출고지(채널)가 여러 곳</b>인 업체입니다. 출고지마다 연락처를 저장해두면 '
    + '그 이름으로 나가는 발주에 <b>그 출고지 연락처</b>가 자동으로 들어갑니다. 저장 안 하면 주문처 연락처로 나갑니다.</div>'
    + rows + '</div>';
}
function paintShips(){
  const box = document.getElementById('ordships');
  if(!box) return;
  const focused = document.activeElement && document.activeElement.id;
  if(focused && /^sh_[ta]_/.test(focused)) return;   // 치는 중이면 다시 그리지 않는다
  box.innerHTML = shipCard();
}
async function saveShip(nm){
  const key = encodeURIComponent(nm);
  const t = document.getElementById('sh_t_' + key), a = document.getElementById('sh_a_' + key);
  const msg = document.getElementById('sh_m_' + key);
  const ph = t ? S(t.value) : '', ad = a ? S(a.value) : '';
  if(!ph){ if(msg) msg.textContent = '연락처를 넣어주세요.'; if(t) t.focus(); return; }
  const tel = fmtTel(ph) || ph;
  if(msg) msg.textContent = '저장 중…';
  try{
    const s = shipOf(nm);
    // 이미 명부에 있으면 그 줄을 고치고(updclient), 없으면 미가입 업체로 새로 올린다(saveclient)
    if(s) await api('updclient', {token: ME.token, id: s.id || '', name: nm, phone: tel, addr: ad});
    else  await api('saveclient', {token: ME.token, name: nm, phone: tel, addr: ad});
    if(Array.isArray(CLIENTS)){
      const i = CLIENTS.findIndex(c => pkey(S(c.name)) === pkey(nm));
      if(i >= 0){ CLIENTS[i].phone = tel; CLIENTS[i].addr = ad; }
      else CLIENTS.push({id:'', name:nm, phone:tel, addr:ad, owner:'', src:'출고지'});
    }
    toast('🏷 ' + nm + ' 연락처를 저장했습니다');
    paint();                                          // 미리보기가 그 자리에서 새 번호로 바뀐다
  }catch(e){
    if(msg) msg.textContent = e.message || '저장하지 못했습니다';
  }
}

function paint(){
  const b = document.getElementById('ordbody');
  if(!b) return;
  const telN = ROWS.filter(r => FIELDS.some(f => S(r[f])) && S(r.otel)).length;
  if(telN) TELROWS = true;          // 한 번 켜지면 이 표에선 계속 보인다(번호를 지우는 중에 칸이 사라지지 않게)
  b.innerHTML = ROWS.map((r, i) => rowHtml(r, i)).join('');
  let ok = 0, bad = 0, empty = 0;
  ROWS.forEach(r => {
    if(!FIELDS.some(f => S(r[f]))){ empty++; return; }
    (checkRow(r).errs.length ? bad++ : ok++);
  });
  const sum = document.getElementById('ordsum');
  if(sum){
    sum.innerHTML = '입력 <b>' + (ok + bad) + '</b>건 · 정상 <b>' + ok + '</b>건'
      + (bad ? ' · <span class="ordbad">확인 필요 <b>' + bad + '</b>건</span>' : '')
      + (empty ? ' · 빈 줄 ' + empty : '')
      + (telN ? ' · <span style="color:var(--accent-d);font-weight:700">☎ 업체번호 들어간 줄 <b>' + telN + '</b>건 — 그 번호가 주문처 연락처로 나갑니다</span>' : '');
  }
  paintShips();
  paintOut(ok, bad);
  saveDraft();
  badge();
}

function paintOut(ok, bad){
  const box = document.getElementById('ordoutbox');
  if(!box) return;
  if(bad || !ok){
    box.innerHTML = '<h3>발주서 미리보기</h3>'
      + '<div class="hint">' + (bad ? '⚠️ <b class="ordbad">확인이 필요한 줄이 ' + bad + '개</b> 있습니다. 빨간 줄을 고치시면 발주서가 만들어집니다.' : '내용을 넣으시면 여기에 발주서가 만들어집니다.') + '</div>';
    return;
  }
  const o = buildOut();
  let h = '<h3>발주서 미리보기 (우리 양식으로 변환됨)</h3>';
  // ⚠️ 창고명 칸을 왜 비우는지는 우리 사정이다 — 업체 화면에 쓰지 않는다 (사장님 2026-08-20)
  // 📦 합포장은 묻고 묶는다(2026-12-11) — 미리보기는 줄마다 따로 나간 모양
  if(o.hap && o.hap.length) h += '<div class="hint">📦 같은 분께 같은 창고 상품이 <b>' + o.hap.length + '곳</b> 있습니다 — <b>발주 넣을 때 합포장할지 여쭙니다.</b> (아래는 따로 보내는 모양)</div>';
  if(o.notes.length) h += '<div class="ordnote" style="margin-top:8px">' + o.notes.map(esc).join('<br>') + '</div>';
  if(o.warn.length)  h += '<div class="ordnote" style="margin-top:8px">' + o.warn.map(esc).join('<br>') + '</div>';
  /* 📦 합쳐진 상품을 **그 자리에서 나눌 수 있게** (홍팀장 2026-08-28
     — "업체한테 확인을 하면 수정이 되게끔 해줘야지").
     경고만 띄우고 끝내면 사람이 입력칸으로 돌아가 손으로 나눠야 했다.
     이 버튼은 그 상품을 **합포장 안 되는 상품으로 지정**한다 — 지금 미리보기가 바로 나뉘고,
     다음 발주부터도 자동으로 나뉜다. 마스터만 보인다. */
  /* 🚫 2026-09-14 — 버튼 숨김. 1개씩 나누기는 단독(무)만(buildOut 참고). 이 버튼이 바다장어를 「합포장 안 됨」으로 만들었다. */
  if(false && amMaster() && o.merged.length){
    // 🐟 합포장 지정은 삭힘정도를 뗀 정식 이름으로 한다 — (중수)까지 박아두면 (고수)는 안 걸린다
    const todo = o.merged.filter(m => !isNoHap(m.base || m.name));
    if(todo.length) h += '<div class="ordnote" style="margin-top:8px">'
      + todo.map(m => '<button class="ordb2" data-nohap="' + esc(m.base || m.name) + '" style="margin:3px 5px 0 0">'
          + '📦 ' + esc(m.name) + ' — 합포장 안 됨으로 지정하고 ' + m.qty + '줄로 나누기</button>').join('')
      + '<div class="hint" style="margin-top:4px">한 번 지정하면 다음 발주부터 자동으로 나뉩니다.</div></div>';
  }
  if(o.nine.length){
    h += '<div class="ordsum" style="margin-top:12px"><b>일반 발주 (9칸)</b> · ' + o.nine.length + '줄</div>'
      + '<div class="ordout">' + esc(tsv(o.nine)) + '</div>'
      + '<button class="ordb2" data-cpx="9" style="margin-top:7px">📋 복사</button>';
  }
  if(o.ten.length){
    h += '<div class="ordsum" style="margin-top:12px"><b>업체명 지정 발주 (10칸)</b> · ' + o.ten.length + '줄</div>'
      + '<div class="ordout">' + esc(tsv(o.ten)) + '</div>'
      + '<button class="ordb2" data-cpx="10" style="margin-top:7px">📋 복사</button>';
    if(o.nine.length) h += '<div class="hint" style="margin-top:8px">⚠️ 9칸과 10칸은 칸 수가 달라 <b>따로</b> 붙여넣어야 합니다.</div>';
  }
  const master = amMaster();
  // 대신 발주는 업체를 고르기 전엔 버튼을 잠근다 — 안 고르면 마스터 이름으로 발주가 나간다.
  const oldApp = master && CLIENTS === false;      // 웹앱이 옛 버전 — 넣으면 마스터 이름으로 박힌다
  const noFor = master && (oldApp || !(FOR && S(FOR.name)));
  /* 🔴 주문처 연락처가 없으면 발주 버튼을 잠근다 (사장님 2026-08-25).
     "자꾸 둘 다 빈칸으로 발주 들어온다" — 안내만 띄우고 통과시키니 그냥 지나쳐 버렸다.
     빈 채로 나가면 송장에 주문처 연락처가 없어 배송사고가 우리 쪽으로 온다.
     주소는 선택이다(송장에 주소를 노출하기 싫어 일부러 비우는 업체가 있다). */
  const noPhone = !master && !S(ME && ME.phone);
  h += '<div class="ordbar" style="margin-top:12px">'
    + (!hasApi()
        /* 🔴 여기 걸리는 건 대개 **로그인 토큰이 없어서**다(웹앱 전환 전에 로그인해 둔 세션).
           "준비 중"이라고만 쓰면 업체는 우리가 막아둔 줄 안다 — 뭘 하면 되는지 말해준다
           (2026-08-24 플랜컴퍼니: "왜 발주넣기가 준비중이냐"). */
        ? '<button class="ordb2 pri" disabled>🧾 발주 넣기</button>'
          + '<button class="ordb2" id="ord_relogin">🔑 다시 로그인</button>'
          + '<span class="hint" style="align-self:center">로그인이 오래돼 발주 접수가 잠겼습니다. <b>다시 로그인하시면 바로 됩니다.</b></span>'
        : (noFor
            ? '<button class="ordb2 pri" disabled>📤 발주 넣고 당일 시트로 보내기</button><span class="hint" style="align-self:center">'
              + (oldApp ? '발주 웹앱을 최신 코드로 올린 뒤에 쓸 수 있습니다.' : '위에서 <b>어느 업체 발주인지</b> 먼저 골라주세요.') + '</span>'
          : noPhone
            ? '<button class="ordb2 pri" disabled>🧾 발주 넣기</button>'
              + '<button class="ordb2" id="ord_gotome">📇 주문처 정보 넣기</button>'
              + '<span class="hint" style="align-self:center"><b style="color:var(--up)">주문처 연락처가 비어 있어 발주가 잠겼습니다.</b> 위 <b>📇 업체 정보</b> 칸에 연락처를 넣고 저장해 주세요.</span>'
            : '<button class="ordb2 pri" id="ord_submit">' + (master ? '📤 발주 넣고 당일 시트로 바로 보내기' : '🧾 이대로 발주 넣기') + '</button>'
              + '<span class="hint" id="ord_smsg" style="align-self:center">' + (master ? '넣는 즉시 당일 시트 맨 아래에 붙습니다.' : '') + '</span>'))
    + '</div>';
  box.innerHTML = h;
  box.__out = o;
  const sb = document.getElementById('ord_submit');
  if(sb) sb.onclick = submit;
  // 📇 잠긴 화면에서 바로 정보 칸으로 데려간다 — "어디에 넣으라는 거냐"를 없앤다
  const gm = document.getElementById('ord_gotome');
  if(gm) gm.onclick = () => {
    EDIT = true; paint();
    const el = document.getElementById('ordme');
    if(el) window.scrollTo({top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 80), behavior:'smooth'});
    const ph = document.getElementById('ord_ph');
    if(ph) setTimeout(() => ph.focus(), 300);
  };
  // 토큰이 없어 잠긴 경우 — 발주 내용은 남겨둔 채 로그인 화면만 띄운다(임시저장돼 있어 안 날아간다)
  const rl = document.getElementById('ord_relogin');
  if(rl) rl.onclick = () => { try{ localStorage.removeItem(NS + 'catalog_auth_v1'); }catch(e){} location.reload(); };
}

/* 🛒 식봄 발주를 넣은 직후 식봄 «발주확인»까지 (2026-12-29 홍팀장) — 하는 일은 sikbom-go.js 의 SIKCHK.
   창은 누른 순간 열어야 팝업 차단에 안 걸린다. 막혔거나 실패하면 오른쪽 아래 칸의 [식봄 발주확인 누르기]로 다시. */
function sikWin(){
  try{
    let w = window.open('', 'sikbomgo', 'width=1100,height=760');
    if(w && w.opener !== window){ w.close(); w = window.open('', 'sikbomgo', 'width=1100,height=760'); }
    return w || null;
  }catch(e){ return null; }
}
function sikNote(t, kind){          // kind: '' 진행 중 / 'ok' / 'bad' (다시 누르기 단추)
  let b = document.getElementById('sikchk');
  if(!b){
    b = document.createElement('div'); b.id = 'sikchk';
    b.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:99998;max-width:340px;padding:12px 14px;border-radius:10px;color:#fff;font-size:14px;line-height:1.5;box-shadow:0 4px 14px rgba(0,0,0,.3)';
    document.body.appendChild(b);
  }
  b.style.background = kind === 'bad' ? '#b3261e' : kind === 'ok' ? '#1b6e3c' : '#0d6e7a';
  b.innerHTML = '<div>🛒 ' + esc(t) + '</div>' + (kind ? '<div style="margin-top:8px;display:flex;gap:8px">'
    + (kind === 'bad' ? '<button type="button" data-sik="go">식봄 발주확인 누르기</button>' : '') + '<button type="button" data-sik="x">닫기</button></div>' : '');
  b.onclick = e => { const k = e.target && e.target.getAttribute && e.target.getAttribute('data-sik'); if(k === 'x') b.remove(); else if(k === 'go') sikChk(sikWin()); };
}
async function sikChk(win){
  if(!win){ sikNote('발주는 들어갔습니다. 창이 막혀 식봄 발주확인은 아직입니다. 아래 단추를 눌러 주세요.', 'bad'); return; }
  try{
    sikNote('식봄 발주확인을 준비하는 중입니다…');
    if(!window.SIKCHK) await new Promise((ok, no) => {
      const s = document.createElement('script'); s.src = 'sikbom-go.js?r=' + Date.now();
      s.onload = ok; s.onerror = () => no(new Error('식봄 도구를 불러오지 못했습니다.')); document.head.appendChild(s);
    });
    const r = await window.SIKCHK(win, (a, d) => api(a, Object.assign({token: ME.token}, d || {})), t => sikNote(t));
    try{ win.close(); }catch(e){}
    const left = r.left.length ? ' 발주에 없는 신규 주문 ' + r.left.length + '건은 그대로 두었습니다: ' + r.left.join(', ') + (r.why.length ? ' — ' + r.why.join(' / ') : '') : '';
    sikNote((r.done ? '식봄 발주확인 ' + r.done + '건 했습니다. 다시 읽어 확인했습니다.' : '식봄에 새로 발주확인할 주문이 없습니다.') + left, 'ok');
  }catch(e){ sikNote('발주는 들어갔습니다. 식봄 발주확인은 확인이 필요합니다 — ' + (e.message || e), 'bad'); }
}

// ── 발주 제출 ───────────────────────────────────────────────────
/* 브라우저는 '무엇을 몇 개, 누구에게'까지만 보낸다.
   정산업체명·주문처 정보는 웹앱이 계정에서 채운다 — 업체가 보낸 값을 그대로 믿지 않기 위해서다. */
async function submit(){
  const box = document.getElementById('ordoutbox');
  let o = box && box.__out;
  if(!o) return;
  /* 📦 합포장 묻기 (2026-12-11 홍팀장 «전 업체 묻게 바꿔») — [확인]=한 상자로 묶기 / [취소]=따로따로 보내기(발주는 계속). */
  if(o.hap && o.hap.length){
    const yes = confirm('📦 같은 분께 같은 창고 상품을 여러 줄 넣으셨습니다.\n\n'
      + o.hap.map(h => '· ' + (h.rcv || '받는분') + ' 님: ' + h.lines.join(' + ')).join('\n')
      + '\n\n한 상자로 합포장할까요?\n\n[확인] = 합포장 (송장 하나)\n[취소] = 따로따로 보내기 (송장 각각)');
    HAP_YES = !!yes;                               // 두 번째 [발주 넣기]에도 답대로 다시 만든다(앞 답이 남지 않게)
    try{ o = buildOut(); } finally { HAP_YES = false; }
    box.__out = o;
  }
  const sb = document.getElementById('ord_submit'), msg = document.getElementById('ord_smsg');
  const items = [];
  /* ☎ 2026-09-17 홍팀장 — "변환은 잘 하는데 발주 시트로 들어올 때 저걸 그냥 티알에스큐 번호로 또 바꾸네".
     미리보기(복사해서 붙여넣기)에는 줄마다 제 번호가 찍혔는데, [📤 발주 넣고 당일 시트로 바로 보내기]로
     보내면 전부 계정 번호로 바뀌었다. 여기서 **otel 칸을 안 실어 보냈기 때문**이다 —
     웹앱은 받은 게 없으니 계정 연락처(on.phone)로 전 줄을 채웠다.
     → 줄마다 정해진 주문처 연락처를 같이 보낸다. 웹앱이 이 값이 있으면 그대로 쓰고, 없을 때만 계정 번호를 쓴다. */
  const push = (biz, cells, ten) => {
    // 9칸: [정산][주소][연락처][창고][상품][성함][주소][연락처][메시지]
    // 10칸:[정산][송장][주소][연락처][창고][상품][성함][주소][연락처][메시지]
    const k = ten ? 4 : 3;
    items.push({biz:biz, otel:cells[k-1], wh:cells[k], prod:cells[k+1], rcv:cells[k+2], addr:cells[k+3], tel:cells[k+4], msg:cells[k+5]});
  };
  o.nine.forEach(c => push('', c, false));
  o.ten.forEach(c => push(c[1], c, true));
  if(!items.length) return;
  const master = amMaster();
  /* ⏰ 마감 임박 상품 — 제출 전에 모아 둔다(제출 뒤엔 화면이 비워진다). 합포장 줄은 ` / ` 로 쪼개 본다. */
  const nearList = [];
  items.forEach(it => S(it.prod).split(' / ').forEach(part => {
    const nm = S(part).replace(/\s*[xX×]\s*\d+.*$/, '');
    const p = nm ? findProd(nm).p : null;
    if(p && nearCut(p) && !nearList.some(x => x.name === p.name)) nearList.push({name: p.name, h: cutHour(p), m: minsToCut(p)});
  }));
  if(master && !(FOR && S(FOR.name))){ if(msg) msg.textContent = '어느 업체 발주인지 먼저 골라주세요.'; return; }
  /* 업체 본인 발주도 주문처 연락처는 필수다 (사장님 2026-08-25) — 웹앱도 같은 검사를 한다.
     여기까지 온 건 버튼 잠금을 빠져나온 경우(저장 직후 등)라 한 번 더 붙잡는다. */
  if(!master && !S(ME && ME.phone)){
    if(msg) msg.textContent = '주문처 연락처를 먼저 넣어주세요. (주소는 비워두셔도 됩니다)';
    EDIT = true; paint();
    const ph = document.getElementById('ord_ph');
    if(ph) ph.focus();
    return;
  }
  /* 대행 발주는 **연락처 필수 · 주소 선택** (홍팀장 2026-08-21).
     비워두면 마스터 계정 번호가 주문처 연락처로 박혀 나간다 — 웹앱도 같은 검사를 한다. */
  if(master && !S(FOR.phone)){
    if(msg) msg.textContent = FOR.name + ' 의 주문처 연락처를 넣어주세요. (출고지 주소는 선택입니다)';
    const ph = document.getElementById('for_ph');
    if(ph) ph.focus();
    return;
  }
  /* 🔢 같은 상품을 두 줄로 적으신 경우 — 업체가 직접 넣는 중이면 **여기서 본인에게 묻는다**
     (홍팀장 2026-08-28). 대신 발주는 우리가 나중에 업체에 물어야 하지만, 직접 발주는
     답을 아는 사람이 지금 화면 앞에 있다. 보내고 나서 전화하는 것보다 여기서 한 번 묻는 게 싸다.
     ⚠️ 막지 않는다 — 진짜로 4개를 시키는 경우도 있다. [확인]이면 그대로 간다. */
  if(!master){
    const mg = o.merged || [];       // 미리보기가 이미 계산해 둔 것 — 다시 세지 않는다
    if(mg.length){
      const lines = mg.map(m => '· ' + m.name + ' — ' + m.parts.join(' + ') + ' = 총 ' + m.qty + '개'
        + (S(m.rcv) ? ' (' + m.rcv + ' 님)' : ''));
      if(!confirm('같은 상품을 여러 줄에 나눠 적으셨습니다. 수량을 합쳐서 넣습니다.\n\n'
        + lines.join('\n')
        + '\n\n이 수량이 맞으면 [확인],\n잘못 담으신 것이면 [취소] 후 그 줄을 지워주세요.')) return;
    }
  }
  /* 🏢 사업자가 여럿인 업체 — 아직 안 골랐으면 여기서 «이 사업자로 발주 맞으실까요?» */
  if(!master && ALTS.length && altPickGet() == null){
    const got = await chooseBiz();
    if(got == null) return;
    const mb = document.getElementById('ordme');
    if(mb && window.__bindMe){ mb.outerHTML = meCard(); window.__bindMe(); }
  }
  const ask = master
    ? ('[' + FOR.name + '] 발주 ' + items.length + '건을 넣고 당일 시트로 바로 보낼까요?' + (S(FOR.name) === '식봄' ? '\n식봄 발주확인까지 이어서 누릅니다.' : '') + '\n\n보낸 뒤에는 그 줄을 고치거나 취소할 수 없습니다.')
    : ((ALTS.length ? '🏢 발주 사업자: ' + bizNow() + '\n\n' : '') + items.length + '건을 발주로 넣을까요?\n\n넣으신 뒤에도 저희가 처리에 들어가기 전까지는 취소하실 수 있습니다.');
  if(!confirm(ask)) return;
  const isSik = master && S(FOR.name) === '식봄', sikW = isSik ? sikWin() : null;
  const sikOff = () => { try{ if(sikW) sikW.close(); }catch(e){} };
  sb.disabled = true; sb.textContent = '보내는 중…'; if(msg) msg.textContent = '';
  try{
    const req = {token: ME.token, items};
    // 대신 발주 — 발주의 주인을 고른 업체로 넘기고, 저장되는 즉시 당일 시트까지 보낸다.
    if(master){
      if(FOR.id) req.forId = FOR.id;
      // 🔒 미리보기만 막으면 소용없다 — 시트로 실제로 나가는 값에도 같은 규칙을 건다
      req.forName = FOR.name; req.forAddr = outAddr(FOR.name, FOR.addr); req.forPhone = FOR.phone || '';
      req.andPush = true;
      const ap = Object.keys(APPROVED).map(k => APPROVED[k]);
      /* 🧑‍💼 마스터 발주는 재고 없음 검사를 통째로 건너뛴다 (2026-11-03 홍팀장) — 서버(Edge doSubmit)는
         승인 목록에 든 이름만 재고 0 검사에서 빼므로, 이번 발주의 상품 이름을 전부 실어 보낸다.
         화면의 재고 표시와 서버의 수량 웹 잔여가 어긋나도(화면 «정상»인데 서버가 막던 사고) 마스터는 안 막힌다. */
      items.forEach(it => S(it.prod).split(' / ').forEach(part => {
        const nm = S(part).replace(/\s*[xX×]\s*\d+.*$/, '');
        if(nm && ap.indexOf(nm) < 0) ap.push(nm);
        const fp = nm ? findProd(nm).p : null;
        if(fp && ap.indexOf(fp.name) < 0) ap.push(fp.name);
      }));
      if(ap.length) req.approved = ap;              // ✅ 마스터 승인 — 서버도 이 이름은 재고 없음 검사에서 뺀다
    } else if(altOf()) req.asBiz = altOf().name;   // 🏢 추가 사업자로 넣기
    /* 🔴 같은 발주가 두 번 들어가는 것을 서버가 막으면 `dup` 으로 돌아온다 (2026-08-26).
       조용히 넘어가지도, 조용히 또 넣지도 않는다 — 이미 접수된 발주번호를 보여주고 사람이 정한다. */
    let j;
    try{
      j = await api('submit', req);
    }catch(err){
      const dd = err && err.data;
      if(!(dd && dd.dup)) throw err;
      const again = confirm('같은 내용의 발주가 방금 접수되어 있습니다.\n발주번호 ' + dd.orderNo
        + '\n\n[취소] 를 누르면 넣지 않습니다 (발주 내역에서 확인하세요).\n[확인] 을 누르면 한 번 더 넣습니다.');
      if(!again){
        if(isSik) sikChk(sikW);                     // 발주는 이미 들어가 있으니 발주확인만 맞춘다
        if(msg) msg.textContent = '이미 접수된 발주입니다 — ' + dd.orderNo;
        sb.disabled = false; sb.textContent = master ? '📤 발주 넣고 당일 시트로 바로 보내기' : '🧾 이대로 발주 넣기';
        location.hash = 'orders';
        return;
      }
      req.force = true;
      j = await api('submit', req);
    }
    ROWS = [blank(), blank(), blank()];
    OPEN = -1;
    APPROVED = {};                                  // ✅ 승인은 이번 발주까지만
    saveDraft();
    /* 🔴 발주가 나갔으면 '어느 업체' 칸은 비운다 (홍팀장 2026-08-26)
       마지막에 고른 업체가 화면에 남아 있으면, 다음 발주 때 그 업체 것으로 착각하고
       그대로 넣어버릴 수 있다. 정산업체명이 잘못 박히면 되돌리기 어렵다.
       ⚠️ localStorage 까지 지운다 — 안 지우면 다음 진입의 loadFor() 가 되살린다. */
    if(master){
      FOR = null; saveFor();
      const fb = document.getElementById('ordfor');
      if(fb){ fb.outerHTML = forCard(); bindFor(); }
    }                                               // 🏢 고른 사업자는 그대로 둔다(2026-10-30) — 다음 발주도 같은 사업자
    paint();
    if(master){
      const p = j.push || {};
      if(isSik){ if(p.ok) sikChk(sikW); else sikOff(); }
      // 🔴 발주는 저장됐는데 시트로만 못 간 경우가 있다 — 그걸 성공으로 뭉뚱그리면 발주가 조용히 안 나간다.
      if(p.ok) toast('발주 ' + j.orderNo + ' — 당일 시트 ' + p.col + p.row + '행부터 ' + p.count + '줄 보냈습니다'
        + (p.autoflow ? ' · 🤖 1분 안에 재고 대조부터 F4까지 자동' : ''));
      else {
        alert('발주 ' + j.orderNo + ' 는 접수됐지만 당일 시트로 보내지 못했습니다.\n\n' + (p.error || '알 수 없는 오류')
              + '\n\n발주 내역에서 [📤 당일 시트로 보내기]로 다시 보내주세요.');
      }
    } else {
      toast('발주 ' + j.orderNo + ' 접수되었습니다');
      /* ⏰ 마감 임박 상품이 들어 있으면 넣은 직후에 한 번 더 — 담당자에게 알려야 창고에 들어간다 (2026-09-29 홍팀장) */
      if(nearList.length){
        alert('발주 ' + j.orderNo + ' 접수되었습니다.\n\n⏰ 마감이 임박한 상품이 있습니다\n'
          + nearList.map(x => '· ' + x.name + ' — ' + x.h + '시 마감 (' + x.m + '분 전)').join('\n')
          + '\n\n담당자에게 「' + nearList.map(x => x.h + '시').filter((v, i, a) => a.indexOf(v) === i).join('·')
          + ' 마감건 발주했다」고 꼭 말씀해 주세요.\n' + TEL_HELP);
      }
    }
    location.hash = 'orders';
  }catch(e){
    sikOff();
    if(msg) msg.textContent = (e.message || '보내지 못했습니다') + ' — ' + TEL_HELP;
    sb.disabled = false; sb.textContent = master ? '📤 발주 넣고 당일 시트로 바로 보내기' : '🧾 이대로 발주 넣기';
  }
}

// ── 발주 내역 (업체는 자기 것만 · 마스터는 전체) ─────────────────
/* 🔴 걸러내는 일은 웹앱이 한다. 이 화면은 받은 것을 그리기만 한다 —
   브라우저에서 거르는 방식이면 "안 보이게 한 것"일 뿐 "못 보게 한 것"이 아니다. */
/* 발주 내역 — 쌓이면 화면이 끝없이 길어지므로 **페이지로 나누고 검색을 붙인다**
   (사장님 2026-08-20: "내가 발주를 했나? 뭐가 잘못됐지 찾을 때 이름·연락처로 검색"). */
const PAGE = 10;                 // 한 페이지에 발주 묶음 10건
let OQ = '', OPAGE = 1, OST = '', OD = '';   // OD = 골라 본 날짜(YYYY-MM-DD, 빈값이면 전체)
/* 📅 '2026-09-07' → '9월 7일 (월)'. 목록이 날짜로 끊겨야 "언제 들어온 발주인지"가 바로 보인다
   (홍팀장 2026-09-07: "업체별 발주내역은 일별로 정리해주고 우리도 일별로 조회할 수 있게"). */
const WD = ['일','월','화','수','목','금','토'];
function dayLabel(d){
  const m = S(d).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(!m) return S(d);
  const dt = new Date(+m[1], +m[2] - 1, +m[3]);
  return (+m[2]) + '월 ' + (+m[3]) + '일 (' + WD[dt.getDay()] + ')';
}
// ✏️ 수정 중인 발주묶음과 줄 — 고치는 동안 다른 카드는 건드리지 않는다
let EDIT_NO = '', EDIT_SEQ = [];
const isEditing = (no, seq) => EDIT_NO === no && EDIT_SEQ.indexOf(String(seq)) >= 0;
// 검색·페이지가 바뀌면 편집 중이던 칸은 사라진다 → 상태도 같이 접는다(저장 안 된 값이 남아 보이지 않게)
function resetEdit(){ EDIT_NO = ''; EDIT_SEQ = []; }
async function ordersView(){
  css();   // ⚠️ 마스터는 발주하기 화면을 안 거치므로 여기서도 스타일을 넣어야 한다(2026-08-20 화면 깨짐)
  if(!hasApi()) return subHead('📋 발주 내역', '') + '<div class="empty">발주 접수가 아직 열리지 않았습니다.</div>';
  const master = !!(ME && ME.master);
  const j = await api('list', {token: ME.token});
  LIST = j.rows || [];
  OPAGE = 1;
  // 🆕 아직 내가 [👀 확인함]을 안 누른 발주 — 카드에 NEW 를 달아준다
  if(master){ takeAcks(j); NEWNOS = newSet(LIST); }
  /* 🔁 업체도 자기 건의 중복 확인 기록을 받는다 (홍팀장 2026-09-07).
     예전엔 마스터만 받아서, 업체는 확인을 눌러도 배너가 그대로였고 서버는 권한 오류를 냈다. */
  else takeDupOk(j.dupok);
  let h = subHead(master ? '📋 전체 발주 내역' : '📋 내 발주 내역',
                  master ? '마스터 계정 — 모든 업체의 발주가 보입니다' : '내가 넣은 발주만 보입니다');
  h += '<div class="ordwrap">';
  if(master) h += cfgBox();
  h += '<div class="ordbox srch">'
    +   '<input class="ordin" id="osearch" placeholder="🔎 받는분 이름 · 연락처 · 상품명 · 주소 · 발주번호'
    +     (master ? ' · 업체명' : '') + ' 으로 찾기" value="' + esc(OQ) + '">'
    +   '<div class="ordbar" style="margin:8px 0 0">'
    +     ['', '접수', '완료', '취소'].map(s => '<button class="ordb2 fbtn' + (OST === s ? ' on' : '') + '" data-ost2="' + s + '">'
    +        (s === '' ? '전체' : (s === '완료' ? (master ? '전송됨' : '확인됨') : s)) + '</button>').join('')
    +   '</div>'
    +   dayPicker()          // 📅 날짜로 골라 보기 (홍팀장 2026-09-07)
    /* 📊 수량 점검용 뽑기는 여기 두지 않는다 (홍팀장 2026-09-28).
       발주는 [당일 시트로 보내기] 로 마찬 월 시트 «당일» 탭에 이미 다 들어가 있고, 그 시트가 정본이다.
       여기서 다시 세면 한 건이라도 어긋날 때 그대로 잘못 잡는다 — 게다가 마감 때는 빨리 넘겨야 한다.
       → 필요수량은 월 시트 「📦 발주 관리 → 🌐 수량 웹 정리」 가 당일 탭에서 바로 뽑는다. */
    + '</div>'
    + '<div id="ordlist"></div>';
  return h + '</div>';
}
/* 📊 수량 점검용 집계 — 지금은 화면에 걸지 않는다(위 ordersView 주석 참고. 정본은 당일 탭).
   지우지 않고 두는 이유 : 시트가 아니라 발주 내역 쪽에서 세어 봐야 할 일이 다시 생길 수 있다.
   ─ 발주는 받는분마다 쪼개져 들어오므로 상품별로 합친다. 취소된 줄은 뺀다.
   ─ 상품명은 발주에 적힌 이름 그대로 낸다(수량 웹도 이름으로 맞춘다). */
function needAgg(day){
  const m = new Map();
  (LIST || []).forEach(r => {
    if(S(r.state) === '취소') return;
    if(dayOf(r) !== day) return;
    splitProds(r.prod).forEach(it => {
      const k = pkey(it.name);
      if(!k) return;
      if(!m.has(k)) m.set(k, {name: it.name, qty: 0, cnt: 0, wh: ''});
      const v = m.get(k);
      v.qty += (it.qty || 1);
      v.cnt++;                                  // 몇 줄에서 나왔나 — 합이 이상할 때 되짚어 볼 수 있게
    });
  });
  const out = [];
  m.forEach(v => {
    const f = findProd(v.name);
    v.wh = (f && f.p) ? whOf(f.p) : '';         // 못 찾으면 빈칸 — 추측해서 창고를 붙이지 않는다
    out.push(v);
  });
  out.sort((a, b) => S(a.wh).localeCompare(S(b.wh)) || b.qty - a.qty);
  return out;
}
function qneedPaint(){
  const box = document.getElementById('qneedbox');
  if(!box) return;
  const day = OD || todayKST();
  const rows = needAgg(day);
  box.__need = rows;
  if(!rows.length){
    box.innerHTML = '<div class="ordbox" style="margin-top:10px">' + esc(dayLabel(day))
      + ' 발주가 없습니다. (날짜를 골라 보세요)</div>';
    return;
  }
  const noWh = rows.filter(r => !r.wh).length;
  box.innerHTML = '<div class="ordbox" style="margin-top:10px">'
    + '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">'
    +   '<b>📊 ' + esc(dayLabel(day)) + ' 필요수량 · ' + rows.length + '개 상품</b>'
    +   '<span style="flex:1"></span>'
    +   '<button class="ordb2 pri" data-qncp="1">📋 상품명+수량 복사</button>'
    +   '<button class="ordb2" data-qncp="2">📋 창고까지</button>'
    + '</div>'
    + '<div style="font-size:11.5px;color:var(--muted);margin-top:5px">'
    +   '수량 웹에서 북마크릿(수량대조) → [🔄 창고 전부 긁기] → 아래 칸에 붙여넣고 [⚖️ 대조]'
    +   (noWh ? (' · ⚠️ 창고를 못 찾은 상품 ' + noWh + '건(이름이 카탈로그와 다릅니다)') : '')
    + '</div>'
    + '<table style="border-collapse:collapse;width:100%;font-size:12.5px;margin-top:8px">'
    + '<thead><tr>'
    +   ['창고', '상품명', '필요수량', '줄'].map(t => '<th style="background:#eef2f7;border:1px solid #dde3ea;padding:4px 6px">'
    +     t + '</th>').join('')
    + '</tr></thead><tbody>'
    + rows.map(r => '<tr>'
    +   '<td style="border:1px solid #e6eaef;padding:3px 6px;text-align:center">' + esc(r.wh || '—') + '</td>'
    +   '<td style="border:1px solid #e6eaef;padding:3px 6px">' + esc(r.name) + '</td>'
    +   '<td style="border:1px solid #e6eaef;padding:3px 6px;text-align:center"><b>' + r.qty + '</b></td>'
    +   '<td style="border:1px solid #e6eaef;padding:3px 6px;text-align:center;color:#6b7280">' + r.cnt + '</td>'
    + '</tr>').join('')
    + '</tbody></table></div>';
}

/* 📅 날짜 고르기 — 받아온 목록에 실제로 있는 날만 세워 준다(없는 날을 고를 일이 없게).
   묶음 수를 같이 적어 그날 발주가 몇 건이었는지 목록을 열기 전에 보이게 한다. */
function dayPicker(){
  const cnt = new Map();                       // 날짜 → 발주번호 집합
  LIST.forEach(r => {
    const d = dayOf(r); if(!d) return;
    if(!cnt.has(d)) cnt.set(d, new Set());
    cnt.get(d).add(S(r.no));
  });
  const days = Array.from(cnt.keys()).sort().reverse();
  if(!days.length) return '';
  return '<div class="ordbar" style="margin:8px 0 0;align-items:center">'
    + '<span style="font-size:12px;color:var(--muted)">📅 날짜</span>'
    + '<select class="ordin" id="oday" style="width:auto;min-width:170px;padding:6px 9px">'
    + '<option value="">전체 (' + days.length + '일)</option>'
    + days.map(d => '<option value="' + esc(d) + '"' + (OD === d ? ' selected' : '') + '>'
        + esc(dayLabel(d)) + ' · ' + cnt.get(d).size + '묶음</option>').join('')
    + '</select></div>';
}
/* 검색·페이지는 화면에서만 처리한다 — 이미 받아온 목록을 다시 그리는 것이라 서버를 또 부르지 않는다.
   ⚠️ 웹앱은 한 번에 2,000줄까지 내려준다. 그보다 쌓이면 그때 기간 조회로 바꿔야 한다. */
function ordersPaint(){
  const box = document.getElementById('ordlist');
  if(!box) return;
  const master = !!(ME && ME.master);
  const q = pkey(OQ), qd = S(OQ).replace(/[^0-9]/g, '');
  const hit = LIST.filter(r => {
    if(OST && S(r.state) !== OST) return false;
    if(OD && dayOf(r) !== OD) return false;        // 📅 고른 날짜만
    if(!q) return true;
    const hay = pkey([r.no, r.prod, r.rcv, r.addr, r.msg, r.biz, master ? r.cname : ''].join(' '));
    if(hay.indexOf(q) >= 0) return true;
    return !!qd && S(r.tel).replace(/[^0-9]/g, '').indexOf(qd) >= 0;   // 연락처는 하이픈 무시하고 찾는다
  });
  const byNo = new Map();
  hit.forEach(r => { if(!byNo.has(r.no)) byNo.set(r.no, []); byNo.get(r.no).push(r); });
  const nos = Array.from(byNo.keys());
  const pages = Math.max(1, Math.ceil(nos.length / PAGE));
  if(OPAGE > pages) OPAGE = pages;
  const page = nos.slice((OPAGE - 1) * PAGE, OPAGE * PAGE);
  /* 📤 한번에 보내기 (홍팀장 2026-10-15: "하나씩 누르니 의미가 없다") — 지금 보이는(검색·날짜 걸린) 목록에서
     아직 안 보낸 묶음 전부. 들어온 순서대로 보내야 시트 줄 순서가 발주 순서와 같다. */
  const pend = master ? nos.filter(n => {
    const live = byNo.get(n).filter(r => r.state !== '취소');
    return live.length && !live.every(r => r.state === '완료');
  }).sort((a, b) => S(byNo.get(a)[0].at).localeCompare(S(byNo.get(b)[0].at))) : [];
  box.__pend = pend;

  let h = dupBanner(master)
    + '<div class="ordsum">발주 <b>' + nos.length + '</b>묶음 · <b>' + hit.length + '</b>건'
    + (pend.length ? ' <button class="ordb2 pri" data-opushall="1" style="padding:4px 12px;font-size:12px;margin-left:6px">📤 안 보낸 '
        + pend.length + '묶음 한번에 당일 시트로</button>' : '')
    + (OD ? ' <span style="color:var(--muted)">· 📅 ' + esc(dayLabel(OD)) + '</span>' : '')
    + (OQ || OST || OD ? ' <button class="ordb2" id="oclr" style="padding:2px 9px;font-size:11px">검색 지우기</button>' : '') + '</div>';
  if(!nos.length){ box.innerHTML = h + '<div class="empty">' + (LIST.length ? '찾는 발주가 없습니다.' : '아직 발주 내역이 없습니다.') + '</div>'; bindPager(); return; }
  /* 📅 날짜가 바뀌는 자리마다 줄을 넣는다 — 어느 날 발주인지 카드마다 날짜를 찾아 읽지 않게. */
  let lastDay = '';
  page.forEach(no => {
    const rows = byNo.get(no), d = dayOf(rows[0]);
    if(d !== lastDay){
      lastDay = d;
      const cnt = page.filter(n => dayOf(byNo.get(n)[0]) === d).length;
      h += '<div class="ordday">📅 ' + esc(dayLabel(d)) + ' <span>' + cnt + '묶음</span></div>';
    }
    h += orderCard(no, rows, master);
  });
  if(pages > 1){
    h += '<div class="opager">'
      + '<button class="ordb2" data-opg="' + (OPAGE - 1) + '"' + (OPAGE <= 1 ? ' disabled' : '') + '>‹ 이전</button>'
      + pageNums(OPAGE, pages).map(n => n === '…' ? '<span class="odots">…</span>'
          : '<button class="ordb2 pg' + (n === OPAGE ? ' on' : '') + '" data-opg="' + n + '">' + n + '</button>').join('')
      + '<button class="ordb2" data-opg="' + (OPAGE + 1) + '"' + (OPAGE >= pages ? ' disabled' : '') + '>다음 ›</button>'
      + '</div>';
  }
  box.innerHTML = h;
  bindPager();
}
/* 🔁 중복 발주 찾기 (홍팀장 2026-08-26: "업체에서도 안 되니까 여러 번 눌러서 중복발주가 들어간 것 같다")
   앞으로는 서버가 같은 발주를 막지만, **이미 들어와 버린 것**은 사람이 지워야 한다.
   그걸 눈으로 찾게 두지 않는다 — 화면이 짚어준다.
   🔴 판정은 **서로 다른 발주번호에 같은 내용(업체·상품·받는분·주소·연락처)이 있을 때만**.
      한 발주번호 안의 같은 상품 두 줄은 수량을 나눠 적은 정상 발주일 수 있어서 세지 않는다.
   🔴 자동으로 지우지 않는다. 어느 것을 남길지는 홍팀장이 정한다(§3-3과 같은 뿌리 — 조용히 틀리는 게 제일 나쁘다). */
/* 📅 발주가 들어온 날 (YYYY-MM-DD). `at` 은 'YYYY-MM-DD HH:mm' 이다. */
const dayOf = r => S(r.at).slice(0, 10);
/* 🔴 중복 경고는 **오늘 것만** 띄운다 (홍팀장 2026-09-07: "이미 지났죠????? 9월 1일 중복을
   지금 노출해 봤자 뭔 상관이죠. 중복 발주는 당일만 보여준다").
   지난 날 중복은 이미 출고까지 끝나 손쓸 수가 없다 — 화면에 남아 봐야 오늘 것을 가릴 뿐이다.
   ⚠️ 기기 시계가 아니라 한국 시간으로 센다(밤 12시 넘어 로그인한 다른 시간대 기기 때문). */
const todayKST = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul',
  year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
/* 🔴 2026-09-07 — **날짜가 다르면 중복이 아니다** (홍팀장: "4일에 발주한 분이 7일에 또 발주한 건데
   니가 중복으로 거른 거야. 날짜 지난 건은 중복에서 빼줘, 그게 타당하지 않냐").
   맞다. 같은 고객이 며칠 뒤 같은 상품을 또 시키는 건 **재주문이지 중복이 아니다.**
   중복 사고는 '같은 날 두 번 눌린 것'이라, 날짜를 키에 넣어 그날 안에서만 본다.
   ⚠️ 키가 바뀌었으므로 예전에 [확인함] 해둔 기록은 안 맞는다 — 대신 날짜가 다른 건들은
      아예 중복으로 안 잡히니 화면에서 저절로 빠진다. */
function dupKeyOf(r){
  return pkey([S(r.cid), S(r.prod), S(r.rcv), S(r.addr)].join('|')) + '|' + S(r.tel).replace(/[^0-9]/g, '')
    + '|' + dayOf(r);
}
/* 🔢 한 줄 안에 같은 상품이 두 번 들어온 것 (홍팀장 2026-08-28).
   예: 「점보 닭다리 1kg x 2 / 점보 닭다리 1kg x 2」 = 4개. 업체가 담기를 두 번 눌렀거나
   진짜로 4개를 시킨 것이거나 둘 중 하나인데, **묻지 않으면 알 수 없다.**
   🔴 자동으로 합치지도, 지우지도 않는다 — 어느 쪽인지는 업체만 안다. 화면이 짚어주고 사람이 묻는다.
   ⚠️ 규격이 다르면(1kg / 500g) 이름이 달라 안 잡힌다. 이름이 **완전히 같을 때만**(§3-3). */
const pkeyO = s => String(s || '').replace(/\s+/g, '').toLowerCase();
function splitProds(prod){
  return S(prod).split('/').map(s => boneBack(s.trim())).filter(Boolean).map(it => {
    const m = it.match(/\s*[xX×]\s*(\d+)\s*$/);
    return { name: m ? it.slice(0, m.index).trim() : it, qty: m ? parseInt(m[1], 10) : 1 };
  });
}
function sameProdGroups(list){
  const out = [];
  const td = todayKST();
  (list || []).forEach(r => {
    if(S(r.state) === '취소') return;
    if(dayOf(r) !== td) return;                       // 오늘 것만 — 지난 건은 물어볼 시점이 지났다
    const parts = splitProds(r.prod);
    if(parts.length < 2) return;
    const m = new Map();
    parts.forEach(p => {
      const k = pkeyO(p.name);
      if(!m.has(k)) m.set(k, { name: p.name, n: 0, qty: 0 });
      const g = m.get(k); g.n++; g.qty += p.qty;
    });
    m.forEach(g => { if(g.n > 1) out.push({ r, g }); });
  });
  out.sort((a, b) => S(b.r.at).localeCompare(S(a.r.at)));
  return out;
}
const sameKeyOf = it => 'same|' + S(it.r.no) + '|' + pkeyO(it.g.name);

/* 🔁 확인 끝난 중복 쌍 — 서버(app_config DUP_OK)에 남는다 (홍팀장 2026-08-28).
   브라우저에 적지 않는 이유는 §1175 와 같다: 기기마다 따로 놀면 확인의 뜻이 사라진다.
   ⚠️ 여기 담기는 건 "수량을 나눠 넣은 정상 발주"다. 잘못 들어온 건은 [취소]하면 알아서 빠진다. */
let DUPOK = new Set();
/* 🗑 아주 지운 것 — 홍팀장 2026-09-02 "두 번 들어와서 삭제했고 확인해서 처리까지 했는데,
   되돌리기만 있으면 저걸 계속 안고 가냐. 삭제도 만들어 줘야 할 거 아니야."
   [확인함]은 '봤다'라서 [다시 보기]를 누르면 계속 나온다. 끝난 건은 화면에서 아주 빠져야 한다.
   🔴 서버는 문자열 리스트 하나(app_config DUP_OK)라 상태 칸이 없다 → **키 앞에 `!` 를 붙여** 구분한다.
      실제 키는 `pkey|전화` 또는 `same|발주번호|상품` 이라 `!` 로 시작할 일이 없다.
      지운 기록도 서버에는 그대로 남는다(화면에 되살리기만 없다) — 잘못 지워도 복구할 수 있다. */
let DUPDEL = new Set();
/* ✅ 업체가 "두 건 맞다"고 확인한 것 — 서버에 `~키` 로 남는다 (홍팀장 2026-09-07).
   🔴 마스터의 [확인함](`키`)과 **일부러 갈라 놓았다.** 업체가 눌렀다고 마스터 배너까지 사라지면
      우리가 두 건을 그냥 지나친다. 업체 화면에서만 접히고, 마스터에겐 "업체 확인" 표시로 뜬다. */
let DUPVOK = new Set();
function takeDupOk(list){
  DUPOK = new Set(); DUPDEL = new Set(); DUPVOK = new Set();
  (list || []).forEach(k => {
    const s = String(k || '');
    if(s.charAt(0) === '!') DUPDEL.add(s.slice(1));
    else if(s.charAt(0) === '~') DUPVOK.add(s.slice(1));
    else if(s) DUPOK.add(s);
  });
}
// 이 건이 지금 이 화면에서 접혀야 하나 — 업체는 자기가 확인한 것도 접힌다
function dupHidden(k, master){ return DUPOK.has(k) || (!master && DUPVOK.has(k)); }
let DUPSHOWALL = false;          // '숨긴 것 다시 보기'를 눌렀나
let DUPALLKEYS = [];             // ☑ 지금 배너에 걸린 중복 건 전체의 키 — [전체 선택]이 이걸 집는다
function dupGroups(list){
  const m = new Map();
  const td = todayKST();
  (list || []).forEach(r => {
    if(S(r.state) === '취소') return;                 // 이미 취소한 건 중복이 아니다
    if(dayOf(r) !== td) return;                       // 오늘 것만 (지난 건은 이미 나갔다)
    if(!S(r.prod) || !S(r.rcv)) return;
    const k = dupKeyOf(r);
    if(!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  });
  const out = [];
  m.forEach(rows => {
    const nos = new Set(rows.map(r => S(r.no)));
    if(nos.size > 1) out.push(rows);
  });
  out.sort((a, b) => S(b[0].at).localeCompare(S(a[0].at)));
  return out;
}
/* 배너 한 줄 — 왼쪽은 눌러서 찾기, 오른쪽은 [확인함]·[🗑 삭제]. 두 종류(발주번호 중복·한 줄 중복)가 같은 모양을 쓴다.
   [✓ 확인함] = 봤다(다시 보기로 꺼내 볼 수 있음) / [🗑 삭제] = 다 처리했다(화면에서 아주 빠짐). */
function dupRow(inner, q, k, master){
  const off = master ? DUPOK.has(k) : (DUPOK.has(k) || DUPVOK.has(k));
  // 마스터 화면에서만 보이는 표시 — 업체가 이미 "맞다"고 확인한 건
  const vtag = (master && DUPVOK.has(k))
    ? '<span style="white-space:nowrap;font-size:11.5px;font-weight:800;color:#1e8e5a;background:#e8f7ef;'
      + 'border-radius:6px;padding:3px 8px">✅ 업체 확인</span>' : '';
  return '<div style="margin-top:8px;padding:8px 10px;border:1px solid #f0d4d4;border-radius:8px;'
    + 'background:#fff;display:flex;gap:8px;align-items:center">'
    /* ☑ 여러 건을 한 번에 지우려고 고르는 칸 (홍팀장 2026-09-17 — "하나씩 지우기만 가능한데
       전체 선택해서 한번에 지우기 가능하게"). 마스터만 — 지우는 버튼 자체가 마스터 전용이다. */
    + (master ? ('<input type="checkbox" class="dupck" data-dupk="' + esc(k) + '"'
        + ' style="flex:none;width:16px;height:16px;margin:0" title="이 건 선택">') : '')
    + '<div class="dupit" data-dupq="' + esc(q) + '" style="flex:1;min-width:0;cursor:pointer">' + inner + '</div>'
    + vtag
    + '<button class="ordb2" data-dupok="' + esc(k) + '" data-dupon="' + (off ? '0' : '1') + '"'
    + ' style="white-space:nowrap">' + (off ? '되돌리기' : (master ? '✓ 확인함' : '✓ 두 건 맞습니다')) + '</button>'
    // 🗑 아주 지우는 건 마스터만 — 업체가 지우면 우리가 확인할 기회가 사라진다
    + (master ? ('<button class="ordb2 warn" data-dupdel="' + esc(k) + '" title="다 처리한 건 — 목록에서 아주 지웁니다"'
        + ' style="white-space:nowrap">🗑 삭제</button>') : '')
    + '</div>';
}
function dupBanner(master){
  const cname = r => (master && S(r.cname)) ? ' <span style="color:var(--muted)">(' + esc(S(r.cname)) + ')</span>' : '';

  // ① 발주번호가 다른데 내용이 같은 것
  // 🗑 삭제한 건은 [다시 보기]에도 안 나온다 — 여기서 먼저 걷어낸다.
  const all = dupGroups(LIST).filter(rows => !DUPDEL.has(dupKeyOf(rows[0])));
  const hidA = all.filter(rows => dupHidden(dupKeyOf(rows[0]), master));
  const gs = DUPSHOWALL ? all : all.filter(rows => !dupHidden(dupKeyOf(rows[0]), master));
  // ② 한 줄 안에 같은 상품이 두 번
  const sall = sameProdGroups(LIST).filter(it => !DUPDEL.has(sameKeyOf(it)));
  const hidB = sall.filter(it => dupHidden(sameKeyOf(it), master));
  const ss = DUPSHOWALL ? sall : sall.filter(it => !dupHidden(sameKeyOf(it), master));

  /* 🔴 업체 화면에는 '확인 끝낸 N건 숨겨져 있습니다 · 다시 보기' 줄을 남기지 않는다
     (홍팀장 2026-09-07: "저게 계속 남으면 화면을 밀 것 같은데, 확인하면 아예 없애줘").
     업체는 확인하면 그 순간 화면에서 통째로 빠진다. 잘못 눌러도 **마스터 화면에는 그대로 남아 있어**
     (`✅ 업체 확인` 배지) 우리가 되돌릴 수 있다 — 되돌릴 길이 사라지는 게 아니다. */
  const hidden = master ? (hidA.length + hidB.length) : 0;
  if(!gs.length && !ss.length && !hidden) return '';
  const showAgain = '<a href="#" id="dupshowall" style="color:var(--accent)">다시 보기</a>';
  if(!gs.length && !ss.length) return '<div class="hint" style="margin:6px 2px">'
    + '🔁 확인 끝낸 ' + hidden + '건이 숨겨져 있습니다. ' + showAgain + '</div>';

  /* ☑ 한 번에 지우기 (홍팀장 2026-09-17) — 화면엔 종류별로 8건까지만 그리지만,
     [전체 선택]은 **안 보이는 나머지까지** 다 집는다(여기 담아둔 키 전체). 안 그러면 8건씩 몇 번을 눌러야 한다. */
  DUPALLKEYS = gs.map(rows => dupKeyOf(rows[0])).concat(ss.map(it => sameKeyOf(it)));

  let h = '<div class="ordbox" style="border-color:#e8b4b4;background:#fff7f7">';
  if(master && DUPALLKEYS.length) h += '<div style="display:flex;gap:9px;align-items:center;flex-wrap:wrap;margin-bottom:8px">'
    + '<label style="display:inline-flex;gap:5px;align-items:center;font-size:12.5px;font-weight:700;cursor:pointer">'
    + '<input type="checkbox" id="dupall" style="width:16px;height:16px;margin:0"> 전체 선택 (' + DUPALLKEYS.length + '건)</label>'
    + '<button class="ordb2 warn" id="dupdelsel" disabled style="white-space:nowrap">🗑 선택한 건 지우기</button>'
    + '<span id="dupselmsg" style="font-size:11.5px;color:var(--muted)"></span></div>';
  /* 🔴 2026-08-31 홍팀장 "접기가 너무 작게 있잖아" — 펼치는 건 링크 한 번인데 접으려면
     배너 맨 아래 잔글씨를 찾아야 했다. 접기는 **맨 위에 버튼으로** 둔다(스크롤 없이 닫히게). */
  if(hidden && DUPSHOWALL) h += '<div style="display:flex;justify-content:flex-end;margin-bottom:8px">'
    + '<button class="ordb2" id="dupfold" style="white-space:nowrap">✕ 확인 끝낸 ' + hidden + '건 접기</button></div>';
  if(gs.length){
    const show = gs.slice(0, 8);
    h += '<h3 style="color:#c0392b">🔁 같은 발주가 두 번 들어온 것으로 보입니다 — ' + gs.length + '건</h3>'
      /* 🔴 업체용 문구를 따로 쓴다 (홍팀장 2026-09-07).
         업체는 "확인을 눌러야 발주가 들어가나?" 로 읽는다 — **두 건 다 이미 접수돼 있다.**
         이 배너는 경고일 뿐 발주를 막지 않는다. 그 사실을 먼저 말해 준다. */
      + (master
        ? ('<div class="hint">발주번호가 다른데 <b>업체·상품·받는분·주소·연락처가 모두 같습니다.</b> '
          + '눌러서 확인하시고, 잘못 들어온 쪽을 <b>취소</b>해 주세요. '
          + '수량을 나눠 넣으신 것이면 <b>[확인함]</b>을 누르시면 목록에서 사라집니다. '
          + '한쪽을 취소하는 등 <b>다 처리한 건은 [🗑 삭제]</b> — 아주 빠져서 다시 안 뜹니다.</div>')
        : ('<div class="hint"><b>두 건 다 이미 접수됐습니다 — 이 표시는 확인용 안내입니다.</b> '
          + '같은 분께 두 번 보내는 것이 맞으면 <b>[✓ 두 건 맞습니다]</b>를 눌러 주세요. 그대로 출고됩니다. '
          + '잘못 들어간 것이면 그 발주를 <b>취소</b>해 주세요.</div>'))
      + show.map(rows => {
          const r = rows[0], nos = Array.from(new Set(rows.map(x => S(x.no))));
          return dupRow('<b>' + esc(S(r.prod)) + '</b> · ' + esc(S(r.rcv)) + cname(r)
            + '<div style="font-size:12px;color:var(--muted);margin-top:3px">'
            + nos.map(n => esc(n)).join(' · ') + ' — 눌러서 찾기</div>', S(r.rcv), dupKeyOf(r), master);
        }).join('')
      + (gs.length > show.length ? '<div class="hint" style="margin-top:8px">외 ' + (gs.length - show.length) + '건 더 있습니다.</div>' : '');
  }
  if(ss.length){
    const show = ss.slice(0, 8);
    h += '<h3 style="color:#c0392b' + (gs.length ? ';margin-top:14px' : '') + '">🔢 한 발주 안에 같은 상품이 두 번 — ' + ss.length + '건</h3>'
      + (master
        ? ('<div class="hint">업체에 <b>수량이 맞는지 물어보세요.</b> '
          + '맞으면 <b>[확인함]</b>, 잘못 담긴 것이면 업체가 <b>발주 내역에서 그 부분을 지우면</b> 됩니다. '
          + '다 처리한 건은 <b>[🗑 삭제]</b>로 아주 빼세요.</div>')
        : ('<div class="hint"><b>적어 주신 수량 그대로 접수돼 있습니다 — 이 표시는 확인용 안내입니다.</b> '
          + '합친 수량이 맞으면 <b>[✓ 두 건 맞습니다]</b>를 눌러 주세요. '
          + '잘못 담긴 것이면 발주 내역에서 그 줄을 고치거나 취소해 주세요.</div>'))
      + show.map(it => {
          const r = it.r, g = it.g;
          return dupRow('<b>' + esc(g.name) + '</b> — ' + g.n + '번 = <b>' + g.qty + '개</b> · ' + esc(S(r.rcv)) + cname(r)
            + '<div style="font-size:12px;color:var(--muted);margin-top:3px">'
            + esc(S(r.no)) + ' · ' + esc(S(r.prod)) + ' — 눌러서 찾기</div>', S(r.rcv), sameKeyOf(it), master);
        }).join('')
      + (ss.length > show.length ? '<div class="hint" style="margin-top:8px">외 ' + (ss.length - show.length) + '건 더 있습니다.</div>' : '');
  }
  // 접기 버튼은 배너 맨 위에 있다(위 참조) — 여기서 또 내면 id 가 둘이 돼 위 버튼이 안 잡힌다.
  if(hidden && !DUPSHOWALL) h += '<div class="hint" style="margin-top:8px">확인 끝낸 ' + hidden + '건은 숨겨져 있습니다. ' + showAgain + '</div>';
  return h + '</div>';
}
// 1 … 4 [5] 6 … 20 — 페이지가 많아도 버튼이 한 줄을 안 넘게
function pageNums(cur, total){
  const out = [];
  for(let i = 1; i <= total; i++){
    if(i === 1 || i === total || Math.abs(i - cur) <= 1) out.push(i);
    else if(out[out.length - 1] !== '…') out.push('…');
  }
  return out;
}
function bindPager(){
  /* 🔁 [확인함] — 서버에 남긴다. 화면에서 지우는 게 아니라 "봤다"를 적는 것이라
     원비 팀장 화면에서도 같이 사라진다 (홍팀장 2026-08-28). */
  document.querySelectorAll('[data-dupok]').forEach(btn => {
    btn.onclick = async e => {
      e.stopPropagation();
      const k = btn.getAttribute('data-dupok'), on = btn.getAttribute('data-dupon') === '1';
      btn.disabled = true; const old = btn.textContent; btn.textContent = '…';
      try{
        const j = await api('dupok', { token: ME.token, key: k, on });
        takeDupOk(j.dupok);
        ordersPaint();
      }catch(err){ alert(err.message); btn.disabled = false; btn.textContent = old; }
    };
  });
  /* 🗑 [삭제] — 다 처리한 중복 건을 목록에서 아주 뺀다 (홍팀장 2026-09-02).
     서버에는 `!키` 로 남는다. 확인함(`키`)이 이미 있으면 그것도 지워 한 건이 두 줄로 남지 않게 한다. */
  document.querySelectorAll('[data-dupdel]').forEach(btn => {
    btn.onclick = async e => {
      e.stopPropagation();
      const k = btn.getAttribute('data-dupdel');
      if(!confirm('이 건은 다 처리하신 건가요?\n\n목록에서 아주 지웁니다. [다시 보기]를 눌러도 나오지 않습니다.')) return;
      btn.disabled = true; const old = btn.textContent; btn.textContent = '…';
      try{
        let j = await api('dupok', { token: ME.token, key: '!' + k, on: true });
        if(DUPOK.has(k)) j = await api('dupok', { token: ME.token, key: k, on: false });
        takeDupOk(j.dupok);
        ordersPaint();
      }catch(err){ alert(err.message); btn.disabled = false; btn.textContent = old; }
    };
  });
  /* ☑ 여러 건 한 번에 지우기 (홍팀장 2026-09-17 — "이 발주 다시 넣어야 하는데 하나씩 지우기만 가능하다").
     [전체 선택]을 켜면 화면 밖 나머지까지(DUPALLKEYS) 대상이고, 아니면 체크한 줄만 지운다.
     ⚠️ 서버는 키를 하나씩만 받는다 → 순서대로 보낸다. 몇 건째인지 화면에 적어 멈춘 것처럼 보이지 않게 한다. */
  {
    const allBox = document.getElementById('dupall'), delBtn = document.getElementById('dupdelsel'),
          selMsg = document.getElementById('dupselmsg');
    if(delBtn){
      const boxes = () => [...document.querySelectorAll('.dupck')];
      const picked = () => (allBox && allBox.checked)
        ? DUPALLKEYS.slice()
        : boxes().filter(b => b.checked).map(b => b.getAttribute('data-dupk'));
      const sync = () => {
        const n = picked().length;
        delBtn.disabled = !n;
        delBtn.textContent = n ? ('🗑 선택한 ' + n + '건 지우기') : '🗑 선택한 건 지우기';
        if(selMsg) selMsg.textContent = (allBox && allBox.checked && DUPALLKEYS.length > boxes().length)
          ? ('화면에 안 보이는 ' + (DUPALLKEYS.length - boxes().length) + '건도 같이 지웁니다') : '';
      };
      if(allBox) allBox.onchange = () => { boxes().forEach(b => { b.checked = allBox.checked; }); sync(); };
      boxes().forEach(b => { b.onclick = e => e.stopPropagation(); b.onchange = () => {
        if(allBox && allBox.checked && !b.checked) allBox.checked = false;   // 하나라도 풀면 '전체'가 아니다
        sync();
      }; });
      delBtn.onclick = async e => {
        e.stopPropagation();
        const keys = picked(); if(!keys.length) return;
        if(!confirm(keys.length + '건을 목록에서 아주 지울까요?\n\n다 처리하신 건만 지우세요. [다시 보기]를 눌러도 나오지 않습니다.')) return;
        delBtn.disabled = true;
        let j = null, done = 0, failed = [];
        for(const k of keys){
          delBtn.textContent = '지우는 중… ' + (done + 1) + '/' + keys.length;
          try{
            j = await api('dupok', { token: ME.token, key: '!' + k, on: true });
            if(DUPOK.has(k)) j = await api('dupok', { token: ME.token, key: k, on: false });
            done++;
          }catch(err){ failed.push(k); }
        }
        if(j) takeDupOk(j.dupok);
        ordersPaint();
        if(failed.length) alert(done + '건 지웠습니다. ' + failed.length + '건은 실패했습니다 — 다시 눌러주세요.');
      };
      sync();
    }
  }
  const sa = document.getElementById('dupshowall');
  if(sa) sa.onclick = e => { e.preventDefault(); DUPSHOWALL = true; ordersPaint(); };
  const fo = document.getElementById('dupfold');
  if(fo) fo.onclick = e => { e.preventDefault(); DUPSHOWALL = false; ordersPaint(); };
  // 🔁 중복 항목을 누르면 그 받는분으로 검색해 두 발주를 나란히 보여준다
  document.querySelectorAll('[data-dupq]').forEach(el => {
    el.onclick = () => {
      OQ = el.getAttribute('data-dupq') || '';
      OST = '';
      const s = document.getElementById('osearch');
      if(s) s.value = OQ;
      syncFbtn(); OPAGE = 1; resetEdit(); ordersPaint();
    };
  });
  const c = document.getElementById('oclr');
  if(c) c.onclick = () => {
    OQ = ''; OST = ''; OD = '';
    const s = document.getElementById('osearch'); if(s) s.value = '';
    const dd = document.getElementById('oday'); if(dd) dd.value = '';
    syncFbtn(); OPAGE = 1; resetEdit(); ordersPaint();
  };
}
function syncFbtn(){
  document.querySelectorAll('[data-ost2]').forEach(b => b.classList.toggle('on', b.getAttribute('data-ost2') === OST));
}
/* 수정 중인 줄의 상품 칸 — **상품명은 글자로 두고 수량만 입력칸**으로 준다.
   "1개 시켰는데 2개로 해주세요"는 흔하지만, 상품이 바뀌는 건 취소하고 다시 넣는 게 맞다(사장님 2026-08-20).
   서버도 이름을 대조해서 다르면 거부한다 — 화면만 막아두면 막은 게 아니다. */
function splitProd(s){
  return S(s).split('/').map(x => {
    const t = boneBack(x), m = t.match(/^(.*?)\s*[xX×]\s*(\d+)$/);
    return m ? {name:S(m[1]), qty:m[2]} : {name:t, qty:''};
  });
}
function qtyCells(no, r){
  return splitProd(r.prod).map((p, i) => '<span class="qline">' + esc(p.name)
    + (p.qty !== '' ? ' <b>x</b> <input class="ordin qin" data-no="' + esc(no) + '" data-seq="' + esc(String(r.seq)) + '" data-qi="' + i
        + '" data-name="' + esc(p.name) + '" inputmode="numeric" value="' + esc(p.qty) + '">' : '')
    + '</span>').join('');
}
/* 📦 합포장 후보 = 아직 접수인 줄 중 받는분·주소·연락처(+송장명·주문처 연락처)가 같은 줄이 2개 이상 (2026-10-27 홍팀장).
   서버 doMerge 와 같은 열쇠. 몇 줄이 합쳐지는지 돌려준다(0이면 버튼 없음). */
function mergeable(list){
  const m = new Map();
  list.filter(r => r.state === '접수').forEach(r => {
    const k = [S(r.biz), D(r.otel), S(r.rcv).replace(/\s+/g, ''), S(r.addr).replace(/\s+/g, ''), D(r.tel)].join('\u0001');
    if(!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  });
  /* 🔴 같은 상품이 여러 줄 = 박스 한도·무료배송으로 일부러 나눈 줄 → 후보에서 뺀다 (O261027-023 홍가리비 x 10 × 13줄을 띄웠다).
     무료배송은 서버(doMerge)가 한 번 더 뺀다. */
  const nm = p => pkey(S(p).replace(/\s*[xX×]\s*\d+.*$/, ''));
  let n = 0;
  m.forEach(g => {
    const cnt = {}; g.forEach(r => { const k = nm(r.prod); cnt[k] = (cnt[k] || 0) + 1; });
    const ok = g.filter(r => S(r.prod).indexOf(' / ') >= 0 || cnt[nm(r.prod)] === 1);
    if(ok.length > 1) n += ok.length - 1;
  });
  return n;
}
function orderCard(no, list, master){
  let h = '';
  {
    const f = list[0];
    const live = list.filter(r => r.state !== '취소');
    const sent = live.length && live.every(r => r.state === '완료');
    const st = !live.length ? '취소' : (sent ? '완료' : '접수');
    const canPick = list.some(r => r.state === '접수');
    h += '<div class="ordcard' + (sent ? ' sent' : '') + (!live.length ? ' dead' : '') + '">'
      + '<div class="ordhd">'
      +   '<div><span class="ono">' + esc(no) + '</span>'
      +     '<span class="ordst ' + (st === '취소' ? 'no' : (st === '접수' ? 'new' : 'go')) + '">'
      +       (st === '완료' ? (master ? '✅ 당일 시트 전송됨' : '✅ 발주 확인됨') : (st === '취소' ? '취소됨' : '접수'))
      +     '</span>'
      +     (master && NEWNOS.has(S(no)) ? '<span class="onewb">NEW</span>' : '')
      +     (master && NO_TAKE.test(S(f.cname)) ? '<span class="ordst no" style="background:#c0392b;color:#fff">⛔ 발주 안 받는 업체</span>' : '')
      +     (master && ACKON && st === '접수' && ackMissing(no).length
              ? '<span class="ordst wait">👀 ' + ackMissing(no).map(m => esc(nick(m.name))).join('·') + ' 미확인</span>' : '')
      +   '</div>'
      +   '<div class="ometa">' + esc(short(f.at)) + ' · ' + list.length + '건'
      +     (master ? ' · <b>' + esc(f.cname) + '</b>' : '') + '</div>'
      + '</div>'
      + '<div class="ordtblwrap"><table class="ordtbl olist"><thead><tr>'
      +   (canPick ? '<th class="ck"><input type="checkbox" class="ordall" data-no="' + esc(no) + '" title="전체 선택"></th>' : '<th class="ck"></th>')
      +   (master ? '<th>송장업체</th>' : '')
      +   '<th>상품</th><th>받는분</th><th>주소</th><th>연락처</th><th>메시지</th></tr></thead><tbody>'
      +   list.map(r => {
            const dead = r.state === '취소', done = r.state === '완료';
            const ed = isEditing(no, r.seq);
            const cell = (f, cls) => ed
              ? '<td class="' + (cls || '') + '"><input class="ordin ein" data-no="' + esc(no) + '" data-seq="' + esc(String(r.seq)) + '" data-f="' + f + '" value="' + esc(r[f] || '') + '"></td>'
              : '<td class="' + (cls || '') + '">' + esc(r[f] || '') + '</td>';
            return '<tr class="' + (dead ? 'xrow' : '') + (ed ? ' erow' : '') + '">'
              + '<td class="ck">' + ((!dead && !done)
                  ? '<input type="checkbox" class="ordpick" data-no="' + esc(no) + '" data-seq="' + esc(String(r.seq)) + '"' + (ed ? ' checked' : '') + '>'
                  : (done ? '<span class="lock" title="당일 시트로 넘어가 고치거나 취소할 수 없습니다">🔒</span>' : '')) + '</td>'
              + (master ? '<td>' + esc(r.biz) + '</td>' : '')
              + '<td class="pd">' + (ed ? qtyCells(no, r) : (esc(r.prod) + badNow(r.prod))) + '</td>'
              + cell('rcv') + cell('addr', 'ad') + cell('tel', 'tl') + cell('msg')
              + '</tr>';
          }).join('')
      + '</tbody></table></div>'
      + '<div class="ordbar" style="margin-bottom:0;margin-top:10px">'
      + (master
          ? (sent
              ? '<button class="ordb2 done" disabled>✅ 당일 시트로 보냈습니다</button>'
              : (live.length ? '<button class="ordb2 pri" data-opush="' + esc(no) + '">📤 당일 시트로 보내기</button>' : ''))
            + (!sent && mergeable(list) ? '<button class="ordb2" data-omerge="' + esc(no) + '" title="받는분·주소·연락처가 같은 접수 줄을 한 줄(A x 2 / B x 1)로 합칩니다">📦 합포장</button>' : '')
          : '')
      + (EDIT_NO === no
          ? '<button class="ordb2 pri" data-osave="' + esc(no) + '">💾 수정 완료</button>'
            + '<button class="ordb2" data-oecx="1">되돌리기</button>'
            + '<span class="hint" style="align-self:center">성함 · 주소 · 연락처 · 메시지만 고칠 수 있습니다</span>'
          : (canPick ? '<button class="ordb2" data-oed="' + esc(no) + '">✏️ 선택한 건 수정</button>'
                     + '<button class="ordb2 warn" data-ocn="' + esc(no) + '">✕ 선택한 건 취소</button>' : ''))
      + '</div>'
      + (master && sent ? '<div class="hint" style="margin-top:6px">' + esc(f.done ? short(f.done) + ' 전송' : '전송됨') + ' — 다시 보내지지 않습니다</div>' : '')
      + (master && ACKON ? ackLine(no) : '')
      + '</div>';
  }
  return h;
}
/* ⚙️ 당일 시트 주소 칸 (마스터만) — 시트는 매월 바뀐다.
   비서·발주서 변환기와 같은 방식으로 화면에서 갈아끼운다(사장님 2026-08-20: "비서처럼 그게 편해"). */
function cfgBox(){
  return '<div class="ordbox cfg" id="ordcfg">'
    + '<h3>⚙️ 당일 시트 <button class="ordb2" id="cfg_tg" style="padding:3px 10px;font-size:11.5px;margin-left:6px">주소 바꾸기</button>'
    +   '<span class="cfgst" id="cfg_state">확인 중…</span>'
    +   '<button class="ordb2" id="cfg_auto" style="display:none;padding:3px 10px;font-size:11.5px;margin-left:8px"title="평일 09:30~16:50 10분마다 접수 발주를 당일 시트로 자동으로 보냅니다 (주말·공휴일 제외)">⏱ 자동 보내기 …</button>'
    +   '<span class="hint" id="cfg_auto_last" style="margin-left:6px;font-weight:400"></span>'
    +   '<button class="ordb2" id="cfg_af" style="padding:3px 10px;font-size:11.5px;margin-left:8px" title="보낸 뒤 수량 대조 → 재고 없음 → 발주 웹 F3·F4 까지 (홍팀장 PC 수량 웹 탭이 켜져 있어야 돈다)">🤖 자동 발주 …</button>'
    +   '<span class="hint" id="cfg_af_last" style="margin-left:6px;font-weight:400"></span></h3>'
    + '<div id="cfg_form" style="display:none;margin-top:9px">'
    +   '<div class="hint" style="margin-bottom:6px">발주를 넣는 시트 주소를 통째로 붙여넣어 주세요. 매월 새 시트로 바뀌면 여기만 갈아끼우시면 됩니다.<br>'
    +     '⚠️ <b>사장님 계정에 편집 권한이 있는 시트</b>여야 합니다.</div>'
    +   '<div style="display:grid;grid-template-columns:1fr 110px;gap:8px">'
    +     '<input class="ordin" id="cfg_url" placeholder="https://docs.google.com/spreadsheets/d/…">'
    +     '<input class="ordin" id="cfg_tab" placeholder="탭 이름" value="당일">'
    +   '</div>'
    +   '<div class="ordbar" style="margin-bottom:0"><button class="ordb2 pri" id="cfg_save">💾 저장하고 확인</button>'
    +     '<span class="hint" id="cfg_msg" style="align-self:center"></span></div>'
    + '</div></div>';
}
async function cfgLoad(){
  const st = document.getElementById('cfg_state');
  if(!st) return;
  try{
    const j = await api('getcfg', {token: ME.token});
    st.textContent = j.state || '';
    st.className = 'cfgst ' + (j.good ? 'ok' : 'bad');
    const u = document.getElementById('cfg_url');
    if(u && j.url) u.value = j.url;
    const t = document.getElementById('cfg_tab');
    if(t && j.tab) t.value = j.tab;
    if(!j.good){ const f = document.getElementById('cfg_form'); if(f) f.style.display = ''; }
  }catch(e){ st.textContent = e.message || '확인하지 못했습니다'; st.className = 'cfgst bad'; }
}
function cfgBind(){
  const tg = document.getElementById('cfg_tg');
  if(tg) tg.onclick = () => { const f = document.getElementById('cfg_form'); f.style.display = (f.style.display === 'none' ? '' : 'none'); };
  const sv = document.getElementById('cfg_save');
  if(sv) sv.onclick = async () => {
    const msg = document.getElementById('cfg_msg');
    sv.disabled = true; msg.textContent = '확인 중…';
    try{
      const j = await api('setcfg', {token: ME.token, url: document.getElementById('cfg_url').value, tab: document.getElementById('cfg_tab').value});
      const st = document.getElementById('cfg_state');
      st.textContent = j.state; st.className = 'cfgst ok';
      msg.textContent = '';
      document.getElementById('cfg_form').style.display = 'none';
      toast('당일 시트를 연결했습니다');
    }catch(e){ msg.textContent = e.message || '저장하지 못했습니다'; }
    finally{ sv.disabled = false; }
  };
  /* ⏱ 자동 보내기 켜기/끄기 (2026-12-03 홍팀장) — 09:30~16:50 10분마다 서버(pg_cron)가 [📤 한번에 보내기]를 대신 누른다. */
  const ab = document.getElementById('cfg_auto');
  const paintAuto = j => {
    if(!ab) return;
    ab.dataset.on = j.on ? '1' : '0';
    ab.textContent = j.on ? '⏱ 자동 보내기 켜짐' : '⏸ 자동 보내기 꺼짐';
    ab.style.background = j.on ? '#e6f6ea' : '#fde2e2';
    ab.style.color = j.on ? '#1a7f37' : '#b42318';
    const l = document.getElementById('cfg_auto_last');
    const hm = s => S(s).slice(11, 16);
    if(l) l.textContent = (j.last && j.last.at ? '확인 ' + hm(j.last.at) : '')
      + (j.sent && j.sent.at ? ' · 마지막 보냄 ' + hm(j.sent.at) + ' ' + j.sent.sent + '묶음 ' + j.sent.lines + '줄' + (j.sent.fail ? ' · 실패 ' + j.sent.fail : '') : '');
  };
  /* 🔄 1분마다 상태 다시 읽기 — 자동으로 보낸 게 새로 생기면 발주 목록도 저절로 새로고침 (12-03 홍팀장 「새로고침 눌러야 보인다」).
     줄 고치는 중(EDIT_NO)엔 목록을 안 건드린다. 발주 화면이 닫히면(버튼이 없어지면) 멈춘다. */
  const tick = (first) => api('autopushset', {token: ME.token}).then(j => {
    paintAuto(j);
    const key = j.sent && j.sent.at ? j.sent.at + '|' + j.sent.sent : '';
    if(!first && key && key !== window.__apSentKey && !EDIT_NO && typeof reloadOrders === 'function') reloadOrders();
    window.__apSentKey = key;
  });
  if(ab){
    tick(true).catch(() => { ab.textContent = '⏱ 자동 보내기 ?'; });
    if(window.__apTimer) clearInterval(window.__apTimer);
    window.__apTimer = setInterval(() => {
      if(!document.getElementById('cfg_auto')){ clearInterval(window.__apTimer); window.__apTimer = null; return; }
      if(document.hidden) return;
      tick(false).catch(() => {});
    }, 60000);
    ab.onclick = async () => {
      const on = ab.dataset.on !== '1';
      if(!on && !confirm('자동 보내기를 끌까요?\n\n끄면 접수 발주는 [📤 한번에 보내기]로 직접 보내셔야 합니다.')) return;
      ab.disabled = true;
      try{ const j = await api('autopushset', {token: ME.token, on}); paintAuto(j); toast(j.on ? '자동 보내기를 켰습니다' : '자동 보내기를 껐습니다'); }
      catch(e){ alert(e.message || '바꾸지 못했습니다'); }
      finally{ ab.disabled = false; }
    };
  }
  /* 🤖 자동 발주 (2026-12-03 홍팀장) — 수량 웹 패널(qty-bridge autoFlow)이 보낸 뒤 대조·재고 없음·발주 웹 F3·F4 까지.
     한 판 = 대조 → 재고 없음 → F3 → F4 → 오늘 날짜 탭 이동. 버튼은 꺼짐 ↔ 켜짐 두 가지(«F3까지만»은 12-03 폐기 — 등록이 안 돼 발주가 쌓인다).
     막혀도(⛔) 패널이 10분마다 다시 시도한다 — 버튼으로 풀 필요 없음, 사유만 보여 준다. */
  const fb = document.getElementById('cfg_af');
  const paintAf = j => {
    if(!fb) return;
    fb.dataset.on = j.on || '0'; fb.dataset.hold = j.hold ? '1' : '';
    fb._hold = j.hold || null;
    const lab = j.on === 'night' ? '🌙 자동 발주 업무 시간 외만' + (j.work ? ' (지금 쉼)' : '') : (j.on && j.on !== '0') ? '🤖 자동 발주 켜짐' : '🤖 자동 발주 꺼짐';
    const off = !j.on || j.on === '0';
    /* 버튼 글자는 켜짐/꺼짐만 — 막힘은 옆 글씨로(12-03 「막힘 버튼이 뭔데」: 막힘 글자를 누르면 «끌까요?»라 꺼졌다) */
    fb.textContent = j.run && !off ? '🤖 진행 중 · ' + S(j.run.step) : lab;
    fb.style.background = off ? '#fde2e2' : '#e6f6ea';
    fb.style.color = off ? '#b42318' : '#1a7f37';
    const l = document.getElementById('cfg_af_last');
    if(l) l.style.color = j.hold && !off ? '#b42318' : '';
    if(l) l.textContent = j.hold && !off ? '⛔ 막힘 · ' + ((j.hold.since ? S(j.hold.since).slice(11, 16) + '부터 ' : '') + S(j.hold.step) + ' — ' + S(j.hold.msg).slice(0, 80) + ' (10분마다 다시)')
      : (j.last && j.last.at ? '마지막 ' + S(j.last.at).slice(11, 16) + ' ' + S(j.last.msg).slice(0, 80) : '');
  };
  if(fb){
    const afTick = () => api('autoflowset', {token: ME.token}).then(paintAf).catch(() => { fb.textContent = '🤖 자동 발주 (서버 준비 전)'; fb.disabled = true; });
    afTick();
    if(window.__afTimer) clearInterval(window.__afTimer);
    window.__afTimer = setInterval(() => {
      if(!document.getElementById('cfg_af')){ clearInterval(window.__afTimer); window.__afTimer = null; return; }
      if(!document.hidden) afTick();
    }, 60000);
    fb.onclick = async () => {
      let arg = null;
      const on = fb.dataset.on && fb.dataset.on !== '0';
      const h = fb._hold;
      const why = h && on ? '지금 막혀 있습니다: ' + S(h.step) + ' — ' + S(h.msg) + '\n(10분마다 다시 시도 중)\n\n' : '';
      if(!confirm(why + (on ? '자동 발주를 끌까요?\n\n자동 보내기도 같이 꺼집니다 — 접수 발주는 [📤 한번에 보내기]로 직접.' : '자동 발주를 켤까요?\n\n10분마다 접수 발주를 당일 시트로 보내고(자동 보내기 같이 켜짐) 한 판 = 수량 대조 → 재고 없음 → 발주 웹 F3 → F4 → 오늘 날짜 탭 이동.\n막히면 폰으로 알리고 10분마다 다시 시도합니다.'))) return;
      arg = {on: on ? '0' : '1'};
      fb.disabled = true;
      try{
        const j = await api('autoflowset', Object.assign({token: ME.token}, arg));
        paintAf(j);
        /* ⏹ 돌던 판이 있으면 패널이 몇 초 안에 멈추고 «어디까지 했는지» 를 남긴다 → 그 글을 받아 바로 띄운다 (12-03 홍팀장) */
        if(arg.on === '0' && j.run){
          const t0 = Date.now(), was = j.last && j.last.at;
          toast('자동 발주 «' + S(j.run.step) + '» 중 — 바로 멈추는 중…');
          const wait = async () => {
            const k = await api('autoflowset', {token: ME.token}).catch(() => null);
            if(k) paintAf(k);
            if(k && k.last && k.last.at !== was && /중지/.test(S(k.last.msg))){ alert('자동 발주 중지\n\n' + S(k.last.msg)); return; }
            if(Date.now() - t0 < 90000) setTimeout(wait, 3000);
            else alert('자동 발주를 껐는데 패널에서 «멈춤» 기록이 안 왔습니다.\n마지막 단계: ' + S(j.run.step) + '\n수량 웹 탭이 닫혔거나 응답이 늦은 것 — 당일 시트·발주 웹 [발주 조회]를 확인해 주세요.');
          };
          setTimeout(wait, 3000);
        }
      }
      catch(e){ alert(e.message || '바꾸지 못했습니다'); }
      finally{ fb.disabled = false; }
    };
  }
  cfgLoad();
}

// 2026-08-20 16:45 → 08-20 16:45 (시트가 날짜로 돌려주는 긴 형식도 여기서 자른다)
function short(s){
  const t = S(s);
  const m = t.match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/);
  return m ? (m[2] + '-' + m[3] + ' ' + m[4]) : t;
}
/* 발주묶음을 우리 양식(9칸/10칸) 텍스트로.
   평소 당일 시트로 보내는 건 웹앱이 한다 — 사람 손이 끼면 "복사만 하고 완료를 안 눌러" 중복이 나기 때문(사장님).
   🔴 2026-09-28 홍팀장 요청으로 카드에 [📋 주문 복사] 를 달았다: 취소가 들어와 시트에서 지운 뒤
      "다시 보내달라"는 경우에 쓴다. 그 버튼은 **복사만** 하고 전송 상태는 건드리지 않는다. */
function ordersTsv(rows){
  const nine = [], ten = [];
  rows.forEach(r => {
    // 🔒 옛 발주에 주소가 남아 있어도 여기서 다시 시트로 흘러가지 않게 (홍팀장 2026-09-04)
    const oa = r.biz ? outAddr(r.biz, r.oaddr) : outAddr(r.cname, r.oaddr);
    if(r.biz) ten.push([r.cname, r.biz, oa, r.otel, '', r.prod, r.rcv, r.addr, r.tel, r.msg]);
    else      nine.push([r.cname, oa, r.otel, '', r.prod, r.rcv, r.addr, r.tel, r.msg]);
  });
  return [tsv(nine), tsv(ten)].filter(Boolean).join('\n');
}
let LIST = [];
async function reloadOrders(){
  const sub = document.getElementById('subView');
  if(!sub) return;
  try{ sub.innerHTML = await ordersView(); ordersBind(); }catch(e){ toast(e.message || '다시 불러오지 못했습니다'); }
}
// 발주 내역 화면을 그린 뒤 호출 (검색·페이지 + 마스터의 ⚙️ 시트 설정 칸)
let otmr = null;
function ordersBind(){
  if(ME && ME.master) cfgBind();
  const s = document.getElementById('osearch');
  if(s){
    s.oninput = () => { clearTimeout(otmr); otmr = setTimeout(() => { OQ = s.value; OPAGE = 1; resetEdit(); ordersPaint(); }, 250); };
    s.onkeydown = e => { if(e.key === 'Escape'){ s.value = ''; OQ = ''; OPAGE = 1; resetEdit(); ordersPaint(); } };
  }
  // 📅 날짜 고르기 — 화면 안에서만 거른다(서버를 다시 부르지 않는다)
  const dd = document.getElementById('oday');
  if(dd) dd.onchange = () => { OD = dd.value || ''; OPAGE = 1; resetEdit(); ordersPaint(); };
  ordersPaint();
  /* 🔴 화면을 연 것은 확인이 아니다 (사장님 2026-08-25) — [👀 확인함]을 눌러야 확인이다.
     예전엔 여기서 전부 읽음 처리해서, 목록이 뜨기도 전에 닫으면 알림만 조용히 꺼졌다. */
  if(ME && ME.master){
    if(ACKON){ badgeOrders(unackNos(LIST).length); popHide(); }
    else seenMarkAll();                       // 구버전 웹앱이 붙어 있는 동안만 옛 방식
  }
}

/* ══ 🔔 새 발주 알림 (마스터 전용 · 홍팀장 2026-08-24) ═══════════════
   "업체가 발주해도 new 나 수량이 안 떠. 이럼 알 수가 없잖아."
   ① 1분마다 발주 목록을 뒤에서 확인한다 (탭이 보일 때만 — 숨은 탭은 쉰다)
   ② 안 본 발주 개수를 [📋 발주 내역] 메뉴 배지에 띄운다
   ③ 새로 들어온 발주는 오른쪽 아래 팝업으로 알린다 — 누르면 발주 내역으로 간다
   ④ 발주 내역을 보고 있는 중이면 팝업 대신 목록을 바로 새로 그린다 (수정 중엔 안 건드린다)
   '봤다'의 기준 = 발주 내역 화면을 연 것. 기기별 localStorage 에 발주번호로 기록한다. */
const SEENK = NS + 'orders_seen_v1';
let NEWNOS = new Set();          // 이번 내역 화면에서 NEW 를 달아줄 발주번호
let NOTIFIED = new Set();        // 이미 팝업으로 알린 발주번호 (1분마다 같은 팝업이 또 뜨지 않게)

/* ══ 👀 확인 — 찬화·원비 **둘 다** 눌러야 알림이 꺼진다 (사장님 2026-08-25) ═══
   사장님: "내가 안 누르면 확인해야 할 발주로 해줘. 나랑 원비 둘 중 하나가 확인 안 했으면 알림 떠 있게."
   🔴 왜 바꿨나 — 2026-08-24 밤 22:48 발주를 아무도 못 보고 아침을 맞을 뻔했다. 원인은 두 가지였다.
      ① '봤다'를 **브라우저(localStorage)** 에 적었다 → 기기가 다르면 따로 놀고, 무엇보다
         한 사람이 본 것이 두 사람 다 본 것처럼 취급돼 알림이 꺼졌다.
      ② **화면을 여는 것만으로 읽음 처리**했다 → 목록이 뜨기 전에 닫아도 알림만 사라졌다.
   → 이제 확인은 **사람이 [👀 확인함]을 누른 것**이고, 기록은 **시트(발주_확인 탭)** 에 남는다.
   ⚠️ 알림(배지·팝업)이 붙는 대상은 **아직 처리 안 된(접수) 발주**다. 당일 시트로 나갔거나
      취소된 건은 이미 결말이 난 것이라 알림에서 빠진다 — 카드의 '누가 봤나' 표시는 그대로 남는다. */
let ACKON = false;               // 웹앱이 확인 기능을 아는 버전인가 (구버전이면 옛 방식으로 돈다)
let MASTERS = [];                // 확인해야 할 사람들 — 계정 시트에서 권한이 '마스터'인 전원
let ACKS = {};                   // 발주번호 → [{id,name,at}]
let MEID = '';
const lower = s => S(s).toLowerCase();
// '마스터 유통(찬화)' → '찬화'. 카드에 이름 두 개가 나란히 붙어서 짧아야 읽힌다.
function nick(name){ const m = S(name).match(/\(([^)]+)\)/); return m ? m[1] : S(name); }
function takeAcks(j){
  if(j && Array.isArray(j.dupok)) takeDupOk(j.dupok);         // 🔁 확인 끝난 / 🗑 지운 중복 쌍 (서버가 들고 있다)
  ACKON = !!(j && j.masters && j.masters.length);
  if(!ACKON) return;
  MASTERS = j.masters; ACKS = j.acks || {}; MEID = lower(j.meId || (ME && ME.id));
}
function ackedBy(no){ return (ACKS[S(no)] || []).map(a => lower(a.id)); }
function ackMissing(no){ const done = ackedBy(no); return MASTERS.filter(m => done.indexOf(lower(m.id)) < 0); }
function ackedMe(no){ return ackedBy(no).indexOf(MEID) >= 0; }
// 발주번호 → 그 묶음의 줄들
function groupNos(rows){
  const m = new Map();
  (rows || []).forEach(r => { const k = S(r.no); if(!m.has(k)) m.set(k, []); m.get(k).push(r); });
  return m;
}
// 아직 처리 안 된(접수) 묶음인가 — 취소·전송완료는 알림 대상이 아니다
function pending(list){
  const live = list.filter(r => S(r.state) !== '취소');
  return !!live.length && !live.every(r => S(r.state) === '완료');
}
// 🔔 알림에 걸릴 발주 = 아직 처리 안 됐고, 둘 중 하나라도 확인 안 누른 것
function unackNos(rows){
  const out = [];
  groupNos(rows).forEach((list, no) => { if(pending(list) && ackMissing(no).length) out.push(no); });
  return out;
}
// 카드의 NEW = 내가 아직 안 누른 미처리 발주 (상대만 안 누른 건 NEW 없이 '미확인' 표시만)
function newSet(rows){
  if(!ACKON){ const s = seenSet(); return new Set((rows || []).map(r => S(r.no)).filter(no => !s.has(no))); }
  const out = new Set();
  groupNos(rows).forEach((list, no) => { if(pending(list) && !ackedMe(no)) out.add(no); });
  return out;
}
/* 카드 아래 '누가 봤나' 한 줄 — 누가 안 봤는지가 한눈에 보여야 서로 미루지 않는다 */
function ackLine(no){
  const done = ACKS[S(no)] || [];
  const chips = MASTERS.map(m => {
    const hit = done.filter(a => lower(a.id) === lower(m.id))[0];
    return hit ? '<span class="ackok">✅ ' + esc(nick(m.name)) + ' <b>' + esc(short(hit.at)) + '</b></span>'
               : '<span class="ackno">⬜ ' + esc(nick(m.name)) + ' 미확인</span>';
  }).join('');
  return '<div class="ackline">' + chips
    + '<button class="ordb2 ocpb" data-ocp="' + esc(no) + '" title="이 발주를 시트 붙여넣기용으로 복사합니다 (9칸/10칸 자동)">📋 주문 복사</button>'
    + (ackedMe(no) ? '' : '<button class="ordb2 ackb" data-oack="' + esc(no) + '">👀 확인했습니다</button>')
    + '</div>';
}
function seenSet(){ try{ return new Set(JSON.parse(localStorage.getItem(SEENK) || '[]')); }catch(e){ return new Set(); } }
function seenSave(s){ try{ localStorage.setItem(SEENK, JSON.stringify(Array.from(s).slice(-800))); }catch(e){} }
function seenMarkAll(){
  const s = seenSet();
  LIST.forEach(r => s.add(S(r.no)));
  seenSave(s);
  badgeOrders(0);
  popHide();
}
function badgeOrders(n){
  const b = document.getElementById('ordsBadge');
  if(!b) return;
  b.textContent = n > 99 ? '99+' : String(n);
  b.style.display = n ? '' : 'none';
}
function popHide(){ const p = document.getElementById('ordpop'); if(p) p.remove(); }
/* ⛔ 발주 안 받는 업체(빅피쉬마켓, 홍팀장 2026-09-22) — 업체 화면엔 아무 티도 안 낸다. 마스터 화면에만 빨간 딱지,
   당일 시트로 보내면 서버(index.ts NO_TAKE)가 그 줄을 빨갛게 칠한다. 두 곳 같이 고칠 것. */
const NO_TAKE = /빅피쉬/;

/* 🚨 «지금은 못 파는 상품인데 발주가 넘어온 것» 을 마스터 화면에서 잡는다 (2026-09-28 홍팀장
   "젤 중요한 건 발주가 안 되어야 하는 상품인데 발주가 넘어온다던지 하는 것들 체크하는 거").
   카탈로그에서 감추는 것과 발주가 들어오는 것은 **다른 자리**다 — 감추기 전에 담아둔 것,
   파일·붙여넣기로 이름을 직접 적은 것, 어제부터 열어둔 탭에서 넣은 것은 그대로 들어온다.
   그래서 «지금 상태»로 다시 보고 딱지를 붙인다. 발주를 막지는 않는다 — 보고 판단하는 건 사람이다.
   ⚠️ 합포장 줄은 ` / ` 로 여러 상품이 묶여 있어 낱개로 쪼개서 본다. */
function badNow(prod) {
  try {
    if (!ME || !ME.master) return '';                       // 마스터에게만 보인다
    const why = (typeof mcExcWhy === 'function') ? mcExcWhy : null;
    const isX = (typeof isExc === 'function') ? isExc : null;
    if (!why && !isX) return '';
    const tags = [];
    String(prod || '').split(' / ').forEach((part) => {
      const nm = String(part).replace(/\s*[xX×]\s*\d+\s*$/, '').trim();
      if (!nm) return;
      const w = why ? why(nm) : '';
      if (typeof isZeroQ === 'function' && isZeroQ(nm)) tags.push('🚫 재고 없음');   // 소량은 2026-09-29부터 발주 가능 — 딱지 안 붙인다
      if (w === '품절') tags.push('🚫 품절');
      else if (w === '꺼둠') tags.push('🔌 꺼둠');
      else if (isX && isX(nm)) tags.push('🚫 예외');
    });
    if (!tags.length) return '';
    const uniq = tags.filter((t, i) => tags.indexOf(t) === i);
    return ' <span class="badnow" title="지금은 못 파는 상품인데 발주가 들어왔습니다 — 확인이 필요합니다">'
         + uniq.join(' ') + '</span>';
  } catch (e) { return ''; }
}
function popShow(groups, total){
  css();                                   // 발주 화면을 안 거쳐도 스타일이 있어야 한다
  popHide();
  const d = document.createElement('div');
  d.className = 'ordpop'; d.id = 'ordpop';
  const names = groups.slice(0, 3).map(g => '<b>' + esc(g.name || '이름없음') + '</b> ' + g.cnt + '건'
      + (NO_TAKE.test(S(g.name)) ? ' <b style="color:#c0392b">⛔ 발주 안 받음</b>' : '')).join(' · ')
    + (groups.length > 3 ? ' 외 ' + (groups.length - 3) + '곳' : '');
  d.innerHTML = '<button class="opx" title="닫기">✕</button>'
    + '<div class="opt">' + (ACKON ? '👀 확인 안 한 발주 ' + total + '건' : '🔔 새 발주 ' + total + '건이 들어왔습니다') + '</div>'
    + '<div class="opl">' + names + '</div>'
    + '<div class="oph">눌러서 발주 내역 확인 →</div>';
  d.onclick = e => {
    if(e.target.closest && e.target.closest('.opx')){ popHide(); return; }   // ✕는 닫기만 — 배지는 남는다
    popHide();
    if(location.hash.replace(/^#/, '') === 'orders') reloadOrders();
    else location.hash = 'orders';
  };
  document.body.appendChild(d);
}
let PBUSY = false;
/* 🔔 1분마다 도는 자리라 **여기가 제일 가벼워야 한다** (홍팀장 2026-08-26: "속도가 너무 느리다").
   예전엔 이 자리에서 `list` 를 불러 발주 표 전체를 받아왔다 — 화면이 쓰는 건 건수뿐인데.
   지금은 요약만 주는 `poll` 을 쓰고, 웹앱이 옛 버전이라 `poll` 을 모르면 한 번만 옛 방식으로 내려간다. */
let POLL_LIGHT = true;
async function pollOrders(){
  if(PBUSY || document.hidden) return;
  if(!hasApi() || !amMaster()) return;
  PBUSY = true;
  try{
    if(POLL_LIGHT){
      let p = null;
      try{ p = await api('poll', {token: ME.token}); }
      catch(e){ POLL_LIGHT = false; }        // 옛 웹앱 — 아래 옛 경로로 계속
      if(p){
        if(p.masters && p.masters.length){ ACKON = true; MASTERS = p.masters; MEID = lower(p.meId || (ME && ME.id)); }
        const list = p.nos || [];
        badgeOrders(list.length);
        if(!list.length){ NOTIFIED = new Set(); return; }
        const fresh = list.filter(x => !NOTIFIED.has(x.no));
        if(!fresh.length) return;
        fresh.forEach(x => NOTIFIED.add(x.no));
        const freshCnt = fresh.reduce((a, x) => a + (x.cnt || 0), 0);
        if(location.hash.replace(/^#/, '') === 'orders' && !EDIT_NO){
          toast('🔔 새 발주 ' + freshCnt + '건 — 목록을 새로 불러왔습니다');
          reloadOrders();
          return;
        }
        const agg2 = new Map();
        list.forEach(x => { const nm = S(x.cname) || '이름없음'; agg2.set(nm, (agg2.get(nm) || 0) + (x.cnt || 0)); });
        popShow(Array.from(agg2, x => ({name: x[0], cnt: x[1]})), p.total || 0);
        return;
      }
    }
    const j = await api('list', {token: ME.token});
    const rows = j.rows || [];
    takeAcks(j);
    const byNo = groupNos(rows);
    let unseen;
    if(ACKON){
      // 👀 둘 중 하나라도 [확인함]을 안 누른 미처리 발주 — 눌러야만 꺼진다
      unseen = unackNos(rows);
    } else {
      /* 구버전 웹앱이 붙어 있는 동안의 옛 방식 (화면을 열면 읽음) — 웹앱을 새로 배포하면 위로 넘어간다 */
      const first = (localStorage.getItem(SEENK) == null);
      const seen = seenSet();
      if(first){
        byNo.forEach((list, no) => { if(!list.some(r => r.state === '접수')) seen.add(no); });
        seenSave(seen);
      }
      unseen = Array.from(byNo.keys()).filter(no => !seen.has(no));
    }
    badgeOrders(unseen.length);
    if(!unseen.length){ NOTIFIED = new Set(); return; }
    const fresh = unseen.filter(no => !NOTIFIED.has(no));
    if(!fresh.length) return;
    fresh.forEach(no => NOTIFIED.add(no));
    const freshCnt = fresh.reduce((a, no) => a + byNo.get(no).length, 0);
    // 발주 내역을 보고 있는 중이면 팝업 대신 목록을 바로 새로 그린다 — 단, 수정 중엔 건드리지 않는다
    if(location.hash.replace(/^#/, '') === 'orders' && !EDIT_NO){
      toast('🔔 새 발주 ' + freshCnt + '건 — 목록을 새로 불러왔습니다');
      reloadOrders();
      return;
    }
    // 업체별로 묶어서 보여준다 (같은 업체가 연달아 넣으면 한 줄로)
    const agg = new Map();
    unseen.forEach(no => { const l = byNo.get(no); const nm = S(l[0].cname) || '이름없음'; agg.set(nm, (agg.get(nm) || 0) + l.length); });
    const total = unseen.reduce((a, no) => a + byNo.get(no).length, 0);
    popShow(Array.from(agg, x => ({name: x[0], cnt: x[1]})), total);
  }catch(e){ /* 조용히 넘긴다 — 다음 확인 때 다시 */ }
  finally{ PBUSY = false; }
}
setTimeout(pollOrders, 2500);                       // 들어오자마자 한 번
setInterval(pollOrders, 60000);                     // 이후 1분마다
document.addEventListener('visibilitychange', () => { if(!document.hidden) setTimeout(pollOrders, 400); });
/* 🔔 클레임 배지도 같은 주기로 (홍팀장 2026-09-03) — 발주만 알고 클레임을 모르면 반응이 늦는다.
   발주 폴링보다 **훨씬 뜸하게** 돈다(5분). 클레임은 하루에 몇 건이라 1분마다 두드릴 이유가 없다. */
function pollClaims(){
  try{ if(window.CLAIM && CLAIM.badge) CLAIM.badge(); }catch(e){}
}
setTimeout(pollClaims, 4000);
setInterval(pollClaims, 300000);
document.addEventListener('visibilitychange', () => { if(!document.hidden) setTimeout(pollClaims, 600); });

// ── 엑셀 양식 · 붙여넣기 ─────────────────────────────────────────
/* 📥 발주 양식은 엑셀 통합 문서(.xlsx)로 준다 (홍팀장 2026-11-04 — CSV 말고).
   예시 줄 문구는 rowsFromCells 가 걸러내는 기준이라 바꾸면 안 된다. */
async function template(){
  const rows = [HEADS, ['', '(카탈로그에 있는 상품명 그대로)', 1, '홍길동', '서울시 ○○구 ○○로 12, 101동 202호', '010-0000-0000', '부재시 경비실']];
  try{
    const X = await loadXlsx();
    const ws = X.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{wch:14},{wch:36},{wch:6},{wch:12},{wch:40},{wch:16},{wch:20}];
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, ws, '발주양식');
    X.writeFile(wb, '마스터유통_발주양식.xlsx');
  }catch(e){
    alert('엑셀 양식을 만들지 못했습니다. 새로고침 후 다시 눌러 주세요.');
  }
}
/* 📮 업체번호 양식 (2026-12-28 홍팀장 — 신선천재: 송하인=고객 이름, 번호=그 업체 번호).
   업체명 다음에 «업체번호» 칸이 하나 더 있다. 적힌 번호가 그 줄의 주문처 연락처로 그대로 나간다(비우면 예전대로 계정 번호).
   읽는 쪽 = rowsFromCells 가 머리글의 «업체번호» 를 보고 8칸으로 읽는다. 머리글 이름 바꾸지 말 것. */
const HEADS_TEL = ['업체명','업체번호','상품명','수량','받는분 성함','받는분 주소','받는분 연락처','배송메시지'];
async function templateTel(){
  const rows = [HEADS_TEL, ['홍길동상회', '010-0000-0000', '(카탈로그에 있는 상품명 그대로)', 1, '홍길동', '서울시 ○○구 ○○로 12, 101동 202호', '010-0000-0000', '부재시 경비실']];
  try{
    const X = await loadXlsx();
    const ws = X.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{wch:14},{wch:16},{wch:36},{wch:6},{wch:12},{wch:40},{wch:16},{wch:20}];
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, ws, '발주양식');
    X.writeFile(wb, '마스터유통_발주양식_업체번호.xlsx');
  }catch(e){
    alert('엑셀 양식을 만들지 못했습니다. 새로고침 후 다시 눌러 주세요.');
  }
}
/* ══════════════════════════════════════════════════════════════════
   🔄 업체 양식 그대로 변환 (마스터 대신 발주 전용) — 홍팀장 2026-08-24
     "우리 양식이 아니라 업체에서 주는 양식으로 바로 넣을 거야.
      최대한 우리 양식으로 수정해서 발주 넣어줘야 해."
   ──────────────────────────────────────────────────────────────────
   발주서 변환기(index.html)의 엔진을 그대로 쓴다(convert-core.js).
   업체별 예외 처리(혜인·빅피시·365바겐·식봄·배민대용량·킹콩·카톡세로·게시판·라벨세로형…)가
   전부 살아 있어야 하므로 여기서 다시 짜지 않는다. 엔진은 index.html 에서 자동 추출된다 —
   변환기를 고쳤으면 `claude/github/발주변환엔진_추출.js` 를 다시 돌릴 것.

   🔴 변환기 출력(9칸/10칸 완성행)을 그대로 시트로 보내지 않고 **발주 표로 되돌린다.**
      상품명 완전일치 검증·합포장·마감시간 판정을 이 화면이 다시 하기 위해서다.
      변환만 믿고 바로 내보내면 카탈로그에 없는 이름이 조용히 시트로 들어간다. */
const hasEngine = () => { try{ return !!(window.CONVERT && window.CONVERT.convert); }catch(e){ return false; } };

/* 변환기 완성행 → 발주 표 행
   9칸  [정산][주소][연락처][창고][상품][성함][주소][연락처][메시지]
   10칸 [정산][송장][주소][연락처][창고][상품][성함][주소][연락처][메시지]
   ⚠️ 합포장(' / ')은 표에서 다시 줄로 나눈다 — 한 줄 = 한 상품이라야 상품명 검증이 걸린다. */
/* 🏷 거래처 표(CC)에 있는 이름인가 — 공백·대소문자 무시 */
function knownClient(n){
  try{
    const cc = window.CONVERT && window.CONVERT.CC; if(!cc) return false;
    const k = pkey(n); return Object.keys(cc).some(x => pkey(x) === k);
  }catch(e){ return false; }
}
/* 📮 블록 양식 (2026-10-06 홍팀장 대상수산) — 한 주문이 여러 줄로 온다:
     임옥희(임옥희)                          ← 받는분 (괄호 앞)
     (임옥희-군자작은예수의집) 010-9449-4476   ← 연락처는 이 머리 줄들 어딘가
     . 생물 풍천 민물 장어 5K                 ← 「. 」 으로 시작하는 줄 = 상품 (여러 줄 가능)
     04993                                   ← 우편번호 다섯 자리
     서울 광진구 자양로35길 7-7               ← 그 아래 붙은 줄 = 주소 (빈 줄에서 끝)
     (구의동, 군자작은예수의집)
   변환기는 이걸 이름을 송장명으로, 우편번호를 받는분으로 읽었다. 「. 상품」 줄과 우편번호 줄이 다 있을 때만 이쪽으로 읽는다. */
function blockItems(raw){
  const lines = String(raw || '').split(/\r?\n/).map(s => S(s));
  if(!lines.some(l => /^\.\s*\S/.test(l)) || !lines.some(l => /^\d{5}$/.test(l))) return [];
  const TEL = /(0\d{1,3})[-\s.]?(\d{3,4})[-\s.]?(\d{4})/;
  const out = [];
  let head = [], prods = [], zip = '', addr = [], st = 'head';
  const flush = () => {
    if(prods.length && addr.length){
      const nm = S((head[0] || '').replace(/[\(（].*$/, ''));
      const tm = head.join(' ').match(TEL);
      prods.forEach(p => out.push({ biz: '', name: p, qty: '1', rcv: nm,
        addr: (zip ? '(' + zip + ') ' : '') + addr.join(' '), tel: tm ? tm[1] + '-' + tm[2] + '-' + tm[3] : '', msg: '', otel: '' }));
    }
    head = []; prods = []; zip = ''; addr = []; st = 'head';
  };
  lines.forEach(l => {
    if(st === 'addr'){
      if(!l){ flush(); return; }
      addr.push(l); return;
    }
    if(!l) return;
    // 「. 」 은 떼지 않는다 — 이 업체 별칭(vendor_aliases)이 「. 생물 풍천 민물 장어 6k」 꼴 원문 그대로 배워져 있다
    if(/^\.\s*\S/.test(l)){ prods.push(l); st = 'prod'; return; }
    if(/^\d{5}$/.test(l) && prods.length){ zip = l; st = 'addr'; return; }
    if(st === 'prod'){ flush(); }                   // 상품 뒤에 우편번호 없이 다른 글이 오면 버리고 새 주문
    head.push(l);
  });
  if(st === 'addr') flush();
  return out;
}

function rowsFromConverted(cols){
  const out = [], bizes = [];
  const who = S(orderer().name);
  (cols || []).forEach(c => {
    if(!c || c.length < 9) return;
    const ten  = c.length >= 10;
    const pay  = S(c[0]);                       // 정산업체명 — 어느 업체 발주인지 확인용
    // 송장업체명(있을 때만 표 첫 칸) — 주소가 들어오면 버린다(위 bizCell 참고)
    let biz = ten ? bizCell(c[1]) : '', otel = '';
    /* 🔴 2026-09-15 티알에스큐 — 「윤규빈 010-5668-1078 · 상품 · 수량 · 받는분…」 처럼 줄 앞에 **주문처 이름+연락처**가 온 원문.
       변환기는 그 이름을 9칸의 정산업체 자리(c[0])에 넣어 돌려주는데, 여기서 버려서 9칸으로 나갔다
       (홍팀장: "티알에스큐 이름 넣어서 발주하면 10칸으로 주기로 했잖아"). 규칙: 파일에 주문처 값이 있으면 10칸(CLAUDE.md §3-3-1).
       → 9칸인데 c[0] 이 **거래처 표에 없는 이름**이고 위에서 고른(로그인한) 업체와도 다르면, 그건 정산업체가 아니라
         송장에 찍힐 주문처다 → 송장명 칸으로 올리고 c[2] 를 주문처 연락처로 싣는다. 정산업체는 여전히 고른 업체다. */
    if(!ten && pay && !knownClient(pay) && !(who && pkey(pay) === pkey(who))){
      biz = bizCell(pay); otel = S(c[2]);
    }else if(pay && bizes.indexOf(pay) < 0) bizes.push(pay);
    const prod = S(c[ten ? 5 : 4]);
    const rcv  = S(c[ten ? 6 : 5]);
    const addr = S(c[ten ? 7 : 6]);
    const tel  = S(c[ten ? 8 : 7]);
    const msg  = S(c[ten ? 9 : 8]);
    if(!prod && !rcv && !addr) return;
    prod.split(' / ').forEach(seg => {
      seg = S(seg);
      if(!seg) return;
      // '상품명 x 3' → 이름·수량 분리. 뒤에 괄호 옵션이 붙어 있으면 이름에 그대로 둔다.
      const m = seg.match(/^(.*?)\s*[x×X]\s*(\d+)\s*$/);
      out.push({ biz: biz, name: S(m ? m[1] : seg), qty: m ? m[2] : '1', rcv: rcv, addr: addr, tel: tel, msg: msg, otel: otel });
    });
  });
  return { rows: out, bizes: bizes };
}

/* 📋 머리글 보고 뽑기 — 식봄 '발송관리' 같은 **쇼핑몰 내려받기 파일** (홍팀장 2026-08-25)
   식봄 파일은 칸이 40개다(고유번호·상품주문번호·쿠폰 6종·정산금액…). 사람이 손으로 골라내던 걸
   여기서 머리글 이름으로 찾아 우리 7칸만 남긴다.
   🔴 칸 순서를 믿지 않고 **머리글 글자로 찾는다** — 쇼핑몰이 칸을 하나 끼워 넣어도 안 밀린다.
   🔴 정산업체명은 뽑지 않는다. 그건 위에서 고른 업체가 정답이다(파일엔 우리 업체명이 없다).
   🔴 취소·반품·교환 줄은 버린다 — 그건 발주가 아니다.
   ⚠️ 변환기가 한 줄이라도 읽어냈으면 이 함수는 돌지 않는다. */
/* 🛒 쿠팡 DeliveryList (홍팀장 2026-09-01) — 41칸짜리 내려받기 파일.
   업체가 손으로 옮겨 적던 걸 그대로 재현한다:
     등록상품명(+등록옵션명) → 상품명 · 구매수(수량) → 수량 · 수취인이름 → 성함
     (우편번호)수취인 주소   → 주소   · 수취인전화번호 → 연락처 · 배송메세지 → 배송메시지
   ⚠️ 쿠팡은 '배송메세지'(세)다 — 우리가 쓰던 '배송메시지'(시)와 글자가 다르다.
   ⚠️ '수취인 주소'는 띄어쓰기가 있어 기존 '수취인주소' 로는 안 걸렸다.
   ⚠️ '구매자전화번호'가 아니라 '수취인전화번호'다 — 구매자와 받는분이 다른 발주가 흔하다. */
const HDR_MAP = {
  /* 🛍 테무 «Order report» (홍팀장 2026-11-25) — 맨 위 5줄이 발송 주의문, 6번째 줄이 머리글, 52칸.
     칸 이름에 띄어쓰기가 있다: 제품 이름 · 발송할 수량(구매 수량 − 취소) · 수령인 이름 · 수령인 전화번호(+82 010 …) ·
     배송 우편번호(…). 맨 끝 «배송 주소» 칸은 주소가 아니라 이름이 들어 있어 안 본다.
     🏠 주소는 칸 5개를 순서대로 잇는다 (홍팀장 2026-12-01 원본 파일): 배송 주 · 배송 도시 · 배송 주소 1 · 2 · 3
        → «대구광역시 북구 동북로57길 2 주택1층가계». 11-25 파일은 손댄 것이라 배송 주소 2 에 전체 주소가 있었다 —
        그 꼴(배송 주소 2 가 시·도로 시작)이면 예전대로 배송 주소 2(+3) 를 쓴다. 아래 temuAddr. */
  name: ['상품명', '제품명', '품목명', '상품이름', '등록상품명', '제품 이름'],
  qty : ['수량', '주문수량', '개수', '구매수', '발송할 수량', '구매 수량'],
  /* 🏷 '성함' — 티알에스큐 (홍팀장 2026-09-04).
     이 업체는 자기 시스템에서 메일로만 발주를 주고, 우리가 대신 넣는다. 대신 파일을
     **우리 발주 시트 칸 이름 그대로**(주문처·주문처 주소·주문처 연락처·창고명·상품명·수량·
     성함·주소·연락처·배송메세지/특이사항) 맞춰서 준다. 그런데 정작 우리가 그 '성함'을 몰라
     머리글 줄 자체를 못 찾고 통째로 변환기로 넘어갔다.
     ⚠️ 맨 뒤에 둔다 — '받는분'·'수취인'이 같이 있으면 그쪽이 먼저다.
     ⚠️ 이 목록은 머리글 **줄을 찾는 조건**이기도 하다. 그래서 업체 규칙(vendor_rules)에만
        적어서는 못 읽는다 — 줄을 못 찾으면 규칙을 볼 기회조차 없다. */
  /* 🏷 '수령자명'·'수령자' — 두름 (홍팀장 2026-09-16). 이 이름이 없어서 **머리글 줄 자체를 못 찾고**
     파일이 통째로 옛 변환기로 넘어갔다(13칸 파일을 9칸으로 알고 읽는다 = 그럴듯한 쓰레기).
     업체 규칙에만 적어서는 못 고친다 — 줄을 못 찾으면 규칙을 볼 기회조차 없다(위 '성함'과 같은 이유). */
  /* ⚠️ '수령자'(맨몸)는 넣지 않는다 — 앞글자 매칭이라 '수령자휴대폰번호'를 받는분으로 집는다.
     실제로 온 칸 이름만 넣는다(§3-3 추측 금지). */
  rcv : ['받는사람', '받는분', '수취인', '수령인', '수령자명', '고객명', '수취인명', '받는분 성함', '성함'],
  addr: ['배송지', '배송주소', '받는분 주소', '주소', '수취인주소', '수취인 주소', '배송 주소 2'],
  /* ☎ '수취인전화' — 지투지샵/사방넷 (홍팀장 2026-09-16 "고객 연락처도 안 들어가").
     '수취인전화번호'만 있어서 «수취인전화» 는 어디에도 안 걸렸다(앞글자 매칭은 머리글이 더 길 때만 된다).
     ⚠️ '수취인전화2'(같은 번호 복사본)보다 먼저 잡히도록 정확히 같은 이름을 앞에 둔다. */
  // ☎ '수령자휴대폰번호' 계열 — 두름 (홍팀장 2026-09-16). '수령자명'과 짝이다.
  tel : ['배송지연락처', '수취인연락처', '받는분 연락처', '받는분연락처', '수취인 연락처', '수취인전화', '수취인 전화', '수취인전화번호', '수취인휴대폰', '수령자휴대폰번호', '수령자휴대폰', '수령자연락처', '수령자 연락처', '연락처', '휴대폰', '전화번호', '수령인 전화번호'],
  msg : ['배송위치', '배송메시지', '배송메세지', '배송요청사항', '배송메모', '요청사항', '배송시요청사항'],
  /* 🏷 업체명(출고지명) — 사업자는 하나인데 채널이 여러 개인 곳 (홍팀장 2026-09-03).
     한 파일 안에 「한상***」·「대감***」처럼 채널이 섞여 오고, 그 이름이 **송장에 찍혀야 한다.**
     예전엔 이 칸을 아예 안 읽어 전부 9칸(자기 이름)으로 나갔다 — 채널 구분이 통째로 사라졌다.
     ⚠️ 자기 업체명을 적어 보낸 줄은 buildOut 이 걸러 9칸으로 되돌린다(2026-08-24 규칙 그대로). */
  /* 🔴 순서가 중요하다 (홍팀장 2026-09-09 여수39): 파일에 「업체명(=자기 사업자명)」과
     「송장업체명(=채널)」이 **둘 다** 오는 곳이 있다. '업체명'을 먼저 집으면 자기 이름이 잡히고,
     buildOut 이 그걸 9칸으로 되돌려 **채널명이 통째로 사라진다**. 송장에 찍힐 이름을 먼저 찾는다. */
  /* 📮 송하인 (2026-12-28 홍팀장 — 신선천재: 송하인에 고객 이름, 번호는 그 업체 번호). 송장에 찍히는 보내는 이름이라 biz 와 같은 자리다. */
  biz : ['송장업체명', '출고지명', '출고지', '송하인명', '송화인명', '송하인', '송화인', '발송인명', '발송인', '보내는분명', '보내는분 이름', '보내는분이름', '업체명'],   // 업체명(=자기 사업자명일 수 있음)은 맨 뒤
  /* ☎ 그 출고지(채널)의 **주문 연락처** (홍팀장 2026-09-09 — 여수39).
     한 사업자 밑에 채널이 여러 개면 파일에 「송장업체명 + 주문 연락처」가 짝으로 온다.
     예전엔 이 칸을 안 읽어 **전부 계정 하나의 번호**로 나갔고, 원비씨가 발주마다 손으로 다시 넣었다.
     → 파일에 적혀 있으면 그 번호가 그대로 나간다. 없으면 예전대로 명부·계정 번호를 쓴다. */
  otel: ['주문 연락처', '주문연락처', '주문처 연락처', '주문처연락처', '출고지 연락처', '출고지연락처', '보내는분 연락처', '보내는분연락처',
         '업체번호', '업체 번호', '송하인번호', '송하인 번호', '송하인연락처', '송하인 연락처', '송하인전화번호', '송화인번호', '송화인 번호', '송화인연락처', '송화인 연락처', '송화인전화번호', '발송인연락처', '발송인 연락처', '발송인번호', '보내는분 전화', '보내는분전화번호'],
  // 아래 둘은 우리 7칸에 그대로 들어가지 않고, 상품명·주소를 **거들기만** 한다
  opt : ['등록옵션명'],
  zip : ['수취인우편번호', '우편번호', '배송 우편번호']       // '수취인우편번호(2)' — 앞글자가 달라 '우편번호'로는 안 걸렸다
};
// 옵션 미선택 기본값 — 진짜 규격이 아니라 상품명 뒤에 붙이면 안 된다 (변환기와 같은 규칙)
const DEFAULT_OPT = /^(기본|기본옵션|기본형|기본구성|단일상품|단일|본품|선택안함|선택|없음|-)$/;
/* 🏠 송장업체명 칸에 **주소가 들어오면 버린다** (홍팀장 2026-09-07).
   업체 파일의 '출고지'는 곳에 따라 업체명이기도 하고 주소이기도 하다. 주소가 그대로 실리면
   송장에 업체명 대신 주소가 찍힌다(2026-09-07 식봄 「[25768] 강원특별자치도 동해시 …」).
   판정은 **눈에 보이는 주소 표시만** 본다 — 우편번호 다섯 자리로 시작하거나, 시·도 이름이 들어간 긴 글.
   업체명은 짧고 이런 말이 안 들어간다. 애매하면 남긴다(지우는 쪽이 아니라 두는 쪽이 안전). */
const SIDO = /(특별자치도|특별자치시|특별시|광역시|경기도|강원도|충청[남북]도|전라[남북]도|경상[남북]도|제주도)/;
function looksAddr(v){
  const s = S(v);
  if(!s) return false;
  if(/^[[(]?\d{5}[\])]?/.test(s)) return true;              // [25768] … / (05395)서울 …
  // 시·도 이름 + 「○○로 12」처럼 번지가 붙은 것만 주소로 본다
  // ('경기도농산물유통센터' 같은 **업체명**을 주소로 오해하지 않게)
  return s.length >= 8 && SIDO.test(s) && /(로|길|번지|읍|면|동|가)\s*\d/.test(s);
}
function bizCell(v){ return looksAddr(v) ? '' : S(v); }
/* 👤 받는분 성함 칸에 주문자명이 대괄호로 따라오는 파일 (2026-09-16 지투지샵 — 「수취인명[주문자명]」 → 「지영[성지현]」).
   송장에 찍힐 이름은 **앞의 수취인**이다. 괄호를 안 떼면 그대로 송장에 나간다. 괄호가 없으면 그대로 둔다. */
function rcvName(v){
  const s = S(v); if(!s) return s;
  const m = s.match(/^(.+?)\s*[[［]\s*[^\]］]*\s*[\]］]\s*$/);
  return m ? S(m[1]) : s;
}
function headerItems(raw){
  const lines = joinQuoted(S(raw), '\t').split(/\r?\n/).filter(l => l.replace(/\t/g, '').trim());   // ↵ 따옴표 칸 안 줄바꿈은 한 줄로 (11-17 제이)
  if(lines.length < 2) return [];
  /* 📋 CSV 를 열어 붙여넣으면 큰따옴표가 그대로 따라온다 (홍팀장 2026-09-03 — 한상/대감 파일).
     「"부산광역시 … 1202호"」의 따옴표는 쉼표가 든 칸을 묶는 CSV 문법이지 주소의 일부가 아니다.
     벗기지 않으면 그 따옴표가 발주서와 송장까지 그대로 따라 나간다. 안쪽의 "" 는 " 하나로 되돌린다. */
  const unq = v => { const t = S(v);
    return (t.length > 1 && t.charAt(0) === '"' && t.charAt(t.length - 1) === '"')
      ? t.slice(1, -1).replace(/""/g, '"').trim() : t; };
  const cut = l => l.split('\t').map(x => unq(x));
  // 머리글 줄 찾기 — 상품명·수량·받는사람 계열이 한 줄에 다 있어야 한다
  let hr = -1, head = null;
  for(let i = 0; i < Math.min(6, lines.length); i++){
    const c = cut(lines[i]);
    const has = keys => c.some(x => keys.some(k => x === k || x.indexOf(k) === 0));
    /* 🔢 수량 칸이 **없는** 표도 있다 (홍팀장 2026-09-09 여수39): 「연안 활 숫게 1kg x 4」처럼
       수량이 상품명 뒤에 붙어 온다. 예전엔 수량 칸이 없으면 표로 안 보고 옛 변환기로 넘겼는데,
       그쪽은 송장업체명·주문 연락처를 모른다 → 채널이 통째로 사라졌다.
       → 상품명+받는분이 있으면 표로 본다. 수량은 아래에서 상품명 꼬리(x N)로 읽는다. */
    if(has(HDR_MAP.name) && has(HDR_MAP.rcv) && (has(HDR_MAP.qty) || has(HDR_MAP.addr) || has(HDR_MAP.tel))){ hr = i; head = c; break; }
  }
  if(hr < 0) return [];
  /* ↵ 따옴표 없이 쪼개진 줄 붙이기 (홍팀장 2026-11-17 제이 — 이미 쪼개진 채로 칸에 들어온 원문).
     칸 수가 머리글보다 모자란 줄 + 다음 줄의 칸을 이어 붙여(쪼개진 칸은 띄어쓰기로) 머리글 칸 수를 안 넘으면 한 줄로 본다.
     정상 표의 줄은 칸 수가 머리글과 같아서 안 걸린다. */
  for(let i = hr + 1; i < lines.length - 1; i++){
    const a = lines[i].split('\t'), b = lines[i + 1].split('\t');
    const fit = a.length + b.length - 1, lastLn = i + 1 === lines.length - 1;   // 맨 끝 줄은 S() 가 끝 탭을 깎아 칸이 모자랄 수 있다
    if(a.length < head.length && b.length < head.length && (fit === head.length || (lastLn && fit <= head.length))){   // 딱 맞을 때만(짧은 주문 두 줄을 잘못 붙이지 않게)
      const m = a.slice(0, -1).concat([(a[a.length - 1] + ' ' + b[0]).trim()], b.slice(1));
      lines.splice(i, 2, m.join('\t')); i--;
    }
  }
  /* 📑 이 업체 규칙이 있으면 그 칸 이름을 **먼저** 본다 (없으면 예전대로).
     규칙이 이기게 하는 이유: 아크미 파일엔 '상품명(수집)'과 '상품명'이 둘 다 있고,
     읽어야 하는 건 우리 카탈로그 이름이 적힌 '상품명' 쪽이다. */
  const RULE = (typeof vrule === 'function' ? vrule(head) : null) || {};
  const RH = RULE.headers || {};
  const MAP = {};
  Object.keys(HDR_MAP).forEach(f => { MAP[f] = (RH[f] || []).concat(HDR_MAP[f]); });
  Object.keys(RH).forEach(f => { if(!MAP[f]) MAP[f] = RH[f]; });   // final 처럼 규칙에만 있는 칸
  /* 🔴 송장업체명(biz)만은 **추측하지 않는다** (홍팀장 2026-09-07).
     식봄 파일의 '출고지' 칸에는 업체명이 아니라 **주소**가 적혀 있는데, 규칙에 없는 칸을
     기본 이름 목록('업체명·출고지·출고지명·송장업체명')으로 집어 읽어서 그 주소가
     송장업체명으로 발주에 들어갔다. 홍팀장: "템플릿 우선으로 가기로 했고 템플릿에 주소 없는데
     또 니가 양식 보고 주소 쳐 넣은 거냐."
     → 그 업체 규칙이 있으면 **규칙에 적힌 칸 이름만** 본다. 규칙이 아예 없는 업체만 예전처럼 찾는다
       (한상/대감처럼 한 파일에 채널이 섞여 오는 곳 — 거긴 이 칸이 진짜 업체명이다). */
  if(RULE.headers) MAP.biz = (RH.biz || []).slice();
  // 머리글 → 칸번호. 정확히 같은 이름이 먼저, 없으면 앞글자가 같은 것(배송위치/(출입정보)… 같은 긴 이름)
  const pick = keys => {
    for(const k of keys){ const i = head.indexOf(k); if(i >= 0) return i; }
    for(const k of keys){ const i = head.findIndex(x => x.indexOf(k) === 0); if(i >= 0) return i; }
    return -1;
  };
  const at = {}; Object.keys(MAP).forEach(f => { at[f] = pick(MAP[f]); });
  /* 🏷 파일에 「주문처」 칸이 있으면 그 값이 송장업체명이다 (홍팀장 2026-09-11 — 티알에스큐).
     우리 발주 시트 칸 이름 그대로 보내는 업체는 송장에 찍힐 이름을 '주문처'에 적는다.
     적혀 있으면 10칸, 비어 있으면 맨 위에서 고른 업체로 9칸 — 자기 이름을 적은 줄은 buildOut 이 9칸으로 되돌린다.
     예전엔 이 칸을 안 봐서 적어 보내도 전부 9칸으로 뭉개졌다.
     ⚠️ 정확히 '주문처'인 칸만 본다. 앞글자로 집으면 '주문처 주소'·'주문처 연락처'가 송장명으로 들어간다. */
  if(at.biz < 0){ const oi = head.indexOf('주문처'); if(oi >= 0) at.biz = oi; }
  // 📮 '송하인' 앞글자로 '송하인 연락처' 칸을 이름으로 집으면 안 된다 — 같은 칸이면 이름은 없는 것으로
  if(at.biz >= 0 && at.biz === at.otel) at.biz = -1;
  if(at.name < 0) return [];
  /* 🔁 상품명 칸이 **그 줄에서** 비면 볼 다음 칸들 — 업체 규칙의 nameFallback (홍팀장 2026-09-11 아크미:
     "옵션(수집)을 먼저 확인해, 여기에 우리 상품명을 넣을 예정. 저기가 빈칸이면 상품명을 확인"). */
  const nameFb = (RULE.nameFallback || []).map(k => pick([k])).filter(x => x >= 0 && x !== at.name);
  /* 🏷 값 앞에 말머리가 붙어 오는 업체 — 두름 「상품선택: 반건조 갑 오징어 대 1미」 (홍팀장 2026-09-16).
     우리 상품명은 '주문선택사항' 칸에 있는데 앞에 「상품선택:」이 달려 온다. 이걸 안 떼면
     이름이 통째로 달라져 후보조차 못 찾는다. 규칙 nameStrip 에 적은 말머리만 뗀다(추측 금지 — 적은 것만).
     콜론이 있든 없든, 전각 「：」이어도 뗀다. */
  const NSTRIP = (RULE.nameStrip || []).map(k => S(k)).filter(Boolean)
    .map(k => new RegExp('^\\s*' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[:：]?\\s*'));
  const stripLabel = v => { let s = S(v);
    for(const re of NSTRIP){ if(re.test(s)){ s = s.replace(re, '').trim(); break; } }
    return s; };
  const stIdx = head.findIndex(x => x.indexOf('배송상태') === 0 || x === '주문상태' || x === '주문 상태' || x === '상태');
  const dash = v => { const s = S(v); return (s === '-' || s === '_') ? '' : s; };   // 식봄은 빈칸을 '-' 로 준다
  // 🛍 테무 주소 = 배송 주 · 배송 도시 · 배송 주소 1 · 2 · 3 을 순서대로 (위 HDR_MAP 주석)
  const tI = ['배송 주', '배송 도시', '배송 주소 1', '배송 주소 2', '배송 주소 3'].map(k => head.indexOf(k));
  const isTemu = tI[0] >= 0 && tI[2] >= 0;   // 📮 테무는 우편번호를 주소 앞에 안 붙인다 (홍팀장 2026-12-01 «우편번호는 안 넣어도 됨»)
  const temuAddr = (c, ad0) => {
    if(!isTemu) return ad0;
    const v = tI.map(i => (i >= 0 ? dash(c[i]) : ''));
    if(v[0] && v[3].indexOf(v[0]) === 0) return [v[3], v[4]].filter(Boolean).join(' ');   // 손댄 파일: 배송 주소 2 에 전체 주소
    return v.filter(Boolean).join(' ') || ad0;
  };
  const out = [], skipped = [], warns = [];
  for(let i = hr + 1; i < lines.length; i++){
    const c = cut(lines[i]);
    const g = f => (at[f] >= 0 ? dash(c[at[f]]) : '');
    let nm0 = stripLabel(g('name'));
    for(let fi = 0; !nm0 && fi < nameFb.length; fi++) nm0 = stripLabel(dash(c[nameFb[fi]]));   // 비었으면 규칙이 정한 다음 칸
    if(!nm0) continue;
    // 옵션 칸이 규칙에 없으면 상품명을 품은 칸을 찾아 쓴다 (규칙 없는 업체도 이걸로 읽힌다)
    const op = g('opt');
    const fin = g('final') || optCell(c, nm0);
    /* 🛒 옵션명은 규격이다 — 쿠팡 '마)이성500' + '1박스 500g'. 상품명만 뽑으면 몇 g 인지 사라진다.
       어차피 카탈로그 이름과 완전일치가 아니라 빨갛게 뜨고 업체가 고르는데, 그때 규격이 보여야 고를 수 있다.
       ⚠️ '기본'류 옵션은 안 붙인다(진짜 규격이 아니다). 이미 상품명에 들어 있는 말도 안 붙인다.
       ⚠️ 규칙이 optMode:'parse' 면 옵션은 **해석만** 하고 상품명에 붙이지 않는다 —
          아크미처럼 상품명 칸에 이미 우리 이름이 적혀 있고, 옵션 칸은 긴 설명문인 경우다. */
    let nm = (RULE.optMode !== 'parse' && op && !DEFAULT_OPT.test(op) && nm0.indexOf(op) < 0)
      ? (nm0 + ' ' + op) : nm0;
    /* 📦 상품명 한 칸에 합포장 「A x 1 / B x 1」 (홍팀장 2026-11-16 가족농수산) — 꼬리 x N 떼기 **전에** 상품별 줄로 푼다.
       뒤에서 꼬리를 먼저 떼면 「A x 1 / B」 한 상품이 돼서 못 찾는다. 받는분·주소가 같으니 발주서에서 다시 합포장으로 묶인다. */
    { const hp = S(nm0).split(/\s+\/\s+/), hm = hp.map(t => t.match(/^(.*?\S)\s*[xX×*]\s*(\d{1,3})\s*$/));
      const st0 = stIdx >= 0 ? S(c[stIdx]) : '';
      if(hp.length > 1 && hm.every(Boolean) && !/취소|반품|교환/.test(st0)){
        const bq = parseInt(S(g('qty')).replace(/[^\d]/g, ''), 10) || 1;
        let ad = temuAddr(c, g('addr')); const zp = isTemu ? '' : S(g('zip')).replace(/[^\d]/g, '');
        if(zp && ad && ad.indexOf(zp) < 0) ad = '(' + zp + ')' + ad;
        hm.forEach(m => out.push({ biz:bizCell(g('biz')), name:S(m[1]), qty:String((parseInt(m[2], 10) || 1) * bq), rcv:rcvName(g('rcv')), addr:ad,
          tel:fmtTel(g('tel')) || g('tel'), msg:g('msg'), otel:fmtTel(g('otel')) || g('otel') }));
        out.hapN = (out.hapN || 0) + 1;
        continue;
      } }
    /* ✖ 이름 **끝**에 붙은 배수 — 「강화 사자발 약쑥 떡 12개*2」 = 12개들이 두 개 (홍팀장 2026-09-11 아크미).
       이름 칸에 우리 상품명을 적어 오는 업체는 배수도 거기 붙여 온다. 떼지 않으면 상품을 못 찾고,
       배수로 안 쓰면 절반만 나간다(전체 규칙 「옵션 배수 × 수량」과 같은 셈). 뒤에 (뼈,머리 포함)이 붙어 있어도 뗀다.
       ⚠️ 「*숫자」「×숫자」가 맨 끝일 때만 — 이름 한가운데의 3x4 같은 규격은 건드리지 않는다. */
    let nmMult = 0;
    { const bone = hasBone(nm), so = hasSobun(nm), core = (bone || so) ? stripBone(nm) : nm;
      const tm = core.match(/\s*[*×]\s*(\d{1,3})\s*$/);
      if(tm){ nmMult = parseInt(tm[1], 10) || 0; nm = withSobun(withBone(core.slice(0, tm.index).trim(), bone), so); } }
    // 🐟 홍어면 어느 칸에 적혀 있든 삭힘정도를 찾아 이름 뒤에 붙인다 (전체 규칙)
    if(needAge(nm) && !ageOf(nm)){
      const age = ageFromOpt(fin) || ageFromOpt(op);
      if(age) nm = withAge(nm, age);
    }
    const st = stIdx >= 0 ? S(c[stIdx]) : '';
    if(/취소|반품|교환/.test(st)){ skipped.push(nm + (st ? '(' + st + ')' : '')); continue; }
    /* 📦 수량 — 옵션에 붙은 배수가 진짜 개수다 (전체 규칙).
       「특왕 민물장어 1kg*2」는 수량 칸이 1이어도 1kg 두 개다. 배수를 안 읽으면 절반만 발주된다.
       🔴 수량 칸에 2 이상이 같이 적혀 있으면 곱한 값이 맞는지 **묻는다** — 조용히 두 배로 내보내지 않는다. */
    /* 🔢 수량 칸이 없으면 상품명 꼬리에서 읽는다 — 「… 1kg x 4」 (홍팀장 2026-09-09 여수39).
       ⚠️ 이름 한가운데의 x(3x4 같은 규격)는 건드리지 않는다. 끝에 매달린 것만 뗀다. */
    let base = parseInt(S(g('qty')).replace(/[^\d]/g, ''), 10) || 0;
    /* 🔴 2026-09-16 지투지샵 — 「연안 급냉 소숫게 1kgx3」처럼 **띄어쓰기 없이** 붙여 온다.
       예전엔 앞에 공백이 있을 때만 떼서, 수량은 1로 나가고 상품명은 못 찾았다(홍팀장: "x 1 이걸 그냥 상품명에 붙여서 넣어버려").
       ⚠️ 여전히 **맨 끝**에 매달린 것만 뗀다 — 이름 한가운데의 3x4 같은 규격은 그대로 둔다. */
    if(at.qty < 0){
      const tx = nm.match(/\s*[xX*×]\s*(\d{1,3})\s*$/);
      if(tx){ base = parseInt(tx[1], 10) || 1; nm = nm.slice(0, tx.index).trim(); }
      else base = 1;
    }
    const mult = multOf(fin) || multOf(multCell(c, at)) || nmMult;
    /* 옵션 배수 = 한 건에 몇 개, 수량 칸 = 몇 건. **곱하면 총 개수다** (홍팀장 2026-09-02).
         「1kg*2」 × 수량 1 = 2   ·   「1kg」 × 수량 2 = 2   ·   「(초수) x 1」 × 수량 2 = 2
       한쪽만 보면 절반이 되거나 두 배가 된다. 어느 쪽도 조용히 틀리면 그대로 창고로 간다.
       원문 그대로가 아닌 수량은 **한 줄씩 화면에 말해준다** — 막지는 않되 보고 넘어가게. */
    const m = mult || 1, b = base || 1;
    const q = String(m * b);
    if(mult > 1 && base > 1)
      warns.push(nm + ' — 옵션 ' + mult + '개 × 수량 칸 ' + base + ' = ' + q + '개로 넣었습니다. 맞는지 확인해 주세요.');
    else if(mult > 1)
      warns.push(nm + ' — 옵션이 ' + mult + '개 묶음이라 수량을 ' + q + '개로 넣었습니다.');
    else if(base > 1)
      warns.push(nm + ' — 수량 ' + base + '개로 들어왔습니다. 맞는지 확인해 주세요.');
    /* 📮 우편번호가 따로 온 칸이면 주소 앞에 (우편번호) 로 붙인다 — 업체가 손으로 하던 그대로.
       주소 문자열에 이미 들어 있으면 두 번 붙이지 않는다. */
    let ad = temuAddr(c, g('addr'));
    const zp = isTemu ? '' : S(g('zip')).replace(/[^\d]/g, '');
    if(zp && ad && ad.indexOf(zp) < 0) ad = '(' + zp + ')' + ad;
    out.push({ biz:bizCell(g('biz')), name:nm, qty:q || '1', rcv:rcvName(g('rcv')), addr:ad, tel:fmtTel(g('tel')) || g('tel'), msg:g('msg'),
               otel:fmtTel(g('otel')) || g('otel') });   // ☎ 출고지(채널) 주문 연락처 — 있으면 이 번호로 나간다
  }
  out.skipped = skipped;
  out.warns = warns;
  // 원문에 없던 손질을 했으면 화면에 그대로 말해준다 — 주소가 왜 달라졌는지 묻지 않게
  out.used = { opt: at.opt >= 0, zip: at.zip >= 0, rule: !!RULE.headers, final: at.final >= 0, biz: at.biz >= 0, otel: at.otel >= 0 };
  return out;
}

/* 🧾 상품·수량만 온 발주 (홍팀장 2026-08-25)
   반찬가게처럼 **사장님이 자기 가게로 받는** 발주는 카톡에 이것만 온다:
       1. 통통돌문어 17,000*3
       2. 천대왕박대5미 7,500*5
   변환기는 받는분·주소가 없으면 0행을 낸다(그게 맞다 — 남의 발주는 주소가 생명이다).
   하지만 여기선 **누구한테 가는지 이미 위에서 골랐다.** 그러니 상품·수량까지는 채워주고
   받는분은 [👤 받는분 = 주문 업체와 동일] 로 한 번에 넣게 한다.
   🔴 변환기가 한 줄이라도 읽어냈으면 이 파서는 절대 돌지 않는다 — 진짜 발주를 덮으면 안 된다.
   🔴 상품명은 여기서도 추측하지 않는다. 표에 그대로 넣고, 안 맞으면 늘 하던 대로 빨갛게 뜬다. */
function simpleItems(raw){
  const out = [];
  S(raw).split(/\r?\n/).forEach(line => {
    let t = S(line);
    if(!t) return;
    if(/\d{2,3}-\d{3,4}-\d{4}/.test(t)) return;              // 연락처가 있으면 진짜 발주문이다 — 손대지 않는다
    if(/(시|도)\s|[가-힣]+(로|길)\s*\d/.test(t)) return;       // 주소 같은 줄도 제외
    t = t.replace(/^\s*(?:\d{1,2}\s*[.)]|[-•*·>]|▶|▪)\s*/, '');   // 앞머리 번호·불릿 제거
    // 끝에 붙은 수량: '*3' 'x3' 'X 3' '×3' '3개' '3ea'
    const m = t.match(/^(.*?)[\s]*(?:[*xX×]\s*(\d{1,3})|(\d{1,3})\s*(?:개|ea|EA|팩|박스|봉))\s*$/);
    if(!m) return;
    const qty = m[2] || m[3];
    let name = S(m[1]).replace(/[\s,·\-–]*[\d,]{3,}\s*원?\s*$/, '');   // 뒤에 남은 단가(17,000 / 17,000원) 제거
    name = S(name).replace(/[\s:,\-–]+$/, '');
    if(name.length < 2 || /^[\d,\s원]+$/.test(name)) return;
    out.push({ biz:'', name:name, qty:qty, rcv:'', addr:'', tel:'', msg:'' });
  });
  return out;
}

/* 📂 파일 → 원문 칸에 펼치고 바로 변환.
   🔴 파일 내용을 화면에 보여준 뒤 변환한다 — 뭐가 들어갔는지 안 보이면 틀려도 모른다. */
async function convertFile(file){
  const box = document.getElementById('ord_cv'), logEl = document.getElementById('ord_cvlog');
  if(logEl) logEl.innerHTML = '<div class="hint">📖 ' + esc(file.name) + ' 읽는 중…</div>';
  try{
    const raw = await fileToRaw(file);
    if(!S(raw)){ logEl.innerHTML = '<div class="ordwarn">파일이 비어 있습니다 — ' + esc(file.name) + '</div>'; return; }
    box.value = raw;
    runConvert(false);
    // 어느 파일에서 온 건지 결과 위에 남긴다(여러 업체 파일을 연달아 넣을 때 헷갈리지 않게)
    logEl.innerHTML = '<div class="hint">📂 ' + esc(file.name) + '</div>' + logEl.innerHTML;
  }catch(e){
    logEl.innerHTML = '<div class="ordwarn">' + esc(e.message || String(e)) + '</div>';
  }
}

/* 변환 실행 — 붙여넣은 원문을 변환기 엔진에 넘기고, 결과를 표에 채운다.
   append=true 면 기존 줄 아래에 이어붙인다(여러 업체 발주를 한 번에 처리할 때). */
function runConvert(append){
  const box = document.getElementById('ord_cv'), logEl = document.getElementById('ord_cvlog');
  const raw = box ? box.value : '';
  if(!S(raw)){ toast('붙여넣은 내용이 없습니다'); return; }
  if(!hasEngine()){ toast('변환 엔진을 못 불러왔습니다'); return; }
  /* 🏷 대신 발주(마스터)는 **어느 업체 발주인지 먼저** 골라야 읽는다 (홍팀장 2026-09-11 아크미).
     업체마다 파일 읽는 법(업체 규칙 — 아크미는 「옵션(수집)이 상품명」)이 다르고, 그 규칙은 **고른 업체**로 찾는다.
     발주를 넣으면 고른 업체가 비워지는데, 그 상태로 다음 파일을 넣으니 규칙 없이 '상품명' 칸으로 읽혀 조용히 틀렸다.
     머리글만 보고 업체를 추측해 고르지는 않는다 — 사방넷 양식은 여러 업체가 같이 쓴다(엉뚱한 업체로 발주가 간다).
     원문은 칸에 그대로 남으니 업체를 고르고 [변환]만 다시 누르면 된다. */
  if(amMaster() && !(FOR && S(FOR.name))){
    if(logEl) logEl.innerHTML = '<div class="ordwarn">🏷 <b>어느 업체 발주인지 먼저 골라주세요</b> — 업체마다 파일 읽는 법이 달라서, 고른 뒤에 읽어야 상품명이 맞게 들어갑니다.<br>위 업체 칸에서 고른 다음 <b>[변환]</b>을 다시 눌러주세요(파일 내용은 그대로 남아 있습니다).</div>';
    toast('어느 업체 발주인지 먼저 골라주세요');
    return;
  }

  /* ① 머리글이 있는 쇼핑몰 파일(식봄 발송관리 등)이면 **변환기보다 먼저** 이쪽으로 간다.
     ⚠️ 순서가 중요하다 (2026-08-25 식봄 파일에서 확인): 40칸짜리 파일을 변환기에 넣으면
        자기 9칸 양식으로 알고 상품코드를 받는분으로, 규격을 주소로 읽어 **그럴듯한 쓰레기**를 뱉는다.
        빈 결과였으면 이쪽으로 넘어왔겠지만, 결과가 있으니 넘어오질 않았다.
        머리글이 있으면 이름으로 찾는 쪽이 언제나 정확하다 → 그쪽을 먼저 본다. */
  let r = null, got = null, simple = false, byHead = null, hdUsed = null;
  const hd = headerItems(raw);
  const bk = hd.length ? [] : blockItems(raw);
  if(hd.length){ got = {rows: hd, bizes: []}; byHead = hd.skipped || []; hdUsed = hd.used || {}; }
  else if(bk.length){ got = {rows: bk, bizes: []}; }  // 📮 블록 양식(대상수산) — 변환기보다 먼저
  else{
    r = window.CONVERT.convert(raw);
    if(r.error){ logEl.innerHTML = '<div class="ordwarn">변환 중 오류 — ' + esc(r.error) + '</div>'; return; }
    got = rowsFromConverted(r.cols);
    if(!got.rows.length){
      // ② 상품·수량만 온 발주면 거기까지라도 채운다 (받는분은 아래 버튼으로) — simpleItems 주석 참고
      const only = simpleItems(raw);
      if(only.length){ got.rows = only; simple = true; }
      else{
        logEl.innerHTML = '<div class="ordwarn">읽어낸 발주가 없습니다.'
          + (r.log ? '<br><span class="hint">변환기 메시지: ' + esc(r.log) + '</span>' : '')
          + '<br><span class="hint">업체 양식이 처음 보는 형태일 수 있습니다 — 발주서 변환기에서 먼저 돌려보고, 거기서도 안 되면 알려주세요.</span></div>';
        return;
      }
    }
  }

  const hapSp = splitHapRows(got.rows); got.rows = hapSp.rows;   // 📦 한 칸에 적힌 합포장을 상품별 줄로
  // 기존 줄 중 빈 줄은 버리고 채운다(처음 화면의 빈 3줄이 그대로 남지 않게)
  const keep = append ? ROWS.filter(x => FIELDS.some(f => S(x[f]))) : [];
  ROWS = keep.concat(got.rows);
  const aliased = applyAlias(got.rows);        // 🏷 전에 골라 둔 이름은 여기서 이미 붙는다
  saveDraft(); paint();

  /* 🔴 어느 업체 발주인지 확인시킨다 — 조용히 FOR 를 덮어쓰지 않는다.
     정산업체명이 잘못 박히면 그대로 시트로 나가고, 그건 되돌리기 어렵다.
     ⚠️ 업체가 직접 넣는 중이면 정산업체명은 물어볼 것도 없이 **로그인한 그 업체**다 —
        고르는 칸이 아예 없으므로 "골라주세요" 같은 말이 뜨면 안 된다 (홍팀장 2026-09-01). */
  const master = amMaster();
  const notes = [];
  const hapN = hapSp.n + ((hd && hd.hapN) || 0);
  if(hapN) notes.push('<div class="ordrecon ok">📦 <b>한 칸에 적힌 합포장 ' + hapN + '건을 상품별 줄로 풀었습니다</b> — 받는분·주소가 같아서 발주서에서는 다시 합포장으로 묶여 나갑니다.</div>');
  const whoLine = who => master ? '위에서 고른 <b>' + esc(who) + '</b>' : '로그인하신 <b>' + esc(who) + '</b>';
  if(byHead){
    const who = orderer();
    notes.push('<div class="ordrecon ok">📋 <b>머리글을 보고 필요한 칸만 뽑았습니다</b> — ' + got.rows.length + '줄'
      + ' <span class="hint">(상품명·수량·받는분 성함·주소·연락처·배송메시지)</span>'
      + (S(who.name) ? '<br>정산업체명은 ' + whoLine(who.name) + ' 로 나갑니다 — 파일 안의 판매처가 아닙니다.' : '<br>위에서 <b>어느 업체 발주인지</b> 골라주세요.')
      + (byHead.length ? '<br><b style="color:var(--up)">🚫 취소·반품·교환 ' + byHead.length + '줄은 뺐습니다</b> — ' + esc(byHead.slice(0, 5).join(', ')) + (byHead.length > 5 ? ' 외' : '') : '')
      + (hdUsed && hdUsed.rule ? '<br><span class="hint">📑 이 업체 발주서 규칙으로 읽었습니다.</span>' : '')
      + ((hdUsed && (hdUsed.opt || hdUsed.zip || hdUsed.biz || hdUsed.otel))
          ? '<br><span class="hint">' + [hdUsed.opt ? '옵션명을 상품명 뒤에 붙였습니다(규격이 옵션 칸에 있어서)' : '',
                                          hdUsed.zip ? '우편번호를 주소 앞에 (00000) 으로 붙였습니다' : '',
                                          // 🏷 채널이 여러 개인 업체 — 그 이름으로 송장이 나간다는 걸 그 자리에서 알린다
                                          hdUsed.biz ? '업체명 칸을 읽었습니다 — 그 이름이 송장에 찍히는 10칸 발주로 나갑니다' : '',
                                          hdUsed.otel ? '☎ 주문 연락처 칸을 읽었습니다 — 그 채널 번호가 그대로 발주서에 나갑니다' : ''].filter(Boolean).join(' · ') + '</span>'
          : '')
      + '</div>');
    /* 📦 수량을 원문 그대로 안 넣은 줄은 **한 줄씩** 말해준다 (홍팀장 2026-09-02).
       "수량쪽에 2나 3이 있으면 물어보는쪽으로 가야 할 것 같아" — 조용히 곱해서 내보내지 않는다. */
    const hw = (hd && hd.warns) || [];
    if(hw.length) notes.push('<div class="ordwarn">📦 <b>수량 확인</b><br>'
      + hw.map(w => '· ' + esc(w)).join('<br>') + '</div>');
  }
  /* 🏷 전에 골라 둔 이름으로 바뀐 줄 — 조용히 바꾸지 않고 무엇이 무엇으로 바뀌었는지 다 적는다.
     틀리게 배웠으면 그 줄에서 다시 고르면 된다(그 순간 별칭도 새 선택으로 바뀐다). */
  if(aliased && aliased.length) notes.push('<div class="ordrecon ok">🏷 <b>전에 고르신 상품으로 ' + aliased.length + '줄을 바꿨습니다</b><br>'
    + aliased.slice(0, 12).map(x => '· ' + esc(x)).join('<br>')
    + (aliased.length > 12 ? '<br>· 외 ' + (aliased.length - 12) + '줄' : '')
    + '<br><span class="hint">틀렸으면 그 줄에서 다시 고르시면 됩니다 — 그러면 다음부터는 새로 고르신 상품으로 나갑니다.</span></div>');
  if(simple){
    const who = orderer();
    notes.push('<div class="ordrecon warn">🧾 <b>상품·수량만</b> 읽었습니다 (' + got.rows.length + '줄) — 받는분 칸이 원문에 없습니다.'
      + '<br>사장님이 <b>자기 가게로 받는 발주</b>면 표 위 <b>[👤 받는분 = 주문 업체와 동일]</b> 을 누르세요'
      + (S(who.name) ? ' — <b>' + esc(who.name) + '</b> 정보로 채워집니다.' : ' (업체를 먼저 골라주세요).')
      + '<br><span class="hint">다른 곳으로 보내는 발주면 받는분 성함·주소·연락처를 직접 넣어주세요.</span></div>');
  }
  if(got.bizes.length > 1){
    notes.push('<div class="ordwarn">⚠️ 원문에 업체가 <b>' + got.bizes.length + '곳</b> 섞여 있습니다 — <b>' + esc(got.bizes.join(', ')) + '</b>'
      + (master
        ? '<br>대신 발주는 <b>한 업체씩</b> 넣어야 정산업체명이 정확합니다. 업체별로 나눠서 다시 넣어주세요.'
        : '<br>정산업체명은 로그인하신 <b>' + esc(S(orderer().name)) + '</b> 하나로 나갑니다. 다른 업체 발주가 섞여 있으면 빼주세요.') + '</div>');
  } else if(got.bizes.length === 1){
    const read = got.bizes[0], cur = S(orderer().name);
    const same = cur && read.replace(/\s/g, '') === cur.replace(/\s/g, '');
    if(!cur) notes.push('<div class="ordwarn">📌 원문에서 <b>' + esc(read) + '</b> 발주로 읽었습니다 — 위에서 <b>어느 업체 발주인지</b> 골라주세요.</div>');
    else if(!same) notes.push('<div class="ordwarn">⚠️ 원문은 <b>' + esc(read) + '</b> 발주인데, ' + (master ? '위에 고른 업체는' : '로그인하신 업체는') + ' <b>' + esc(cur) + '</b> 입니다. 맞는지 확인하세요.'
      + (master ? '' : '<br><span class="hint">송장에 <b>' + esc(read) + '</b> 이름이 나가야 하면 아래 표 맨 앞 <b>업체명</b> 칸에 적어주세요.</span>') + '</div>');
  }
  // 변환기의 원문 대조(누락 감지) 결과를 그대로 보여준다 — 이게 누락 사고를 잡는 자리다.
  // 머리글로 뽑은 경우엔 변환기를 아예 안 돌렸으므로 대조도 없다(r이 null).
  if(r && r.recon && r.recon.html) notes.push('<div class="ordrecon ' + esc(r.recon.state || '') + '">' + r.recon.html + '</div>');
  if(r && r.log) notes.push('<div class="hint">변환기: ' + esc(r.log) + '</div>');
  logEl.innerHTML = notes.join('');

  toast(got.rows.length + '줄 가져왔습니다');
  const bad = ROWS.filter(x => FIELDS.some(f => S(x[f])) && checkRow(x).errs.length).length;
  if(bad) toast(bad + '줄은 상품명 확인이 필요합니다');
}

/* 붙여넣기 파싱 — 탭(엑셀 복사) 우선, 없으면 쉼표. */
function parsePaste(text){
  const lines = [];
  String(text || '').split(/\r?\n/).forEach(line => {
    if(!S(line)) return;
    lines.push((line.indexOf('\t') >= 0 ? line.split('\t') : splitCsv(line)).map(c => S(c).replace(/^"(.*)"$/, '$1')));
  });
  return rowsFromCells(lines);
}
/* 🧹 배송메시지 정리 (2026-08-24 지투지샵).
   업체 파일에 따라 배송메모 칸에 우리한테 필요 없는 게 딸려 온다 —
   창고명, 주문처 연락처, 안심번호가 한 번 더 박혀 있고 `[고객배송메모]` 뒤에 진짜 메모가 붙는다.
   홍팀장: **"고객 배송메모가 아닌 이상 배송메모 그냥 빼버려."**
     ① `[…]` 태그가 있으면 그 뒤만 남긴다
     ② 남은 게 번호뿐이거나 창고명이면 버린다 (기사님이 읽을 말이 아니다)
   ⚠️ 태그 없이 제대로 쓴 메모("부재 시 문 앞에")는 그대로 둔다. */
function cleanMsg(v){
  let t = S(v);
  if(!t) return '';
  const m = t.match(/\[[^\]]*메모[^\]]*\]\s*([\s\S]*)$/);
  if(m) t = S(m[1]);
  else t = S(t.replace(/\[[^\]]{0,20}\]/g, ''));       // 그 밖의 대괄호 표시는 떼어낸다
  if(!t) return '';
  if(!/[가-힣a-zA-Z]/.test(t)) return '';               // 숫자·기호뿐 = 연락처가 딸려온 것
  const bare = pkey(t);
  if(prodIndex() && (WHS || []).some(w => pkey(w) === bare || pkey(w + '창고') === bare)) return '';
  return t;
}

/* 셀 배열 → 발주 행. 붙여넣기·파일 둘 다 여기로 모인다.
   6칸으로 들어오면(업체명 생략) 첫 칸이 우리 상품일 때만 업체명이 빠진 것으로 본다 — 추측하지 않기 위해. */
function rowsFromCells(lines){
  const out = [];
  // 📮 머리글 2번째 칸이 «업체번호» 면 업체번호 양식(8칸) — 둘째 칸 = 그 줄 주문처 연락처
  const telForm = (lines || []).some(raw => { const c = (raw || []).map(x => S(x).replace(/\s/g, '')); return c[1] === '업체번호' && c.indexOf('상품명') === 2; });
  lines.forEach(raw => {
    let cells = (raw || []).map(c => S(c));
    if(!cells.join('')) return;
    const joined = cells.join('');
    if(/상품명/.test(joined) && /수량/.test(joined)) return;                 // 머리글 줄
    if(/카탈로그에 있는 상품명 그대로/.test(joined)) return;                  // 양식의 예시 줄
    let otel = '';
    if(telForm){ otel = S(cells[1]); cells = [cells[0]].concat(cells.slice(2)); }
    else if(cells.length === 6 && findProd(cells[0]).p) cells = [''].concat(cells);
    while(cells.length < 7) cells.push('');
    const r = blank();
    FIELDS.forEach((f, i) => { r[f] = S(cells[i]); });
    if(otel) r.otel = fmtTel(otel) || otel;
    r.msg = cleanMsg(r.msg);      // 창고명·연락처가 딸려온 배송메모는 여기서 걷어낸다
    if(FIELDS.some(f => S(r[f]))) out.push(r);
  });
  return out;
}

/* 🚦 우리 양식이 아닌 표인가 (홍팀장 2026-09-01 — 나행상회).
   [📂 파일 넣기]·[📋 붙여넣기]는 **칸 순서**대로 읽는다. 그래서 쇼핑몰에서 내려받은
   15칸짜리 파일(주문처·주문처주소·주문자연락처·상품명·성함·주소·연락처…)을 그대로 넣으면
   통째로 밀려서 상품명 자리에 주소가, 받는분 자리에 상품명이 들어갔다. 한 줄도 못 쓴다.
   마스터가 같은 파일로 멀쩡한 발주를 뽑던 건 대신 발주만 변환기를 썼기 때문이다.
   → 읽어낸 상품명이 카탈로그에 **한 줄도** 없으면 우리 양식이 아니다.
      묻지 말고 변환기로 돌린다 — 마스터 대신 발주가 쓰던 그 엔진이다.
   🔴 카탈로그가 아직 안 왔으면(prodIndex 비어 있음) 판단하지 않는다 —
      그때 "하나도 못 찾았다"는 건 양식 탓이 아니라 로딩 탓이다.
   🔴 한 줄이라도 맞으면 우리 양식으로 본다 — 멀쩡히 읽힌 발주를 변환기로 넘기지 않기 위해서. */
function foreign(rows){
  if(!hasEngine()) return false;
  if(!rows || !rows.length) return false;
  if(!prodIndex().size) return false;
  const named = rows.filter(r => S(r.name));
  if(!named.length) return true;
  return !named.some(r => findProd(r.name).p);
}
/* 🔄 변환 칸 펼치기 — 자동으로 넘어왔을 때도 무엇이 열렸는지 눈에 보이게 한다. */
function openConvert(){
  const b = document.getElementById('ord_convbox');
  if(!b) return;
  b.style.display = '';
  try{ b.scrollIntoView({block:'nearest'}); }catch(e){}
}
/* 자동으로 변환기로 넘어갔다는 걸 결과 맨 위에 남긴다 — 화면이 갑자기 바뀐 이유를 알려줘야 한다. */
function autoNote(){
  const lg = document.getElementById('ord_cvlog');
  if(!lg) return;
  lg.innerHTML = '<div class="ordrecon ok">🔄 <b>저희 양식이 아니어서 자동으로 바꿔 읽었습니다</b>'
    + ' <span class="hint">— 칸 순서를 맞추실 필요 없습니다. 아래 표에서 상품명·받는분이 맞는지만 봐주세요.</span></div>' + lg.innerHTML;
  toast('양식이 달라 자동으로 변환했습니다');
}

/* 📂 파일 넣기 — 업체는 자기 쇼핑몰에서 받은 표를 그대로 올린다.
   양식을 받아 내용만 다시 복사·붙여넣게 하면 귀찮다(사장님 2026-08-20).
   · CSV/TSV는 그 자리에서 읽는다(브라우저만으로 충분)
   · 엑셀(xlsx)은 읽는 도구를 그때 한 번만 불러온다. 못 부르면 CSV로 저장해 달라고 안내한다. */
function readFile(file){
  const name = (file.name || '').toLowerCase();
  if(/\.(xlsx|xls)$/.test(name)) return readExcel(file);
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(parsePaste(String(fr.result || '').replace(/^﻿/, '')));
    fr.onerror = () => rej(new Error('파일을 읽지 못했습니다.'));
    fr.readAsText(file, 'utf-8');
  });
}
let _xlsx = null;
function loadXlsx(){
  if(window.XLSX) return Promise.resolve(window.XLSX);
  if(_xlsx) return _xlsx;
  _xlsx = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
    s.onload = () => res(window.XLSX);
    s.onerror = () => rej(new Error('엑셀 파일을 읽는 도구를 불러오지 못했습니다. 엑셀에서 [다른 이름으로 저장 → CSV]로 저장해 올려주시거나, 표를 복사해 붙여넣기로 넣어주세요.'));
    document.head.appendChild(s);
  });
  return _xlsx;
}
async function readExcel(file){
  const X = await loadXlsx();
  const buf = await file.arrayBuffer();
  const wb = X.read(buf, {type:'array'});
  const sh = wb.Sheets[wb.SheetNames[0]];
  const grid = X.utils.sheet_to_json(sh, {header:1, raw:false, defval:''});
  return rowsFromCells(grid);
}

/* 📂 업체 양식 변환용 파일 읽기 — 여기서는 **행으로 쪼개지 않고 원문 텍스트로** 돌려준다.
   변환기 엔진이 스스로 양식을 알아봐야 하기 때문(칸 순서를 우리가 정하는 게 아니다).
   홍팀장 2026-08-24: "카톡 같은 건 어쩔 수 없이 복붙이지만 파일로 주는 데도 있어."
   · 엑셀 → 첫 시트를 탭 구분 표로 펴서 넘긴다(변환기가 제일 잘 읽는 모양)
   · CSV/TSV/TXT → 손대지 않고 그대로 넘긴다(따옴표 삼킴 복구까지 변환기가 한다) */
async function fileToRaw(file){
  const name = (file.name || '').toLowerCase();
  if(/\.(xlsx|xls)$/.test(name)){
    const X = await loadXlsx();
    const wb = X.read(await file.arrayBuffer(), {type:'array'});
    const sh = wb.Sheets[wb.SheetNames[0]];
    const grid = X.utils.sheet_to_json(sh, {header:1, raw:false, defval:''});
    /* ↵ 칸 안 줄바꿈은 띄어쓰기로 (홍팀장 2026-11-17 제이 — 주소 칸 「…해모로아파트)↵105동507호」 가 줄을 둘로 쪼개
       한 주문이 2건처럼 보였다). 줄을 나누는 건 행뿐이다. */
    return grid.map(r => (r || []).map(c => S(c).replace(/\s*[\r\n]+\s*/g, ' ').replace(/\t/g, ' ')).join('\t'))
               .filter(l => l.replace(/\t/g, '').trim())      // 통째로 빈 줄은 버린다
               .join('\n');
  }
  /* 📄 CSV·TXT (홍팀장 2026-09-03 — 「27건 중 5건만 변환, 22건 누락」).
     여기서 두 가지를 놓치고 있었다. 둘 다 파일을 **읽는 단계**의 문제라, 뒤쪽 로직을 아무리 고쳐도
     닿지 않는다(머리글이 안 잡히니 변환기로 넘어가 그럴듯한 쓰레기 5줄을 뱉었다).
       ① 인코딩 — 한글 엑셀이 저장한 CSV 는 UTF-8 이 아니라 CP949 다. utf-8 로 읽으면 통째로 깨져
          '상품명'·'수량'·'받는분' 머리글이 하나도 안 걸린다.
       ② 구분자 — 아래 로직은 전부 **탭 기준**인데 쉼표 CSV 를 그대로 넘겼다. 게다가 주소에는
          쉼표가 들어 있어(「(명륜동, 동래 센트럴파크…)」) 단순히 쉼표로 자르면 칸이 밀린다.
          그래서 따옴표를 아는 splitCsv 로 자른 뒤 탭으로 다시 잇는다. */
  const buf = await file.arrayBuffer();
  let raw = new TextDecoder('utf-8').decode(buf);
  if(raw.indexOf('�') >= 0){                       // 깨진 글자가 있으면 CP949 로 다시 읽는다
    try{ raw = new TextDecoder('euc-kr').decode(buf); }catch(e){}
  }
  raw = raw.replace(/^﻿/, '');
  const first = String(raw.split(/\r?\n/)[0] || '');
  // 첫 줄에 탭이 하나도 없고 쉼표가 둘 이상이면 쉼표 CSV 다 — 탭 파일에 섞인 쉼표를 오해하지 않는다
  const csv = first.indexOf('\t') < 0 && (first.split(',').length - 1) >= 2;
  raw = joinQuoted(raw, csv ? ',' : '\t');   // 따옴표로 묶인 칸 안 줄바꿈 → 띄어쓰기 (11-17 제이)
  if(csv){
    return raw.split(/\r?\n/).map(l => splitCsv(l).join('\t')).join('\n');
  }
  return raw;
}
/* ↵ 따옴표로 묶인 칸 안의 줄바꿈을 띄어쓰기로 (홍팀장 2026-11-17 제이 — 엑셀에서 복사·CSV 저장하면 줄바꿈 든 칸은
   「"서울… 해모로아파트)↵105동507호"」처럼 따옴표로 묶여 온다. 줄로 자르면 한 주문이 둘로 갈렸다).
   칸 맨 앞의 " 만 묶음 시작으로 본다 — 「12" 피자」 같은 글자 속 따옴표는 건드리지 않는다. 따옴표는 남겨 둔다(뒤에서 벗김). */
function joinQuoted(raw, sep){
  const s = String(raw || ''); if(s.indexOf('"') < 0) return s;
  let out = '', q = false, start = true;
  for(let i = 0; i < s.length; i++){
    const ch = s[i];
    if(q){
      if(ch === '"'){ if(s[i+1] === '"'){ out += '""'; i++; continue; } q = false; out += ch; continue; }
      if(ch === '\r') continue;
      if(ch === '\n'){ out = out.replace(/\s+$/, '') + ' '; while(s[i+1] === ' ') i++; continue; }
      out += ch; continue;
    }
    if(ch === '"' && start){ q = true; out += ch; start = false; continue; }
    out += ch;
    start = (ch === sep || ch === '\n');
  }
  return q ? s : out;   // 따옴표가 끝까지 안 닫히면 손대지 않는다(오판 방지)
}
function splitCsv(line){
  const out = []; let cur = '', q = false;
  for(let i = 0; i < line.length; i++){
    const ch = line[i];
    if(ch === '"'){ if(q && line[i+1] === '"'){ cur += '"'; i++; } else q = !q; }
    else if(ch === ',' && !q){ out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

// ── 업체 정보 저장 ──────────────────────────────────────────────
/* 웹앱이 붙어 있으면 웹앱이 쓴다(계정 시트는 브라우저가 아예 안 만진다).
   아직 안 붙었으면 예전 방식 — 계정 시트의 그 업체 행 두 칸만. 전체 교체가 아니라 안전하다. */
async function saveMeInfo(phone, addr){
  if(hasApi()){
    const j = await api('saveinfo', {token: ME.token, phone, addr});
    ME.phone = j.phone; ME.addr = j.addr;
    try{ localStorage.setItem(NS + 'catalog_auth_v1', JSON.stringify(ME)); }catch(e){}
    return;
  }
  const token = await getAccessToken();
  const range = "'" + ACC_TAB + "'!I" + ME.row + ":J" + ME.row;
  const r = await fetch('https://sheets.googleapis.com/v4/spreadsheets/' + DOGU_ID + '/values/' + encodeURIComponent(range) + '?valueInputOption=RAW',
    {method:'PUT', headers:{Authorization:'Bearer ' + token, 'Content-Type':'application/json'}, body:JSON.stringify({values:[[phone, addr]]})});
  const j = await r.json();
  if(j.error) throw new Error(j.error.message || '저장하지 못했습니다.');
  ME.phone = phone; ME.addr = addr;
  try{ localStorage.setItem(NS + 'catalog_auth_v1', JSON.stringify(ME)); }catch(e){}
}

/* 👥 대신 발주 — 업체 고르기 칸의 이벤트. 카드를 다시 그릴 때마다 붙인다. */
function bindFor(){
  const $$ = id => document.getElementById(id);
  const redraw = () => { const b = $$('ordfor'); if(b){ b.outerHTML = forCard(); bindFor(); } paint(); };
  bindAlias();   // 🏷 상품명 매칭 고치기 — 업체 카드가 다시 그려질 때마다 같이 묶는다
  /* 🔎 쳐서 찾기 — 업체명·아이디 어느 쪽으로 쳐도 걸리게. 공백은 무시한다(업체명 띄어쓰기가 제각각이라).
     ⚠️ 입력칸 자체는 다시 그리지 않는다(그리면 글자 칠 때마다 커서가 튄다) — 후보 목록만 갈아끼운다. */
  const q = $$('for_q'), list = $$('for_list');
  if(q && list){
    const norm = s => S(s).replace(/\s+/g, '').toLowerCase();
    let hits = [];
    const draw = () => {
      /* 🔎 자동완성 — 띄어쓰기는 무시하고 찾는다("청년 수산"으로 쳐도 "청년수산"이 걸리게).
         찾은 업체는 **연락처·출고지까지 그 자리에서** 보여준다. 이름만 뜨면
         "등록된 업체인지 아닌지" 확인이 안 된다(홍팀장 2026-08-21). */
      const kw = pkey(q.value);
      if(!kw){ list.innerHTML = ''; list.style.display = 'none'; hits = []; return; }
      /* 목록이 아직 안 왔을 때 "등록된 업체가 없습니다"를 띄우면 안 된다 — 있는 업체를 없다고 하는 셈이다. */
      if(!CLIENTS){
        hits = [];
        list.innerHTML = '<div class="foritem none"><b>⏳ 업체 목록을 불러오는 중입니다…</b>'
          + '<span>도착하면 치신 글자로 후보가 바로 뜹니다</span></div>';
        list.style.display = '';
        return;
      }
      hits = (CLIENTS || []).filter(c => pkey(c.name).indexOf(kw) >= 0 || pkey(c.id).indexOf(kw) >= 0).slice(0, 12);
      list.innerHTML = hits.length
        ? hits.map((c, i) => '<div class="foritem" data-fi="' + i + '">'
            + '<b>' + esc(c.name || c.id) + (c.src === '미가입'
                ? '<span class="ftag off">계정없음</span>'
                : '<span class="ftag on">가입</span>') + '</b>'
            + '<span>' + (S(c.phone) ? '☎ ' + esc(c.phone) : '<span class="fno">☎ 연락처 없음 — 넣어야 발주됩니다</span>')
            + (S(c.addr) ? ' · 📍 ' + esc(c.addr) : '') + '</span></div>').join('')
        : '<div class="foritem none"><b>「' + esc(S(q.value)) + '」 등록된 업체가 없습니다</b>'
            + '<span>처음 받는 업체면 아래 <b>[✍️ 계정 없는 업체 직접 넣기]</b>로 넣고 저장하세요</span></div>';
      list.style.display = '';
    };
    const pick = c => {
      // 🔒 명부에 주소가 남아 있어도 "주소 안 씀" 업체면 안 들고 온다 — 여기서 막아야 다음 발주에도 안 따라온다
      FOR = {id:c.id, name:c.name, addr:outAddr(c.name, c.addr), phone:c.phone};
      // 🏷 업체가 바뀌면 그 업체 규칙·별칭을 다시 받는다 — 앞 업체 것으로 읽으면 엉뚱한 상품이 된다
      saveFor(); loadVRules();
      /* 🏷 별칭은 서버에서 받아온 **뒤에야** 매칭 목록을 그릴 수 있다 — 받고 나면 업체 카드를 한 번 더 그린다.
         (예전엔 redraw 를 먼저 해서 [🏷 상품명 매칭] 칸이 업체를 고른 직후엔 안 보였다.) */
      const done = loadVAlias();
      redraw();
      if(done && done.then) done.then(() => { const b = $$('ordfor'); if(b){ b.outerHTML = forCard(); bindFor(); } });
    };
    q.oninput = draw;
    q.onfocus = draw;
    q.onkeydown = e => { if(e.key === 'Enter'){ e.preventDefault(); if(hits.length) pick(hits[0]); } };
    list.onmousedown = e => {          // click이면 blur가 먼저 나 목록이 닫힌다
      const it = e.target.closest && e.target.closest('[data-fi]');
      if(!it) return;
      e.preventDefault();
      pick(hits[+it.getAttribute('data-fi')]);
    };
    q.onblur = () => setTimeout(() => { if(list) list.style.display = 'none'; }, 150);
  }
  const mb = $$('for_manual');
  if(mb) mb.onclick = () => {
    FOR = (FOR && FOR.manual) ? null : {id:'', name:'', addr:'', phone:'', manual:true};
    saveFor(); redraw();
  };
  // 💾 미가입 업체 저장 — 계정은 안 만든다(아이디·비번 없음). 대신 발주용 명부에만 올린다.
  const sv = $$('for_save');
  if(sv) sv.onclick = async () => {
    const nm = S($$('for_nm').value), ph = S($$('for_ph').value);
    const ad = outAddr(nm, $$('for_ad').value);   // 🔒 주소 안 쓰는 업체는 명부에도 안 남긴다
    const msg = $$('for_msg');
    if(!nm){ msg.textContent = '업체명을 넣어주세요.'; $$('for_nm').focus(); return; }
    if(!ph){ msg.textContent = '연락처를 넣어주세요. (주소는 선택입니다)'; $$('for_ph').focus(); return; }
    sv.disabled = true; msg.textContent = '저장 중…';
    try{
      const j = await api('saveclient', {token: ME.token, name: nm, phone: fmtTel(ph) || ph, addr: ad});
      const tel = fmtTel(ph) || ph;
      FOR = {id:'', name:nm, phone:tel, addr:ad};
      saveFor();
      // 목록에도 바로 반영 — 다시 불러오지 않아도 이 자리에서 검색된다
      if(Array.isArray(CLIENTS)){
        const i = CLIENTS.findIndex(c => pkey(c.name) === pkey(nm));
        const row = {id:'', name:nm, phone:tel, addr:ad, owner:'', src:'미가입'};
        if(i >= 0) CLIENTS[i] = row; else CLIENTS.push(row);
      }
      toast(j.updated ? nm + ' 정보를 갱신했습니다' : nm + ' 을(를) 명부에 올렸습니다');
      redraw();
    }catch(e){ msg.textContent = e.message || '저장하지 못했습니다'; sv.disabled = false; }
  };
  /* 📇 계정 있는 업체의 연락처·출고지 채우기 → 계정 시트 I·J열 갱신 (홍팀장 2026-08-25).
     저장 성공하면 화면(FOR)·검색 목록(CLIENTS)까지 같이 맞춰둔다 — 다시 불러오지 않아도
     바로 그 자리에서 검색되고, 발주 버튼 잠금도 그 즉시 풀린다. */
  const fx = $$('fix_save');
  if(fx) fx.onclick = async () => {
    const ph = S($$('fix_ph').value), msg = $$('fix_msg');
    if(!ph){ msg.textContent = '연락처를 넣어주세요. (출고지는 선택입니다)'; $$('fix_ph').focus(); return; }
    if(!(FOR && S(FOR.name))){ msg.textContent = '업체를 먼저 골라주세요.'; return; }
    const ad = outAddr(FOR.name, $$('fix_ad') ? $$('fix_ad').value : '');   // 🔒 규칙 업체는 시트에도 안 넣는다
    const tel = fmtTel(ph) || ph;
    fx.disabled = true; msg.textContent = '저장 중…';
    try{
      const j = await api('updclient', {token: ME.token, id: FOR.id || '', name: FOR.name, phone: tel, addr: ad});
      FOR.phone = j.phone || tel; FOR.addr = outAddr(FOR.name, j.addr != null ? j.addr : ad);
      saveFor();
      if(Array.isArray(CLIENTS)){
        const i = CLIENTS.findIndex(c => (FOR.id && c.id === FOR.id) || pkey(c.name) === pkey(FOR.name));
        if(i >= 0){ CLIENTS[i].phone = FOR.phone; CLIENTS[i].addr = FOR.addr; }
      }
      toast(FOR.name + ' 연락처를 계정 시트에 저장했습니다');
      redraw();
    }catch(e){
      /* 웹앱이 아직 옛 버전이면 'updclient'를 모른다 — 무슨 일인지 알려주고 잠그지는 않는다.
         이번 발주는 화면에 넣은 값 그대로 나간다(시트에만 안 남을 뿐). */
      const old = /알 수 없는 요청/.test(e.message || '');
      msg.innerHTML = old
        ? '⚠️ <b>계정 시트엔 아직 못 넣었습니다</b> (발주 웹앱 새 버전 배포 전) — 지금 값은 <b>이 브라우저에만</b> 남아 있습니다.'
          + '<br>이번 발주는 이대로 나갑니다. 다만 <b>다른 PC·원비씨 화면에는 안 보이고</b>, 업체를 바꿨다가 돌아오면 다시 넣어야 합니다.'
        : esc(e.message || '저장하지 못했습니다');
      if(old){ FOR.phone = tel; FOR.addr = ad; saveFor(); paint(); }
      fx.disabled = false;
    }
  };
  // 저장을 안 눌러도 이번 발주엔 쓰이도록 — 칸을 벗어나면 화면 값에 반영해 발주 잠금이 풀린다
  ['fix_ph','fix_ad'].forEach(id => {
    const el = $$(id);
    if(!el) return;
    el.onchange = () => {
      if(!(FOR && S(FOR.name))) return;
      const ph = S($$('fix_ph') ? $$('fix_ph').value : '');
      FOR.phone = fmtTel(ph) || ph;
      FOR.addr = outAddr(FOR.name, $$('fix_ad') ? $$('fix_ad').value : FOR.addr);
      saveFor(); paint();
    };
  });
  // 직접 입력칸은 타이핑할 때마다 다시 그리면 포커스가 튄다 → 값만 붙잡고 있다가 벗어날 때 반영
  ['for_nm','for_ph','for_ad'].forEach(id => {
    const el = $$(id);
    if(!el) return;
    el.onchange = () => {
      FOR = FOR || {manual:true};
      FOR.manual = true; FOR.id = '';
      FOR.name = S($$('for_nm') ? $$('for_nm').value : FOR.name);
      FOR.phone = S($$('for_ph') ? $$('for_ph').value : FOR.phone);
      FOR.addr = outAddr(FOR.name, $$('for_ad') ? $$('for_ad').value : FOR.addr);
      saveFor(); paint();
    };
  });
}

// ── 이벤트 ──────────────────────────────────────────────────────
function bind(){
  const $$ = id => document.getElementById(id);
  paint();
  if(amMaster()) bindFor();
  const on = (id, fn) => { const el = $$(id); if(el) el.onclick = fn; };
  on('ord_add', () => { ROWS.push(blank()); paint(); });
  on('ord_clr', () => { if(confirm('입력한 발주 내용을 전부 지울까요?')){ ROWS = [blank(), blank(), blank()]; OPEN = -1; TELROWS = false; clearFind(); paint(); } });
  on('ord_tpl', template);
  on('ord_tpl_tel', templateTel);
  // 📂 파일 넣기 (엑셀·CSV). 같은 파일을 다시 고를 수 있게 value를 비운다.
  on('ord_pick', () => { const f = $$('ord_file'); if(f){ f.value = ''; f.click(); } });
  const fin = $$('ord_file');
  if(fin) fin.onchange = async () => {
    const file = fin.files && fin.files[0];
    if(!file) return;
    const btn = $$('ord_pick'); if(btn){ btn.disabled = true; btn.textContent = '읽는 중…'; }
    try{
      let got = await readFile(file);
      // 🔄 우리 양식이 아니면 칸 순서대로 읽지 않고 변환기로 넘긴다 (foreign 주석 참고)
      if(foreign(got)){
        openConvert();
        await convertFile(file);
        autoNote();
        return;
      }
      if(!got.length){ alert('가져올 내용이 없습니다. 첫 줄은 머리글이어도 되고, 업체명 / 상품명 / 수량 / 성함 / 주소 / 연락처 / 배송메시지 순서로 넣어주세요.'); }
      else{
        got = splitHapRows(got).rows;          // 📦 한 칸에 적힌 합포장을 상품별 줄로
        ROWS = ROWS.filter(r => FIELDS.some(f => S(r[f]))).concat(got);
        const al = applyAlias(got);            // 🏷 전에 골라 둔 이름은 바로 붙인다
        OPEN = -1; paint();
        toast(file.name + ' — ' + got.length + '줄 가져왔습니다'
          + (al.length ? ' · 🏷 전에 고르신 상품으로 ' + al.length + '줄 바꿨습니다' : ''));
      }
    }catch(e){ alert(e.message || '파일을 읽지 못했습니다.'); }
    finally{ if(btn){ btn.disabled = false; btn.textContent = '📂 파일 넣기'; } }
  };
  // 👤 받는분 = 주문 업체와 동일 (홍팀장 2026-08-25)
  on('ord_self', () => {
    const msg = $$('ord_selfmsg');
    const who = orderer();
    if(!S(who.name)){ msg.innerHTML = '<b style="color:var(--up)">어느 업체 발주인지 먼저 골라주세요.</b>'; return; }
    let n = 0;
    ROWS.forEach(r => {
      if(!S(r.name)) return;                                   // 상품명 없는 빈 줄은 건드리지 않는다
      let hit = false;
      if(!S(r.rcv) && S(who.name)){ r.rcv = S(who.name); hit = true; }
      if(!S(r.tel) && S(who.phone)){ r.tel = S(who.phone); hit = true; }
      if(!S(r.addr) && S(who.addr)){ r.addr = S(who.addr); hit = true; }
      if(hit) n++;
    });
    saveDraft(); paint();
    /* 연락처·출고지가 계정에 없으면 이름만 채워지고 끝난다 — 그럼 왜 여전히 빨간지 알려줘야 한다.
       (계정 77곳 중 65곳이 연락처가 비어 있다 — 위 [💾 계정 시트에 저장]으로 채우면 다음부터 자동) */
    const lack = [];
    if(!S(who.phone)) lack.push('연락처');
    if(!S(who.addr))  lack.push('출고지 주소');
    const m = $$('ord_selfmsg');
    if(m) m.innerHTML = (n ? '✅ <b>' + n + '줄</b> 채웠습니다' : '채울 빈 칸이 없습니다')
      + (lack.length ? ' · <b style="color:var(--up)">' + esc(who.name) + ' 의 ' + lack.join('·') + '이(가) 계정에 없습니다</b> — 위 칸에 넣고 [💾 계정 시트에 저장] 하면 다음부터 자동으로 채워집니다' : '');
    if(n) toast(who.name + ' 정보로 ' + n + '줄 채웠습니다');
  });
  on('ord_paste', () => { const b = $$('ord_pastebox'); b.style.display = (b.style.display === 'none' ? '' : 'none'); if(b.style.display === '') $$('ord_pt').focus(); });
  // 🔄 업체 양식 그대로 넣기 (마스터)
  on('ord_conv', () => { const b = $$('ord_convbox'); b.style.display = (b.style.display === 'none' ? '' : 'none'); if(b.style.display === '') $$('ord_cv').focus(); });
  on('ord_cvno', () => { $$('ord_convbox').style.display = 'none'; $$('ord_cv').value = ''; $$('ord_cvlog').innerHTML = ''; });
  on('ord_cvok',  () => runConvert(false));
  on('ord_cvadd', () => runConvert(true));
  // 📂 파일로 받은 발주 — 파일을 고르면 원문 칸에 펼쳐 보여주고 바로 변환한다(무엇이 들어갔는지 눈으로 보게)
  on('ord_cvpick', () => $$('ord_cvfile').click());
  const cvf = $$('ord_cvfile');
  if(cvf) cvf.onchange = e => { const f = e.target.files[0]; e.target.value = ''; if(f) convertFile(f); };
  const dz = $$('ord_cvdrop');
  if(dz){
    ['dragenter','dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('on'); }));
    ['dragleave','drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('on'); }));
    dz.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if(f) convertFile(f); });
  }
  on('ord_ptno', () => { $$('ord_pastebox').style.display = 'none'; $$('ord_pt').value = ''; });
  on('ord_ptok', () => {
    const raw = $$('ord_pt').value;
    let got = parsePaste(raw);
    if(foreign(got)){
      $$('ord_pt').value = ''; $$('ord_pastebox').style.display = 'none';
      openConvert(); $$('ord_cv').value = raw; runConvert(false); autoNote();
      return;
    }
    if(!got.length){ toast('가져올 내용이 없습니다'); return; }
    got = splitHapRows(got).rows;              // 📦 한 칸에 적힌 합포장을 상품별 줄로
    ROWS = ROWS.filter(r => FIELDS.some(f => S(r[f]))).concat(got);
    const al = applyAlias(got);                // 🏷 전에 골라 둔 이름은 바로 붙인다
    $$('ord_pt').value = ''; $$('ord_pastebox').style.display = 'none';
    paint(); toast(got.length + '줄 가져왔습니다'
      + (al.length ? ' · 🏷 전에 고르신 상품으로 ' + al.length + '줄 바꿨습니다' : ''));
  });
  bindMe();

  function redrawMe(){ const box = $$('ordme'); if(box){ box.outerHTML = meCard(); bindMe(); } }
  function bindMe(){
    window.__bindMe = bindMe;
    const sel = $$('ord_asbiz');
    if(sel) sel.onchange = () => { ASBIZ = sel.value; altPickSet(sel.value); redrawMe(); paint(); toast('발주 사업자: ' + bizNow() + ' — 다음 발주에도 유지됩니다'); };
    const aps = $$('ord_altphsave');
    if(aps) aps.onclick = async () => {
      const a = altOf(); if(!a) return;
      const msg = $$('ord_altphmsg');
      try{
        const j = await api('altbizphone', {token: ME.token, name: a.name, phone: S($$('ord_altph').value)});
        ALTS = (j && j.list) || ALTS;
        redrawMe(); paint();
        toast(a.name + ' 연락처를 저장했습니다');
      }catch(e){ if(msg) msg.textContent = e.message || '저장하지 못했습니다'; }
    };
    const ed = $$('ord_edit');
    if(ed) ed.onclick = () => { EDIT = true; redrawMe(); };
    const cc = $$('ord_cancel');
    if(cc) cc.onclick = () => { EDIT = false; redrawMe(); };
    const sv = $$('ord_save');
    if(!sv) return;
    sv.onclick = async () => {
      const ph = S($$('ord_ph').value);
      // 🔒 주소 안 쓰기로 한 업체는 자기 화면에서 넣어도 저장되지 않는다
      const ad = outAddr((typeof ME !== 'undefined' && ME) ? ME.name : '', $$('ord_ad') ? $$('ord_ad').value : '');
      const msg = $$('ord_msg');
      /* 8자리 대표번호(1533-2981, 1588-1588 등)도 받는다 (홍팀장 2026-09-01).
         원래 9자리 미만을 다 막고 있어서 대표번호만 쓰는 업체가 저장을 못 했다.
         대표번호는 15·16·18로 시작하는 8자리 — 앞자리 1 + 8자리일 때만 열어준다. */
      const phd = D(ph);
      if(!(phd.length >= 9 || (phd.length === 8 && phd[0] === '1'))){
        msg.textContent = '연락처를 정확히 넣어주세요.'; return;
      }
      // 출고지는 비워둔 채로도 저장된다 — 안 쓰는 업체가 있다 (사장님 2026-08-20)
      sv.disabled = true; msg.textContent = '저장 중…';
      try{
        await saveMeInfo(ph, ad);
        EDIT = false;
        redrawMe();
        toast('업체 정보를 저장했습니다');
        // 들어올 때 띄웠던 "연락처를 안 넣으셨습니다" 배너를 지운다 (사장님 2026-08-25)
        try{ if(window.infoNudge) window.infoNudge(); }catch(e){}
        paint();
      }catch(e){
        msg.textContent = (e.message || '저장 실패') + ' — ' + TEL_HELP;
        sv.disabled = false;
      }
    };
  }
}

// 표 입력 (위임) — 다시 그리면 포커스가 날아가므로 입력 중엔 값만 담고, 검증은 잠깐 쉬었다 한다
let tmr = null;
/* 🔎 직접 찾기 — 표를 다시 그리지 않고 **결과 칸만** 갈아끼운다.
   paint() 를 부르면 글자 칠 때마다 입력칸이 새로 그려져 커서가 튄다(업체 고르기 칸에서 겪은 것). */
document.addEventListener('input', e => {
  const el = e.target;
  if(!(el && el.matches && el.matches('.ordfindin[data-fs]'))) return;
  const i = +el.getAttribute('data-fs');
  FIND[i] = el.value;
  const box = document.querySelector('.ordfindres[data-fsres="' + i + '"]');
  if(box) box.innerHTML = findResHtml(i);
});

document.addEventListener('input', e => {
  const el = e.target;
  if(!(el && el.matches && el.matches('.ordtbl input[data-f]'))) return;
  const i = +el.getAttribute('data-i'), f = el.getAttribute('data-f');
  if(!ROWS[i]) return;
  ROWS[i][f] = el.value;
  if(f === 'qty' && ROWS[i]._cnt){ delete ROWS[i]._cnt; delete ROWS[i]._cntU; }   // 🔢 수량을 손으로 고쳤으면 그게 답이다
  clearTimeout(tmr);
  tmr = setTimeout(() => {
    const pos = el.selectionStart, id = i + '|' + f;
    OPEN = -1;
    paint();
    const again = document.querySelector('.ordtbl input[data-i="' + i + '"][data-f="' + f + '"]');
    if(again){ again.focus(); try{ again.setSelectionRange(pos, pos); }catch(e2){} }
    void id;
  }, 500);
});

document.addEventListener('click', e => {
  /* 🔴 반드시 우리 줄삭제 버튼(.orddel)만 잡는다 — data-del 만 보면 안 된다 (2026-09-01).
     카탈로그의 [🗑 추천에서 내리기]도 data-del="rec:5" 를 쓴다. 그걸 여기서 집으면
     +'rec:5' 가 NaN 이 되어 splice(NaN,1) → **발주 첫 줄이 조용히 사라진다.** */
  const del = e.target.closest && e.target.closest('button.orddel[data-del]');
  if(del){ ROWS.splice(+del.getAttribute('data-del'), 1); if(!ROWS.length) ROWS = [blank()]; OPEN = -1; clearFind(); paint(); return; }
  /* ✅ 마스터 발주 승인 — 사유를 보여 주고 확인받는다. 같은 상품이 든 줄은 전부 같이 풀린다 */
  const ap = e.target.closest && e.target.closest('button[data-appr]');
  if(ap){
    const c = ROWS[+ap.getAttribute('data-appr')] ? checkRow(ROWS[+ap.getAttribute('data-appr')]) : null;
    if(c && c.p && amMaster()){
      const k = pkeyO(c.p.name);
      if(APPROVED[k]) delete APPROVED[k];
      else if(confirm('「' + c.p.name + '」\n\n막힌 사유 : ' + c.apprWhy + '\n\n그래도 이 상품을 발주로 넣을까요?')) APPROVED[k] = c.p.name;
      paint();
    }
    return;
  }
  /* 🔢 원문 개수 — 곱하기 / 그대로 (2026-11-12) */
  const cb = e.target.closest && e.target.closest('[data-cnt]');
  if(cb){
    const i = +cb.getAttribute('data-i');
    if(ROWS[i] && ROWS[i]._cnt > 1){
      if(cb.getAttribute('data-cnt') === 'mul'){
        const b = parseInt(D(ROWS[i].qty), 10) > 0 ? parseInt(D(ROWS[i].qty), 10) : 1;
        ROWS[i].qty = String(b * ROWS[i]._cnt);
      }
      delete ROWS[i]._cnt; delete ROWS[i]._cntU;
      saveDraft(); paint();
    }
    return;
  }
  /* 🐟 삭힘정도 고르기 — 상품명은 그대로 두고 뒤 괄호만 갈아 끼운다 (홍팀장 2026-09-02) */
  const ag = e.target.closest && e.target.closest('[data-age]');
  if(ag){
    const i = +ag.getAttribute('data-i');
    if(ROWS[i]){
      ROWS[i].name = withAge(S(ROWS[i].name), ag.getAttribute('data-age'));
      saveDraft(); paint();
    }
    return;
  }
  /* 🦴 민장 민물장어 뼈·머리 넣기/빼기 — 상품명은 그대로 두고 뒤 괄호만 갈아 끼운다 (홍팀장 2026-09-11) */
  const bn = e.target.closest && e.target.closest('[data-bone]');
  if(bn){
    const i = +bn.getAttribute('data-i');
    if(ROWS[i]){
      ROWS[i].name = withBone(S(ROWS[i].name), bn.getAttribute('data-bone') === '1');
      saveDraft(); paint();
    }
    return;
  }
  /* ✂️ 소분 요청 넣기/빼기 — 이름 끝 「(소분 요청 드립니다)」만 갈아 끼운다 (홍팀장 2026-11-06) */
  const sb = e.target.closest && e.target.closest('[data-sobun]');
  if(sb){
    const i = +sb.getAttribute('data-i');
    if(ROWS[i]){
      const want = sb.getAttribute('data-sobun') === '1';
      /* ⚠️ 소분 안 함 = 대봉 — 꼭 한 번 더 경고 (2026-11-23 홍팀장) */
      if(!want && !confirm('⚠️ 소분 요청 없이 넣으면 대봉으로 나갑니다.\n\n소분 안 함(대봉)으로 할까요?')) return;
      ROWS[i].name = withSobun(S(ROWS[i].name), want);
      ROWS[i]._noSobun = want ? 0 : 1;
      saveDraft(); paint();
    }
    return;
  }
  const pick = e.target.closest && e.target.closest('[data-pick]');
  if(pick){
    const i = +pick.getAttribute('data-i');
    if(ROWS[i]){
      /* 📋 같은 이름은 함께 바꾼다 — 몇 줄이 바뀌는지는 누르기 전에 이미 화면에 떠 있다(rowHtml).
         🔴 바꿀 대상을 **먼저 담아두고** 고친다. 돌면서 고치면 첫 줄을 바꾼 순간 기준 글자가 사라진다. */
      const was = S(ROWS[i].name), k = pkey(was), nm = pick.getAttribute('data-pick');
      /* 🏷 별칭으로 이미 한 번 바뀐 줄이면 **업체가 보낸 원문**으로 배운다 —
         바뀐 이름으로 배우면 「우리 상품명 → 다른 우리 상품명」 이라는 이상한 별칭이 생긴다. */
      const rawWas = S(ROWS[i]._raw) || was;
      const hit = [];
      /* ⚖️ 무게만 다른 같은 이름도 함께 고른다 (홍팀장 2026-09-15 — "키로수 다른 애들마다 다 상품을 잡아줘야 되는데 하나만 해도 되게").
         「大숫꽃게 2k / 3k / 5k」는 같은 상품이고 무게가 수량이다. 단 **이미 카탈로그 상품으로 잡힌 줄은 건드리지 않는다**
         (「갈치 250g」·「갈치 500g」처럼 규격이 다른 진짜 상품이 따로 있다). 수량은 아래에서 줄마다 무게대로 계산한다. */
      const kw = nameNoKg(was);
      ROWS.forEach((r, j) => {
        const n = S(r.name);
        if(pkey(n) === k) hit.push(j);
        else if(kw && nameNoKg(n) === kw && !checkRow(r).p) hit.push(j);
      });
      /* ⚖️ 원문 무게 ÷ 고른 상품 규격 = 수량 (홍팀장 2026-09-15 대상수산, 2시 마감 — "선택을 하니까 다 1개로 바뀌잖아 대참사").
         대상수산 파일은 수량 칸이 없고 「. 연안 활 大숫꽃게 3k」「. 프리미엄 초벌 고창 풍천장어 3k」처럼 **무게로** 적어 온다.
         고른 게 「연안 활 대숫게 1kg」이면 3개, 「프리미엄 초벌 풍천장어 1.5kg」이면 2개다.
         🔴 나눠 떨어질 때만 바꾼다(2k → 1.5kg 처럼 안 떨어지면 수량은 그대로 두고 알린다). 원문이 규격보다 작거나 같으면 안 건드린다. */
      const unit = kgOf(nm), qtyMsg = [];   // ⚖️ kgOf 는 위(nameNoKg 옆)에 있다 — 별칭 경로와 같은 셈을 쓴다
      hit.forEach(j => {
        const src = kgOf(S(ROWS[j].name));
        if(!(unit > 0 && src > unit)) return;
        const ratio = src / unit, n = Math.round(ratio);
        const base = parseInt(S(ROWS[j].qty), 10) || 1;
        if(Math.abs(ratio - n) < 1e-6){ ROWS[j].qty = String(n * base); qtyMsg.push(n * base); }
        else qtyMsg.push('?');
      });
      /* 🔢 원문 끝 개수(「…야채풀세트 3세트」)도 별칭 경로(applyAlias)와 똑같이 막고 묻는다 (2026-12-22 대상수산 정광춘 —
         2세트 줄은 별칭이 있어 물어봤는데, 별칭 없던 3세트 줄은 손으로 고르자 조용히 1개로 나갔다. 홍팀장 「3개짜리는 왜 1개로 치환되냐」).
         바꾸기 **전** 원문으로 센다 — 이름을 바꾸면 「3세트」 글자가 사라진다. */
      hit.forEach(j => {
        const cn = cntOf(S(ROWS[j]._raw) || S(ROWS[j].name));
        if(cn.n > 1 && cntOf(nm).n !== cn.n){ ROWS[j]._cnt = cn.n; ROWS[j]._cntU = cn.u; }
        if(!S(ROWS[j]._raw)) ROWS[j]._raw = S(ROWS[j].name);   // 원문을 들고 있어야 아래 묻는 칸이 원문을 보여준다
      });
      // 🐟 업체가 적어 온 삭힘정도는 상품을 바꿔도 살린다 — 여기서 날아가던 것이었다 (홍팀장 2026-09-02)
      hit.forEach(j => {
        // 🦴 (뼈,머리 포함) 도 같은 식으로 살린다 — 카드에서 「뼈·머리 포함」을 골랐거나 원래 적혀 있었으면
        ROWS[j].name = withSobun(withBone(withAge(nm, needAge(nm) ? ageOf(S(ROWS[j].name)) : ''),
                                canBone(nm) && (hasBone(nm) || hasBone(S(ROWS[j].name)))),
                                needSobun(nm) && (hasSobun(nm) || hasSobun(S(ROWS[j].name))));   // ✂️ 적어 온 소분 요청도 살린다
        delete FIND[j];
      });
      // 🏷 고른 선택을 업체 별칭으로 남긴다 — 다음에 같은 이름이 오면 저절로 이 상품이 된다
      const learned = pkey(rawWas) !== pkey(nm);
      saveVAlias(rawWas, nm);
      OPEN = -1; saveDraft(); paint();
      const qn = qtyMsg.filter(x => x !== '?'), qBad = qtyMsg.length - qn.length;
      toast((hit.length > 1 ? (hit.length + '줄을 「' + nm + '」 으로 바꿨습니다') : '상품을 바꿨습니다')
        + (learned ? ' · 🏷 다음부터 「' + rawWas + '」 는 이 상품으로 나갑니다' : '')
        + (qn.length ? ' · 원문 무게로 수량 ' + qn.join('/') + '개' : '')
        + (qBad ? ' · ⚠️ ' + qBad + '줄은 무게가 규격으로 안 나눠져 수량을 그대로 뒀습니다 — 확인하세요' : ''));
    }
    return;
  }
  // 🏷 출고지 연락처 저장
  const shb = e.target.closest && e.target.closest('[data-shipsave]');
  if(shb){
    shb.disabled = true;
    saveShip(shb.getAttribute('data-shipsave')).then(() => { shb.disabled = false; });
    return;
  }
  /* 📦 합포장 안 됨으로 지정 — 누르는 즉시 미리보기가 나뉜다 (홍팀장 2026-08-28) */
  const nh = e.target.closest && e.target.closest('[data-nohap]');
  if(nh){
    const nm = nh.getAttribute('data-nohap');
    nh.disabled = true; const old = nh.textContent; nh.textContent = '지정 중…';
    api('nohapset', {token: ME.token, name: nm, on: true})
      .then(j => {
        NOHAP = new Set((j.rows || []).map(r => pkey(r.name)));
        toast('📦 ' + nm + ' — 합포장 안 되는 상품으로 지정했습니다');
        paint();
      })
      .catch(err => { alert(err.message || '지정하지 못했습니다'); nh.disabled = false; nh.textContent = old; });
    return;
  }
  // 📊 수량 점검용 뽑기 · 그 결과 복사 (홍팀장 2026-09-28)
  const qn = e.target.closest && e.target.closest('[data-qneed]');
  if(qn){ qneedPaint(); return; }
  const qnc = e.target.closest && e.target.closest('[data-qncp]');
  if(qnc){
    const box = document.getElementById('qneedbox');
    const rows = box && box.__need;
    if(!rows || !rows.length) return;
    /* 「상품명 <탭> 수량」 — 수량 웹 패널이 읽는 형식. [창고까지] 는 「창고 · 상품명 · 수량」 3칸으로,
       패널이 «끝에서 두 번째 칸»을 상품명으로 읽게 맞춰 두었다(qty-bridge.js parseNeed). */
    const t = qnc.getAttribute('data-qncp') === '2'
      ? rows.map(r => (r.wh || '') + '\t' + r.name + '\t' + r.qty).join('\n')
      : rows.map(r => r.name + '\t' + r.qty).join('\n');
    navigator.clipboard.writeText(t).then(() => toast('복사했습니다 — 수량 웹 패널에 붙여넣으세요'),
                                         () => toast('복사하지 못했습니다'));
    return;
  }
  const cpx = e.target.closest && e.target.closest('[data-cpx]');
  if(cpx){
    const box = document.getElementById('ordoutbox');
    const o = box && box.__out;
    if(!o) return;
    const t = tsv(cpx.getAttribute('data-cpx') === '9' ? o.nine : o.ten);
    navigator.clipboard.writeText(t).then(() => toast('복사했습니다'), () => toast('복사하지 못했습니다'));
    return;
  }
  /* 📋 주문 복사 (홍팀장 2026-09-28) — 취소로 시트에서 지운 발주를 "다시 보내달라"고 할 때 쓴다.
     카드에 보이는 그 묶음을 시트 붙여넣기용 줄로 복사한다. 칸 수는 ordersTsv 가 알아서 9칸/10칸으로 나눈다.
     🔴 복사만 한다 — [📤 당일 시트로 보내기] 와 달리 전송 상태를 건드리지 않는다(중복 전송 방지). */
  const ocp = e.target.closest && e.target.closest('[data-ocp]');
  if(ocp){
    const no = ocp.getAttribute('data-ocp');
    const all = (LIST || []).filter(r => S(r.no) === S(no));
    const live = all.filter(r => S(r.state) !== '취소');
    const rows = live.length ? live : all;      // 전부 취소된 묶음이면 그대로 복사(되살리는 경우)
    if(!rows.length){ toast('복사할 줄이 없습니다'); return; }
    const t = ordersTsv(rows);
    if(!t){ toast('복사할 줄이 없습니다'); return; }
    const ten = rows.filter(r => r.biz).length, nine = rows.length - ten;
    navigator.clipboard.writeText(t).then(() => {
      // 한 묶음에 칸 수가 다른 줄이 섞이면 통째로 붙여넣을 때 시트가 밀린다 — 그때만 크게 알린다
      if(nine && ten) alert('복사했습니다 — 다만 9칸 ' + nine + '줄, 10칸 ' + ten + '줄이 섞여 있습니다.\n칸 수가 달라 통째로 붙여넣으면 밀립니다. 9칸 줄 먼저, 10칸 줄은 따로 넣어주세요.');
      else toast(no + ' ' + rows.length + '줄 복사 — ' + (ten ? '10칸' : '9칸') + ', 시트에 붙여넣으세요'
                 + (live.length < all.length ? ' (취소 ' + (all.length - live.length) + '줄 제외)' : ''));
    }, () => toast('복사하지 못했습니다'));
    return;
  }
  // 상태 필터 · 페이지 이동
  const fb = e.target.closest && e.target.closest('[data-ost2]');
  if(fb){ OST = fb.getAttribute('data-ost2'); OPAGE = 1; resetEdit(); syncFbtn(); ordersPaint(); return; }
  const pg = e.target.closest && e.target.closest('[data-opg]');
  if(pg && !pg.disabled){
    OPAGE = parseInt(pg.getAttribute('data-opg'), 10) || 1;
    resetEdit();
    ordersPaint();
    const t = document.getElementById('ordlist');
    if(t) window.scrollTo({top: Math.max(0, t.getBoundingClientRect().top + window.scrollY - 90), behavior:'smooth'});
    return;
  }
  // 전체 선택 체크박스
  const all = e.target.closest && e.target.closest('.ordall');
  if(all){
    document.querySelectorAll('.ordpick[data-no="' + all.getAttribute('data-no') + '"]').forEach(c => { c.checked = all.checked; });
    return;
  }
  /* 📤 당일 시트로 보내기 — 이 버튼 하나가 복사·붙여넣기·완료처리를 다 한다.
     누르는 즉시 잠가서 두 번 눌리는 일이 없게 한다(중복 발주 방지). */
  const op = e.target.closest && e.target.closest('[data-opush]');
  if(op){
    const no = op.getAttribute('data-opush');
    if(!confirm(no + ' 발주를 당일 시트로 보낼까요?\n\n보내고 나면 취소할 수 없고, 다시 보내지지도 않습니다.')) return;
    op.disabled = true; op.textContent = '보내는 중…';
    api('push', {token: ME.token, orderNo: no})
      .then(j => { toast(no + ' → 당일 시트 ' + j.col + j.row + '행에 ' + j.count + '줄'); reloadOrders(); })
      .catch(err => { alert(err.message || '보내지 못했습니다'); op.disabled = false; op.textContent = '📤 당일 시트로 보내기'; });
    return;
  }
  /* 📦 합포장 — 같은 집으로 가는 접수 줄을 한 줄로. 나머지 줄은 서버가 취소+메모로 남긴다 (2026-10-27 홍팀장) */
  const omg = e.target.closest && e.target.closest('[data-omerge]');
  if(omg){
    const no = omg.getAttribute('data-omerge');
    if(!confirm('📦 ' + no + '\n\n받는분·주소·연락처가 같은 접수 줄을 한 줄로 합칩니다 (A x 2 / B x 1).\n합쳐진 나머지 줄은 취소로 남습니다.\n\n창고가 다른 상품이면 합포장이 안 됩니다 — 확인하셨나요?')) return;
    omg.disabled = true; omg.textContent = '합치는 중…';
    api('merge', {token: ME.token, orderNo: no})
      .then(j => { toast('📦 ' + no + ' — ' + (j.lines || []).join(' · ')); reloadOrders(); })
      .catch(err => { alert(err.message || '합치지 못했습니다'); omg.disabled = false; omg.textContent = '📦 합포장'; });
    return;
  }
  /* 📤 한번에 보내기 — 묶음마다 [📤 당일 시트로 보내기]를 누른 것과 똑같이 하나씩 차례로 보낸다.
     동시에 쏘지 않는다(시트 줄이 엉키지 않게). 보낸 묶음은 서버가 완료로 잠가 업체 화면에도 🔒·발주 확인됨으로 뜬다. */
  const opa = e.target.closest && e.target.closest('[data-opushall]');
  if(opa){
    const box = document.getElementById('ordlist');
    const nos = ((box && box.__pend) || []).slice();
    if(!nos.length){ toast('보낼 발주가 없습니다'); return; }
    if(!confirm('안 보낸 발주 ' + nos.length + '묶음을 들어온 순서대로 당일 시트로 보낼까요?\n\n'
      + nos.join(', ') + '\n\n보내고 나면 취소할 수 없고, 다시 보내지지도 않습니다.')) return;
    opa.disabled = true;
    document.querySelectorAll('[data-opush]').forEach(b => { b.disabled = true; });
    (async () => {
      let ok = 0, lines = 0;
      const fail = [];
      for(let i = 0; i < nos.length; i++){
        opa.textContent = '보내는 중… ' + (i + 1) + '/' + nos.length;
        try{ const j = await api('push', {token: ME.token, orderNo: nos[i]}); ok++; lines += (j.count || 0); }
        catch(err){ fail.push(nos[i] + ' — ' + (err.message || '오류')); }
      }
      if(fail.length) alert(ok + '묶음 보냈습니다. ' + fail.length + '묶음은 못 보냈습니다:\n\n' + fail.join('\n') + '\n\n그 묶음은 카드에서 다시 보내주세요.');
      else toast(ok + '묶음 ' + lines + '줄 당일 시트로 보냈습니다');
      reloadOrders();
    })();
    return;
  }
  /* 👀 확인했습니다 — 내 이름으로 시트에 남는다. 상대가 아직 안 눌렀으면 알림은 그대로 켜져 있다. */
  const oak = e.target.closest && e.target.closest('[data-oack]');
  if(oak){
    const no = oak.getAttribute('data-oack');
    oak.disabled = true; oak.textContent = '확인 중…';
    api('ack', {token: ME.token, orderNo: no})
      .then(j => {
        if(j.masters){ MASTERS = j.masters; ACKS = j.acks || ACKS; ACKON = true; }
        NEWNOS = newSet(LIST);
        badgeOrders(unackNos(LIST).length);
        const left = ackMissing(no);
        toast(left.length ? no + ' 확인 — ' + left.map(m => nick(m.name)).join('·') + ' 팀장은 아직입니다'
                          : no + ' — 두 분 다 확인하셨습니다');
        ordersPaint();
      })
      .catch(err => { alert(err.message || '확인 처리를 하지 못했습니다'); oak.disabled = false; oak.textContent = '👀 확인했습니다'; });
    return;
  }
  /* ✏️ 선택한 줄 수정 — 체크한 줄이 그 자리에서 입력칸으로 바뀐다 */
  const oed = e.target.closest && e.target.closest('[data-oed]');
  if(oed){
    const no = oed.getAttribute('data-oed');
    const picked = Array.from(document.querySelectorAll('.ordpick[data-no="' + no + '"]:checked')).map(c => c.getAttribute('data-seq'));
    if(!picked.length){ alert('고칠 줄을 먼저 체크해 주세요.'); return; }
    EDIT_NO = no; EDIT_SEQ = picked;
    ordersPaint();
    const first = document.querySelector('.ein');
    if(first) first.focus();
    return;
  }
  const oecx = e.target.closest && e.target.closest('[data-oecx]');
  if(oecx){ EDIT_NO = ''; EDIT_SEQ = []; ordersPaint(); return; }
  const osv = e.target.closest && e.target.closest('[data-osave]');
  if(osv){
    const no = osv.getAttribute('data-osave');
    const edits = EDIT_SEQ.map(seq => {
      const g = f => { const el = document.querySelector('.ein[data-no="' + no + '"][data-seq="' + seq + '"][data-f="' + f + '"]'); return el ? S(el.value) : ''; };
      // 상품 칸은 이름은 그대로 두고 수량만 새로 조립한다
      const qs = Array.from(document.querySelectorAll('.qin[data-no="' + no + '"][data-seq="' + seq + '"]'));
      const prod = qs.length ? qs.map(q => itemText(q.getAttribute('data-name'), S(q.value))).join(' / ') : undefined;
      return {seq, prod, rcv:g('rcv'), addr:g('addr'), tel:(fmtTel(g('tel')) || S(g('tel'))), msg:g('msg')};
    });
    const badQ = edits.find(x => x.prod !== undefined && !/^(.+ x [1-9]\d*( \(뼈,머리 포함\))?( \(소분 요청( 드립니다)?\))?)( \/ .+ x [1-9]\d*( \(뼈,머리 포함\))?( \(소분 요청( 드립니다)?\))?)*$/.test(x.prod));
    if(badQ){ alert('수량은 1 이상 숫자로 넣어주세요.'); return; }
    const bad = edits.find(x => !x.rcv || !x.addr || !x.tel);
    if(bad){ alert('성함 · 주소 · 연락처는 비울 수 없습니다.'); return; }
    const badTel = edits.find(x => !fmtTel(x.tel));
    if(badTel && !confirm('연락처 "' + badTel.tel + '" 는 형식이 맞지 않아 보입니다. 그대로 저장할까요?')) return;
    osv.disabled = true; osv.textContent = '저장 중…';
    api('edit', {token: ME.token, orderNo: no, edits})
      .then(j => { EDIT_NO = ''; EDIT_SEQ = []; toast(j.count + '건 수정했습니다'); reloadOrders(); })
      .catch(err => { alert(err.message || '수정하지 못했습니다'); osv.disabled = false; osv.textContent = '💾 수정 완료'; });
    return;
  }
  // 선택한 줄만 취소 — 한 번에 여러 건 넣고 일부만 빼는 경우 (업체·마스터 공통)
  const ocn = e.target.closest && e.target.closest('[data-ocn]');
  if(ocn){
    const no = ocn.getAttribute('data-ocn');
    const picked = Array.from(document.querySelectorAll('.ordpick[data-no="' + no + '"]:checked')).map(c => c.getAttribute('data-seq'));
    if(!picked.length){ alert('취소할 줄을 먼저 체크해 주세요.'); return; }
    if(!confirm(no + ' 에서 체크하신 ' + picked.length + '건을 취소할까요?')) return;
    ocn.disabled = true;
    api('cancel', {token: ME.token, orderNo: no, seqs: picked})
      .then(j => { toast(j.count + '건 취소되었습니다'); reloadOrders(); })
      .catch(err => { alert(err.message || '취소하지 못했습니다'); ocn.disabled = false; });
    return;
  }
  // 카탈로그 카드의 [+ 발주담기]
  const ord = e.target.closest && e.target.closest('[data-ord]');
  if(ord){
    e.preventDefault();
    add(ord.getAttribute('data-ord'));
    return;
  }
  /* 🖼 카탈로그 카드의 [상세페이지 만들기] — 그 상품 하나만 들고 상세메이커로 (홍팀장 2026-09-03).
     상품 이름·상세링크만 넘긴다(단가는 안 넘긴다 — 상세페이지에 우리 공급가가 실릴 이유가 없다).
     ⚠️ 넘기는 자리는 localStorage 다. 새 창은 별개 탭이라 sessionStorage 로는 안 건너간다. */
  const mk = e.target.closest && e.target.closest('[data-mk]');
  if(mk){
    e.preventDefault();
    const nm = mk.getAttribute('data-mk'), u = mk.getAttribute('data-mku') || '';
    try{
      /* 🏷 브랜드명은 넘기지 않는다 (홍팀장 2026-09-03 — "디폴트를 빈칸으로 둬라").
         상세페이지에 찍히는 이름은 업체가 자기 쇼핑몰에 쓰는 상호지, 카탈로그 로그인 계정명이 아니다.
         미리 넣어두면 그걸 못 보고 그대로 저장하는 사고가 난다. 빈칸이면 반드시 자기가 적는다. */
      localStorage.setItem('dm_catalog_v1', JSON.stringify({
        at: Date.now(),
        pick: nm,
        items: [{ n: nm, u: u }]
      }));
    }catch(err){ /* 못 넘겨도 상세메이커는 열린다 — 예전처럼 손으로 붙여넣으면 된다 */ }
    /* 🪟 창은 **하나만** 연다 (홍팀장 2026-09-03 — "안되는데").
       한 번 눌러 상품 글까지 같이 열려고 window.open 을 두 번 불렀는데, 크롬이 두 번째를 막는다.
       (about:blank 로 재봤을 땐 둘 다 열려서 된다고 봤다 — 실제 사이트 주소에서는 막혔다.)
       → 상세메이커만 열고, 상품 글은 그 화면에서 연다. 거기서도 자동으로 한 번 시도하고
         막히면 큰 버튼이 남는다. 한 동작 늘어도 "아무것도 안 열리는 것"보다 낫다. */
    /* ⚠️ 주소에 **버전을 붙인다** (2026-09-03 실측 사고). catalog.html·order.js 는 버전 쿼리로
       갱신되는데 상세메이커는 맨 주소라, 한 번 연 사람은 브라우저 캐시의 **옛 화면**을 계속 봤다.
       고쳐 올려도 그 사람 화면만 예전 그대로였다 — 우리가 제일 자주 밟는 함정이다. */
    let mkv = '';
    try{ mkv = (String(document.title).match(/v[\d.]+/) || [''])[0]; }catch(e){}
    const maker = new URL('상세메이커_업체용.html' + (mkv ? '?' + encodeURIComponent(mkv) : ''), location.href).href;
    /* 🤖 창 하나로 끝까지 (2026-10-16 홍팀장 「상품페이지 창 띄워서 소스 니가 땡겨서 넣어주고, 기다리면 상세페이지 바로 떠 있게」).
       예전엔 상세메이커를 열고 거기서 상품 글 창을 또 열었는데, 그 두 번째 창은 사람 클릭이 아니라 크롬이 막아
       업체 화면엔 「① 상품 글 열기」 버튼이 남았다(마스터는 팝업 허용이라 자동으로 돌아 못 알아챘다).
       → 이 클릭으로 **상품 글(masterc 새 상세)** 을 바로 연다. 거기 심은 dm-bridge.js 가 #dmgo 를 보고
         소스를 읽어 창 이름(window.name)에 담은 뒤 **같은 창을 상세메이커로 넘긴다** → 상세메이커가 받아 바로 만든다.
       상세 링크가 masterc 새 상세(?p=)가 아니면 예전대로 상세메이커만 연다. */
    if(/^https:\/\/(www\.)?masterc\.kr\/board_eJGl96\?p=\d+/.test(u)){
      window.open(u + '#dmgo=' + encodeURIComponent(maker), '_blank', 'noopener');
      return;
    }
    window.open(maker, '_blank', 'noopener');
    return;
  }
});

/* 카탈로그에서 상품 담기 — 상품명을 타이핑하지 않게 만드는 것이 이 버튼의 존재 이유다. */
function add(name){
  if(!ROWS.length) ROWS = loadDraft();
  const empty = ROWS.find(r => !S(r.name) && !S(r.rcv) && !S(r.addr));
  if(empty){ empty.name = name; if(!S(empty.qty)) empty.qty = '1'; }
  else { const r = blank(); r.name = name; r.qty = '1'; ROWS.push(r); }
  saveDraft();
  toast('발주서에 담았습니다 — 🧾 발주하기에서 확인하세요');
  if(location.hash.replace(/^#/, '') === 'order') paint();
  badge();
}
// 메뉴의 발주 건수 배지 — 담아놓고 잊어버리지 않게
function badge(){
  const b = document.getElementById('ordCount');
  if(!b) return;
  // 마스터의 '대신 발주'는 카탈로그에서 담는 자리가 아니라 원문을 넣는 자리라 배지를 안 띄운다
  if(ME && ME.master){ b.style.display = 'none'; return; }
  const n = ROWS.filter(r => S(r.name)).length;
  b.textContent = n;
  b.style.display = n ? '' : 'none';
}

// 페이지를 새로 열어도 담아둔 게 있으면 메뉴 배지에 뜨게
window.addEventListener('load', () => { if(!ROWS.length) ROWS = loadDraft(); badge(); });
/* 🔴 업체 규칙·합포장 불가 목록은 **order.js 가 스스로** 받는다 (2026-09-11 아크미 사고).
   카탈로그는 저장된 로그인으로 들어오면 startCatalog() 를 order.js 가 실리기 **전에** 돌린다
   (catalog.html 이 order.js 를 맨 끝에서 싣는다). 그 순간 window.loadVRules 가 없어 `if(window.loadVRules)` 가
   조용히 건너뛰었고 → 규칙을 한 번도 안 받아 아크미 파일이 '상품명' 칸으로 읽혔다(홍팀장: "상품명에서 땡겨오잖아").
   합포장 불가(NOHAP)도 같은 자리라 새로고침한 화면에선 같이 빠져 있었다.
   새로 로그인하는 경우엔 ME 가 아직 없어 여기서 안 받고, 그땐 startCatalog 가 받는다(그때는 order.js 가 이미 있다). */
if(typeof ME !== 'undefined' && ME && ME.token){ loadVRules(); loadNoHap(); loadVAlias(); }

// _build·_check는 검증용 출구다(브라우저 없이 변환 결과를 확인할 때 쓴다). 화면 동작과 무관.
window.ORDER = {view, bind, add, orders: ordersView, ordersBind, rows: () => ROWS, _build: buildOut, _check: checkRow,
                _fromConverted: rowsFromConverted, _setRows: r => { ROWS = r; },
                _cells: rowsFromCells, _foreign: foreign, _header: headerItems, _fileRaw: fileToRaw,
                _find: findHits, _row: rowHtml, _setFind: (i, kw) => { FIND[i] = kw; },
                _alias: applyAlias, _learn: saveVAlias};
// 카탈로그 카드(catalog.html card())가 업체 전용 상품의 재고0 차단을 풀 때 쓴다 — IIFE 안이라 밖에서 안 보여서 꺼내 둠(2026-10-01 참조은수산)
window.vonlyOpen = vonlyOpen;
})();
