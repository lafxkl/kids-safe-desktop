/* 折叠导航的增强：Esc 关闭、点外面关闭、点链接后收起。
   折叠本身靠 <details>，没有脚本也能用——这里只是把体验补齐。 */
(function () {
  var header = document.getElementById('siteNav');
  if (!header) return;
  var menu = header.querySelector('.navmenu');
  if (!menu) return;
  var panel = header.querySelector('.menu-panel');
  var toggle = menu.querySelector('summary');

  function close() {
    if (menu.open) menu.open = false;
  }

  document.addEventListener('click', function (e) {
    if (menu.open && !menu.contains(e.target)) close();
  });

  document.addEventListener('keydown', function (e) {
    if ((e.key === 'Escape' || e.key === 'Esc') && menu.open) {
      close();
      if (toggle) toggle.focus();
    }
  });

  if (panel) {
    panel.addEventListener('click', function (e) {
      if (e.target.closest('a')) close();
    });
  }

  // 窗口拉宽回桌面尺寸时关掉，避免面板停在半开状态
  var wide = window.matchMedia('(min-width: 861px)');
  var onChange = function (m) { if (m.matches) close(); };
  if (wide.addEventListener) wide.addEventListener('change', onChange);
  else if (wide.addListener) wide.addListener(onChange);
})();
