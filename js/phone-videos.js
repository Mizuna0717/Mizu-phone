// ==========================================================
//  PHONE VIDEOS APP
//  真資料版：骰子 + AI 生成（掛載人設／最近聊天／記憶／世界書）
//  UI：馬賽克影片網格（播放圖示＋時長）+ Lightbox（標題／日期／描述／私人心得）
// ==========================================================

;(function () {
  'use strict';

  var _pvidMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // 深色漸層備用調色盤（AI 沒給或給壞時使用）
  var _pvidFallbackPalettes = [
    ['#1b2735', '#090a0f'],
    ['#2b1b2e', '#0f0a12'],
    ['#1a2b2b', '#080f0f'],
    ['#2b241b', '#0f0c08'],
    ['#1b1f2e', '#0a0b10'],
    ['#2e1b24', '#12080c'],
    ['#1e2a1f', '#090f0a'],
    ['#26262b', '#0c0c0e']
  ];

  var _pvidPlaySvg = '<svg viewBox="0 0 20 20"><path d="M6.5 4.5l9 5.5-9 5.5z"/></svg>';
  var _pvidCloseSvg = '<svg viewBox="0 0 20 20"><path d="M6 6l8 8M14 6l-8 8"/></svg>';

  function _pvidEscape(s) {
    if (typeof esc === 'function') return esc(String(s == null ? '' : s));
    return String(s == null ? '' : s);
  }
  function _pvidEscAttr(s) {
    return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
  }
  function _pvidOwnerCharId() {
    if (typeof _pmsgOwnerCharId === 'function') {
      try { var id = _pmsgOwnerCharId(); if (id) return id; } catch (e) {}
    }
    if (typeof state !== 'undefined' && state.phoneCharId) return state.phoneCharId;
    return '__no_owner__';
  }
  function _pvidOwnerChar() {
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

  // ── 漸層色處理 ──
  function _pvidHash(seed) {
    var s = String(seed || '?'), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }
  function _pvidNormalizeColors(raw, seed) {
    var out = [];
    if (Array.isArray(raw)) {
      raw.forEach(function (c) {
        var s = String(c == null ? '' : c).trim();
        if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s)) out.push(s);
        else if (/^(rgb|hsl)a?\(/i.test(s)) out.push(s);
      });
    }
    if (out.length >= 2) return out.slice(0, 3);
    var fb = _pvidFallbackPalettes[_pvidHash(seed) % _pvidFallbackPalettes.length];
    if (out.length === 1) return [out[0], fb[1]];
    return fb;
  }
  function _pvidGradientStyle(colors, seed) {
    var c = _pvidNormalizeColors(colors, seed);
    var stops = c.map(function (col, i) {
      var pct = (c.length > 1) ? Math.round(i * 100 / (c.length - 1)) : 0;
      return col + ' ' + pct + '%';
    }).join(',');
    return 'radial-gradient(120% 90% at 30% 10%, rgba(255,255,255,.10), rgba(255,255,255,0) 58%),' +
      'linear-gradient(150deg,' + stops + ')';
  }

  // ── 時長 ──
  function _pvidParseDuration(v) {
    if (typeof v === 'number' && isFinite(v)) return Math.max(1, Math.round(v));
    var s = String(v == null ? '' : v).trim();
    var m = s.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
    if (m) {
      if (m[3] != null) return (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]);
      return (+m[1]) * 60 + (+m[2]);
    }
    var n = parseInt(s, 10);
    return (isFinite(n) && n > 0) ? n : 180;
  }
  function _pvidFmtDuration(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    function p(n) { return (n < 10 ? '0' : '') + n; }
    if (h > 0) return h + ':' + p(m) + ':' + p(s);
    return p(m) + ':' + p(s);
  }

  function _pvidFmtFullDate(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    var now = new Date();
    var base = _pvidMonths[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
    if (d.toDateString() === now.toDateString()) return 'Today \u00B7 ' + base;
    return base;
  }

  function _pvidGetVideos(ownerCharId) {
    return (state.videosData || []).filter(function (v) {
      return v && v.ownerCharId === ownerCharId && v.type === 'video';
    }).sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
  }
  function _pvidFindById(id) {
    var arr = state.videosData || [];
    for (var i = 0; i < arr.length; i++) {
      if (arr[i] && arr[i].id === id && arr[i].type === 'video') return arr[i];
    }
    return null;
  }

  // ══════════════════════════════════════════════
  //  網格
  //  第 1 張為全寬精選（16:9），其餘兩欄交錯（16:10），像 YouTube 首頁
  // ══════════════════════════════════════════════
  function _pvidTileHTML(v, i) {
    var featured = (i === 0);
    var bg = _pvidGradientStyle(v.gradientColors, v.id || v.title || i);
    var cls = 'pmosaic-tile pmosaic-tile--video' + (featured ? ' pmosaic-tile--featured' : '');
    return '<div class="' + cls + '" style="background:' + bg + '" ' +
      'data-video-id="' + _pvidEscAttr(v.id) + '" ' +
      'onclick="pvidOpenLightbox(\'' + _pvidEscAttr(v.id) + '\')" ' +
      'aria-label="Open video">' +
      '<div class="pmosaic-play"><span class="pmosaic-play-badge">' + _pvidPlaySvg + '</span></div>' +
      '<span class="pmosaic-duration">' + _pvidEscape(_pvidFmtDuration(v.duration)) + '</span>' +
      '</div>';
  }

  function _pvidBuildEmptyHTML() {
    return '<div style="padding:60px 20px;text-align:center">' +
      '<svg viewBox="0 0 48 48" width="56" height="56" stroke="rgba(255,255,255,.3)" fill="none" stroke-width="1.2" style="margin-bottom:12px">' +
        '<rect x="6" y="10" width="36" height="28" rx="3"/><path d="M20 18l12 6-12 6z"/>' +
      '</svg>' +
      '<div style="color:rgba(255,255,255,.5);font-size:15px">No videos yet</div>' +
      '<div style="color:rgba(255,255,255,.3);font-size:13px;margin-top:6px">Tap the dice icon to generate videos</div>' +
      '</div>';
  }

  function _pvidBuildListHTML(ownerCharId) {
    var vids = _pvidGetVideos(ownerCharId);
    if (!vids.length) return _pvidBuildEmptyHTML();

    var h = '<div class="pmosaic-count">' +
      vids.length + (vids.length === 1 ? ' video' : ' videos') +
      '</div>';

    h += '<div class="pmosaic-grid pmosaic-grid--video">';
    vids.forEach(function (v, i) { h += _pvidTileHTML(v, i); });
    h += '</div>';
    h += '<div style="height:calc(24px + env(safe-area-inset-bottom,0px))"></div>';
    return h;
  }

  // ══════════════════════════════════════════════
  //  Lightbox
  // ══════════════════════════════════════════════
  function _pvidBuildLightboxHTML(v) {
    var dateStr = _pvidFmtFullDate(v.timestamp);
    var title = (v.title != null) ? String(v.title) : '';
    var desc = (v.description != null) ? String(v.description).trim() : '';
    var caption = (v.caption != null) ? String(v.caption).trim() : '';
    var metaBits = [];
    if (v.category) metaBits.push(String(v.category));
    if (typeof v.duration === 'number') metaBits.push(_pvidFmtDuration(v.duration));
    var metaLine = metaBits.join(' \u00B7 ');
    var bg = _pvidGradientStyle(v.gradientColors, v.id || title);

    var h = '<div class="plightbox" id="pvidLightboxOverlay" onclick="pvidCloseLightbox()">';
    h += '<button class="plightbox-close" onclick="event.stopPropagation();pvidCloseLightbox()" aria-label="Close">' +
      _pvidCloseSvg + '</button>';
    h += '<div class="plightbox-inner" onclick="event.stopPropagation()">';
    h += '<div class="plightbox-photo plightbox-photo--video" style="background:' + bg + '">' +
      '<span class="plightbox-play-badge">' + _pvidPlaySvg + '</span>' +
      '</div>';
    if (dateStr) h += '<div class="plightbox-date">' + _pvidEscape(dateStr) + '</div>';
    if (title) h += '<div class="plightbox-title">' + _pvidEscape(title) + '</div>';
    if (metaLine) h += '<div class="plightbox-meta">' + _pvidEscape(metaLine) + '</div>';
    if (desc) h += '<div class="plightbox-desc">' + _pvidEscape(desc) + '</div>';
    if (caption) {
      h += '<div class="plightbox-note">' +
        '<div class="plightbox-note-label">\u79C1\u4EBA\u5FC3\u5F97</div>' +
        '<div class="plightbox-note-text">\u201C' + _pvidEscape(caption) + '\u201D</div>' +
      '</div>';
    }
    h += '</div>';
    h += '</div>';
    return h;
  }

  window.pvidOpenLightbox = function (id) {
    var v = _pvidFindById(id);
    if (!v) return;
    var pageEl = document.getElementById('phoneAppPage');
    if (!pageEl) return;
    var old = document.getElementById('pvidLightboxOverlay');
    if (old) old.remove();
    pageEl.insertAdjacentHTML('beforeend', _pvidBuildLightboxHTML(v));
  };

  window.pvidCloseLightbox = function () {
    var el = document.getElementById('pvidLightboxOverlay');
    if (el) el.remove();
  };

  // ══════════════════════════════════════════════
  //  骰子按鈕 + 主渲染
  // ══════════════════════════════════════════════
  function _pvidInjectDiceBtn() {
    var hr = document.querySelector('#phoneAppPage .papp-header-right');
    if (!hr) return;
    hr.innerHTML =
      '<button class="pmsg-dice-btn" onclick="rollVideosData()" title="Generate Videos">' +
        '<svg viewBox="0 0 20 20" width="20" height="20" stroke="#0a84ff" fill="none" ' +
        'stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' +
          '<rect x="2.5" y="2.5" width="15" height="15" rx="2.5"/>' +
          '<circle cx="7" cy="7" r="1.3" fill="#0a84ff" stroke="none"/>' +
          '<circle cx="10" cy="10" r="1.3" fill="#0a84ff" stroke="none"/>' +
          '<circle cx="13" cy="13" r="1.3" fill="#0a84ff" stroke="none"/>' +
        '</svg>' +
      '</button>';
  }

  function _pvidRerender() {
    var ownerCharId = _pvidOwnerCharId();
    var pageEl = document.getElementById('phoneAppPage');
    if (!pageEl) return;
    var bodyEl = pageEl.querySelector('.papp-body');
    if (!bodyEl) return;
    bodyEl.innerHTML = _pvidBuildListHTML(ownerCharId);
    setTimeout(_pvidInjectDiceBtn, 0);
  }

  // ══════════════════════════════════════════════
  //  Prompt（深度掛載：人設 / 聊天 / 記憶 / 世界書）
  // ══════════════════════════════════════════════
  function _pvidBuildPrompt(ctx) {
    return 'You are generating the VIDEOS app of a fictional phone owner.\n' +
      'The phone owner is "' + ctx.ownerName + '".\n\n' +

      '=== PHONE OWNER ===\n' + ctx.ownerBlock + '\n' +

      (ctx.userBlock ? '=== USER ===\n' + ctx.userBlock + '\n' : '') +

      (ctx.worldBlock ? '=== WORLD SETTING ===\n' + ctx.worldBlock + '\n\n' : '') +

      (ctx.memoryBlock ? '=== MEMORY (long-term & recent) ===\n' + ctx.memoryBlock + '\n\n' : '') +

      (ctx.chatHistoryBlock ? ctx.chatHistoryBlock + '\n' : '') +

      '=== TASK ===\n' +
      'Generate 8-14 videos from the owner\'s collection / watch list.\n\n' +

      'CRITICAL — GROUNDING:\n' +
      '  - Every video MUST fit the owner\'s personality, background, world, and recent chat/memory.\n' +
      '  - Mix content types realistically, e.g. documentaries, comedy shorts, daily vlogs,\n' +
      '    music clips, tutorials, movie scenes, sports highlights, cooking, travel.\n' +
      '  - If MEMORY or RECENT iMESSAGE mentions something they watched or talked about,\n' +
      '    include a matching video (same topic / place / mood).\n' +
      '  - If memory/chat is empty, write plausible videos that fit the persona.\n\n' +

      'EACH VIDEO:\n' +
      '  - "title"          : video title (owner\'s native language)\n' +
      '  - "description"    : what this video is about (1-2 sentences)\n' +
      '  - "duration"       : "mm:ss" format, e.g. "03:45" or "12:08"\n' +
      '  - "caption"        : the owner\'s PRIVATE takeaway / feeling after watching (first person, 1-2 sentences)\n' +
      '  - "daysAgo"        : number (0 = today), spread 0 ~ 400\n' +
      '  - "category"       : Documentary | Vlog | Comedy | Music | Tutorial | Film | Sports | Other\n' +
      '  - "gradientColors" : array of exactly 2 hex colors, DARK and muted so white text stays readable\n\n' +

      'LANGUAGE RULE:\n' +
      '  - Write in the owner\'s native language.\n' +
      '  - If native language is NOT Chinese: native text FIRST, Chinese translation\n' +
      '    in parentheses on the SAME line. Example: "海のドキュメンタリー (海洋纪录片)"\n' + // i18n-ignore
      '  - If native language IS Chinese: pure Chinese, no translation.\n\n' +

      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "videos": [\n' +
      '    {\n' +
      '      "title": "深夜の海 (深夜的海)",\n' +
      '      "description": "A quiet documentary about the sea at night (一部关于深夜海洋的安静纪录片)",\n' +
      '      "duration": "42:10",\n' +
      '      "caption": "看完之后一直想到那天的海。 (看完之后一直想到那天的海。)",\n' +
      '      "daysAgo": 3,\n' +
      '      "category": "Documentary",\n' +
      '      "gradientColors": ["#16222e", "#080c12"]\n' +
      '    }\n' +
      '  ]\n' +
      '}\n';
  }

  function _pvidParseJSON(raw) {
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

  async function _pvidGenerateAll(ownerCharId) {
    var ownerChar = _pvidOwnerChar();
    if (!ownerChar) { console.warn('[rollVideosData] 無手機主人'); return null; }

    var api = state.apis && state.apis.find(function (a) { return a.id === state.activeApiId; });
    if (!api || !api.url) { showToast('Please configure API first'); return null; }

    // ★ 統一上下文：人設 / 使用者 / 世界書 / 記憶 / 最近聊天
    var ctx = await phonePrefetchContext(ownerChar, { chatLimit: 30 });

    var prompt = _pvidBuildPrompt(ctx);
    console.log('[rollVideosData] prompt 長度:', prompt.length,
      '| 記憶:', !!ctx.memoryBlock, '| 聊天:', !!ctx.chatHistoryBlock, '| 世界書:', !!ctx.worldBlock);

    var rawReply;
    try { rawReply = await sendChat(api, [{ role: 'user', content: prompt }]); }
    catch (e) { console.error('[rollVideosData] API error:', e); if (!apiErrorWasShown(e)) showToast('Error: ' + (e.message || String(e))); return null; }

    var obj = _pvidParseJSON(rawReply);
    if (!obj || !Array.isArray(obj.videos) || !obj.videos.length) {
      console.warn('[rollVideosData] 無法解析 videos');
      return null;
    }

    var nowTs = Date.now();
    var DAY = 86400000;
    var out = [];

    obj.videos.forEach(function (v, i) {
      if (!v || !v.title) return;
      var daysAgo = parseFloat(v.daysAgo);
      if (!isFinite(daysAgo) || daysAgo < 0) daysAgo = Math.random() * 120;
      if (daysAgo > 1000) daysAgo = 1000;

      var ts = nowTs - daysAgo * DAY;
      var d = new Date(ts);
      var dateStr = d.getFullYear() + '-' + ('' + (d.getMonth() + 1)).padStart(2, '0') + '-' + ('' + d.getDate()).padStart(2, '0');

      var duration = _pvidParseDuration(v.duration);
      if (duration > 6 * 3600) duration = 6 * 3600;

      out.push({
        id: 'video_' + ownerCharId + '_' + nowTs + '_' + i + '_' + Math.random().toString(36).substr(2, 4),
        ownerCharId: ownerCharId,
        type: 'video',
        title: String(v.title).trim(),
        description: (v.description != null) ? String(v.description).trim() : '',
        duration: duration,
        caption: (v.caption != null) ? String(v.caption).trim() : '',
        category: (v.category != null) ? String(v.category).trim() : '',
        date: dateStr,
        timestamp: ts,
        gradientColors: _pvidNormalizeColors(v.gradientColors, v.title)
      });
    });

    out.sort(function (a, b) { return b.timestamp - a.timestamp; });
    console.log('[rollVideosData] 生成完成:', out.length, '部影片');
    return out;
  }

  window.rollVideosData = async function () {
    var ownerCharId = _pvidOwnerCharId();
    if (ownerCharId === '__no_owner__') { showToast('No character selected'); return; }

    var bodyEl = document.querySelector('#phoneAppPage .papp-body');
    if (bodyEl) {
      bodyEl.innerHTML = '<div class="pmsg-loading"><div class="pmsg-loading-dots"><span></span><span></span><span></span></div><p style="font-size:14px">Loading videos...</p></div>';
    }

    var before = (state.videosData || []).length;
    state.videosData = (state.videosData || []).filter(function (v) { return v.ownerCharId !== ownerCharId; });
    console.log('[rollVideosData] 清空舊資料:', before, '\u2192', state.videosData.length);

    var videos = await _pvidGenerateAll(ownerCharId);
    if (!videos || !videos.length) { showToast('Generation failed'); openPhoneApp('videos'); return; }

    videos.forEach(function (v) { state.videosData.push(v); });
    saveState();
    openPhoneApp('videos');
    showToast('Generated ' + videos.length + ' videos');
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.videos = function (charName) {
      setTimeout(_pvidInjectDiceBtn, 0);
      return _pvidBuildListHTML(_pvidOwnerCharId());
    };
  } else {
    console.warn('[phone-videos.js] PHONE_APP_RENDERERS 未定義');
  }

  window.__pvidTest = {
    buildListHTML: _pvidBuildListHTML,
    buildLightboxHTML: _pvidBuildLightboxHTML,
    buildPrompt: _pvidBuildPrompt,
    generateAll: _pvidGenerateAll,
    parseJSON: _pvidParseJSON,
    parseDuration: _pvidParseDuration,
    fmtDuration: _pvidFmtDuration,
    normalizeColors: _pvidNormalizeColors
  };

  console.log('[phone-videos.js] loaded');
})();
