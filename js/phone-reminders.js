// ==========================================================
//  PHONE REMINDERS APP
//  真資料版：骰子 + AI 生成（清單 + 待辦，深度掛載記憶/聊天/世界書）
// ==========================================================

;(function () {
  'use strict';

  var _premindColors = {
    blue: 'rgba(10,132,255,.6)',
    orange: 'rgba(255,159,10,.6)',
    green: 'rgba(48,209,88,.6)',
    red: 'rgba(255,69,58,.5)',
    purple: 'rgba(175,130,255,.6)',
    gray: 'rgba(255,255,255,.3)'
  };

  function _premindEscape(s) {
    if (typeof esc === 'function') return esc(String(s == null ? '' : s));
    return String(s == null ? '' : s);
  }
  function _premindEscAttr(s) {
    return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
  }
  function _premindOwnerCharId() {
    if (typeof _pmsgOwnerCharId === 'function') {
      try { var id = _pmsgOwnerCharId(); if (id) return id; } catch (e) {}
    }
    if (typeof state !== 'undefined' && state.phoneCharId) return state.phoneCharId;
    return '__no_owner__';
  }
  function _premindOwnerChar() {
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

  function _premindGetLists(ownerCharId) {
    return (state.remindersData || []).filter(function (x) {
      return x && x.ownerCharId === ownerCharId && x.type === 'list';
    });
  }
  function _premindGetItems(ownerCharId) {
    return (state.remindersData || []).filter(function (x) {
      return x && x.ownerCharId === ownerCharId && x.type === 'item';
    });
  }
  function _premindFindItem(id) {
    var arr = state.remindersData || [];
    for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].id === id) return arr[i];
    return null;
  }

  var _premindSvgCheck = '<svg viewBox="0 0 20 20" style="width:20px;height:20px;flex-shrink:0"><circle cx="10" cy="10" r="8" stroke="rgba(255,255,255,.15)" fill="none" stroke-width="1.5"/></svg>';
  var _premindSvgChecked = '<svg viewBox="0 0 20 20" style="width:20px;height:20px;flex-shrink:0"><circle cx="10" cy="10" r="8" stroke="rgba(48,209,88,.5)" fill="rgba(48,209,88,.12)" stroke-width="1.5"/><path d="M7 10l2.5 2.5L14 8" stroke="rgba(48,209,88,.7)" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function _premindItemRow(item) {
    var h = '<div class="papp-remind-item' + (item.done ? ' papp-remind-done' : '') + '" ' +
      'onclick="openReminderDetail(\'' + _premindEscAttr(item.id) + '\')" ' +
      'style="cursor:pointer;-webkit-tap-highlight-color:transparent">';
    h += '<span style="display:flex;flex-shrink:0" onclick="event.stopPropagation();preminderToggle(\'' + _premindEscAttr(item.id) + '\')">' +
      (item.done ? _premindSvgChecked : _premindSvgCheck) + '</span>';
    h += '<div class="papp-item-content">';
    h += '<div class="papp-remind-text">' + _premindEscape(item.text) + '</div>';
    h += '<div class="papp-remind-meta">' + _premindEscape(item.dueLabel || '') +
      (item.priority === 'high' ? ' \u00B7 High Priority' : '') +
      (item.list ? ' \u00B7 ' + _premindEscape(item.list) : '') +
      '</div>';
    h += '</div>';
    h += '</div>';
    return h;
  }

  function _premindBuildListHTML(ownerCharId) {
    var lists = _premindGetLists(ownerCharId);
    var items = _premindGetItems(ownerCharId);

    if (!items.length && !lists.length) {
      return '<div style="padding:60px 20px;text-align:center">' +
        '<svg viewBox="0 0 48 48" width="56" height="56" stroke="rgba(255,255,255,.3)" fill="none" stroke-width="1.2" style="margin-bottom:12px">' +
          '<rect x="8" y="6" width="32" height="36" rx="3"/><path d="M14 16h4v4h-4zM14 26h4v4h-4zM22 18h12M22 28h12"/>' +
        '</svg>' +
        '<div style="color:rgba(255,255,255,.5);font-size:15px">No reminders yet</div>' +
        '<div style="color:rgba(255,255,255,.3);font-size:13px;margin-top:6px">Tap the dice icon to generate</div>' +
        '</div>';
    }

    var today = [], upcoming = [], completed = [];
    items.forEach(function (it) {
      if (it.done) { completed.push(it); return; }
      if ((it.dueInDays || 0) <= 0) today.push(it);
      else upcoming.push(it);
    });
    today.sort(function (a, b) { return (a.dueInDays || 0) - (b.dueInDays || 0); });
    upcoming.sort(function (a, b) { return (a.dueInDays || 0) - (b.dueInDays || 0); });

    var h = '';
    // ── 統計 ──
    h += '<div class="papp-remind-summary">' +
      '<div class="papp-remind-sum-card"><div class="papp-remind-sum-count" style="color:rgba(10,132,255,.8)">' + today.length + '</div><div class="papp-remind-sum-label">Today</div></div>' +
      '<div class="papp-remind-sum-card"><div class="papp-remind-sum-count" style="color:rgba(255,159,10,.8)">' + upcoming.length + '</div><div class="papp-remind-sum-label">Scheduled</div></div>' +
      '<div class="papp-remind-sum-card"><div class="papp-remind-sum-count" style="color:rgba(255,255,255,.5)">' + items.length + '</div><div class="papp-remind-sum-label">All</div></div>' +
      '<div class="papp-remind-sum-card"><div class="papp-remind-sum-count" style="color:rgba(48,209,88,.8)">' + completed.length + '</div><div class="papp-remind-sum-label">Completed</div></div>' +
      '</div>';

    // ── 清單 ──
    if (lists.length) {
      h += '<div class="papp-section" style="padding-top:8px">My Lists</div>';
      lists.forEach(function (l) {
        var count = items.filter(function (it) { return it.list === l.name; }).length;
        var color = _premindColors[l.color] || _premindColors.gray;
        h += '<div class="papp-item"><div class="papp-remind-list-dot" style="background:' + color + '"></div>' +
          '<div class="papp-item-content"><div class="papp-item-name">' + _premindEscape(l.name) + '</div></div>' +
          '<span style="font-size:14px;color:rgba(255,255,255,.25);margin-right:4px">' + count + '</span>' +
          '<span class="papp-item-chevron">&gt;</span></div>';
      });
    }

    // ── 今日 ──
    h += '<div class="papp-section">Today</div>';
    if (!today.length) {
      h += '<div style="padding:12px 16px;color:rgba(255,255,255,.25);font-size:13px">Nothing due today</div>';
    } else {
      today.forEach(function (it) { h += _premindItemRow(it); });
    }

    // ── 待辦 ──
    if (upcoming.length) {
      h += '<div class="papp-section">Upcoming</div>';
      upcoming.forEach(function (it) { h += _premindItemRow(it); });
    }

    // ── 已完成 ──
    if (completed.length) {
      h += '<div class="papp-section">Completed</div>';
      completed.slice(0, 12).forEach(function (it) { h += _premindItemRow(it); });
    }

    return h;
  }

  window.preminderToggle = function (id) {
    var item = _premindFindItem(id);
    if (!item) return;
    item.done = !item.done;
    if (typeof saveState === 'function') saveState();
    _premindRerender();
  };

  function _premindInjectDiceBtn() {
    var hr = document.querySelector('#phoneAppPage .papp-header-right');
    if (!hr) return;
    hr.innerHTML =
      '<button class="pmsg-dice-btn" onclick="rollRemindersData()" title="Generate Reminders">' +
        '<svg viewBox="0 0 20 20" width="20" height="20" stroke="#0a84ff" fill="none" ' +
        'stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' +
          '<rect x="2.5" y="2.5" width="15" height="15" rx="2.5"/>' +
          '<circle cx="7" cy="7" r="1.3" fill="#0a84ff" stroke="none"/>' +
          '<circle cx="10" cy="10" r="1.3" fill="#0a84ff" stroke="none"/>' +
          '<circle cx="13" cy="13" r="1.3" fill="#0a84ff" stroke="none"/>' +
        '</svg>' +
      '</button>';
  }

  function _premindRerender() {
    var ownerCharId = _premindOwnerCharId();
    var pageEl = document.getElementById('phoneAppPage');
    if (!pageEl) return;
    var bodyEl = pageEl.querySelector('.papp-body');
    if (!bodyEl) return;
    bodyEl.innerHTML = _premindBuildListHTML(ownerCharId);
    setTimeout(_premindInjectDiceBtn, 0);
  }

  // ══════════════════════════════════════════════
  //  Prompt
  // ══════════════════════════════════════════════
  function _premindBuildPrompt(ctx) {
    return 'You are generating the REMINDERS app of a fictional phone owner.\n' +
      'The phone owner is "' + ctx.ownerName + '".\n\n' +

      '=== PHONE OWNER ===\n' + ctx.ownerBlock + '\n' +

      (ctx.userBlock ? '=== USER ===\n' + ctx.userBlock + '\n' : '') +

      (ctx.worldBlock ? '=== WORLD SETTING ===\n' + ctx.worldBlock + '\n\n' : '') +

      (ctx.memoryBlock ? '=== MEMORY (long-term & recent) ===\n' + ctx.memoryBlock + '\n\n' : '') +

      (ctx.chatHistoryBlock ? ctx.chatHistoryBlock + '\n' : '') +

      '=== TASK ===\n' +
      'Generate 2-4 lists and 8-20 reminder items.\n\n' +

      'CRITICAL — GROUNDING:\n' +
      '  - Items MUST be consistent with MEMORY and RECENT iMESSAGE.\n' +
      '  - Include things the owner promised to do for/with the user, dates, anniversaries, plans.\n' +
      '  - Include mundane daily tasks that fit the persona (work, study, chores, health).\n' +
      '  - Mix done / upcoming items.\n' +
      '  - If memory/chat is empty, write plausible reminders that fit the persona.\n\n' +

      'LISTS — each:\n' +
      '  - "name"  : list name (owner\'s native language)\n' +
      '  - "color" : one of "blue" | "orange" | "green" | "red" | "purple"\n\n' +

      'ITEMS — each:\n' +
      '  - "list"      : one of the list names above\n' +
      '  - "text"      : the task (owner\'s native language)\n' +
      '  - "dueInDays" : integer, negative = overdue, 0 = today, positive = future\n' +
      '  - "dueLabel"  : human label, e.g. "09:00", "Tomorrow 18:00", "Thu 09:00"\n' +
      '  - "priority"  : "high" | "none"\n' +
      '  - "note"      : 1 private sentence — why this matters, or ""\n' +
      '  - "done"      : true | false\n\n' +

      'LANGUAGE RULE:\n' +
      '  - Write in the owner\'s native language.\n' +
      '  - If native language is NOT Chinese: native text FIRST, Chinese translation\n' +
      '    in parentheses on the SAME line. Example: "返事を返す (回覆)"\n' + // i18n-ignore
      '  - If native language IS Chinese: pure Chinese, no translation.\n\n' +

      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "lists": [\n' +
      '    { "name": "Personal", "color": "blue" },\n' +
      '    { "name": "Work", "color": "orange" }\n' +
      '  ],\n' +
      '  "items": [\n' +
      '    {\n' +
      '      "list": "Personal",\n' +
      '      "text": "彼女に返事を返す (回覆她)",\n' +
      '      "dueInDays": 0,\n' +
      '      "dueLabel": "21:00",\n' +
      '      "priority": "high",\n' +
      '      "note": "…",\n' +
      '      "done": false\n' +
      '    }\n' +
      '  ]\n' +
      '}\n';
  }

  function _premindParseJSON(raw) {
    if (!raw || typeof raw !== 'string') return null;
    var cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '');
    var m = cleaned.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try { return JSON.parse(m[0]); } catch (e) {}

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

  async function _premindGenerateAll(ownerCharId) {
    var ownerChar = _premindOwnerChar();
    if (!ownerChar) { console.warn('[rollRemindersData] 無手機主人'); return null; }

    var api = state.apis && state.apis.find(function (a) { return a.id === state.activeApiId; });
    if (!api || !api.url) { showToast('Please configure API first'); return null; }

    var ctx = await phonePrefetchContext(ownerChar, { chatLimit: 30 });
    var prompt = _premindBuildPrompt(ctx);
    console.log('[rollRemindersData] prompt 長度:', prompt.length,
      '| 記憶:', !!ctx.memoryBlock, '| 聊天:', !!ctx.chatHistoryBlock, '| 世界書:', !!ctx.worldBlock);

    var rawReply;
    try { rawReply = await sendChat(api, [{ role: 'user', content: prompt }]); }
    catch (e) { console.error('[rollRemindersData] API error:', e); if (!apiErrorWasShown(e)) showToast('Error: ' + (e.message || String(e))); return null; }

    var obj = _premindParseJSON(rawReply);
    if (!obj || !Array.isArray(obj.items) || !obj.items.length) {
      console.warn('[rollRemindersData] 無法解析 items');
      return null;
    }

    var now = Date.now();
    var out = [];
    var listNames = [];

    // lists
    var rawLists = Array.isArray(obj.lists) ? obj.lists : [];
    rawLists.forEach(function (l, i) {
      if (!l || !l.name) return;
      var color = String(l.color || 'blue').toLowerCase();
      if (!_premindColors[color]) color = 'blue';
      listNames.push(String(l.name).trim());
      out.push({
        id: 'remind_list_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'list',
        name: String(l.name).trim(),
        color: color
      });
    });

    // items
    obj.items.forEach(function (it, i) {
      if (!it || !it.text) return;
      var listName = (it.list != null) ? String(it.list).trim() : (listNames[0] || 'Personal');
      if (listNames.indexOf(listName) < 0) listName = listNames[0] || 'Personal';

      var dueInDays = parseInt(it.dueInDays, 10);
      if (!isFinite(dueInDays)) dueInDays = 0;
      if (dueInDays < -365) dueInDays = -365;
      if (dueInDays > 365) dueInDays = 365;

      var priority = (String(it.priority || '').toLowerCase() === 'high') ? 'high' : 'none';

      out.push({
        id: 'remind_item_' + ownerCharId + '_' + now + '_' + i + '_' + Math.random().toString(36).substr(2, 4),
        ownerCharId: ownerCharId,
        type: 'item',
        text: String(it.text).trim(),
        list: listName,
        dueInDays: dueInDays,
        dueLabel: (it.dueLabel != null) ? String(it.dueLabel).trim() : '',
        priority: priority,
        note: (it.note != null) ? String(it.note).trim() : '',
        done: !!it.done
      });
    });

    console.log('[rollRemindersData] 生成完成:', out.filter(function (x) { return x.type === 'item'; }).length, '項待辦', // i18n-ignore
      '|', listNames.length, '個清單'); // i18n-ignore
    return out;
  }

  // ══════════════════════════════════════════════
  //  詳情頁
  // ══════════════════════════════════════════════
  function _premindDetailHTML(item) {
    var h = '';
    h += PDetail.hero(item.id || item.text, item.list || '');
    h += PDetail.meta([
      { label: 'List', value: item.list || '' },
      { label: 'Due', value: item.dueLabel || '' },
      { label: 'Priority', value: item.priority === 'high' ? 'High' : 'Normal' },
      { label: 'Status', value: item.done ? 'Completed' : 'Open' }
    ]);
    if (item.note) h += PDetail.quote('\u70BA\u4EC0\u9EBC\u91CD\u8981', item.note);
    if (!item.note) h += PDetail.hint('\u91CD\u65B0\u751F\u6210\u53EF\u7372\u5F97\u66F4\u591A\u7D30\u7BC0');
    return h;
  }

  window.openReminderDetail = function (id) {
    var item = _premindFindItem(id);
    if (!item) { showToast('Reminder not found'); return; }
    PDetail.open({ appId: 'reminders', title: item.text, bodyHTML: _premindDetailHTML(item) });
  };

  window.rollRemindersData = async function () {
    var ownerCharId = _premindOwnerCharId();
    if (ownerCharId === '__no_owner__') { showToast('No character selected'); return; }

    var bodyEl = document.querySelector('#phoneAppPage .papp-body');
    if (bodyEl) {
      bodyEl.innerHTML = '<div class="pmsg-loading"><div class="pmsg-loading-dots"><span></span><span></span><span></span></div><p style="font-size:14px">Generating reminders...</p></div>';
    }

    var before = (state.remindersData || []).length;
    state.remindersData = (state.remindersData || []).filter(function (x) { return x.ownerCharId !== ownerCharId; });
    console.log('[rollRemindersData] 清空舊資料:', before, '\u2192', state.remindersData.length);

    var data = await _premindGenerateAll(ownerCharId);
    if (!data || !data.length) { showToast('Generation failed'); openPhoneApp('reminders'); return; }

    data.forEach(function (x) { state.remindersData.push(x); });
    saveState();
    openPhoneApp('reminders');
    showToast('Generated ' + data.filter(function (x) { return x.type === 'item'; }).length + ' reminders');
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.reminders = function (charName) {
      setTimeout(_premindInjectDiceBtn, 0);
      return _premindBuildListHTML(_premindOwnerCharId());
    };
  } else {
    console.warn('[phone-reminders.js] PHONE_APP_RENDERERS 未定義');
  }

  window.__premindTest = {
    buildListHTML: _premindBuildListHTML,
    buildPrompt: _premindBuildPrompt,
    generateAll: _premindGenerateAll,
    parseJSON: _premindParseJSON
  };

  console.log('[phone-reminders.js] loaded');
})();
