-- 공고드림 · 회원 2명 분리 시험
-- 쓰는 법: 시험용 구글 계정 2개로 가입한 뒤, SQL Editor의 새 쿼리에 이 파일 전체를 붙여넣고 [Run].
-- 하는 일: 가장 최근에 동의한 회원 두 명(계정1, 계정2)을 골라, 서버 안에서 각자의 권한으로 서로의 기록을 보고·고치고·지우려 해 봅니다.
--          마지막에 계정1의 탈퇴도 해 보고 계정2가 그대로인지 봅니다.
-- 안전: 시험이 끝나면 한 일을 모두 되돌립니다. 실제 계정과 기록은 하나도 바뀌지 않습니다. 이메일도 표시하지 않습니다.

select set_config('gonggo.member_test', '', false);

do $test$
declare
  a uuid; b uuid; n integer; before_all integer; res jsonb := '[]'; got text;
begin
  select user_id into a from public.member_consents group by user_id order by max(agreed_at) desc, user_id limit 1;
  select user_id into b from public.member_consents where user_id <> a group by user_id order by max(agreed_at) desc, user_id limit 1;
  if a is null or b is null then
    perform set_config('gonggo.member_test', '[{"n":0,"what":"동의를 마친 회원이 2명 필요합니다. 계정 2개로 가입한 뒤 다시 실행하세요","ok":false}]', false); return;
  end if;
  select count(*) into before_all from auth.users;
  begin
    -- 계정1로 로그인한 것과 같은 상태
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', a::text, true), set_config('role', 'authenticated', true);
    select count(*) into n from public.member_consents where user_id = a;   res := res || jsonb_build_object('n', 1, 'what', '계정1: 내 동의 기록이 보임', 'ok', n > 0);
    select count(*) into n from public.member_consents where user_id <> a;  res := res || jsonb_build_object('n', 2, 'what', '계정1: 다른 사람의 기록이 보이지 않음', 'ok', n = 0);
    begin insert into public.member_consents(user_id, doc_version, terms, privacy, age14) values (b, '2000-01-01', true, true, true); got := '됨'; exception when insufficient_privilege then got := '막힘'; end;
    res := res || jsonb_build_object('n', 3, 'what', '계정1: 계정2의 이름으로 기록을 더할 수 없음', 'ok', got = '막힘');
    begin update public.member_consents set doc_version = '2000-01-02' where user_id = b; got := '됨'; exception when insufficient_privilege then got := '막힘'; end;
    res := res || jsonb_build_object('n', 4, 'what', '계정1: 계정2의 기록을 고칠 수 없음', 'ok', got = '막힘');
    begin delete from public.member_consents where user_id = b; got := '됨'; exception when insufficient_privilege then got := '막힘'; end;
    res := res || jsonb_build_object('n', 5, 'what', '계정1: 계정2의 기록을 지울 수 없음', 'ok', got = '막힘');
    begin perform public.delete_my_account(b); got := '됨'; exception when insufficient_privilege then got := '막힘'; end;
    res := res || jsonb_build_object('n', 6, 'what', '계정1: 계정2의 계정을 탈퇴시킬 수 없음', 'ok', got = '막힘');
    -- 계정2로 바꿔서 반대쪽도
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', b::text, true);
    select count(*) filter (where user_id = b), count(*) filter (where user_id <> b) into n, before_all from public.member_consents;
    res := res || jsonb_build_object('n', 7, 'what', '계정2: 내 기록만 보이고 계정1의 기록은 보이지 않음', 'ok', n > 0 and before_all = 0);
    -- 로그인하지 않은 사람
    perform set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('request.jwt.claim.sub', '', true), set_config('role', 'anon', true);
    begin select count(*) into n from public.member_consents; got := '됨'; exception when insufficient_privilege then got := '막힘'; end;
    res := res || jsonb_build_object('n', 8, 'what', '비회원: 동의 기록을 볼 수 없음', 'ok', got = '막힘');
    begin perform public.delete_my_account(a); got := '됨'; exception when insufficient_privilege then got := '막힘'; end;
    res := res || jsonb_build_object('n', 9, 'what', '비회원: 탈퇴 기능을 부를 수 없음', 'ok', got = '막힘');
    -- 계정1의 탈퇴(아래에서 되돌림)
    perform set_config('role', 'none', true);
    select count(*) into before_all from auth.users;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', a::text, true), set_config('role', 'authenticated', true);
    got := public.delete_my_account(a);
    perform set_config('role', 'none', true);
    res := res || jsonb_build_object('n', 10, 'what', '계정1: 탈퇴하면 계정과 동의 기록이 함께 지워짐', 'ok', got = 'deleted' and not exists (select 1 from auth.users where id = a) and not exists (select 1 from public.member_consents where user_id = a));
    res := res || jsonb_build_object('n', 11, 'what', '계정2: 계정과 동의 기록이 그대로임(지워진 계정은 1개뿐)', 'ok', exists (select 1 from auth.users where id = b) and exists (select 1 from public.member_consents where user_id = b) and (select count(*) from auth.users) = before_all - 1);
    raise exception 'undo' using errcode = 'GG001'; -- 여기까지 한 일을 모두 되돌린다
  exception when sqlstate 'GG001' then null;
  end;
  res := res || jsonb_build_object('n', 12, 'what', '시험을 되돌려 두 계정이 모두 남아 있음', 'ok', (select count(*) from auth.users where id in (a, b)) = 2 and (select count(distinct user_id) from public.member_consents where user_id in (a, b)) = 2);
  perform set_config('gonggo.member_test', res::text, false);
end $test$;

select x.n as 번호, x.what as 확인한_것, case when x.ok then '좋음' else '문제 있음' end as 결과
from jsonb_to_recordset(coalesce(nullif(current_setting('gonggo.member_test', true), ''), '[{"n":0,"what":"시험이 끝까지 돌지 않았습니다","ok":false}]')::jsonb) as x(n integer, what text, ok boolean) order by x.n;
