-- 공고드림 · 회원 자료(기업 프로필·스크랩·지원서) 저장
-- 쓰는 법: Supabase → SQL Editor → 새 쿼리에 이 파일 전체를 붙여넣고 [Run]. 여러 번 실행해도 됩니다. 이미 있는 자료를 지우지 않습니다.
-- 하는 일:
--   1) 회원 자료 표(member_items)를 만듭니다. 계정이 지워지면 그 사람의 자료도 함께 지워집니다.
--   2) 로그인한 본인의 줄만 읽고, 더하고, 고치고, 지울 수 있게 합니다.
--   3) 고칠 때마다 서버가 저장 번호(ver)를 1씩 올립니다. 두 기기가 서로 덮어쓰지 않게 하는 번호입니다.
--   4) 한 사람이 저장할 수 있는 양을 제한합니다(한 건 2MB, 5,000건, 모두 합쳐 20MB).
-- 동의 기록 표(member_consents), 탈퇴 기능, ai_private 표, application-assistant 함수는 건드리지 않습니다.

begin;

create table if not exists public.member_items (
  user_id    uuid    not null default auth.uid() references auth.users(id) on delete cascade, -- 계정이 지워지면 함께 지워짐
  kind       text    not null check (kind in ('profile', 'scrap', 'app')),
  item_id    text    not null check (char_length(item_id) between 1 and 300),
  body       jsonb,                              -- 내용. 지운 자료는 비워 둔다
  deleted    boolean not null default false,     -- '지웠음' 표시. 다른 기기에서 되살아나지 않게 한다
  ver        bigint  not null default 1,         -- 저장 번호. 서버만 적는다
  size       integer not null default 0,         -- 내용의 크기(바이트). 서버만 적는다
  updated_at timestamptz not null default now(), -- 시각도 서버가 적는다
  primary key (user_id, kind, item_id),
  check (case when deleted then body is null else body is not null and jsonb_typeof(body) = 'object' end),
  check (size <= 2000000)
);

create or replace function public.member_items_stamp()
returns trigger language plpgsql set search_path = '' as $$
declare n bigint; total bigint;
begin
  new.ver := case when tg_op = 'INSERT' then 1 else old.ver + 1 end;
  new.updated_at := now();
  new.size := coalesce(octet_length(new.body::text), 0);
  if tg_op = 'INSERT' or new.size > old.size then
    select count(*), coalesce(sum(i.size), 0) into n, total from public.member_items i
      where i.user_id = new.user_id and not (i.kind = new.kind and i.item_id = new.item_id);
    if n >= 5000 or total + new.size > 20000000 then raise exception 'member storage limit' using errcode = '54000'; end if;
  end if;
  return new;
end $$;
revoke all on function public.member_items_stamp() from public, anon, authenticated;
create or replace trigger member_items_stamp before insert or update on public.member_items for each row execute function public.member_items_stamp();

alter table public.member_items enable row level security;
revoke all on public.member_items from public, anon, authenticated;
grant select, delete on public.member_items to authenticated;
grant insert (user_id, kind, item_id, body, deleted) on public.member_items to authenticated; -- 저장 번호와 시각은 직접 적을 수 없음
grant update (body, deleted) on public.member_items to authenticated;                         -- 주인과 번호는 바꿀 수 없음

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'member_items' and policyname = 'member reads own items') then
    create policy "member reads own items" on public.member_items for select to authenticated using ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'member_items' and policyname = 'member adds own items') then
    create policy "member adds own items" on public.member_items for insert to authenticated with check ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'member_items' and policyname = 'member edits own items') then
    create policy "member edits own items" on public.member_items for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'member_items' and policyname = 'member deletes own items') then
    create policy "member deletes own items" on public.member_items for delete to authenticated using ((select auth.uid()) = user_id);
  end if;
end $$;

commit;

-- 확인: 아래 결과가 모두 '좋음'이면 됩니다.
select '1. 본인 줄만 보는 보호(RLS)가 켜져 있음' as 확인할_것,
       case when (select relrowsecurity from pg_class where oid = 'public.member_items'::regclass) then '좋음' else '문제 있음' end as 결과
union all
select '2. 규칙이 정확히 네 개(본인 읽기·더하기·고치기·지우기)',
       case when (select count(*) = 4 and count(distinct cmd) = 4 and bool_and(roles = '{authenticated}' and policyname like 'member % own items' and coalesce(qual, with_check) like '%auth.uid()%user_id%') from pg_policies where schemaname = 'public' and tablename = 'member_items') then '좋음' else '문제 있음' end
union all
select '3. 로그인하지 않은 사람은 아무것도 할 수 없음',
       case when has_any_column_privilege('anon', 'public.member_items', 'select, insert, update') or has_table_privilege('anon', 'public.member_items', 'delete, truncate') then '문제 있음' else '좋음' end
union all
select '4. 회원도 주인·저장 번호·시각은 바꿀 수 없음',
       case when has_column_privilege('authenticated', 'public.member_items', 'user_id', 'update') or has_column_privilege('authenticated', 'public.member_items', 'ver', 'insert, update') or has_column_privilege('authenticated', 'public.member_items', 'updated_at', 'insert, update') or has_table_privilege('authenticated', 'public.member_items', 'truncate') then '문제 있음' else '좋음' end
union all
select '5. 계정이 지워지면 자료도 함께 지워짐',
       case when exists (select 1 from pg_constraint where conrelid = 'public.member_items'::regclass and confrelid = 'auth.users'::regclass and contype = 'f' and confdeltype = 'c') then '좋음' else '문제 있음' end
union all
select '6. 저장 번호를 서버가 매김',
       case when exists (select 1 from pg_trigger where tgrelid = 'public.member_items'::regclass and tgname = 'member_items_stamp' and tgenabled = 'O') then '좋음' else '문제 있음' end
order by 1;
