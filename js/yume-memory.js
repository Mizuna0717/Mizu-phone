// ========== js/yume-memory.js ==========
// Yume Memory：列表 / 詳情 / 手動總結 / 自動總結開關
// 依賴：window.yume（yume.js）、yumeSummarizeMemory（yume-ai.js）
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

  window.yumeOpenMemory = function () {
    nav('screen-yume-memory');
    window.yumeRenderMemory();
  };

  window.yumeRenderMemory = function () {
    var w = U().currentWorld();
    var box = document.getElementById('yumeMemoryBody');
    if (!w || !box) return;
    var mems = (w.memories || []).slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    var ltm = mems.filter(function (m) { return m.memType === 'ltm'; }).length;
    var autoOn = !!(w.config && w.config.autoMemory);
    var h = '<div class="yu-toolbar"><div class="yu-toolbar-title">' + tx('yumeMemoryTitle', 'Yume Memory')
      + '<span class="yu-count">' + mems.length + '</span></div>'
      + '<button class="yu-btn ghost" onclick="yumeOpenSummarizeModal()">' + tx('yumeSummarize', 'Summarize') + '</button></div>';
    h += '<div class="yu-mood-card">'
      + '<div class="yu-bar-row"><span class="yu-bar-label">' + tx('yumeTotal', 'Total') + '</span><span class="yu-bar-val">' + mems.length + '</span></div>'
      + '<div class="yu-bar-row"><span class="yu-bar-label">' + tx('yumeLtmCount', 'Long-term') + '</span><span class="yu-bar-val">' + ltm + '</span></div>'
      + '<div class="yu-bar-row" style="justify-content:space-between"><span class="yu-bar-label">' + tx('yumeAutoSummarize', 'Auto summarize') + '</span>'
      + '<div class="yu-toggle ' + (autoOn ? 'on' : '') + '" onclick="yumeToggleAutoMemory()"><div class="yu-knob"></div></div></div></div>';
    h += '<div class="yu-list">';
    if (!mems.length) {
      h += '<div class="yu-empty"><div class="yu-empty-title">' + tx('yumeMemoryEmpty', 'No memories yet.') + '</div>'
        + '<div class="yu-empty-sub">' + tx('yumeMemoryEmptySub', 'Add one, or summarize recent diaries/posts.') + '</div></div>';
    }
    mems.forEach(function (m) {
      var typeLabel = m.memType === 'ltm' ? tx('yumeLtm', 'Long-term') : tx('yumeStm', 'Short-term');
      var srcLabel = m.source === 'summary' ? tx('yumeSummary', 'Summary')
        : m.source === 'auto' ? tx('yumeAuto', 'Auto') : tx('yumeManual', 'Manual');
      h += '<div class="yu-card" onclick="yumeOpenMemoryEdit(\'' + m.id + '\')">'
        + '<div class="yu-date"><span class="yu-mood">' + U().esc(typeLabel) + '</span><span class="yu-mood">' + U().esc(srcLabel) + '</span>'
        + '<span class="yu-time" style="margin-left:auto">' + U().esc(m.date || '') + '</span></div>'
        + '<div class="yu-card-title">' + U().esc(m.title || 'Untitled') + '</div>'
        + '<div class="yu-text" style="font-size:13px">' + U().esc(String(m.content || '').slice(0, 180)) + '</div>'
        + '</div>';
    });
    h += '</div>';
    box.innerHTML = h;
  };

  window.yumeToggleAutoMemory = function () {
    var w = U().currentWorld();
    if (!w) return;
    if (!w.config) w.config = { autoMemory: false, memoryEvery: 10 };
    w.config.autoMemory = !w.config.autoMemory;
    U().save();
    window.yumeRenderMemory();
  };

  window.yumeOpenSummarizeModal = function () {
    var w = U().currentWorld();
    if (!w) return;
    var ov = U().overlay(
      '<div class="modern-modal-header"><div class="modern-modal-title">' + tx('yumeSummarize', 'Summarize') + '</div>'
      + '<div class="modern-modal-subtitle">' + tx('yumeSummarizeSub', 'Turn recent entries into one long-term memory') + '</div></div>'
      + '<div class="modern-modal-body">'
      + '<label class="yu-field"><span>' + tx('yumeSummarySource', 'Source') + '</span>'
      + '<select id="_ysrc" class="yu-select"><option value="diary">' + tx('yumeSummaryDiary', 'Recent diaries') + '</option><option value="feed">' + tx('yumeSummaryFeed', 'Recent posts') + '</option></select></label>'
      + '<label class="yu-field"><span>' + tx('yumeSummaryCount', 'Count') + '</span>'
      + '<select id="_ycnt" class="yu-select"><option value="5">5</option><option value="10">10</option><option value="20">20</option><option value="all">' + tx('yumeAll', 'All') + '</option></select></label>'
      + '</div>'
      + '<div class="modern-modal-buttons"><button class="modern-modal-btn modern-modal-btn-primary" id="_ysumOk">' + tx('yumeGenerate', 'Generate') + '</button>'
      + '<button class="modern-modal-btn modern-modal-btn-secondary" id="_ysumCancel">' + tx('yumeCancel', 'Cancel') + '</button></div>'
    );
    ov.querySelector('#_ysumOk').onclick = function () {
      var src = ov.querySelector('#_ysrc').value;
      var cnt = ov.querySelector('#_ycnt').value;
      var n = cnt === 'all' ? 0 : parseInt(cnt, 10);
      U().closeOverlay(ov);
      if (window.yumeSummarizeMemory) window.yumeSummarizeMemory(src, n);
    };
    ov.querySelector('#_ysumCancel').onclick = function () { U().closeOverlay(ov); };
  };

  window.yumeOpenMemoryEdit = function (id) {
    window.__yumeMemEditId = id || null;
    nav('screen-yume-memory-edit');
    window.yumeRenderMemoryEdit();
  };

  window.yumeRenderMemoryEdit = function () {
    var w = U().currentWorld();
    if (!w) return;
    var id = window.__yumeMemEditId;
    var m = id ? (w.memories || []).find(function (x) { return x.id === id; }) : null;
    setVal('yumeMemTitle', m ? m.title : '');
    setVal('yumeMemDate', m ? m.date : new Date().toISOString().slice(0, 10));
    setVal('yumeMemType', m ? m.memType : 'stm');
    setVal('yumeMemContent', m ? m.content : '');
    setText('yumeMemEditTitle', m ? tx('yumeEditMemory', 'Edit Memory') : tx('yumeNewMemory', 'New Memory'));
    var del = document.getElementById('yumeMemDeleteBtn');
    if (del) del.style.display = m ? 'block' : 'none';
  };

  window.yumeSaveMemory = function () {
    var w = U().currentWorld();
    if (!w) return;
    var id = window.__yumeMemEditId;
    var title = val('yumeMemTitle').trim() || 'Untitled';
    var date = val('yumeMemDate') || new Date().toISOString().slice(0, 10);
    var memType = val('yumeMemType') || 'stm';
    var content = val('yumeMemContent').trim();
    if (!content) { U().toast(tx('yumeNoValidContent', 'No content.')); return; }
    if (id) {
      var m = (w.memories || []).find(function (x) { return x.id === id; });
      if (m) { m.title = title; m.date = date; m.memType = memType; m.content = content; m.updatedAt = U().now(); }
    } else {
      w.memories.push({
        id: U().uid(), memType: memType, title: title, content: content, date: date,
        source: 'manual', sourceIds: [], createdAt: U().now(), updatedAt: U().now()
      });
    }
    U().save();
    U().toast(tx('yumeSaved', 'Saved'));
    nav('screen-yume-memory');
    window.yumeRenderMemory();
  };

  window.yumeDeleteMemory = function () {
    var w = U().currentWorld();
    if (!w) return;
    var id = window.__yumeMemEditId;
    if (!id) return;
    w.memories = (w.memories || []).filter(function (x) { return x.id !== id; });
    U().save();
    U().toast(tx('yumeDeleted', 'Deleted'));
    nav('screen-yume-memory');
    window.yumeRenderMemory();
  };

  console.log('[yume-memory] ✅ loaded');
})();
