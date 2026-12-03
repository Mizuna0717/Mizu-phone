// ==========================================================
//  PHONE RECORDER APP
//  真資料版：骰子 + AI 生成（語音備忘 + 逐字稿 + 私人心聲）
// ==========================================================

;(function () {
  'use strict';

  function _prGet(ownerCharId) {
    return PAU.list('recorderData', ownerCharId).filter(function (x) { return x.type === 'recording'; })
      .sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
  }

  var _prWave = '<svg viewBox="0 0 200 40" style="width:100%;height:40px">' +
    '<path d="M10 20h5M20 14v12M28 10v20M36 14v12M44 8v24M52 12v16M60 16v8M68 10v20M76 14v12M84 18v4M92 12v16M100 8v24M108 14v12M116 16v8M124 10v20M132 14v12M140 18v4M148 12v16M156 14v12M164 16v8M172 18v4M180 16v8M188 18v4" stroke="rgba(255,255,255,.08)" fill="none" stroke-width="2" stroke-linecap="round"/>' +
    '</svg>';

  function _prBuildListHTML(ownerCharId) {
    var list = _prGet(ownerCharId);
    if (!list.length) {
      return PAU.emptyHTML(
        '<rect x="17" y="4" width="14" height="22" rx="7"/><path d="M12 22a12 12 0 0024 0M24 34v8"/>',
        'No recordings yet',
        'Tap the dice icon to generate'
      );
    }

    var h = '<div class="papp-recorder-hero">' +
      '<div class="papp-recorder-btn"><div class="papp-recorder-btn-inner"></div></div>' +
      '<div style="font-size:13px;color:rgba(255,255,255,.3);margin-top:12px">Tap to record</div>' +
      '<div class="papp-recorder-wave">' + _prWave + '</div>' +
      '</div>';

    h += '<div class="papp-section">All Recordings</div>';
    list.forEach(function (r) {
      h += '<div class="papp-item" data-rec-id="' + PAU.escAttr(r.id) + '" onclick="openRecorderDetail(\'' + PAU.escAttr(r.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent">' +
        '<svg viewBox="0 0 40 20" style="width:40px;height:20px;flex-shrink:0"><path d="M2 10h3M7 6v8M11 4v12M15 7v6M19 3v14M23 6v8M27 8v2M31 5v10M35 7v6M38 9v2" stroke="rgba(255,255,255,.15)" fill="none" stroke-width="1.5" stroke-linecap="round"/></svg>' +
        '<div class="papp-item-content">' +
          '<div class="papp-item-top"><span class="papp-item-name">' + PAU.esc(r.name) + '</span>' +
          '<span class="papp-item-time">' + PAU.esc(PAU.shortDate(r.timestamp)) + '</span></div>' +
          '<div class="papp-item-sub">' + PAU.fmtDuration(r.durationSec) + '  --  ' + PAU.esc(r.sizeLabel || '') + '</div>' +
          (r.transcript ? '<div style="font-size:12px;color:rgba(255,255,255,.25);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">\u201C' + PAU.esc(r.transcript) + '\u201D</div>' : '') +
        '</div><span class="papp-item-chevron">&gt;</span></div>';
    });
    return h;
  }

  function _prBuildPrompt(ctx) {
    return PAU.ctxPrompt('You are generating the VOICE MEMO app of a fictional phone owner.', ctx) +
      '=== TASK ===\n' +
      'Generate 5-8 voice recordings.\n\n' +
      'GROUNDING:\n' +
      '  - Recording topics MUST fit the owner\'s life, work/study, and recent chat/memory.\n' +
      '  - Some can be private late-night voice notes about the user (in first person).\n\n' +
      'EACH RECORDING:\n' +
      '  - "name"       : recording name (owner\'s native language)\n' +
      '  - "duration"   : "mm:ss" (e.g. "01:23")\n' +
      '  - "sizeMB"     : number\n' +
      '  - "transcript" : FULL transcript, 3-8 sentences, spoken style, may hesitate or self-correct (first person)\n' +
      '  - "intent"     : WHY they recorded this, first person, 1-2 sentences\n' +
      '  - "mood"       : happy | calm | tired | sad | angry | nostalgic\n' +
      '  - "location"   : where they recorded (e.g. "房間"), or ""\n' + // i18n-ignore
      '  - "thoughts"   : 1 private sentence after recording\n' +
      '  - "daysAgo"    : 0 ~ 60\n\n' +
      PAU.langRule() + '\n' +
      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "recordings": [\n' +
      '    { "name": "給你的語音", "duration": "01:23", "sizeMB": 1.2, "transcript": "喂……你睡了嗎。今天那件事，我其實……算了，先錄著。", "intent": "有些話當面說不出口，先錄下來。", "mood": "nostalgic", "location": "房間", "thoughts": "錄完還是不敢發。", "daysAgo": 0 }\n' +
      '  ]\n' +
      '}\n';
  }

  function _prNormalize(obj, ownerCharId) {
    var now = Date.now();
    var DAY = 86400000;
    var out = [];
    (Array.isArray(obj.recordings) ? obj.recordings : []).forEach(function (r, i) {
      if (!r || !r.name) return;
      var daysAgo = parseFloat(r.daysAgo);
      if (!isFinite(daysAgo) || daysAgo < 0) daysAgo = Math.random() * 14;
      var dur = PAU.parseDuration(r.duration);
      var sizeMB = parseFloat(r.sizeMB);
      if (!isFinite(sizeMB) || sizeMB < 0) sizeMB = Math.round(dur / 60 * 10) / 10;
      var sizeLabel = sizeMB >= 1 ? (Math.round(sizeMB * 10) / 10) + ' MB' : Math.round(sizeMB * 1024) + ' KB';
      out.push({
        id: 'rec_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'recording',
        name: String(r.name).trim(),
        durationSec: dur,
        sizeMB: Math.round(sizeMB * 10) / 10,
        sizeLabel: sizeLabel,
        transcript: (r.transcript != null) ? String(r.transcript).trim() : '',
        intent: (r.intent != null) ? String(r.intent).trim() : '',
        mood: (r.mood != null) ? String(r.mood).trim() : '',
        location: (r.location != null) ? String(r.location).trim() : '',
        thoughts: (r.thoughts != null) ? String(r.thoughts).trim() : '',
        timestamp: now - daysAgo * DAY
      });
    });
    return out;
  }

  // ══════════════════════════════════════════════
  //  詳情頁
  // ══════════════════════════════════════════════
  function _prDetailHTML(r) {
    var h = '';
    h += PDetail.hero(r.id || r.name, PAU.fmtDuration(r.durationSec));
    h += PDetail.meta([
      { label: 'Date', value: PDetail.fmtDate(r.timestamp, true) },
      { label: 'Duration', value: PAU.fmtDuration(r.durationSec) },
      { label: 'Size', value: r.sizeLabel || '' },
      { label: 'Location', value: r.location || '' }
    ]);
    if (r.mood) h += PDetail.chips([r.mood]);
    h += PDetail.section('Transcript');
    h += PDetail.text('', r.transcript || '\uFF08\u7121\u9010\u5B57\u7A3F\uFF09');
    if (r.intent) h += PDetail.quote('\u70BA\u4EC0\u9EBC\u9304\u9019\u6BB5', r.intent);
    if (r.thoughts) h += PDetail.quote('\u9304\u5B8C\u5F8C\u7684\u5FC3\u8072', r.thoughts);
    if (!r.intent && !r.thoughts) h += PDetail.hint('\u91CD\u65B0\u751F\u6210\u53EF\u7372\u5F97\u9010\u5B57\u7A3F\u52D5\u6A5F\u8207\u5FC3\u8072');
    return h;
  }

  window.openRecorderDetail = function (id) {
    var r = PDetail.byId(_prGet(PAU.ownerCharId()), id);
    if (!r) { showToast('Recording not found'); return; }
    PDetail.open({ appId: 'recorder', title: r.name, bodyHTML: _prDetailHTML(r) });
  };

  window.rollRecorderData = function () {
    return PAU.generate({
      appId: 'recorder', stateKey: 'recorderData',
      makePrompt: _prBuildPrompt, normalize: _prNormalize,
      loadingText: 'Recording...', chatLimit: 30
    });
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.recorder = function () {
      PAU.injectDice('rollRecorderData');
      return _prBuildListHTML(PAU.ownerCharId());
    };
  }

  window.__prTest = { buildListHTML: _prBuildListHTML, buildPrompt: _prBuildPrompt, normalize: _prNormalize };
  console.log('[phone-recorder.js] loaded');
})();
