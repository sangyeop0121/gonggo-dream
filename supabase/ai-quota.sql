-- 공고드림 · AI 이용 횟수 통합 관리 (지원서 초안과 앞으로의 AI 모의 심사위원이 같은 한도를 나눠 씀)
-- 쓰는 법: Supabase 대시보드 → SQL Editor → 새 쿼리에 이 파일 전체를 붙여넣고 [Run]. 여러 번 실행해도 됩니다.
-- 저장하는 것: 날짜, 기능 이름, 무작위 번호를 바꾼 값, 횟수뿐입니다. 지원서·답변·AI 결과·이름·IP 주소는 저장하지 않습니다.
-- 하루의 기준: Gemini 무료 한도와 같은 '미국 태평양시간 자정'. 한국시간으로 겨울 오후 5시, 서머타임 때 오후 4시이며 저절로 바뀝니다.
-- 한도 숫자는 여기가 아니라 서버 설정(Secrets)에서 정합니다. 표는 바깥에서 볼 수 없는 별도 공간(ai_private)에 둡니다.

begin;

create schema if not exists ai_private;
revoke all on schema ai_private from public, anon, authenticated, service_role;

create table if not exists ai_private.day_total ( -- 하루 전체(모든 기능을 더한 수)
  day date primary key,
  n   integer not null default 0 check (n >= 0),
  minute_at timestamptz,                     -- 1분 한도를 세기 시작한 때
  minute_n  integer not null default 0 check (minute_n >= 0)
);
create table if not exists ai_private.day_kind ( -- 기능별로 몇 번 썼는지(확인용)
  day date not null, kind text not null, n integer not null default 0 check (n >= 0),
  primary key (day, kind)
);
create table if not exists ai_private.day_user ( -- 한 사람의 하루(모든 기능을 더한 수)
  day date not null,
  who text not null check (who ~ '^[0-9a-f]{64}$'),
  n   integer not null default 0 check (n >= 0),
  busy_until timestamptz,
  primary key (day, who)
);
alter table ai_private.day_total enable row level security;
alter table ai_private.day_kind  enable row level security;
alter table ai_private.day_user  enable row level security;
-- 정책을 하나도 만들지 않았으므로, 표를 직접 읽거나 쓸 수 있는 바깥 역할은 없습니다.
revoke all on all tables in schema ai_private from public, anon, authenticated, service_role;

-- Gemini의 하루(태평양시간 날짜)와, 그 하루가 끝나는 때. 서머타임은 시간대 이름이 알아서 처리한다.
create or replace function ai_private.day_of(p_at timestamptz) returns date
language sql stable set search_path = '' as $$ select (p_at at time zone 'America/Los_Angeles')::date $$;
create or replace function ai_private.next_reset(p_at timestamptz) returns timestamptz
language sql stable set search_path = '' as $$ select ((ai_private.day_of(p_at) + 1)::timestamp at time zone 'America/Los_Angeles') $$;

-- 셈의 본체. 시각을 밖에서 받는 것은 자정·서머타임 시험을 위해서이며, 바깥 역할은 부를 수 없습니다.
create or replace function ai_private.take_at(p_kind text, p_who text, p_user_limit integer, p_total_limit integer, p_minute_limit integer, p_at timestamptz)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  d     date := ai_private.day_of(p_at);
  u_max integer := greatest(coalesce(p_user_limit, 0), 0);     -- 값이 없으면 0(아무도 못 씀)
  t_max integer := greatest(coalesce(p_total_limit, 0), 0);
  m_max integer := greatest(coalesce(p_minute_limit, 0), 0);
  t integer; m integer; m_at timestamptz; u integer; b timestamptz; why text;
begin
  if p_who is null or p_who !~ '^[0-9a-f]{64}$' then raise exception 'bad who'; end if;
  if p_kind is null or p_kind not in ('assist', 'judge') then raise exception 'bad kind'; end if;   -- assist 지원서 초안, judge 모의 심사위원(STEP 11에서 쓸 이름)
  insert into ai_private.day_total(day) values (d) on conflict (day) do nothing;
  select n, minute_n, minute_at into t, m, m_at from ai_private.day_total where day = d for update;   -- 오늘 줄을 잠근다: 동시에 와도 하나씩 센다
  if m_at is null or p_at >= m_at + interval '60 seconds' then m := 0; m_at := p_at; end if;
  select n, busy_until into u, b from ai_private.day_user where day = d and who = p_who;
  u := coalesce(u, 0);
  why := case when t >= t_max then 'total' when u >= u_max then 'user' when b > p_at then 'running' when m >= m_max then 'minute' end;
  if why is null then
    t := t + 1; u := u + 1;
    update ai_private.day_total set n = t, minute_n = m + 1, minute_at = m_at where day = d;
    insert into ai_private.day_kind(day, kind, n) values (d, p_kind, 1)
      on conflict (day, kind) do update set n = ai_private.day_kind.n + 1;
    insert into ai_private.day_user(day, who, n, busy_until) values (d, p_who, 1, p_at + interval '100 seconds')
      on conflict (day, who) do update set n = ai_private.day_user.n + 1, busy_until = excluded.busy_until;
    delete from ai_private.day_user  where day < d - 7;    -- 지난 기록은 사람별 7일, 합계 60일 뒤 지운다
    delete from ai_private.day_total where day < d - 60;
    delete from ai_private.day_kind  where day < d - 60;
  end if;
  return json_build_object('ok', why is null, 'why', why, 'user_left', greatest(u_max - u, 0), 'total_left', greatest(t_max - t, 0), 'reset_at', ai_private.next_reset(p_at));
end $$;

-- 1) AI를 부르기 전에 한 번 차감한다. ok가 true일 때만 AI를 부른다.
create or replace function public.ai_quota_take(p_kind text, p_who text, p_user_limit integer, p_total_limit integer, p_minute_limit integer)
returns json language sql volatile security definer set search_path = '' as $$
  select ai_private.take_at(p_kind, p_who, p_user_limit, p_total_limit, p_minute_limit, pg_catalog.clock_timestamp());
$$;

-- 2) 처리가 끝났음을 알린다(횟수는 돌려주지 않는다).
create or replace function public.ai_quota_done(p_who text)
returns void language sql volatile security definer set search_path = '' as $$
  update ai_private.day_user set busy_until = null where who = p_who and busy_until is not null;
$$;

-- 3) 남은 횟수만 본다(차감하지 않는다).
create or replace function public.ai_quota_left(p_who text, p_user_limit integer, p_total_limit integer)
returns json language sql stable security definer set search_path = '' as $$
  with k as (select ai_private.day_of(pg_catalog.now()) as d)
  select json_build_object(
    'user_left',  greatest(greatest(coalesce(p_user_limit, 0), 0)  - coalesce((select n from ai_private.day_user  where day = k.d and who = p_who), 0), 0),
    'total_left', greatest(greatest(coalesce(p_total_limit, 0), 0) - coalesce((select n from ai_private.day_total where day = k.d), 0), 0),
    'reset_at', ai_private.next_reset(pg_catalog.now()))
  from k;
$$;

-- 새 함수는 처음에 누구나 부를 수 있으므로, 모두 거두고 서버(service_role)에만 준다.
revoke all on all functions in schema ai_private from public, anon, authenticated, service_role;
revoke all on function public.ai_quota_take(text, text, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.ai_quota_left(text, integer, integer) from public, anon, authenticated;
revoke all on function public.ai_quota_done(text)                   from public, anon, authenticated;
grant execute on function public.ai_quota_take(text, text, integer, integer, integer) to service_role;
grant execute on function public.ai_quota_left(text, integer, integer) to service_role;
grant execute on function public.ai_quota_done(text)                   to service_role;

commit;

-- 확인: 아래 결과가 모두 '좋음'이면 됩니다.
select '바깥 사용자는 횟수 함수를 부를 수 없음' as 확인할_것,
       case when has_function_privilege('anon', 'public.ai_quota_take(text,text,integer,integer,integer)', 'execute')
              or has_function_privilege('authenticated', 'public.ai_quota_take(text,text,integer,integer,integer)', 'execute') then '문제 있음' else '좋음' end as 결과
union all
select '바깥 사용자는 표를 볼 수 없음',
       case when has_schema_privilege('anon', 'ai_private', 'usage') or has_table_privilege('anon', 'ai_private.day_user', 'select')
              or has_table_privilege('authenticated', 'ai_private.day_user', 'select') then '문제 있음' else '좋음' end
union all
select '서버 함수는 셀 수 있음',
       case when has_function_privilege('service_role', 'public.ai_quota_take(text,text,integer,integer,integer)', 'execute') then '좋음' else '문제 있음' end
union all
select '행 단위 보호(RLS)가 켜져 있음',
       case when (select bool_and(relrowsecurity) from pg_class where oid in ('ai_private.day_total'::regclass, 'ai_private.day_kind'::regclass, 'ai_private.day_user'::regclass)) then '좋음' else '문제 있음' end
union all
select '서머타임이 반영됨(겨울 17시·여름 16시)',
       case when to_char(ai_private.next_reset('2027-01-10 12:00+00') at time zone 'Asia/Seoul', 'HH24:MI') = '17:00'
             and to_char(ai_private.next_reset('2027-07-10 12:00+00') at time zone 'Asia/Seoul', 'HH24:MI') = '16:00' then '좋음' else '문제 있음' end;
