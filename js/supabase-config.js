// ========== js/supabase-config.js ==========
// Supabase 連線「可選覆寫」設定。
//
// 用途：不想改 js/auth.js 就能切換 Supabase 專案。
//   • anonKey 留空  → 完全沿用 js/auth.js 內的預設值（目前為 rnhsu… 專案）  ← 目前狀態
//   • anonKey 有值  → 改成使用這裡的 url + anonKey
//
// ★ 目前刻意留空：回到 rnhsuityufzkllaxflgw 專案（原本 QQ 帳號所在的庫）。
//   注意：Supabase 的 auth.users 是「每個專案各自獨立」的，
//   換庫 = 換帳號資料庫，舊帳號在新庫並不存在（會顯示「QQ 号或密码错误」）。
//
// ⚠️⚠️ 這裡只能放 anon public key（JWT payload 的 role 要是 "anon"）。
//     絕對不要放 service_role key！service_role 會繞過所有 RLS，
//     一旦寫進前端程式碼，任何人都能讀寫你的整個資料庫。
//
// 取得方式：Supabase Dashboard → 你的專案 → Project Settings → API
//   Project URL       → 填入下面的 url
//   anon public key   → 填入下面的 anonKey
//
// 日後若要再切換專案，兩欄一起填（只填 url 不填 key 會維持預設 rnhsu）：
//   url:     'https://xxxxxxxxxxxx.supabase.co'
//   anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...'（role 必須是 anon）
window.MIZU_SUPABASE_CONFIG = {
  url:     '',
  anonKey: ''
};

/* ------------------------------------------------------------
   備用（目前不使用）：ktngabayetfhkgoupfqs 專案
   anon key 本身是公開資訊，放前端不算外洩；但切換前請先確認：
     1. 該專案已跑過 supabase/channel-schema.sql
     2. 你在該專案有帳號（auth.users 不共用）
   要啟用就把上面 url / anonKey 改成這兩行：

   url:     'https://ktngabayetfhkgoupfqs.supabase.co',
   anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imt0bmdhYmF5ZXRmaGtnb3VwZnFzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU1MTI5NTMsImV4cCI6MjExMTA4ODk1M30.gES9fdrkpwPbl60ca5WAt5QxKJZnUXSae4jbUx7JQAk'
   ------------------------------------------------------------ */
