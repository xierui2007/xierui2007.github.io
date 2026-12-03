/* =====================================================================
   b.js —— 只做一件事：把滚动进度写进书脊
   桌面端是左侧那根 3px 竖条，手机端是页头下方那根 3px 横条。
   ===================================================================== */
(function () {
  var bars = [
    document.querySelector('.spine__bar i'),
    document.querySelector('.bprogress i')
  ].filter(Boolean);
  if (!bars.length) return;

  var ticking = false;

  function paint() {
    ticking = false;
    var doc = document.documentElement;
    var max = doc.scrollHeight - window.innerHeight;
    var p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    var pct = (p * 100).toFixed(2) + '%';
    bars.forEach(function (b) {
      if (b.parentNode.classList.contains('bprogress')) b.style.width = pct;
      else b.style.height = pct;
    });
  }

  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(paint);
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  paint();
})();

/* =====================================================================
   目次 & 首字下沉
   —— 目次完全从正文 h2 生成，改文章不用同时改两份目录。
   ===================================================================== */
(function () {
  var prose = document.querySelector('.bprose');
  if (!prose) return;

  /* 首段下沉一个字（段落太短就不沉，免得撑破版面） */
  var firstP = prose.querySelector('p');
  var head = firstP ? firstP.textContent.trim() : '';
  var isPoem = firstP && firstP.querySelector('br');     /* 分行诗不要下沉 */
  if (firstP && !isPoem && head.length > 60 && !/^(作者|原文|来源|注|编者|翻译)/.test(head)) {
    firstP.classList.add('is-lede');
  }

  var list = document.querySelector('.btoc ol');
  if (!list) return;

  var heads = [].slice.call(prose.querySelectorAll('h2'));
  var box = document.querySelector('.btoc');
  if (heads.length < 2) { if (box) box.remove(); return; }

  var links = [];
  heads.forEach(function (h, i) {
    if (!h.id) h.id = 'sec-' + (i + 1);
    var li = document.createElement('li');
    var a = document.createElement('a');
    var em = document.createElement('em');
    var tx = document.createElement('span');
    em.textContent = ('0' + (i + 1)).slice(-2);
    tx.textContent = h.textContent.trim();
    a.href = '#' + h.id;
    a.appendChild(em);
    a.appendChild(tx);
    li.appendChild(a);
    list.appendChild(li);
    links.push(a);
  });

  if (!('IntersectionObserver' in window)) return;

  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (!e.isIntersecting) return;
      var i = heads.indexOf(e.target);
      links.forEach(function (a, j) { a.classList.toggle('is-on', j === i); });
    });
  }, { rootMargin: '-20% 0px -68% 0px' });

  heads.forEach(function (h) { io.observe(h); });
})();

/* =====================================================================
   兜底：首屏逐行揭示是「从隐藏到显示」的动画，
   万一动画因为任何原因没跑完（后台标签页、被插件拦、无头截图），
   900ms 后强制落到最终状态，不让文字留在画面外。
   ===================================================================== */
window.setTimeout(function () {
  document.documentElement.classList.add('is-revealed');
}, 900);
