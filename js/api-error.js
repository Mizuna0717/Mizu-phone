// ========== api-error.js ==========
// 全局 API 錯誤字典、分類器與通知器
// 依賴：config.js (LANG)、state.js (state)
// 載入順序：config.js → state.js → utils.js → i18n.js → api-error.js → ui.js → api.js

(function (global) {
  'use strict';

  // ══════════════════════════════════════════
  //  1. 錯誤字典
  // ══════════════════════════════════════════
  var CATALOG = {
    unauthorized: {
      icon: 'auth',
      codes: ['invalid_api_key', 'invalid_authentication', 'authentication_error', 'authentication_failed', 'auth_error'],
      titleKey: 'apiErrUnauthorizedTitle',
      reasonKey: 'apiErrUnauthorizedReason',
      suggestionKey: 'apiErrUnauthorizedSuggestion'
    },
    forbidden: {
      icon: 'auth',
      codes: ['permission_denied', 'access_denied'],
      titleKey: 'apiErrForbiddenTitle',
      reasonKey: 'apiErrForbiddenReason',
      suggestionKey: 'apiErrForbiddenSuggestion'
    },
    rate_limit: {
      icon: 'rate',
      codes: ['rate_limit_exceeded', 'rate_limit_error', 'requests'],
      titleKey: 'apiErrRateLimitTitle',
      reasonKey: 'apiErrRateLimitReason',
      suggestionKey: 'apiErrRateLimitSuggestion'
    },
    quota: {
      icon: 'warning',
      codes: ['insufficient_quota', 'quota_exceeded', 'billing_hard_limit_reached'],
      titleKey: 'apiErrQuotaTitle',
      reasonKey: 'apiErrQuotaReason',
      suggestionKey: 'apiErrQuotaSuggestion'
    },
    context_length: {
      icon: 'warning',
      codes: ['context_length_exceeded', 'context_length_limit', 'string_above_max_length'],
      titleKey: 'apiErrContextLengthTitle',
      reasonKey: 'apiErrContextLengthReason',
      suggestionKey: 'apiErrContextLengthSuggestion'
    },
    model_not_found: {
      icon: 'warning',
      codes: ['model_not_found', 'model_not_exist', 'model_not_available'],
      titleKey: 'apiErrModelNotFoundTitle',
      reasonKey: 'apiErrModelNotFoundReason',
      suggestionKey: 'apiErrModelNotFoundSuggestion'
    },
    content_filter: {
      icon: 'warning',
      codes: ['content_filter', 'content_policy_violation', 'content_filter_error'],
      titleKey: 'apiErrContentFilterTitle',
      reasonKey: 'apiErrContentFilterReason',
      suggestionKey: 'apiErrContentFilterSuggestion'
    },
    bad_request: {
      icon: 'warning',
      codes: [],
      titleKey: 'apiErrBadRequestTitle',
      reasonKey: 'apiErrBadRequestReason',
      suggestionKey: 'apiErrBadRequestSuggestion'
    },
    not_found: {
      icon: 'warning',
      codes: [],
      titleKey: 'apiErrNotFoundTitle',
      reasonKey: 'apiErrNotFoundReason',
      suggestionKey: 'apiErrNotFoundSuggestion'
    },
    server_error: {
      icon: 'server',
      codes: ['server_error', 'internal_server_error'],
      titleKey: 'apiErrServerErrorTitle',
      reasonKey: 'apiErrServerErrorReason',
      suggestionKey: 'apiErrServerErrorSuggestion'
    },
    overloaded: {
      icon: 'server',
      codes: ['overloaded_error', 'server_overloaded'],
      titleKey: 'apiErrOverloadedTitle',
      reasonKey: 'apiErrOverloadedReason',
      suggestionKey: 'apiErrOverloadedSuggestion'
    },
    timeout: {
      icon: 'rate',
      codes: ['timeout', 'request_timeout'],
      titleKey: 'apiErrTimeoutTitle',
      reasonKey: 'apiErrTimeoutReason',
      suggestionKey: 'apiErrTimeoutSuggestion'
    },
    network: {
      icon: 'network',
      codes: [],
      titleKey: 'apiErrNetworkTitle',
      reasonKey: 'apiErrNetworkReason',
      suggestionKey: 'apiErrNetworkSuggestion'
    },
    cors: {
      icon: 'network',
      codes: [],
      titleKey: 'apiErrCorsTitle',
      reasonKey: 'apiErrCorsReason',
      suggestionKey: 'apiErrCorsSuggestion'
    },
    empty_models: {
      icon: 'warning',
      codes: ['empty_models'],
      titleKey: 'apiErrEmptyModelsTitle',
      reasonKey: 'apiErrEmptyModelsReason',
      suggestionKey: 'apiErrEmptyModelsSuggestion'
    },
    config_missing: {
      icon: 'auth',
      codes: ['config_missing'],
      titleKey: 'apiErrConfigMissingTitle',
      reasonKey: 'apiErrConfigMissingReason',
      suggestionKey: 'apiErrConfigMissingSuggestion'
    },
    unknown: {
      icon: 'warning',
      codes: [],
      titleKey: 'apiErrUnknownTitle',
      reasonKey: 'apiErrUnknownReason',
      suggestionKey: 'apiErrUnknownSuggestion'
    }
  };

  // ══════════════════════════════════════════
  //  2. 分類對照表
  // ══════════════════════════════════════════
  var STATUS_MAP = {
    400: 'bad_request',
    401: 'unauthorized',
    402: 'quota',
    403: 'forbidden',
    404: 'not_found',
    408: 'timeout',
    413: 'context_length',
    422: 'bad_request',
    429: 'rate_limit',
    500: 'server_error',
    502: 'overloaded',
    503: 'overloaded',
    504: 'overloaded'
  };

  var CODE_MAP = {
    invalid_api_key: 'unauthorized',
    invalid_authentication: 'unauthorized',
    authentication_error: 'unauthorized',
    authentication_failed: 'unauthorized',
    auth_error: 'unauthorized',
    permission_denied: 'forbidden',
    access_denied: 'forbidden',
    rate_limit_exceeded: 'rate_limit',
    rate_limit_error: 'rate_limit',
    requests: 'rate_limit',
    insufficient_quota: 'quota',
    quota_exceeded: 'quota',
    billing_hard_limit_reached: 'quota',
    context_length_exceeded: 'context_length',
    context_length_limit: 'context_length',
    string_above_max_length: 'context_length',
    model_not_found: 'model_not_found',
    model_not_exist: 'model_not_found',
    model_not_available: 'model_not_found',
    content_filter: 'content_filter',
    content_policy_violation: 'content_filter',
    content_filter_error: 'content_filter',
    server_error: 'server_error',
    internal_server_error: 'server_error',
    overloaded_error: 'overloaded',
    server_overloaded: 'overloaded',
    timeout: 'timeout',
    request_timeout: 'timeout',
    empty_models: 'empty_models',
    config_missing: 'config_missing'
  };

  var PATTERNS = [
    ['quota', /insufficient.?quota|exceeded your current quota|quota.*(exceed|limit)|balance.*(low|insufficient)|余额不足|額度不足|餘額不足|额度已用尽/i],
    ['context_length', /(maximum|max).?context|context.?length|too many tokens|token.*(exceed|limit)|上下文.*(長|长|超)|内容.*过长|对话.*太长/i],
    ['content_filter', /content.?filter|content.?policy|safety system|blocked by.*policy|内容.*(过滤|安全|违规)|內容.*(過濾|安全|違規)/i],
    ['model_not_found', /model.*(not found|does not exist|not available|not supported)|模型.*(不存在|未找到|不支援|不支持)/i],
    ['unauthorized', /invalid.*(api.?key|token)|incorrect api key|authentication|unauthorized|密钥无效|密鑰無效|未授權/i],
    ['rate_limit', /rate.?limit|too many requests|请求.*频繁|請求.*頻繁|限流/i],
    ['overloaded', /overload|server.*busy|service.*unavailable|bad gateway|gateway.?timeout/i],
    ['timeout', /timed? ?out|timeout|逾時|超时/i],
    ['not_found', /unexpected token '<'|<!doctype|<html|endpoint.*(not found|does not exist)/i]
  ];

  // ══════════════════════════════════════════
  //  3. 工具函式
  // ══════════════════════════════════════════
  function _normalize(v) {
    return String(v == null ? '' : v).trim().toLowerCase();
  }

  function _messageOf(e) {
    if (e == null) return '';
    if (typeof e === 'string') return e;
    return String(e.message || e.error || '');
  }

  function _rawOf(e) {
    if (e == null) return '';
    if (typeof e === 'string') return e.replace(/\s+/g, ' ').trim().slice(0, 300);
    var m = _messageOf(e);
    if (!m && e.apiBody) m = String(e.apiBody);
    if (!m) m = String(e);
    return m.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
  }

  function _parseBody(text) {
    var out = { message: '', code: '', type: '' };
    if (!text) return out;
    var s = String(text);
    var json = null;
    try { json = JSON.parse(s); } catch (e) {}

    if (json && typeof json === 'object') {
      var err = json.error;
      if (typeof err === 'string') {
        out.message = err;
      } else if (err && typeof err === 'object') {
        out.message = String(err.message || err.msg || '');
        out.code = String(err.code || err.error_code || '');
        out.type = String(err.type || '');
      } else {
        out.message = String(json.message || json.msg || json.detail || '');
        out.code = String(json.code || '');
        out.type = String(json.type || '');
      }
    } else {
      // 非 JSON（常見於 502/503 的 HTML 錯誤頁）
      out.message = s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
    }
    return out;
  }

  function _isOffline() {
    try {
      return typeof navigator !== 'undefined' && navigator && navigator.onLine === false;
    } catch (e) { return false; }
  }

  function _isCrossOrigin(endpoint) {
    if (!endpoint || typeof location === 'undefined' || !location) return false;
    try {
      var u = new URL(endpoint, location.href);
      return u.origin !== location.origin;
    } catch (e) { return false; }
  }

  function _hostOf(endpoint) {
    try {
      var u = new URL(endpoint, (typeof location !== 'undefined' ? location.href : undefined));
      return u.host || '';
    } catch (e) { return ''; }
  }

  function _isNetworkError(e) {
    if (!e) return false;
    if (e.isNetwork) return true;
    var m = _messageOf(e);
    if (!/failed to fetch|networkerror|load failed|fetch failed|network request failed|network error/i.test(m)) {
      return false;
    }
    return e.name === 'TypeError' || e.name === 'NetworkError' || e.name === 'Error' || !e.name;
  }

  // ══════════════════════════════════════════
  //  4. 分類與視圖
  // ══════════════════════════════════════════
  function classify(e) {
    var status = (e && typeof e.status === 'number') ? e.status : null;
    var code = _normalize(e && e.apiCode);
    var type = _normalize(e && e.apiType);
    var msg = _messageOf(e);
    var key = null;

    if (code && CODE_MAP[code]) key = CODE_MAP[code];
    else if (type && CODE_MAP[type]) key = CODE_MAP[type];

    if (!key) {
      for (var i = 0; i < PATTERNS.length; i++) {
        if (PATTERNS[i][1].test(msg)) { key = PATTERNS[i][0]; break; }
      }
    }

    if (!key) {
      if ((e && e.timedOut) || status === 408) key = 'timeout';
      else if (status && STATUS_MAP[status]) key = STATUS_MAP[status];
    }

    if (!key && _isNetworkError(e)) {
      key = _isOffline() ? 'network' : (_isCrossOrigin(e && e.endpoint) ? 'cors' : 'network');
    }

    if (!key || !CATALOG[key]) key = 'unknown';

    return {
      key: key,
      entry: CATALOG[key],
      status: status,
      code: code,
      type: type,
      message: msg,
      raw: _rawOf(e),
      endpoint: (e && e.endpoint) || '',
      apiLabel: (e && e.apiLabel) || ''
    };
  }

  function _metaOf(c) {
    if (c.key === 'config_missing' || c.key === 'empty_models') return c.apiLabel || '';
    var bits = [];
    if (c.status) bits.push('HTTP ' + c.status);
    if (c.code) bits.push(c.code);
    else if (c.type) bits.push(c.type);
    if (!bits.length && (c.key === 'network' || c.key === 'cors')) {
      var host = _hostOf(c.endpoint);
      if (host) bits.push(host);
    }
    var text = bits.join(' · ');
    if (c.apiLabel) text = text ? (text + ' · ' + c.apiLabel) : c.apiLabel;
    return text;
  }

  function view(e) {
    var c = classify(e);
    var entry = c.entry;
    var showDetail = c.key === 'unknown' || c.key === 'bad_request';

    return {
      key: c.key,
      icon: entry.icon || 'warning',
      title: T(entry.titleKey),
      reason: T(entry.reasonKey),
      suggestion: T(entry.suggestionKey),
      meta: _metaOf(c),
      detail: showDetail ? _rawOf(e) : '',
      okLabel: T('apiErrOk'),
      suggestionLabel: T('apiErrSuggestionLabel')
    };
  }

  // ══════════════════════════════════════════
  //  5. 建立錯誤物件
  // ══════════════════════════════════════════
  function fromHttp(status, body, endpoint) {
    var parsed = _parseBody(body);
    var msg = parsed.message || ('HTTP ' + status);
    var err = new Error(msg);
    err.name = 'ApiError';
    err.status = status;
    err.apiCode = parsed.code || '';
    err.apiType = parsed.type || '';
    err.apiBody = String(body || '').slice(0, 4000);
    err.endpoint = endpoint || '';
    return err;
  }

  function fromPayload(payload, status, endpoint) {
    var body = payload;
    if (payload && typeof payload === 'object' && payload.error && typeof payload.error === 'object' && !payload.message) {
      body = payload.error;
    }
    var msg = '';
    var code = '';
    var type = '';
    if (typeof body === 'string') {
      msg = body;
    } else if (body && typeof body === 'object') {
      msg = String(body.message || body.msg || '');
      code = String(body.code || body.error_code || '');
      type = String(body.type || '');
    }
    var err = new Error(msg || ('HTTP ' + (status || 'error')));
    err.name = 'ApiError';
    if (status) err.status = status;
    err.apiCode = code;
    err.apiType = type;
    err.endpoint = endpoint || '';
    try { err.apiBody = JSON.stringify(payload).slice(0, 4000); } catch (e) {}
    return err;
  }

  function makeError(key, message) {
    var err = new Error(message || key || 'API error');
    err.name = 'ApiError';
    err.apiCode = key || '';
    return err;
  }

  function enrichNetworkError(e, endpoint) {
    if (!e || typeof e !== 'object') e = new Error(String(e || 'Network error'));
    if (!e.endpoint && endpoint) e.endpoint = endpoint;
    if (_isNetworkError(e) || e.name === 'NetworkError') e.isNetwork = true;
    return e;
  }

  function markTimeout(endpoint) {
    var err = new Error('Request timed out');
    err.name = 'TimeoutError';
    err.timedOut = true;
    err.endpoint = endpoint || '';
    return err;
  }

  // ══════════════════════════════════════════
  //  6. 通知（去重）
  // ══════════════════════════════════════════
  var _lastKey = '';
  var _lastAt = 0;

  function notify(e, opts) {
    if (opts && opts.silent) return;
    if (!e) return;
    if (typeof e === 'object' && e.__apiErrorNotified) return;

    var v = view(e);
    var dedupeKey = v.key + '|' + ((e && e.status) || '') + '|' +
      ((e && (e.apiCode || e.apiType)) || '');
    var now = Date.now();

    if (dedupeKey === _lastKey && now - _lastAt < 2000) {
      if (typeof e === 'object') e.__apiErrorNotified = true;
      return;
    }

    _lastKey = dedupeKey;
    _lastAt = now;
    if (typeof e === 'object') e.__apiErrorNotified = true;

    try {
      if (typeof global.showApiErrorModal === 'function') {
        global.showApiErrorModal(v);
        return;
      }
    } catch (err) {}

    try {
      console.error('[ApiError]', v.title, v.reason, v.detail || '');
    } catch (e2) {}
  }

  function isNotified(e) {
    return !!(e && e.__apiErrorNotified);
  }

  function resetDedupe() {
    _lastKey = '';
    _lastAt = 0;
  }

  global.apiErrorWasShown = function (e) {
    return !!(e && e.__apiErrorNotified);
  };

  global.ApiError = {
    CATALOG: CATALOG,
    classify: classify,
    view: view,
    notify: notify,
    isNotified: isNotified,
    resetDedupe: resetDedupe,
    fromHttp: fromHttp,
    fromPayload: fromPayload,
    makeError: makeError,
    enrichNetworkError: enrichNetworkError,
    markTimeout: markTimeout,
    parseBody: _parseBody
  };
})(typeof window !== 'undefined' ? window : this);
