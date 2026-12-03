# Social Link Parser（小紅書／抖音）

給 `read_social_link` MCP 工具用的解析代理。純 Worker 原生 `fetch`，不依賴無頭瀏覽器或第三方 API。

## 兩種部署方式

### A. 跟著網站一起部署（建議）

專案已內建 Pages Function：

```
functions/
├── parse.js                 # GET /parse
└── _lib/social-link.js      # 共用解析核心
```

`deploy.bat`（`wrangler pages deploy .`）會自動帶上 `functions/`，部署後同源網址就能用：

```bash
curl "https://<你的-pages-網域>/parse?url=https://xhslink.com/a/xxxx&full=1"
curl "https://<你的-pages-網域>/parse?ping=1"
```

前端 `js/mcp-core.js` 的 `MCP_SOCIAL_LINK_BASE` 保持空字串即可（代表同源 `/parse`）。

### B. 獨立 Worker

```bash
cd worker
npx wrangler deploy
```

部署後把 `MCP_SOCIAL_LINK_BASE` 改成 `https://mizuphone-social-link.<subdomain>.workers.dev`
（或在瀏覽器執行 `localStorage.setItem('mizu.socialLinkBase', 'https://...')` 臨時覆寫）。

## 解析原理

| 平台 | 作法 | 來源 |
| --- | --- | --- |
| 小紅書 | 短連結 302 展開 → 抓筆記頁 → 解析 `window.__INITIAL_STATE__` → `note.noteDetailMap[id].note` | `parse.shenzjd.com`、`short_videos/XiaohongshuParser.php` |
| 抖音 | 手動跟隨短連結 → 取作品 ID → `iesdouyin` 分享頁 `window._ROUTER_DATA`；失敗改用 `api.amemv.com` 免 Cookie 詳情 | `xhs-parser`、`short_videos/douyin-cloudflare workers` |

- 小紅書影片：`video.media.stream.h265` → `h264`，取位元率最高的 `masterUrl`
- 小紅書圖文：`imageList[].urlDefault / url / urlPre`
- 抖音去水印：播放地址 `playwm` → `play`
- 抖音圖集／實況：`images[].url_list`、`images[].video`

## API

`GET /parse`

| 參數 | 必填 | 說明 |
| --- | --- | --- |
| `url` | ✅ | 小紅書／抖音連結（可夾在分享文案中） |
| `full` | | `1` 回傳完整正文（`textContent`） |
| `max` | | `textContent` 上限，預設 1500，最大 8000 |
| `ping` | | `1` 回傳健康檢查 |
| `token` | | 若設定 `SOCIAL_LINK_TOKEN` 則必填 |

成功回應：

```json
{
  "ok": true,
  "platform": "xiaohongshu",
  "type": "video",
  "title": "標題",
  "author": "作者",
  "desc": "前 500 字簡介",
  "textContent": "完整正文（full=1 時才有）",
  "images": ["https://..."],
  "videoUrl": "https://...",
  "cover": "https://...",
  "duration": 12.5,
  "stats": { "like": 1200, "collect": 300, "comment": 42 },
  "resolvedUrl": "https://www.xiaohongshu.com/explore/...",
  "cached": false,
  "parsedAt": "2026-01-01T00:00:00.000Z"
}
```

失敗回應：

```json
{ "ok": false, "error": "找不到筆記內容（連結可能已刪除）", "code": "no_note" }
```

## 環境變數

| 變數 | 預設 | 說明 |
| --- | --- | --- |
| `SOCIAL_LINK_TOKEN` | 空 | 設定後請求需帶 `?token=` |
| `CACHE_TTL_SECONDS` | `300` | 邊緣快取秒數 |
| `PARSE_TIMEOUT_MS` | `12000` | 單次解析總預算 |
| `RATE_LIMIT_PER_MINUTE` | `30` | 單 isolate／單 IP 軟性限流 |

## 已知限制

- 小紅書／抖音反爬策略會變動，頁面結構若改版需更新欄位路徑。
- 小紅書部分內容需要登入或觸發安全驗證，會回 `captcha` / `no_state`。
- 抖音在部分雲端 IP 會被導向國際版，會回 `douyin_blocked`，可改用 `api.amemv.com` 路徑（程式已自動 fallback）。
- 限流計數存在 isolate 記憶體，跨節點不共享；需要嚴格限流請改用 Durable Objects 或 KV。
