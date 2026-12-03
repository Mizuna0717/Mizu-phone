// ========== game-catalog.js ==========
// Game Hub 目錄：新增一款遊戲 = 把 HTML 放進 games/，然後在下面加一筆。
// 依賴：無（純資料 + 小工具函式）
//
// 欄位說明：
//   id            唯一 id（也用於 state.gameHub 的 key）
//   file          遊戲 HTML 路徑（單檔、自包含）
//   titleKey      標題 i18n key
//   descKey       說明 i18n key
//   icon          卡片 icon（<svg> 內部 markup，viewBox 固定 0 0 32 32）
//   tags          分類（對應 gameTag* i18n key，見 tagKeys）
//   requiresApi   沒有可用 API 時是否禁止開始
//   permissions   需要額外能力：'artifacts'（可存大型成品到 IDB）
//   options       遊戲自己的設定，面板會自動渲染
//   i18nKeys      JS 內動態使用的 i18n key（HTML 的 data-i18n 會自動抽取，不用列）

var GAME_CATALOG = [
  {
    id: 'couple-quiz',
    file: 'games/couple-quiz.html',
    titleKey: 'gameQuizTitle',
    descKey: 'gameQuizSubtitle',
    icon: '<path d="M16 27S5 20.5 5 12.5A6.5 6.5 0 0 1 16 7a6.5 6.5 0 0 1 11 5.5C27 20.5 16 27 16 27z"/><path d="M12.5 13.5a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1-1.5 2.1"/><circle cx="16" cy="21.2" r="0.6" fill="currentColor" stroke="none"/>',
    tags: ['couple'],
    tagKeys: ['gameTagCouple'],
    requiresApi: true,
    permissions: [],
    options: [
      { key: 'questionCount', type: 'number', min: 1, max: 50, step: 1, default: 10, labelKey: 'gameQuizCount' },
      {
        key: 'bank', type: 'select', default: 'preset1', labelKey: 'gameQuizBank',
        choices: [
          { value: 'preset1', labelKey: 'gameQuizBankPreset' },
          { value: 'preset2', labelKey: 'gameQuizBankCustom' },
          { value: 'preset3', labelKey: 'gameQuizBankAI' }
        ]
      }
    ],
    i18nKeys: [
      'gameQuizStyleGenerate', 'gameQuizGenerating', 'gameQuizFailed', 'gameQuizSaved',
      'gameQuizNotSaved', 'gameQuizGenerate', 'gameQuizRegenerate', 'gameQuizGenerateEmpty',
      'gameQuizHistory', 'gameQuizHistoryEmpty', 'gameQuizTutorial', 'gameQuizStart',
      'gameQuizProgress', 'gameQuizAnswerPh', 'gameQuizSubmit', 'gameQuizPartnerAnswer',
      'gameQuizPartnerEval', 'gameQuizWaiting', 'gameQuizReplace', 'gameQuizNext',
      'gameQuizFinish', 'gameQuizSummary', 'gameQuizRestart', 'gameQuizBackToSetup',
      'gameQuizScoreCompat', 'gameQuizScoreChemistry', 'gameQuizScoreSweet',
      'gameQuizSubmitFirst', 'gameQuizEmptyBank', 'gameQuizUseConfig', 'gameQuizViewDetail',
      'gameQuizCollapse', 'gameQuizDeleteRecord', 'gameQuizSource', 'gameQuizManual',
      'gameQuizNoContext', 'gameQuizSummaryLoading', 'gameQuizTutorialStep1',
      'gameQuizTutorialStep2', 'gameQuizTutorialStep3', 'gameQuizHistoryHint',
      'gameQuizBank', 'gameQuizBankPreset', 'gameQuizBankCustom', 'gameQuizBankAI',
      'gameQuizBankPresetHint', 'gameQuizBankCustomHint', 'gameQuizUpload', 'gameQuizSave',
      'gameQuizDirectionPh', 'gameQuizStyle', 'gameQuizStylePh', 'gameQuizCount',
      'gameQuizMyName', 'gameQuizPartnerName', 'gameQuizMyPersona', 'gameQuizPartnerPersona',
      'gameRuntimeNoAPI', 'gameRuntimeBusy', 'gameRuntimeFailed', 'gameSaved',
      'gameConfirm', 'gameCancel', 'gameClose', 'gameDeleteConfirm', 'gameNoResults',
      'cancel', 'save', 'delete', 'done', 'character'
    ]
  },
  {
    id: 'html-studio',
    file: 'games/html-studio.html',
    titleKey: 'gameStudioTitle',
    descKey: 'gameStudioDesc',
    icon: '<path d="M12 8l-6 8 6 8"/><path d="M20 8l6 8-6 8"/><path d="M19 6l-6 20"/>',
    tags: ['tool'],
    tagKeys: ['gameTagTool'],
    requiresApi: true,
    permissions: ['artifacts'],
    options: [],
    i18nKeys: [
      'gameStudioGenerating', 'gameStudioGenerate', 'gameStudioInstruction',
      'gameStudioFailed', 'gameStudioChars', 'gameStudioSaved', 'gameStudioSaveFailed',
      'gameStudioHistoryEmpty', 'gameStudioDelete', 'gameStudioDeleteConfirm',
      'gameStudioLoad', 'gameStudioCopied', 'gameStudioApplyDone', 'gameStudioItems',
      'gameStudioExpand', 'gameStudioShrink', 'gameRuntimeNoAPI', 'gameCancel',
      'gameSaved', 'delete'
    ]
  }
];

var GAME_CATALOG_BY_ID = {};
GAME_CATALOG.forEach(function (g) { GAME_CATALOG_BY_ID[g.id] = g; });

function getGameById(id) {
  if (!id) return null;
  return GAME_CATALOG_BY_ID[id] || null;
}

function getGameList() {
  return GAME_CATALOG.slice();
}

function getGameTags() {
  var seen = {};
  var out = [];
  GAME_CATALOG.forEach(function (g) {
    (g.tags || []).forEach(function (t) {
      if (!seen[t]) { seen[t] = true; out.push(t); }
    });
  });
  return out;
}

// 依 catalog 定義產生預設 options（只保留合法值）
function getDefaultGameOptions(game) {
  var out = {};
  if (!game || !Array.isArray(game.options)) return out;
  game.options.forEach(function (o) {
    if (!o || !o.key) return;
    out[o.key] = o.default;
  });
  return out;
}

function sanitizeGameOptions(game, options) {
  var out = getDefaultGameOptions(game);
  if (!game || !options || typeof options !== 'object') return out;
  (game.options || []).forEach(function (o) {
    if (!o || !o.key) return;
    var v = options[o.key];
    if (o.type === 'number') {
      v = parseInt(v, 10);
      if (!isFinite(v)) v = o.default;
      if (o.min != null) v = Math.max(o.min, v);
      if (o.max != null) v = Math.min(o.max, v);
      out[o.key] = v;
    } else if (o.type === 'select') {
      var ok = false;
      (o.choices || []).forEach(function (c) { if (c.value === v) ok = true; });
      out[o.key] = ok ? v : o.default;
    } else {
      out[o.key] = (v == null ? o.default : String(v).slice(0, 500));
    }
  });
  return out;
}

function gameHasPermission(game, perm) {
  return !!(game && Array.isArray(game.permissions) && game.permissions.indexOf(perm) >= 0);
}

window.GAME_CATALOG = GAME_CATALOG;
window.getGameById = getGameById;
window.getGameList = getGameList;
window.getGameTags = getGameTags;
window.getDefaultGameOptions = getDefaultGameOptions;
window.sanitizeGameOptions = sanitizeGameOptions;
window.gameHasPermission = gameHasPermission;

console.log('[game-catalog.js] loaded |', GAME_CATALOG.length, 'game(s)');
