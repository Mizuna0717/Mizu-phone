// ==========================================================
//  PHONE DETAIL — 共用詳情頁元件
//  所有 Phone App 的「點擊看詳情」共用此元件，維持黑白灰極簡風格。
//  依賴：PAU（phone-app-utils.js）、openPhoneApp / closePhoneApp
// ==========================================================

;(function () {
  'use strict';

  var _appId = '';
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function _esc(s) {
    if (typeof PAU !== 'undefined' && PAU.esc) return PAU.esc(s);
    return String(s == null ? '' : s);
  }

  function _fmtDate(ts, withTime) {
    if (!ts) return '';
    var d = new Date(ts);
    if (isNaN(d.getTime())) return String(ts);
    var base = MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
    if (!withTime) return base;
    return base + ' \u00B7 ' + ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }

  function _header(title) {
    return '<div class="pdetail-header">' +
      '<button class="pdetail-back" onclick="PDetail.close()">' +
        '<svg viewBox="0 0 20 20" width="20" height="20"><path d="M12 4l-6 6 6 6" stroke="#0a84ff" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        '<span>Back</span>' +
      '</button>' +
      '<div class="pdetail-title">' + _esc(title || '') + '</div>' +
      '<div class="pdetail-header-right"></div>' +
    '</div>';
  }

  function open(opts) {
    opts = opts || {};
    if (opts.appId) _appId = opts.appId;
    var pageEl = document.getElementById('phoneAppPage');
    if (!pageEl) return;
    var bodyHTML = opts.bodyHTML || '';
    pageEl.innerHTML = '<div class="pdetail-page">' + _header(opts.title) +
      '<div class="pdetail-scroll">' + bodyHTML + '</div></div>';
    pageEl.style.display = 'flex';
    pageEl.scrollTop = 0;
    var sc = pageEl.querySelector('.pdetail-scroll');
    if (sc) sc.scrollTop = 0;
  }

  function close() {
    if (_appId && typeof openPhoneApp === 'function') {
      openPhoneApp(_appId);
      return;
    }
    if (typeof closePhoneApp === 'function') closePhoneApp();
  }

  function section(title) {
    if (!title) return '';
    return '<div class="pdetail-section">' + _esc(title) + '</div>';
  }

  function meta(rows) {
    var list = (rows || []).filter(function (r) { return r && r.value != null && String(r.value) !== ''; });
    if (!list.length) return '';
    var h = '<div class="pdetail-meta">';
    list.forEach(function (r) {
      h += '<div class="pdetail-meta-row">' +
        '<span class="pdetail-meta-label">' + _esc(r.label) + '</span>' +
        '<span class="pdetail-meta-value">' + _esc(r.value) + '</span>' +
      '</div>';
    });
    return h + '</div>';
  }

  function text(label, value) {
    var v = String(value == null ? '' : value).trim();
    if (!v) return '';
    var h = '';
    if (label) h += '<div class="pdetail-section" style="padding-top:12px">' + _esc(label) + '</div>';
    h += '<div class="pdetail-text">' + _esc(v) + '</div>';
    return h;
  }

  function quote(label, value) {
    var v = String(value == null ? '' : value).trim();
    if (!v) return '';
    return '<div class="pdetail-quote">' +
      (label ? '<div class="pdetail-quote-label">' + _esc(label) + '</div>' : '') +
      '<div class="pdetail-quote-text">\u201C' + _esc(v) + '\u201D</div>' +
    '</div>';
  }

  function hero(seed, label) {
    var bg = (typeof PAU !== 'undefined' && PAU.gradient) ? PAU.gradient(seed) : '#1c1c1e';
    return '<div class="pdetail-hero" style="background:' + bg + '">' +
      (label ? '<div class="pdetail-hero-label">' + _esc(label) + '</div>' : '') +
    '</div>';
  }

  function chips(list) {
    var arr = (list || []).filter(function (x) { return x != null && String(x).trim() !== ''; });
    if (!arr.length) return '';
    return '<div class="pdetail-chips">' + arr.map(function (x) {
      return '<span class="pdetail-chip">' + _esc(x) + '</span>';
    }).join('') + '</div>';
  }

  function list(items) {
    var arr = (items || []).filter(function (x) { return x && (x.title || x.text); });
    if (!arr.length) return '';
    return '<div class="pdetail-list">' + arr.map(function (x, i) {
      return '<div class="pdetail-li">' +
        '<div class="pdetail-li-num">' + (x.num != null ? _esc(x.num) : (i + 1)) + '</div>' +
        '<div class="pdetail-li-body">' +
          '<div class="pdetail-li-title">' + _esc(x.title || x.text) + '</div>' +
          (x.sub ? '<div class="pdetail-li-sub">' + _esc(x.sub) + '</div>' : '') +
        '</div></div>';
    }).join('') + '</div>';
  }

  function hint(value) {
    return '<div class="pdetail-hint">' + _esc(value || T('phoneDetailRegenHint')) + '</div>';
  }

  function byId(listArr, id) {
    if (!Array.isArray(listArr)) return null;
    for (var i = 0; i < listArr.length; i++) {
      if (listArr[i] && listArr[i].id === id) return listArr[i];
    }
    return null;
  }

  window.PDetail = {
    open: open,
    close: close,
    section: section,
    meta: meta,
    text: text,
    quote: quote,
    hero: hero,
    chips: chips,
    list: list,
    hint: hint,
    byId: byId,
    fmtDate: _fmtDate,
    appId: function () { return _appId; }
  };

  console.log('[phone-detail.js] loaded');
})();
