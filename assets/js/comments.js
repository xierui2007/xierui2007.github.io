/* =====================================================================
   Ciallo⌒★ · 留言板（自建，无第三方）
   - 接口：Netlify Function + Neon Postgres
   - 用法：页面里放 <div id="comments" data-api="...">，本脚本自动接管
   ===================================================================== */
(function () {
  'use strict';

  var DEFAULT_API = 'https://netlify-starter-jysx.netlify.app/.netlify/functions/comment';
  var root = document.getElementById('comments');
  var API = ((root && root.getAttribute('data-api')) || DEFAULT_API).replace(/\/+$/, '');

  /* ---- 全站总访问量 ----------------------------------------------------
     放在 #comments 判断之前：首页没有留言板，但页脚也要计数。
     数值存在 blog_pageview 的 __site__ 这一行里，初次上线时由 seed 接口
     写入了旧的不蒜子读数（1301），所以是从原来的数字接着往上走。 */
  (function () {
    var els = document.querySelectorAll('[data-site-views]');
    if (!els.length || location.protocol === 'file:') return;
    var paint = function (n) {
      for (var i = 0; i < els.length; i++) els[i].textContent = String(n);
    };
    fetch(API + '?action=siteview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }).then(function (r) { return r.json(); })
      .then(function (res) { if (res && res.errno === 0) paint(res.data.views); })
      .catch(function () { /* 接口抽风时保留 HTML 里的兜底数字 */ });
  })();

  if (!root) return;

  var listEl = root.querySelector('[data-cmt-list]');
  var formEl = root.querySelector('[data-cmt-form]');
  var countEl = root.querySelector('[data-cmt-count]');
  var tipEl = root.querySelector('[data-cmt-tip]');
  var viewEls = document.querySelectorAll('[data-views]');

  var PAGE_SIZE = 10;
  var state = {
    page: 1,
    count: 0,
    token: '',
    busy: false,
  };

  try { state.token = localStorage.getItem('ciallo_cmt_token') || ''; } catch (e) { state.token = ''; }

  function pagePath() {
    var p = location.pathname || '/';
    if (p.slice(-1) === '/' || p === '') p += 'index.html';
    return p;
  }

  function setTip(msg, isErr) {
    if (!tipEl) return;
    tipEl.textContent = msg || '';
    tipEl.className = 'cmt__tip' + (isErr ? ' is-err' : '');
  }

  function request(query, options) {
    var url = API + (query || '');
    return fetch(url, options).then(function (res) {
      return res.json().catch(function () {
        throw new Error('服务器返回了无法解析的内容（HTTP ' + res.status + '）');
      });
    });
  }

  function fmtDate(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
      ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function initial(nick) {
    var s = String(nick || '?').trim();
    return s ? s.slice(0, 1).toUpperCase() : '?';
  }

  function hue(nick) {
    var s = String(nick || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return h;
  }

  function buildItem(item) {
    var wrap = document.createElement('article');
    wrap.className = 'cmt__item';

    var av = document.createElement('span');
    av.className = 'cmt__avatar';
    av.style.setProperty('--h', hue(item.nick));
    av.textContent = initial(item.nick);
    wrap.appendChild(av);

    var body = document.createElement('div');
    body.className = 'cmt__body';

    var who = document.createElement('div');
    who.className = 'cmt__who';

    var name;
    if (item.link) {
      name = document.createElement('a');
      name.href = item.link;
      name.target = '_blank';
      name.rel = 'noopener nofollow';
    } else {
      name = document.createElement('span');
    }
    name.className = 'cmt__nick';
    name.textContent = item.nick;
    who.appendChild(name);

    var time = document.createElement('time');
    time.className = 'cmt__time';
    time.textContent = fmtDate(item.createdAt);
    who.appendChild(time);

    if (state.token) {
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'cmt__del';
      del.textContent = '删除';
      del.addEventListener('click', function () { remove(item.id, wrap); });
      who.appendChild(del);
    }

    body.appendChild(who);

    var text = document.createElement('p');
    text.className = 'cmt__text';
    String(item.content || '').split(/\n/).forEach(function (line, i) {
      if (i) text.appendChild(document.createElement('br'));
      text.appendChild(document.createTextNode(line));
    });
    body.appendChild(text);

    wrap.appendChild(body);
    return wrap;
  }

  function renderEmpty() {
    var p = document.createElement('p');
    p.className = 'cmt__hint';
    p.textContent = '还没有人留言，来说第一句吧。';
    listEl.appendChild(p);
  }

  function ensureMore(loaded, total) {
    var old = root.querySelector('[data-cmt-more]');
    if (old) old.remove();
    if (loaded >= total) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cmt__more';
    btn.setAttribute('data-cmt-more', '');
    btn.textContent = '载入更早的留言';
    btn.addEventListener('click', function () { load(state.page + 1, true); });
    listEl.appendChild(btn);
  }

  function load(page, append) {
    if (state.busy) return;
    state.busy = true;
    if (!append) listEl.innerHTML = '<p class="cmt__hint">正在取留言…</p>';

    request('?path=' + encodeURIComponent(pagePath()) + '&page=' + page + '&pageSize=' + PAGE_SIZE)
      .then(function (res) {
        if (res.errno !== 0) throw new Error(res.errmsg || '读取失败');
        var data = res.data || {};
        state.page = data.page || page;
        state.count = data.count || 0;

        if (!append) listEl.innerHTML = '';
        if (countEl) countEl.textContent = String(state.count);
        if (viewEls.length) {
          viewEls.forEach(function (el) { el.textContent = String(data.views || 0); });
        }

        (data.items || []).forEach(function (it) { listEl.appendChild(buildItem(it)); });
        if (!append && !(data.items || []).length) renderEmpty();

        ensureMore(listEl.querySelectorAll('.cmt__item').length, state.count);
        renderAdminTools();
      })
      .catch(function (err) {
        if (!append) {
          listEl.innerHTML = '';
          var p = document.createElement('p');
          p.className = 'cmt__hint is-err';
          p.textContent = '留言加载失败：' + err.message;
          listEl.appendChild(p);
        }
      })
      .then(function () { state.busy = false; });
  }

  function remove(id, node) {
    if (!confirm('确定删除这条留言？')) return;
    request('?action=delete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: id, token: state.token }),
    }).then(function (res) {
      if (res.errno !== 0) throw new Error(res.errmsg || '删除失败');
      node.remove();
      state.count = Math.max(0, state.count - 1);
      if (countEl) countEl.textContent = String(state.count);
    }).catch(function (err) { alert(err.message); });
  }

  function login() {
    var t = prompt('管理员口令');
    if (!t) return;
    request('?action=login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: t }),
    }).then(function (res) {
      if (res.errno !== 0) throw new Error(res.errmsg || '口令不对');
      state.token = t;
      try { localStorage.setItem('ciallo_cmt_token', t); } catch (e) {}
      renderAdminTools();
      load(1, false);
    }).catch(function (err) { alert(err.message); });
  }

  /* ---- 管理态：多出一个「改密码」 --------------------------------------
     密码存在数据库里（sha256 加盐哈希），改完立刻生效，
     不用再去 Netlify 改 ADMIN_TOKEN 环境变量。 */
  function changePass() {
    var next = prompt('设置新的管理密码（至少 6 位，建议纯字母数字）');
    if (!next) return;
    if (next.length < 6) { alert('太短了，至少 6 位'); return; }
    if (prompt('再输一次，确认没打错') !== next) { alert('两次输入不一致，没改'); return; }

    request('?action=setpass', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ old: state.token, next: next }),
    }).then(function (res) {
      if (res.errno !== 0) throw new Error(res.errmsg || '修改失败');
      state.token = next;
      try { localStorage.setItem('ciallo_cmt_token', next); } catch (e) {}
      alert('密码已改好，下次用新的登录。');
      load(1, false);
    }).catch(function (err) { alert(err.message); });
  }

  function renderAdminTools() {
    var headEl = root.querySelector('.cmt__head');
    if (!headEl) return;
    var old = headEl.querySelector('[data-cmt-pass]');
    if (old) old.remove();
    if (!state.token) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cmt__pass';
    btn.setAttribute('data-cmt-pass', '');
    btn.textContent = '改密码';
    btn.addEventListener('click', changePass);
    headEl.appendChild(btn);
  }


  // 管理员入口：在评论区标题上连点 5 次
  var head = root.querySelector('.cmt__head');
  if (head) {
    var hits = 0;
    head.addEventListener('click', function () {
      hits += 1;
      if (hits >= 5) { hits = 0; login(); }
      setTimeout(function () { hits = 0; }, 1200);
    });
  }

  if (formEl) {
    formEl.addEventListener('submit', function (e) {
      e.preventDefault();
      if (state.busy) return;
      var fd = new FormData(formEl);
      var payload = {
        path: pagePath(),
        nick: (fd.get('nick') || '').toString().trim(),
        mail: (fd.get('mail') || '').toString().trim(),
        link: (fd.get('link') || '').toString().trim(),
        content: (fd.get('content') || '').toString().trim(),
      };
      if (!payload.nick) { setTip('昵称不能为空', true); return; }
      if (!payload.content) { setTip('内容不能为空', true); return; }

      state.busy = true;
      setTip('正在发送…');
      request('', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      }).then(function (res) {
        if (res.errno !== 0) throw new Error(res.errmsg || '发送失败');
        formEl.reset();
        setTip('已发出 ⌒★');
        load(1, false);
      }).catch(function (err) {
        setTip(err.message, true);
      }).then(function () { state.busy = false; });
    });
  }

  // 记一次阅读（同一会话同一页只记一次）
  var key = 'ciallo_pv:' + pagePath();
  var seen = false;
  try { seen = sessionStorage.getItem(key) === '1'; } catch (e) {}
  if (!seen && location.protocol !== 'file:') {
    try { sessionStorage.setItem(key, '1'); } catch (e) {}
    request('?action=view', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: pagePath() }),
    }).catch(function () {});
  }

  if (location.protocol === 'file:') {
    if (listEl) listEl.innerHTML = '<p class="cmt__hint">本地用 file:// 打开时取不到留言，部署到线上就正常了。</p>';
    if (viewEls.length) viewEls.forEach(function (el) { el.textContent = '—'; });
    return;
  }

  load(1, false);
})();
