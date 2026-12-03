// ========== js/db.js ==========
// IndexedDB 封装层 —— 对上层只暴露 window.AI_DB
(function () {
  'use strict';

  if (typeof Dexie === 'undefined') {
    console.warn('[db] ⚠️ Dexie 未加载，AI_DB 不可用，将回退到 localStorage');
    window.AI_DB = {
      _disabled: true,
      async saveAccount() { return false; },
      async loadAccount() { return null; },
      async deleteAccount() {},
      async saveMeta() {},
      async loadMeta() { return null; },
      async listAccountIds() { return []; },
      async saveChat() { return false; },
      async loadChat() { return null; },
      async loadAllChats() { return {}; },
      async deleteChat() {},
      // ── media（Together 音訊/影片/封面 Blob）──
      async saveMedia() { return false; },
      async loadMedia() { return null; },
      async loadMediaUrl() { return ''; },
      async deleteMedia() {},
      async listMediaKeys() { return []; },
      async deleteMediaByAccount() {}
    };
    return;
  }

  // ── 数据库结构 ──
  var db = new Dexie('ai_app_db');
  db.version(1).stores({
    accounts: '&accountId, savedAt',
    meta: '&key'
  });
  db.version(2).stores({
    accounts: '&accountId, savedAt',
    meta: '&key',
    chats: '&[accountId+charId], accountId, charId, updatedAt'
  });
  // ★ v3：Together 大檔（音訊 / 影片 / 封面）改存 Blob，不進 localStorage
  db.version(3).stores({
    accounts: '&accountId, savedAt',
    meta: '&key',
    chats: '&[accountId+charId], accountId, charId, updatedAt',
    media: '&key, accountId, kind, createdAt'
  });

  // media key → object URL（單一 session 內快取，避免重複建立）
  var _mediaUrlCache = {};

  // ── 对外 API（所有方法都在这个对象里）──
  window.AI_DB = {
    _disabled: false,
    _db: db,

    async saveAccount(accountId, dataObj) {
      if (!accountId) return false;
      try {
        await db.accounts.put({
          accountId: accountId,
          data: dataObj,
          savedAt: Date.now(),
          version: 1
        });
        return true;
      } catch (e) {
        console.error('[db] saveAccount 失败:', accountId, e);
        return false;
      }
    },

    async loadAccount(accountId) {
      if (!accountId) return null;
      try {
        var row = await db.accounts.get(accountId);
        return row ? row.data : null;
      } catch (e) {
        console.error('[db] loadAccount 失败:', accountId, e);
        return null;
      }
    },

    async deleteAccount(accountId) {
      if (!accountId) return;
      try { await db.accounts.delete(accountId); }
      catch (e) { console.error('[db] deleteAccount 失败:', accountId, e); }
    },

    async saveMeta(metaObj) {
      try { await db.meta.put({ key: 'account_meta', value: metaObj }); }
      catch (e) { console.error('[db] saveMeta 失败:', e); }
    },

    async loadMeta() {
      try {
        var row = await db.meta.get('account_meta');
        return row ? row.value : null;
      } catch (e) { return null; }
    },

    async listAccountIds() {
      try {
        var rows = await db.accounts.toArray();
        return rows.map(function (r) { return r.accountId; });
      } catch (e) { return []; }
    },

    // ── chat 分片 API ──
    async saveChat(accountId, charId, messages) {
      try {
        await db.chats.put({
          accountId: accountId,
          charId: charId,
          messages: messages,
          updatedAt: Date.now()
        });
        return true;
      } catch (e) {
        console.error('[db] saveChat 失败:', charId, e);
        return false;
      }
    },

    async loadChat(accountId, charId) {
      try {
        var row = await db.chats.get([accountId, charId]);
        return row ? row.messages : null;
      } catch (e) { return null; }
    },

    async loadAllChats(accountId) {
      try {
        var rows = await db.chats.where('accountId').equals(accountId).toArray();
        var result = {};
        rows.forEach(function (r) { result[r.charId] = r.messages; });
        return result;
      } catch (e) { return {}; }
    },

    async deleteChat(accountId, charId) {
      try { await db.chats.delete([accountId, charId]); } catch (e) {}
    },

    // ══════════════════════════════════════════
    // media：Together 音訊 / 影片 / 封面（Blob）
    // ══════════════════════════════════════════
    async saveMedia(key, blob, meta) {
      if (!key || !blob) return false;
      var m = meta || {};
      var ownerId = m.accountId ||
        (typeof accountStore !== 'undefined' && accountStore && accountStore.currentAccountId) || '';
      try {
        await db.media.put({
          key: key,
          accountId: ownerId,
          kind: m.kind || 'blob',
          name: m.name || '',
          mime: m.mime || blob.type || '',
          size: blob.size || 0,
          blob: blob,
          createdAt: Date.now()
        });
        return true;
      } catch (e) {
        console.error('[db] saveMedia 失败:', key, e);
        return false;
      }
    },

    async loadMedia(key) {
      if (!key) return null;
      try {
        var row = await db.media.get(key);
        return row ? row.blob : null;
      } catch (e) {
        console.error('[db] loadMedia 失败:', key, e);
        return null;
      }
    },

    // 取得可直接餵給 <img> / <audio> / <video> 的 object URL
    async loadMediaUrl(key) {
      if (!key) return '';
      if (_mediaUrlCache[key]) return _mediaUrlCache[key];
      var blob = await window.AI_DB.loadMedia(key);
      if (!blob) return '';
      try {
        var url = URL.createObjectURL(blob);
        _mediaUrlCache[key] = url;
        return url;
      } catch (e) {
        console.error('[db] loadMediaUrl 失败:', key, e);
        return '';
      }
    },

    async deleteMedia(key) {
      if (!key) return;
      try { await db.media.delete(key); } catch (e) {}
      if (_mediaUrlCache[key]) {
        try { URL.revokeObjectURL(_mediaUrlCache[key]); } catch (e) {}
        delete _mediaUrlCache[key];
      }
    },

    async listMediaKeys(accountId) {
      if (!accountId) return [];
      try {
        var rows = await db.media.where('accountId').equals(accountId).toArray();
        return rows.map(function (r) { return r.key; });
      } catch (e) { return []; }
    },

    async deleteMediaByAccount(accountId) {
      if (!accountId) return;
      try {
        var rows = await db.media.where('accountId').equals(accountId).toArray();
        for (var i = 0; i < rows.length; i++) {
          var k = rows[i].key;
          try { await db.media.delete(k); } catch (e) {}
          if (_mediaUrlCache[k]) {
            try { URL.revokeObjectURL(_mediaUrlCache[k]); } catch (e) {}
            delete _mediaUrlCache[k];
          }
        }
      } catch (e) {
        console.error('[db] deleteMediaByAccount 失败:', accountId, e);
      }
    }
  };

  console.log('[db] ✅ IndexedDB 层已就绪 (ai_app_db)');
})();