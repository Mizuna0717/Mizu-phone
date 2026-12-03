// ========== tests/game-studio-test.js ==========
// HTML Studio 靜態契約測試：沙盒、無 key、i18n、artifact 儲存、預覽橋接
//
//   node tests/game-studio-test.js

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
let pass = 0;
let fail = 0;

function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (detail ? ' → ' + detail : '')); }
}

function loadLang() {
  const ctx = { console: { log() {}, warn() {}, error() {} } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'config.js'), 'utf8') + '\n;globalThis.__LANG__ = LANG;', ctx);
  return ctx.__LANG__;
}

console.log('=== game-studio-test ===');

const LANG = loadLang();
const file = path.join(ROOT, 'games', 'html-studio.html');
ok('檔案存在', fs.existsSync(file));
const html = fs.readFileSync(file, 'utf8');

/* 1. 安全：不得有 API key / 舊注入 */
['apiKey', 'api_key', 'sk-', '__API_CONFIG__', 'openai.com'].forEach((bad) => {
  ok('不含 ' + bad, html.indexOf(bad) < 0);
});

/* 2. 沙盒：不得 allow-same-origin；預覽 iframe 存在 */
ok('預覽 iframe 有 sandbox', /<iframe[^>]+sandbox="[^"]*allow-scripts/.test(html));
ok('預覽 iframe 沒有 allow-same-origin', html.indexOf('allow-same-origin') < 0);
ok('有 allow-downloads（下載功能）', /<iframe[^>]+sandbox="[^"]*allow-downloads/.test(html));

/* 3. 走宿主 AI / 成品儲存，不自己 fetch */
ok('使用 MizuHost.chat', html.indexOf('host.chat') >= 0);
ok('使用 artifact 儲存', html.indexOf('host.artifact.save') >= 0);
ok('使用 artifact 載入', html.indexOf('host.artifact.load') >= 0);
ok('使用 artifact 刪除', html.indexOf('host.artifact.remove') >= 0);
ok('沒有直接打 provider 的 fetch', !/fetch\s*\(\s*['"][^'"]*chat\/completions/i.test(html));
ok('預覽有 fetch shim', html.indexOf('__MIZU_PREVIEW_FETCH_SHIM__') >= 0);
ok('fetch shim 導回 MizuHost.chat', /window\.fetch=function[\s\S]*?window\.MizuHost\.chat/.test(html));
ok('預覽有 localStorage shim', html.indexOf('Object.defineProperty(window,"localStorage"') >= 0);

/* 4. 巢狀預覽橋接：來源驗證 + 轉發 chat */
ok('有 __mizuStudio 訊息協定', html.indexOf('__mizuStudio') >= 0);
ok('有 __mizuStudioResult 回傳', html.indexOf('__mizuStudioResult') >= 0);
ok('驗證來源是 previewFrame', html.indexOf('ev.source !== previewFrame.contentWindow') >= 0);
ok('生成頁面有 window.MizuHost', html.indexOf('window.MizuHost=') >= 0);

/* 5. i18n：所有 data-i18n* 與 t('...') 都要有字典 */
const keys = new Set();
let m;
const re = /data-i18n(?:-[a-z-]+)?="([^"]+)"/g;
while ((m = re.exec(html))) keys.add(m[1]);
const tre = /\bt\('([^']+)'/g;
while ((m = tre.exec(html))) keys.add(m[1]);
const missing = [...keys].filter((k) => LANG.en[k] == null || LANG.zh[k] == null);
ok('i18n key 全部存在', missing.length === 0, missing.join(', '));

/* 6. Catalog 契約 */
const catalogCtx = { console, window: null };
catalogCtx.window = catalogCtx;
vm.createContext(catalogCtx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', 'game-catalog.js'), 'utf8'), catalogCtx);
const entry = catalogCtx.getGameById('html-studio');
ok('catalog 有 html-studio', !!entry);
ok('requiresApi 為 true', entry && entry.requiresApi === true);
ok('permissions 含 artifacts', entry && entry.permissions.indexOf('artifacts') >= 0);
ok('遊戲檔案路徑正確', entry && entry.file === 'games/html-studio.html');
ok('title/desc key 存在', entry && LANG.en[entry.titleKey] != null && LANG.en[entry.descKey] != null);

/* 7. 版面：主按鈕與膠囊 tokens（不是舊的暗色玻璃） */
ok('沒有舊的暗色漸層', html.indexOf('radial-gradient') < 0 && html.indexOf('backdrop-filter') < 0);
ok('使用 mz-* 皮膚元件', html.indexOf('mz-btn') >= 0 && html.indexOf('mz-textarea') >= 0);
ok('有用 --mz tokens', html.indexOf('--mz-text') >= 0);

console.log('\n--- 結果 ---');
console.log('pass: ' + pass + ' / fail: ' + fail);
if (fail) process.exit(1);
