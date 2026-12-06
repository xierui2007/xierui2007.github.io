/* =====================================================================
   期号 / 款识：首页上所有「年 + 季 + 数字」都从这里长出来
   ---------------------------------------------------------------------
   1. 刊头那行「丙午年冬 · 第四帖」
      干支年、季节 取「目录里日期最新的那一篇」，
      帖数 取「目录里的条目总数」。
      —— 于是这三个数永远不会跟文章和目录打架。
   2. 书脊的 NO. 和相片上的印章 NO. 跟帖数同源。
   3. 首屏右上那行竖排的「款」，跟的是**今天**，不跟文章：
      今年是什么年、什么季，就写什么。跨年不用改代码。

   口径：年份按立春算（1 月与 2 月 4 日之前还算上一年），
   这样「冬」就是完整的一个冬天，不会被公历 1 月 1 日切成两半。
   季节：春 3—5 / 夏 6—8 / 秋 9—11 / 冬 12—2。
   ===================================================================== */
(function () {
  var GAN = '甲乙丙丁戊己庚辛壬癸';
  var ZHI = '子丑寅卯辰巳午未申酉戌亥';
  var NUM = '〇一二三四五六七八九';

  function ganzhiYear(d) {
    var y = d.getFullYear();
    // 立春前算上一年
    if (d.getMonth() === 0 || (d.getMonth() === 1 && d.getDate() < 4)) y -= 1;
    var i = (y - 4) % 60;
    if (i < 0) i += 60;
    return GAN.charAt(i % 10) + ZHI.charAt(i % 12);
  }

  function season(d) {
    var m = d.getMonth() + 1;
    if (m >= 3 && m <= 5) return '春';
    if (m >= 6 && m <= 8) return '夏';
    if (m >= 9 && m <= 11) return '秋';
    return '冬';
  }

  /* 中文数字，够 1—99 用 */
  function cn(n) {
    if (n < 10) return NUM.charAt(n);
    if (n === 10) return '十';
    if (n < 20) return '十' + NUM.charAt(n - 10);
    var t = Math.floor(n / 10), o = n % 10;
    return NUM.charAt(t) + '十' + (o ? NUM.charAt(o) : '');
  }

  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function fill(sel, value) {
    var list = document.querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) list[i].textContent = value;
  }

  /* ---------- 款：跟今天走 ---------- */
  var now = new Date();
  var mark = ganzhiYear(now) + '年' + season(now);
  fill('[data-today-mark]', mark);

  var hero = document.querySelector('.bhero');
  if (hero) hero.style.setProperty('--issue-mark', '"' + mark + '"');

  /* ---------- 期号：跟目录走 ---------- */
  var entries = document.querySelectorAll('.entry');
  if (!entries.length) return;

  var dates = [];
  for (var i = 0; i < entries.length; i++) {
    var meta = entries[i].querySelector('.entry__meta');
    var m = meta && /(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/.exec(meta.textContent);
    if (m) dates.push(new Date(+m[1], +m[2] - 1, +m[3]));
  }
  if (!dates.length) return;

  dates.sort(function (a, b) { return b - a; });
  var newest = dates[0];
  var oldest = dates[dates.length - 1];
  var total = entries.length;

  fill('[data-issue-eyebrow]',
       ganzhiYear(newest) + '年' + season(newest) + ' · 第' + cn(total) + '帖');
  fill('[data-issue-stamp]', 'NO.' + pad2(total));
  fill('[data-issue-spine]', pad2(total));
  fill('[data-issue-range]',
       total + ' 帖 · ' + oldest.getFullYear() + '—' + newest.getFullYear());
})();
