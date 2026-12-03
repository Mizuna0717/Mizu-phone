// ==========================================================
//  PHONE PHOTOS APP
//  真資料版：骰子 + AI 生成（照片時光與私人註記，深度掛載記憶/聊天/世界書）
//  UI：大小圖混合馬賽克網格 + 點擊彈出 Lightbox（日期／標題／描述／私人註記）
// ==========================================================

;(function () {
  'use strict';

  var _pphotoSeg = 'all';
  var _pphotoMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // 黑灰色塊調色盤（只做背景，不在格子裡放文字）
  var _pphotoShades = [
    '#141416', '#1a1a1c', '#202022', '#262628',
    '#2c2c2e', '#1c1c1e', '#232325', '#2a2a2c',
    '#18181a', '#242426', '#1e1e20', '#282830'
  ];

  function _pphotoEscape(s) {
    if (typeof esc === 'function') return esc(String(s == null ? '' : s));
    return String(s == null ? '' : s);
  }
  function _pphotoEscAttr(s) {
    return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
  }
  function _pphotoOwnerCharId() {
    if (typeof _pmsgOwnerCharId === 'function') {
      try { var id = _pmsgOwnerCharId(); if (id) return id; } catch (e) {}
    }
    if (typeof state !== 'undefined' && state.phoneCharId) return state.phoneCharId;
    return '__no_owner__';
  }
  function _pphotoOwnerChar() {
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

  // ── 以字串 hash 產生穩定的一組深灰漸層 ──
  function _pphotoShadePair(seed) {
    var s = String(seed || '?'), sum = 0;
    for (var i = 0; i < s.length; i++) sum = (sum * 31 + s.charCodeAt(i)) >>> 0;
    var a = _pphotoShades[sum % _pphotoShades.length];
    var b = _pphotoShades[(sum + 5) % _pphotoShades.length];
    return [a, b];
  }
  function _pphotoGradient(seed) {
    var pair = _pphotoShadePair(seed);
    return 'radial-gradient(120% 90% at 25% 12%, rgba(255,255,255,.06), rgba(255,255,255,0) 55%),' +
      'linear-gradient(155deg,' + pair[0] + ' 0%,' + pair[1] + ' 100%)';
  }

  function _pphotoFmtFullDate(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    var now = new Date();
    var base = _pphotoMonths[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
    if (d.toDateString() === now.toDateString()) return 'Today \u00B7 ' + base;
    return base;
  }

  function _pphotoGetPhotos(ownerCharId) {
    return (state.photosData || []).filter(function (p) {
      return p && p.ownerCharId === ownerCharId && p.type === 'photo';
    }).sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
  }
  function _pphotoFindById(id) {
    var arr = state.photosData || [];
    for (var i = 0; i < arr.length; i++) {
      if (arr[i] && arr[i].id === id && arr[i].type === 'photo') return arr[i];
    }
    return null;
  }

  // ══════════════════════════════════════════════
  //  馬賽克網格
  //  規則：第 1 張固定 2x2；之後每隔幾張穿插一張 2x2，其餘 1x1
  // ══════════════════════════════════════════════
  function _pphotoIsBig(i) {
    if (i === 0) return true;
    return (i % 7 === 3);
  }

  function _pphotoTileHTML(p, i) {
    var big = _pphotoIsBig(i);
    var bg = _pphotoGradient(p.id || p.caption || i);
    return '<div class="pmosaic-tile' + (big ? ' pmosaic-tile--big' : '') + '" ' +
      'style="background:' + bg + '" ' +
      'data-photo-id="' + _pphotoEscAttr(p.id) + '" ' +
      'onclick="pphotoOpenLightbox(\'' + _pphotoEscAttr(p.id) + '\')" ' +
      'aria-label="Open photo"></div>';
  }

  function _pphotoBuildEmptyHTML() {
    return '<div style="padding:60px 20px;text-align:center">' +
      '<svg viewBox="0 0 48 48" width="56" height="56" stroke="rgba(255,255,255,.3)" fill="none" stroke-width="1.2" style="margin-bottom:12px">' +
        '<rect x="6" y="10" width="36" height="28" rx="3"/><path d="M6 32l9-8 5 4 7-6 9 8"/><circle cx="32" cy="18" r="3"/>' +
      '</svg>' +
      '<div style="color:rgba(255,255,255,.5);font-size:15px">No photos yet</div>' +
      '<div style="color:rgba(255,255,255,.3);font-size:13px;margin-top:6px">Tap the dice icon to generate memories</div>' +
      '</div>';
  }

  function _pphotoBuildListHTML(ownerCharId) {
    var photos = _pphotoGetPhotos(ownerCharId);
    if (!photos.length) return _pphotoBuildEmptyHTML();

    var h = '';
    h += '<div class="papp-segments">' +
      '<div class="papp-seg' + (_pphotoSeg === 'all' ? ' papp-seg-active' : '') + '" onclick="pphotoSwitchSeg(\'all\')">All Photos</div>' +
      '<div class="papp-seg' + (_pphotoSeg === 'fav' ? ' papp-seg-active' : '') + '" onclick="pphotoSwitchSeg(\'fav\')">Favorites</div>' +
      '</div>';

    var list = (_pphotoSeg === 'fav') ? photos.filter(function (p) { return p.isFavorite; }) : photos;

    h += '<div class="pmosaic-count">' +
      list.length + (list.length === 1 ? ' photo' : ' photos') +
      (list.length !== photos.length ? ' \u00B7 ' + photos.length + ' total' : '') +
      '</div>';

    if (!list.length) {
      h += '<div style="padding:40px 20px;text-align:center;color:rgba(255,255,255,.3);font-size:14px">No favorites yet</div>';
      return h;
    }

    h += '<div class="pmosaic-grid">';
    list.forEach(function (p, i) { h += _pphotoTileHTML(p, i); });
    h += '</div>';
    h += '<div style="height:calc(24px + env(safe-area-inset-bottom,0px))"></div>';
    return h;
  }

  // ══════════════════════════════════════════════
  //  Lightbox 覆蓋層
  // ══════════════════════════════════════════════
  function _pphotoBuildLightboxHTML(p) {
    var dateStr = _pphotoFmtFullDate(p.timestamp);
    var title = (p.caption != null) ? String(p.caption) : '';

    // 描述：優先用 description 欄位；否則用地點／相簿／同行人組出
    var desc = (p.description != null) ? String(p.description).trim() : '';
    var metaBits = [];
    if (p.location) metaBits.push(String(p.location));
    if (p.album) metaBits.push(String(p.album));
    if (Array.isArray(p.people) && p.people.length) metaBits.push('With: ' + p.people.join(', '));
    var metaLine = metaBits.join(' \u00B7 ');
    if (!desc && metaLine) desc = metaLine;

    var note = (p.memory != null) ? String(p.memory).trim() : '';

    var h = '<div class="plightbox" id="plightboxOverlay" onclick="pphotoCloseLightbox()">';
    h += '<button class="plightbox-close" onclick="event.stopPropagation();pphotoCloseLightbox()" aria-label="Close">' +
      '<svg viewBox="0 0 20 20"><path d="M6 6l8 8M14 6l-8 8"/></svg>' +
      '</button>';
    h += '<div class="plightbox-inner" onclick="event.stopPropagation()">';
    h += '<div class="plightbox-photo" style="background:' + _pphotoGradient(p.id || title) + '"></div>';
    if (dateStr) h += '<div class="plightbox-date">' + _pphotoEscape(dateStr) + '</div>';
    if (title) h += '<div class="plightbox-title">' + _pphotoEscape(title) + '</div>';
    if (desc) h += '<div class="plightbox-desc">' + _pphotoEscape(desc) + '</div>';
    if (note) {
      h += '<div class="plightbox-note">' +
        '<div class="plightbox-note-label">\u79C1\u4EBA\u8A3B\u8A18</div>' +
        '<div class="plightbox-note-text">\u201C' + _pphotoEscape(note) + '\u201D</div>' +
      '</div>';
    }
    h += '</div>';
    h += '</div>';
    return h;
  }

  window.pphotoOpenLightbox = function (id) {
    var p = _pphotoFindById(id);
    if (!p) return;
    var pageEl = document.getElementById('phoneAppPage');
    if (!pageEl) return;
    var old = document.getElementById('plightboxOverlay');
    if (old) old.remove();
    pageEl.insertAdjacentHTML('beforeend', _pphotoBuildLightboxHTML(p));
  };

  window.pphotoCloseLightbox = function () {
    var el = document.getElementById('plightboxOverlay');
    if (el) el.remove();
  };

  window.pphotoSwitchSeg = function (seg) {
    _pphotoSeg = (seg === 'fav') ? 'fav' : 'all';
    _pphotoRerender();
  };

  // ══════════════════════════════════════════════
  //  骰子按鈕 + 主渲染
  // ══════════════════════════════════════════════
  function _pphotoInjectDiceBtn() {
    var hr = document.querySelector('#phoneAppPage .papp-header-right');
    if (!hr) return;
    hr.innerHTML =
      '<button class="pmsg-dice-btn" onclick="rollPhotosData()" title="Generate Photos">' +
        '<svg viewBox="0 0 20 20" width="20" height="20" stroke="#0a84ff" fill="none" ' +
        'stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' +
          '<rect x="2.5" y="2.5" width="15" height="15" rx="2.5"/>' +
          '<circle cx="7" cy="7" r="1.3" fill="#0a84ff" stroke="none"/>' +
          '<circle cx="10" cy="10" r="1.3" fill="#0a84ff" stroke="none"/>' +
          '<circle cx="13" cy="13" r="1.3" fill="#0a84ff" stroke="none"/>' +
        '</svg>' +
      '</button>';
  }

  function _pphotoRerender() {
    var ownerCharId = _pphotoOwnerCharId();
    var pageEl = document.getElementById('phoneAppPage');
    if (!pageEl) return;
    var bodyEl = pageEl.querySelector('.papp-body');
    if (!bodyEl) return;
    bodyEl.innerHTML = _pphotoBuildListHTML(ownerCharId);
    setTimeout(_pphotoInjectDiceBtn, 0);
  }

  // ══════════════════════════════════════════════
  //  Prompt
  // ══════════════════════════════════════════════
  function _pphotoBuildPrompt(ctx) {
    return 'You are generating the PHOTOS app of a fictional phone owner.\n' +
      'The phone owner is "' + ctx.ownerName + '".\n\n' +

      '=== PHONE OWNER ===\n' + ctx.ownerBlock + '\n' +

      (ctx.userBlock ? '=== USER ===\n' + ctx.userBlock + '\n' : '') +

      (ctx.worldBlock ? '=== WORLD SETTING ===\n' + ctx.worldBlock + '\n\n' : '') +

      (ctx.memoryBlock ? '=== MEMORY (long-term & recent) ===\n' + ctx.memoryBlock + '\n\n' : '') +

      (ctx.chatHistoryBlock ? ctx.chatHistoryBlock + '\n' : '') +

      '=== TASK ===\n' +
      'Generate 8-15 photo entries from the owner\'s gallery.\n\n' +

      'CRITICAL — GROUNDING:\n' +
      '  - Photos MUST be consistent with MEMORY and RECENT iMESSAGE.\n' +
      '  - Captions describe moments the owner shared with the user, or that matter to them.\n' +
      '  - Use places / activities mentioned in chat or memory when available\n' +
      '    (e.g. if they talked about a trip, add photos from that trip).\n' +
      '  - If memory/chat is empty, write plausible photos that fit the persona.\n\n' +

      'EACH PHOTO:\n' +
      '  - "caption"    : short title (owner\'s native language)\n' +
      '  - "location"   : place name (native language) or ""\n' +
      '  - "daysAgo"    : number (0 = today), spread 0 ~ 400\n' +
      '  - "people"     : array of names (may include the user\'s name)\n' +
      '  - "album"      : one album name (e.g. "日常", "旅行", "Favorites")\n' + // i18n-ignore
      '  - "isFavorite" : true | false (about 20-30% true)\n' +
      '  - "memory"     : private first-person annotation: what this moment meant (1-2 sentences)\n\n' +

      'LANGUAGE RULE:\n' +
      '  - Write in the owner\'s native language.\n' +
      '  - If native language is NOT Chinese: native text FIRST, Chinese translation\n' +
      '    in parentheses on the SAME line. Example: "海に行った (去了海边)"\n' + // i18n-ignore
      '  - If native language IS Chinese: pure Chinese, no translation.\n\n' +

      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "photos": [\n' +
      '    {\n' +
      '      "caption": "海に行った (去了海边)",\n' +
      '      "location": "鎌倉 (镰仓)",\n' +
      '      "daysAgo": 3,\n' +
      '      "people": ["ユーザー"],\n' +
      '      "album": "旅行",\n' +
      '      "isFavorite": true,\n' +
      '      "memory": "風が強くて、髪がぐちゃぐちゃになった。 (风很大，头发都乱了。)"\n' +
      '    }\n' +
      '  ]\n' +
      '}\n';
  }

  function _pphotoParseJSON(raw) {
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

  async function _pphotoGenerateAll(ownerCharId) {
    var ownerChar = _pphotoOwnerChar();
    if (!ownerChar) { console.warn('[rollPhotosData] 無手機主人'); return null; }

    var api = state.apis && state.apis.find(function (a) { return a.id === state.activeApiId; });
    if (!api || !api.url) { showToast('Please configure API first'); return null; }

    var ctx = await phonePrefetchContext(ownerChar, { chatLimit: 30 });
    var prompt = _pphotoBuildPrompt(ctx);
    console.log('[rollPhotosData] prompt 長度:', prompt.length,
      '| 記憶:', !!ctx.memoryBlock, '| 聊天:', !!ctx.chatHistoryBlock, '| 世界書:', !!ctx.worldBlock);

    var rawReply;
    try { rawReply = await sendChat(api, [{ role: 'user', content: prompt }]); }
    catch (e) { console.error('[rollPhotosData] API error:', e); if (!apiErrorWasShown(e)) showToast('Error: ' + (e.message || String(e))); return null; }

    var obj = _pphotoParseJSON(rawReply);
    if (!obj || !Array.isArray(obj.photos) || !obj.photos.length) {
      console.warn('[rollPhotosData] 無法解析 photos');
      return null;
    }

    var nowTs = Date.now();
    var DAY = 86400000;
    var out = [];

    obj.photos.forEach(function (p, i) {
      if (!p || !p.caption) return;
      var daysAgo = parseFloat(p.daysAgo);
      if (!isFinite(daysAgo) || daysAgo < 0) daysAgo = Math.random() * 120;
      if (daysAgo > 1000) daysAgo = 1000;

      out.push({
        id: 'photo_' + ownerCharId + '_' + Date.now() + '_' + i + '_' + Math.random().toString(36).substr(2, 4),
        ownerCharId: ownerCharId,
        type: 'photo',
        caption: String(p.caption).trim(),
        location: (p.location != null) ? String(p.location).trim() : '',
        album: (p.album != null) ? String(p.album).trim() : '',
        people: Array.isArray(p.people) ? p.people.filter(function (x) { return x && String(x).trim(); }).map(function (x) { return String(x).trim(); }) : [],
        isFavorite: !!p.isFavorite,
        memory: (p.memory != null) ? String(p.memory).trim() : '',
        timestamp: nowTs - daysAgo * DAY
      });
    });

    out.sort(function (a, b) { return b.timestamp - a.timestamp; });
    console.log('[rollPhotosData] 生成完成:', out.length, '張照片');
    return out;
  }

  window.rollPhotosData = async function () {
    var ownerCharId = _pphotoOwnerCharId();
    if (ownerCharId === '__no_owner__') { showToast('No character selected'); return; }

    var bodyEl = document.querySelector('#phoneAppPage .papp-body');
    if (bodyEl) {
      bodyEl.innerHTML = '<div class="pmsg-loading"><div class="pmsg-loading-dots"><span></span><span></span><span></span></div><p style="font-size:14px">Developing photos...</p></div>';
    }

    var before = (state.photosData || []).length;
    state.photosData = (state.photosData || []).filter(function (p) { return p.ownerCharId !== ownerCharId; });
    console.log('[rollPhotosData] 清空舊資料:', before, '\u2192', state.photosData.length);

    _pphotoSeg = 'all';
    var photos = await _pphotoGenerateAll(ownerCharId);
    if (!photos || !photos.length) { showToast('Generation failed'); openPhoneApp('photos'); return; }

    photos.forEach(function (p) { state.photosData.push(p); });
    saveState();
    openPhoneApp('photos');
    showToast('Generated ' + photos.length + ' photos');
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.photos = function (charName) {
      setTimeout(_pphotoInjectDiceBtn, 0);
      return _pphotoBuildListHTML(_pphotoOwnerCharId());
    };
  } else {
    console.warn('[phone-photos.js] PHONE_APP_RENDERERS 未定義');
  }

  window.__pphotoTest = {
    buildListHTML: _pphotoBuildListHTML,
    buildLightboxHTML: _pphotoBuildLightboxHTML,
    buildPrompt: _pphotoBuildPrompt,
    generateAll: _pphotoGenerateAll,
    parseJSON: _pphotoParseJSON,
    isBig: _pphotoIsBig
  };

  console.log('[phone-photos.js] loaded');
})();
