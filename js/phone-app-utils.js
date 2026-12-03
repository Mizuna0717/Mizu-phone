// ==========================================================
//  PHONE APP UTILS — 共用工具層
//  供 Phase 2 / Phase 3 各 App 使用：轉義、主人取用、JSON 解析、
//  骰子按鈕、載入/空狀態、日期/時長、漸層、統一 AI 生成流程
//  載入順序：phone.js → phone-context.js → phone-app-utils.js → phone-*.js
// ==========================================================

;(function () {
  'use strict';

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var GRAD_PALETTE = [
    ['#1b2735', '#090a0f'], ['#2b1b2e', '#0f0a12'],
    ['#1a2b2b', '#080f0f'], ['#2b241b', '#0f0c08'],
    ['#1b1f2e', '#0a0b10'], ['#2e1b24', '#12080c'],
    ['#1e2a1f', '#090f0a'], ['#26262b', '#0c0c0e']
  ];

  function _esc(s) {
    if (s == null) return '';
    if (typeof esc === 'function') return esc(String(s));
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function _escAttr(s) {
    return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
  }
  function _ownerCharId() {
    if (typeof _pmsgOwnerCharId === 'function') {
      try { var id = _pmsgOwnerCharId(); if (id) return id; } catch (e) {}
    }
    if (typeof state !== 'undefined' && state.phoneCharId) return state.phoneCharId;
    return '__no_owner__';
  }
  function _ownerChar() {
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
  function _userName() {
    if (typeof getCurrentUserMaskName === 'function') {
      try { var n = getCurrentUserMaskName(); if (n) return n; } catch (e) {}
    }
    return (state && state.userProfile && state.userProfile.name) || 'User';
  }

  function _parseJSON(raw) {
    if (!raw || typeof raw !== 'string') return null;
    var cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '');
    var m = cleaned.match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch (e) {} }

    var startIdx = cleaned.indexOf('{');
    if (startIdx >= 0) {
      var body = cleaned.slice(startIdx);
      for (var cut = body.length; cut > 0; cut -= 60) {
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

  function _diceHTML(handler) {
    return '<button class="pmsg-dice-btn" onclick="' + handler + '()" title="Generate">' +
      '<svg viewBox="0 0 20 20" width="20" height="20" stroke="#0a84ff" fill="none" ' +
      'stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' +
        '<rect x="2.5" y="2.5" width="15" height="15" rx="2.5"/>' +
        '<circle cx="7" cy="7" r="1.3" fill="#0a84ff" stroke="none"/>' +
        '<circle cx="10" cy="10" r="1.3" fill="#0a84ff" stroke="none"/>' +
        '<circle cx="13" cy="13" r="1.3" fill="#0a84ff" stroke="none"/>' +
      '</svg></button>';
  }
  function _injectDice(handler) {
    setTimeout(function () {
      var hr = document.querySelector('#phoneAppPage .papp-header-right');
      if (hr) hr.innerHTML = _diceHTML(handler);
    }, 0);
  }

  function _loadingHTML(text) {
    return '<div class="pmsg-loading"><div class="pmsg-loading-dots"><span></span><span></span><span></span></div>' +
      '<p style="font-size:14px">' + _esc(text || 'Generating...') + '</p></div>';
  }
  function _emptyHTML(svg, title, sub) {
    return '<div style="padding:60px 20px;text-align:center">' +
      '<svg viewBox="0 0 48 48" width="56" height="56" stroke="rgba(255,255,255,.3)" fill="none" stroke-width="1.2" style="margin-bottom:12px">' +
        (svg || '<rect x="8" y="8" width="32" height="32" rx="3"/>') +
      '</svg>' +
      '<div style="color:rgba(255,255,255,.5);font-size:15px">' + _esc(title || 'Nothing here yet') + '</div>' +
      '<div style="color:rgba(255,255,255,.3);font-size:13px;margin-top:6px">' + _esc(sub || 'Tap the dice icon to generate') + '</div>' +
      '</div>';
  }

  function _fullDate(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    var now = new Date();
    var base = MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
    if (d.toDateString() === now.toDateString()) return 'Today \u00B7 ' + base;
    return base;
  }
  function _shortDate(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    var now = new Date();
    var diff = now.getTime() - d.getTime();
    var DAY = 86400000;
    if (diff < DAY) return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    if (diff < 2 * DAY) return 'Yesterday';
    if (diff < 7 * DAY) return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
    return MONTHS[d.getMonth()] + ' ' + d.getDate();
  }
  function _timeAgo(ts) {
    if (!ts) return '';
    var diff = Date.now() - ts;
    var MIN = 60000, HOUR = 3600000, DAY = 86400000;
    if (diff < MIN) return 'now';
    if (diff < HOUR) return Math.floor(diff / MIN) + 'm';
    if (diff < DAY) return Math.floor(diff / HOUR) + 'h';
    if (diff < 7 * DAY) return Math.floor(diff / DAY) + 'd';
    return _shortDate(ts);
  }
  function _fmtDuration(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return h > 0 ? (h + ':' + p(m) + ':' + p(s)) : (p(m) + ':' + p(s));
  }
  function _parseDuration(v) {
    if (typeof v === 'number' && isFinite(v)) return Math.max(1, Math.round(v));
    var s = String(v == null ? '' : v).trim();
    var m = s.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
    if (m) return (m[3] != null) ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : (+m[1]) * 60 + (+m[2]);
    var n = parseInt(s, 10);
    return (isFinite(n) && n > 0) ? n : 180;
  }

  function _hash(s) {
    var str = String(s == null ? '?' : s), h = 0;
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
    return h;
  }
  function _gradient(seed) {
    var p = GRAD_PALETTE[_hash(seed) % GRAD_PALETTE.length];
    return 'radial-gradient(120% 90% at 30% 10%, rgba(255,255,255,.10), rgba(255,255,255,0) 58%),' +
      'linear-gradient(150deg,' + p[0] + ' 0%,' + p[1] + ' 100%)';
  }
  function _normalizeColors(raw, seed) {
    var out = [];
    if (Array.isArray(raw)) {
      raw.forEach(function (c) {
        var s = String(c == null ? '' : c).trim();
        if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s)) out.push(s);
      });
    }
    if (out.length >= 2) return out.slice(0, 3);
    var p = GRAD_PALETTE[_hash(seed) % GRAD_PALETTE.length];
    if (out.length === 1) return [out[0], p[1]];
    return p;
  }
  function _fillGradient(colors, seed) {
    var c = _normalizeColors(colors, seed);
    var stops = c.map(function (col, i) {
      var pct = (c.length > 1) ? Math.round(i * 100 / (c.length - 1)) : 0;
      return col + ' ' + pct + '%';
    }).join(',');
    return 'radial-gradient(120% 90% at 30% 10%, rgba(255,255,255,.10), rgba(255,255,255,0) 58%),' +
      'linear-gradient(150deg,' + stops + ')';
  }

  function _list(stateKey, ownerCharId) {
    return (state[stateKey] || []).filter(function (x) {
      return x && x.ownerCharId === ownerCharId;
    });
  }

  function _langRule() {
    return 'LANGUAGE RULE:\n' +
      '  - Write in the owner\'s native language.\n' +
      '  - If native language is NOT Chinese: native text FIRST, Chinese translation\n' +
      '    in parentheses on the SAME line. Example: "海に行った (去了海边)"\n' + // i18n-ignore
      '  - If native language IS Chinese: pure Chinese, no translation.\n';
  }
  function _todayStr() {
    var n = new Date();
    return n.getFullYear() + '-' + ('0' + (n.getMonth() + 1)).slice(-2) + '-' + ('0' + n.getDate()).slice(-2);
  }

  // ── 統一的上下文 prompt 前綴 ──
  function _ctxPrompt(header, ctx) {
    return header + '\n\n' +
      '=== PHONE OWNER ===\n' + ctx.ownerBlock + '\n' +
      (ctx.userBlock ? '=== USER ===\n' + ctx.userBlock + '\n' : '') +
      (ctx.worldBlock ? '=== WORLD SETTING ===\n' + ctx.worldBlock + '\n\n' : '') +
      (ctx.memoryBlock ? '=== MEMORY (long-term & recent) ===\n' + ctx.memoryBlock + '\n\n' : '') +
      (ctx.chatHistoryBlock ? ctx.chatHistoryBlock + '\n' : '');
  }

  // ── 統一 AI 生成流程（清空→載入→上下文→生成→正規化→保存→重開）──
  async function _generate(opts) {
    opts = opts || {};
    var appId = opts.appId;
    var stateKey = opts.stateKey;
    var ownerCharId = _ownerCharId();
    var ownerChar = _ownerChar();
    if (!ownerChar || ownerCharId === '__no_owner__') { showToast('No character selected'); return null; }

    var api = state.apis && state.apis.find(function (a) { return a.id === state.activeApiId; });
    if (!api || !api.url) { showToast('Please configure API first'); return null; }

    var bodyEl = document.querySelector('#phoneAppPage .papp-body');
    if (bodyEl) bodyEl.innerHTML = _loadingHTML(opts.loadingText || 'Generating...');

    var before = (state[stateKey] || []).length;
    state[stateKey] = (state[stateKey] || []).filter(function (x) { return x.ownerCharId !== ownerCharId; });

    try {
      var ctx = await phonePrefetchContext(ownerChar, { chatLimit: opts.chatLimit || 30 });
      var prompt = opts.makePrompt(ctx);
      console.log('[' + appId + '] prompt 長度:', prompt.length,
        '| 記憶:', !!ctx.memoryBlock, '| 聊天:', !!ctx.chatHistoryBlock, '| 世界書:', !!ctx.worldBlock);

      var raw = await sendChat(api, [{ role: 'user', content: prompt }]);
      var parsed = _parseJSON(raw);
      var items = parsed ? opts.normalize(parsed, ownerCharId, ctx) : null;
      if (!items || !items.length) {
        console.warn('[' + appId + '] parse/normalize failed');
        showToast('Generation failed');
        openPhoneApp(appId);
        return null;
      }

      items.forEach(function (x) { state[stateKey].push(x); });
      saveState();
      openPhoneApp(appId);
      showToast(opts.toast ? opts.toast(items) : ('Generated ' + items.length));
      console.log('[' + appId + '] generated', items.length, '(was', before + ')');
      return items;
    } catch (e) {
      console.error('[' + appId + '] error:', e);
      if (typeof showErrorModal === 'function' && !apiErrorWasShown(e)) {
        showErrorModal(typeof friendlyError === 'function' ? friendlyError(e) : String(e));
      } else if (!apiErrorWasShown(e)) {
        showToast('Error: ' + (e && e.message || e));
      }
      openPhoneApp(appId);
      return null;
    }
  }

  window.PAU = {
    esc: _esc,
    escAttr: _escAttr,
    ownerCharId: _ownerCharId,
    ownerChar: _ownerChar,
    userName: _userName,
    parseJSON: _parseJSON,
    diceHTML: _diceHTML,
    injectDice: _injectDice,
    loadingHTML: _loadingHTML,
    emptyHTML: _emptyHTML,
    fullDate: _fullDate,
    shortDate: _shortDate,
    timeAgo: _timeAgo,
    fmtDuration: _fmtDuration,
    parseDuration: _parseDuration,
    hash: _hash,
    gradient: _gradient,
    normalizeColors: _normalizeColors,
    fillGradient: _fillGradient,
    list: _list,
    langRule: _langRule,
    todayStr: _todayStr,
    ctxPrompt: _ctxPrompt,
    generate: _generate
  };

  console.log('[phone-app-utils.js] loaded');
})();
