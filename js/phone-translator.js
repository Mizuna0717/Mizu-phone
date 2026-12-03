// ==========================================================
//  PHONE TRANSLATOR APP
//  真資料版：骰子 + AI 生成（最近翻譯，貼合角色語言與聊天內容）
// ==========================================================

;(function () {
  'use strict';

  function _ptrGet(ownerCharId) {
    return PAU.list('translatorData', ownerCharId).filter(function (x) { return x.type === 'trans'; })
      .sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
  }

  function _ptrBuildListHTML(ownerCharId) {
    var list = _ptrGet(ownerCharId);
    if (!list.length) {
      return PAU.emptyHTML(
        '<path d="M6 10h20M16 6v2M8 14c2 4 5 7 7 8M22 14c-1 3-3 5-5 7"/><path d="M26 20l4 10 4-10M28 27h6"/>',
        'No translations yet',
        'Tap the dice icon to generate'
      );
    }

    var latest = list[0];
    var h = '';

    // 語言列
    h += '<div class="papp-trans-lang-row">' +
      '<div class="papp-trans-lang papp-trans-lang-active">' + PAU.esc(latest.sourceLang) + '</div>' +
      '<div class="papp-trans-swap"><svg viewBox="0 0 20 20" style="width:20px;height:20px;stroke:rgba(255,255,255,.3);fill:none;stroke-width:1.5;stroke-linecap:round"><path d="M6 4l-3 3 3 3M14 10l3 3-3 3M3 7h14M3 13h14"/></svg></div>' +
      '<div class="papp-trans-lang">' + PAU.esc(latest.targetLang) + '</div>' +
      '</div>';

    // 最新一筆
    h += '<div class="papp-trans-card"><div class="papp-trans-label">' + PAU.esc(latest.sourceLang) + '</div>' +
      '<div class="papp-trans-text">' + PAU.esc(latest.from) + '</div></div>';
    h += '<div style="margin:0 16px;border-top:1px solid rgba(255,255,255,.06)"></div>';
    h += '<div class="papp-trans-card"><div class="papp-trans-label">' + PAU.esc(latest.targetLang) + '</div>' +
      '<div class="papp-trans-text papp-trans-result">' + PAU.esc(latest.to) + '</div></div>';

    // 最近紀錄
    h += '<div class="papp-section">Recent</div>';
    list.forEach(function (r) {
      h += '<div class="papp-item" onclick="openTranslatorDetail(\'' + PAU.escAttr(r.id) + '\')" style="align-items:flex-start;cursor:pointer;-webkit-tap-highlight-color:transparent">' +
        '<div style="flex-shrink:0;width:28px;height:28px;border-radius:6px;background:#1c1c1e;display:flex;align-items:center;justify-content:center;font-size:9px;color:rgba(255,255,255,.3);font-weight:600">' +
          PAU.esc(String(r.targetLang || '').slice(0, 3).toUpperCase()) +
        '</div>' +
        '<div class="papp-item-content">' +
          '<div class="papp-item-name" style="font-size:14px">' + PAU.esc(r.from) + '</div>' +
          '<div class="papp-item-sub" style="font-size:13px">' + PAU.esc(r.to) + '</div>' +
        '</div></div>';
    });
    return h;
  }

  function _ptrBuildPrompt(ctx) {
    return PAU.ctxPrompt('You are generating the TRANSLATOR app of a fictional phone owner.', ctx) +
      '=== TASK ===\n' +
      'Generate 6-10 recent translations the owner made.\n\n' +
      'GROUNDING:\n' +
      '  - The language pair MUST fit the owner\'s native language and what they study/need.\n' +
      '  - Phrases should come from MEMORY / RECENT iMESSAGE when possible\n' +
      '    (things they wanted to say to the user, travel phrases, work phrases).\n' +
      '  - Keep translations accurate.\n\n' +
      'EACH TRANSLATION:\n' +
      '  - "sourceLang" : e.g. "Japanese" / "English" / "Korean"\n' +
      '  - "targetLang" : e.g. "English" / "Chinese" / "Japanese"\n' +
      '  - "from"       : original phrase\n' +
      '  - "to"         : translation\n' +
      '  - "context"    : 1 sentence — why they looked this phrase up\n' +
      '  - "note"       : 1 private sentence about it, or ""\n' +
      '  - "daysAgo"    : 0 ~ 60\n\n' +
      'Use the SAME language pair for most entries (like a real translator history).\n\n' +
      PAU.langRule() + '\n' +
      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "translations": [\n' +
      '    { "sourceLang": "Japanese", "targetLang": "English", "from": "会いたい", "to": "I miss you", "context": "想傳給他但怕太直接。", "note": "", "daysAgo": 1 }\n' +
      '  ]\n' +
      '}\n';
  }

  function _ptrNormalize(obj, ownerCharId) {
    var now = Date.now();
    var DAY = 86400000;
    var out = [];
    (Array.isArray(obj.translations) ? obj.translations : []).forEach(function (t, i) {
      if (!t || !t.from) return;
      var daysAgo = parseFloat(t.daysAgo);
      if (!isFinite(daysAgo) || daysAgo < 0) daysAgo = Math.random() * 14;
      out.push({
        id: 'trans_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'trans',
        sourceLang: (t.sourceLang != null) ? String(t.sourceLang).trim() : 'Unknown',
        targetLang: (t.targetLang != null) ? String(t.targetLang).trim() : 'Unknown',
        from: String(t.from).trim(),
        to: (t.to != null) ? String(t.to).trim() : '',
        context: (t.context != null) ? String(t.context).trim() : '',
        note: (t.note != null) ? String(t.note).trim() : '',
        timestamp: now - daysAgo * DAY
      });
    });
    return out;
  }

  // ══════════════════════════════════════════════
  //  詳情頁
  // ══════════════════════════════════════════════
  function _ptrDetailHTML(r) {
    var h = '';
    h += PDetail.hero(r.id || r.from, r.sourceLang + ' \u2192 ' + r.targetLang);
    h += PDetail.meta([
      { label: 'From', value: r.sourceLang || '' },
      { label: 'To', value: r.targetLang || '' },
      { label: 'Time', value: PDetail.fmtDate(r.timestamp, true) }
    ]);
    h += PDetail.text('\u539F\u6587', r.from);
    h += PDetail.text('\u8B6F\u6587', r.to);
    if (r.context) h += PDetail.quote('\u70BA\u4EC0\u9EBC\u67E5\u9019\u53E5', r.context);
    if (r.note) h += PDetail.quote('\u5099\u8A3B', r.note);
    if (!r.context && !r.note) h += PDetail.hint('\u91CD\u65B0\u751F\u6210\u53EF\u7372\u5F97\u66F4\u591A\u7D30\u7BC0');
    return h;
  }

  window.openTranslatorDetail = function (id) {
    var r = PDetail.byId(_ptrGet(PAU.ownerCharId()), id);
    if (!r) { showToast('Translation not found'); return; }
    PDetail.open({ appId: 'translator', title: r.from, bodyHTML: _ptrDetailHTML(r) });
  };

  window.rollTranslatorData = function () {
    return PAU.generate({
      appId: 'translator', stateKey: 'translatorData',
      makePrompt: _ptrBuildPrompt, normalize: _ptrNormalize,
      loadingText: 'Translating...', chatLimit: 30
    });
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.translator = function () {
      PAU.injectDice('rollTranslatorData');
      return _ptrBuildListHTML(PAU.ownerCharId());
    };
  }

  window.__ptrTest = { buildListHTML: _ptrBuildListHTML, buildPrompt: _ptrBuildPrompt, normalize: _ptrNormalize };
  console.log('[phone-translator.js] loaded');
})();
