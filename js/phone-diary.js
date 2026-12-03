// ==========================================================
//  PHONE DIARY APP
//  真資料版：骰子 + AI 生成（深度掛載 記憶 / 最近聊天 / 世界書）
// ==========================================================

;(function () {
  'use strict';

  var _pdiaryMoods = ['great', 'good', 'neutral', 'low', 'bad'];
  var _pdiaryMoodColors = {
    great: 'rgba(48,209,88,.6)',
    good: 'rgba(10,132,255,.6)',
    neutral: 'rgba(255,255,255,.28)',
    low: 'rgba(255,159,10,.5)',
    bad: 'rgba(255,69,58,.5)'
  };
  var _pdiaryMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function _pdiaryEscape(s) {
    if (typeof esc === 'function') return esc(String(s == null ? '' : s));
    return String(s == null ? '' : s);
  }
  function _pdiaryEscAttr(s) {
    return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
  }
  function _pdiaryOwnerCharId() {
    if (typeof _pmsgOwnerCharId === 'function') {
      try { var id = _pmsgOwnerCharId(); if (id) return id; } catch (e) {}
    }
    if (typeof state !== 'undefined' && state.phoneCharId) return state.phoneCharId;
    return '__no_owner__';
  }
  function _pdiaryOwnerChar() {
    if (typeof _pmsgResolveOwnerCharacter === 'function') {
      try { var c = _pmsgResolveOwnerCharacter(); if (c) return c; } catch (e) {}
    }
    if (typeof state !== 'undefined' && state.phoneCharId && Array.isArray(state.characters)) {
      for (var i = 0; i < state.characters.length; i++) {
        if (state.characters[i] && state.characters[i].id === state.phoneCharId) return state.characters[i];
      }
    }
    return null;
  }

  // ══════════════════════════════════════════════
  //  資料存取
  // ══════════════════════════════════════════════
  function _pdiaryGetEntries(ownerCharId) {
    return (state.diaryData || []).filter(function (e) {
      return e && e.ownerCharId === ownerCharId && e.type === 'entry';
    }).sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
  }
  function _pdiaryFindById(id) {
    var arr = state.diaryData || [];
    for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].id === id) return arr[i];
    return null;
  }

  // ══════════════════════════════════════════════
  //  列表 HTML
  // ══════════════════════════════════════════════
  function _pdiaryEmptyHTML() {
    return '<div style="padding:60px 20px;text-align:center">' +
      '<svg viewBox="0 0 48 48" width="56" height="56" stroke="rgba(255,255,255,.3)" fill="none" stroke-width="1.2" style="margin-bottom:12px">' +
        '<rect x="8" y="6" width="32" height="36" rx="3"/>' +
        '<path d="M8 6h8v36H8M20 16h14M20 22h14M20 28h10"/>' +
      '</svg>' +
      '<div style="color:rgba(255,255,255,.5);font-size:15px">Diary is empty</div>' +
      '<div style="color:rgba(255,255,255,.3);font-size:13px;margin-top:6px">Tap the dice icon to write entries</div>' +
      '</div>';
  }

  function _pdiaryBuildListHTML(ownerCharId) {
    var entries = _pdiaryGetEntries(ownerCharId);
    if (!entries.length) return _pdiaryEmptyHTML();

    var now = new Date();
    var cm = _pdiaryMonths[now.getMonth()];
    var cy = now.getFullYear();
    var monthCount = entries.filter(function (e) {
      var d = new Date(e.timestamp || Date.now());
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }).length;

    var h = '';
    h += '<div style="padding:20px 16px 8px;text-align:center">' +
      '<div style="font-size:22px;font-weight:600;color:#fff">' + cm + ' ' + cy + '</div>' +
      '<div style="font-size:13px;color:rgba(255,255,255,.3);margin-top:4px">' +
        monthCount + ' entries this month \u00B7 ' + entries.length + ' total' +
      '</div>' +
    '</div>';

    // 情緒點列（最近 12 筆）
    var dots = entries.slice(0, 12);
    if (dots.length) {
      h += '<div class="papp-diary-mood-bar" style="padding-top:4px">';
      dots.forEach(function (e) {
        var c = _pdiaryMoodColors[e.mood] || _pdiaryMoodColors.neutral;
        h += '<div class="papp-diary-mood-dot" style="background:' + c + '"></div>';
      });
      h += '</div>';
    }

    entries.forEach(function (e) {
      var d = new Date(e.timestamp || Date.now());
      var day = d.getDate();
      var mon = _pdiaryMonths[d.getMonth()];
      var c = _pdiaryMoodColors[e.mood] || _pdiaryMoodColors.neutral;
      var wc = (typeof e.wordCount === 'number') ? e.wordCount
        : String(e.content || '').replace(/\s/g, '').length;

      h += '<div class="papp-diary-entry" onclick="openDiaryDetail(\'' + _pdiaryEscAttr(e.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent">';
      h += '<div class="papp-diary-date"><div class="papp-diary-day">' + day + '</div><div class="papp-diary-month">' + mon + '</div></div>';
      h += '<div class="papp-diary-content">';
      h += '<div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">' +
        '<div class="papp-diary-mood-indicator" style="background:' + c + '"></div>' +
        '<span class="papp-item-name">' + _pdiaryEscape(e.title || '') + '</span>' +
      '</div>';
      h += '<div class="papp-item-sub" style="white-space:normal">' + _pdiaryEscape(e.preview || '') + '</div>';
      h += '<div style="font-size:11px;color:rgba(255,255,255,.15);margin-top:4px">' + wc + ' words \u00B7 tap to read</div>';
      h += '</div>';
      h += '</div>';
    });

    return h;
  }

  window.pdiaryToggleEntry = function (id) {
    var el = document.getElementById('pdiary-exp-' + id);
    if (!el) return;
    el.style.display = (el.style.display === 'none' || !el.style.display) ? 'block' : 'none';
  };

  // ══════════════════════════════════════════════
  //  骰子按鈕 + 主渲染
  // ══════════════════════════════════════════════
  function _pdiaryInjectDiceBtn() {
    var hr = document.querySelector('#phoneAppPage .papp-header-right');
    if (!hr) return;
    hr.innerHTML =
      '<button class="pmsg-dice-btn" onclick="rollDiaryData()" title="Generate Diary">' +
        '<svg viewBox="0 0 20 20" width="20" height="20" stroke="#0a84ff" fill="none" ' +
        'stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' +
          '<rect x="2.5" y="2.5" width="15" height="15" rx="2.5"/>' +
          '<circle cx="7" cy="7" r="1.3" fill="#0a84ff" stroke="none"/>' +
          '<circle cx="10" cy="10" r="1.3" fill="#0a84ff" stroke="none"/>' +
          '<circle cx="13" cy="13" r="1.3" fill="#0a84ff" stroke="none"/>' +
        '</svg>' +
      '</button>';
  }

  function _pdiaryRerender() {
    var ownerCharId = _pdiaryOwnerCharId();
    var pageEl = document.getElementById('phoneAppPage');
    if (!pageEl) return;
    var bodyEl = pageEl.querySelector('.papp-body');
    if (!bodyEl) return;
    bodyEl.innerHTML = _pdiaryBuildListHTML(ownerCharId);
    setTimeout(_pdiaryInjectDiceBtn, 0);
  }

  // ══════════════════════════════════════════════
  //  Prompt
  // ══════════════════════════════════════════════
  function _pdiaryBuildPrompt(ctx, todayStr) {
    return 'You are writing the PRIVATE DIARY of a fictional phone owner.\n' +
      'The phone owner is "' + ctx.ownerName + '". Today is ' + todayStr + '.\n\n' +

      '=== PHONE OWNER ===\n' + ctx.ownerBlock + '\n' +

      (ctx.userBlock ? '=== USER ===\n' + ctx.userBlock + '\n' : '') +

      (ctx.worldBlock ? '=== WORLD SETTING ===\n' + ctx.worldBlock + '\n\n' : '') +

      (ctx.memoryBlock ? '=== MEMORY (long-term & recent) ===\n' + ctx.memoryBlock + '\n\n' : '') +

      (ctx.chatHistoryBlock ? ctx.chatHistoryBlock + '\n' : '') +

      '=== TASK ===\n' +
      'Write 6-12 diary entries. They are the owner\'s PRIVATE first-person journal.\n\n' +

      'CRITICAL — GROUNDING:\n' +
      '  - Every entry MUST be consistent with the MEMORY and RECENT iMESSAGE above.\n' +
      '  - Reflect what actually happened between the owner and the user recently\n' +
      '    (events, promises, dates, moods, arguments, sweet moments).\n' +
      '  - Include the owner\'s private feelings they would NEVER say out loud.\n' +
      '  - If memory/chat is empty, write plausible daily entries that fit the persona.\n\n' +

      'SPREAD:\n' +
      '  - at least 2 entries within the last 3 days\n' +
      '  - the rest within the last 3 weeks\n\n' +

      'EACH ENTRY:\n' +
      '  - "daysAgo"  : number (0 = today)\n' +
      '  - "title"    : short title (owner\'s native language)\n' +
      '  - "preview"  : first 30-60 chars of the content (same language)\n' +
      '  - "content"  : full entry, 100-400 chars, first person, emotional and concrete\n' +
      '  - "mood"     : one of "great" | "good" | "neutral" | "low" | "bad"\n' +
      '  - "moodNote" : 1 private sentence about the mood behind this entry, or ""\n\n' +

      'LANGUAGE RULE:\n' +
      '  - Write in the owner\'s native language.\n' +
      '  - If native language is NOT Chinese: native text FIRST, Chinese translation\n' +
      '    in parentheses on the SAME line. Example: "会いたい (想见你)"\n' + // i18n-ignore
      '  - If native language IS Chinese: pure Chinese, no translation.\n\n' +

      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "entries": [\n' +
      '    {\n' +
      '      "daysAgo": 0,\n' +
      '      "title": "会いたい (想见你)",\n' +
      '      "preview": "今日は一日中、あなたのことを考えていた…",\n' +
      '      "content": "今日は一日中、あなたのことを考えていた。 (今天一整天都在想你。)\\n...",\n' +
      '      "mood": "good",\n' +
      '      "moodNote": "..."\n' +
      '    }\n' +
      '  ]\n' +
      '}\n';
  }

  // ══════════════════════════════════════════════
  //  AI 解析
  // ══════════════════════════════════════════════
  function _pdiaryParseJSON(raw) {
    if (!raw || typeof raw !== 'string') return null;
    var cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '');
    var m = cleaned.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try { return JSON.parse(m[0]); } catch (e) {}

    // 截斷補救
    var startIdx = cleaned.indexOf('{');
    if (startIdx >= 0) {
      var body = cleaned.slice(startIdx);
      for (var cut = body.length; cut > 0; cut -= 50) {
        var probe = body.slice(0, cut);
        var opens = (probe.match(/\[/g) || []).length - (probe.match(/\]/g) || []).length;
        var bopens = (probe.match(/\{/g) || []).length - (probe.match(/\}/g) || []).length;
        for (var q = 0; q < opens; q++) probe += ']';
        for (var w = 0; w < bopens; w++) probe += '}';
        try { return JSON.parse(probe); } catch (e2) {}
      }
    }
    return null;
  }

  async function _pdiaryGenerateAll(ownerCharId) {
    var ownerChar = _pdiaryOwnerChar();
    if (!ownerChar) { console.warn('[rollDiaryData] 無手機主人'); return null; }

    var api = state.apis && state.apis.find(function (a) { return a.id === state.activeApiId; });
    if (!api || !api.url) { showToast('Please configure API first'); return null; }

    // ★ 統一上下文：人設 / 聊天 / 記憶 / 世界書
    var ctx = await phonePrefetchContext(ownerChar, { chatLimit: 30 });

    var now = new Date();
    var todayStr = now.getFullYear() + '-' + ('' + (now.getMonth() + 1)).padStart(2, '0') + '-' + ('' + now.getDate()).padStart(2, '0');

    var prompt = _pdiaryBuildPrompt(ctx, todayStr);
    console.log('[rollDiaryData] prompt 長度:', prompt.length,
      '| 記憶:', !!ctx.memoryBlock, '| 聊天:', !!ctx.chatHistoryBlock, '| 世界書:', !!ctx.worldBlock);

    var rawReply;
    try { rawReply = await sendChat(api, [{ role: 'user', content: prompt }]); }
    catch (e) { console.error('[rollDiaryData] API error:', e); if (!apiErrorWasShown(e)) showToast('Error: ' + (e.message || String(e))); return null; }

    var obj = _pdiaryParseJSON(rawReply);
    if (!obj || !Array.isArray(obj.entries) || obj.entries.length === 0) {
      console.warn('[rollDiaryData] 無法解析 entries');
      return null;
    }

    var nowTs = Date.now();
    var DAY = 86400000;
    var out = [];

    obj.entries.forEach(function (e, i) {
      if (!e) return;
      var daysAgo = parseFloat(e.daysAgo);
      if (!isFinite(daysAgo) || daysAgo < 0) daysAgo = Math.random() * 21;
      if (daysAgo > 90) daysAgo = 90;

      var content = (e.content != null) ? String(e.content).trim() : '';
      if (!content) return;

      var mood = String(e.mood || 'neutral').toLowerCase();
      if (_pdiaryMoods.indexOf(mood) < 0) mood = 'neutral';

      var preview = (e.preview != null) ? String(e.preview).trim() : '';
      if (!preview) preview = content.slice(0, 60).replace(/\n/g, ' ');

      var ts = nowTs - daysAgo * DAY;
      var d = new Date(ts);
      var dateStr = d.getFullYear() + '-' + ('' + (d.getMonth() + 1)).padStart(2, '0') + '-' + ('' + d.getDate()).padStart(2, '0');

      out.push({
        id: 'diary_' + ownerCharId + '_' + Date.now() + '_' + i + '_' + Math.random().toString(36).substr(2, 4),
        ownerCharId: ownerCharId,
        type: 'entry',
        title: (e.title != null) ? String(e.title).trim() : 'Entry',
        preview: preview,
        content: content,
        mood: mood,
        moodNote: (e.moodNote != null) ? String(e.moodNote).trim() : '',
        date: dateStr,
        timestamp: ts,
        wordCount: content.replace(/\s/g, '').length
      });
    });

    out.sort(function (a, b) { return b.timestamp - a.timestamp; });
    console.log('[rollDiaryData] 生成完成:', out.length, '則日記');
    return out;
  }

  // ══════════════════════════════════════════════
  //  骰子主入口
  // ══════════════════════════════════════════════
  // ══════════════════════════════════════════════
  //  詳情頁
  // ══════════════════════════════════════════════
  function _pdiaryDetailHTML(e) {
    var wc = (typeof e.wordCount === 'number') ? e.wordCount : String(e.content || '').replace(/\s/g, '').length;
    var h = '';
    h += PDetail.hero(e.id || e.title, wc + ' words');
    h += PDetail.meta([
      { label: 'Date', value: e.date || PDetail.fmtDate(e.timestamp) },
      { label: 'Mood', value: e.mood || '' },
      { label: 'Words', value: wc + '' }
    ]);
    h += PDetail.text('', e.content || '');
    if (e.moodNote) h += PDetail.quote('\u5BEB\u4E0B\u9019\u7BC7\u6642\u7684\u5FC3\u60C5', e.moodNote);
    return h;
  }

  window.openDiaryDetail = function (id) {
    var e = _pdiaryFindById(id);
    if (!e) { showToast('Entry not found'); return; }
    PDetail.open({ appId: 'diary', title: e.title, bodyHTML: _pdiaryDetailHTML(e) });
  };

  window.pdiaryToggleEntry = function () {}; // 舊 API 保留，避免殘留呼叫報錯

  window.rollDiaryData = async function () {
    var ownerCharId = _pdiaryOwnerCharId();
    if (ownerCharId === '__no_owner__') { showToast('No character selected'); return; }

    var bodyEl = document.querySelector('#phoneAppPage .papp-body');
    if (bodyEl) {
      bodyEl.innerHTML = '<div class="pmsg-loading"><div class="pmsg-loading-dots"><span></span><span></span><span></span></div><p style="font-size:14px">Writing diary...</p></div>';
    }

    var before = (state.diaryData || []).length;
    state.diaryData = (state.diaryData || []).filter(function (e) { return e.ownerCharId !== ownerCharId; });
    console.log('[rollDiaryData] 清空舊資料:', before, '\u2192', state.diaryData.length);

    var entries = await _pdiaryGenerateAll(ownerCharId);
    if (!entries || !entries.length) { showToast('Generation failed'); openPhoneApp('diary'); return; }

    entries.forEach(function (e) { state.diaryData.push(e); });
    saveState();
    openPhoneApp('diary');
    showToast('Generated ' + entries.length + ' diary entries');
  };

  // ══════════════════════════════════════════════
  //  註冊
  // ══════════════════════════════════════════════
  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.diary = function (charName) {
      setTimeout(_pdiaryInjectDiceBtn, 0);
      return _pdiaryBuildListHTML(_pdiaryOwnerCharId());
    };
  } else {
    console.warn('[phone-diary.js] PHONE_APP_RENDERERS 未定義');
  }

  window.__pdiaryTest = {
    buildListHTML: _pdiaryBuildListHTML,
    buildPrompt: _pdiaryBuildPrompt,
    generateAll: _pdiaryGenerateAll,
    parseJSON: _pdiaryParseJSON
  };

  console.log('[phone-diary.js] loaded');
})();
