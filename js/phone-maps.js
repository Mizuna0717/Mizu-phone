// ==========================================================
//  PHONE MAPS APP
//  真資料版：骰子 + AI 生成（常去地點 / 附近地點，掛載人設與聊天記憶）
// ==========================================================

;(function () {
  'use strict';

  function _pmapGet(ownerCharId) {
    return PAU.list('mapsData', ownerCharId).filter(function (p) { return p.type === 'place'; });
  }

  function _pmapMapView() {
    return '<div class="papp-maps-view">' +
      '<svg viewBox="0 0 400 300" style="width:100%;height:100%">' +
        '<path d="M0 75h400M0 150h400M0 225h400" stroke="rgba(255,255,255,.04)" fill="none" stroke-width="16"/>' +
        '<path d="M100 0v300M200 0v300M300 0v300" stroke="rgba(255,255,255,.04)" fill="none" stroke-width="16"/>' +
        '<path d="M50 0L350 300" stroke="rgba(255,255,255,.05)" fill="none" stroke-width="12"/>' +
        '<rect x="30" y="20" width="50" height="35" rx="3" fill="rgba(255,255,255,.03)"/>' +
        '<rect x="120" y="85" width="60" height="45" rx="3" fill="rgba(255,255,255,.03)"/>' +
        '<rect x="220" y="30" width="65" height="30" rx="3" fill="rgba(255,255,255,.03)"/>' +
        '<rect x="310" y="90" width="55" height="40" rx="3" fill="rgba(255,255,255,.03)"/>' +
        '<rect x="40" y="160" width="45" height="50" rx="3" fill="rgba(255,255,255,.03)"/>' +
        '<rect x="250" y="170" width="50" height="35" rx="3" fill="rgba(255,255,255,.03)"/>' +
        '<rect x="130" y="200" width="55" height="40" rx="3" fill="rgba(255,255,255,.03)"/>' +
        '<rect x="320" y="210" width="45" height="55" rx="3" fill="rgba(255,255,255,.03)"/>' +
        '<g transform="translate(200,140)">' +
          '<circle r="12" fill="rgba(10,132,255,.2)" stroke="rgba(10,132,255,.4)" stroke-width="1"/>' +
          '<circle r="5" fill="rgba(10,132,255,.6)"/>' +
        '</g>' +
        '<g transform="translate(120,90)">' +
          '<path d="M0-12c-5 0-9 4-9 8.5C-9 1 0 8 0 8s9-7 9-11.5C9-8 5-12 0-12z" fill="rgba(255,69,58,.3)" stroke="rgba(255,69,58,.5)" stroke-width=".8"/>' +
          '<circle cy="-3" r="2.5" fill="rgba(255,69,58,.5)"/>' +
        '</g>' +
      '</svg>' +
      '<div class="papp-maps-compass"><svg viewBox="0 0 24 24"><path d="M12 2l1 4-1 1-1-1z" fill="rgba(255,69,58,.5)"/><path d="M12 22l-1-4 1-1 1 1z" fill="rgba(255,255,255,.2)"/><path d="M2 12l4 1 1-1-1-1z" fill="rgba(255,255,255,.2)"/><path d="M22 12l-4-1-1 1 1 1z" fill="rgba(255,255,255,.2)"/></svg></div>' +
      '<div class="papp-maps-locate"><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="3"/><path d="M10 2v4M10 14v4M2 10h4M14 10h4"/></svg></div>' +
      '</div>';
  }

  function _pmapActions() {
    var actions = [
      { icon: '<path d="M3 11l9-9 9 9M5 11v8a1 1 0 001 1h4v-5h4v5h4a1 1 0 001-1v-8"/>', label: 'Home' },
      { icon: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 10h16M10 4v16"/>', label: 'Work' },
      { icon: '<path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09A6.04 6.04 0 0116.5 3C19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54z"/>', label: 'Saved' },
      { icon: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>', label: 'Recent' }
    ];
    var h = '<div class="papp-maps-actions">';
    actions.forEach(function (a) {
      h += '<div class="papp-maps-action-item"><div class="papp-maps-action-icon"><svg viewBox="0 0 24 24">' +
        a.icon + '</svg></div><div class="papp-maps-action-label">' + a.label + '</div></div>';
    });
    h += '</div>';
    return h;
  }

  function _pmapRow(p) {
    return '<div class="papp-item" onclick="openMapPlaceDetail(\'' + PAU.escAttr(p.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent">' +
      '<div class="papp-maps-place-icon">' +
        '<svg viewBox="0 0 20 20"><path d="M10 2C7 2 5 4.5 5 7c0 4.2 5 10 5 10s5-5.8 5-10c0-2.5-2-5-5-5z"/><circle cx="10" cy="7" r="2"/></svg>' +
      '</div>' +
      '<div class="papp-item-content">' +
        '<div class="papp-item-top"><span class="papp-item-name">' + PAU.esc(p.name) + '</span>' +
        '<span class="papp-item-time">' + PAU.esc(p.distanceKm || 0) + ' km</span></div>' +
        '<div class="papp-item-sub">' + PAU.esc(p.category || '') + '</div>' +
        (p.note ? '<div style="font-size:12px;color:rgba(255,255,255,.25);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + PAU.esc(p.note) + '</div>' : '') +
      '</div>' +
      '<span class="papp-item-chevron">&gt;</span>' +
      '</div>';
  }

  function _pmapBuildListHTML(ownerCharId) {
    var places = _pmapGet(ownerCharId);
    if (!places.length) {
      return PAU.emptyHTML(
        '<path d="M24 4C18 4 13 9 13 15c0 9 11 21 11 21s11-12 11-21c0-6-5-11-11-11z"/><circle cx="24" cy="15" r="4"/>',
        'No places yet',
        'Tap the dice icon to generate'
      );
    }

    var pinned = places.filter(function (p) { return p.pinned; });
    var others = places.filter(function (p) { return !p.pinned; });

    var h = '<div class="papp-search"><svg viewBox="0 0 20 20"><circle cx="9" cy="9" r="5"/><path d="M13 13l4 4"/></svg><span>Search places</span></div>';
    h += _pmapMapView();
    h += _pmapActions();

    if (pinned.length) {
      h += '<div class="papp-section">Saved</div>';
      pinned.forEach(function (p) { h += _pmapRow(p); });
    }
    h += '<div class="papp-section">Nearby</div>';
    if (!others.length) {
      h += '<div style="padding:12px 16px;color:rgba(255,255,255,.25);font-size:13px">Nothing nearby yet</div>';
    } else {
      others.forEach(function (p) { h += _pmapRow(p); });
    }
    return h;
  }

  function _pmapBuildPrompt(ctx) {
    return PAU.ctxPrompt('You are generating the MAPS app of a fictional phone owner.', ctx) +
      '=== TASK ===\n' +
      'Generate 6-12 places the owner knows: saved places + nearby places.\n\n' +
      'GROUNDING:\n' +
      '  - HOME and WORK must come from the owner\'s persona / WORLD SETTING.\n' +
      '  - Include places mentioned in MEMORY or RECENT iMESSAGE\n' +
      '    (cafés, parks, stations, the user\'s city, places they met).\n' +
      '  - Place names and culture must fit the owner\'s world.\n\n' +
      'EACH PLACE:\n' +
      '  - "name"       : place name (owner\'s native language)\n' +
      '  - "category"   : Home | Work | Cafe | Park | Library | Transport | Grocery | Gym | School | Hospital | Other\n' +
      '  - "distanceKm" : number (0.1 ~ 20)\n' +
      '  - "address"    : street address (native language) or ""\n' +
      '  - "whySaved"   : 1 private sentence — why this place matters to them\n' +
      '  - "visits"     : integer (how many times they went)\n' +
      '  - "note"       : 1 private sentence, or ""\n' +
      '  - "pinned"     : true for Home and Work only\n\n' +
      PAU.langRule() + '\n' +
      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "places": [\n' +
      '    { "name": "自宅 (家)", "category": "Home", "distanceKm": 0, "address": "東京都…", "whySaved": "…", "visits": 42, "note": "...", "pinned": true }\n' +
      '  ]\n' +
      '}\n';
  }

  function _pmapNormalize(obj, ownerCharId) {
    var out = [];
    (Array.isArray(obj.places) ? obj.places : []).forEach(function (p, i) {
      if (!p || !p.name) return;
      var dist = parseFloat(p.distanceKm);
      if (!isFinite(dist) || dist < 0) dist = Math.round(Math.random() * 50) / 10;
      out.push({
        id: 'place_' + ownerCharId + '_' + Date.now() + '_' + i,
        ownerCharId: ownerCharId,
        type: 'place',
        name: String(p.name).trim(),
        category: (p.category != null) ? String(p.category).trim() : '',
        distanceKm: Math.round(dist * 10) / 10,
        address: (p.address != null) ? String(p.address).trim() : '',
        whySaved: (p.whySaved != null) ? String(p.whySaved).trim() : '',
        visits: Math.max(0, parseInt(p.visits, 10) || 0),
        note: (p.note != null) ? String(p.note).trim() : '',
        pinned: !!p.pinned
      });
    });
    return out;
  }

  // ══════════════════════════════════════════════
  //  詳情頁
  // ══════════════════════════════════════════════
  function _pmapDetailHTML(p) {
    var h = '';
    h += PDetail.hero(p.id || p.name, p.name);
    h += PDetail.meta([
      { label: 'Category', value: p.category || '' },
      { label: 'Distance', value: (p.distanceKm || 0) + ' km' },
      { label: 'Address', value: p.address || '' },
      { label: 'Visits', value: p.visits ? p.visits + ' times' : '' }
    ]);
    if (p.note) h += PDetail.text('Note', p.note);
    if (p.whySaved) h += PDetail.quote('\u70BA\u4EC0\u9EBC\u6536\u85CF\u9019\u88E1', p.whySaved);
    if (!p.note && !p.whySaved) h += PDetail.hint('\u91CD\u65B0\u751F\u6210\u53EF\u7372\u5F97\u66F4\u591A\u7D30\u7BC0');
    return h;
  }

  window.openMapPlaceDetail = function (id) {
    var p = PDetail.byId(_pmapGet(PAU.ownerCharId()), id);
    if (!p) { showToast('Place not found'); return; }
    PDetail.open({ appId: 'maps', title: p.name, bodyHTML: _pmapDetailHTML(p) });
  };

  window.rollMapsData = function () {
    return PAU.generate({
      appId: 'maps', stateKey: 'mapsData',
      makePrompt: _pmapBuildPrompt, normalize: _pmapNormalize,
      loadingText: 'Locating places...', chatLimit: 30
    });
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.maps = function () {
      PAU.injectDice('rollMapsData');
      return _pmapBuildListHTML(PAU.ownerCharId());
    };
  }

  window.__pmapTest = { buildListHTML: _pmapBuildListHTML, buildPrompt: _pmapBuildPrompt, normalize: _pmapNormalize };
  console.log('[phone-maps.js] loaded');
})();
