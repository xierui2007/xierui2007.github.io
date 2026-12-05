/* 首页那一张“随机一帧”
   ---------------------------------------------------------------------
   每次刷新从随笔里随机抽一条，贴在首屏插画左下角；点进去就是那一则。
   这是全站唯一通往随笔页的入口（导航、页脚、底栏的文字入口都已撤掉），
   所以接口偶尔冷启动时多试一两次，别让入口凭空消失。
   抽到的是书封就显示书封，是配图就显示配图，都没有就用一小段正文代替。
   取不到（接口挂了 / 一条都没有）就整张卡不显示，不给用户看一块空相框。
   ------------------------------------------------------------------ */
(function () {
  'use strict';

  var card = document.querySelector('[data-hero-memo]');
  if (!card) return;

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

  /* 没有配图时用一小段正文顶替画面：相片只有巴掌大，二十来字刚好三四行 */
  function skim(text) {
    var t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    return t.length > 18 ? t.slice(0, 18) + '…' : t;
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
        if (data.memo) paint(data.memo);
        else paintEmpty();
      })
      .catch(function () {
        /* 接口不可达：多试两次，冷启动结束后通常就回来了 */
        if (left > 0) setTimeout(function () { pull(left - 1); }, 900);
      });
  }
  pull(2);
})();
