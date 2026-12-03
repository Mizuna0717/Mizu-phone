// ==========================================================
//  PHONE BROWSER APP
//  真資料版：骰子 + AI 生成（瀏覽紀錄 / 書籤，掛載人設與聊天記憶）
// ==========================================================

;(function () {
  'use strict';

  var _pbrSeg = 'history';

  function _pbrGet(ownerCharId) {
    return PAU.list('browserData', ownerCharId).sort(function (a, b) {
      return (b.timestamp || 0) - (a.timestamp || 0);
    });
  }
  function _pbrRow(item) {
    var initial = String(item.domain || item.title || '?').charAt(0).toUpperCase();
    return '<div class="papp-item" onclick="openBrowserDetail(\'' + PAU.escAttr(item.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent">' +
      '<div class="papp-avatar papp-avatar-sm" style="border-radius:9px;font-size:14px">' + PAU.esc(initial) + '</div>' +
      '<div class="papp-item-content">' +
        '<div class="papp-item-top"><span class="papp-item-name">' + PAU.esc(item.title) + '</span>' +
        '<span class="papp-item-time">' + PAU.esc(PAU.shortDate(item.timestamp)) + '</span></div>' +
        '<div class="papp-item-sub">' + PAU.esc(item.domain || item.url || '') +
          (item.category ? ' \u00B7 ' + PAU.esc(item.category) : '') + '</div>' +
      '</div>' +
      '<span class="papp-item-chevron">&gt;</span>' +
      '</div>';
  }

  function _pbrBuildListHTML(ownerCharId) {
    var all = _pbrGet(ownerCharId);
    if (!all.length) {
      return PAU.emptyHTML(
        '<circle cx="24" cy="24" r="15"/><path d="M24 9v30M9 24h30"/>',
        'No browsing history',
        'Tap the dice icon to generate'
      );
    }

    var h = '<div class="papp-segments">' +
      '<div class="papp-seg' + (_pbrSeg === 'history' ? ' papp-seg-active' : '') + '" onclick="pbrowserSwitch(\'history\')">History</div>' +
      '<div class="papp-seg' + (_pbrSeg === 'bookmark' ? ' papp-seg-active' : '') + '" onclick="pbrowserSwitch(\'bookmark\')">Bookmarks</div>' +
      '</div>';

    var items = all.filter(function (x) { return x.type === _pbrSeg; });
    if (!items.length) {
      h += '<div style="padding:40px 20px;text-align:center;color:rgba(255,255,255,.3);font-size:14px">Nothing here yet</div>';
      return h;
    }
    items.forEach(function (x) { h += _pbrRow(x); });
    return h;
  }

  window.pbrowserSwitch = function (seg) {
    _pbrSeg = (seg === 'bookmark') ? 'bookmark' : 'history';
    var ownerCharId = PAU.ownerCharId();
    var pageEl = document.getElementById('phoneAppPage');
    if (!pageEl) return;
    var bodyEl = pageEl.querySelector('.papp-body');
    if (!bodyEl) return;
    bodyEl.innerHTML = _pbrBuildListHTML(ownerCharId);
    PAU.injectDice('rollBrowserData');
  };

  function _pbrBuildPrompt(ctx) {
    return PAU.ctxPrompt('You are generating the BROWSER app of a fictional phone owner.', ctx) +
      '=== TASK ===\n' +
      'Generate 10-25 browser history entries and 3-8 bookmarks.\n\n' +
      'GROUNDING:\n' +
      '  - Reflect the owner\'s interests, work/study, and recent chat/memory.\n' +
      '  - If MEMORY or RECENT iMESSAGE mentions something they looked up\n' +
      '    (a place, a gift, a movie, a recipe, a person), include a matching entry.\n' +
      '  - Use plausible websites that fit the owner\'s culture/world.\n\n' +
      'EACH HISTORY ITEM:\n' +
      '  - "title"    : page title\n' +
      '  - "url"      : plausible URL\n' +
      '  - "domain"   : domain name\n' +
      '  - "category" : News | Shopping | Social | Video | Reference | Travel | Work | Music | Other\n' +
      '  - "thoughts" : 1 private sentence — why they opened it\n' +
      '  - "daysAgo"  : number (0 = today), spread 0 ~ 90\n\n' +
      'EACH BOOKMARK:\n' +
      '  - "title", "url", "domain", "category", "note" (1 private sentence or "")\n\n' +
      PAU.langRule() + '\n' +
      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "history": [\n' +
      '    { "title": "...", "url": "https://...", "domain": "example.com", "category": "Reference", "thoughts": "...", "daysAgo": 2 }\n' +
      '  ],\n' +
      '  "bookmarks": [\n' +
      '    { "title": "...", "url": "https://...", "domain": "example.com", "category": "Travel", "note": "..." }\n' +
      '  ]\n' +
      '}\n';
  }

  function _pbrNormalize(obj, ownerCharId) {
    var now = Date.now();
    var DAY = 86400000;
    var out = [];

    (Array.isArray(obj.history) ? obj.history : []).forEach(function (h, i) {
      if (!h || !h.title) return;
      var daysAgo = parseFloat(h.daysAgo);
      if (!isFinite(daysAgo) || daysAgo < 0) daysAgo = Math.random() * 30;
      if (daysAgo > 365) daysAgo = 365;
      out.push({
        id: 'br_h_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'history',
        title: String(h.title).trim(),
        url: (h.url != null) ? String(h.url).trim() : '',
        domain: (h.domain != null) ? String(h.domain).trim() : '',
        category: (h.category != null) ? String(h.category).trim() : '',
        thoughts: (h.thoughts != null) ? String(h.thoughts).trim() : '',
        timestamp: now - daysAgo * DAY
      });
    });

    (Array.isArray(obj.bookmarks) ? obj.bookmarks : []).forEach(function (b, i) {
      if (!b || !b.title) return;
      out.push({
        id: 'br_b_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'bookmark',
        title: String(b.title).trim(),
        url: (b.url != null) ? String(b.url).trim() : '',
        domain: (b.domain != null) ? String(b.domain).trim() : '',
        category: (b.category != null) ? String(b.category).trim() : '',
        note: (b.note != null) ? String(b.note).trim() : '',
        timestamp: now - i * 3600000
      });
    });
    return out;
  }

  // ══════════════════════════════════════════════
  //  詳情頁
  // ══════════════════════════════════════════════
  function _pbrDetailHTML(item) {
    var h = '';
    h += PDetail.hero(item.id || item.title, item.category || '');
    h += PDetail.meta([
      { label: 'Domain', value: item.domain || '' },
      { label: 'Category', value: item.category || '' },
      { label: 'When', value: PDetail.fmtDate(item.timestamp, true) },
      { label: 'URL', value: item.url || '' }
    ]);
    if (item.thoughts) h += PDetail.quote('\u70BA\u4EC0\u9EBC\u770B\u9019\u500B', item.thoughts);
    if (item.note) h += PDetail.quote('\u5099\u8A3B', item.note);
    if (!item.thoughts && !item.note) h += PDetail.hint('\u91CD\u65B0\u751F\u6210\u53EF\u7372\u5F97\u66F4\u591A\u7D30\u7BC0');
    return h;
  }

  window.openBrowserDetail = function (id) {
    var item = PDetail.byId(_pbrGet(PAU.ownerCharId()), id);
    if (!item) { showToast('Item not found'); return; }
    PDetail.open({ appId: 'browser', title: item.title, bodyHTML: _pbrDetailHTML(item) });
  };

  window.rollBrowserData = function () {
    return PAU.generate({
      appId: 'browser', stateKey: 'browserData',
      makePrompt: _pbrBuildPrompt, normalize: _pbrNormalize,
      loadingText: 'Browsing...', chatLimit: 30
    });
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.browser = function () {
      PAU.injectDice('rollBrowserData');
      return _pbrBuildListHTML(PAU.ownerCharId());
    };
  }

  window.__pbrTest = { buildListHTML: _pbrBuildListHTML, buildPrompt: _pbrBuildPrompt, normalize: _pbrNormalize };
  console.log('[phone-browser.js] loaded');
})();
