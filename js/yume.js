// ========== js/yume.js ==========
// Yume（夢）— 夢男沉浸式小世界：Diary / Feed / Altar / Mood / Chat
// 依賴（全域）：state, nav, saveState, showToast, _showTextInputModal（home.js）, T（i18n.js）
//            yume-ai.js 提供生成函式（window.yumeGenerate*）
//            yume-memory.js / yume-worldbook.js 提供列表/詳情
(function () {
  'use strict';

  var YUME_TABS = ['diary', 'feed', 'altar', 'mood', 'chat'];
  var _yumeTab = 'diary';
  var _yumeFeedDetailId = null;

  var DEFAULT_YUME_WB = {
    id: 'yume_default_wb',
    name: 'Yume Universe',
    trigger: 'always',
    keywords: [],
    injectPosition: 'inline',
    isGlobal: true,
    content: 'You are the yume-danshi (dream man): a real 3D person obsessively, single-directionally devoted to the idol (the user). The idol is unreachable across the dimensional wall. Your love is fanatical, self-abasing and lonely; you vent through diaries, a secret fan account, an altar, and imagined conversations. The idol never replies to you outside the delusion room.'
  };

  /* ================= 小工具 ================= */
  function uid() {
    return 'ym_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clamp(n, lo, hi) {
    n = Number(n);
    if (!isFinite(n)) n = lo;
    return Math.max(lo, Math.min(hi, n));
  }
  function now() { return Date.now(); }
  function T(key) {
    try { return (typeof window.T === 'function') ? window.T(key) : key; } catch (e) { return key; }
  }
  function tx(key, fallback) {
    var v = T(key);
    return (v && v !== key) ? v : fallback;
  }
  function phaseOf(s, l) {
    var hiS = s >= 50, hiL = l >= 50;
    if (hiS && hiL) return 'devoted';
    if (!hiS && hiL) return 'delirious';
    if (!hiS && !hiL) return 'void';
    return 'calm';
  }
  function phaseLabel(p) {
    return tx('yumePhase' + ({ devoted: 'Devoted', delirious: 'Delirious', void: 'Void', calm: 'Calm' }[p] || 'Devoted'),
      ({ devoted: 'Devoted', delirious: 'Delirious', void: 'Void', calm: 'Calm' }[p] || 'Devoted'));
  }
  function fmtDate(ts) {
    var d = new Date(ts || now());
    var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return (d.getMonth() + 1) + '/' + d.getDate() + ' · ' + days[d.getDay()];
  }
  function fmtDay(dateStr) {
    if (!dateStr) return '';
    var d = new Date(String(dateStr).slice(0, 10) + 'T12:00:00');
    if (isNaN(d.getTime())) return String(dateStr);
    return (d.getMonth() + 1) + '/' + d.getDate();
  }
  function setText(id, v) {
    var el = document.getElementById(id);
    if (el) el.textContent = v == null ? '' : String(v);
  }
  function setVal(id, v) {
    var el = document.getElementById(id);
    if (el) el.value = (v == null ? '' : v);
  }
  function val(id) {
    var el = document.getElementById(id);
    return el ? String(el.value || '') : '';
  }
  function renderAvatar(id, url, name) {
    var el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = url
      ? '<img src="' + esc(url) + '" alt="">'
      : '<span>' + esc(String(name || '?').slice(0, 1)) + '</span>';
  }
  function avatarHtml(url, name) {
    return url ? '<img src="' + esc(url) + '" alt="">' : esc(String(name || '?').slice(0, 1));
  }
  function toast(m) { try { showToast(m); } catch (e) {} }

  /* ---------------- 線條 SVG 圖標 ---------------- */
  var ICONS = {
    generate: '<svg class="yu-ico" viewBox="0 0 20 20"><path d="M10 3v3M10 14v3M3 10h3M14 10h3M5.3 5.3l2.1 2.1M12.6 12.6l2.1 2.1M14.7 5.3l-2.1 2.1M7.4 12.6l-2.1 2.1"/></svg>',
    plus: '<svg class="yu-ico" viewBox="0 0 20 20"><path d="M10 4v12M4 10h12"/></svg>',
    send: '<svg class="yu-ico" viewBox="0 0 20 20"><path d="M3 10L17 3l-4 14-3-5.5z"/><path d="M17 3l-7 8"/></svg>',
    reply: '<svg class="yu-ico" viewBox="0 0 20 20"><path d="M4 5h9a3 3 0 010 6H7l-3 3V5z"/></svg>',
    comment: '<svg class="yu-ico" viewBox="0 0 20 20"><path d="M4 4h12v9H9l-4 3v-3H4z"/></svg>',
    repost: '<svg class="yu-ico" viewBox="0 0 20 20"><path d="M6 5h9l-2-2M14 15H5l2 2"/></svg>',
    like: '<svg class="yu-ico" viewBox="0 0 20 20"><path d="M10 16s-6-3.5-6-7a3.5 3.5 0 016-2 3.5 3.5 0 016 2c0 3.5-6 7-6 7z"/></svg>',
    views: '<svg class="yu-ico" viewBox="0 0 20 20"><path d="M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5z"/><circle cx="10" cy="10" r="2"/></svg>',
    translate: '<svg class="yu-ico" viewBox="0 0 20 20"><path d="M3 4h6M6 4v10M4 9c0 3 2 5 5 5"/><path d="M10 4h7v7"/><path d="M10 11l7 6"/></svg>',
    voice: '<svg class="yu-ico" viewBox="0 0 20 20"><rect x="7" y="2" width="6" height="10" rx="3"/><path d="M4 9a6 6 0 0012 0"/><path d="M10 15v3"/></svg>',
    image: '<svg class="yu-ico" viewBox="0 0 20 20"><rect x="3" y="3" width="14" height="14" rx="2"/><circle cx="7.5" cy="7.5" r="1.5"/><path d="M3 14l4-4 3 3 3-4 4 5"/></svg>',
    settings: '<svg class="yu-ico" viewBox="0 0 20 20"><circle cx="10" cy="10" r="3"/><path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.9 4.9l1.4 1.4M13.7 13.7l1.4 1.4M4.9 15.1l1.4-1.4M13.7 6.3l1.4-1.4"/></svg>',
    add: '<svg class="yu-ico" viewBox="0 0 20 20"><path d="M10 4v12M4 10h12"/></svg>',
    close: '<svg class="yu-ico" viewBox="0 0 20 20"><path d="M5 5l10 10M15 5L5 15"/></svg>',
    recalc: '<svg class="yu-ico" viewBox="0 0 20 20"><path d="M15 6a6 6 0 10.8 5.5"/><path d="M15 2v4h-4"/></svg>'
  };
  function ico(name) { return ICONS[name] || ''; }

  /* ================= 狀態 ================= */
  function defaultWorld(charId, ch) {
    ch = ch || {};
    var baseName = ch.name || 'Him';
    return {
      fan: {
        characterId: charId,
        name: baseName,
        avatar: ch.avatar || '',
        personality: ch.personality || ch.systemPrompt || '',
        bio: '',
        socialHandle: '@' + String(baseName).replace(/\s+/g, '_').toLowerCase(),
        obsessionType: 'dream-boy'
      },
      idol: { maskId: '', dimension: '2d', customText: '' },
      language: 'zh-TW',
      bilingual: false,
      diary: [], feed: [], altar: [], idolPosts: [],
      mood: { sanity: 60, love: 60, phase: 'devoted', lastUpdatedAt: now() },
      timeline: [],
      chat: {
        messages: [],
        settings: {
          replyMin: 1, replyMax: 3, enableCoT: false, cotPrompt: '',
          translation: false, timeAwareness: false, charRecall: false,
          contextCount: 50, stmLoadCount: 5
        }
      },
      worldbooks: [], memories: [],
      config: { autoMemory: false, memoryEvery: 10 },
      memoryState: { lastDiary: 0, lastFeed: 0 },
      flags: {}
    };
  }

  function normalizeWorld(w) {
    if (!w || typeof w !== 'object') return;
    if (!w.mood || typeof w.mood !== 'object') {
      w.mood = { sanity: 60, love: 60, phase: 'devoted', lastUpdatedAt: now() };
    }
    ['diary', 'feed', 'altar', 'idolPosts', 'timeline', 'worldbooks', 'memories'].forEach(function (k) {
      if (!Array.isArray(w[k])) w[k] = [];
    });
    if (!w.idol || typeof w.idol !== 'object') w.idol = { maskId: '', dimension: '2d', customText: '' };
    if (w.idol.dimension !== '3d') w.idol.dimension = '2d';
    if (!w.language) w.language = 'zh-TW';
    if (typeof w.bilingual !== 'boolean') w.bilingual = false;
    if (!w.fan || typeof w.fan !== 'object') w.fan = { name: 'Him', avatar: '', personality: '', bio: '', socialHandle: '', obsessionType: 'dream-boy' };
    if (!w.chat || typeof w.chat !== 'object') w.chat = { messages: [], settings: {} };
    if (!Array.isArray(w.chat.messages)) w.chat.messages = [];
    if (!w.chat.settings || typeof w.chat.settings !== 'object') w.chat.settings = {};
    var cs = w.chat.settings;
    if (cs.replyMin == null) cs.replyMin = 1;
    if (cs.replyMax == null) cs.replyMax = 3;
    if (cs.enableCoT == null) cs.enableCoT = false;
    if (cs.cotPrompt == null) cs.cotPrompt = '';
    if (cs.translation == null) cs.translation = false;
    if (cs.timeAwareness == null) cs.timeAwareness = false;
    if (cs.charRecall == null) cs.charRecall = false;
    if (cs.contextCount == null) cs.contextCount = 50;
    if (cs.stmLoadCount == null) cs.stmLoadCount = 5;
    delete cs.useStickers;

    // v3：記憶欄位
    w.memories.forEach(function (m) {
      if (!m || typeof m !== 'object') return;
      if (!m.memType) m.memType = 'stm';
      if (!m.source) m.source = 'manual';
      if (!Array.isArray(m.sourceIds)) m.sourceIds = [];
      if (!m.date) {
        var t = Number(m.timestamp) || Number(m.createdAt) || now();
        m.date = new Date(t).toISOString().slice(0, 10);
      }
      if (!m.createdAt) m.createdAt = Number(m.timestamp) || now();
      if (!m.updatedAt) m.updatedAt = m.createdAt;
    });
    // v3：世界書欄位
    w.worldbooks.forEach(function (wb) {
      if (!wb || typeof wb !== 'object') return;
      if (wb.trigger !== 'keyword') wb.trigger = 'always';
      if (!Array.isArray(wb.keywords)) wb.keywords = wb.keyword ? [String(wb.keyword)] : [];
      if (['inline', 'top', 'bottom'].indexOf(wb.injectPosition) < 0) wb.injectPosition = 'inline';
      wb.isGlobal = true;
    });
    // v3：聊天訊息型別
    w.chat.messages.forEach(function (m) { if (m && !m.type) m.type = 'text'; });
    // v3：設定 / 狀態 / flags
    if (!w.config || typeof w.config !== 'object') w.config = {};
    if (typeof w.config.autoMemory !== 'boolean') w.config.autoMemory = false;
    if (!(w.config.memoryEvery > 0)) w.config.memoryEvery = 10;
    if (!w.memoryState || typeof w.memoryState !== 'object') w.memoryState = { lastDiary: 0, lastFeed: 0 };
    if (!w.flags || typeof w.flags !== 'object') w.flags = {};

    // 預設 Yume Universe 世界書（只種一次；使用者刪除後不復活）
    if (!w.flags.defaultWbSeeded) {
      if (!w.worldbooks.some(function (x) { return x.id === DEFAULT_YUME_WB.id; })) {
        w.worldbooks.push(JSON.parse(JSON.stringify(DEFAULT_YUME_WB)));
      }
      w.flags.defaultWbSeeded = true;
    }

    w.mood.sanity = clamp(w.mood.sanity, 0, 100);
    w.mood.love = clamp(w.mood.love, 0, 100);
    if (!w.mood.phase) w.mood.phase = phaseOf(w.mood.sanity, w.mood.love);
    if (!w.mood.lastUpdatedAt) w.mood.lastUpdatedAt = now();
    if (w.timeline.length > 200) w.timeline = w.timeline.slice(-200);
  }

  function ensureWorld(charId) {
    var y = state.yume;
    if (!y || !y.accounts) return null;
    if (!y.accounts[charId]) {
      var ch = (state.characters || []).find(function (c) { return c && c.id === charId; }) || {};
      y.accounts[charId] = defaultWorld(charId, ch);
    }
    var w = y.accounts[charId];
    normalizeWorld(w);
    return w;
  }

  window.__yumeEnsureState = function () {
    if (!state.yume || typeof state.yume !== 'object' || Array.isArray(state.yume)) {
      state.yume = { version: 3, currentFanCharId: null, accounts: {} };
    }
    var y = state.yume;
    y.version = 3;
    if (!y.accounts || typeof y.accounts !== 'object' || Array.isArray(y.accounts)) y.accounts = {};
    var chars = Array.isArray(state.characters) ? state.characters : [];
    if (!y.currentFanCharId || !chars.some(function (c) { return c && c.id === y.currentFanCharId; })) {
      y.currentFanCharId = chars.length ? chars[0].id : null;
    }
    if (y.currentFanCharId) ensureWorld(y.currentFanCharId);
    return y;
  };

  function currentWorld() {
    window.__yumeEnsureState();
    var y = state.yume;
    return y.currentFanCharId ? ensureWorld(y.currentFanCharId) : null;
  }

  /* ================= 身分解析（v3：無 Idol 角色，推＝你） ================= */
  function resolveIdol(world) {
    var idol = (world && world.idol) || {};
    var masks = state.masks || [];
    var mask = idol.maskId ? masks.find(function (m) { return m && m.id === idol.maskId; }) : null;
    var up = state.userProfile || {};
    var name = (mask && mask.name) || up.name || 'You';
    var avatar = (mask && mask.avatar) || up.avatar || '';
    var dimText = idol.dimension === '3d' ? 'a real-world idol' : 'a 2D character';
    var personaText = (idol.customText && String(idol.customText).trim())
      || (mask && (mask.persona || mask.description))
      || '';
    return { name: name, avatar: avatar, dimText: dimText, personaText: personaText, mask: mask };
  }
  function idolNameOf(world) { return resolveIdol(world).name; }
  function maskNameOf(world) {
    var mask = (state.masks || []).find(function (m) { return m && m.id === world.idol.maskId; });
    return mask ? mask.name : '';
  }

  /* ================= 心情 ================= */
  function pushTimeline(world, kind, refId, summary, extra) {
    if (!world) return;
    var t = { id: uid(), ts: now(), kind: kind, refId: refId || '', summary: summary || '' };
    if (extra) { t.sanity = extra.sanity; t.love = extra.love; }
    world.timeline.push(t);
    if (world.timeline.length > 200) world.timeline = world.timeline.slice(-200);
  }

  function applyMood(world, ds, dl) {
    if (!world || !world.mood) return;
    var m = world.mood;
    var last = Number(m.lastUpdatedAt) || now();
    var elapsedH = Math.max(0, (now() - last) / 3600000);
    m.sanity = clamp((Number(m.sanity) || 0) - elapsedH * 0.2 + (Number(ds) || 0), 0, 100);
    m.love = clamp((Number(m.love) || 0) + elapsedH * 0.1 + (Number(dl) || 0), 0, 100);
    m.lastUpdatedAt = now();
    m.phase = phaseOf(m.sanity, m.love);
    pushTimeline(world, 'moodEvent', '',
      'Sanity ' + Math.round(m.sanity) + ' · Love ' + Math.round(m.love) + ' · ' + phaseLabel(m.phase),
      { sanity: m.sanity, love: m.love });
  }

  /* ================= 入口 / 導航 ================= */
  window.openYume = function () {
    window.__yumeEnsureState();
    nav('screen-yume');
    window.yumeRender();
  };

  window.yumeRender = function () {
    window.__yumeEnsureState();
    var box = document.getElementById('yumeTabContent');
    if (!box) return;
    syncTabbar();
    var world = currentWorld();
    if (!world) {
      box.innerHTML = '<div class="yu-empty"><div class="yu-empty-title">' + tx('yumeNoCharacters', 'No characters yet.') + '</div>'
        + '<div class="yu-empty-sub">' + tx('yumeNoCharactersSub', 'Create a character in iMessage first, then Yume can build his fan account.') + '</div></div>';
      return;
    }
    if (_yumeTab === 'diary') box.innerHTML = diaryHtml(world);
    else if (_yumeTab === 'feed') box.innerHTML = feedHtml(world);
    else if (_yumeTab === 'altar') box.innerHTML = altarHtml(world);
    else if (_yumeTab === 'mood') box.innerHTML = moodHtml(world);
    else box.innerHTML = chatPreviewHtml(world);
  };

  function syncTabbar() {
    YUME_TABS.forEach(function (t) {
      var el = document.getElementById('yumeTab-' + t);
      if (el) el.classList.toggle('active', t === _yumeTab);
    });
  }

  window.yumeSwitchTab = function (tab) {
    if (YUME_TABS.indexOf(tab) < 0) return;
    _yumeTab = tab;
    window.yumeRender();
  };

  window.yumeBackToFeed = function () {
    _yumeTab = 'feed';
    nav('screen-yume');
    window.yumeRender();
  };

  /* ================= 翻譯區塊 ================= */
  function transHtml(world, item) {
    if (!item || !item.translation) return '';
    if (world.language === 'zh-TW' || world.language === 'zh-CN') return '';
    var id = 'ytrans_' + item.id;
    return '<div class="yu-trans-toggle" onclick="yumeToggleTrans(\'' + id + '\')">' + ico('translate') + '<span>' + tx('yumeTranslate', 'Translate') + '</span></div>'
      + '<div class="yu-trans" id="' + id + '" style="display:none">' + esc(item.translation) + '</div>';
  }

  /* ================= Diary ================= */
  function diaryHtml(world) {
    var h = '<div class="yu-toolbar">'
      + '<div class="yu-toolbar-title">' + tx('yumeDiary', 'Diary') + '<span class="yu-count">' + world.diary.length + '</span></div>'
      + '<button class="yu-btn" onclick="yumeOpenGenerateDiary()">' + ico('generate') + '<span>' + tx('yumeGenerateDiary', 'Generate Diary') + '</span></button>'
      + '</div>';
    if (!world.diary.length) {
      return h + '<div class="yu-empty"><div class="yu-empty-title">' + tx('yumeDiaryEmptyTitle', 'No diary entries yet.') + '</div>'
        + '<div class="yu-empty-sub">' + tx('yumeDiaryEmptySub', 'Tap Generate Diary and let him write for you.') + '</div></div>';
    }
    var list = world.diary.slice().sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
    h += '<div class="yu-list">';
    list.forEach(function (d) {
      h += '<div class="yu-card">'
        + '<div class="yu-date">' + esc(fmtDay(d.date)) + '<span class="yu-mood">' + esc(phaseLabel(d.moodLabel || 'devoted')) + '</span></div>'
        + '<div class="yu-card-title">' + esc(d.title || tx('yumeUntitled', 'Untitled')) + '</div>'
        + '<div class="yu-text">' + esc(d.body || '') + '</div>'
        + transHtml(world, d)
        + '</div>';
    });
    return h + '</div>';
  }

  /* ================= Feed ================= */
  function typeLabel(type) {
    return tx('yumeType' + ({ meltdown: 'Meltdown', data: 'Data', argument: 'Argument', misc: 'Daily' }[type] || 'Misc'),
      ({ meltdown: 'Meltdown', data: 'Data', argument: 'Argument', misc: 'Daily' }[type] || 'Daily'));
  }

  function feedHtml(world) {
    var h = '<div class="yu-toolbar">'
      + '<div class="yu-toolbar-title">' + tx('yumeFeed', 'Feed') + '<span class="yu-count">' + world.feed.length + '</span></div>'
      + '<button class="yu-btn" onclick="yumeOpenGenerateFeed()">' + ico('generate') + '<span>' + tx('yumeGenerateFeed', 'Generate Feed') + '</span></button>'
      + '</div>';
    h += '<div class="yu-idol-post"><span>' + tx('yumePostAs', 'Post as') + ' "' + esc(idolNameOf(world)) + '"</span>'
      + '<button class="yu-btn ghost" onclick="yumeOpenIdolPost()">' + ico('plus') + '<span>' + tx('yumePost', 'Post') + '</span></button></div>';
    if (!world.feed.length) {
      return h + '<div class="yu-empty"><div class="yu-empty-title">' + tx('yumeFeedEmptyTitle', 'His secret account is empty.') + '</div>'
        + '<div class="yu-empty-sub">' + tx('yumeFeedEmptySub', 'Generate a few posts and watch him lose himself over you.') + '</div></div>';
    }
    var list = world.feed.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    h += '<div class="yu-list">';
    list.forEach(function (p) {
      h += '<div class="yu-card yu-tweet" onclick="yumeOpenFeedDetail(\'' + p.id + '\')">'
        + '<div class="yu-tweet-head"><span class="yu-type">' + esc(typeLabel(p.type)) + '</span><span class="yu-time">' + esc(fmtDate(p.createdAt)) + '</span></div>'
        + '<div class="yu-text">' + esc(p.text || '') + '</div>'
        + '<div class="yu-actions">'
        + '<span class="yu-action">' + ico('comment') + (p.comments || []).length + '</span>'
        + '<span class="yu-action">' + ico('repost') + (p.reposts || 0) + '</span>'
        + '<span class="yu-action">' + ico('like') + (p.likes || 0) + '</span>'
        + '<span class="yu-action">' + ico('views') + (p.views || 0) + '</span>'
        + '</div></div>';
    });
    return h + '</div>';
  }

  /* ================= Altar ================= */
  function altarKindLabel(kind) {
    return tx('yumeAltar' + ({ merch: 'Merch', support: 'Support', 'silent-deed': 'SilentDeed' }[kind] || 'SilentDeed'),
      ({ merch: 'Merch', support: 'Support', 'silent-deed': 'Silent deed' }[kind] || 'Silent deed'));
  }
  function altarHtml(world) {
    var h = '<div class="yu-toolbar">'
      + '<div class="yu-toolbar-title">' + tx('yumeAltar', 'Altar') + '<span class="yu-count">' + world.altar.length + '</span></div>'
      + '<button class="yu-btn" onclick="yumeOpenGenerateAltar()">' + ico('generate') + '<span>' + tx('yumeGenerateAltar', 'Generate Altar') + '</span></button>'
      + '</div>';
    if (!world.altar.length) {
      return h + '<div class="yu-empty"><div class="yu-empty-title">' + tx('yumeAltarEmptyTitle', 'The altar is empty.') + '</div>'
        + '<div class="yu-empty-sub">' + tx('yumeAltarEmptySub', 'Let him prepare something for you.') + '</div></div>';
    }
    h += '<div class="yu-list">';
    world.altar.slice().reverse().forEach(function (a) {
      h += '<div class="yu-card">'
        + '<div class="yu-date">' + esc(altarKindLabel(a.kind)) + '</div>'
        + '<div class="yu-card-title">' + esc(a.name || tx('yumeUntitled', 'Untitled')) + '</div>'
        + '<div class="yu-text">' + esc(a.desc || '') + '</div>'
        + transHtml(world, a)
        + '</div>';
    });
    return h + '</div>';
  }

  /* ================= Mood ================= */
  function sparklineSvg(snaps) {
    if (!snaps || snaps.length < 2) {
      return '<div class="yu-spark-empty">' + tx('yumeSparkEmpty', 'A few more interactions will reveal his obsession trend.') + '</div>';
    }
    var w = 300, hgt = 64, pad = 4, n = snaps.length;
    function pts(key) {
      return snaps.map(function (s, i) {
        var x = pad + (i * (w - pad * 2) / (n - 1));
        var y = pad + (100 - clamp(s[key], 0, 100)) * ((hgt - pad * 2) / 100);
        return x.toFixed(1) + ',' + y.toFixed(1);
      }).join(' ');
    }
    return '<svg class="yu-spark" viewBox="0 0 ' + w + ' ' + hgt + '" preserveAspectRatio="none">'
      + '<polyline points="' + pts('sanity') + '" fill="none" stroke="#8e8e93" stroke-width="1.5"/>'
      + '<polyline points="' + pts('love') + '" fill="none" stroke="#f2f2f7" stroke-width="1.5"/>'
      + '</svg>'
      + '<div class="yu-spark-legend"><span class="lg-sanity">' + tx('yumeSanity', 'Sanity') + '</span><span class="lg-love">' + tx('yumeLove', 'Love') + '</span></div>';
  }

  function moodHtml(world) {
    var m = world.mood;
    var snaps = (world.timeline || []).filter(function (t) {
      return t.kind === 'moodEvent' && typeof t.sanity === 'number' && typeof t.love === 'number';
    }).slice(-20);
    var h = '<div class="yu-toolbar">'
      + '<div class="yu-toolbar-title">' + tx('yumeMood', 'Mood') + '</div>'
      + '<button class="yu-btn ghost" onclick="yumeRecalcMood()">' + ico('recalc') + '<span>' + tx('yumeRecalc', 'Recalculate') + '</span></button>'
      + '</div>';
    h += '<div class="yu-mood-card">'
      + '<div class="yu-mood-phase">' + esc(phaseLabel(m.phase)) + '</div>'
      + '<div class="yu-bar-row"><span class="yu-bar-label">' + tx('yumeSanity', 'Sanity') + '</span><div class="yu-bar-wrap"><div class="yu-bar sanity" style="width:' + m.sanity + '%"></div></div><span class="yu-bar-val">' + Math.round(m.sanity) + '</span></div>'
      + '<div class="yu-bar-row"><span class="yu-bar-label">' + tx('yumeLove', 'Love') + '</span><div class="yu-bar-wrap"><div class="yu-bar love" style="width:' + m.love + '%"></div></div><span class="yu-bar-val">' + Math.round(m.love) + '</span></div>'
      + sparklineSvg(snaps)
      + '</div>';
    var tl = (world.timeline || []).slice(-20).reverse();
    h += '<div class="yu-section-title" style="padding-left:18px">' + tx('yumeRecentEvents', 'Recent events') + '</div><div class="yu-timeline">';
    if (!tl.length) h += '<div class="yu-empty-sub">' + tx('yumeNoEvents', 'No events yet.') + '</div>';
    tl.forEach(function (t) {
      if (t.kind === 'moodEvent') return;
      h += '<div class="yu-event"><span class="yu-event-ts">' + esc(fmtDate(t.ts)) + '</span><span class="yu-event-txt">' + esc(t.summary || '') + '</span></div>';
    });
    return h + '</div>';
  }

  window.yumeRecalcMood = function () {
    var world = currentWorld();
    if (!world) return;
    applyMood(world, 0, 0);
    saveState();
    window.yumeRender();
  };

  /* ================= Chat 預覽 ================= */
  function chatPreviewHtml(world) {
    var msgs = world.chat.messages || [];
    var last = msgs.slice(-3);
    var h = '<div class="yu-toolbar">'
      + '<div class="yu-toolbar-title">' + tx('yumeChat', 'Chat') + '</div>'
      + '<button class="yu-btn ghost" onclick="yumeOpenChatSettings()">' + ico('settings') + '<span>' + tx('yumeChatSettings', 'Settings') + '</span></button>'
      + '</div>';
    h += '<div class="yu-mood-card"><div class="yu-preview-title">' + tx('yumeChatDelusion', 'Delusion') + '</div>'
      + '<div class="yu-preview-sub">' + tx('yumeChatPreviewSub', 'The room where he talks to you in his head.') + '</div>';
    if (!last.length) h += '<div class="yu-empty-sub">' + tx('yumeNoChat', 'No conversation yet. Say the first word.') + '</div>';
    else last.forEach(function (m) {
      h += '<div class="yu-preview-row ' + (m.role === 'user' ? 'user' : 'fan') + '"><span>' + esc(m.content || '') + '</span></div>';
    });
    h += '</div><button class="yu-btn wide" onclick="yumeOpenChat()">' + tx('yumeEnterChat', 'Enter Chat') + '</button>';
    return h;
  }

  /* ================= 貼文詳情 ================= */
  window.yumeOpenFeedDetail = function (feedId) {
    _yumeFeedDetailId = feedId;
    nav('screen-yume-feed-detail');
    renderFeedDetail();
  };

  function renderFeedDetail() {
    var world = currentWorld();
    var box = document.getElementById('yumeFeedDetailBody');
    if (!world || !box) return;
    var p = world.feed.find(function (x) { return x.id === _yumeFeedDetailId; });
    if (!p) {
      box.innerHTML = '<div class="yu-empty"><div class="yu-empty-title">' + tx('yumePostNotFound', 'Post not found.') + '</div>'
        + '<div class="yu-empty-sub">' + tx('yumePostDeleted', 'It may have been deleted.') + '</div></div>';
      return;
    }
    var h = '<div class="yu-card" style="margin:12px 16px">'
      + '<div class="yu-tweet-head"><span class="yu-type">' + esc(typeLabel(p.type)) + '</span><span class="yu-time">' + esc(fmtDate(p.createdAt)) + '</span></div>'
      + '<div class="yu-text" style="font-size:16px">' + esc(p.text || '') + '</div>'
      + transHtml(world, p)
      + '<div class="yu-actions"><span class="yu-action">' + ico('repost') + (p.reposts || 0) + '</span>'
      + '<span class="yu-action">' + ico('like') + (p.likes || 0) + '</span>'
      + '<span class="yu-action">' + ico('views') + (p.views || 0) + '</span></div>'
      + '</div>';
    h += '<div class="yu-toolbar" style="padding-top:4px">'
      + '<div class="yu-toolbar-title" style="font-size:15px">' + tx('yumeComments', 'Comments') + '<span class="yu-count">' + (p.comments || []).length + '</span></div>'
      + '<button class="yu-btn ghost" onclick="yumeOpenGenerateComments()">' + ico('comment') + '<span>' + tx('yumeGenerateComments', 'Generate Comments') + '</span></button>'
      + '</div>';
    h += '<div class="yu-list">';
    (p.comments || []).forEach(function (c) {
      h += '<div class="yu-card" style="padding:11px 13px">'
        + '<div class="yu-date"><span style="color:#d4d4da">' + esc(c.author || 'anon') + '</span><span style="color:#6e6e73">' + esc(c.handle || '') + '</span>'
        + (c.isFan ? '<span class="yu-mood">' + tx('yumeFan', 'Fan') + '</span>' : '')
        + '<span class="yu-time" style="margin-left:auto">' + esc(fmtDate(c.createdAt)) + '</span></div>'
        + '<div class="yu-text" style="font-size:14px;margin-top:4px">' + esc(c.text || '') + '</div>'
        + (c.translation ? '<div class="yu-trans" style="margin-top:6px">' + esc(c.translation) + '</div>' : '')
        + '</div>';
    });
    if (!(p.comments || []).length) {
      h += '<div class="yu-empty-sub" style="padding:10px 4px">' + tx('yumeCommentEmpty', 'No comments yet. Generate a batch or write below.') + '</div>';
    }
    box.innerHTML = h + '</div>';
  }

  window.yumeOpenGenerateComments = function () {
    numModal(tx('yumeGenerateComments', 'Generate Comments'), tx('yumeCommentsCount', 'How many comments? (min 20)'), 20, 40, 20, function (n) {
      if (window.yumeGenerateComments) window.yumeGenerateComments(_yumeFeedDetailId, n);
    });
  };

  window.yumeSubmitManualComment = function () {
    var world = currentWorld();
    var inp = document.getElementById('yumeCommentInput');
    if (!world || !inp) return;
    var txt = String(inp.value || '').trim();
    if (!txt) return;
    var p = world.feed.find(function (x) { return x.id === _yumeFeedDetailId; });
    if (!p) return;
    p.comments = p.comments || [];
    p.comments.push({
      id: uid(),
      author: (state.userProfile && state.userProfile.name) || 'you',
      handle: '@' + String((state.userProfile && state.userProfile.name) || 'you').replace(/\s+/g, '_').toLowerCase(),
      text: txt,
      isFan: false,
      translation: '',
      createdAt: now()
    });
    inp.value = '';
    saveState();
    renderFeedDetail();
  };

  /* ================= 拋窗 / 選擇器 ================= */
  function _overlay(html) {
    var ov = document.createElement('div');
    ov.className = 'modern-modal-overlay';
    ov.innerHTML = '<div class="modern-modal">' + html + '</div>';
    document.body.appendChild(ov);
    setTimeout(function () { ov.classList.add('show'); }, 10);
    ov.onclick = function (e) { if (e.target === ov) _closeOverlay(ov); };
    return ov;
  }
  function _closeOverlay(ov) {
    if (!ov) return;
    ov.classList.remove('show');
    setTimeout(function () { if (ov.parentNode) ov.parentNode.removeChild(ov); }, 250);
  }

  function numModal(title, sub, min, max, def, onOk) {
    var ov = _overlay(
      '<div class="modern-modal-header"><div class="modern-modal-title">' + esc(title) + '</div>'
      + '<div class="modern-modal-subtitle">' + esc(sub || '') + '</div></div>'
      + '<div class="modern-modal-body" style="display:flex;align-items:center;justify-content:center;gap:16px;padding:22px 0">'
      + '<button class="yu-step" data-step="-1">-</button>'
      + '<input id="_ynum" type="number" class="yu-num" min="' + min + '" max="' + max + '" value="' + def + '">'
      + '<button class="yu-step" data-step="1">+</button></div>'
      + '<div class="modern-modal-buttons"><button class="modern-modal-btn modern-modal-btn-primary" id="_ynumOk">' + tx('yumeGenerate', 'Generate') + '</button>'
      + '<button class="modern-modal-btn modern-modal-btn-secondary" id="_ynumCancel">' + tx('yumeCancel', 'Cancel') + '</button></div>'
    );
    var input = ov.querySelector('#_ynum');
    ov.querySelectorAll('.yu-step').forEach(function (btn) {
      btn.onclick = function () {
        input.value = clamp(parseInt(input.value || def, 10) + parseInt(btn.dataset.step, 10), min, max);
      };
    });
    ov.querySelector('#_ynumOk').onclick = function () {
      var v = clamp(parseInt(input.value || def, 10), min, max);
      _closeOverlay(ov);
      onOk(v);
    };
    ov.querySelector('#_ynumCancel').onclick = function () { _closeOverlay(ov); };
  }

  function textModal(title, sub, def, onOk) {
    var ov = _overlay(
      '<div class="modern-modal-header"><div class="modern-modal-title">' + esc(title) + '</div>'
      + '<div class="modern-modal-subtitle">' + esc(sub || '') + '</div></div>'
      + '<div class="modern-modal-body"><textarea id="_ytxt" class="yu-textarea" rows="5"></textarea></div>'
      + '<div class="modern-modal-buttons"><button class="modern-modal-btn modern-modal-btn-primary" id="_ytxtOk">' + tx('yumeSave', 'Save') + '</button>'
      + '<button class="modern-modal-btn modern-modal-btn-secondary" id="_ytxtCancel">' + tx('yumeCancel', 'Cancel') + '</button></div>'
    );
    var ta = ov.querySelector('#_ytxt');
    ta.value = def || '';
    ov.querySelector('#_ytxtOk').onclick = function () { var v = ta.value; _closeOverlay(ov); onOk(v); };
    ov.querySelector('#_ytxtCancel').onclick = function () { _closeOverlay(ov); };
  }

  function pickerModal(title, items, currentId, onPick) {
    var rows = items.map(function (it) {
      return '<div class="yu-pick" data-id="' + esc(it.id) + '">'
        + '<div class="yu-pick-av">' + avatarHtml(it.avatar, it.name) + '</div>'
        + '<div class="yu-pick-name">' + esc(it.name) + '</div>'
        + (it.id === currentId ? '<div class="yu-pick-check"><svg class="yu-ico" viewBox="0 0 20 20"><path d="M4 10l4 4 8-9"/></svg></div>' : '')
        + '</div>';
    }).join('');
    var ov = _overlay(
      '<div class="modern-modal-header"><div class="modern-modal-title">' + esc(title) + '</div></div>'
      + '<div class="modern-modal-body yu-pick-list">' + rows + '</div>'
      + '<div class="modern-modal-buttons"><button class="modern-modal-btn modern-modal-btn-secondary" id="_ypickCancel">' + tx('yumeCancel', 'Cancel') + '</button></div>'
    );
    ov.querySelectorAll('.yu-pick').forEach(function (row) {
      row.onclick = function () { _closeOverlay(ov); onPick(row.dataset.id); };
    });
    ov.querySelector('#_ypickCancel').onclick = function () { _closeOverlay(ov); };
  }

  /* ================= 生成入口 ================= */
  window.yumeOpenGenerateDiary = function () {
    numModal(tx('yumeGenerateDiary', 'Generate Diary'), tx('yumeDiaryCount', 'How many entries? (dates are randomized by AI)'), 1, 10, 1, function (n) {
      if (window.yumeGenerateDiary) window.yumeGenerateDiary(n);
    });
  };

  window.yumeOpenGenerateFeed = function () {
    var ov = _overlay(
      '<div class="modern-modal-header"><div class="modern-modal-title">' + tx('yumeGenerateFeed', 'Generate Feed') + '</div>'
      + '<div class="modern-modal-subtitle">' + tx('yumeFeedCountSub', 'Posts and comments per post') + '</div></div>'
      + '<div class="modern-modal-body">'
      + '<label class="yu-field"><span>' + tx('yumePosts', 'Posts') + '</span><input id="_yFeedN" type="number" class="yu-num" min="1" max="5" value="2"></label>'
      + '<label class="yu-field"><span>' + tx('yumeCommentsPerPost', 'Comments / post') + '</span><input id="_yFeedM" type="number" class="yu-num" min="0" max="5" value="2"></label>'
      + '</div>'
      + '<div class="modern-modal-buttons"><button class="modern-modal-btn modern-modal-btn-primary" id="_yFeedOk">' + tx('yumeGenerate', 'Generate') + '</button>'
      + '<button class="modern-modal-btn modern-modal-btn-secondary" id="_yFeedCancel">' + tx('yumeCancel', 'Cancel') + '</button></div>'
    );
    ov.querySelector('#_yFeedOk').onclick = function () {
      var n = clamp(parseInt(ov.querySelector('#_yFeedN').value || 2, 10), 1, 5);
      var m = clamp(parseInt(ov.querySelector('#_yFeedM').value || 2, 10), 0, 5);
      _closeOverlay(ov);
      if (window.yumeGenerateFeed) window.yumeGenerateFeed(n, m);
    };
    ov.querySelector('#_yFeedCancel').onclick = function () { _closeOverlay(ov); };
  };

  window.yumeOpenGenerateAltar = function () {
    numModal(tx('yumeGenerateAltar', 'Generate Altar'), tx('yumeAltarCount', 'How many items?'), 1, 10, 3, function (n) {
      if (window.yumeGenerateAltar) window.yumeGenerateAltar(n);
    });
  };

  window.yumeOpenIdolPost = function () {
    var world = currentWorld();
    if (!world) return;
    if (typeof _showTextInputModal === 'function') {
      _showTextInputModal(tx('yumePostNew', 'New Post'), tx('yumePostNewSub', 'Post as the idol. He will see it...'), '', function (v) {
        if (v && v.trim() && window.yumePostIdolUpdate) window.yumePostIdolUpdate(v.trim());
      });
    }
  };

  window.yumeToggleTrans = function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.style.display = (el.style.display === 'none' || !el.style.display) ? 'block' : 'none';
  };

  /* ================= 設定頁 ================= */
  window.yumeOpenSettings = function () {
    window.__yumeEnsureState();
    nav('screen-yume-settings');
    renderSettings();
  };

  function renderSettings() {
    var world = currentWorld();
    if (!world) return;
    var fan = world.fan || {};
    setText('ysFanName', fan.name || '—');
    setText('ysFanHandle', fan.socialHandle || '');
    renderAvatar('ysFanAvatar', fan.avatar, fan.name);

    setText('ysMaskName', maskNameOf(world) || tx('yumeMaskNone', 'None'));
    var seg = document.getElementById('ysDimensionSeg');
    if (seg) {
      seg.querySelectorAll('button').forEach(function (b) {
        b.classList.toggle('active', (b.dataset.dim || '2d') === world.idol.dimension);
      });
    }
    setVal('ysCustomText', world.idol.customText || '');
    setVal('ysLanguage', world.language);
    var bt = document.getElementById('ysBilingualToggle');
    if (bt) bt.classList.toggle('on', !!world.bilingual);
    setText('ysWbCount', (world.worldbooks || []).length + '');
    setText('ysMemCount', (world.memories || []).length + '');
  }

  window.yumeOpenAccountPicker = function () {
    var chars = (state.characters || []).map(function (c) {
      return { id: c.id, name: c.name || 'Unnamed', avatar: c.avatar || '' };
    });
    if (!chars.length) { toast(tx('yumeNoCharacters', 'No characters yet.')); return; }
    pickerModal(tx('yumeSwitchAccount', 'Switch fan account'), chars, state.yume.currentFanCharId, function (id) {
      state.yume.currentFanCharId = id;
      window.__yumeEnsureState();
      saveState();
      renderSettings();
    });
  };

  window.yumeOpenMaskPicker = function () {
    var world = currentWorld();
    if (!world) return;
    var items = [{ id: '', name: tx('yumeMaskNone', 'None'), avatar: '' }].concat(
      (state.masks || []).map(function (m) { return { id: m.id, name: m.name || 'Unnamed', avatar: m.avatar || '' }; })
    );
    pickerModal(tx('yumeMyMask', 'My Mask (Persona)'), items, world.idol.maskId, function (id) {
      world.idol.maskId = id;
      saveState();
      renderSettings();
    });
  };

  window.yumeSetDimension = function (d) {
    var world = currentWorld();
    if (!world) return;
    world.idol.dimension = (d === '3d') ? '3d' : '2d';
    saveState();
    renderSettings();
  };

  window.yumeSetCustomText = function (v) {
    var world = currentWorld();
    if (!world) return;
    world.idol.customText = String(v || '');
    saveState();
  };

  window.yumeSetLanguage = function (v) {
    var world = currentWorld();
    if (!world) return;
    world.language = (['zh-TW', 'zh-CN', 'ja', 'en'].indexOf(v) >= 0) ? v : 'zh-TW';
    saveState();
    renderSettings();
    renderChatSettings();
  };

  window.yumeToggleBilingual = function () {
    var world = currentWorld();
    if (!world) return;
    world.bilingual = !world.bilingual;
    saveState();
    renderSettings();
  };

  window.yumeOpenMemory = function () {
    nav('screen-yume-memory');
    if (window.yumeRenderMemory) window.yumeRenderMemory();
  };

  window.yumeOpenWorldbook = function () {
    nav('screen-yume-worldbook');
    if (window.yumeRenderWbList) window.yumeRenderWbList();
  };

  /* ================= 聊天室 ================= */
  window.yumeOpenChat = function () {
    window.__yumeEnsureState();
    nav('screen-yume-chat');
    renderChat();
  };

  function renderChat() {
    var world = currentWorld();
    var box = document.getElementById('yumeChatMessages');
    if (!world || !box) return;
    var fan = world.fan || {};
    setText('ycHeadName', fan.name || '—');
    renderAvatar('ycHeadAvatar', fan.avatar, fan.name);
    var msgs = world.chat.messages || [];
    box.innerHTML = msgs.length
      ? msgs.map(chatBubbleHtml).join('')
      : '<div class="yu-empty-sub" style="text-align:center;margin-top:40px">' + tx('yumeNoChat', 'No conversation yet. Say the first word.') + '</div>';
    box.scrollTop = box.scrollHeight;
  }

  function waveSvg() {
    return '<svg class="yu-wave" viewBox="0 0 48 16"><path d="M2 8h4M10 4v8M14 2v12M18 5v6M22 3v10M26 6v4M30 2v12M34 5v6M38 3v10M42 8h4"/></svg>';
  }

  function chatBubbleHtml(m) {
    var side = m.role === 'user' ? 'user' : 'fan';
    var body;
    if (m.cotOnly) {
      body = '<span class="yu-cot-only">' + esc(m.truncated
        ? tx('cotOnlyTruncated', 'Output hit the token limit while reasoning.')
        : tx('cotOnlyNoBody', 'The model only returned reasoning, no reply text.')) + '</span>';
    } else if (m.type === 'voice') {
      body = '<div class="yu-voice">' + waveSvg() + '<span class="yu-voice-text">' + esc(m.content || '') + '</span></div>';
    } else if (m.type === 'image') {
      body = '<div class="yu-img-wrap">' + (m.dataUrl ? '<img class="yu-img-thumb" src="' + esc(m.dataUrl) + '" alt="">' : '')
        + '<div class="yu-img-desc">' + esc(m.desc || m.content || '') + '</div></div>';
    } else if (m.type === 'simImage') {
      body = '<div class="yu-sim-img">' + ico('image') + '<span>' + esc(m.content || '') + '</span></div>';
    } else {
      body = esc(m.content || '');
    }
    var trans = '';
    if (m.translation) {
      var tid = 'yct_' + m.id;
      trans = '<div class="yu-chat-trans-btn" onclick="yumeToggleTrans(\'' + tid + '\')">' + tx('yumeTranslate', 'Translate') + '</div>'
        + '<div class="yu-chat-trans" id="' + tid + '" style="display:none">' + esc(m.translation) + '</div>';
    }

    // ★ CoT 思維鏈（可折疊）：原生 reasoning_content 一律顯示
    var cot = '';
    if (m.reasoning) {
      var _max = 12000;
      var _text = String(m.reasoning);
      var _clip = '';
      if (_text.length > _max) {
        _text = _text.slice(0, _max);
        _clip = '<div class="yu-cot-clip">' + esc(T('cotClipped')) + '</div>';
      }
      cot = '<div class="yu-cot collapsed" onclick="this.classList.toggle(\'collapsed\')">' +
        '<div class="yu-cot-head">' +
          '<svg viewBox="0 0 14 14"><path d="M4 5l3 4 3-4" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
          '<span>' + esc(T('cotTitle')) + '</span>' +
        '</div>' +
        '<div class="yu-cot-body">' + esc(_text) + '</div>' + _clip +
      '</div>';
    }

    return '<div class="yu-msg ' + side + '">' + cot +
      '<div class="yu-bubble ' + side + ' ' + (m.type || 'text') + '">' + body + trans + '</div></div>';
  }

  window.yumeSendChat = function () {
    var world = currentWorld();
    var inp = document.getElementById('yumeChatInput');
    if (!world || !inp) return;
    var txt = String(inp.value || '').trim();
    if (!txt) return;
    world.chat.messages.push({ id: uid(), role: 'user', type: 'text', content: txt, translation: '', timestamp: now() });
    inp.value = '';
    saveState();
    renderChat();
  };

  window.yumeTogglePlusMenu = function () {
    var menu = document.getElementById('yumePlusMenu');
    var ov = document.getElementById('yumePlusOverlay');
    if (!menu) return;
    var show = !menu.classList.contains('show');
    menu.classList.toggle('show', show);
    if (ov) ov.classList.toggle('show', show);
  };
  window.yumeClosePlusMenu = function () {
    var menu = document.getElementById('yumePlusMenu');
    var ov = document.getElementById('yumePlusOverlay');
    if (menu) menu.classList.remove('show');
    if (ov) ov.classList.remove('show');
  };

  window.yumeOpenVoiceModal = function () {
    window.yumeClosePlusMenu();
    var m = document.getElementById('yumeVoiceModal');
    if (m) m.classList.add('show');
    setVal('yumeVoiceText', '');
  };
  window.yumeCloseVoiceModal = function () {
    var m = document.getElementById('yumeVoiceModal');
    if (m) m.classList.remove('show');
  };
  window.yumeSendVoice = function () {
    var world = currentWorld();
    if (!world) return;
    var t = val('yumeVoiceText').trim();
    if (!t) return;
    world.chat.messages.push({ id: uid(), role: 'user', type: 'voice', content: t, translation: '', timestamp: now() });
    window.yumeCloseVoiceModal();
    saveState();
    renderChat();
  };

  window.yumeOpenImageModal = function () {
    window.yumeClosePlusMenu();
    window.__yumeImgType = 'real';
    window.__yumeImgData = null;
    setVal('yumeImageHint', '');
    setVal('yumeImageSimText', '');
    var pv = document.getElementById('yumeImagePreview');
    if (pv) { pv.style.display = 'none'; pv.src = ''; }
    window.yumeSetImageType('real');
    var m = document.getElementById('yumeImageModal');
    if (m) m.classList.add('show');
  };
  window.yumeCloseImageModal = function () {
    var m = document.getElementById('yumeImageModal');
    if (m) m.classList.remove('show');
  };
  window.yumeSetImageType = function (t) {
    window.__yumeImgType = (t === 'sim') ? 'sim' : 'real';
    var real = document.getElementById('yumeImageRealArea');
    var sim = document.getElementById('yumeImageSimArea');
    if (real) real.style.display = window.__yumeImgType === 'real' ? 'block' : 'none';
    if (sim) sim.style.display = window.__yumeImgType === 'sim' ? 'block' : 'none';
    var seg = document.getElementById('yumeImageTypeSeg');
    if (seg) seg.querySelectorAll('button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.type === window.__yumeImgType);
    });
  };
  window.yumePreviewImage = function (inp) {
    if (!inp || !inp.files || !inp.files[0]) return;
    var r = new FileReader();
    r.onload = function (e) {
      window.__yumeImgData = e.target.result;
      var pv = document.getElementById('yumeImagePreview');
      if (pv) { pv.src = e.target.result; pv.style.display = 'block'; }
    };
    r.readAsDataURL(inp.files[0]);
  };
  window.yumeSendImage = async function () {
    var world = currentWorld();
    if (!world) return;
    if (window.__yumeImgType === 'sim') {
      var t = val('yumeImageSimText').trim();
      if (!t) return;
      world.chat.messages.push({ id: uid(), role: 'user', type: 'simImage', content: t, translation: '', timestamp: now() });
      window.yumeCloseImageModal();
      saveState();
      renderChat();
      return;
    }
    var dataUrl = window.__yumeImgData;
    if (!dataUrl) return;
    var hint = val('yumeImageHint').trim();
    window.yumeCloseImageModal();
    var msg = { id: uid(), role: 'user', type: 'image', dataUrl: dataUrl, desc: '', content: '[Image]', translation: '', timestamp: now() };
    world.chat.messages.push(msg);
    saveState();
    renderChat();
    try {
      if (typeof _describeImage === 'function') {
        var d = await _describeImage(dataUrl, hint);
        msg.desc = d || '';
        msg.content = d ? ('[Image: ' + d + ']') : '[Image]';
        saveState();
        renderChat();
        toast(tx('yumeImageDone', 'Image recognized'));
      }
    } catch (e) {
      toast(tx('yumeImageFailed', 'Image recognition failed'));
    }
  };

  /* ================= Chat Settings ================= */
  window.yumeOpenChatSettings = function () {
    window.__yumeEnsureState();
    nav('screen-yume-chat-settings');
    renderChatSettings();
  };

  function renderChatSettings() {
    var world = currentWorld();
    if (!world) return;
    var cs = world.chat.settings || {};
    setVal('ycsReplyMin', cs.replyMin != null ? cs.replyMin : 1);
    setVal('ycsReplyMax', cs.replyMax != null ? cs.replyMax : 3);
    setVal('ycsContextCount', cs.contextCount != null ? cs.contextCount : 50);
    setVal('ycsLanguage', world.language || 'zh-TW');
    var mapping = {
      ycsCoTToggle: cs.enableCoT,
      ycsTranslateToggle: cs.translation,
      ycsTimeToggle: cs.timeAwareness,
      ycsRecallToggle: cs.charRecall
    };
    Object.keys(mapping).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.classList.toggle('on', !!mapping[id]);
    });
  }

  window.yumeSetChatNumber = function (key, v) {
    var world = currentWorld();
    if (!world) return;
    var n = parseInt(v, 10);
    if (!isFinite(n)) return;
    var lo = key === 'contextCount' ? 5 : 1;
    var hi = key === 'contextCount' ? 100 : 10;
    world.chat.settings[key] = clamp(n, lo, hi);
    saveState();
  };

  window.yumeToggleChatBool = function (key, toggleId) {
    var world = currentWorld();
    if (!world) return;
    var cs = world.chat.settings;
    cs[key] = !cs[key];
    var el = document.getElementById(toggleId);
    if (el) el.classList.toggle('on', !!cs[key]);
    saveState();
  };

  window.yumeEditCotPrompt = function () {
    var world = currentWorld();
    if (!world) return;
    textModal(tx('cotCustomPrompt', 'Custom CoT Prompt'), tx('yumeCotSub', 'When CoT is on, this is added to the system prompt.'), world.chat.settings.cotPrompt || '', function (v) {
      world.chat.settings.cotPrompt = String(v || '');
      saveState();
      toast(tx('yumeSaved', 'Saved'));
    });
  };

  /* ================= 語言切換重繪 ================= */
  window.__yumeOnLangChange = function (screenId) {
    try {
      if (screenId === 'screen-yume') window.yumeRender();
      else if (screenId === 'screen-yume-settings') renderSettings();
      else if (screenId === 'screen-yume-chat') renderChat();
      else if (screenId === 'screen-yume-chat-settings') renderChatSettings();
      else if (screenId === 'screen-yume-memory' && window.yumeRenderMemory) window.yumeRenderMemory();
      else if (screenId === 'screen-yume-memory-edit' && window.yumeRenderMemoryEdit) window.yumeRenderMemoryEdit();
      else if (screenId === 'screen-yume-worldbook' && window.yumeRenderWbList) window.yumeRenderWbList();
      else if (screenId === 'screen-yume-wb-edit' && window.yumeRenderWbEdit) window.yumeRenderWbEdit();
    } catch (e) {}
  };

  /* ================= 共用給其他 yume 檔案 ================= */
  window.yume = {
    uid: uid,
    esc: esc,
    now: now,
    clamp: clamp,
    phaseLabel: phaseLabel,
    typeLabel: typeLabel,
    altarKindLabel: altarKindLabel,
    fmtDate: fmtDate,
    fmtDay: fmtDay,
    currentWorld: currentWorld,
    resolveIdol: resolveIdol,
    idolNameOf: idolNameOf,
    maskNameOf: maskNameOf,
    pushTimeline: pushTimeline,
    applyMood: applyMood,
    toast: toast,
    save: function () { try { saveState(); } catch (e) {} },
    overlay: _overlay,
    closeOverlay: _closeOverlay,
    render: function () { try { window.yumeRender(); } catch (e) {} },
    renderFeedDetail: function () { try { renderFeedDetail(); } catch (e) {} },
    renderChat: function () { try { renderChat(); } catch (e) {} },
    renderSettings: function () { try { renderSettings(); } catch (e) {} },
    renderChatSettings: function () { try { renderChatSettings(); } catch (e) {} }
  };

  console.log('[yume] ✅ loaded');
})();
