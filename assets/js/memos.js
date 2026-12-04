/* =====================================================================
   Ciallo⌒★ · 随笔（碎片时间线）
   - 数据：blog_memo（Neon），接口和留言板是同一个 Function
   - 页面里放 <div data-memo-page data-api="...">，本脚本自动接管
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
  var totalEl = document.querySelector('[data-memo-total]');
  var moreBtn = root.querySelector('[data-memo-more]');
  var zoom = document.querySelector('[data-memo-zoom]');
  var zoomImg = zoom ? zoom.querySelector('img') : null;

  var LIMIT = 20;
  var state = {
    tag: '',
    offset: 0,
    total: 0,
    month: '',
    busy: false,
  };

  try {
    state.tag = new URLSearchParams(location.search).get('tag') || '';
  } catch (e) { state.tag = ''; }

  /* ---------- 小工具 -------------------------------------------------- */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  var pad = function (n) { return n < 10 ? '0' + n : String(n); };

  function fmt(iso) {
    var d = new Date(iso);
    if (!iso || isNaN(d.getTime())) return { day: '--', time: '', year: '', month: 0 };
    return {
      day: pad(d.getDate()),
      time: pad(d.getHours()) + ':' + pad(d.getMinutes()),
      year: d.getFullYear(),
      month: d.getMonth() + 1,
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

  /* ---------- 单条 ---------------------------------------------------- */
  function item(m) {
    var d = fmt(m.createdAt);
    var art = el('article', 'bmemo');
    art.id = 'm' + m.id;

    var side = el('div', 'bmemo__side');
    side.appendChild(el('b', null, d.day));
    side.appendChild(el('span', null, d.time));

    var main = el('div', 'bmemo__main');

    if (m.body) {
      var text = el('div', 'bmemo__text');
      text.appendChild(paras(m.body));
      main.appendChild(text);
    }

    if (m.image) {
      var fig = el('figure', 'bmemo__fig');
      var img = document.createElement('img');
      img.src = m.image;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      fig.appendChild(img);
      main.appendChild(fig);
    }

    var foot = el('div', 'bmemo__foot');
    (m.tags || []).forEach(function (t) {
      var a = el('a', 'bmemo__tag', '#' + t);
      a.href = '?tag=' + encodeURIComponent(t);
      a.setAttribute('data-tag', t);
      foot.appendChild(a);
    });
    foot.appendChild(el('span', 'bmemo__id', '#' + m.id));
    main.appendChild(foot);

    art.appendChild(side);
    art.appendChild(main);
    return art;
  }

  /* ---------- 标签条 -------------------------------------------------- */
  function renderTags(tags, allCount) {
    if (!tagsEl) return;
    tagsEl.innerHTML = '';

    var all = el('button', 'bmemos__tag' + (state.tag ? '' : ' is-on'), '全部');
    all.type = 'button';
    all.setAttribute('data-tag', '');
    if (typeof allCount === 'number') all.appendChild(el('em', null, String(allCount)));
    tagsEl.appendChild(all);

    (tags || []).forEach(function (t) {
      var b = el('button', 'bmemos__tag' + (state.tag === t.tag ? ' is-on' : ''), '#' + t.tag);
      b.type = 'button';
      b.setAttribute('data-tag', t.tag);
      b.appendChild(el('em', null, String(t.n)));
      tagsEl.appendChild(b);
    });
  }

  function paintTotal(n) {
    if (totalEl) totalEl.textContent = String(n);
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
      (state.tag ? '&tag=' + encodeURIComponent(state.tag) : '');

    fetch(url, { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res || res.errno !== 0) throw new Error((res && res.errmsg) || '接口出错');
        var data = res.data || {};

        if (!more) listEl.innerHTML = '';
        paintTotal(data.total);
        renderTags(data.tags, typeof data.allTotal === 'number' ? data.allTotal : data.total);

        if (!data.items || !data.items.length) {
          if (!more) {
            listEl.appendChild(el('p', 'bmemos__empty',
              state.tag ? '这个标签下还没有东西。' : '还没有随笔。'));
          }
          if (moreBtn) moreBtn.hidden = true;
          return;
        }

        data.items.forEach(function (m) {
          var key = String(m.createdAt).slice(0, 7);
          if (key !== state.month) {
            state.month = key;
            listEl.appendChild(monthLabel(key));
          }
          listEl.appendChild(item(m));
        });

        state.offset += data.items.length;
        if (moreBtn) {
          moreBtn.hidden = state.offset >= state.total;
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
        if (moreBtn && moreBtn.hidden) moreBtn.disabled = false;
        else if (moreBtn) moreBtn.disabled = false;
      });
  }

  /* ---------- 标签筛选 ------------------------------------------------ */
  function applyTag(tag) {
    state.tag = tag || '';
    try {
      var url = location.pathname + (state.tag ? '?tag=' + encodeURIComponent(state.tag) : '');
      history.replaceState(null, '', url);
    } catch (e) { /* file:// 下会报错，忽略 */ }
    if (tagsEl) {
      var btns = tagsEl.querySelectorAll('[data-tag]');
      for (var i = 0; i < btns.length; i++) {
        var on = btns[i].getAttribute('data-tag') === state.tag;
        btns[i].classList.toggle('is-on', on);
      }
    }
    load(false);
  }

  if (tagsEl) {
    tagsEl.addEventListener('click', function (e) {
      var b = e.target.closest('[data-tag]');
      if (!b) return;
      applyTag(b.getAttribute('data-tag'));
    });
  }

  if (listEl) {
    listEl.addEventListener('click', function (e) {
      var img = e.target.closest('.bmemo__fig img');
      if (img) {
        e.preventDefault();
        openZoom(img.src);
        return;
      }
      var tag = e.target.closest('[data-tag]');
      if (tag) {
        e.preventDefault();
        applyTag(tag.getAttribute('data-tag'));
      }
    });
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

  load(false);
})();
