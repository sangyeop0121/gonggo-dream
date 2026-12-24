-- 공고드림 · 회원 동의 기록과 회원 탈퇴
-- 쓰는 법: Supabase → SQL Editor → 새 쿼리에 이 파일 전체를 붙여넣고 [Run]. 여러 번 실행해도 됩니다. 이미 있는 자료를 지우지 않습니다.
-- 하는 일:
--   1) 동의 기록 표를 만듭니다(누가, 어느 판의 안내에, 언제 동의했는지).
--   2) 로그인한 본인의 줄만 보고 더할 수 있게 합니다. 고치기와 지우기는 아무 회원도 할 수 없습니다.
--   3) 본인 계정만 지우는 '탈퇴' 기능을 만듭니다. 계정을 지우면 그 사람의 동의 기록도 함께 지워집니다.
-- 이 파일의 'delete' 한 줄은 회원이 [탈퇴하기]를 눌렀을 때만 쓰입니다. 지금 실행해도 계정은 지워지지 않습니다.
-- 이미 있는 ai_private 표와 application-assistant 함수는 건드리지 않습니다.

begin;

-- 1) 동의 기록 표
create table if not exists public.member_consents (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade, -- 계정이 지워지면 함께 지워짐
  doc_version text not null,                      -- 동의한 안내의 판: '날짜' 또는 '날짜-판 번호'(예: 2026-12-24, 2026-12-24-2). 형식 제한은 아래 1-1)
  terms       boolean not null check (terms),     -- 필수 동의라서 '예'만 저장됨
  privacy     boolean not null check (privacy),
  age14       boolean not null check (age14),
  agreed_at   timestamptz not null default now(), -- 시각은 서버가 적음
  unique (user_id, doc_version)                   -- 두 번 눌러도 한 줄만
);

-- 1-1) 판의 형식 제한: '날짜'(제1판) 또는 '날짜-번호'(같은 날 바뀐 판). 이미 표가 있어도 이 제한으로 맞춥니다(지금 있는 줄은 모두 이 형식이라 지워지지 않음)
alter table public.member_consents drop constraint if exists member_consents_doc_version_check;
alter table public.member_consents add constraint member_consents_doc_version_check check (doc_version ~ '^\d{4}-\d{2}-\d{2}(-[1-9][0-9]*)?$');

-- 2) 본인 줄만
alter table public.member_consents enable row level security;
revoke all on public.member_consents from public, anon, authenticated;
grant select on public.member_consents to authenticated;
grant insert (doc_version, terms, privacy, age14) on public.member_consents to authenticated; -- 회원 번호와 시각은 직접 적을 수 없음

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'member_consents' and policyname = 'member reads own') then
    create policy "member reads own" on public.member_consents for select to authenticated using ((select auth.uid()) = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'member_consents' and policyname = 'member adds own') then
    create policy "member adds own" on public.member_consents for insert to authenticated with check ((select auth.uid()) = user_id);
  end if;
end $$;

-- 3) 탈퇴. p_me는 화면에 보이던 회원 번호이며, 서버가 로그인 정보로 확인한 본인과 다르면 아무것도 지우지 않습니다.
create or replace function public.delete_my_account(p_me uuid)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or p_me is distinct from me then raise exception 'not you' using errcode = '42501'; end if;
  delete from auth.users where id = me;
  if exists (select 1 from auth.users where id = me) or exists (select 1 from public.member_consents where user_id = me) then raise exception 'not deleted'; end if;
  return 'deleted';
end $$;
revoke all on function public.delete_my_account(uuid) from public, anon, authenticated;
grant execute on function public.delete_my_account(uuid) to authenticated;

commit;

-- 확인: 아래 결과가 모두 '좋음'이면 됩니다.
select '1. 본인 줄만 보는 보호(RLS)가 켜져 있음' as 확인할_것,
       case when (select relrowsecurity from pg_class where oid = 'public.member_consents'::regclass) then '좋음' else '문제 있음' end as 결과
union all
select '2. 규칙이 정확히 두 개(본인 읽기·본인 추가)',
       case when (select count(*) = 2 and bool_and(policyname in ('member reads own', 'member adds own') and roles = '{authenticated}') from pg_policies where schemaname = 'public' and tablename = 'member_consents') then '좋음' else '문제 있음' end
union all
select '3. 로그인하지 않은 사람은 볼 수도 쓸 수도 없음',
       case when has_any_column_privilege('anon', 'public.member_consents', 'select, insert, update') or has_table_privilege('anon', 'public.member_consents', 'delete') then '문제 있음' else '좋음' end
union all
select '4. 회원도 동의 기록을 고치거나 지울 수 없음',
       case when has_any_column_privilege('authenticated', 'public.member_consents', 'update') or has_table_privilege('authenticated', 'public.member_consents', 'delete, truncate')
              or has_column_privilege('authenticated', 'public.member_consents', 'user_id', 'insert') then '문제 있음' else '좋음' end
union all
select '5. 탈퇴 기능은 로그인한 사람만 부를 수 있음',
       case when has_function_privilege('authenticated', 'public.delete_my_account(uuid)', 'execute') and not has_function_privilege('anon', 'public.delete_my_account(uuid)', 'execute') then '좋음' else '문제 있음' end
union all
select '6. 탈퇴 기능이 계정을 지울 권한을 가지고 있음',
       case when has_table_privilege((select proowner from pg_proc where oid = 'public.delete_my_account(uuid)'::regprocedure), 'auth.users', 'delete') then '좋음' else '문제 있음' end
union all
select '7. 판의 형식 제한이 하나이고 날짜와 날짜-번호만 받음',
       case when (select count(*) = 1 and bool_and(position($p$doc_version ~ '^\d{4}-\d{2}-\d{2}(-[1-9][0-9]*)?$'$p$ in pg_get_constraintdef(oid)) > 0)
                  from pg_constraint where conrelid = 'public.member_consents'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%doc_version%')
            then '좋음' else '문제 있음' end
order by 1;
