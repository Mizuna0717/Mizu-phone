-- ============================================================
--  Channel Phase 3 — @ 提及（AI 上場）增量設定
--
--  用途：讓 room_messages 能記錄「這則訊息 @ 了哪些角色」，
--        前端收到 Realtime INSERT 時，擁有該角色的那個瀏覽器
--        （owner client）就會呼叫自己的 AI API 產生回覆。
--
--  ★ 全新專案：直接跑 supabase/channel-schema.sql 就好，
--    裡面已經包含本檔欄位，不需要另外執行。
--
--  ★ 已經跑過 channel-schema.sql（房間 / Realtime 都正常）：
--    只需要跑這一份。可重複執行（idempotent）。
--
--  設計說明：
--    • mention_char_ids 是 text[]：一則訊息可以同時 @ 多個角色，
--      每個角色的主人各自在自己瀏覽器產生一句回覆。
--    • 不需要改 RLS：AI 回覆用「自己的 uid + sender_type='ai'」寫入，
--      符合既有 room_messages_insert_member 政策。
--    • 不需要重加 realtime publication：欄位變更會自動夾帶在 payload。
--    • AI 回覆刻意不寫 mention_char_ids → 結構上不可能出現 AI 互 @ 的無限鏈。
-- ============================================================

-- 1) 欄位：被 @ 的角色 id 清單（可空）
alter table public.room_messages
  add column if not exists mention_char_ids text[];

-- 2) GIN index：之後若要查「誰被 @ 過」不必全表掃描
create index if not exists room_messages_mention_gin_idx
  on public.room_messages using gin (mention_char_ids);

-- 3) 驗證：應該看到 mention_char_ids 欄位（udt_name = _text）
select column_name, data_type, udt_name
  from information_schema.columns
 where table_schema = 'public'
   and table_name   = 'room_messages'
   and column_name  = 'mention_char_ids';

-- 4) 驗證：應該看到 1 筆 index
select indexname, indexdef
  from pg_indexes
 where schemaname = 'public'
   and tablename  = 'room_messages'
   and indexname  = 'room_messages_mention_gin_idx';
