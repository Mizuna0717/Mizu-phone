// ========== js/forum.js ==========
// 論壇模組 — 持久化（共享世界 + 帳號分離身分）、AI 生成、跨模組分享
// 依賴（全域）：state / saveState / esc / escAttr / uid / showToast / showErrorModal /
//   nav / renderChat / sendChat / getCurrentAccount / getAllAccounts / accountStore
//   state.characters（AI 角色）/ state.apis / state.activeApiId / apiErrorWasShown / friendlyError

(function () {
  'use strict';

  var FORUM_WORLD_KEY = 'ai_app_forum_world_v1';
  var MAX_POSTS = 200;
  var MAX_COMMENTS_PER_POST = 400;
  var _forumShared = { checked: false, exists: false };

  // ═══════════════════════════════════════════
  //  模組狀態
  // ═══════════════════════════════════════════
  var _state = {
    currentCat: 'all',
    newPostCat: null,
    currentPostId: null,
    replyTargetId: null,
    replyTargetName: '',
    busy: false,
    catEditing: null
  };

  var _forumIdentityDraft = { avatar: null };

  // ═══════════════════════════════════════════
  //  預設分區 / 水友名冊
  // ═══════════════════════════════════════════
  // i18n-ignore-start
  var DEFAULT_CATEGORIES = [
    {
      id: 'cat_water', name: '水區', slug: 'water', isCharBoard: false,
      tone: '純灌水、玩梗、歪樓、陰陽怪氣、無營養但好笑；什麼都能聊，沒有門檻；標題越離譜越有人回。'
    },
    {
      id: 'cat_char', name: '角色專版', slug: 'char', isCharBoard: true,
      tone: '對角色吹/黑/整活、粉絲濾鏡、守護哥哥；常見安利、黑料、拉踩、認親、求圖；情緒濃、站隊多。'
    },
    {
      id: 'cat_doujin', name: '同人版', slug: 'doujin', isCharBoard: false,
      tone: 'CP、產糧、太太、OOC、雷文警告、圈地自萌；討論文/圖/腦洞、求糧、掛雷文、認親。'
    },
    {
      id: 'cat_daily', name: '日常', slug: 'daily', isCharBoard: false,
      tone: '生活瑣事、心情、抱怨、分享、求助；語氣真實接地氣，像朋友閒聊，偶爾互相取暖。'
    }
  ];

  var DEFAULT_MEMBERS = [
    { name: '杠精本精', archetype: '杠精', persona: '什麼都要反駁，喜歡摳字眼、抓漏洞，立場是「我先反對再說」，但偶爾被懟到啞口無言。', style: '短句、反問、陰陽怪氣', catchphrases: ['就这？', '有一说一', '不是哥们', '典'] },
    { name: '吃瓜第一線', archetype: '吃瓜群眾', persona: '哪有熱鬧哪有我，專職蹲後續、搬板凳、火上澆油，最愛說「插眼」。', style: '興奮、圍觀、催更', catchphrases: ['插眼', '蹲一个后续', '前排吃瓜', '乐'] },
    { name: '陰陽怪氣大師', archetype: '陰陽怪氣', persona: '表面笑嘻嘻，實則句句帶刺，擅長反諷、高級黑和「啊對對對」。', style: '反問、誇張、明褒暗貶', catchphrases: ['啊对对对', '你礼貌吗', '建议直接出道', '笑死'] },
    { name: '同擔太太', archetype: '同擔/產糧', persona: '某角色的鐵粉，護主心切，看到黑帖會第一時間衝出來，也愛認親。', style: '熱情、感嘆號多、會認親', catchphrases: ['抱走我家', '路过', '亲亲', '我超'] },
    { name: '大佬本佬', archetype: '大佬', persona: '論壇資深用戶，說話有分量，偶爾出來說句公道話或抖個機靈，被追捧慣了。', style: '簡短、有梗、帶節奏', catchphrases: ['说句公道话', '别吵了', '都散了吧'] },
    { name: '路人甲', archetype: '萌萌路人', persona: '只是路過，偶爾冒泡，說話天真直接，經常狀況外。', style: '簡短、疑惑、可愛', catchphrases: ['路过', '不懂就问', '啊这'] },
    { name: '樂子人', archetype: '引戰樂子人', persona: '唯恐天下不亂，喜歡拋釣餌、帶節奏、看別人吵架，自己站後排。', style: '挑釁、拱火、假中立', catchphrases: ['打起来打起来', '急了急了', '我站后排'] },
    { name: '複讀機', archetype: '複讀機', persona: '喜歡複讀別人的話，偶爾在後面加一句吐槽，越複讀越離譜。', style: '重複+吐槽', catchphrases: ['复读', '+1', '楼上说得对'] },
    { name: '深夜emo選手', archetype: '感性網友', persona: '半夜上線，容易共情，會講自己的故事，偶爾發長文。', style: '柔軟、長句、emo', catchphrases: ['唉', '我懂', '抱抱'] },
    { name: '理性分析員', archetype: '理性派', persona: '喜歡列點分析，語氣冷靜，偶爾被槓到破防。', style: '有條理、冷靜', catchphrases: ['理性讨论', '别杠', '从逻辑上讲'] }
    // i18n-ignore-end
  ];

  // ═══════════════════════════════════════════
  //  工具
  // ═══════════════════════════════════════════
  function _now() { return Date.now(); }

  function _uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  function _esc(s) {
    if (typeof esc === 'function') return esc(s == null ? '' : String(s));
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function _escAttr(s) {
    if (typeof escAttr === 'function') return escAttr(s == null ? '' : String(s));
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function _timeAgo(ts) {
    return fmtRelative(ts || 0);
  }

  function _rand(n) { return Math.floor(Math.random() * n); }
  function _randInt(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }

  function _avatarHtml(avatar, size) {
    size = size || 32;
    var inner = avatar
      ? '<img src="' + _escAttr(avatar) + '">'
      : '<svg viewBox="0 0 16 16" fill="none" stroke="#8e8e93" stroke-width="1.5"><circle cx="8" cy="6" r="3"/><path d="M3 14c0-3 2-5 5-5s5 2 5 5"/></svg>';
    return '<div class="forum-author-avatar" style="width:' + size + 'px;height:' + size + 'px">' + inner + '</div>';
  }

  function _svgHeart() {
    return '<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M7 12C7 12 2 9 2 6a3 3 0 016 0 3 3 0 016 0c0 3-5 6-5 6z"/></svg>';
  }

  function _svgComment() {
    return '<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 2h10a1 1 0 011 1v6a1 1 0 01-1 1H6l-3 2V10H2a1 1 0 01-1-1V3a1 1 0 011-1z"/></svg>';
  }

  function _svgShare() {
    return '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4l6 6-6 6"/><path d="M18 10H8"/><path d="M8 4H4v12h4"/></svg>';
  }

  function _showToast(msg) { try { if (typeof showToast === 'function') showToast(msg); } catch (e) {} }
  function _showError(msg) { try { if (typeof showErrorModal === 'function') showErrorModal(msg); } catch (e) {} }

  function _forumGetApi() {
    try {
      var api = (typeof getApiForLane === 'function') ? getApiForLane('custom:forum') : null;
      if (!api) api = (state.apis || []).find(function (a) { return a.id === state.activeApiId; });
      if (!api || !api.url || !api.model) return null;
      return api;
    } catch (e) { return null; }
  }

  async function _forumCallAI(system, user) {
    var api = _forumGetApi();
    if (!api) throw new Error('NO_API');
    return await sendChat(api, [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ], { lane: 'custom:forum' });
  }

  function _forumParseJsonArray(raw) {
    var s = String(raw || '').trim();
    var fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) s = fence[1].trim();
    var m = s.match(/\[[\s\S]*\]/);
    if (m) s = m[0];
    try {
      var arr = JSON.parse(s);
      return Array.isArray(arr) ? arr : null;
    } catch (e) { return null; }
  }

  function _forumParseJsonObject(raw) {
    var s = String(raw || '').trim();
    var fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) s = fence[1].trim();
    var m = s.match(/\{[\s\S]*\}/);
    if (m) s = m[0];
    try {
      var obj = JSON.parse(s);
      return (obj && typeof obj === 'object') ? obj : null;
    } catch (e) { return null; }
  }

  // ═══════════════════════════════════════════
  //  共享世界持久化
  // ═══════════════════════════════════════════
  function _forumReadSharedWorld() {
    try {
      var raw = localStorage.getItem(FORUM_WORLD_KEY);
      if (!raw) return null;
      var w = JSON.parse(raw);
      if (!w || !Array.isArray(w.categories) || !Array.isArray(w.posts)) return null;
      return w;
    } catch (e) { return null; }
  }

  function _forumWriteSharedWorld() {
    if (!state || !state.forumData) return;
    try {
      state.forumData.savedAt = _now();
      _forumTrimWorld(false);
      var json = JSON.stringify(state.forumData);
      if (json.length > 3000 * 1024) {
        _forumTrimWorld(true);
        json = JSON.stringify(state.forumData);
      }
      try {
        localStorage.setItem(FORUM_WORLD_KEY, json);
        _forumShared.checked = true;
        _forumShared.exists = true;
      } catch (qerr) {
        // 配額不足：更激进裁切後重試一次
        console.warn('[forum] 共享世界超出 localStorage 配額，裁切後重試:', qerr);
        _forumTrimWorld(true);
        json = JSON.stringify(state.forumData);
        try {
          localStorage.setItem(FORUM_WORLD_KEY, json);
          _forumShared.checked = true;
          _forumShared.exists = true;
        } catch (qerr2) { console.warn('[forum] 共享世界仍寫入失敗（保留在記憶體）:', qerr2); }
      }
    } catch (e) {
      console.warn('[forum] 共享世界寫入失敗:', e);
    }
    try { saveState(); } catch (e) {}
  }

  function _forumTrimWorld(aggressive) {
    var d = state.forumData;
    if (!d) return;
    if (!Array.isArray(d.posts)) d.posts = [];
    var cap = aggressive ? 120 : MAX_POSTS;
    if (d.posts.length > cap) d.posts = d.posts.slice(0, cap);

    if (!d.comments || typeof d.comments !== 'object') d.comments = {};
    var alive = {};
    d.posts.forEach(function (p) { alive[p.id] = true; });
    var perPostCap = aggressive ? 100 : MAX_COMMENTS_PER_POST;
    Object.keys(d.comments).forEach(function (pid) {
      if (!alive[pid]) { delete d.comments[pid]; return; }
      var arr = d.comments[pid];
      if (Array.isArray(arr) && arr.length > perPostCap) {
        d.comments[pid] = arr.slice(-perPostCap);
      }
    });

    // 激進模式：若仍過大，從最舊的帖子開始丟
    if (aggressive) {
      var guard = 0;
      while (d.posts.length > 40 && guard < 120) {
        guard++;
        var j = JSON.stringify(d);
        if (j.length <= 2500 * 1024) break;
        var removed = d.posts.pop();
        if (removed) delete d.comments[removed.id];
      }
    }

    if (!d.members || typeof d.members !== 'object') d.members = {};
    var keys = Object.keys(d.members);
    if (keys.length > 90) {
      var keep = {};
      keys.forEach(function (k) {
        var m = d.members[k];
        if (m && m.isCharacter) keep[k] = m;
      });
      keys.forEach(function (k) {
        if (Object.keys(keep).length >= 90) return;
        if (!keep[k]) keep[k] = d.members[k];
      });
      d.members = keep;
    }
  }

  function _forumBuildDefaultWorld() {
    var cats = DEFAULT_CATEGORIES.map(function (c, i) {
      return {
        id: c.id, name: c.name, slug: c.slug, tone: c.tone,
        builtin: true, isCharBoard: !!c.isCharBoard, charId: null,
        color: null, order: i, createdAt: _now()
      };
    });
    var members = {};
    DEFAULT_MEMBERS.forEach(function (m) {
      var id = _uid('mem');
      members[id] = {
        id: id, name: m.name, avatar: null,
        archetype: m.archetype, persona: m.persona, style: m.style,
        catchphrases: (m.catchphrases || []).slice(),
        activity: { postRate: 0.6, replyRate: 1, fanboyOf: [], beefWith: [] },
        isCharacter: false, charId: null
      };
    });
    var world = {
      categories: cats, posts: [], comments: {},
      members: members, identities: {},
      counters: { postSeq: 0, memberSeq: Object.keys(members).length, commentSeq: 0 },
      genHistory: { lastGenAt: 0, lastContext: '' },
      savedAt: _now()
    };
    return world;
  }

  function _forumNormalizeWorld() {
    var d = state.forumData;
    if (!d) return;
    if (!Array.isArray(d.categories) || !d.categories.length) {
      d.categories = DEFAULT_CATEGORIES.map(function (c, i) {
        return {
          id: c.id, name: c.name, slug: c.slug, tone: c.tone,
          builtin: true, isCharBoard: !!c.isCharBoard, charId: null,
          color: null, order: i, createdAt: _now()
        };
      });
    }
    if (!Array.isArray(d.posts)) d.posts = [];
    if (!d.comments || typeof d.comments !== 'object' || Array.isArray(d.comments)) d.comments = {};
    if (!d.members || typeof d.members !== 'object' || Array.isArray(d.members)) d.members = {};

    // ★ 清除舊版種子帖（讓第一次進入論壇是乾淨的空狀態）
    var _seedIds = {};
    d.posts = d.posts.filter(function (p) {
      if (p && p.seed === true) { _seedIds[p.id] = true; return false; }
      return true;
    });
    Object.keys(_seedIds).forEach(function (id) { delete d.comments[id]; });
    if (!d.identities || typeof d.identities !== 'object' || Array.isArray(d.identities)) d.identities = {};
    if (!d.counters || typeof d.counters !== 'object') d.counters = { postSeq: 0, memberSeq: 0, commentSeq: 0 };
    if (!d.genHistory || typeof d.genHistory !== 'object') d.genHistory = { lastGenAt: 0, lastContext: '' };
    if (!d.savedAt) d.savedAt = _now();

    DEFAULT_CATEGORIES.forEach(function (c) {
      if (!d.categories.some(function (x) { return x.id === c.id; })) {
        d.categories.push({
          id: c.id, name: c.name, slug: c.slug, tone: c.tone,
          builtin: true, isCharBoard: !!c.isCharBoard, charId: null,
          color: null, order: d.categories.length, createdAt: _now()
        });
      }
    });

    DEFAULT_MEMBERS.forEach(function (m) {
      var exists = Object.keys(d.members).some(function (k) { return d.members[k] && d.members[k].name === m.name; });
      if (!exists) {
        var id = _uid('mem');
        d.members[id] = {
          id: id, name: m.name, avatar: null,
          archetype: m.archetype, persona: m.persona, style: m.style,
          catchphrases: (m.catchphrases || []).slice(),
          activity: { postRate: 0.6, replyRate: 1, fanboyOf: [], beefWith: [] },
          isCharacter: false, charId: null
        };
      }
    });

    d.posts.forEach(function (p) {
      if (!p.id) p.id = _uid('post');
      if (!Array.isArray(p.mentionedCharIds)) p.mentionedCharIds = [];
      if (!Array.isArray(p.tags)) p.tags = [];
      if (typeof p.likeCount !== 'number') p.likeCount = 0;
      if (typeof p.commentCount !== 'number') p.commentCount = 0;
      if (!p.authorType) p.authorType = 'npc';
    });

    Object.keys(d.comments).forEach(function (pid) {
      var arr = d.comments[pid];
      if (!Array.isArray(arr)) { d.comments[pid] = []; return; }
      arr.forEach(function (c) {
        if (!c.id) c.id = _uid('cmt');
        if (!c.postId) c.postId = pid;
        if (!c.authorType) c.authorType = 'npc';
        if (typeof c.likeCount !== 'number') c.likeCount = 0;
      });
      var post = d.posts.find(function (p) { return p.id === pid; });
      if (post) post.commentCount = arr.length;
    });
  }

  function _forumValidate() {
    try {
      if (!state || typeof state !== 'object') return;
      var shared = _forumReadSharedWorld();
      _forumShared.checked = true;
      _forumShared.exists = !!shared;
      if (!state.forumData || typeof state.forumData !== 'object' || !Array.isArray(state.forumData.posts)) {
        state.forumData = shared || _forumBuildDefaultWorld();
      } else if (shared && (shared.savedAt || 0) > (state.forumData.savedAt || 0)) {
        state.forumData = shared;
      }
      _forumNormalizeWorld();
    } catch (e) {
      console.warn('[forum] validate failed:', e);
    }
  }
  window._forumValidate = _forumValidate;

  function _forumEnsureData() {
    // 狀態尚未載入完成時不要建立預設世界，避免覆蓋帳號資料
    if (typeof isStateLoaded === 'function' && !isStateLoaded()) return false;
    if (!state.forumData || typeof state.forumData !== 'object' || !Array.isArray(state.forumData.posts)) {
      _forumValidate();
    }
    _forumNormalizeWorld();
    _forumEnsureIdentity();
    // 共享世界尚未建立 → 立即寫一份，讓其他帳號也能看到同一個論壇
    if (!_forumShared.exists && state && state.forumData) {
      _forumWriteSharedWorld();
    }
    return !!state.forumData;
  }

  // ═══════════════════════════════════════════
  //  帳號 / 論壇身分（完全由使用者自訂）
  //  ★ 不再自動判定大號/小號；社交存在感由使用者自己填的粉絲數決定
  // ═══════════════════════════════════════════
  function _forumAccountId() {
    try {
      if (typeof accountStore !== 'undefined' && accountStore.currentAccountId) return accountStore.currentAccountId;
      return localStorage.getItem('ai_app_current_id') || '';
    } catch (e) { return ''; }
  }

  function _forumFindAccount(id) {
    try {
      var list = (typeof getAllAccounts === 'function') ? getAllAccounts() : [];
      return list.find(function (a) { return a.id === id; }) || null;
    } catch (e) { return null; }
  }

  function _forumGetIdentity(accountId) {
    var d = state.forumData;
    if (!d) return null;
    var id = accountId || _forumAccountId();
    if (!id) return null;
    if (!d.identities[id]) {
      var acct = _forumFindAccount(id);
      var isCurrent = (id === _forumAccountId());
      var name = (isCurrent && state.userProfile && state.userProfile.name)
        ? state.userProfile.name
        : ((acct && acct.name) || T('forumMe'));
      var avatar = (isCurrent && state.userProfile && state.userProfile.avatar)
        ? state.userProfile.avatar
        : ((acct && acct.avatar) || null);
      d.identities[id] = {
        accountId: id,
        forumName: name,
        avatar: avatar,
        bio: '',
        stats: { posts: 0, likes: 0, followers: 0 },
        fame: 'alt',
        _identityV2: true
      };
    }
    var ident = d.identities[id];

    // ★ v2 遷移：清掉舊版「自動判定的大號/小號」與自動粉絲數
    if (!ident._identityV2) {
      ident.fame = 'alt';
      ident.title = '';
      ident.bio = '';
      ident.stats = ident.stats || { posts: 0, likes: 0, followers: 0 };
      ident.stats.followers = 0;
      ident._identityV2 = true;
    }

    if (!ident.stats || typeof ident.stats !== 'object') ident.stats = { posts: 0, likes: 0, followers: 0 };
    if (typeof ident.stats.followers !== 'number' || isNaN(ident.stats.followers)) ident.stats.followers = 0;
    if (typeof ident.stats.posts !== 'number') ident.stats.posts = 0;
    if (typeof ident.stats.likes !== 'number') ident.stats.likes = 0;
    if (typeof ident.bio !== 'string') ident.bio = '';
    if (!ident.forumName) ident.forumName = (state.userProfile && state.userProfile.name) || T('forumMe');
    return ident;
  }

  function _forumEnsureIdentity() {
    var id = _forumAccountId();
    if (!id) return null;
    return _forumGetIdentity(id);
  }

  // 內部用：依「使用者自己填的粉絲數」決定 NPC 的追捧程度，不再自動判定帳號地位
  function _forumIdentityTier(ident) {
    if (!ident) return 'alt';
    var f = (ident.stats && ident.stats.followers) || 0;
    return f >= 1000 ? 'main' : 'alt';
  }

  // ═══════════════════════════════════════════
  //  水友 / AI 角色
  // ═══════════════════════════════════════════
  function _forumEnsureMember(name, archetype, persona, style) {
    var d = state.forumData;
    if (!d) return null;
    name = String(name || '').trim();
    if (!name) return null;
    var found = null;
    Object.keys(d.members).forEach(function (k) {
      if (!found && d.members[k] && d.members[k].name === name) found = d.members[k];
    });
    if (found) return found;
    var id = _uid('mem');
    d.members[id] = {
      id: id, name: name, avatar: null,
      // i18n-ignore-start
      archetype: archetype || '路人',
      persona: persona || '論壇常駐網民，說話有自己的風格。',
      style: style || '口語、簡短',
      catchphrases: [],
      activity: { postRate: 0.5, replyRate: 1, fanboyOf: [], beefWith: [] },
      isCharacter: false, charId: null
      // i18n-ignore-end
    };
    return d.members[id];
  }

  function _forumCharPersona(ch) {
    if (!ch) return '';
    var parts = [];
    // i18n-ignore-start
    if (ch.name) parts.push('名字：' + ch.name);
    if (ch.personality) parts.push('性格：' + ch.personality);
    if (ch.background) parts.push('背景：' + String(ch.background).slice(0, 300));
    if (ch.notes) parts.push('備註：' + String(ch.notes).slice(0, 200));
    if (ch.systemPrompt) parts.push('設定：' + String(ch.systemPrompt).slice(0, 500));
    // i18n-ignore-end
    return parts.join('\n');
  }

  function _forumEnsureCharacterMember(ch) {
    var d = state.forumData;
    if (!d || !ch) return null;
    var found = null;
    Object.keys(d.members).forEach(function (k) {
      if (!found && d.members[k] && d.members[k].isCharacter && d.members[k].charId === ch.id) found = d.members[k];
    });
    if (found) {
      found.name = ch.name || found.name;
      found.avatar = ch.avatar || found.avatar;
      return found;
    }
    var id = _uid('mem');
    d.members[id] = {
      // i18n-ignore-start
      id: id, name: ch.name || '角色', avatar: ch.avatar || null,
      archetype: 'AI 角色本人',
      persona: _forumCharPersona(ch),
      style: '完全符合角色人設',
      catchphrases: [],
      activity: { postRate: 0.1, replyRate: 1, fanboyOf: [], beefWith: [] },
      isCharacter: true, charId: ch.id
      // i18n-ignore-end
    };
    return d.members[id];
  }

  function _forumMemberById(memberId) {
    var d = state.forumData;
    return (d.members && d.members[memberId]) || null;
  }

  function _forumDetectMentionedChars(title, content) {
    var text = String(title || '') + '\n' + String(content || '');
    var ids = [];
    (state.characters || []).forEach(function (ch) {
      if (!ch || !ch.name) return;
      var names = [ch.name];
      if (ch.notes && String(ch.notes).trim().length <= 12) names.push(String(ch.notes).trim());
      var hit = names.some(function (n) { return n && text.indexOf(n) >= 0; });
      if (hit) ids.push(ch.id);
    });
    return ids;
  }

  // ═══════════════════════════════════════════
  //  查詢輔助
  // ═══════════════════════════════════════════
  function _forumFindPost(id) {
    if (!state.forumData) return null;
    return (state.forumData.posts || []).find(function (p) { return p.id === id; }) || null;
  }

  function _forumFindComment(postId, cid) {
    var arr = (state.forumData && state.forumData.comments && state.forumData.comments[postId]) || [];
    return arr.find(function (c) { return c.id === cid; }) || null;
  }

  function _forumGetCategory(id) {
    if (!state.forumData) return null;
    return (state.forumData.categories || []).find(function (c) { return c.id === id; }) || null;
  }

  function _forumCatName(id) {
    var c = _forumGetCategory(id);
    return c ? c.name : T('forumCategoryGeneral');
  }

  function _forumGetComments(postId) {
    var d = state.forumData;
    if (!d.comments[postId]) d.comments[postId] = [];
    return d.comments[postId];
  }

  function _forumAuthorBadge(post) {
    if (!post) return '';
    if (post.authorType === 'char') return '<span class="forum-badge forum-badge-char">' + T('forumHtml43d6b6') + '</span>';
    return '';
  }

  function _forumPostFlavor(post) {
    var text = String(post.title || '') + ' ' + String(post.content || '');
    // i18n-ignore-start
    var drama = ['瓜', '黑', '罵', '挂', '撕', '抄', '雷', '绿茶', '渣', '引战', '拉踩', '阴阳', '爆料', '塌房', '洗白', '对线', '吵架', '互撕', '挂人', '避雷', '翻车', '争议', '骂战', '开撕', '偷', '骗'];
    // i18n-ignore-end
    return drama.some(function (k) { return text.indexOf(k) >= 0; }) ? 'drama' : 'harmony';
  }

  // ═══════════════════════════════════════════
  //  列表渲染
  // ═══════════════════════════════════════════
  function _forumRenderPostCard(post) {
    var tagHtml = '';
    var tags = (post.tags || []).slice(0, 3);
    if (tags.length) {
      tagHtml = '<div class="forum-post-tags">' + tags.map(function (t) {
        return '<span class="forum-tag">' + _esc(t) + '</span>';
      }).join('') + '</div>';
    }
    var snippet = String(post.content || '').replace(/\n+/g, ' ').slice(0, 120);
    return '' +
      '<div class="forum-list-item" onclick="openForumPost(\'' + _escAttr(post.id) + '\')">' +
        '<div class="forum-post-head">' +
          _avatarHtml(post.authorAvatar, 32) +
          '<span class="forum-author-name">' + _esc(post.authorName) + '</span>' +
          _forumAuthorBadge(post) +
          '<span class="forum-cat-tag">' + _esc(_forumCatName(post.categoryId)) + '</span>' +
          '<span class="forum-time">' + _timeAgo(post.createdAt) + '</span>' +
        '</div>' +
        '<div class="forum-post-title">' + _esc(post.title) + '</div>' +
        tagHtml +
        '<div class="forum-post-snippet">' + _esc(snippet) + '</div>' +
        '<div class="forum-post-meta">' +
          '<span class="' + (post.isLiked ? 'liked' : '') + '">' + _svgHeart() + ' ' + (post.likeCount || 0) + '</span>' +
          '<span>' + _svgComment() + ' ' + (post.commentCount || 0) + '</span>' +
        '</div>' +
      '</div>';
  }

  function _forumRenderList(container, posts, emptyTitle, emptyHint) {
    if (!container) return;
    if (!posts || !posts.length) {
      container.innerHTML = '' +
        '<div class="forum-empty">' +
          '<svg viewBox="0 0 48 48"><rect x="6" y="10" width="36" height="28" rx="4"/><path d="M6 18h36"/><circle cx="12" cy="14" r="1.5" fill="currentColor" stroke="none"/></svg>' +
          '<div>' + _esc(emptyTitle || T('forumEmptyNoPosts')) + '</div>' +
          '<div class="forum-empty-hint">' + _esc(emptyHint || T('forumEmptyNoPostsHint')) + '</div>' +
        '</div>';
      return;
    }
    container.innerHTML = posts.map(_forumRenderPostCard).join('');
  }

  function renderForumHome() {
    if (!_forumEnsureData()) return;
    _forumRenderList(document.getElementById('forumHomeList'), (state.forumData.posts || []).slice(0, 30));
  }

  function _forumRenderCatBar() {
    var bar = document.getElementById('forumCatBar');
    if (!bar) return;
    var cats = (state.forumData.categories || []).slice().sort(function (a, b) {
      return (a.order || 0) - (b.order || 0);
    });
    var h = '<div class="forum-cat' + (_state.currentCat === 'all' ? ' active' : '') + '" data-cat="all" onclick="setForumCat(\'all\')">' + T('forumCatAll') + '</div>';
    cats.forEach(function (c) {
      h += '<div class="forum-cat' + (_state.currentCat === c.id ? ' active' : '') + '" data-cat="' + _escAttr(c.id) + '" onclick="setForumCat(\'' + _escAttr(c.id) + '\')">' + _esc(c.name) + '</div>';
    });
    h += '<div class="forum-cat forum-cat-manage" onclick="openForumCategoryManager()">' + T('forumHtml2ff249') + '</div>';
    bar.innerHTML = h;
  }

  function renderForumAll() {
    if (!_forumEnsureData()) return;
    _forumRenderCatBar();
    var posts = (state.forumData.posts || []).slice();
    if (_state.currentCat && _state.currentCat !== 'all') {
      posts = posts.filter(function (p) { return p.categoryId === _state.currentCat; });
    }
    _forumRenderList(document.getElementById('forumAllList'), posts);
  }

  function setForumCat(cat) {
    _state.currentCat = cat || 'all';
    renderForumAll();
  }

  function renderForumMe() {
    if (!_forumEnsureData()) return;
    var ident = _forumGetIdentity();
    var accountId = ident ? ident.accountId : null;
    var myPosts = (state.forumData.posts || []).filter(function (p) {
      return accountId && p.authorAccountId === accountId;
    });
    _forumRenderList(document.getElementById('forumMeList'), myPosts, T('forumEmptyMyPosts'), T('forumEmptyMyPostsHint'));

    var nameEl = document.getElementById('forumMeName');
    var bioEl = document.getElementById('forumMeBio');
    var avEl = document.getElementById('forumMeAvatar');
    var statPosts = document.getElementById('forumStatPosts');
    var statFollowers = document.getElementById('forumStatFollowers');
    var statLikes = document.getElementById('forumStatLikes');

    if (nameEl && ident) nameEl.textContent = ident.forumName || T('forumMe');
    if (bioEl) bioEl.textContent = (ident && ident.bio) || T('forumBioHint');
    if (avEl) {
      if (ident && ident.avatar) {
        avEl.innerHTML = '<img src="' + _escAttr(ident.avatar) + '" style="width:100%;height:100%;object-fit:cover">';
      } else {
        avEl.innerHTML = '<svg viewBox="0 0 32 32" fill="none" stroke="#c7c7cc" stroke-width="1.5"><circle cx="16" cy="12" r="5"/><path d="M6 28c0-5.5 4.5-10 10-10s10 4.5 10 10"/></svg>';
      }
    }
    if (statPosts) statPosts.textContent = String(myPosts.length);
    if (statFollowers) statFollowers.textContent = ident ? String(ident.stats.followers || 0) : '0';
    if (statLikes) {
      var likes = 0;
      myPosts.forEach(function (p) { likes += (p.likeCount || 0); });
      statLikes.textContent = String(likes);
    }
  }

  function navForumTab(tab) {
    _updateTabBarActive(tab);
    if (tab === 'home')  { renderForumHome(); nav('screen-forum-home'); }
    if (tab === 'forum') { renderForumAll();  nav('screen-forum'); }
    if (tab === 'me')    { renderForumMe();   nav('screen-forum-me'); }
  }

  function _updateTabBarActive(tab) {
    document.querySelectorAll('.forum-tab').forEach(function (el) {
      el.classList.toggle('active', el.getAttribute('data-tab') === tab);
    });
  }

  // ═══════════════════════════════════════════
  //  帖子詳情
  // ═══════════════════════════════════════════
  function openForumPost(postId) {
    _forumEnsureData();
    _state.currentPostId = postId;
    _state.replyTargetId = null;
    _state.replyTargetName = '';
    _forumRenderReplyChip();
    _forumRenderPostDetail();
    nav('screen-forum-post');
  }

  function closeForumPost() {
    try { renderForumAll(); } catch (e) {}
    nav('screen-forum');
  }

  function _forumBuildCommentTree(postId) {
    var arr = _forumGetComments(postId);
    var map = {};
    arr.forEach(function (c) { map[c.id] = c; });
    var roots = [];
    var childrenMap = {};
    arr.forEach(function (c) {
      if (c.parentId && map[c.parentId]) {
        (childrenMap[c.parentId] || (childrenMap[c.parentId] = [])).push(c);
      } else {
        roots.push(c);
      }
    });
    return { roots: roots, childrenMap: childrenMap };
  }

  function _forumCommentHtml(c, childrenMap, depth) {
    var replyInfo = '';
    if (c.replyToId && c.replyToId !== c.parentId) {
      var rt = _forumFindComment(c.postId, c.replyToId);
      if (rt) replyInfo = '<span class="forum-comment-reply-to">' + Tf('forumReplyTo', { name: _esc(rt.authorName) }) + '</span>';
    }
    var html = '' +
      '<div class="forum-comment-item' + (depth > 0 ? ' forum-comment-nested' : '') + '" data-cid="' + _escAttr(c.id) + '">' +
        _avatarHtml(c.authorAvatar, 30) +
        '<div class="forum-comment-body">' +
          '<div class="forum-comment-head">' +
            '<span class="forum-comment-author">' + _esc(c.authorName) + '</span>' +
            _forumAuthorBadge({ authorType: c.authorType }) +
            replyInfo +
            '<span class="forum-comment-time">' + _timeAgo(c.createdAt) + '</span>' +
          '</div>' +
          '<div class="forum-comment-text">' + _esc(c.content) + '</div>' +
          '<button class="forum-comment-reply-btn" onclick="forumSetReplyTarget(\'' + _escAttr(c.id) + '\')">' + T('forumReply') + '</button>' +
        '</div>' +
      '</div>';
    var kids = childrenMap[c.id] || [];
    if (kids.length && depth < 4) {
      html += '<div class="forum-comment-children">' +
        kids.map(function (k) { return _forumCommentHtml(k, childrenMap, depth + 1); }).join('') +
      '</div>';
    }
    return html;
  }

  function _forumRenderPostDetail() {
    var body = document.getElementById('forumPostBody');
    if (!body) return;
    var post = _forumFindPost(_state.currentPostId);
    if (!post) {
      body.innerHTML = '<div class="forum-empty">' + T('forumHtml95eddd') + '</div>';
      return;
    }
    var tree = _forumBuildCommentTree(post.id);
    var total = (state.forumData.comments[post.id] || []).length;
    var commentsHtml = '';
    if (!tree.roots.length) {
      commentsHtml = '<div class="forum-comment-empty">' + T('forumHtml72b7ff') + '</div>';
    } else {
      commentsHtml = tree.roots.map(function (c) {
        return _forumCommentHtml(c, tree.childrenMap, 0);
      }).join('');
    }

    var tags = (post.tags || []).slice(0, 5);
    var tagsHtml = tags.length
      ? '<div class="forum-post-tags">' + tags.map(function (t) { return '<span class="forum-tag">' + _esc(t) + '</span>'; }).join('') + '</div>'
      : '';
    var mentioned = (post.mentionedCharIds || []).map(function (id) {
      var ch = (state.characters || []).find(function (c) { return c.id === id; });
      return ch ? ch.name : '';
    }).filter(Boolean);

    body.innerHTML = '' +
      '<div class="forum-post-main">' +
        '<div class="forum-post-head">' +
          _avatarHtml(post.authorAvatar, 32) +
          '<span class="forum-author-name">' + _esc(post.authorName) + '</span>' +
          _forumAuthorBadge(post) +
          (post.categoryId ? '<span class="forum-cat-tag">' + _esc(_forumCatName(post.categoryId)) + '</span>' : '') +
          '<span class="forum-time">' + _timeAgo(post.createdAt) + '</span>' +
        '</div>' +
        '<div class="forum-post-title">' + _esc(post.title) + '</div>' +
        tagsHtml +
        '<div class="forum-post-body">' + _esc(post.content) + '</div>' +
        (mentioned.length ? '<div class="forum-post-mentioned">' + Tf('forumMentioned', { names: _esc(mentioned.join('、')) }) + '</div>' : '') +
        '<div class="forum-post-meta">' +
          '<span class="' + (post.isLiked ? 'liked' : '') + '">' + _svgHeart() + ' ' + (post.likeCount || 0) + '</span>' +
          '<span>' + _svgComment() + ' ' + total + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="forum-section-head">' +
        '<span class="forum-section-title">' + Tf('forumCommentsCount', { n: total }) + '</span>' +
        '<button class="forum-gen-more-btn" id="forumGenMoreBtn" onclick="forumContinueComments()">' + T('forumHtml39a426') + '</button>' +
      '</div>' +
      '<div class="forum-comment-list">' + commentsHtml + '</div>' +
      '<div style="height:24px"></div>';
  }

  function forumSetReplyTarget(cid) {
    var post = _forumFindPost(_state.currentPostId);
    if (!post) return;
    var c = _forumFindComment(post.id, cid);
    if (!c) return;
    _state.replyTargetId = c.id;
    _state.replyTargetName = c.authorName;
    _forumRenderReplyChip();
    var inp = document.getElementById('forumCommentInput');
    if (inp) {
      inp.placeholder = Tf('forumReplyTo', { name: c.authorName });
      try { inp.focus(); } catch (e) {}
    }
  }

  function forumCancelReply() {
    _state.replyTargetId = null;
    _state.replyTargetName = '';
    _forumRenderReplyChip();
    var inp = document.getElementById('forumCommentInput');
    if (inp) {
      inp.placeholder = T('forumDom6c9485');
      try { inp.value = ''; } catch (e) {}
    }
  }

  function _forumRenderReplyChip() {
    var chip = document.getElementById('forumReplyChip');
    var nameEl = document.getElementById('forumReplyChipName');
    if (!chip) return;
    if (_state.replyTargetId && _state.replyTargetName) {
      chip.style.display = 'flex';
      if (nameEl) nameEl.textContent = _state.replyTargetName;
    } else {
      chip.style.display = 'none';
    }
  }

  function submitForumComment() {
    _forumEnsureData();
    var input = document.getElementById('forumCommentInput');
    var text = input ? String(input.value || '').trim() : '';
    if (!text) return;
    var post = _forumFindPost(_state.currentPostId);
    if (!post) return;

    var ident = _forumGetIdentity();
    var arr = _forumGetComments(post.id);
    var parentId = null;
    var replyToId = null;
    if (_state.replyTargetId) {
      var target = _forumFindComment(post.id, _state.replyTargetId);
      if (target) {
        parentId = target.parentId || target.id;
        replyToId = target.id;
      }
    }

    arr.push({
      id: _uid('cmt'), postId: post.id,
      parentId: parentId, replyToId: replyToId,
      authorId: ident ? ('acct:' + ident.accountId) : 'me',
      authorName: ident ? ident.forumName : ((state.userProfile && state.userProfile.name) || T('forumMe')),
      authorAvatar: ident ? ident.avatar : null,
      authorType: _forumIdentityTier(ident) === 'main' ? 'user_main' : 'user_alt',
      charId: null,
      content: text, createdAt: _now(), likeCount: 0, isLiked: false
    });
    post.commentCount = arr.length;
    post.updatedAt = _now();

    if (input) input.value = '';
    _state.replyTargetId = null;
    _state.replyTargetName = '';
    _forumRenderReplyChip();

    _forumWriteSharedWorld();
    _forumRenderPostDetail();
    _showToast(T('forumToast26a986'));
  }

  // ═══════════════════════════════════════════
  //  發帖
  // ═══════════════════════════════════════════
  function _forumRenderNewCatBar() {
    var bar = document.getElementById('forumNewCatBar');
    if (!bar) return;
    var cats = (state.forumData.categories || []).slice().sort(function (a, b) {
      return (a.order || 0) - (b.order || 0);
    });
    if (!_state.newPostCat || !cats.some(function (c) { return c.id === _state.newPostCat; })) {
      _state.newPostCat = cats[0] ? cats[0].id : null;
    }
    bar.innerHTML = cats.map(function (c) {
      return '<div class="forum-cat' + (_state.newPostCat === c.id ? ' active' : '') + '" data-cat="' + _escAttr(c.id) + '" onclick="setNewPostCat(\'' + _escAttr(c.id) + '\')">' + _esc(c.name) + '</div>';
    }).join('');
  }

  function setNewPostCat(cat) {
    _state.newPostCat = cat;
    _forumRenderNewCatBar();
  }

  function onForumNewInput() {
    var t = document.getElementById('forumNewTitle');
    var c = document.getElementById('forumNewContent');
    var btn = document.getElementById('forumPostSubmitBtn');
    if (!t || !c || !btn) return;
    btn.disabled = !(t.value.trim().length > 0 && c.value.trim().length > 0);
  }

  function cancelForumNew() {
    var t = document.getElementById('forumNewTitle');
    var c = document.getElementById('forumNewContent');
    if (t) t.value = '';
    if (c) c.value = '';
    onForumNewInput();
    nav('screen-forum');
  }

  function submitForumPost() {
    _forumEnsureData();
    var t = document.getElementById('forumNewTitle');
    var c = document.getElementById('forumNewContent');
    var autoCountEl = document.getElementById('forumNewCommentCount');
    var autoCount = autoCountEl ? parseInt(autoCountEl.value, 10) : 0;
    if (isNaN(autoCount) || autoCount < 0) autoCount = 0;
    if (!t || !c) return;
    var title = t.value.trim();
    var content = c.value.trim();
    if (!title || !content) return;

    var ident = _forumGetIdentity();
    var catId = _state.newPostCat || (state.forumData.categories[0] && state.forumData.categories[0].id);
    var post = {
      id: _uid('post'), categoryId: catId,
      authorId: ident ? ('acct:' + ident.accountId) : 'me',
      authorAccountId: ident ? ident.accountId : null,
      authorName: ident ? ident.forumName : T('forumMe'),
      authorAvatar: ident ? ident.avatar : null,
      authorType: _forumIdentityTier(ident) === 'main' ? 'user_main' : 'user_alt',
      charId: null,
      title: title, content: content, summary: content.slice(0, 120),
      mentionedCharIds: _forumDetectMentionedChars(title, content),
      tags: [], createdAt: _now(), updatedAt: _now(),
      likeCount: 0, commentCount: 0, viewCount: 0, isLiked: false
    };
    state.forumData.posts.unshift(post);
    state.forumData.comments[post.id] = [];
    if (ident) {
      ident.stats = ident.stats || { posts: 0, likes: 0, followers: 0 };
      ident.stats.posts = (ident.stats.posts || 0) + 1;
    }

    t.value = '';
    c.value = '';
    onForumNewInput();

    _forumWriteSharedWorld();
    renderForumHome();
    renderForumAll();
    renderForumMe();
    nav('screen-forum');
    _showToast(T('forumToastb5978e'));

    if (autoCount > 0 && _forumGetApi()) {
      setTimeout(function () {
        _forumGenerateCommentsForPost(post.id, autoCount, { silent: false }).then(function (n) {
          if (n) {
            _forumWriteSharedWorld();
            try { renderForumHome(); } catch (e) {}
            try { renderForumAll(); } catch (e) {}
            try { renderForumMe(); } catch (e) {}
            if (_state.currentPostId === post.id) _forumRenderPostDetail();
            _showToast(Tf('forumAddedCommentsOpen', { n: n }));
          }
        }).catch(function (e) { console.warn('[forum] auto comments failed:', e); });
      }, 300);
    }
  }

  // ═══════════════════════════════════════════
  //  AI 生成的 Prompt 策略
  // ═══════════════════════════════════════════
  function _forumMemberRosterText() {
    var d = state.forumData;
    var lines = [];
    Object.keys(d.members || {}).forEach(function (k) {
      var m = d.members[k];
      if (!m || m.isCharacter) return;
      // i18n-ignore-start
      lines.push('- ' + m.name + '｜' + (m.archetype || '路人') + '｜' + (m.persona || '') +
        ((m.catchphrases && m.catchphrases.length) ? '｜口頭禪：' + m.catchphrases.join('、') : ''));
    });
    return lines.join('\n');
    // i18n-ignore-end
  }

  function _forumCharRosterText() {
    var chars = (state.characters || []);
    // i18n-ignore-start
    if (!chars.length) return '（目前沒有可出場的 AI 角色）';
    return chars.map(function (ch) {
      return '- ' + ch.id + '｜' + (ch.name || '角色') + '｜' + _forumCharPersona(ch).replace(/\n/g, ' ').slice(0, 160);
    }).join('\n');
    // i18n-ignore-end
  }

  function _forumRecentContextText() {
    var d = state.forumData;
    var posts = (d.posts || []).slice(0, 6);
    // i18n-ignore-start
    if (!posts.length) return '（論壇剛建立，還沒有帖子）';
    return posts.map(function (p) {
      var cmts = (d.comments[p.id] || []).slice(-3).map(function (c) {
        return c.authorName + '：' + String(c.content).slice(0, 50);
      }).join(' / ');
      return '- 《' + p.title + '》' + (cmts ? '｜留言：' + cmts : '');
    }).join('\n');
    // i18n-ignore-end
  }

  function _forumNetLanguageBlock() {
    // i18n-ignore-start
    return [
      '【網路語言參考（不要每句都用同一批）】',
      '笑死 / 離譜 / 離大譜 / 難繃 / 就這？ / 這也能吹 / 不是哥們 / 我先蹲一個 / 插眼 / 樓下怎麼看 / 有一說一 / 建議直接出道 / 你禮貌嗎 / 抱走我家 / 路過 / 已閱 / 吃瓜 / 經典 / 急了急了 / 我超 / doge / 狗頭 / 樂 / 蚌埠住了 / 純路人 / 認親。'
    ].join('\n');
    // i18n-ignore-end
  }

  function _forumBuildPostSystemPrompt(params, cat) {
    var ident = _forumGetIdentity();
    var lines = [];
    // i18n-ignore-start
    lines.push('你現在不是對話助理，你是「網路論壇模擬導演」。你要營造一個真實、好笑、有煙火氣的中文網路論壇。');
    lines.push('');
    lines.push('【鐵律】');
    lines.push('1. 你的輸出必須像真人網民，不像 AI、不像客服、不像作文。');
    lines.push('2. 不准說「作為AI」「很高興為你解答」「希望對你有幫助」這類話。');
    lines.push('3. 帖子要有網感：標題抓眼球、有梗或有情緒；內文口語化，可長可短，可以分段。');
    lines.push('4. 不同帖子要有不同作者與不同立場，不要像同一個人寫的。');
    lines.push('5. 允許玩梗、黑話、陰陽怪氣、拉踩、吃瓜、認親；這是虛構論壇的角色扮演。');
    lines.push('');
    lines.push(_forumNetLanguageBlock());
    lines.push('');
    lines.push('【版塊】' + cat.name);
    lines.push('【版塊調性】' + cat.tone);
    lines.push('');
    lines.push('【論壇常駐網民（人物卡，優先使用這些名字與人設）】');
    lines.push(_forumMemberRosterText());
    lines.push('');
    lines.push('【可出場的 AI 角色】');
    lines.push(_forumCharRosterText());
    lines.push('');
    lines.push('【最近論壇氛圍（僅供參考，不要每篇都硬接）】');
    lines.push(_forumRecentContextText());
    lines.push('');
    lines.push('【本次任務：生成帖子】');
    lines.push('- 版塊：' + cat.name);
    lines.push('- 篇數：' + params.count);
    lines.push('- 方向：' + (params.direction || '自由發揮，但要符合版塊調性'));
    if (params.targetMode === 'self') {
      lines.push('- 其中至少 1 篇必須由「' + (ident ? ident.forumName : '我') + '」本人發布：authorName 固定為「' + (ident ? ident.forumName : '我') + '」，authorType 用 "user"。');
    } else if (params.targetMode === 'char') {
      var names = (params.charIds || []).map(function (id) {
        var c = (state.characters || []).find(function (x) { return x.id === id; });
        return c ? c.name : id;
      }).join('、');
      lines.push('- 本次帖子必須圍繞角色「' + names + '」展開，標題或內文要提到該角色；可以安利、吐槽、求圖、帶節奏，但每篇的角度要不同。');
    } else {
      lines.push('- 題材要多元：日常廢文、突發奇想、求助、吐槽生活、玩梗都可以，不要離譜到脫離論壇語境。');
    }
    // ★ 關聯比例：不要每篇都硬接前面的話題
    var _linkMax = Math.max(1, Math.min(3, Math.round(params.count / 3)));
    lines.push('- 關聯比例：本次 ' + params.count + ' 篇裡，最多只有 ' + _linkMax + ' 篇可以接續「最近論壇氛圍」裡的話題或人物；其餘必須是完全獨立的新話題（例如日常廢文、突發奇想、求助、吐槽生活、玩梗），不要每篇都硬扯前面的帖子或角色。');
    lines.push('- 每篇的作者、主題、情緒、語氣都盡量不同，像是由不同的人在不同時間發的。');
    if (params.allowCameo) {
      lines.push('- （系統會在合適時另外安排 AI 角色本人發帖，你這次不用特地安排角色帖。）');
    } else {
      lines.push('- 本次不要讓 AI 角色本人發帖，全部由普通網民發。');
    }
    lines.push('');
    lines.push('【輸出格式】');
    lines.push('嚴格輸出 JSON 陣列，不要 markdown 代碼塊、不要任何解釋：');
    lines.push('[{"title":"...","content":"...","authorName":"...","authorType":"npc","charId":null,"tags":[]}]');
    lines.push('- authorType 只能是 "npc" 或 "char" 或 "user"。');
    lines.push('- 若 authorType="char"，charId 必須是上面【可出場的 AI 角色】清單裡的 id，authorName 用該角色名。');
    lines.push('- 若 authorType="user"，authorName 用「' + (ident ? ident.forumName : '我') + '」。');
    lines.push('- 內文 150~400 字，可分段；不要寫成公告或新聞稿。');
    // i18n-ignore-end
    return lines.join('\n');
  }

  function _forumBuildCommentSystemPrompt(post, existing, count) {
    var cat = _forumGetCategory(post.categoryId);
    var ident = post.authorAccountId ? _forumGetIdentity(post.authorAccountId) : null;
    var flavor = _forumPostFlavor(post);
    var mentioned = (post.mentionedCharIds || []).map(function (id) {
      return (state.characters || []).find(function (c) { return c.id === id; });
    }).filter(Boolean);

    var lines = [];
    // i18n-ignore-start
    lines.push('你現在不是對話助理，你是「網路論壇模擬導演」。你要為一篇帖子生成真實、有網感的評論區留言。');
    lines.push('');
    lines.push('【鐵律】');
    lines.push('1. 留言要像真人網民：短、碎、口語、有情緒，會歪樓、複讀、抬槓、吃瓜、陰陽怪氣。');
    lines.push('2. 不准說「作為AI」「很高興為你解答」。不要每條都完整有邏輯。');
    lines.push('3. 不同留言者要有不同語氣與立場，不要同一個味道。');
    lines.push('4. 可以玩梗、用黑話、反諷、認親、彩虹屁；但不要人身攻擊現實中的真人。');
    lines.push('');
    lines.push(_forumNetLanguageBlock());
    lines.push('多數留言 5~40 字；偶爾一兩句長的；標點可省略。');
    lines.push('');
    lines.push('【版塊】' + (cat ? cat.name : '綜合') + '｜' + (cat ? cat.tone : ''));
    lines.push('');
    lines.push('【論壇常駐網民（人物卡，優先使用這些名字與人設）】');
    lines.push(_forumMemberRosterText());
    lines.push('');
    lines.push('【可出場的 AI 角色】');
    lines.push(_forumCharRosterText());
    lines.push('');
    lines.push('【帖子】');
    lines.push('標題：' + post.title);
    lines.push('作者：' + post.authorName);
    lines.push('正文：');
    lines.push(String(post.content || '').slice(0, 1200));
    lines.push('');
    lines.push('【已有留言】（由舊到新，E1 是最舊的）');
    if (existing.length) {
      existing.forEach(function (e, i) {
        lines.push('E' + (i + 1) + '. ' + e.authorName + '：' + String(e.content).slice(0, 120));
      });
    } else {
      lines.push('（還沒有留言）');
    }
    lines.push('');
    lines.push('【本次任務：生成 ' + count + ' 條新留言】');
    lines.push('- 接續上面的討論，像同一個帖子下面自然長出來的。');
    lines.push('- 一部分直接回帖（replyTo 為 null），一部分做樓中樓（用 replyTo 指向前面的人）。');
    lines.push('- 樓中樓規則：replyTo 可以是本批新留言的序號（0 起算，例如 0 代表本批第 1 條），也可以是已有留言的編號字串（如 "E1"、"E2"）。');
    if (flavor === 'drama') {
      lines.push('- 這篇帖子可能有爭議/八卦/引戰味：請自行判斷；若確實有火藥味，讓 2~3 組人自然吵起來，用樓中樓互懟 2~4 輪，越吵越上頭但保持人設、不要問候家人；若其實很溫馨，就正常互動。');
    } else {
      lines.push('- 這篇帖子看起來氛圍偏和平：大多數人正常互動、誇誇、分享、接話；除非你判斷內容確實有爭議，否則不需要吵架。');
    }
    if (post.authorType === 'user_main' || post.authorType === 'user_alt') {
      var followers = (ident && ident.stats && ident.stats.followers) || 0;
      var bio = (ident && ident.bio) || '';
      lines.push('- 作者粉絲數：' + followers + (bio ? '；作者簡介：' + bio : '') + '。');
      if (followers >= 1000) {
        lines.push('- 作者看起來是有名氣的人：讓一部分人認出作者、追捧、合影、喊大佬；也允許有人酸或抬槓。');
      } else {
        lines.push('- 作者看起來是普通網民：多數人只討論內容、不特別關注作者；若內容有爭議或帶節奏，會有一堆人圍過來吃瓜起鬨。');
      }
      lines.push('- 請讓至少 6~10 條留言針對作者或作者內容互動，營造「一堆人回我」的熱鬧感。');
    }
    if (mentioned.length) {
      mentioned.forEach(function (ch) {
        lines.push('- 帖子提到了角色「' + ch.name + '」：該角色必須以本人身分親自回覆至少 1 條留言，語氣完全符合其人設，不准 OOC、不准說自己是 AI。');
        lines.push('【角色「' + ch.name + '」人設】');
        lines.push(_forumCharPersona(ch).slice(0, 600));
      });
    }
    lines.push('');
    lines.push('【輸出格式】');
    lines.push('嚴格輸出 JSON 陣列，不要 markdown、不要解釋：');
    lines.push('[{"authorName":"...","authorType":"npc","charId":null,"content":"...","replyTo":null}]');
    lines.push('- authorType 只能是 "npc" 或 "char"；char 時 charId 必須是角色清單裡的 id。');
    lines.push('- authorName 優先使用名冊裡的名字；名冊不夠時可自創網名。');
    // i18n-ignore-end
    return lines.join('\n');
  }

  // ═══════════════════════════════════════════
  //  AI 生成：帖子
  // ═══════════════════════════════════════════
  async function _forumGeneratePosts(params) {
    var d = state.forumData;
    var cat = _forumGetCategory(params.categoryId) || d.categories[0];
    var sys = _forumBuildPostSystemPrompt(params, cat);
    // i18n-ignore-start
    var user = '請生成 ' + params.count + ' 篇帖子。只輸出 JSON 陣列。';
    // i18n-ignore-end
    var raw = await _forumCallAI(sys, user);
    var arr = _forumParseJsonArray(raw);
    if (!arr || !arr.length) throw new Error(T('forumAiFormatErrorPost'));

    var created = [];
    var now = _now();
    var ident = _forumGetIdentity();

    arr.slice(0, params.count).forEach(function (item, idx) {
      if (!item || !item.title || !item.content) return;
      var authorType = 'npc';
      var charId = null;
      var ch = null;
      if (item.authorType === 'char' && item.charId) {
        ch = (state.characters || []).find(function (c) { return c.id === item.charId; });
        if (ch) { authorType = 'char'; charId = ch.id; }
      }
      var isUserPost = (item.authorType === 'user');
      if (isUserPost) {
        authorType = (_forumIdentityTier(ident) === 'main') ? 'user_main' : 'user_alt';
      }
      var authorName = item.authorName || (ch ? ch.name : T('forumAnonymousNetizen'));
      var authorAvatar = ch ? ch.avatar : null;
      if (isUserPost && ident) {
        authorName = ident.forumName;
        authorAvatar = ident.avatar;
      } else if (authorType === 'npc') {
        _forumEnsureMember(authorName, item.archetype || '', item.persona || '', '');
      } else if (authorType === 'char' && ch) {
        _forumEnsureCharacterMember(ch);
      }

      var _ment = _forumDetectMentionedChars(item.title, item.content);
      if (params.targetMode === 'char') {
        (params.charIds || []).forEach(function (id) {
          if (_ment.indexOf(id) < 0) _ment.push(id);
        });
      }
      var post = {
        id: _uid('post'), categoryId: cat.id,
        authorId: charId ? ('char:' + charId) : (isUserPost && ident ? ('acct:' + ident.accountId) : 'npc:' + authorName),
        authorAccountId: isUserPost && ident ? ident.accountId : null,
        authorName: authorName, authorAvatar: authorAvatar,
        authorType: authorType, charId: charId,
        title: String(item.title).trim(),
        content: String(item.content).trim(),
        summary: String(item.content).trim().slice(0, 120),
        mentionedCharIds: _ment,
        tags: Array.isArray(item.tags) ? item.tags.slice(0, 4).map(String) : [],
        createdAt: now - idx * 45 * 1000,
        updatedAt: now - idx * 45 * 1000,
        likeCount: _randInt(2, 180), commentCount: 0,
        viewCount: _randInt(50, 2000), isLiked: false
      };
      d.posts.unshift(post);
      d.comments[post.id] = [];
      if (isUserPost && ident) {
        ident.stats = ident.stats || { posts: 0, likes: 0, followers: 0 };
        ident.stats.posts = (ident.stats.posts || 0) + 1;
      }
      created.push(post);
    });

    // ★ 若指定「只跟我本人有關」，但 AI 沒給 user 帖 → 強制把第一篇轉成本人帖
    if (params.targetMode === 'self' && created.length && ident) {
      var hasUser = created.some(function (p) {
        return p.authorType === 'user_main' || p.authorType === 'user_alt';
      });
      if (!hasUser) {
        var p0 = created[0];
        p0.authorType = _forumIdentityTier(ident) === 'main' ? 'user_main' : 'user_alt';
        p0.authorAccountId = ident.accountId;
        p0.authorId = 'acct:' + ident.accountId;
        p0.authorName = ident.forumName;
        p0.authorAvatar = ident.avatar;
        ident.stats = ident.stats || { posts: 0, likes: 0, followers: 0 };
        ident.stats.posts = (ident.stats.posts || 0) + 1;
      }
    }

    d.posts.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    return created;
  }

  async function _forumGenerateCharCameoPost(categoryId) {
    var chars = (state.characters || []);
    if (!chars.length) return null;
    var ch = chars[_rand(chars.length)];
    var cat = _forumGetCategory(categoryId) || state.forumData.categories[0];
    // i18n-ignore-start
    var sys = '你現在是論壇用戶「' + ch.name + '」本人。\n' + _forumCharPersona(ch) + '\n\n' +
      '你要在「' + cat.name + '」版發一篇帖子。版塊調性：' + cat.tone + '\n' +
      '要求：完全符合你的人設與語氣；自然、低調，不要像公告；標題有梗或貼近你的生活。\n' +
      '只輸出一個 JSON 物件（不要 markdown、不要解釋）：\n' +
      '{"title":"...","content":"...","tags":[]}';
    // i18n-ignore-end
    // i18n-ignore-start
    var raw = await _forumCallAI(sys, '請發一篇帖子。');
    // i18n-ignore-end
    var obj = _forumParseJsonObject(raw);
    if (!obj || !obj.title || !obj.content) return null;
    var post = {
      id: _uid('post'), categoryId: cat.id,
      authorId: 'char:' + ch.id, authorAccountId: null,
      authorName: ch.name, authorAvatar: ch.avatar || null,
      authorType: 'char', charId: ch.id,
      title: String(obj.title).trim(),
      content: String(obj.content).trim(),
      summary: String(obj.content).trim().slice(0, 120),
      mentionedCharIds: [ch.id],
      tags: Array.isArray(obj.tags) ? obj.tags.slice(0, 4).map(String) : [],
      createdAt: _now(), updatedAt: _now(),
      likeCount: _randInt(5, 120), commentCount: 0,
      viewCount: _randInt(80, 1500), isLiked: false
    };
    state.forumData.posts.unshift(post);
    state.forumData.comments[post.id] = [];
    _forumEnsureCharacterMember(ch);
    return post;
  }

  // ═══════════════════════════════════════════
  //  AI 生成：留言（含樓中樓）
  // ═══════════════════════════════════════════
  function _forumResolveReplyTarget(replyTo, createdIds, existing) {
    if (replyTo == null) return { parentId: null, replyToId: null };
    if (typeof replyTo === 'number' && replyTo >= 0 && replyTo < createdIds.length) {
      var t = createdIds[replyTo];
      return { parentId: t.rootId, replyToId: t.id };
    }
    if (typeof replyTo === 'string') {
      var m = replyTo.match(/^E(\d+)$/i);
      if (m) {
        var idx = parseInt(m[1], 10) - 1;
        var ex = existing[idx];
        if (ex) return { parentId: ex.rootId, replyToId: ex.id };
      }
      var n = parseInt(replyTo, 10);
      if (!isNaN(n) && n >= 0 && n < createdIds.length) {
        var t2 = createdIds[n];
        return { parentId: t2.rootId, replyToId: t2.id };
      }
    }
    return { parentId: null, replyToId: null };
  }

  async function _forumGenerateCommentsForPost(postId, count, opts) {
    opts = opts || {};
    _forumEnsureData();
    var post = _forumFindPost(postId);
    if (!post) return 0;
    count = Math.max(1, Math.min(40, count || 20));

    var arr = _forumGetComments(postId);
    var existing = arr.slice(-40).map(function (c) {
      return {
        id: c.id,
        rootId: c.parentId || c.id,
        authorName: c.authorName,
        content: c.content
      };
    });

    var sys = _forumBuildCommentSystemPrompt(post, existing, count);
    // i18n-ignore-start
    var user = '請為這篇帖子生成 ' + count + ' 條新留言。只輸出 JSON 陣列。';
    // i18n-ignore-end
    var raw = await _forumCallAI(sys, user);
    var parsed = _forumParseJsonArray(raw);
    if (!parsed || !parsed.length) throw new Error(T('forumAiFormatErrorComment'));

    var createdIds = [];
    var now = _now();
    var added = 0;

    parsed.slice(0, count).forEach(function (item, idx) {
      if (!item || !item.content) return;
      var authorType = 'npc';
      var charId = null;
      var ch = null;
      if (item.authorType === 'char' && item.charId) {
        ch = (state.characters || []).find(function (c) { return c.id === item.charId; });
        if (ch) { authorType = 'char'; charId = ch.id; }
      }
      var authorName = item.authorName || (ch ? ch.name : T('forumNetizen'));
      var authorAvatar = ch ? ch.avatar : null;
      if (authorType === 'npc') _forumEnsureMember(authorName, '', '', '');
      if (authorType === 'char' && ch) _forumEnsureCharacterMember(ch);

      var rt = _forumResolveReplyTarget(item.replyTo, createdIds, existing);
      var c = {
        id: _uid('cmt'), postId: postId,
        parentId: rt.parentId, replyToId: rt.replyToId,
        authorId: charId ? ('char:' + charId) : ('npc:' + authorName),
        authorName: authorName, authorAvatar: authorAvatar,
        authorType: authorType, charId: charId,
        content: String(item.content).trim(),
        createdAt: now - (count - idx) * 20 * 1000,
        likeCount: _randInt(0, 60), isLiked: false
      };
      arr.push(c);
      createdIds.push({ id: c.id, rootId: c.parentId || c.id });
      added++;
    });

    post.commentCount = arr.length;
    post.updatedAt = _now();
    if (added) post.likeCount = (post.likeCount || 0) + _randInt(0, added);
    return added;
  }

  // ═══════════════════════════════════════════
  //  控制面板：生成入口
  // ═══════════════════════════════════════════
  function openForumGenPanel() {
    _forumEnsureData();
    _forumRenderGenPanel();
    _forumRenderNewCatBar();
    nav('screen-forum-gen');
  }

  function _forumRenderGenPanel() {
    var startBtn = document.getElementById('forumGenStartBtn');
    if (startBtn && !_state.busy) {
      startBtn.disabled = false;
      startBtn.textContent = T('forumDom5f3e4c');
    }
    var sel = document.getElementById('forumGenCat');
    if (sel) {
      var cats = (state.forumData.categories || []).slice().sort(function (a, b) {
        return (a.order || 0) - (b.order || 0);
      });
      sel.innerHTML = cats.map(function (c) {
        return '<option value="' + _escAttr(c.id) + '">' + _esc(c.name) + '</option>';
      }).join('');
      if (_state.currentCat && _state.currentCat !== 'all') sel.value = _state.currentCat;
    }
    _forumRenderGenCharPicker();
    forumGenTargetChanged();
  }

  function _forumRenderGenCharPicker() {
    var box = document.getElementById('forumGenCharPicker');
    if (!box) return;
    var chars = (state.characters || []);
    if (!chars.length) {
      box.innerHTML = '<div class="forum-gen-char-empty">' + T('forumHtml1b8786') + '</div>';
      return;
    }
    box.innerHTML = chars.map(function (ch) {
      return '<label class="forum-gen-char-item"><input type="checkbox" value="' + _escAttr(ch.id) + '">' +
        _avatarHtml(ch.avatar, 24) +
        '<span>' + _esc(ch.name) + '</span></label>';
    }).join('');
  }

  function forumGenTargetChanged() {
    var targetEl = document.querySelector('input[name="forumGenTarget"]:checked');
    var picker = document.getElementById('forumGenCharPicker');
    if (!picker) return;
    picker.style.display = (targetEl && targetEl.value === 'char') ? 'block' : 'none';
  }

  async function forumGenerate() {
    _forumEnsureData();
    if (_state.busy) { _showToast(T('forumToast40ef34')); return; }
    var api = _forumGetApi();
    if (!api) { _showError(T('forumNeedApiModel')); return; }

    var catSel = document.getElementById('forumGenCat');
    var catId = catSel ? catSel.value : '';
    var count = parseInt((document.getElementById('forumGenCount') || {}).value, 10) || 1;
    count = Math.max(1, Math.min(10, count));
    var withComments = !!(document.getElementById('forumGenComments') || {}).checked;
    var allowCameo = !!(document.getElementById('forumGenCameo') || {}).checked;
    var targetEl = document.querySelector('input[name="forumGenTarget"]:checked');
    var targetMode = targetEl ? targetEl.value : 'random';
    var direction = String((document.getElementById('forumGenDirection') || {}).value || '').trim();
    var charIds = [];
    document.querySelectorAll('#forumGenCharPicker input[type="checkbox"]:checked').forEach(function (cb) {
      charIds.push(cb.value);
    });
    if (targetMode === 'char' && !charIds.length) { _showToast(T('forumToast3c2a3d')); return; }

    var btn = document.getElementById('forumGenStartBtn');
    if (btn) { btn.disabled = true; btn.textContent = T('csGenerating'); }
    _state.busy = true;
    try {
      var created = await _forumGeneratePosts({
        count: count, categoryId: catId, direction: direction,
        targetMode: targetMode, charIds: charIds, allowCameo: allowCameo
      });
      if (!created.length) throw new Error(T('forumNoPostsGenerated'));

      // ★ AI 角色偶爾串場發帖（約 1/8，可關）
      if (allowCameo && Math.random() < 0.125) {
        try {
          var cameo = await _forumGenerateCharCameoPost(catId);
          if (cameo) created.push(cameo);
        } catch (e) { console.warn('[forum] cameo failed:', e); }
      }

      if (withComments) {
        for (var i = 0; i < created.length; i++) {
          var p = created[i];
          var n = (p.authorType === 'user_main' || p.authorType === 'user_alt')
            ? 20
            : (created.length > 1 ? 10 : 14);
          if (btn) btn.textContent = Tf('forumGeneratingComments', { n: i + 1, total: created.length });
          try {
            await _forumGenerateCommentsForPost(p.id, n, { silent: true });
          } catch (e) {
            console.warn('[forum] comments for post failed:', e);
          }
        }
      }

      _forumWriteSharedWorld();
      renderForumHome();
      renderForumAll();
      renderForumMe();
      nav('screen-forum');
      _showToast(Tf('forumGeneratedPosts', { n: created.length }));
    } catch (e) {
      console.error('[forum] generate failed:', e);
      if (e && e.message === 'NO_API') {
        _showError(T('forumNeedApiModel'));
      } else if (typeof friendlyError === 'function' && !apiErrorWasShown(e)) {
        _showError(friendlyError(e));
      } else if (!apiErrorWasShown(e)) {
        _showToast(T('forumToast91da49'));
      }
    } finally {
      _state.busy = false;
      if (btn) { btn.disabled = false; btn.textContent = T('forumDom5f3e4c'); }
    }
  }

  async function forumContinueComments() {
    _forumEnsureData();
    var post = _forumFindPost(_state.currentPostId);
    if (!post) return;
    if (_state.busy) { _showToast(T('forumToast2c76f8')); return; }
    var api = _forumGetApi();
    if (!api) { _showError(T('forumNeedApi')); return; }

    var n = 20 + _rand(11); // 20~30
    var btn = document.getElementById('forumGenMoreBtn');
    if (btn) { btn.disabled = true; btn.textContent = T('csGenerating'); }
    _state.busy = true;
    try {
      var added = await _forumGenerateCommentsForPost(post.id, n, {});
      _forumWriteSharedWorld();
      _forumRenderPostDetail();
      _showToast(Tf('forumAddedComments', { n: added }));
    } catch (e) {
      console.error('[forum] continue comments failed:', e);
      if (e && e.message === 'NO_API') _showError(T('forumNeedApi'));
      else if (typeof friendlyError === 'function' && !apiErrorWasShown(e)) _showError(friendlyError(e));
      else if (!apiErrorWasShown(e)) _showToast(T('forumToast91da49'));
    } finally {
      _state.busy = false;
      var btn2 = document.getElementById('forumGenMoreBtn');
      if (btn2) { btn2.disabled = false; btn2.textContent = T('forumDom39a426'); }
    }
  }

  // ═══════════════════════════════════════════
  //  分享到聊天室（forum-post-card）
  // ═══════════════════════════════════════════
  function _forumPackComments(postId) {
    var arr = _forumGetComments(postId);
    var map = {};
    arr.forEach(function (c) { map[c.id] = c; });
    var roots = [];
    var childrenMap = {};
    arr.forEach(function (c) {
      if (c.parentId && map[c.parentId]) (childrenMap[c.parentId] || (childrenMap[c.parentId] = [])).push(c);
      else roots.push(c);
    });
    var out = [];
    function walk(c, depth) {
      var rtName = '';
      if (c.replyToId && c.replyToId !== c.parentId) {
        var rt = map[c.replyToId];
        if (rt) rtName = rt.authorName;
      }
      out.push({
        author: c.authorName,
        content: c.content,
        depth: depth,
        replyToName: rtName,
        likeCount: c.likeCount || 0
      });
      (childrenMap[c.id] || []).forEach(function (k) {
        if (depth < 4) walk(k, depth + 1);
      });
    }
    roots.forEach(function (r) { walk(r, 0); });
    return out.slice(0, 60);
  }

  function postForumCard(chatId, post) {
    if (!chatId || !post) return null;
    if (!state.chats) state.chats = {};
    if (!Array.isArray(state.chats[chatId])) state.chats[chatId] = [];
    var cat = _forumGetCategory(post.categoryId);
    var msg = {
      id: (typeof uid === 'function') ? uid() : ('forum_card_' + Date.now()),
      role: 'user',
      type: 'forum-post-card',
      content: '',
      forum: {
        postId: post.id,
        title: post.title || '',
        author: post.authorName || T('forumAnonymousNetizen'),
        authorType: post.authorType || 'npc',
        categoryName: cat ? cat.name : T('forumCategoryGeneral'),
        categoryTone: cat ? cat.tone : '',
        content: post.content || '',
        summary: (post.content || '').slice(0, 120),
        comments: _forumPackComments(post.id),
        likeCount: post.likeCount || 0,
        commentCount: post.commentCount || 0,
        createdAt: post.createdAt || Date.now()
      },
      timestamp: Date.now()
    };
    state.chats[chatId].push(msg);
    try { saveState(); } catch (e) {}
    if (state.currentCharId === chatId && typeof renderChat === 'function') {
      try { renderChat(); } catch (e) {}
    }
    return msg;
  }

  function _forumPickRow(id, name, sub) {
    var initial = String(name || '?').trim().charAt(0) || '?';
    return '<div class="forum-share-pick-item" data-chatid="' + _escAttr(id) + '" onclick="confirmForumShare(this.dataset.chatid)">' +
      '<span class="forum-share-pick-avatar">' + _esc(initial) + '</span>' +
      '<span class="forum-share-pick-name">' + _esc(name || '') + '</span>' +
      (sub ? '<span class="forum-share-pick-sub">' + _esc(sub) + '</span>' : '') +
    '</div>';
  }

  function openForumSharePicker() {
    _forumEnsureData();
    var post = _forumFindPost(_state.currentPostId);
    if (!post) { _showToast(T('forumToast7a20a1')); return; }
    if (document.getElementById('forumShareOverlay')) return;

    var groups = (state.groups || []).filter(function (g) { return g && g.isGroup === true; });
    var chars = (state.characters || []);
    var rows = '';
    if (groups.length) {
      rows += '<div class="forum-share-pick-label">' + T('forumHtml1bd909') + '</div>';
      rows += groups.map(function (g) {
        return _forumPickRow(g.id, g.name || T('forumHtml1bd909'), Tf('forumMemberCount', { n: (g.members || []).length }));
      }).join('');
    }
    if (chars.length) {
      rows += '<div class="forum-share-pick-label">' + T('forumHtmld7c6ed') + '</div>';
      rows += chars.map(function (c) {
        return _forumPickRow(c.id, c.name || T('character'), '');
      }).join('');
    }
    if (!rows) rows = '<div style="padding:24px;text-align:center;color:#8e8e93;font-size:14px;">' + T('forumHtml89e168') + '</div>';

    var overlay = document.createElement('div');
    overlay.id = 'forumShareOverlay';
    overlay.className = 'forum-sheet-overlay';
    overlay.onclick = function (e) { if (e.target === overlay) closeForumSharePicker(); };
    var sheet = document.createElement('div');
    sheet.className = 'forum-sheet';
    sheet.innerHTML =
      '<div class="forum-sheet-head">' +
        '<div class="forum-sheet-title">' + T('forumHtml9ac174') + '</div>' +
        '<button class="forum-sheet-close" onclick="closeForumSharePicker()">✕</button>' +
      '</div>' +
      '<div class="forum-sheet-body">' + rows + '</div>';
    overlay.appendChild(sheet);
    document.body.appendChild(overlay);
    requestAnimationFrame(function () { overlay.classList.add('active'); });
  }

  function closeForumSharePicker() {
    var overlay = document.getElementById('forumShareOverlay');
    if (!overlay) return;
    overlay.classList.remove('active');
    setTimeout(function () {
      if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }, 200);
  }

  function confirmForumShare(chatId) {
    var post = _forumFindPost(_state.currentPostId);
    if (!post || !chatId) return;
    closeForumSharePicker();
    postForumCard(chatId, post);
    state.currentCharId = chatId;
    try { if (typeof nav === 'function') nav('screen-chat'); } catch (e) {}
    try { if (typeof renderChat === 'function') renderChat(); } catch (e) {}
    _showToast(T('forumToastd89315'));
  }

  function forumShareCurrentPost() {
    openForumSharePicker();
  }

  // —— 給聊天室用的：完整帖子內容注入 ——
  function forumBuildPostHintBlock(forum) {
    if (!forum || !forum.title) return '';
    var lines = [];
    // i18n-ignore-start
    lines.push('[論壇帖子分享]');
    lines.push('使用者分享了一篇論壇帖子《' + forum.title + '》（版塊：' + (forum.categoryName || '綜合') + '，作者：' + (forum.author || '匿名') + '）。');
    lines.push('【正文】');
    lines.push(String(forum.content || '').slice(0, 4000));
    var cmts = Array.isArray(forum.comments) ? forum.comments : [];
    if (cmts.length) {
      lines.push('【評論區精選（含樓中樓）】');
      cmts.slice(0, 30).forEach(function (c) {
        lines.push('- ' + '　'.repeat(Math.min(3, c.depth || 0)) + (c.author || '網友') + '：' +
          String(c.content || '').slice(0, 160) +
          (c.replyToName ? '（回覆 ' + c.replyToName + '）' : ''));
      });
    }
    lines.push('');
    lines.push('請以你的人設，針對這篇帖子的內容自然回應：可以吐槽、贊同、吃瓜、或分享你的看法。不要複述原文，不要說自己是 AI。');
    // i18n-ignore-end
    return lines.join('\n');
  }

  // 群聊用：從最後一則 forum-post-card 取回完整 payload
  function forumResolveGroupPostContext(chatId) {
    try {
      var msgs = (state.chats && state.chats[chatId]) || [];
      for (var i = msgs.length - 1; i >= 0; i--) {
        var m = msgs[i];
        if (!m || m.role !== 'user') continue;
        if (m.type === 'forum-post-card' && m.forum) {
          return { title: m.forum.title, text: forumBuildPostHintBlock(m.forum) };
        }
        break;
      }
    } catch (e) {}
    return null;
  }

  // ═══════════════════════════════════════════
  //  分區管理
  // ═══════════════════════════════════════════
  function openForumCategoryManager() {
    _forumEnsureData();
    if (document.getElementById('forumCatOverlay')) return;
    _state.catEditing = null;
    var overlay = document.createElement('div');
    overlay.id = 'forumCatOverlay';
    overlay.className = 'forum-sheet-overlay';
    overlay.onclick = function (e) { if (e.target === overlay) closeForumCategoryManager(); };
    var sheet = document.createElement('div');
    sheet.className = 'forum-sheet';
    sheet.id = 'forumCatSheet';
    overlay.appendChild(sheet);
    document.body.appendChild(overlay);
    requestAnimationFrame(function () { overlay.classList.add('active'); });
    _forumRenderCatManager();
  }

  function closeForumCategoryManager() {
    var overlay = document.getElementById('forumCatOverlay');
    if (!overlay) return;
    overlay.classList.remove('active');
    _state.catEditing = null;
    setTimeout(function () {
      if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }, 200);
  }

  function _forumRenderCatManager() {
    var sheet = document.getElementById('forumCatSheet');
    if (!sheet) return;

    if (_state.catEditing) {
      var e = _state.catEditing;
      sheet.innerHTML =
        '<div class="forum-sheet-head">' +
          '<div class="forum-sheet-title">' + (e.id ? T('forumEditBoard') : T('forumNewBoard')) + '</div>' +
          '<button class="forum-sheet-close" onclick="forumCatCancelEdit()">✕</button>' +
        '</div>' +
        '<div class="forum-sheet-body">' +
          '<div class="forum-new-section">' +
            '<div class="forum-new-label">' + T('forumHtmlf9c938') + '</div>' +
            '<input id="forumCatNameInput" class="forum-new-input" value="' + _escAttr(e.name || '') + '" placeholder="' + T('forumBoardNamePh') + '">' +
          '</div>' +
          '<div class="forum-new-section">' +
            '<div class="forum-new-label">' + T('forumHtml5790a8') + '</div>' +
            '<textarea id="forumCatToneInput" class="forum-new-textarea" rows="5" placeholder="' + T('forumBoardTonePh') + '">' + _esc(e.tone || '') + '</textarea>' +
          '</div>' +
          '<button class="forum-cat-save" onclick="forumCatSave()">' + T('forumHtml45c46a') + '</button>' +
          '<button class="forum-cat-cancel" onclick="forumCatCancelEdit()">' + T('forumHtmlf38358') + '</button>' +
        '</div>';
      return;
    }

    var cats = (state.forumData.categories || []).slice().sort(function (a, b) {
      return (a.order || 0) - (b.order || 0);
    });
    var rows = cats.map(function (c) {
      return '<div class="forum-cat-row">' +
        '<div class="forum-cat-row-main">' +
          '<div class="forum-cat-row-name">' + _esc(c.name) +
            (c.builtin ? '<span class="forum-cat-builtin">' + T('forumHtml77ac5f') + '</span>' : '') +
          '</div>' +
          '<div class="forum-cat-row-tone">' + _esc(c.tone || '') + '</div>' +
        '</div>' +
        '<button class="forum-cat-row-btn" onclick="forumCatStartEdit(\'' + _escAttr(c.id) + '\')">' + T('forumEdit') + '</button>' +
        (c.builtin ? '' : '<button class="forum-cat-row-btn danger" onclick="forumCatDelete(\'' + _escAttr(c.id) + '\')">' + T('forumDelete') + '</button>') +
      '</div>';
    }).join('');

    sheet.innerHTML =
      '<div class="forum-sheet-head">' +
        '<div class="forum-sheet-title">' + T('forumHtml811d1a') + '</div>' +
        '<button class="forum-sheet-close" onclick="closeForumCategoryManager()">✕</button>' +
      '</div>' +
      '<div class="forum-sheet-body">' +
        '<div class="forum-cat-list">' + (rows || '<div class="forum-empty" style="padding:24px 0">' + T('forumHtml53e03e') + '</div>') + '</div>' +
        '<button class="forum-cat-add" onclick="forumCatStartAdd()">' + T('forumHtml95dcff') + '</button>' +
      '</div>';
  }

  function forumCatStartAdd() {
    _state.catEditing = { id: null, name: '', tone: '' };
    _forumRenderCatManager();
  }

  function forumCatStartEdit(id) {
    var c = _forumGetCategory(id);
    if (!c) return;
    _state.catEditing = { id: c.id, name: c.name, tone: c.tone, builtin: !!c.builtin };
    _forumRenderCatManager();
  }

  function forumCatCancelEdit() {
    _state.catEditing = null;
    _forumRenderCatManager();
  }

  function forumCatSave() {
    var nameEl = document.getElementById('forumCatNameInput');
    var toneEl = document.getElementById('forumCatToneInput');
    var name = nameEl ? nameEl.value.trim() : '';
    var tone = toneEl ? toneEl.value.trim() : '';
    if (!name) { _showToast(T('forumToastfbdc47')); return; }
    if (!tone) { _showToast(T('forumToastd93de4')); return; }

    var e = _state.catEditing || {};
    var d = state.forumData;
    if (e.id) {
      var c = _forumGetCategory(e.id);
      if (c) { c.name = name; c.tone = tone; }
    } else {
      d.categories.push({
        id: _uid('cat'), name: name, tone: tone, slug: 'custom',
        builtin: false, isCharBoard: false, charId: null,
        color: null, order: d.categories.length, createdAt: _now()
      });
    }
    _state.catEditing = null;
    _forumWriteSharedWorld();
    _forumRenderCatBar();
    renderForumAll();
    _forumRenderNewCatBar();
    _forumRenderGenPanel();
    _forumRenderCatManager();
    _showToast(T('forumToast3922fe'));
  }

  function forumCatDelete(id) {
    var c = _forumGetCategory(id);
    if (!c || c.builtin) { _showToast(T('forumToastcd5151')); return; }
    if (typeof confirm === 'function' && !confirm(Tf('forumDeleteBoardConfirm', { name: c.name }))) return;
    var d = state.forumData;
    var fallback = d.categories.find(function (x) { return x.id === 'cat_water'; }) ||
      d.categories.find(function (x) { return x.builtin; }) || d.categories[0];
    (d.posts || []).forEach(function (p) {
      if (p.categoryId === id) p.categoryId = fallback ? fallback.id : p.categoryId;
    });
    d.categories = d.categories.filter(function (x) { return x.id !== id; });
    if (_state.currentCat === id) _state.currentCat = 'all';
    _forumWriteSharedWorld();
    _forumRenderCatBar();
    _forumRenderNewCatBar();
    renderForumAll();
    _forumRenderGenPanel();
    _forumRenderCatManager();
    _showToast(T('forumToastc551c3'));
  }

  // ═══════════════════════════════════════════
  //  個人資料編輯（名字 / Bio / 粉絲數 / 頭像）
  //  ★ 沒有系統自動判定的大號小號
  // ═══════════════════════════════════════════
  function openForumIdentitySheet() {
    _forumEnsureData();
    var ident = _forumGetIdentity();
    if (!ident) return;
    if (document.getElementById('forumIdentityOverlay')) return;
    _forumIdentityDraft.avatar = ident.avatar || null;

    var overlay = document.createElement('div');
    overlay.id = 'forumIdentityOverlay';
    overlay.className = 'forum-sheet-overlay';
    overlay.onclick = function (e) { if (e.target === overlay) closeForumIdentitySheet(); };
    var sheet = document.createElement('div');
    sheet.className = 'forum-sheet';
    sheet.innerHTML =
      '<div class="forum-sheet-head">' +
        '<div class="forum-sheet-title">' + T('forumHtml21b1c6') + '</div>' +
        '<button class="forum-sheet-close" onclick="closeForumIdentitySheet()">✕</button>' +
      '</div>' +
      '<div class="forum-sheet-body">' +
        '<div class="forum-identity-avatar-row">' +
          '<div class="forum-identity-avatar" id="forumIdentityAvatarPv"></div>' +
          '<div class="forum-identity-avatar-actions">' +
            '<button class="forum-identity-avatar-btn" onclick="document.getElementById(\'forumIdentityAvatarInput\').click()">' + T('forumHtmlb0a45f') + '</button>' +
            '<button class="forum-identity-avatar-btn ghost" onclick="forumIdentityRemoveAvatar()">' + T('forumHtmle705dd') + '</button>' +
            '<input type="file" id="forumIdentityAvatarInput" accept="image/*" style="display:none" onchange="forumIdentityPickAvatar(this)">' +
          '</div>' +
        '</div>' +
        '<div class="forum-new-section">' +
          '<div class="forum-new-label">' + T('forumHtmla47ce3') + '</div>' +
          '<input id="forumIdentityName" class="forum-new-input" value="' + _escAttr(ident.forumName || '') + '" placeholder="' + T('forumNicknamePh') + '">' +
        '</div>' +
        '<div class="forum-new-section">' +
          '<div class="forum-new-label">' + T('forumHtml3e9d3f') + '</div>' +
          '<textarea id="forumIdentityBio" class="forum-new-textarea" rows="3" placeholder="' + T('forumBioPlaceholder') + '">' + _esc(ident.bio || '') + '</textarea>' +
        '</div>' +
        '<div class="forum-new-section">' +
          '<div class="forum-new-label">' + T('forumHtml9df468') + '</div>' +
          '<input id="forumIdentityFollowers" class="forum-new-input" type="number" min="0" step="1" value="' + String(ident.stats.followers || 0) + '">' +
          '<div class="forum-identity-hint">' + T('forumHtml3439bc') + '</div>' +
        '</div>' +
        '<button class="forum-cat-save" onclick="forumIdentitySave()">' + T('forumHtml45c46a') + '</button>' +
      '</div>';
    overlay.appendChild(sheet);
    document.body.appendChild(overlay);
    requestAnimationFrame(function () { overlay.classList.add('active'); });
    _forumIdentityPreview();
  }

  function closeForumIdentitySheet() {
    var overlay = document.getElementById('forumIdentityOverlay');
    if (!overlay) return;
    overlay.classList.remove('active');
    setTimeout(function () {
      if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }, 200);
  }

  function _forumIdentityPreview() {
    var el = document.getElementById('forumIdentityAvatarPv');
    if (!el) return;
    if (_forumIdentityDraft.avatar) {
      el.innerHTML = '<img src="' + _escAttr(_forumIdentityDraft.avatar) + '" style="width:100%;height:100%;object-fit:cover">';
    } else {
      el.innerHTML = '<svg viewBox="0 0 32 32" fill="none" stroke="#c7c7cc" stroke-width="1.5"><circle cx="16" cy="12" r="5"/><path d="M6 28c0-5.5 4.5-10 10-10s10 4.5 10 10"/></svg>';
    }
  }

  // 頭像壓縮：縮到 256px、JPEG 0.82，避免 localStorage 被大圖撐爆
  function _forumCompressAvatar(dataUrl, cb) {
    try {
      var img = new Image();
      img.onload = function () {
        try {
          var size = 256;
          var w = img.naturalWidth || img.width || size;
          var h = img.naturalHeight || img.height || size;
          var scale = Math.min(1, size / Math.max(w, h));
          var tw = Math.max(1, Math.round(w * scale));
          var th = Math.max(1, Math.round(h * scale));
          var c = document.createElement('canvas');
          c.width = tw;
          c.height = th;
          var ctx = c.getContext ? c.getContext('2d') : null;
          if (!ctx) { cb(dataUrl); return; }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, tw, th);
          ctx.drawImage(img, 0, 0, tw, th);
          var out = '';
          try { out = c.toDataURL('image/jpeg', 0.82); } catch (e) { out = ''; }
          c.width = 0;
          c.height = 0;
          cb(out && out.length > 64 ? out : dataUrl);
        } catch (e) { cb(dataUrl); }
      };
      img.onerror = function () { cb(dataUrl); };
      img.src = dataUrl;
    } catch (e) { cb(dataUrl); }
  }

  function forumIdentityPickAvatar(inp) {
    if (!inp || !inp.files || !inp.files[0]) return;
    var file = inp.files[0];
    var done = function (data) {
      _forumCompressAvatar(data, function (out) {
        _forumIdentityDraft.avatar = out;
        _forumIdentityPreview();
      });
    };
    if (typeof previewAvatarFile === 'function') {
      previewAvatarFile(inp, done);
    } else {
      var reader = new FileReader();
      reader.onload = function (e) { done(e.target.result); };
      reader.readAsDataURL(file);
    }
    try { inp.value = ''; } catch (e) {}
  }

  function forumIdentityRemoveAvatar() {
    _forumIdentityDraft.avatar = null;
    _forumIdentityPreview();
  }

  function forumIdentitySave() {
    var ident = _forumGetIdentity();
    if (!ident) return;
    var nameEl = document.getElementById('forumIdentityName');
    var bioEl = document.getElementById('forumIdentityBio');
    var folEl = document.getElementById('forumIdentityFollowers');
    var name = nameEl ? nameEl.value.trim() : '';
    if (name) ident.forumName = name;
    ident.bio = bioEl ? String(bioEl.value || '').trim() : (ident.bio || '');
    var fol = folEl ? parseInt(folEl.value, 10) : ident.stats.followers;
    if (isNaN(fol) || fol < 0) fol = 0;
    ident.stats.followers = Math.min(999999999, fol);
    ident.avatar = _forumIdentityDraft.avatar || null;
    ident.fame = _forumIdentityTier(ident);
    ident.title = '';
    closeForumIdentitySheet();
    _forumWriteSharedWorld();
    renderForumMe();
    _showToast(T('forumToast1ccd86'));
  }

  // ═══════════════════════════════════════════
  //  搜尋
  // ═══════════════════════════════════════════
  function openForumSearch() {
    var existing = document.getElementById('forumSearchOverlay');
    if (existing) { existing.remove(); return; }

    var overlay = document.createElement('div');
    overlay.id = 'forumSearchOverlay';
    overlay.className = 'forum-search-overlay';
    overlay.innerHTML =
      '<div class="forum-search-box">' +
        '<svg viewBox="0 0 20 20" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="9" r="6"/><path d="M13.5 13.5l3.5 3.5"/></svg>' +
        '<input type="text" id="forumSearchInput" placeholder="' + T('forumSearchPlaceholder') + '" autocomplete="off" oninput="_forumSearchInput()">' +
      '</div>';
    document.body.appendChild(overlay);
    requestAnimationFrame(function () { overlay.classList.add('active'); });

    setTimeout(function () {
      var inp = document.getElementById('forumSearchInput');
      if (inp) inp.focus();
    }, 60);

    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) {
        overlay.classList.remove('active');
        setTimeout(function () {
          if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
        }, 200);
      }
    });
  }

  function _forumSearchInput() {
    var inp = document.getElementById('forumSearchInput');
    var q = inp ? inp.value.trim().toLowerCase() : '';
    var container = document.getElementById('forumAllList');
    if (!container) return;
    var posts = (state.forumData.posts || []).slice();
    if (_state.currentCat && _state.currentCat !== 'all') {
      posts = posts.filter(function (p) { return p.categoryId === _state.currentCat; });
    }
    if (q) {
      posts = posts.filter(function (p) {
        return String(p.title || '').toLowerCase().indexOf(q) >= 0 ||
          String(p.content || '').toLowerCase().indexOf(q) >= 0 ||
          String(p.authorName || '').toLowerCase().indexOf(q) >= 0;
      });
    }
    _forumRenderList(container, posts);
  }

  function openForumMeSettings() {
    openForumIdentitySheet();
  }

  // ═══════════════════════════════════════════
  //  初始化
  // ═══════════════════════════════════════════
  function _bootForum() {
    if (!document.getElementById('screen-forum-home')) return false;
    if (typeof isStateLoaded === 'function' && !isStateLoaded()) return false;
    try { _forumEnsureData(); } catch (e) { console.warn(e); }
    try { renderForumHome(); } catch (e) { console.warn(e); }
    try { renderForumAll(); } catch (e) { console.warn(e); }
    try { renderForumMe(); } catch (e) { console.warn(e); }
    try { _forumRenderNewCatBar(); } catch (e) { console.warn(e); }
    console.log('[Forum] init OK');
    return true;
  }

  var _tries = 0;
  var _timer = setInterval(function () {
    _tries++;
    if (_bootForum()) {
      clearInterval(_timer);
      _timer = null;
    } else if (_tries > 150) {
      clearInterval(_timer);
      _timer = null;
      console.warn('[Forum] 150 次重試後仍未初始化');
    }
  }, 100);

  // ═══════════════════════════════════════════
  //  重置（供 settings「重置所有資料」呼叫）
  // ═══════════════════════════════════════════
  function _forumResetWorld() {
    try { localStorage.removeItem(FORUM_WORLD_KEY); } catch (e) {}
    if (state) state.forumData = null;
  }
  window._forumResetWorld = _forumResetWorld;

  // ═══════════════════════════════════════════
  //  全域匯出
  // ═══════════════════════════════════════════
  window.navForumTab = navForumTab;
  window.setForumCat = setForumCat;
  window.openForumPost = openForumPost;
  window.closeForumPost = closeForumPost;
  window.submitForumComment = submitForumComment;
  window.forumSetReplyTarget = forumSetReplyTarget;
  window.forumCancelReply = forumCancelReply;
  window.setNewPostCat = setNewPostCat;
  window.onForumNewInput = onForumNewInput;
  window.submitForumPost = submitForumPost;
  window.cancelForumNew = cancelForumNew;
  window.openForumSearch = openForumSearch;
  window._forumSearchInput = _forumSearchInput;
  window.openForumMeSettings = openForumMeSettings;
  window.renderForumHome = renderForumHome;
  window.renderForumAll = renderForumAll;
  window.renderForumMe = renderForumMe;

  window.openForumGenPanel = openForumGenPanel;
  window.forumGenerate = forumGenerate;
  window.forumGenTargetChanged = forumGenTargetChanged;
  window.forumContinueComments = forumContinueComments;

  window.openForumCategoryManager = openForumCategoryManager;
  window.closeForumCategoryManager = closeForumCategoryManager;
  window.forumCatStartAdd = forumCatStartAdd;
  window.forumCatStartEdit = forumCatStartEdit;
  window.forumCatCancelEdit = forumCatCancelEdit;
  window.forumCatSave = forumCatSave;
  window.forumCatDelete = forumCatDelete;

  window.openForumSharePicker = openForumSharePicker;
  window.closeForumSharePicker = closeForumSharePicker;
  window.confirmForumShare = confirmForumShare;
  window.forumShareCurrentPost = forumShareCurrentPost;
  window.forumIdentitySave = forumIdentitySave;
  window.forumIdentityPickAvatar = forumIdentityPickAvatar;
  window.forumIdentityRemoveAvatar = forumIdentityRemoveAvatar;
  window.closeForumIdentitySheet = closeForumIdentitySheet;
  window.openForumIdentitySheet = openForumIdentitySheet;

  window.postForumCard = postForumCard;
  window.forumBuildPostHintBlock = forumBuildPostHintBlock;
  window.forumResolveGroupPostContext = forumResolveGroupPostContext;

  window._forumEnsureData = _forumEnsureData;
})();
