// ==========================================================
//  PHONE GAMES APP
//  真資料版：骰子 + AI 生成（安裝遊戲 / 遊玩時數 / 私人心得）
// ==========================================================

;(function () {
  'use strict';

  var _pgaStar = '<svg viewBox="0 0 12 12" style="width:10px;height:10px;stroke:rgba(255,214,10,.6);fill:rgba(255,214,10,.3);stroke-width:1"><path d="M6 1l1.5 3.2L11 4.6 8.5 7l.6 3.4L6 8.8 2.9 10.4l.6-3.4L1 4.6l3.5-.4z"/></svg>';

  function _pgaGet(ownerCharId) {
    return PAU.list('gamesData', ownerCharId).filter(function (g) { return g.type === 'game'; });
  }

  function _pgaFeatured(g) {
    return '<div class="papp-game-featured" onclick="openGameDetail(\'' + PAU.escAttr(g.id) + '\')" style="background:linear-gradient(145deg,rgba(255,255,255,.06),rgba(0,0,0,.2));cursor:pointer;-webkit-tap-highlight-color:transparent">' +
      '<div class="papp-game-featured-bg" style="width:72px;height:72px;border-radius:20px;background:' + PAU.gradient(g.name) + ';opacity:.55"></div>' +
      '<div class="papp-game-featured-info">' +
        '<div style="font-size:11px;color:rgba(255,255,255,.3);text-transform:uppercase;letter-spacing:.5px;font-weight:600">Featured</div>' +
        '<div style="font-size:18px;color:#fff;font-weight:600;margin-top:4px">' + PAU.esc(g.name) + '</div>' +
        '<div style="font-size:13px;color:rgba(255,255,255,.4);margin-top:2px">' + PAU.esc(g.category || '') +
          (g.rating ? ' \u00B7 \u2605 ' + Number(g.rating).toFixed(1) : '') + '</div>' +
      '</div></div>';
  }

  function _pgaRow(g) {
    return '<div class="papp-item" onclick="openGameDetail(\'' + PAU.escAttr(g.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent">' +
      '<div class="papp-game-icon" style="background:' + PAU.gradient(g.name) + '">' +
        '<svg viewBox="0 0 20 20"><rect x="2" y="7" width="16" height="8" rx="4"/><circle cx="7" cy="11" r="1.2"/><path d="M13 9.5v3M11.5 11h3"/></svg>' +
      '</div>' +
      '<div class="papp-item-content">' +
        '<div class="papp-item-name">' + PAU.esc(g.name) + '</div>' +
        '<div class="papp-item-sub" style="display:flex;align-items:center;gap:4px">' +
          _pgaStar + ' ' + (Number(g.rating) || 0).toFixed(1) +
          (g.category ? ' \u00B7 ' + PAU.esc(g.category) : '') +
          (g.playTimeHours ? ' \u00B7 ' + g.playTimeHours + 'h' : '') +
        '</div>' +
      '</div>' +
      '<span style="font-size:11px;color:rgba(255,255,255,.2);flex-shrink:0">' + (g.sizeMB || 0) + ' MB</span>' +
      '</div>';
  }

  function _pgaBuildListHTML(ownerCharId) {
    var games = _pgaGet(ownerCharId);
    if (!games.length) {
      return PAU.emptyHTML(
        '<rect x="4" y="18" width="40" height="16" rx="8"/><circle cx="16" cy="26" r="3"/><path d="M32 23v6M29 26h6"/>',
        'No games yet',
        'Tap the dice icon to generate'
      );
    }

    var featured = games.filter(function (g) { return g.featured; })[0] || games[0];
    var h = _pgaFeatured(featured);

    var cats = [];
    games.forEach(function (g) {
      if (g.category && cats.indexOf(g.category) < 0) cats.push(g.category);
    });
    if (cats.length) {
      h += '<div class="papp-game-cats">';
      cats.slice(0, 6).forEach(function (c, i) {
        h += '<div class="papp-game-cat' + (i === 0 ? ' papp-game-cat-active' : '') + '">' + PAU.esc(c) + '</div>';
      });
      h += '</div>';
    }

    h += '<div class="papp-section" style="padding-top:8px">My Games</div>';
    games.forEach(function (g) { h += _pgaRow(g); });
    return h;
  }

  function _pgaBuildPrompt(ctx) {
    return PAU.ctxPrompt('You are generating the GAMES app of a fictional phone owner.', ctx) +
      '=== TASK ===\n' +
      'Generate 5-10 games installed on the owner\'s phone.\n\n' +
      'GROUNDING:\n' +
      '  - Games MUST fit the owner\'s personality, age, background and world.\n' +
      '  - If MEMORY or RECENT iMESSAGE mentions a game or a hobby, reflect it.\n' +
      '  - Mix casual and serious games realistically.\n\n' +
      'EACH GAME:\n' +
      '  - "name"          : game name (owner\'s native language)\n' +
      '  - "category"      : Puzzle | Action | Strategy | RPG | Casual | Sports | Music | Other\n' +
      '  - "rating"        : 3.5 ~ 5.0 (one decimal)\n' +
      '  - "sizeMB"        : integer\n' +
      '  - "playTimeHours" : number\n' +
      '  - "daysAgo"       : last played (0 ~ 90)\n' +
      '  - "thoughts"      : 1 private sentence about the game\n' +
      '  - "favoriteMoment": 1 private sentence — a moment in this game they remember\n' +
      '  - "achievements"  : array of 0-3 short strings (e.g. "全成就", "打贏最終 Boss")\n' + // i18n-ignore
      '  - "featured"      : true for EXACTLY ONE game\n\n' +
      PAU.langRule() + '\n' +
      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "games": [\n' +
      '    { "name": "Puzzle Quest", "category": "Puzzle", "rating": 4.8, "sizeMB": 124, "playTimeHours": 32, "daysAgo": 2, "thoughts": "...", "favoriteMoment": "...", "achievements": ["全成就"], "featured": true }\n' +
      '  ]\n' +
      '}\n';
  }

  function _pgaNormalize(obj, ownerCharId) {
    var now = Date.now();
    var DAY = 86400000;
    var out = [];
    var arr = Array.isArray(obj.games) ? obj.games : [];
    var hasFeatured = arr.some(function (g) { return g && g.featured; });
    arr.forEach(function (g, i) {
      if (!g || !g.name) return;
      var rating = parseFloat(g.rating);
      if (!isFinite(rating)) rating = 4.0;
      rating = Math.max(0, Math.min(5, rating));
      var daysAgo = parseFloat(g.daysAgo);
      if (!isFinite(daysAgo) || daysAgo < 0) daysAgo = Math.random() * 30;
      out.push({
        id: 'game_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'game',
        name: String(g.name).trim(),
        category: (g.category != null) ? String(g.category).trim() : '',
        rating: Math.round(rating * 10) / 10,
        sizeMB: parseInt(g.sizeMB, 10) || 0,
        playTimeHours: parseFloat(g.playTimeHours) || 0,
        lastPlayed: now - daysAgo * DAY,
        thoughts: (g.thoughts != null) ? String(g.thoughts).trim() : '',
        favoriteMoment: (g.favoriteMoment != null) ? String(g.favoriteMoment).trim() : '',
        achievements: Array.isArray(g.achievements) ? g.achievements.filter(function (x) { return x && String(x).trim(); }).map(function (x) { return String(x).trim(); }).slice(0, 5) : [],
        featured: hasFeatured ? !!g.featured : (i === 0)
      });
    });
    return out;
  }

  // ══════════════════════════════════════════════
  //  詳情頁
  // ══════════════════════════════════════════════
  function _pgaDetailHTML(g) {
    var h = '';
    h += PDetail.hero(g.id || g.name, g.name);
    h += PDetail.meta([
      { label: 'Category', value: g.category || '' },
      { label: 'Rating', value: g.rating ? '\u2605 ' + Number(g.rating).toFixed(1) : '' },
      { label: 'Size', value: g.sizeMB ? g.sizeMB + ' MB' : '' },
      { label: 'Play Time', value: g.playTimeHours ? g.playTimeHours + ' h' : '' },
      { label: 'Last Played', value: g.lastPlayed ? PDetail.fmtDate(g.lastPlayed, true) : '' }
    ]);
    if (g.achievements && g.achievements.length) {
      h += PDetail.section('\u6210\u5C31');
      h += PDetail.chips(g.achievements);
    }
    if (g.favoriteMoment) h += PDetail.quote('\u6700\u611B\u7684\u4E00\u523B', g.favoriteMoment);
    if (g.thoughts) h += PDetail.quote('\u5FC3\u5F97', g.thoughts);
    if (!g.favoriteMoment && !g.thoughts) h += PDetail.hint('\u91CD\u65B0\u751F\u6210\u53EF\u7372\u5F97\u66F4\u591A\u7D30\u7BC0');
    return h;
  }

  window.openGameDetail = function (id) {
    var g = PDetail.byId(_pgaGet(PAU.ownerCharId()), id);
    if (!g) { showToast('Game not found'); return; }
    PDetail.open({ appId: 'games', title: g.name, bodyHTML: _pgaDetailHTML(g) });
  };

  window.rollGamesData = function () {
    return PAU.generate({
      appId: 'games', stateKey: 'gamesData',
      makePrompt: _pgaBuildPrompt, normalize: _pgaNormalize,
      loadingText: 'Loading games...', chatLimit: 30
    });
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.games = function () {
      PAU.injectDice('rollGamesData');
      return _pgaBuildListHTML(PAU.ownerCharId());
    };
  }

  window.__pgaTest = { buildListHTML: _pgaBuildListHTML, buildPrompt: _pgaBuildPrompt, normalize: _pgaNormalize };
  console.log('[phone-games.js] loaded');
})();
