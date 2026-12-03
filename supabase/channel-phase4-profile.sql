-- ============================================================
--  Channel — Phase 4：人類暱稱 / 頭像 + 手動生成回覆
--  在 Supabase Dashboard → SQL Editor 貼上整份執行（可重複執行）
--
--  為什麼要補欄位
--   • room_members.user_avatar
--       建房 / 加入房間時輸入的「人類頭像」，跟 character_avatar（角色頭像）分開存。
--       ★ Phase 5：可存 http(s) URL，或本地上傳後前端壓到 256px 內的 Base64（data:image/...，上限 500KB）。
--       型別是 text（不限長度），前端已自行控管大小。
--   • room_messages.sender_name / sender_avatar
--       訊息端快照：人類發言要顯示「暱稱」，AI 發言要顯示「角色名」。
--       舊訊息沒有這兩個欄位也能正常顯示（前端會退回用 room_members.display_name 查表）。
--
--  注意：這份只補欄位與 realtime，不會動到既有資料。
--        跑完後請到 Settings → API → Reload schema cache（或重跑本檔最後一行）。
-- ============================================================

-- ---------- 1. room_members：人類頭像 ----------
alter table public.room_members
  add column if not exists user_avatar text;

comment on column public.room_members.user_avatar is
  'Channel Phase 4/5：使用者頭像（http(s) URL 或前端壓縮後的 data:image Base64，≤500KB）';

-- ---------- 2. room_messages：發言者快照 ----------
alter table public.room_messages
  add column if not exists sender_name text;

alter table public.room_messages
  add column if not exists sender_avatar text;

comment on column public.room_messages.sender_name is
  'Channel Phase 4：人類發言時的暱稱（AI 訊息請看 character_name）';
comment on column public.room_messages.sender_avatar is
  'Channel Phase 4：人類發言時的頭像 URL（AI 訊息請看 character_avatar）';

-- ---------- 3. Realtime（已加入可忽略；重跑安全） ----------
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
  end if;
end $$;

-- ---------- 4. 讓 PostgREST 立刻看到新欄位 ----------
notify pgrst, 'reload schema';
