// ==========================================================
//  PHONE FILES APP
//  真資料版：骰子 + AI 生成（檔案 / 資料夾，貼合角色生活）
// ==========================================================

;(function () {
  'use strict';

  var _pflLocations = [
    { name: 'On My Phone', icon: 'phone' },
    { name: 'Downloads', icon: 'download' },
    { name: 'Cloud Drive', icon: 'cloud' },
    { name: 'Recently Deleted', icon: 'trash' }
  ];
  var _pflLocIcons = {
    phone: '<rect x="6" y="2" width="8" height="16" rx="2"/><path d="M9 15h2"/>',
    download: '<path d="M10 3v11M6 10l4 4 4-4"/><path d="M4 14v3h12v-3"/>',
    cloud: '<path d="M6 16a4 4 0 01-.5-7.97A5 5 0 0115 7a4 4 0 01.5 7.97"/><path d="M6 16h9"/>',
    trash: '<path d="M5 6h10l-1 11H6z"/><path d="M3 6h14M8 3h4"/>'
  };
  var _pflTypeIcons = {
    pdf: '<rect x="4" y="2" width="12" height="16" rx="2"/><path d="M8 8h4M8 11h4M8 14h2"/>',
    img: '<rect x="3" y="4" width="14" height="12" rx="2"/><path d="M3 13l4-3 2 2 3-3 5 4"/><circle cx="13" cy="7" r="1.5"/>',
    txt: '<rect x="4" y="2" width="12" height="16" rx="2"/><path d="M7 6h6M7 9h6M7 12h3"/>',
    doc: '<path d="M4 4h8l4 4v10a1 1 0 01-1 1H5a1 1 0 01-1-1V4z"/><path d="M12 4v4h4"/>',
    aud: '<rect x="7" y="3" width="6" height="8" rx="3"/><path d="M5 10a5 5 0 0010 0M10 15v3"/>'
  };

  function _pflGet(ownerCharId) {
    return PAU.list('filesData', ownerCharId).filter(function (x) { return x.type === 'file'; })
      .sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
  }

  function _pflBuildListHTML(ownerCharId) {
    var files = _pflGet(ownerCharId);
    if (!files.length) {
      return PAU.emptyHTML(
        '<path d="M8 8h12l2 4v14H6V12z"/><path d="M8 8V4h8l4 4"/>',
        'No files yet',
        'Tap the dice icon to generate'
      );
    }

    var counts = {};
    files.forEach(function (f) { counts[f.folder] = (counts[f.folder] || 0) + 1; });

    var h = '<div class="papp-search"><svg viewBox="0 0 20 20"><circle cx="9" cy="9" r="5"/><path d="M13 13l4 4"/></svg><span>Search</span></div>';
    h += '<div class="papp-section" style="padding-top:4px">Locations</div>';
    _pflLocations.forEach(function (loc) {
      h += '<div class="papp-item">' +
        '<div class="papp-files-loc-icon"><svg viewBox="0 0 20 20">' + _pflLocIcons[loc.icon] + '</svg></div>' +
        '<div class="papp-item-content"><div class="papp-item-name">' + PAU.esc(loc.name) + '</div></div>' +
        '<span style="font-size:13px;color:rgba(255,255,255,.2);margin-right:4px">' + (counts[loc.name] || 0) + '</span>' +
        '<span class="papp-item-chevron">&gt;</span></div>';
    });

    h += '<div class="papp-section">Recent</div>';
    files.forEach(function (f) {
      var icon = _pflTypeIcons[f.fileType] || _pflTypeIcons.txt;
      h += '<div class="papp-item" onclick="openFileDetail(\'' + PAU.escAttr(f.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent">' +
        '<div class="papp-files-type-icon"><svg viewBox="0 0 20 20">' + icon + '</svg></div>' +
        '<div class="papp-item-content">' +
          '<div class="papp-item-top"><span class="papp-item-name">' + PAU.esc(f.name) + '</span>' +
          '<span class="papp-item-time">' + PAU.esc(PAU.shortDate(f.timestamp)) + '</span></div>' +
          '<div class="papp-item-sub">' + PAU.esc(f.sizeLabel || '') + '</div>' +
        '</div><span class="papp-item-chevron">&gt;</span></div>';
    });
    return h;
  }

  function _pflBuildPrompt(ctx) {
    return PAU.ctxPrompt('You are generating the FILES app of a fictional phone owner.', ctx) +
      '=== TASK ===\n' +
      'Generate 8-15 files stored on the owner\'s phone.\n\n' +
      'GROUNDING:\n' +
      '  - File names MUST fit the owner\'s work/study/life and world.\n' +
      '  - If MEMORY or RECENT iMESSAGE mentions a document, photo, or recording,\n' +
      '    include a matching file.\n\n' +
      'EACH FILE:\n' +
      '  - "name"     : file name with extension\n' +
      '  - "fileType" : pdf | img | txt | doc | aud\n' +
      '  - "sizeMB"   : number\n' +
      '  - "folder"   : On My Phone | Downloads | Cloud Drive | Recently Deleted\n' +
      '  - "preview"  : 1-2 sentences describing the file content\n' +
      '  - "note"     : 1 private sentence about it, or ""\n' +
      '  - "daysAgo"  : 0 ~ 120\n\n' +
      PAU.langRule() + '\n' +
      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "files": [ { "name": "Project_final.pdf", "fileType": "pdf", "sizeMB": 2.4, "folder": "Downloads", "preview": "…", "note": "…", "daysAgo": 1 } ]\n' +
      '}\n';
  }

  function _pflNormalize(obj, ownerCharId) {
    var now = Date.now();
    var DAY = 86400000;
    var out = [];
    (Array.isArray(obj.files) ? obj.files : []).forEach(function (f, i) {
      if (!f || !f.name) return;
      var daysAgo = parseFloat(f.daysAgo);
      if (!isFinite(daysAgo) || daysAgo < 0) daysAgo = Math.random() * 30;
      if (daysAgo > 400) daysAgo = 400;
      var sizeMB = parseFloat(f.sizeMB);
      if (!isFinite(sizeMB) || sizeMB < 0) sizeMB = Math.random() * 10;
      var sizeLabel = sizeMB >= 1 ? (Math.round(sizeMB * 10) / 10) + ' MB' : Math.round(sizeMB * 1024) + ' KB';
      var type = String(f.fileType || '').toLowerCase();
      if (['pdf', 'img', 'txt', 'doc', 'aud'].indexOf(type) < 0) type = 'txt';
      var folder = String(f.folder || 'On My Phone').trim();
      if (['On My Phone', 'Downloads', 'Cloud Drive', 'Recently Deleted'].indexOf(folder) < 0) folder = 'On My Phone';
      out.push({
        id: 'file_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'file',
        name: String(f.name).trim(),
        fileType: type,
        sizeMB: Math.round(sizeMB * 10) / 10,
        sizeLabel: sizeLabel,
        folder: folder,
        preview: (f.preview != null) ? String(f.preview).trim() : '',
        note: (f.note != null) ? String(f.note).trim() : '',
        timestamp: now - daysAgo * DAY
      });
    });
    return out;
  }

  // ══════════════════════════════════════════════
  //  詳情頁
  // ══════════════════════════════════════════════
  function _pflDetailHTML(f) {
    var h = '';
    h += PDetail.hero(f.id || f.name, f.fileType ? f.fileType.toUpperCase() : '');
    h += PDetail.meta([
      { label: 'Type', value: f.fileType || '' },
      { label: 'Size', value: f.sizeLabel || '' },
      { label: 'Folder', value: f.folder || '' },
      { label: 'Modified', value: PDetail.fmtDate(f.timestamp, true) }
    ]);
    if (f.preview) h += PDetail.text('\u5167\u5BB9\u6458\u8981', f.preview);
    if (f.note) h += PDetail.quote('\u5099\u8A3B', f.note);
    if (!f.preview && !f.note) h += PDetail.hint('\u91CD\u65B0\u751F\u6210\u53EF\u7372\u5F97\u5167\u5BB9\u6458\u8981');
    return h;
  }

  window.openFileDetail = function (id) {
    var f = PDetail.byId(_pflGet(PAU.ownerCharId()), id);
    if (!f) { showToast('File not found'); return; }
    PDetail.open({ appId: 'files', title: f.name, bodyHTML: _pflDetailHTML(f) });
  };

  window.rollFilesData = function () {
    return PAU.generate({
      appId: 'files', stateKey: 'filesData',
      makePrompt: _pflBuildPrompt, normalize: _pflNormalize,
      loadingText: 'Scanning files...', chatLimit: 30
    });
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.files = function () {
      PAU.injectDice('rollFilesData');
      return _pflBuildListHTML(PAU.ownerCharId());
    };
  }

  window.__pflTest = { buildListHTML: _pflBuildListHTML, buildPrompt: _pflBuildPrompt, normalize: _pflNormalize };
  console.log('[phone-files.js] loaded');
})();
