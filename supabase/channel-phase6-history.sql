-- ============================================================
-- Channel Phase 6 — History（唯讀瀏覽已結束 / 已離開的房間）
-- ============================================================
-- 目的：
--   前端 History 分頁會把「房間已結束（rooms.status='ended'）」或
--   「我已離開（room_members.status='left'）」的房間列出來，唯讀顯示歷史訊息。
--
-- 問題：
--   channel-schema.sql 的 room_messages SELECT policy 用的是
--   public.is_room_member(room_id)，而該函式要求 room_members.status='active'，
--   所以一旦按了 Leave room（status → 'left'），使用者就再也讀不到該房間的訊息。
--
-- 解法：
--   另外開一個 public.is_room_participant(room_id)（只要曾是成員就算），
--   SELECT 改用這個函式；寫入（INSERT）仍然維持 is_room_member（必須 active），
--   因此唯讀是真的只能看、不能寫（前端也另外鎖了輸入框與生成回覆按鈕）。
--
-- 執行方式：Supabase Dashboard → SQL Editor → 貼上整段 → Run
-- （可重複執行，全部 idempotent）
-- ============================================================

-- ---------- 1. 曾是成員即可讀（SECURITY DEFINER，避免 RLS 遞迴） ----------
create or replace function public.is_room_participant(p_room uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1
      from public.room_members m
     where m.room_id = p_room
       and m.user_id = auth.uid()
  );
$$;

grant execute on function public.is_room_participant(uuid) to authenticated;

-- ---------- 2. room_messages：SELECT 放寬到「曾是成員」 ----------
drop policy if exists room_messages_select_member on public.room_messages;
create policy room_messages_select_member on public.room_messages
  for select to authenticated
  using (public.is_room_participant(room_id));

-- ---------- 3. 寫入仍然只允許 active 成員 ----------
drop policy if exists room_messages_insert_member on public.room_messages;
create policy room_messages_insert_member on public.room_messages
  for insert to authenticated
  with check (
    public.is_room_member(room_id)
    and (
      sender_user_id = auth.uid()
      or (sender_user_id is null and sender_type in ('system', 'ai'))
    )
  );

-- ---------- 4. 讓 PostgREST 立刻重讀 schema（避免 schema cache 舊資料） ----------
notify pgrst, 'reload schema';

-- ---------- 5. 驗證（可選） ----------
-- select policyname, cmd, qual
--   from pg_policies
--  where schemaname = 'public'
--    and tablename  = 'room_messages';
