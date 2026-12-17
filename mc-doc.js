/* 📄 상세 본문·사진 모으기 (2026-12-17 홍팀장 「모아」)
 * ─────────────────────────────────────────────────────────────────────────
 * masterc 상세는 로그인이 있어야 열린다 → 로그인된 masterc.kr 페이지 위에서 본문 글과 사진 주소를 읽어 우리 서버(product_docs)에 모은다.
 *   ① 서버에 «상세가 없거나 바뀐 상품» 을 묻고(mcdocneed) ② 그 상품만 a=doc 로 읽어 ③ 20개씩 보낸다(mcdoc).
 * mc-spec.js 가 스펙을 보낸 뒤 이어서 부른다(기다리지 않는다). masterc 는 읽기만 한다.
 * 🔴 로그인이 풀린 응답은 «상세 없음» 으로 보내지 않고 거기서 멈춘다.
 */
(function () {
  if (window.MCDOC) return;
  var BLOCK = /^(P|DIV|LI|UL|OL|TR|TABLE|CENTER|H[1-6]|HR|BR|SECTION|ARTICLE|BLOCKQUOTE)$/;
  function blocks(html) {
    var doc = new DOMParser().parseFromString(String(html || ''), 'text/html');   // 사진은 안 내려받는다
    var out = [], buf = '';
    function flush() { var t = buf.replace(/[​﻿]/g, '').replace(/\s+/g, ' ').trim(); if (t) out.push({ t: t }); buf = ''; }
    (function walk(node) {
      for (var c = node.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) { buf += c.nodeValue; continue; }
        if (c.nodeType !== 1 || /^(SCRIPT|STYLE|NOSCRIPT|IFRAME)$/.test(c.tagName)) continue;
        if (c.tagName === 'IMG') {
          flush();
          try { var u = new URL(c.getAttribute('src') || '', 'https://masterc.kr/'); if (u.protocol === 'https:') out.push({ i: u.href }); } catch (e) {}
          continue;
        }
        var b = BLOCK.test(c.tagName);
        if (b) flush();
        walk(c);
        if (b) flush();
      }
    })(doc.body);
    flush();
    return out;
  }
  var busy = false;
  async function post(API, body) {
    return (await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: AbortSignal.timeout(45000) })).json();
  }
  async function run(API, KEY, limit) {
    if (busy) return { busy: true };
    busy = true;
    try {
      var nj = await post(API, { action: 'mcdocneed', key: KEY, limit: limit || 60 });
      if (!nj || !nj.ok) throw new Error((nj && nj.error) || '상세 목록을 못 받았습니다');
      var need = nj.need || [], r = { need: need.length, total: nj.total, all: nj.all, saved: 0, same: 0, miss: 0, rejected: [], fail: [] }, i = 0, q = [], stop = '';
      async function send(force) {
        while (q.length >= 20 || (force && q.length)) {
          var part = q.splice(0, 20), sj = await post(API, { action: 'mcdoc', key: KEY, docs: part });
          if (!sj || !sj.ok) throw new Error((sj && sj.error) || '상세 저장 실패');
          r.saved += sj.saved; r.same += sj.same; r.miss += sj.miss; r.rejected = r.rejected.concat(sj.rejected || []);
        }
      }
      async function lane() {
        while (i < need.length && !stop) {
          var it = need[i++];
          try {
            var j = await (await fetch('/xd/api.php?mid=board_eJGl96&a=doc&srl=' + encodeURIComponent(it.srl), { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(20000) })).json();
            if (j && j.login === false) { stop = 'masterc 로그인이 풀려 있습니다'; return; }
            if (!j || !j.ok || !j.doc) { r.fail.push(it.n); continue; }
            q.push({ srl: it.srl, n: it.n, ver: it.ver, u: j.doc.u, blocks: blocks(j.doc.html) });
          } catch (e) { r.fail.push(it.n); continue; }
          if (q.length >= 20) await send(false);
        }
      }
      await Promise.all([lane(), lane(), lane()]);
      await send(true);
      if (stop) throw new Error(stop);
      return r;
    } finally { busy = false; }
  }
  window.MCDOC = { run: run, blocks: blocks };
})();
