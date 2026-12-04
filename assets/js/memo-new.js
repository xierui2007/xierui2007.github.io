/* =====================================================================
   Ciallo⌒★ · 随笔发布页
   - 选图 → 浏览器里压成 webp（长边 1600）→ 传 Function → 提交进仓库
   - 没有上传令牌时，退回“填图片链接”，功能不被卡住
   ===================================================================== */
(function () {
  'use strict';

  var page = document.querySelector('[data-memo-form-page]');
  if (!page) return;

  var API = (page.getAttribute('data-api') || '').replace(/\/+$/, '');
  if (!API) return;

  var form = page.querySelector('[data-memo-form]');
  var tokenEl = form.querySelector('[name="token"]');
  var bodyEl = form.querySelector('[name="body"]');
  var tagsEl = form.querySelector('[name="tags"]');
  var imageEl = form.querySelector('[name="image"]');
  var fileEl = form.querySelector('[data-memo-file]');
  var fileTipEl = page.querySelector('[data-memo-filetip]');
  var previewFig = page.querySelector('[data-memo-preview]');
  var previewImg = previewFig.querySelector('img');
  var unpickBtn = page.querySelector('[data-memo-unpick]');
  var tipEl = page.querySelector('[data-memo-tip]');
  var submitBtn = page.querySelector('[data-memo-submit]');
  var checkBtn = page.querySelector('[data-memo-check]');
  var recentEl = page.querySelector('[data-memo-recent]');

  var DEFAULT_TIP = '长边压到 1600px、约 200KB';
  var picked = null;      /* { blob, size } */
  var pickedUrl = '';     /* 预览用的 objectURL，换图/撤销时要回收 */

  try {
    var saved = localStorage.getItem('ciallo_cmt_token');
    if (saved) tokenEl.value = saved;
  } catch (e) { /* 隐私模式下 localStorage 会抛错，忽略 */ }

  function setTip(msg, kind) {
    tipEl.textContent = msg || '';
    tipEl.className = 'bpub__tip' + (kind ? ' is-' + kind : '');
  }

  function kb(n) {
    return n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB';
  }

  /* ---------- 压缩 ---------------------------------------------------- */
  function loadImage(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { res({ img: img, url: url }); };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        rej(new Error('这张图读不出来，换一张试试'));
      };
      img.src = url;
    });
  }

  function drawTo(img, maxEdge) {
    var w = img.naturalWidth || img.width;
    var h = img.naturalHeight || img.height;
    var scale = Math.min(1, maxEdge / Math.max(w, h));
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    var ctx = c.getContext('2d');
    if (ctx.imageSmoothingQuality) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c;
  }

  function toBlob(canvas, type, q) {
    return new Promise(function (res) {
      if (!canvas.toBlob) return res(null);
      canvas.toBlob(function (b) { res(b); }, type, q);
    });
  }

  function compress(file) {
    /* GIF 不能进 canvas —— 一进就只剩第一帧。3MB 以内原样上传，动画保住；
       超了才退回压缩（会变成静图，提示里能看到格式从 gif 变成 webp）。 */
    var isGif = /gif/i.test(file.type || '') || /\.gif$/i.test(file.name || '');
    if (isGif && file.size <= 3 * 1024 * 1024) return Promise.resolve(file);

    return loadImage(file).then(function (loaded) {
      var canvas = drawTo(loaded.img, 1600);
      return toBlob(canvas, 'image/webp', 0.82)
        .then(function (blob) {
          if (!blob) return toBlob(canvas, 'image/jpeg', 0.86);
          return blob;
        })
        .then(function (blob) {
          if (!blob) throw new Error('浏览器不支持压缩，换一张图或填链接');
          if (blob.size > 700 * 1024) {
            var small = drawTo(loaded.img, 1200);
            return toBlob(small, 'image/webp', 0.7).then(function (b2) {
              return b2 && b2.size < blob.size ? b2 : blob;
            });
          }
          return blob;
        })
        .then(function (blob) {
          URL.revokeObjectURL(loaded.url);
          return blob;
        });
    });
  }

  function blobToBase64(blob) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () {
        var s = String(fr.result || '');
        res(s.slice(s.indexOf(',') + 1));
      };
      fr.onerror = function () { rej(new Error('读图失败')); };
      fr.readAsDataURL(blob);
    });
  }

  function extOf(blob) {
    var t = (blob.type || '').toLowerCase();
    if (t.indexOf('png') >= 0) return 'png';
    if (t.indexOf('jpeg') >= 0 || t.indexOf('jpg') >= 0) return 'jpg';
    if (t.indexOf('gif') >= 0) return 'gif';
    if (t.indexOf('avif') >= 0) return 'avif';
    return 'webp';
  }

  /* 撤销已选的图：清掉 blob、预览、file input，回到「没选图」的状态 */
  function clearPick(resetTip) {
    picked = null;
    if (pickedUrl) {
      URL.revokeObjectURL(pickedUrl);
      pickedUrl = '';
    }
    previewImg.removeAttribute('src');
    previewFig.hidden = true;
    if (unpickBtn) unpickBtn.hidden = true;
    if (fileEl) fileEl.value = '';
    if (fileTipEl) fileTipEl.textContent = DEFAULT_TIP;
    if (resetTip !== false) setTip('');
  }

  if (unpickBtn) {
    unpickBtn.addEventListener('click', function () { clearPick(); });
  }

  if (fileEl) {
    fileEl.addEventListener('change', function () {
      var file = fileEl.files && fileEl.files[0];
      if (!file) return;
      if (pickedUrl) {
        URL.revokeObjectURL(pickedUrl);
        pickedUrl = '';
      }
      picked = null;
      previewFig.hidden = true;      /* 先收起来，压缩完再显示新的 */
      setTip('正在压缩…');
      compress(file)
        .then(function (blob) {
          picked = { blob: blob, size: blob.size };
          pickedUrl = URL.createObjectURL(blob);
          previewImg.src = pickedUrl;
          previewFig.hidden = false;
          if (unpickBtn) unpickBtn.hidden = false;
          if (fileTipEl) {
            var fmt = (blob.type || 'webp').replace('image/', '');
            fileTipEl.textContent = blob === file
              ? kb(file.size) + '（' + fmt + '，原样上传，动画保留）'
              : '原图 ' + kb(file.size) + ' → 压成 ' + kb(blob.size) + '（' + fmt + '）';
          }
          setTip('');
        })
        .catch(function (e) {
          picked = null;
          previewFig.hidden = true;
          if (unpickBtn) unpickBtn.hidden = true;
          setTip(e.message, 'err');
          if (fileTipEl) fileTipEl.textContent = DEFAULT_TIP;
        });
    });
  }

  /* ---------- 请求 ---------------------------------------------------- */
  function api(action, payload) {
    return fetch(API + '?action=' + action, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload || {}),
    }).then(function (r) {
      return r.json().catch(function () {
        throw new Error('接口没有返回 JSON（可能还没部署）');
      });
    });
  }

  function busy(on, text) {
    if (submitBtn) submitBtn.disabled = !!on;
    if (checkBtn) checkBtn.disabled = !!on;
    if (text) setTip(text);
  }

  /* ---------- 发布 ---------------------------------------------------- */
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var token = tokenEl.value.trim();
    var text = bodyEl.value.trim();
    var image = imageEl.value.trim();

    if (!token) return setTip('先填口令', 'err');
    if (!text && !picked && !image) return setTip('写点什么，或者选张图', 'err');

    try { localStorage.setItem('ciallo_cmt_token', token); } catch (err) { /* ignore */ }

    busy(true, picked ? '正在上传图片…' : '正在发布…');

    var chain = Promise.resolve('');

    if (picked) {
      chain = blobToBase64(picked.blob)
        .then(function (b64) {
          return api('upload', { token: token, data: b64, ext: extOf(picked.blob) });
        })
        .then(function (res) {
          if (!res || res.errno !== 0) throw new Error((res && res.errmsg) || '上传失败');
          return res.data.path;
        });
    }

    chain
      .then(function (path) {
        setTip('正在发布…');
        return api('memo_new', {
          token: token,
          body: text,
          tags: tagsEl.value,
          image: path || image,
        });
      })
      .then(function (res) {
        if (!res || res.errno !== 0) throw new Error((res && res.errmsg) || '发布失败');
        var id = res.data && res.data.id;
        bodyEl.value = '';
        tagsEl.value = '';
        imageEl.value = '';
        clearPick(false);
        setTip('已发布 #' + id + '　打开 memos.html#m' + id + ' 查看', 'ok');
        loadRecent();
      })
      .catch(function (err) {
        setTip(err.message, 'err');
      })
      .then(function () { busy(false); });
  });

  if (checkBtn) {
    checkBtn.addEventListener('click', function () {
      var token = tokenEl.value.trim();
      if (!token) return setTip('先填口令', 'err');
      busy(true, '正在核对…');
      api('login', { token: token })
        .then(function (res) {
          if (res && res.errno === 0) {
            try { localStorage.setItem('ciallo_cmt_token', token); } catch (e) { /* ignore */ }
            setTip('口令没问题', 'ok');
            loadRecent();
          } else {
            setTip('口令不对', 'err');
          }
        })
        .catch(function (err) { setTip(err.message, 'err'); })
        .then(function () { busy(false); });
    });
  }

  /* ---------- 最近几则 ------------------------------------------------ */
  function shortTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    var p = function (n) { return n < 10 ? '0' + n : String(n); };
    return (d.getMonth() + 1) + '.' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function loadRecent() {
    if (!recentEl) return;
    fetch(API + '?action=memos&limit=8', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res || res.errno !== 0) throw new Error('取不到列表');
        var items = (res.data && res.data.items) || [];
        recentEl.innerHTML = '';
        if (!items.length) {
          var li0 = document.createElement('li');
          var s0 = document.createElement('span');
          s0.textContent = '还没有随笔';
          li0.appendChild(document.createElement('time'));
          li0.appendChild(s0);
          li0.appendChild(document.createElement('span'));
          recentEl.appendChild(li0);
          return;
        }
        items.forEach(function (m) {
          var li = document.createElement('li');
          var t = document.createElement('time');
          t.textContent = shortTime(m.createdAt);

          var s = document.createElement('span');
          var preview = String(m.body || '').replace(/\s+/g, ' ').trim();
          if (!preview) preview = m.image ? '（只有一张图）' : '（空）';
          s.textContent = '#' + m.id + '　' + preview.slice(0, 40);

          var btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = '删';
          btn.addEventListener('click', function () {
            var token = tokenEl.value.trim();
            if (!token) return setTip('先填口令', 'err');
            if (!window.confirm('删掉 #' + m.id + ' 这一则？')) return;
            api('memo_del', { token: token, id: m.id })
              .then(function (res) {
                if (!res || res.errno !== 0) throw new Error((res && res.errmsg) || '删除失败');
                setTip('已删 #' + m.id, 'ok');
                loadRecent();
              })
              .catch(function (err) { setTip(err.message, 'err'); });
          });

          li.appendChild(t);
          li.appendChild(s);
          li.appendChild(btn);
          recentEl.appendChild(li);
        });
      })
      .catch(function (e) {
        recentEl.innerHTML = '';
        var li = document.createElement('li');
        var s = document.createElement('span');
        s.textContent = '取不到列表：' + e.message;
        li.appendChild(document.createElement('time'));
        li.appendChild(s);
        li.appendChild(document.createElement('span'));
        recentEl.appendChild(li);
      });
  }

  loadRecent();
})();
