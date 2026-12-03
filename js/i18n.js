// ========== 04-i18n.js ==========
// 依賴：01-config.js (LANG), 02-state.js (state)
//
// 全站 UI 文案的唯一入口：
//   T(key)            → 取字串（缺 zh 回退 en，再回退 key）
//   Tf(key, vars)     → 插值，例：Tf('ao3Page', { page: 3 })
//   Tp(key, n, vars)  → 複數，自動選 key_one / key_other
//   fmtDate / fmtTime / fmtDateTime / fmtRelative / fmtNumber / joinList
//   registerLangHook(fn) → 註冊語言切換時的重繪 hook
// ==========================================================

function _i18nLang() {
  try { return (typeof state !== 'undefined' && state && state.lang) || 'en'; }
  catch (e) { return 'en'; }
}

function T(k) {
  if (k == null) return '';
  var lang = _i18nLang();
  var dict = (typeof LANG !== 'undefined' && LANG) ? LANG : null;
  if (!dict) return String(k);
  var v = dict[lang] && dict[lang][k];
  if (v != null) return v;
  v = dict.en && dict.en[k];
  if (v != null) return v;
  if (typeof window !== 'undefined' && window.__I18N_DEBUG) {
    try { console.warn('[i18n] missing key:', k); } catch (e) {}
  }
  return String(k);
}

// 插值：{name} → vars.name
function Tf(k, vars) {
  var s = T(k);
  if (!vars) return s;
  return String(s).replace(/\{(\w+)\}/g, function (_, name) {
    return vars[name] != null ? String(vars[name]) : '{' + name + '}';
  });
}

// 複數：en 用 key_one / key_other；zh 兩個都給同一句
function Tp(k, n, vars) {
  var suffix = Number(n) === 1 ? '_one' : '_other';
  var key = k;
  try {
    if (typeof LANG !== 'undefined' && LANG && LANG.en && (k + suffix) in LANG.en) key = k + suffix;
  } catch (e) {}
  var data = {};
  data.n = n;
  if (vars) for (var x in vars) if (Object.prototype.hasOwnProperty.call(vars, x)) data[x] = vars[x];
  return Tf(key, data);
}

function locale() {
  return _i18nLang() === 'zh' ? 'zh-CN' : 'en-US';
}

function _toDate(ts) {
  if (ts == null || ts === '') return null;
  var d = (ts instanceof Date) ? ts : new Date(ts);
  return isNaN(d.getTime()) ? null : d;
}

function fmtDate(ts, opts) {
  var d = _toDate(ts);
  if (!d) return '';
  var o = opts || { month: 'short', day: 'numeric' };
  try { return new Intl.DateTimeFormat(locale(), o).format(d); }
  catch (e) { return d.toLocaleDateString(); }
}

function fmtTime(ts, opts) {
  var d = _toDate(ts);
  if (!d) return '';
  var o = opts || { hour: '2-digit', minute: '2-digit' };
  try { return new Intl.DateTimeFormat(locale(), o).format(d); }
  catch (e) { return d.toTimeString().slice(0, 5); }
}

function fmtDateTime(ts, opts) {
  var d = _toDate(ts);
  if (!d) return '';
  var o = opts || { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' };
  try { return new Intl.DateTimeFormat(locale(), o).format(d); }
  catch (e) { return fmtDate(d) + ' ' + fmtTime(d); }
}

function fmtRelative(ts) {
  var d = _toDate(ts);
  if (!d) return '';
  var diff = d.getTime() - Date.now();
  var abs = Math.abs(diff);
  var units = [
    ['year', 31536000000],
    ['month', 2592000000],
    ['day', 86400000],
    ['hour', 3600000],
    ['minute', 60000],
    ['second', 1000]
  ];
  try {
    var rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
    for (var i = 0; i < units.length; i++) {
      var u = units[i];
      if (abs >= u[1] || u[0] === 'second') {
        return rtf.format(Math.round(diff / u[1]), u[0]);
      }
    }
    return rtf.format(0, 'second');
  } catch (e) {
    return fmtDate(d);
  }
}

function fmtNumber(n, opts) {
  try { return new Intl.NumberFormat(locale(), opts || {}).format(Number(n) || 0); }
  catch (e) { return String(n); }
}

function joinList(items) {
  var arr = (items || []).filter(function (x) { return x != null && x !== ''; }).map(String);
  if (!arr.length) return '';
  try { return new Intl.ListFormat(locale(), { style: 'long', type: 'conjunction' }).format(arr); }
  catch (e) { return arr.join(locale() === 'zh-CN' ? '、' : ', '); }
}

// ── 語言切換重繪 hook ──
var _langHooks = [];

function registerLangHook(fn) {
  if (typeof fn === 'function' && _langHooks.indexOf(fn) < 0) _langHooks.push(fn);
}

function runLangHooks(screenId) {
  var lang = _i18nLang();
  for (var i = 0; i < _langHooks.length; i++) {
    try { _langHooks[i](screenId, lang); } catch (e) {}
  }
  // 兼容既有 Yume 掛鉤
  try {
    if (typeof window.__yumeOnLangChange === 'function') window.__yumeOnLangChange(screenId);
  } catch (e) {}
  try {
    document.dispatchEvent(new CustomEvent('mizu:langchange', { detail: { lang: lang } }));
  } catch (e) {}
}

// ── data-i18n* 套用 ──
function _applyOne(el) {
  // 防禦：節點不存在或不是 Element 時直接跳過（避免單一節點中斷整個 applyLang）
  if (!el || typeof el.getAttribute !== 'function') return;
  var key = el.getAttribute('data-i18n');
  if (key) {
    var val = T(key);
    if (val != null) el.textContent = val;
  }
  var ph = el.getAttribute('data-i18n-placeholder');
  if (ph) el.setAttribute('placeholder', T(ph));
  var title = el.getAttribute('data-i18n-title');
  if (title) el.setAttribute('title', T(title));
  var aria = el.getAttribute('data-i18n-aria-label');
  if (aria) el.setAttribute('aria-label', T(aria));
  var value = el.getAttribute('data-i18n-value');
  if (value) el.setAttribute('value', T(value));
}

function applyLang() {
  if (typeof document === 'undefined' || !document) return; // 防禦：非瀏覽器環境
  var lang = _i18nLang();

  // 1) 靜態文字 / placeholder / title / aria-label / value
  try {
    document.querySelectorAll('[data-i18n],[data-i18n-placeholder],[data-i18n-title],[data-i18n-aria-label],[data-i18n-value]').forEach(function (el) {
      try { _applyOne(el); } catch (e) {}
    });
  } catch (e) {}

  // 2) 語言切換器 active 狀態
  try {
    document.querySelectorAll('.seg-option').forEach(function (el) {
      el.classList.toggle('active', el.dataset.lang === lang);
    });
  } catch (e) {}

  // 3) <html lang>
  try { document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'; } catch (e) {}

  // 4) 當前畫面動態重繪
  var active = null;
  try { active = document.querySelector('.screen.active'); } catch (e) {}
  var screenId = active && active.id ? active.id : '';

  // 既有個別畫面重繪（保留舊行為）
  try {
    if (screenId === 'screen-settings') renderSettings();
  } catch (e) {}
  try {
    if (screenId === 'screen-imessage') { renderCharList(); renderMaskList(); renderProfileInfo(); renderProfileStickers(); }
  } catch (e) {}
  try { if (screenId === 'screen-worldbook') renderWbList(); } catch (e) {}
  try { if (screenId === 'screen-chat') renderChat(); } catch (e) {}

  // 5) 各 App 註冊的 hook（Yume 也在其中）
  runLangHooks(screenId);
}

function setLang(l) {
  if (typeof state === 'undefined' || !state) return; // 防禦：state 尚未初始化
  state.lang = l;
  // ★ 同步寫 LS 作為 fallback（防止切換後立刻退出，IDB 異步沒完成）
  try { localStorage.setItem('ai_app_lang_fallback', l); } catch (e) {}
  try { if (typeof saveState === 'function') saveState(); } catch (e) {}
  applyLang();
}
