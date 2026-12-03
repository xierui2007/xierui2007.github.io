/* =====================================================================
   site.js —— 只看板娘一件事，其余交给 CSS
   原站把 new SakanaWidget() 那一行弄丢了，页面上只剩一张渲染好的静态快照
   （弹簧不会动）。这里补回初始化，千束重新变回“鬼畜弹簧小人”。
   ===================================================================== */
(function () {
  var host = document.getElementById('sakana-widget');
  if (!host || typeof SakanaWidget !== 'function') return;

  try {
    new SakanaWidget({
      character: 'chisato',
      size: 200,
      controls: true
    }).mount('#sakana-widget');
  } catch (err) {
    // 挂载失败就清掉占位，免得右下角留一块空白
    host.remove();
  }
})();
