// ========== tests/cot-self-test.js ==========
// 無瀏覽器環境的 CoT 回歸測試（Node 18+）
//
//   node tests/cot-self-test.js
//
// 驗證兩件事：
//   1. splitReasoning() 不會把正文吃掉（舊版「開了 CoT 卻像沒輸出」的根因）
//   2. api.js 的 _msgReasoningText / _msgContentText 能吃各家 reasoning 變體
//
// 這支只載入純函式（api.js / chat-parse.js），不做任何網路請求。

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

function read(p) {
  return fs.readFileSync(path.join(ROOT, p), 'utf8');
}

// ── 最小瀏覽器沙盒 ──
const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  AbortController: typeof AbortController !== 'undefined' ? AbortController : null,
  fetch: async function () { throw new Error('network disabled in test'); },
  localStorage: {
    _d: {},
    getItem(k) { return this._d[k] || null; },
    setItem(k, v) { this._d[k] = String(v); },
    removeItem(k) { delete this._d[k]; }
  },
  document: {
    createElement() {
      return { textContent: '', set innerHTML(v) { this._html = v; }, get innerHTML() { return this._html || ''; } };
    },
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {}
  },
  T(k) { return String(k); },
  esc(s) { return String(s == null ? '' : s); },
  // chat-parse.js 只在 parseThreePartReply 之外的函式用到，這裡給最小可用版本
  parseReplySegments() { return []; },
  state: { lang: 'en', chats: {}, characters: [] }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

const context = vm.createContext(sandbox);

['js/api.js', 'js/chat-parse.js'].forEach(function (f) {
  vm.runInContext(read(f), context, { filename: f });
});

const splitReasoning = sandbox.splitReasoning;
const parseThreePartReply = sandbox.parseThreePartReply;
const msgReasoning = sandbox._msgReasoningText;
const msgContent = sandbox._msgContentText;

let pass = 0;
let fail = 0;

function ok(name, cond, detail) {
  if (cond) {
    pass++;
    console.log('  \u2705 ' + name);
  } else {
    fail++;
    console.log('  \u274c ' + name + (detail ? ' \u2192 ' + detail : ''));
  }
}

console.log('\n=== 1. splitReasoning：正文不能被吃掉 ===');

// 舊版第 3、4 條 pattern 用 $ 收尾，這兩種輸入會被整段吃掉
const risky1 = splitReasoning('【思考】他大概想道歉。\n那就先不說話，等他先開口。');
ok('【思考】+ 純散文 → 正文保留', risky1.content.trim().length > 0, 'content="' + risky1.content + '"');
ok('【思考】+ 純散文 → 不誤判為思考', risky1.reasoning === '', 'reasoning="' + risky1.reasoning + '"');

const risky2 = splitReasoning('思考：他今天語氣不太對。\n我覺得該主動問一句。');
ok('思考：+ 純散文 → 正文保留', risky2.content.trim().length > 0, 'content="' + risky2.content + '"');
ok('思考：+ 純散文 → 不誤判為思考', risky2.reasoning === '', 'reasoning="' + risky2.reasoning + '"');

const closed = splitReasoning('<thinking>他在试探我。</thinking>\n【回复】嗯\n【动作】抬头');
ok('<thinking> 閉合 → 抽出思考', closed.reasoning === '他在试探我。', closed.reasoning);
ok('<thinking> 閉合 → 正文乾淨（結構標籤保留給三段式解析）', closed.content.trim() === '【回复】嗯\n【动作】抬头', JSON.stringify(closed.content));

const withStruct = splitReasoning('【思考】他在生气。\n【回复】我知道了');
ok('【思考】後面有【回复】 → 正常切分', withStruct.reasoning === '他在生气。' && withStruct.content.indexOf('【回复】我知道了') >= 0,
  withStruct.reasoning + ' / ' + withStruct.content);
ok('【思考】+【回复】→ 氣泡內容正確', parseThreePartReply('【思考】他在生气。\n【回复】我知道了').content === '我知道了');

const unclosed = splitReasoning('<thinking>他問我吃了沒，應該是關心。\n【回复】剛吃完');
ok('未閉合 <thinking> → 切到結構標籤', unclosed.reasoning === '他問我吃了沒，應該是關心。' && unclosed.content.indexOf('【回复】剛吃完') >= 0,
  unclosed.reasoning + ' / ' + unclosed.content);
ok('未閉合 <thinking> → 氣泡內容正確', parseThreePartReply('<thinking>他問我吃了沒，應該是關心。\n【回复】剛吃完').content === '剛吃完');

const tradOptions = splitReasoning('【思考】他要選。\n【選項】\n1. A\n2. B');
ok('繁體【選項】不被吃進思考', tradOptions.reasoning === '他要選。', tradOptions.reasoning);

const plain = splitReasoning('just a normal reply');
ok('純正文 → 原樣返回', plain.content === 'just a normal reply' && plain.reasoning === '');

console.log('\n=== 2. parseThreePartReply：三段式仍正常 ===');
const three = parseThreePartReply('<thinking>想一想</thinking>\n【回复】你好\n【动作】笑\n【心声】紧张');
ok('三段式解析正確', three.content === '你好' && three.innerAction === '笑' && three.innerThought === '紧张',
  JSON.stringify({ c: three.content, a: three.innerAction, t: three.innerThought }));
ok('reasoning 有帶出來', three.reasoning === '想一想');

console.log('\n=== 3. api.js：原生 reasoning 變體 ===');
ok('reasoning_content 字串', msgReasoning({ content: 'hi', reasoning_content: 'think' }) === 'think');
ok('reasoning 欄位', msgReasoning({ content: 'hi', reasoning: 'think2' }) === 'think2');
ok('reasoning_details[]', msgReasoning({ reasoning_details: [{ text: 'a' }, { text: 'b' }] }) === 'a\n\nb',
  JSON.stringify(msgReasoning({ reasoning_details: [{ text: 'a' }, { text: 'b' }] })));
ok('content parts thinking', msgReasoning({ content: [{ type: 'thinking', text: 'c' }, { type: 'text', text: 'hi' }] }) === 'c');
ok('沒有思考 → 空字串', msgReasoning({ content: 'hi' }) === '');
ok('content 是陣列 parts → 合併', msgContent({ content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }) === 'ab');
ok('content 為 null → 空字串', msgContent({ content: null }) === '');

console.log('\n=== 4. 瀏覽器端自我檢測（__cotSelfTest）===');
const r = sandbox.__cotSelfTest();
ok('__cotSelfTest 全數通過', r.fail === 0, r.pass + ' pass / ' + r.fail + ' fail');

console.log('\n=== 結果：' + pass + ' 通過 / ' + fail + ' 失敗 ===\n');
process.exit(fail === 0 ? 0 : 1);
