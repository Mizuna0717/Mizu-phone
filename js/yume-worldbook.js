// ========== js/yume-worldbook.js ==========
// Yume Worldbook：列表 / 詳情 / 預設 Yume Universe / 注入欄位
// 依賴：window.yume（yume.js）
(function () {
  'use strict';

  function U() { return window.yume; }
  function T(key) {
    try { return (typeof window.T === 'function') ? window.T(key) : key; } catch (e) { return key; }
  }
  function tx(key, fallback) {
    var v = T(key);
    return (v && v !== key) ? v : fallback;
  }
  function setVal(id, v) { var el = document.getElementById(id); if (el) el.value = (v == null ? '' : v); }
  function setText(id, v) { var el = document.getElementById(id); if (el) el.textContent = (v == null ? '' : String(v)); }
  function val(id) { var el = document.getElementById(id); return el ? String(el.value || '') : ''; }

  window.yumeOpenWorldbook = function () {
    nav('screen-yume-worldbook');
    window.yumeRenderWbList();
  };

  window.yumeRenderWbList = function () {
    var w = U().currentWorld();
    var box = document.getElementById('yumeWbBody');
    if (!w || !box) return;
    var list = (w.worldbooks || []).slice().sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
    var h = '<div class="yu-toolbar"><div class="yu-toolbar-title">' + tx('yumeWorldbookTitle', 'Yume Worldbook')
      + '<span class="yu-count">' + list.length + '</span></div>'
      + '<button class="yu-btn ghost" onclick="yumeOpenWbEdit(null)">' + tx('yumeAdd', 'Add') + '</button></div>';
    h += '<div class="yu-list">';
    if (!list.length) {
      h += '<div class="yu-empty"><div class="yu-empty-title">' + tx('yumeWbEmpty', 'No worldbook entries.') + '</div></div>';
    }
    list.forEach(function (wb) {
      var trig = wb.trigger === 'keyword' ? tx('yumeKeyword', 'Keyword') : tx('yumeAlways', 'Always');
      var pos = wb.injectPosition === 'top' ? tx('yumeTop', 'Top')
        : wb.injectPosition === 'bottom' ? tx('yumeBottom', 'Bottom') : tx('yumeInline', 'Inline');
      h += '<div class="yu-card" onclick="yumeOpenWbEdit(\'' + wb.id + '\')">'
        + '<div class="yu-date"><span class="yu-mood">' + U().esc(trig) + '</span><span class="yu-mood">' + U().esc(pos) + '</span></div>'
        + '<div class="yu-card-title">' + U().esc(wb.name || 'Untitled') + '</div>'
        + '<div class="yu-text" style="font-size:13px">' + U().esc(String(wb.content || '').slice(0, 220)) + '</div>'
        + '</div>';
    });
    h += '</div>';
    box.innerHTML = h;
  };

  window.yumeOpenWbEdit = function (id) {
    window.__yumeWbEditId = id || null;
    nav('screen-yume-wb-edit');
    window.yumeRenderWbEdit();
  };

  window.yumeRenderWbEdit = function () {
    var w = U().currentWorld();
    if (!w) return;
    var id = window.__yumeWbEditId;
    var wb = id ? (w.worldbooks || []).find(function (x) { return x.id === id; }) : null;
    setVal('yumeWbName', wb ? wb.name : '');
    setVal('yumeWbContent', wb ? wb.content : '');
    setVal('yumeWbTrigger', wb ? wb.trigger : 'always');
    setVal('yumeWbKeywords', wb && wb.keywords ? wb.keywords.join(', ') : '');
    setVal('yumeWbPosition', wb ? wb.injectPosition : 'inline');
    setText('yumeWbEditTitle', wb ? tx('yumeEditWb', 'Edit Entry') : tx('yumeNewWb', 'New Entry'));
    var del = document.getElementById('yumeWbDeleteBtn');
    if (del) del.style.display = wb ? 'block' : 'none';
    window.yumeToggleWbTrigger();
  };

  window.yumeToggleWbTrigger = function () {
    var sel = document.getElementById('yumeWbTrigger');
    var row = document.getElementById('yumeWbKeywordsRow');
    if (!sel || !row) return;
    row.style.display = sel.value === 'keyword' ? 'flex' : 'none';
  };

  window.yumeSaveWb = function () {
    var w = U().currentWorld();
    if (!w) return;
    var id = window.__yumeWbEditId;
    var name = val('yumeWbName').trim() || 'Untitled';
    var content = val('yumeWbContent').trim();
    var trigger = val('yumeWbTrigger') || 'always';
    var keywords = val('yumeWbKeywords').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    var position = val('yumeWbPosition') || 'inline';
    if (!content) { U().toast(tx('yumeNoValidContent', 'No content.')); return; }
    if (id) {
      var wb = (w.worldbooks || []).find(function (x) { return x.id === id; });
      if (wb) { wb.name = name; wb.content = content; wb.trigger = trigger; wb.keywords = keywords; wb.injectPosition = position; }
    } else {
      w.worldbooks.push({
        id: U().uid(), name: name, content: content, trigger: trigger,
        keywords: keywords, injectPosition: position, isGlobal: true, createdAt: U().now()
      });
    }
    U().save();
    U().toast(tx('yumeSaved', 'Saved'));
    nav('screen-yume-worldbook');
    window.yumeRenderWbList();
  };

  window.yumeDeleteWb = function () {
    var w = U().currentWorld();
    if (!w) return;
    var id = window.__yumeWbEditId;
    if (!id) return;
    w.worldbooks = (w.worldbooks || []).filter(function (x) { return x.id !== id; });
    U().save();
    U().toast(tx('yumeDeleted', 'Deleted'));
    nav('screen-yume-worldbook');
    window.yumeRenderWbList();
  };

  console.log('[yume-worldbook] ✅ loaded');
})();
