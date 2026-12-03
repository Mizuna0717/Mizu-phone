-- ============================================================
--  Channel — Supabase schema（Phase 0 + Phase 2 Realtime）
--  在 Supabase Dashboard → SQL Editor 貼上整份執行（可重複執行）
--
--  ★ 全新專案（例如切回 rnhsuityufzkllaxflgw）就跑這一份，
--    已經包含 supabase/channel-phase2-realtime.sql 的全部內容。
--  ★ 已跑過舊版本檔的專案，只需補跑 channel-phase2-realtime.sql。
--
--  設計重點
--   • rooms         : 房間（6 碼邀請碼 invite_code 唯一）
--   • room_members  : 房間成員 + 「帶入的角色快照」
--                     （name / avatar / persona，跨裝置可見）
--   • room_messages : 房間訊息（Phase 2 Realtime 用）
--
--  權限模型（anon key 是公開的，因此一定要 RLS）
--   • rooms / room_members：登入者可讀（才能用邀請碼找房、計算人數）
--   • 寫入一律只能針對自己（host_user_id / user_id = auth.uid()）
--   • room_messages：只有房間成員能讀；只能以自己的身分寫入
--     （系統/AI 訊息允許 sender_user_id = null）
--
--  之後若要把「成員名單」鎖緊，可改成用 SECURITY DEFINER 的 RPC
--  （join_room_by_code / room_member_count）而不開放整表 SELECT。
-- ============================================================

-- ---------- 0. 依賴 ----------
create extension if not exists pgcrypto;

-- ---------- 1. rooms ----------
create table if not exists public.rooms (
  id            uuid primary key default gen_random_uuid(),
  invite_code   text not null unique,
  name          text not null,
  topic         text,
  host_user_id  uuid not null references auth.users(id) on delete cascade,
  status        text not null default 'ongoing' check (status in ('ongoing', 'ended')),
  max_members   int  not null default 8,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists rooms_invite_code_idx on public.rooms (invite_code);
create index if not exists rooms_host_idx        on public.rooms (host_user_id);
create index if not exists rooms_status_idx      on public.rooms (status);

-- ---------- 2. room_members ----------
create table if not exists public.room_members (
  id                uuid primary key default gen_random_uuid(),
  room_id           uuid not null references public.rooms(id) on delete cascade,
  user_id           uuid not null references auth.users(id) on delete cascade,
  display_name      text,
  user_avatar       text,              -- Phase 4：人類頭像（與角色頭像分開）
  character_id      text,
  character_name    text,
  character_avatar  text,
  character_persona text,
  status            text not null default 'active' check (status in ('active', 'left')),
  joined_at         timestamptz not null default now(),
  last_seen_at      timestamptz not null default now(),
  unique (room_id, user_id)
);

create index if not exists room_members_room_idx on public.room_members (room_id);
create index if not exists room_members_user_idx on public.room_members (user_id);

-- ---------- 3. room_messages ----------
create table if not exists public.room_messages (
  id              uuid primary key default gen_random_uuid(),
  room_id         uuid not null references public.rooms(id) on delete cascade,
  sender_user_id  uuid references auth.users(id) on delete set null,
  sender_type     text not null default 'human' check (sender_type in ('human', 'ai', 'system')),
  sender_name     text,              -- Phase 4：人類發言的暱稱（AI 看 character_name）
  sender_avatar   text,              -- Phase 4：人類發言的頭像
  character_id    text,
  character_name  text,
  character_avatar text,
  content         text not null default '',
  type            text not null default 'text',
  reply_to        uuid references public.room_messages(id) on delete set null,
  client_msg_id   text,              -- 防止重複送出（Phase 3 冪等）
  mention_char_ids text[],           -- ★ Phase 3：這則訊息 @ 了哪些角色（可多個）
  created_at      timestamptz not null default now()
);

create index if not exists room_messages_room_time_idx on public.room_messages (room_id, created_at);
create unique index if not exists room_messages_client_msg_idx
  on public.room_messages (room_id, client_msg_id)
  where client_msg_id is not null;

-- Phase 3：@ 提及查詢用（舊專案請跑 supabase/channel-phase3-mentions.sql）
alter table public.room_messages
  add column if not exists mention_char_ids text[];
create index if not exists room_messages_mention_gin_idx
  on public.room_messages using gin (mention_char_ids);

-- Phase 4：人類暱稱 / 頭像（舊專案請跑 supabase/channel-phase4-profile.sql）
alter table public.room_members  add column if not exists user_avatar  text;
alter table public.room_messages add column if not exists sender_name  text;
alter table public.room_messages add column if not exists sender_avatar text;

-- ---------- 4. updated_at 自動更新 ----------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists rooms_touch_updated_at on public.rooms;
create trigger rooms_touch_updated_at
  before update on public.rooms
  for each row execute function public.touch_updated_at();

-- ---------- 5. 成員判斷（SECURITY DEFINER，避免 RLS 遞迴） ----------
-- 寫入用：必須是「還在房間裡」的成員（status='active'）
create or replace function public.is_room_member(p_room uuid)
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
       and m.status  = 'active'
  );
$$;

-- Phase 6：讀取用 —— 只要「曾是成員」就算（已離開 → History 唯讀）
--   舊專案請跑 supabase/channel-phase6-history.sql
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

-- ---------- 6. 啟用 RLS ----------
alter table public.rooms         enable row level security;
alter table public.room_members  enable row level security;
alter table public.room_messages enable row level security;

-- ---------- 7. Grants（SQL Editor 建表不會自動授權給 API 角色） ----------
grant select, insert, update, delete on public.rooms         to authenticated;
grant select, insert, update, delete on public.room_members  to authenticated;
grant select, insert, update, delete on public.room_messages to authenticated;

-- ---------- 8. Policies：rooms ----------
drop policy if exists rooms_select_authed on public.rooms;
create policy rooms_select_authed on public.rooms
  for select to authenticated
  using (auth.uid() is not null);

drop policy if exists rooms_insert_own on public.rooms;
create policy rooms_insert_own on public.rooms
  for insert to authenticated
  with check (host_user_id = auth.uid());

drop policy if exists rooms_update_own on public.rooms;
create policy rooms_update_own on public.rooms
  for update to authenticated
  using (host_user_id = auth.uid())
  with check (host_user_id = auth.uid());

drop policy if exists rooms_delete_own on public.rooms;
create policy rooms_delete_own on public.rooms
  for delete to authenticated
  using (host_user_id = auth.uid());

-- ---------- 9. Policies：room_members ----------
drop policy if exists room_members_select_authed on public.room_members;
create policy room_members_select_authed on public.room_members
  for select to authenticated
  using (auth.uid() is not null);

drop policy if exists room_members_insert_own on public.room_members;
create policy room_members_insert_own on public.room_members
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists room_members_update_own on public.room_members;
create policy room_members_update_own on public.room_members
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists room_members_delete_own on public.room_members;
create policy room_members_delete_own on public.room_members
  for delete to authenticated
  using (user_id = auth.uid());

-- ---------- 10. Policies：room_messages ----------
-- Phase 6：讀取放寬到「曾是成員」（已離開的房間仍可唯讀瀏覽 History）
drop policy if exists room_messages_select_member on public.room_messages;
create policy room_messages_select_member on public.room_messages
  for select to authenticated
  using (public.is_room_participant(room_id));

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

drop policy if exists room_messages_delete_own on public.room_messages;
create policy room_messages_delete_own on public.room_messages
  for delete to authenticated
  using (sender_user_id = auth.uid());

-- ---------- 11. Realtime ----------
-- 讓 UPDATE/DELETE 事件帶完整資料（Presence/Broadcast 不需要）
alter table public.room_messages replica identity full;
alter table public.room_members  replica identity full;
alter table public.rooms         replica identity full;

grant execute on function public.is_room_member(uuid) to authenticated;
grant execute on function public.is_room_participant(uuid) to authenticated;   -- Phase 6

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
    -- 房間狀態（主持人 End room）→ 其他人即時收到
    begin
      alter publication supabase_realtime add table public.rooms;
    exception when duplicate_object then null;
    end;
  end if;
end $$;

-- 若上面這塊沒有生效（pubname 不存在），代表該專案還沒啟用 Realtime：
--   Dashboard → Database → Replication → supabase_realtime 開啟，
--   或手動執行：
--   create publication supabase_realtime
--     for table public.rooms, public.room_members, public.room_messages;

-- ============================================================
--  12. 驗證（執行後看結果，兩段都要符合預期）
-- ============================================================

-- (a) 三張表都存在，且 in_realtime 全為 true
select c.relname as table_name,
       exists (select 1 from pg_publication_tables p
                where p.pubname = 'supabase_realtime'
                  and p.schemaname = 'public'
                  and p.tablename = c.relname) as in_realtime
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public'
   and c.relname in ('rooms', 'room_members', 'room_messages')
 order by c.relname;

-- (b) RLS 政策清單（每個表都應有 select / insert / update / delete 之類的政策）
select tablename, policyname, cmd
  from pg_policies
 where schemaname = 'public'
   and tablename in ('rooms', 'room_members', 'room_messages')
 order by tablename, cmd, policyname;

-- ============================================================
--  完成。回前端重新整理即可建立 / 加入房間。
--  （Realtime 訊息需 Phase 2 前端程式碼配合，已包含在 js/channel.js）
-- ============================================================

