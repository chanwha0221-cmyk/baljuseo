/* 🛒 식봄 다리 자동 주입 (2026-12-21 홍팀장 「송장 입력이랑 재고 없는거 버튼 하나로」).
   식봄마진.html(github.io)이 «sikbomgo» 이름으로 연 창에만 sikbom-bridge.js(라이브)를 꽂는다.
   평소에 여는 식봄·그룹웨어 화면에는 아무것도 하지 않는다. 꽂는 방식은 ipg-inject.js 와 같다(fetch + textContent, world MAIN). */
(function () {
  if (window.name !== 'sikbomgo' || !window.opener) return;
  fetch('https://chanwha0221-cmyk.github.io/baljuseo/sikbom-bridge.js?r=' + Date.now(), { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
    .then(function (code) {
      var s = document.createElement('script');
      s.id = 'sikb-auto';
      s.textContent = code;
      (document.head || document.documentElement).appendChild(s);
    })
    .catch(function (e) { console.warn('[식봄 다리] 못 불러옴', e); });
})();
