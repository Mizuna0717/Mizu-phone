// ==========================================================
//  PHONE BOOKS APP
//  真資料版：骰子 + AI 生成（閱讀清單 / 進度 / 書摘，掛載人設與記憶）
// ==========================================================

;(function () {
  'use strict';

  function _pbkGet(ownerCharId) {
    return PAU.list('booksData', ownerCharId).filter(function (b) { return b.type === 'book'; });
  }

  function _pbkReadingCard(b) {
    var pct = Math.max(0, Math.min(100, Number(b.progress) || 0));
    return '<div class="papp-books-card" onclick="openBookDetail(\'' + PAU.escAttr(b.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent">' +
      '<div class="papp-books-cover" style="background:' + PAU.gradient(b.title) + '"></div>' +
      '<div class="papp-item-content">' +
        '<div class="papp-item-name">' + PAU.esc(b.title) + '</div>' +
        '<div style="font-size:12px;color:rgba(255,255,255,.3);margin-top:2px">' + PAU.esc(b.author) + '</div>' +
        (b.favoriteQuote ? '<div class="papp-item-sub" style="font-size:12px;font-style:italic">\u201C' + PAU.esc(b.favoriteQuote) + '\u201D</div>' : '') +
        '<div class="papp-books-progress">' +
          '<div class="papp-books-progress-track"><div class="papp-books-progress-fill" style="width:' + pct + '%"></div></div>' +
          '<span class="papp-books-pct">' + pct + '%</span>' +
        '</div>' +
      '</div></div>';
  }

  function _pbkLibraryRow(b) {
    var pct = Math.max(0, Math.min(100, Number(b.progress) || 0));
    var finished = (b.status === 'finished') || pct >= 100;
    var tail = finished
      ? '<svg viewBox="0 0 16 16" style="width:16px;height:16px;stroke:rgba(48,209,88,.6);fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0"><path d="M3 8l4 4 6-8"/></svg>'
      : '<span style="font-size:11px;color:rgba(255,255,255,.2);flex-shrink:0">' + pct + '%</span>';
    return '<div class="papp-item" onclick="openBookDetail(\'' + PAU.escAttr(b.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent">' +
      '<div class="papp-books-cover-sm" style="background:' + PAU.gradient(b.title) + '"></div>' +
      '<div class="papp-item-content">' +
        '<div class="papp-item-name">' + PAU.esc(b.title) + '</div>' +
        '<div style="font-size:12px;color:rgba(255,255,255,.25);margin-top:1px">' + PAU.esc(b.author) +
          (b.genre ? ' \u00B7 ' + PAU.esc(b.genre) : '') + '</div>' +
      '</div>' + tail + '</div>';
  }

  function _pbkBuildListHTML(ownerCharId) {
    var books = _pbkGet(ownerCharId);
    if (!books.length) {
      return PAU.emptyHTML(
        '<path d="M6 38V12c6-2 10 0 18 2 8-2 12-4 18-2v26c-6-2-10 0-18 2-8-2-12-4-18-2z"/><path d="M24 14v26"/>',
        'No books yet',
        'Tap the dice icon to generate'
      );
    }

    var reading = books.filter(function (b) { return b.status === 'reading'; });
    var rest = books.filter(function (b) { return b.status !== 'reading'; });

    var h = '';
    if (reading.length) {
      h += '<div class="papp-section" style="padding-top:12px">Currently Reading</div>';
      reading.forEach(function (b) { h += _pbkReadingCard(b); });
    }
    h += '<div class="papp-section">Library</div>';
    if (!rest.length) {
      h += '<div style="padding:12px 16px;color:rgba(255,255,255,.25);font-size:13px">Nothing else yet</div>';
    } else {
      rest.forEach(function (b) { h += _pbkLibraryRow(b); });
    }
    return h;
  }

  function _pbkBuildPrompt(ctx) {
    return PAU.ctxPrompt('You are generating the BOOKS app of a fictional phone owner.', ctx) +
      '=== TASK ===\n' +
      'Generate 6-12 books from the owner\'s library.\n\n' +
      'GROUNDING:\n' +
      '  - Reading taste MUST fit the owner\'s personality, background, culture and world.\n' +
      '  - If MEMORY or RECENT iMESSAGE mentions a book/topic, include a matching book.\n' +
      '  - Mix: currently reading, finished, wishlist.\n' +
      '  - You may use real books OR invent plausible ones.\n\n' +
      'EACH BOOK:\n' +
      '  - "title", "author", "genre"\n' +
      '  - "progress" : 0-100\n' +
      '  - "status"   : "reading" | "finished" | "wishlist"\n' +
      '  - "favoriteQuote" : 1 quote the owner loves (or "")\n' +
      '  - "quoteThoughts" : 1 private sentence about the quote (or "")\n' +
      '  - "review"        : 1-2 sentences reading impression (first person)\n' +
      '  - "whyReading"    : 1 sentence — why they picked this book\n' +
      '  - "startedAt"     : "daysAgo" number (optional, -1 if unknown)\n\n' +
      'Aim for 1-3 "reading" books with progress between 10 and 90.\n\n' +
      PAU.langRule() + '\n' +
      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "books": [\n' +
      '    {\n' +
      '      "title": "The Silent Patient",\n' +
      '      "author": "Alex Michaelides",\n' +
      '      "genre": "Mystery",\n' +
      '      "progress": 72,\n' +
      '      "status": "reading",\n' +
      '      "favoriteQuote": "...",\n' +
      '      "quoteThoughts": "...",\n' +
      '      "review": "...",\n' +
      '      "whyReading": "..."\n' +
      '    }\n' +
      '  ]\n' +
      '}\n';
  }

  function _pbkNormalize(obj, ownerCharId) {
    var now = Date.now();
    var out = [];
    (Array.isArray(obj.books) ? obj.books : []).forEach(function (b, i) {
      if (!b || !b.title) return;
      var pct = parseInt(b.progress, 10);
      if (!isFinite(pct)) pct = 0;
      pct = Math.max(0, Math.min(100, pct));
      var status = String(b.status || '').toLowerCase();
      if (['reading', 'finished', 'wishlist'].indexOf(status) < 0) {
        status = (pct >= 100) ? 'finished' : (pct > 0 ? 'reading' : 'wishlist');
      }
      if (status === 'finished') pct = 100;
      out.push({
        id: 'book_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'book',
        title: String(b.title).trim(),
        author: (b.author != null) ? String(b.author).trim() : 'Unknown',
        genre: (b.genre != null) ? String(b.genre).trim() : '',
        progress: pct,
        status: status,
        favoriteQuote: (b.favoriteQuote != null) ? String(b.favoriteQuote).trim() : '',
        quoteThoughts: (b.quoteThoughts != null) ? String(b.quoteThoughts).trim() : '',
        review: (b.review != null) ? String(b.review).trim() : '',
        whyReading: (b.whyReading != null) ? String(b.whyReading).trim() : '',
        startedAt: (function () {
          var d = parseInt(b.startedAt, 10);
          return (isFinite(d) && d >= 0) ? (now - d * 86400000) : 0;
        })(),
        timestamp: now - i * 86400000
      });
    });
    return out;
  }

  // ══════════════════════════════════════════════
  //  詳情頁
  // ══════════════════════════════════════════════
  function _pbkDetailHTML(b) {
    var pct = Math.max(0, Math.min(100, Number(b.progress) || 0));
    var h = '';
    h += PDetail.hero(b.id || b.title, b.status === 'reading' ? pct + '%' : '');
    h += PDetail.meta([
      { label: 'Author', value: b.author || '' },
      { label: 'Genre', value: b.genre || '' },
      { label: 'Status', value: b.status || '' },
      { label: 'Progress', value: pct + '%' },
      { label: 'Started', value: b.startedAt ? PDetail.fmtDate(b.startedAt) : '' }
    ]);
    if (b.favoriteQuote) h += PDetail.quote('\u6700\u611B\u66F8\u6458', b.favoriteQuote);
    if (b.quoteThoughts) h += PDetail.quote('\u770B\u5230\u9019\u53E5\u6642', b.quoteThoughts);
    if (b.review) h += PDetail.text('\u8B80\u5F8C\u5FC3\u5F97', b.review);
    if (b.whyReading) h += PDetail.quote('\u70BA\u4EC0\u9EBC\u8B80\u9019\u672C', b.whyReading);
    if (!b.review && !b.favoriteQuote) h += PDetail.hint('\u91CD\u65B0\u751F\u6210\u53EF\u7372\u5F97\u66F8\u6458\u8207\u5FC3\u5F97');
    return h;
  }

  window.openBookDetail = function (id) {
    var b = PDetail.byId(_pbkGet(PAU.ownerCharId()), id);
    if (!b) { showToast('Book not found'); return; }
    PDetail.open({ appId: 'books', title: b.title, bodyHTML: _pbkDetailHTML(b) });
  };

  window.rollBooksData = function () {
    return PAU.generate({
      appId: 'books', stateKey: 'booksData',
      makePrompt: _pbkBuildPrompt, normalize: _pbkNormalize,
      loadingText: 'Shelving books...', chatLimit: 30
    });
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.books = function () {
      PAU.injectDice('rollBooksData');
      return _pbkBuildListHTML(PAU.ownerCharId());
    };
  }

  window.__pbkTest = { buildListHTML: _pbkBuildListHTML, buildPrompt: _pbkBuildPrompt, normalize: _pbkNormalize };
  console.log('[phone-books.js] loaded');
})();
