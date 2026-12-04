/* 首页那一张“随机一帧”
   ---------------------------------------------------------------------
   每次刷新从随笔里随机抽一条，贴在首屏插画左下角；点进去就是那一则。
   优先抽带图的；一条带图的都没有，就退到最新一条，用一小段正文代替画面。
   取不到（接口挂了 / 一条都没有）就整张卡不显示，只留下底栏那个文字入口，
   不给用户看一块空相框。
   ------------------------------------------------------------------ */
(function () {
  'use strict';

  var card = document.querySelector('[data-hero-memo]');
  var link = document.querySelector('.bhero__memo-link');
  var countEl = document.querySelector('[data-hero-count]');
  if (!card && !link) return;

  var api = (card && card.getAttribute('data-api')) ||
    'https://netlify-starter-jysx.netlify.app/.netlify/functions/comment';

  /* 同年只写 月.日，跨年才把年份带上 */
  function stamp(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    var p = function (n) { return n < 10 ? '0' + n : String(n); };
    var md = p(d.getMonth() + 1) + '.' + p(d.getDate());
    return d.getFullYear() === new Date().getFullYear()
      ? md
      : d.getFullYear() + '.' + md;
  }

  /* 正文首段压成一行，够装三四行就停 */
  function skim(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    return t.length > 62 ? t.slice(0, 62) + '…' : t;
  }

  function paint(memo) {
    if (!card) return;
    var img = card.querySelector('[data-hero-img]');
    var txt = card.querySelector('[data-hero-txt]');
    var dateEl = card.querySelector('[data-hero-date]');

    card.href = 'memos.html#m' + memo.id;
    if (dateEl) dateEl.textContent = stamp(memo.createdAt);

    /* 读书想法没有配图，但书封本身就是一张画，直接拿来做画面 */
    var cover = memo.image || ((memo.meta && memo.meta.cover) || '');
    /* 图存在 Neon 里时 image 是「?action=asset&id=xxx」，得补上函数地址 */
    if (cover && /^[?&]/.test(cover)) cover = api.replace(/\/+$/, '') + cover;

    if (cover) {
      img.src = cover;
      img.alt = (memo.meta && memo.meta.book) ? '《' + memo.meta.book + '》的封面'
                                              : '随笔 #' + memo.id + ' 的配图';
    } else {
      var t = skim(memo.body);
      if (!t) return;                 /* 既没图也没字，不摆空卡 */
      img.hidden = true;
      txt.textContent = t;
      txt.hidden = false;
    }
    card.hidden = false;
  }

  /* 一条都没有：留一张空相框。既保住版面上那个位置，点进去也知道该写点什么。 */
  function paintEmpty() {
    if (!card) return;
    var img = card.querySelector('[data-hero-img]');
    var txt = card.querySelector('[data-hero-txt]');
    var dateEl = card.querySelector('[data-hero-date]');
    img.hidden = true;
    txt.textContent = '还没有随笔。';
    txt.hidden = false;
    card.classList.add('is-empty');
    card.href = 'memos.html';
    if (dateEl) dateEl.hidden = true;   /* 空态没有日期，不摆一根孤零零的破折号 */
    card.hidden = false;
  }

  /* 接口偶尔冷启动十秒不回，一次失败就整张卡不摆太亏，再试一次 */
  function pull(left) {
    fetch(api + '?action=random&t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        var data = (res && res.data) || null;
        if (!data) return;
        if (countEl) countEl.textContent = data.total || 0;
        if (data.memo) paint(data.memo);
        else paintEmpty();
      })
      .catch(function () {
        /* 接口不可达：底栏那个链接仍然可用，不摆空框、不报错 */
        if (left > 0) setTimeout(function () { pull(left - 1); }, 900);
      });
  }
  pull(1);
})();
