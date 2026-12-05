/* =====================================================================
   Ciallo⌒★ · 随笔（碎片时间线）
   - 数据：blog_memo（Neon），接口和留言板是同一个 Function
   - 版面：左边月历 + 标签 + 搜索，右边卡片时间线
   - 不拼 HTML 字符串：全部 createElement + textContent，正文不会被当成标签
   ===================================================================== */
(function () {
  'use strict';

  var root = document.querySelector('[data-memo-page]');
  if (!root) return;

  var API = (root.getAttribute('data-api') || '').replace(/\/+$/, '');
  if (!API) return;

  var listEl = root.querySelector('[data-memo-list]');
  var tagsEl = root.querySelector('[data-memo-tags]');
  var tagCountEl = root.querySelector('[data-memo-tagcount]');
  var totalEl = document.querySelector('[data-memo-total]');
  var moreBtn = root.querySelector('[data-memo-more]');
  var searchForm = root.querySelector('[data-memo-search]');
  var searchInput = searchForm ? searchForm.querySelector('input') : null;
  var calGrid = root.querySelector('[data-cal-grid]');
  var calLabel = root.querySelector('[data-cal-label]');
  var calBack = root.querySelector('[data-cal-back]');
  var zoom = document.querySelector('[data-memo-zoom]');
  var zoomImg = zoom ? zoom.querySelector('img') : null;

  var LIMIT = 20;
  var MONTHS = ['一月', '二月', '三月', '四月', '五月', '六月',
    '七月', '八月', '九月', '十月', '十一月', '十二月'];
  var WEEKS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  var state = { tag: '', day: '', q: '', offset: 0, total: 0, month: '', busy: false };
  var days = {};                 /* 'YYYY-MM-DD' -> 条数 */
  var cal = { y: 0, m: 0 };      /* 0 起的月份 */
  var calTouched = false;        /* 用户自己翻过月份后，就不再自动跳到最新 */

  try {
    var qs = new URLSearchParams(location.search);
    state.tag = qs.get('tag') || '';
    state.day = qs.get('day') || '';
    state.q = qs.get('q') || '';
    if (searchInput) searchInput.value = state.q;
  } catch (e) { /* 老浏览器没有 URLSearchParams，就当没带参数 */ }

  var pad = function (n) { return n < 10 ? '0' + n : String(n); };

  var now = new Date();
  cal.y = now.getFullYear();
  cal.m = now.getMonth();
  var todayKey = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());

  /* ---------- 小工具 -------------------------------------------------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function fmt(iso) {
    var d = new Date(iso);
    if (!iso || isNaN(d.getTime())) {
      return { day: '--', time: '', ymd: '', month: 0, weekday: '' };
    }
    return {
      day: pad(d.getDate()),
      time: pad(d.getHours()) + ':' + pad(d.getMinutes()),
      ymd: d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()),
      month: d.getMonth() + 1,
      weekday: WEEKS[d.getDay()],
    };
  }

  /* 正文只做两件事：按空行/换行切段；裸链接变成 <a> */
  function appendInline(parent, text) {
    var parts = String(text).split(/(https?:\/\/[^\s<]+)/g);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (!p) continue;
      if (i % 2 === 1) {
        var a = el('a', null, p);
        a.href = p;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        parent.appendChild(a);
      } else {
        parent.appendChild(document.createTextNode(p));
      }
    }
  }

  function paras(body) {
    var frag = document.createDocumentFragment();
    String(body).split(/\n+/).forEach(function (line) {
      var t = line.trim();
      if (!t) return;
      var p = document.createElement('p');
      appendInline(p, t);
      frag.appendChild(p);
    });
    return frag;
  }

  function monthLabel(key) {
    var parts = String(key).split('-');
    return el('h2', 'bmemos__month', parts[0] + ' 年 ' + Number(parts[1]) + ' 月');
  }

  /* 书名里常带着书店的推广语（「（罗翔推荐）」「【中国诺奖得主代表作】」），
     放在出处里只会显得吵，统一削掉；已经自带书名号的就不再套一层。 */
  function cleanTitle(t) {
    return String(t || '')
      .replace(/[（(][^（）()]*[）)]\s*$/g, '')
      .replace(/【[^】]*】/g, '')
      .trim();
  }

  /* 原文摘录先露面一小段，够判断「这条值不值得点开」就行；
     数字算的是含省略号一共 36 个字符，不是再加一个省略号 */
  var QUOTE_MAX = 36;
  function clipQuote(text) {
    var arr = Array.from(String(text));
    if (arr.length <= QUOTE_MAX) return { short: String(text), cut: false };
    return { short: arr.slice(0, QUOTE_MAX - 1).join('') + '…', cut: true };
  }

  /* 一条微信读书的随笔，长这样：
       书封 │ 《都柏林人》 [爱尔兰]詹姆斯·乔伊斯 · 一小朵云
            │ “他认为，忧郁是他气质的主调……”
     书封、书籍信息、原文三样合成一个模块；原文超过 36 字只露前半截，
     点「展开」或者从首页那一帧跳进来（#m12）时再摊开全部。 */
  function bookBlock(m) {
    var meta = m.meta || {};
    if (!meta.book) return null;

    var wrap = el('div', 'bmemo__book');
    var name = cleanTitle(meta.book) || meta.book;
    var label = /^《/.test(name) ? name : '《' + name + '》';

    /* 书封：点一下去微信读书那本书的页面 */
    var cov = el(meta.link ? 'a' : 'div', 'bmemo__cov');
    if (meta.link) {
      cov.href = meta.link;
      cov.target = '_blank';
      cov.rel = 'noopener';
    }
    if (meta.cover) {
      var img = document.createElement('img');
      img.src = meta.cover;
      img.alt = label + '的封面';
      img.loading = 'lazy';
      img.decoding = 'async';
      cov.appendChild(img);
    } else {
      cov.appendChild(el('span', 'bmemo__cov-fb', Array.from(name)[0] || '书'));
    }
    wrap.appendChild(cov);

    var main = el('div', 'bmemo__bmain');

    var line = el('p', 'bmemo__bline');
    if (meta.link) {
      var a = el('a', 'bmemo__btitle', label);
      a.href = meta.link;
      a.target = '_blank';
      a.rel = 'noopener';
      line.appendChild(a);
    } else {
      line.appendChild(el('span', 'bmemo__btitle', label));
    }
    if (meta.author) {
      line.appendChild(el('span', 'bmemo__bauthor',
        String(meta.author).replace(/\s*[(（].*$/, '')));
    }
    if (meta.kind === 'review') {
      line.appendChild(el('span', 'bmemo__bkind', '整本书评'));
    } else if (meta.chapter && meta.chapter !== '正文') {
      /* 微信读书给整本点评的章节名常是「正文」，这种没有信息量的就不写 */
      line.appendChild(el('span', 'bmemo__bkind', String(meta.chapter)));
    }
    main.appendChild(line);

    var raw = String(meta.abstract || '').replace(/\s+/g, ' ').trim();
    if (raw) {
      var q = el('blockquote', 'bmemo__quote');
      var c = clipQuote(raw);
      var t = el('span', 'bmemo__qtext', c.short);
      t._full = raw;
      t._short = c.short;
      q.appendChild(t);
      if (c.cut) {
        var more = el('button', 'bmemo__qmore', '展开全文');
        more.type = 'button';
        more.setAttribute('data-quote-more', '');
        q.appendChild(more);
      }
      main.appendChild(q);
    } else {
      /* 整本书评常常没有摘录，只有一行书名的模块会头重脚轻，让它居中坐稳 */
      wrap.className += ' is-plain';
    }

    wrap.appendChild(main);
    return wrap;
  }

  function toggleQuote(btn) {
    var q = btn.closest('.bmemo__quote');
    if (!q) return;
    var t = q.querySelector('.bmemo__qtext');
    if (!t) return;
    var open = q.classList.toggle('is-open');
    t.textContent = open ? t._full : t._short;
    btn.textContent = open ? '收起' : '展开全文';
  }

  /* ---------- 单条 ---------------------------------------------------- */
  function item(m, cont) {
    var d = fmt(m.createdAt);
    var art = el('article', 'bmemo');
    art.id = 'm' + m.id;

    if (cont) art.classList.add('is-cont');   /* 同一天的第二条起，不再重复日期 */

    var head = el('div', 'bmemo__head');
    head.appendChild(el('span', 'bmemo__stamp', d.day));

    var when = el('span', 'bmemo__when');
    when.appendChild(el('b', null, MONTHS[(d.month || 1) - 1] + ' · ' + d.weekday));
    when.appendChild(el('span', null, d.time));
    head.appendChild(when);

    if (m.source === 'weread') head.appendChild(el('span', 'bmemo__src', '微信读书'));
    head.appendChild(el('span', 'bmemo__id', '#' + m.id));
    art.appendChild(head);

    if (m.body) {
      var text = el('div', 'bmemo__text');
      text.appendChild(paras(m.body));
      art.appendChild(text);
    }

    /* 你写的话在前，它摘自哪一段在后 —— 先读想法，再看原文，
       书封与书目信息这会儿是这条随笔的落款，不是它的标题。 */
    var book = bookBlock(m);
    if (book) art.appendChild(book);

    if (m.image) {
      var fig = el('figure', 'bmemo__fig');
      var img = document.createElement('img');
      img.src = /^[?&]/.test(m.image) ? API + m.image : m.image;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      fig.appendChild(img);
      art.appendChild(fig);
    }

    var foot = el('div', 'bmemo__foot');
    var tags = m.source === 'manual' ? (m.tags || []) : [];
    tags.forEach(function (t) {
      var a = el('a', 'bmemo__tag', '#' + t);
      a.href = '?tag=' + encodeURIComponent(t);
      a.setAttribute('data-tag', t);
      foot.appendChild(a);
    });
    if (foot.childNodes.length) art.appendChild(foot);

    return art;
  }

  /* ---------- 标签 ---------------------------------------------------- */
  function renderTags(tags, allCount) {
    if (!tagsEl) return;
    tagsEl.innerHTML = '';

    var all = el('button', state.tag ? '' : 'is-on', '全部');
    all.type = 'button';
    all.setAttribute('data-tag', '');
    if (typeof allCount === 'number') all.appendChild(el('em', null, String(allCount)));
    var li = document.createElement('li');
    li.appendChild(all);
    tagsEl.appendChild(li);

    (tags || []).forEach(function (t) {
      var b = el('button', null, '#' + t.tag);
      b.type = 'button';
      b.className = state.tag === t.tag ? 'is-on' : '';
      b.setAttribute('data-tag', t.tag);
      b.appendChild(el('em', null, String(t.n)));
      var row = document.createElement('li');
      row.appendChild(b);
      tagsEl.appendChild(row);
    });

    if (tagCountEl) tagCountEl.textContent = (tags || []).length ? tags.length + ' 个' : '';
  }

  function paintTotal(n) {
    if (totalEl) totalEl.textContent = String(n);
  }

  function markTag(tag) {
    if (!tagsEl) return;
    var btns = tagsEl.querySelectorAll('[data-tag]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('is-on', btns[i].getAttribute('data-tag') === tag);
    }
  }

  /* ---------- 月历 ---------------------------------------------------- */
  function renderCal() {
    if (!calGrid) return;
    calGrid.innerHTML = '';
    if (calLabel) calLabel.textContent = cal.y + ' 年 ' + (cal.m + 1) + ' 月';

    var first = new Date(cal.y, cal.m, 1);
    var lead = (first.getDay() + 6) % 7;          /* 周一开头 */
    var dim = new Date(cal.y, cal.m + 1, 0).getDate();

    for (var i = 0; i < lead; i++) {
      var blank = el('span', 'bmcal__day is-empty');
      calGrid.appendChild(blank);
    }

    for (var d = 1; d <= dim; d++) {
      var key = cal.y + '-' + pad(cal.m + 1) + '-' + pad(d);
      var b = el('button', 'bmcal__day', String(d));
      b.type = 'button';
      b.setAttribute('data-day', key);
      b.setAttribute('aria-label', cal.y + ' 年 ' + (cal.m + 1) + ' 月 ' + d + ' 日');
      if (days[key]) {
        b.className += ' has';
        b.setAttribute('title', days[key] + ' 则');
      }
      if (key === state.day) b.className += ' is-on';
      if (key === todayKey) b.className += ' is-today';
      calGrid.appendChild(b);
    }

    if (calBack) calBack.hidden = !state.day;
  }

  function loadDays() {
    fetch(API + '?action=memo_days', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res || res.errno !== 0) return;
        days = {};
        ((res.data && res.data.days) || []).forEach(function (x) { days[x.d] = x.n; });
        renderCal();
      })
      .catch(function () { /* 没有日历也能看列表，静默失败 */ });
  }

  /* ---------- 取数据 -------------------------------------------------- */
  function load(more) {
    if (state.busy) return;
    state.busy = true;
    if (moreBtn) moreBtn.disabled = true;

    if (!more) {
      state.offset = 0;
      state.month = '';
      listEl.innerHTML = '';
      listEl.appendChild(el('p', 'bmemos__hint', '正在取随笔…'));
    }

    var url = API + '?action=memos&limit=' + LIMIT + '&offset=' + state.offset +
      (state.tag ? '&tag=' + encodeURIComponent(state.tag) : '') +
      (state.day ? '&day=' + encodeURIComponent(state.day) : '') +
      (state.q ? '&q=' + encodeURIComponent(state.q) : '');

    fetch(url, { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res || res.errno !== 0) throw new Error((res && res.errmsg) || '接口出错');
        var data = res.data || {};

        if (!more) listEl.innerHTML = '';
        paintTotal(data.total);
        renderTags(data.tags, typeof data.allTotal === 'number' ? data.allTotal : data.total);
        markTag(state.tag);

        if (!data.items || !data.items.length) {
          if (!more) {
            listEl.appendChild(el('p', 'bmemos__empty',
              (state.tag || state.day || state.q) ? '这一条件下还没有随笔。' : '还没有随笔。'));
          }
          if (moreBtn) moreBtn.hidden = true;
          return;
        }

        /* 同一天连着几条时只在第一条上写日期，省得一天三张卡都印着同一个「26」 */
        var lastYmd = more ? (state.lastYmd || '') : '';
        data.items.forEach(function (m) {
          var key = String(m.createdAt).slice(0, 7);
          if (key !== state.month) {
            state.month = key;
            listEl.appendChild(monthLabel(key));
            lastYmd = '';
          }
          var ymd = fmt(m.createdAt).ymd;
          listEl.appendChild(item(m, ymd && ymd === lastYmd));
          lastYmd = ymd;
        });
        state.lastYmd = lastYmd;

        /* 第一次进来停在最新一则所在的月份，不用手动往回翻 */
        if (!more && !calTouched && !state.day && data.items.length) {
          var latest = new Date(data.items[0].createdAt);
          if (!isNaN(latest.getTime())) {
            cal.y = latest.getFullYear();
            cal.m = latest.getMonth();
            renderCal();
          }
        }

        state.offset += data.items.length;
        if (moreBtn) {
          moreBtn.hidden = state.offset >= data.total;
          moreBtn.disabled = false;
        }
      })
      .catch(function (e) {
        if (!more) {
          listEl.innerHTML = '';
          listEl.appendChild(el('p', 'bmemos__empty', '取不到随笔：' + e.message));
        }
      })
      .then(function () {
        state.busy = false;
        if (moreBtn) moreBtn.disabled = false;
        /* 放在 busy 归位之后再找锚点：翻页那一步要能真的发出去 */
        if (!more) focusHash();
      });
    return true;
  }

  /* 从首页那一帧或发布页跳过来时带 #m12：列表是异步画的，浏览器找不到锚点，
     这里自己滚过去，并给那一则描个边，跟脚注牵引一个语言。
     目标不在第一页时就继续翻，最多翻三页（60 条），翻不到就算了。 */
  var hashDone = false;
  function focusHash() {
    if (hashDone) return;
    hashDone = true;
    var h = String(location.hash || '').replace('#', '');
    /* 链接有时写成 #12 有时写成 #m12，两种都认 */
    if (!/^m?\d+$/.test(h)) return;
    if (h.charAt(0) !== 'm') h = 'm' + h;

    var tries = 0;
    function seek() {
      var node = document.getElementById(h);
      if (node) return reveal(node);
      if (tries++ >= 3) return;
      if (!moreBtn || moreBtn.hidden) return;
      Promise.resolve(load(true)).then(function () {
        setTimeout(seek, 60);
      });
    }
    seek();
  }

  function reveal(node) {
    /* 从首页那一帧点进来，就是想看这一条的全文：原文先摊开 */
    var btn = node.querySelector('[data-quote-more]');
    if (btn) toggleQuote(btn);
    node.classList.add('is-flash');
    var top = node.getBoundingClientRect().top + window.pageYOffset - 124;
    try {
      window.scrollTo({ top: top, behavior: 'smooth' });
    } catch (e) {
      window.scrollTo(0, top);
    }
    setTimeout(function () { node.classList.remove('is-flash'); }, 2200);
  }

  /* ---------- 筛选 ---------------------------------------------------- */
  function syncUrl() {
    try {
      var p = [];
      if (state.tag) p.push('tag=' + encodeURIComponent(state.tag));
      if (state.day) p.push('day=' + encodeURIComponent(state.day));
      if (state.q) p.push('q=' + encodeURIComponent(state.q));
      history.replaceState(null, '', location.pathname + (p.length ? '?' + p.join('&') : ''));
    } catch (e) { /* file:// 下会报错，忽略 */ }
  }

  function apply(next) {
    if (next.tag !== undefined) state.tag = next.tag || '';
    if (next.day !== undefined) state.day = next.day || '';
    if (next.q !== undefined) state.q = next.q || '';
    markTag(state.tag);
    renderCal();
    syncUrl();
    load(false);
  }

  if (tagsEl) {
    tagsEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-tag]');
      if (!b) return;
      apply({ tag: b.getAttribute('data-tag') });
    });
  }

  if (listEl) {
    listEl.addEventListener('click', function (e) {
      var more = e.target.closest('[data-quote-more]');
      if (more) {
        e.preventDefault();
        toggleQuote(more);
        return;
      }
      var img = e.target.closest('.bmemo__fig img');
      if (img) {
        e.preventDefault();
        openZoom(img.src);
        return;
      }
      var tag = e.target.closest('[data-tag]');
      if (tag) {
        e.preventDefault();
        apply({ tag: tag.getAttribute('data-tag') });
      }
    });
  }

  if (calGrid) {
    calGrid.addEventListener('click', function (e) {
      var b = e.target.closest('[data-day]');
      if (!b) return;
      var key = b.getAttribute('data-day');
      apply({ day: state.day === key ? '' : key });
    });
  }

  var prevBtn = root.querySelector('[data-cal-prev]');
  var nextBtn = root.querySelector('[data-cal-next]');
  function shiftMonth(delta) {
    calTouched = true;
    var m = cal.m + delta;
    var y = cal.y;
    while (m < 0) { m += 12; y -= 1; }
    while (m > 11) { m -= 12; y += 1; }
    cal.y = y;
    cal.m = m;
    renderCal();
  }
  if (prevBtn) prevBtn.addEventListener('click', function () { shiftMonth(-1); });
  if (nextBtn) nextBtn.addEventListener('click', function () { shiftMonth(1); });

  if (calBack) {
    calBack.addEventListener('click', function () { apply({ day: '' }); });
  }

  if (searchForm) {
    searchForm.addEventListener('submit', function (e) {
      e.preventDefault();
      apply({ q: searchInput ? searchInput.value.trim() : '' });
    });
    var timer = 0;
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        clearTimeout(timer);
        timer = setTimeout(function () {
          apply({ q: searchInput.value.trim() });
        }, 320);
      });
    }
  }

  if (moreBtn) moreBtn.addEventListener('click', function () { load(true); });

  /* ---------- 看图 ---------------------------------------------------- */
  function openZoom(src) {
    if (!zoom || !zoomImg || !src) return;
    zoomImg.src = src;
    zoom.hidden = false;
    document.documentElement.style.overflow = 'hidden';
  }

  function closeZoom() {
    if (!zoom || zoom.hidden) return;
    zoom.hidden = true;
    zoomImg.removeAttribute('src');
    document.documentElement.style.overflow = '';
  }

  if (zoom) zoom.addEventListener('click', closeZoom);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeZoom();
  });

  renderCal();
  loadDays();
  load(false);
})();
