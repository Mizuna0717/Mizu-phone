// ==========================================================
//  PHONE NEWS APP
//  真資料版：骰子 + AI 生成（新聞 / 分類，嚴格貼合角色的世界）
// ==========================================================

;(function () {
  'use strict';

  function _pnewsGet(ownerCharId) {
    return PAU.list('newsData', ownerCharId).filter(function (x) { return x.type === 'article'; })
      .sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
  }

  function _pnewsBuildListHTML(ownerCharId) {
    var articles = _pnewsGet(ownerCharId);
    if (!articles.length) {
      return PAU.emptyHTML(
        '<rect x="4" y="6" width="40" height="36" rx="3"/><path d="M4 16h40"/><rect x="10" y="22" width="12" height="12"/><path d="M28 24h12M28 30h12M28 36h8"/>',
        'No news yet',
        'Tap the dice icon to generate'
      );
    }

    var featured = articles.filter(function (a) { return a.featured; })[0] || articles[0];
    var rest = articles.filter(function (a) { return a !== featured; });

    var h = '<div class="papp-segments"><div class="papp-seg papp-seg-active">For You</div></div>';

    h += '<div class="papp-news-featured" onclick="openNewsDetail(\'' + PAU.escAttr(featured.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent">' +
      '<div class="papp-news-featured-img" style="background:' + PAU.gradient(featured.title) + '"></div>' +
      '<div class="papp-news-featured-info">' +
        '<div class="papp-news-source">' + PAU.esc(featured.source) + '</div>' +
        '<div class="papp-news-headline">' + PAU.esc(featured.title) + '</div>' +
        '<div class="papp-news-meta">' + PAU.esc(PAU.timeAgo(featured.timestamp)) + '</div>' +
      '</div></div>';

    rest.forEach(function (a) {
      h += '<div class="papp-news-item" onclick="openNewsDetail(\'' + PAU.escAttr(a.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent">' +
        '<div class="papp-news-item-content">' +
          '<div class="papp-news-item-source">' + PAU.esc(a.source) + '</div>' +
          '<div class="papp-news-item-title">' + PAU.esc(a.title) + '</div>' +
          '<div class="papp-news-item-meta">' + PAU.esc(PAU.timeAgo(a.timestamp)) +
            (a.category ? ' -- ' + PAU.esc(a.category) : '') + '</div>' +
        '</div>' +
        '<div class="papp-news-item-thumb" style="background:' + PAU.gradient(a.title) + '"></div>' +
        '</div>';
    });

    var cats = [];
    articles.forEach(function (a) {
      if (a.category && cats.indexOf(a.category) < 0) cats.push(a.category);
    });
    if (cats.length) {
      h += '<div class="papp-section">Topics</div>';
      cats.slice(0, 6).forEach(function (c) {
        h += '<div class="papp-item"><div class="papp-item-content"><div class="papp-item-name" style="font-size:14px">' +
          PAU.esc(c) + '</div></div><span class="papp-item-chevron">&gt;</span></div>';
      });
    }
    return h;
  }

  function _pnewsBuildPrompt(ctx) {
    return PAU.ctxPrompt('You are generating the NEWS app of a fictional phone owner.', ctx) +
      '=== TASK ===\n' +
      'Generate 8-15 news articles the owner would see.\n\n' +
      'GROUNDING:\n' +
      '  - EVERY source/topic MUST fit the owner\'s world, region and era.\n' +
      '  - NEVER inject brands/places/slang that do not exist in their world.\n' +
      '  - Interest mix MUST follow the owner\'s personality and occupation.\n\n' +
      'EACH ARTICLE:\n' +
      '  - "source"   : news outlet name\n' +
      '  - "title"    : headline\n' +
      '  - "category" : Technology | Business | Science | Health | Culture | Sports | World | Local\n' +
      '  - "summary"  : 1 sentence\n' +
      '  - "body"     : array of 2-4 paragraphs (each 1-2 sentences, native language)\n' +
      '  - "thoughts" : owner\'s private reaction after reading (1-2 sentences, first person)\n' +
      '  - "daysAgo"  : 0 ~ 14\n' +
      '  - "featured" : true for EXACTLY ONE\n\n' +
      PAU.langRule() + '\n' +
      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "articles": [\n' +
      '    { "source": "Tech Daily", "title": "...", "category": "Technology", "summary": "...", "body": ["...", "..."], "thoughts": "...", "daysAgo": 1, "featured": true }\n' +
      '  ]\n' +
      '}\n';
  }

  function _pnewsNormalize(obj, ownerCharId) {
    var now = Date.now();
    var DAY = 86400000;
    var arr = Array.isArray(obj.articles) ? obj.articles : [];
    var hasFeatured = arr.some(function (a) { return a && a.featured; });
    var out = [];
    arr.forEach(function (a, i) {
      if (!a || !a.title) return;
      var daysAgo = parseFloat(a.daysAgo);
      if (!isFinite(daysAgo) || daysAgo < 0) daysAgo = Math.random() * 7;
      out.push({
        id: 'news_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'article',
        source: (a.source != null) ? String(a.source).trim() : '',
        title: String(a.title).trim(),
        category: (a.category != null) ? String(a.category).trim() : '',
        summary: (a.summary != null) ? String(a.summary).trim() : '',
        body: Array.isArray(a.body) ? a.body.filter(function (x) { return x && String(x).trim(); }).map(function (x) { return String(x).trim(); }).slice(0, 6) : [],
        thoughts: (a.thoughts != null) ? String(a.thoughts).trim() : '',
        timestamp: now - daysAgo * DAY,
        featured: hasFeatured ? !!a.featured : (i === 0)
      });
    });
    return out;
  }

  // ══════════════════════════════════════════════
  //  詳情頁
  // ══════════════════════════════════════════════
  function _pnewsDetailHTML(a) {
    var h = '';
    h += PDetail.hero(a.id || a.title, a.category || '');
    h += PDetail.meta([
      { label: 'Source', value: a.source || '' },
      { label: 'Category', value: a.category || '' },
      { label: 'Time', value: PAU.timeAgo(a.timestamp) }
    ]);
    if (a.summary) h += PDetail.text('\u6458\u8981', a.summary);
    if (Array.isArray(a.body) && a.body.length) {
      h += PDetail.section('\u6B63\u6587');
      a.body.forEach(function (p) { h += PDetail.text('', p); });
    }
    if (a.thoughts) h += PDetail.quote('\u8B80\u5F8C\u611F', a.thoughts);
    if (!a.body.length && !a.thoughts) h += PDetail.hint('\u91CD\u65B0\u751F\u6210\u53EF\u7372\u5F97\u6B63\u6587\u8207\u8B80\u5F8C\u611F');
    return h;
  }

  window.openNewsDetail = function (id) {
    var a = PDetail.byId(_pnewsGet(PAU.ownerCharId()), id);
    if (!a) { showToast('Article not found'); return; }
    PDetail.open({ appId: 'news', title: a.title, bodyHTML: _pnewsDetailHTML(a) });
  };

  window.rollNewsData = function () {
    return PAU.generate({
      appId: 'news', stateKey: 'newsData',
      makePrompt: _pnewsBuildPrompt, normalize: _pnewsNormalize,
      loadingText: 'Fetching news...', chatLimit: 30
    });
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.news = function () {
      PAU.injectDice('rollNewsData');
      return _pnewsBuildListHTML(PAU.ownerCharId());
    };
  }

  window.__pnewsTest = { buildListHTML: _pnewsBuildListHTML, buildPrompt: _pnewsBuildPrompt, normalize: _pnewsNormalize };
  console.log('[phone-news.js] loaded');
})();
