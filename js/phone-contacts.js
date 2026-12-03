// ==========================================================
//  PHONE CONTACTS APP
//  真資料版：骰子 + AI 生成（聯絡人 + 角色對「你」的私下備註）
// ==========================================================

;(function () {
  'use strict';

  function _pconEscape(s) {
    if (typeof esc === 'function') return esc(String(s == null ? '' : s));
    return String(s == null ? '' : s);
  }
  function _pconEscAttr(s) {
    return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
  }
  function _pconOwnerCharId() {
    if (typeof _pmsgOwnerCharId === 'function') {
      try { var id = _pmsgOwnerCharId(); if (id) return id; } catch (e) {}
    }
    if (typeof state !== 'undefined' && state.phoneCharId) return state.phoneCharId;
    return '__no_owner__';
  }
  function _pconOwnerChar() {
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
  function _pconUserName() {
    if (typeof getCurrentUserMaskName === 'function') {
      try { var n = getCurrentUserMaskName(); if (n) return n; } catch (e) {}
    }
    return (state && state.userProfile && state.userProfile.name) || 'User';
  }

  function _pconGetContacts(ownerCharId) {
    return (state.contactsData || []).filter(function (c) {
      return c && c.ownerCharId === ownerCharId && c.type === 'contact';
    });
  }
  function _pconFindById(id) {
    var arr = state.contactsData || [];
    for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].id === id) return arr[i];
    return null;
  }

  function _pconSearchSvg() {
    return '<div class="papp-search"><svg viewBox="0 0 20 20"><circle cx="9" cy="9" r="5"/><path d="M13 13l4 4"/></svg><span>Search</span></div>';
  }

  function _pconRowHTML(c) {
    var initial = String(c.displayName || c.name || '?').charAt(0).toUpperCase();
    var sub = [];
    if (c.nickname && c.nickname !== c.name) sub.push(c.nickname);
    if (c.relation) sub.push(c.relation);
    var h = '<div class="papp-item" style="align-items:flex-start;cursor:pointer;-webkit-tap-highlight-color:transparent" ' +
      'onclick="openContactDetail(\'' + _pconEscAttr(c.id) + '\')">';
    h += '<div class="papp-avatar papp-avatar-sm">' + _pconEscape(initial) + '</div>';
    h += '<div class="papp-item-content">';
    h += '<div class="papp-item-name">' + _pconEscape(c.displayName || c.name) + '</div>';
    if (sub.length) h += '<div class="papp-item-sub">' + _pconEscape(sub.join(' \u00B7 ')) + '</div>';
    h += '</div>';
    h += '<span class="papp-item-chevron">&gt;</span>';
    h += '</div>';
    return h;
  }

  function _pconBuildListHTML(ownerCharId) {
    var contacts = _pconGetContacts(ownerCharId);
    if (!contacts.length) {
      return '<div style="padding:60px 20px;text-align:center">' +
        '<svg viewBox="0 0 48 48" width="56" height="56" stroke="rgba(255,255,255,.3)" fill="none" stroke-width="1.2" style="margin-bottom:12px">' +
          '<circle cx="24" cy="16" r="8"/><path d="M8 44c0-8.8 7.2-16 16-16s16 7.2 16 16"/>' +
        '</svg>' +
        '<div style="color:rgba(255,255,255,.5);font-size:15px">No contacts yet</div>' +
        '<div style="color:rgba(255,255,255,.3);font-size:13px;margin-top:6px">Tap the dice icon to generate</div>' +
        '</div>';
    }

    var ownerChar = _pconOwnerChar();
    var ownerName = (ownerChar && ownerChar.name) || 'Me';
    var userContact = null;
    var others = [];
    contacts.forEach(function (c) {
      if (c.isUser) userContact = c;
      else others.push(c);
    });

    var h = _pconSearchSvg();

    // ── 我的名片 ──
    h += '<div class="papp-mycard">' +
      '<div class="papp-mycard-avatar"><svg viewBox="0 0 24 24"><circle cx="12" cy="9" r="4"/><path d="M5 21c0-3.9 3.1-7 7-7s7 3.1 7 7"/></svg></div>' +
      '<div><div class="papp-mycard-name">' + _pconEscape(ownerName) + '</div><div class="papp-mycard-label">My Card</div></div>' +
      '</div>';

    // ── 置頂：角色眼中的「你」──
    if (userContact) {
      h += '<div class="papp-section" style="padding-top:12px">\u7F6E\u9802 \u00B7 You</div>';
      var uc = {
        id: userContact.id,
        name: userContact.nickname || userContact.name || _pconUserName(),
        displayName: userContact.nickname || userContact.name || _pconUserName(),
        nickname: '',
        relation: userContact.relation || '',
        phone: userContact.phone || '',
        note: userContact.note || ''
      };
      h += _pconRowHTML(uc);
    }

    // ── 依首字分組 ──
    var groups = {};
    others.forEach(function (c) {
      var key = String(c.name || c.displayName || '?').trim().charAt(0).toUpperCase();
      if (!key) key = '#';
      if (!groups[key]) groups[key] = [];
      groups[key].push(c);
    });

    Object.keys(groups).sort().forEach(function (letter) {
      h += '<div class="papp-section">' + _pconEscape(letter) + '</div>';
      groups[letter].sort(function (a, b) {
        return String(a.name || '').localeCompare(String(b.name || ''));
      }).forEach(function (c) {
        c.displayName = c.name;
        h += _pconRowHTML(c);
      });
    });

    return h;
  }

  window.pconToggle = function (id) {
    var el = document.getElementById('pcon-exp-' + id);
    if (!el) return;
    el.style.display = (el.style.display === 'none' || !el.style.display) ? 'block' : 'none';
  };

  function _pconInjectDiceBtn() {
    var hr = document.querySelector('#phoneAppPage .papp-header-right');
    if (!hr) return;
    hr.innerHTML =
      '<button class="pmsg-dice-btn" onclick="rollContactsData()" title="Generate Contacts">' +
        '<svg viewBox="0 0 20 20" width="20" height="20" stroke="#0a84ff" fill="none" ' +
        'stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' +
          '<rect x="2.5" y="2.5" width="15" height="15" rx="2.5"/>' +
          '<circle cx="7" cy="7" r="1.3" fill="#0a84ff" stroke="none"/>' +
          '<circle cx="10" cy="10" r="1.3" fill="#0a84ff" stroke="none"/>' +
          '<circle cx="13" cy="13" r="1.3" fill="#0a84ff" stroke="none"/>' +
        '</svg>' +
      '</button>';
  }

  function _pconRerender() {
    var ownerCharId = _pconOwnerCharId();
    var pageEl = document.getElementById('phoneAppPage');
    if (!pageEl) return;
    var bodyEl = pageEl.querySelector('.papp-body');
    if (!bodyEl) return;
    bodyEl.innerHTML = _pconBuildListHTML(ownerCharId);
    setTimeout(_pconInjectDiceBtn, 0);
  }

  // ══════════════════════════════════════════════
  //  Prompt
  // ══════════════════════════════════════════════
  function _pconBuildPrompt(ctx) {
    var userName = ctx.userName || 'User';
    return 'You are generating the CONTACTS app of a fictional phone owner.\n' +
      'The phone owner is "' + ctx.ownerName + '". The user is "' + userName + '".\n\n' +

      '=== PHONE OWNER ===\n' + ctx.ownerBlock + '\n' +

      (ctx.userBlock ? '=== USER ===\n' + ctx.userBlock + '\n' : '') +

      (ctx.worldBlock ? '=== WORLD SETTING ===\n' + ctx.worldBlock + '\n\n' : '') +

      (ctx.memoryBlock ? '=== MEMORY (long-term & recent) ===\n' + ctx.memoryBlock + '\n\n' : '') +

      (ctx.chatHistoryBlock ? ctx.chatHistoryBlock + '\n' : '') +

      '=== TASK ===\n' +
      'Generate 5-15 contacts that would exist in the owner\'s phone.\n\n' +

      'CRITICAL — GROUNDING:\n' +
      '  - Contacts MUST fit the owner\'s personality, background, world, and recent chat/memory.\n' +
      '  - Number of contacts depends on sociability: extroverted 10-15, ordinary 7-11, introverted 5-8.\n' +
      '  - If MEMORY or RECENT iMESSAGE mentions specific people, include them.\n' +
      '  - Each contact has a PRIVATE note the owner wrote (first person, honest, may be teasing).\n\n' +

      'ALSO include a special object "userContact" — how the owner saved the USER in their phone.\n' +
      '  - "nickname" : the name the owner uses for the user (affectionate, teasing, formal... fits personality)\n' +
      '  - "note"     : the owner\'s private note about the user (1-2 sentences, first person)\n\n' +

      'EACH CONTACT:\n' +
      '  - "name"     : full name (owner\'s native language)\n' +
      '  - "nickname" : optional, or ""\n' +
      '  - "relation" : e.g. 家人 / 朋友 / 同事 / 戀人 / 客戶 / 陌生人\n' + // i18n-ignore
      '  - "phone"    : plausible phone number\n' +
      '  - "note"     : private note about them (first person)\n' +
      '  - "lastInteraction" : 1 sentence about the last time they talked, or ""\n\n' +

      'LANGUAGE RULE:\n' +
      '  - Write in the owner\'s native language.\n' +
      '  - If native language is NOT Chinese: native text FIRST, Chinese translation\n' +
      '    in parentheses on the SAME line. Example: "田中さん (田中先生)"\n' + // i18n-ignore
      '  - If native language IS Chinese: pure Chinese, no translation.\n\n' +

      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "userContact": {\n' +
      '    "nickname": "笨蛋",\n' +
      '    "note": "嘴上嫌煩，其實每天等她訊息。 (嘴上嫌烦，其实每天等她消息。)"\n' +
      '  },\n' +
      '  "contacts": [\n' +
      '    {\n' +
      '      "name": "田中 優子 (田中优子)",\n' +
      '      "nickname": "母さん",\n' +
      '      "relation": "家人",\n' +
      '      "phone": "090-1234-5678",\n' +
      '      "note": "いつも心配性。 (总是爱操心。)",\n' +
      '      "lastInteraction": "先週、体調を心配してくれた。 (上周擔心我的身體。)"\n' +
      '    }\n' + +
      '  ]\n' +
      '}\n';
  }

  function _pconParseJSON(raw) {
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

  async function _pconGenerateAll(ownerCharId) {
    var ownerChar = _pconOwnerChar();
    if (!ownerChar) { console.warn('[rollContactsData] 無手機主人'); return null; }

    var api = state.apis && state.apis.find(function (a) { return a.id === state.activeApiId; });
    if (!api || !api.url) { showToast('Please configure API first'); return null; }

    var ctx = await phonePrefetchContext(ownerChar, { chatLimit: 30 });
    var prompt = _pconBuildPrompt(ctx);
    console.log('[rollContactsData] prompt 長度:', prompt.length,
      '| 記憶:', !!ctx.memoryBlock, '| 聊天:', !!ctx.chatHistoryBlock, '| 世界書:', !!ctx.worldBlock);

    var rawReply;
    try { rawReply = await sendChat(api, [{ role: 'user', content: prompt }]); }
    catch (e) { console.error('[rollContactsData] API error:', e); if (!apiErrorWasShown(e)) showToast('Error: ' + (e.message || String(e))); return null; }

    var obj = _pconParseJSON(rawReply);
    if (!obj || !Array.isArray(obj.contacts) || !obj.contacts.length) {
      console.warn('[rollContactsData] 無法解析 contacts');
      return null;
    }

    var now = Date.now();
    var out = [];

    // 先放「你」這個特殊聯絡人
    var uc = obj.userContact;
    if (uc && (uc.nickname || uc.note)) {
      out.push({
        id: 'contact_user_' + ownerCharId + '_' + now,
        ownerCharId: ownerCharId,
        type: 'contact',
        isUser: true,
        name: _pconUserName(),
        nickname: (uc.nickname != null) ? String(uc.nickname).trim() : '',
        relation: '',
        phone: '',
        note: (uc.note != null) ? String(uc.note).trim() : ''
      });
    }

    obj.contacts.forEach(function (c, i) {
      if (!c || !c.name) return;
      out.push({
        id: 'contact_' + ownerCharId + '_' + now + '_' + i + '_' + Math.random().toString(36).substr(2, 4),
        ownerCharId: ownerCharId,
        type: 'contact',
        isUser: false,
        name: String(c.name).trim(),
        nickname: (c.nickname != null) ? String(c.nickname).trim() : '',
        relation: (c.relation != null) ? String(c.relation).trim() : '',
        phone: (c.phone != null) ? String(c.phone).trim() : '',
        note: (c.note != null) ? String(c.note).trim() : '',
        lastInteraction: (c.lastInteraction != null) ? String(c.lastInteraction).trim() : ''
      });
    });

    console.log('[rollContactsData] 生成完成:', out.length, '位聯絡人（含 user:', !!uc, '）');
    return out;
  }

  // ══════════════════════════════════════════════
  //  詳情頁
  // ══════════════════════════════════════════════
  function _pconDetailHTML(c) {
    var h = '';
    h += PDetail.hero(c.id || c.name, c.relation || '');
    h += PDetail.meta([
      { label: 'Name', value: c.displayName || c.name || '' },
      { label: 'Nickname', value: c.nickname || '' },
      { label: 'Relation', value: c.relation || '' },
      { label: 'Phone', value: c.phone || '' }
    ]);
    if (c.note) h += PDetail.quote('\u89D2\u8272\u7684\u79C1\u4E0B\u5099\u8A3B', c.note);
    if (c.lastInteraction) h += PDetail.quote('\u6700\u8FD1\u4E00\u6B21\u4E92\u52D5', c.lastInteraction);
    if (!c.note && !c.lastInteraction) h += PDetail.hint('\u91CD\u65B0\u751F\u6210\u53EF\u7372\u5F97\u66F4\u591A\u7D30\u7BC0');
    return h;
  }

  window.openContactDetail = function (id) {
    var c = PDetail.byId(_pconGetContacts(PAU.ownerCharId()), id);
    if (!c) { showToast('Contact not found'); return; }
    PDetail.open({ appId: 'contacts', title: c.displayName || c.name, bodyHTML: _pconDetailHTML(c) });
  };

  window.rollContactsData = async function () {
    var ownerCharId = _pconOwnerCharId();
    if (ownerCharId === '__no_owner__') { showToast('No character selected'); return; }

    var bodyEl = document.querySelector('#phoneAppPage .papp-body');
    if (bodyEl) {
      bodyEl.innerHTML = '<div class="pmsg-loading"><div class="pmsg-loading-dots"><span></span><span></span><span></span></div><p style="font-size:14px">Generating contacts...</p></div>';
    }

    var before = (state.contactsData || []).length;
    state.contactsData = (state.contactsData || []).filter(function (c) { return c.ownerCharId !== ownerCharId; });
    console.log('[rollContactsData] 清空舊資料:', before, '\u2192', state.contactsData.length);

    var contacts = await _pconGenerateAll(ownerCharId);
    if (!contacts || !contacts.length) { showToast('Generation failed'); openPhoneApp('contacts'); return; }

    contacts.forEach(function (c) { state.contactsData.push(c); });
    saveState();
    openPhoneApp('contacts');
    showToast('Generated ' + contacts.length + ' contacts');
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.contacts = function (charName) {
      setTimeout(_pconInjectDiceBtn, 0);
      return _pconBuildListHTML(_pconOwnerCharId());
    };
  } else {
    console.warn('[phone-contacts.js] PHONE_APP_RENDERERS 未定義');
  }

  window.__pconTest = {
    buildListHTML: _pconBuildListHTML,
    buildPrompt: _pconBuildPrompt,
    generateAll: _pconGenerateAll,
    parseJSON: _pconParseJSON
  };

  console.log('[phone-contacts.js] loaded');
})();
