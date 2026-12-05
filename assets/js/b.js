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
   注释牵引
   1) 正文里的 [n] 原本指向 href="#注释"，可那个标题压根没有 id，
      所以点了没反应 —— 这里按序号改绑到第 n 条注释。
   2) 页头是 fixed 的，锚点跳转会把目标顶进报头里，改成带偏移的滚动。
   3) 跳过去之后高亮一下：从注释回正文时高亮那个 [n]，反之高亮整条注释。
   ===================================================================== */
(function () {
  var prose = document.querySelector('.bprose');
  if (!prose) return;

  var head = document.querySelector('.bhead');
  function offset() { return (head ? head.offsetHeight : 0) + 32; }

  function flash(el) {
    if (!el) return;
    el.classList.remove('is-flash');
    void el.offsetWidth;                 /* 强制重排，让动画能重复触发 */
    el.classList.add('is-flash');
    window.setTimeout(function () { el.classList.remove('is-flash'); }, 1900);
  }

  /* 注释区的标题：文章里是 <h2>注释</h2>，关于页是 <p class="note">注释</p> */
  var noteHead = null;
  [].slice.call(prose.querySelectorAll('h2, .note')).forEach(function (h) {
    if (!noteHead && h.textContent.replace(/\s/g, '') === '注释') noteHead = h;
  });

  var items = [];
  if (noteHead) {
    if (!noteHead.id) noteHead.id = '注释';
    var sib = noteHead.nextElementSibling;
    while (sib && sib.tagName !== 'OL' && sib.tagName !== 'UL' && sib.tagName !== 'H2') {
      sib = sib.nextElementSibling;
    }
    if (sib && (sib.tagName === 'OL' || sib.tagName === 'UL')) {
      items = [].slice.call(sib.children);
    }
  }

  items.forEach(function (li, i) {
    if (!li.id) li.id = 'fn-' + (i + 1);
    li.classList.add('fn-item');
  });

  /* 正文 [1] → 第 1 条注释 */
  [].slice.call(prose.querySelectorAll('sup')).forEach(function (sup) {
    var a = sup.querySelector('a[href^="#"]');
    if (!a) return;
    var m = (a.textContent || '').match(/\[(\d+)\]/);
    if (!m) return;
    var li = items[parseInt(m[1], 10) - 1];
    if (!li) return;
    a.setAttribute('href', '#' + li.id);
    sup.classList.add('fn-ref');
    sup.setAttribute('title', '跳到第 ' + m[1] + ' 条注释');
  });

  /* 从注释里的「↑」回正文时，真正该闪的是正文中那个 [n] */
  function resolve(hash) {
    var id;
    try { id = decodeURIComponent(String(hash).replace(/^#/, '')); } catch (e) { id = String(hash).slice(1); }
    if (!id) return null;
    var el = document.getElementById(id);
    if (!el) return null;
    var sup = el.closest ? el.closest('sup') : null;
    return { el: el, flash: sup || el };
  }

  function go(hash, instant) {
    var t = resolve(hash);
    if (!t) return false;
    var top = t.el.getBoundingClientRect().top + window.pageYOffset - offset();
    if (top < 0) top = 0;
    window.scrollTo({ top: top, behavior: instant ? 'auto' : 'smooth' });
    flash(t.flash);
    try { history.replaceState(null, '', hash); } catch (e) {}
    return true;
  }

  prose.addEventListener('click', function (e) {
    var a = e.target.closest ? e.target.closest('a[href^="#"]') : null;
    if (!a) return;
    var href = a.getAttribute('href');
    if (!href || href === '#') return;
    if (go(href, false)) e.preventDefault();
  });

  /* 别人直接带着 #注释 之类的链接进来，也要让开页头 */
  if (location.hash) {
    window.setTimeout(function () { go(location.hash, true); }, 300);
  }
})();

/* =====================================================================
   兜底：首屏逐行揭示是「从隐藏到显示」的动画，
   万一动画因为任何原因没跑完（后台标签页、被插件拦、无头截图），
   900ms 后强制落到最终状态，不让文字留在画面外。
   ===================================================================== */
window.setTimeout(function () {
  document.documentElement.classList.add('is-revealed');
}, 900);

/* =====================================================================
   手机端横滑提示：首屏那排相片是横着划的，右边只露出下一张的一角，
   很多人想不到要去划。补一支手画的箭头，划出去一段（或者已经划到头）
   就自己让开，不挡相片。
   ===================================================================== */
(function () {
  var wall = document.querySelector('.bwall');
  var peek = document.querySelector('.bwall__peek');
  if (!wall || !peek) return;

  function check() {
    var rest = wall.scrollWidth - wall.clientWidth - wall.scrollLeft;
    if (wall.scrollLeft > 24 || rest <= 8) peek.classList.add('is-gone');
  }

  wall.addEventListener('scroll', check, { passive: true });
  window.addEventListener('resize', check);
  check();
})();
