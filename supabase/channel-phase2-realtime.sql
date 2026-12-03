-- ============================================================
--  Channel Phase 2 — Realtime 增量設定
--  只有在「已跑過舊版 channel-schema.sql」（三張表已存在，但還沒加入
--  Realtime publication）的專案才需要跑這一段。
--
--  ★ 全新專案 / 從未建過表（例如切回 rnhsuityufzkllaxflgw）：
--    直接跑 supabase/channel-schema.sql 就好，這裡的內容已包含在內，
--    不需要另外執行本檔。
--
--  用途：把 rooms / room_members / room_messages 加入 Realtime publication，
--        前端才能收到 INSERT / UPDATE 事件（即時聊天、成員加入、房間結束）。
-- ============================================================

-- 1) UPDATE 事件要帶完整資料
alter table public.room_messages replica identity full;
alter table public.room_members  replica identity full;
alter table public.rooms         replica identity full;

-- 2) 加入 realtime publication（重複執行不會出錯）
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.room_messages;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.room_members;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.rooms;
    exception when duplicate_object then null;
    end;
  else
    raise notice '找不到 supabase_realtime publication（Realtime 可能未啟用）';
  end if;
end $$;

-- 3) 檢查結果：以下應該列出 3 張表
select schemaname, tablename
  from pg_publication_tables
 where pubname = 'supabase_realtime'
   and tablename in ('rooms', 'room_members', 'room_messages');
