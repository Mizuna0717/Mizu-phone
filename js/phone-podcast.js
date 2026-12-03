// ==========================================================
//  PHONE PODCAST APP
//  真資料版：骰子 + AI 生成（訂閱節目 / 集數 / 私人心得）
// ==========================================================

;(function () {
  'use strict';

  function _ppodGet(ownerCharId) {
    return PAU.list('podcastData', ownerCharId).filter(function (s) { return s.type === 'show'; });
  }

  function _ppodRow(s) {
    return '<div class="papp-item" onclick="openPodcastDetail(\'' + PAU.escAttr(s.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent">' +
      '<div class="papp-pod-cover" style="background:' + PAU.gradient(s.name) + '">' +
        '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="2.5"/><path d="M5 10a5 5 0 0110 0M2 10a8 8 0 0116 0"/></svg>' +
      '</div>' +
      '<div class="papp-item-content">' +
        '<div class="papp-item-top">' +
          '<span class="papp-item-name">' + PAU.esc(s.name) + '</span>' +
          (s.newEpisodes > 0 ? '<div class="papp-badge" style="min-width:16px;height:16px;font-size:10px;padding:0 4px">' + s.newEpisodes + '</div>' : '') +
        '</div>' +
        '<div class="papp-item-sub">' + PAU.esc(s.host || '') +
          (s.episodeCount ? ' \u00B7 ' + s.episodeCount + ' episodes' : '') + '</div>' +
        (s.description ? '<div style="font-size:12px;color:rgba(255,255,255,.25);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + PAU.esc(s.description) + '</div>' : '') +
      '</div>' +
      '<span class="papp-item-chevron">&gt;</span>' +
      '</div>';
  }

  function _ppodBuildListHTML(ownerCharId) {
    var shows = _ppodGet(ownerCharId);
    if (!shows.length) {
      return PAU.emptyHTML(
        '<circle cx="24" cy="24" r="8"/><path d="M12 24a12 12 0 0124 0M6 24a18 18 0 0136 0M24 32v8M20 42h8"/>',
        'No podcasts yet',
        'Tap the dice icon to generate'
      );
    }

    var h = '<div class="papp-section" style="padding-top:12px">Your Shows</div>';
    shows.forEach(function (s) { h += _ppodRow(s); });

    var cats = [];
    shows.forEach(function (s) {
      if (s.category && cats.indexOf(s.category) < 0) cats.push(s.category);
    });
    if (cats.length) {
      h += '<div class="papp-section">Browse</div>';
      cats.slice(0, 6).forEach(function (c) {
        h += '<div class="papp-item"><div class="papp-item-content"><div class="papp-item-name" style="font-size:14px">' +
          PAU.esc(c) + '</div></div><span class="papp-item-chevron">&gt;</span></div>';
      });
    }
    return h;
  }

  function _ppodBuildPrompt(ctx) {
    return PAU.ctxPrompt('You are generating the PODCAST app of a fictional phone owner.', ctx) +
      '=== TASK ===\n' +
      'Generate 5-10 podcast shows the owner follows.\n\n' +
      'GROUNDING:\n' +
      '  - Topics MUST fit the owner\'s personality, occupation, culture and world.\n' +
      '  - If MEMORY or RECENT iMESSAGE mentions a topic, include a matching show.\n' +
      '  - Mix news, culture, science, true crime, comedy, sleep, etc.\n\n' +
      'EACH SHOW:\n' +
      '  - "name"         : show name\n' +
      '  - "host"         : host / studio\n' +
      '  - "category"     : News | Technology | Culture | Science | True Crime | Comedy | Health | Other\n' +
      '  - "episodeCount" : integer\n' +
      '  - "newEpisodes"  : 0-3\n' +
      '  - "description"  : 1 sentence about the show\n' +
      '  - "episodeTitle" : latest episode title\n' +
      '  - "episodeDesc"  : 1 sentence about the latest episode\n' +
      '  - "thoughts"     : 1 private sentence about why they listen\n\n' +
      PAU.langRule() + '\n' +
      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "shows": [\n' +
      '    { "name": "The Daily Brief", "host": "News Network", "category": "News", "episodeCount": 142, "newEpisodes": 2, "description": "...", "episodeTitle": "...", "episodeDesc": "...", "thoughts": "..." }\n' +
      '  ]\n' +
      '}\n';
  }

  function _ppodNormalize(obj, ownerCharId) {
    var now = Date.now();
    var out = [];
    (Array.isArray(obj.shows) ? obj.shows : []).forEach(function (s, i) {
      if (!s || !s.name) return;
      out.push({
        id: 'show_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'show',
        name: String(s.name).trim(),
        host: (s.host != null) ? String(s.host).trim() : '',
        category: (s.category != null) ? String(s.category).trim() : '',
        episodeCount: parseInt(s.episodeCount, 10) || 0,
        newEpisodes: Math.max(0, parseInt(s.newEpisodes, 10) || 0),
        description: (s.description != null) ? String(s.description).trim() : '',
        episodeTitle: (s.episodeTitle != null) ? String(s.episodeTitle).trim() : '',
        episodeDesc: (s.episodeDesc != null) ? String(s.episodeDesc).trim() : '',
        thoughts: (s.thoughts != null) ? String(s.thoughts).trim() : '',
        timestamp: now - i * 3600000
      });
    });
    return out;
  }

  // ══════════════════════════════════════════════
  //  詳情頁
  // ══════════════════════════════════════════════
  function _ppodDetailHTML(s) {
    var h = '';
    h += PDetail.hero(s.id || s.name, s.category || '');
    h += PDetail.meta([
      { label: 'Host', value: s.host || '' },
      { label: 'Category', value: s.category || '' },
      { label: 'Episodes', value: s.episodeCount ? s.episodeCount + '' : '' },
      { label: 'New', value: s.newEpisodes ? s.newEpisodes + ' episodes' : '' }
    ]);
    if (s.description) h += PDetail.text('\u7BC0\u76EE\u4ECB\u7D39', s.description);
    if (s.episodeTitle || s.episodeDesc) {
      h += PDetail.section('\u6700\u65B0\u4E00\u96C6');
      h += PDetail.text('', s.episodeTitle || '');
      if (s.episodeDesc) h += PDetail.text('', s.episodeDesc);
    }
    if (s.thoughts) h += PDetail.quote('\u70BA\u4EC0\u9EBC\u807D', s.thoughts);
    if (!s.episodeTitle && !s.thoughts) h += PDetail.hint('\u91CD\u65B0\u751F\u6210\u53EF\u7372\u5F97\u66F4\u591A\u7D30\u7BC0');
    return h;
  }

  window.openPodcastDetail = function (id) {
    var s = PDetail.byId(_ppodGet(PAU.ownerCharId()), id);
    if (!s) { showToast('Show not found'); return; }
    PDetail.open({ appId: 'podcast', title: s.name, bodyHTML: _ppodDetailHTML(s) });
  };

  window.rollPodcastData = function () {
    return PAU.generate({
      appId: 'podcast', stateKey: 'podcastData',
      makePrompt: _ppodBuildPrompt, normalize: _ppodNormalize,
      loadingText: 'Loading podcasts...', chatLimit: 30
    });
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.podcast = function () {
      PAU.injectDice('rollPodcastData');
      return _ppodBuildListHTML(PAU.ownerCharId());
    };
  }

  window.__ppodTest = { buildListHTML: _ppodBuildListHTML, buildPrompt: _ppodBuildPrompt, normalize: _ppodNormalize };
  console.log('[phone-podcast.js] loaded');
})();
