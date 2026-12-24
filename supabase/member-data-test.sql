-- 공고드림 · 회원 자료 분리 시험
-- 쓰는 법: member-data.sql을 실행한 뒤, 시험용 구글 계정 2개로 가입한 상태에서 SQL Editor의 새 쿼리에 이 파일 전체를 붙여넣고 [Run].
-- 하는 일: 가장 최근에 동의한 회원 두 명(계정1, 계정2)을 골라, 서버 안에서 각자의 권한으로 시험용 자료를 넣고 서로 보고·고치고·지우려 해 봅니다.
-- 안전: 시험이 끝나면 한 일을 모두 되돌립니다. 실제 계정과 자료는 하나도 바뀌지 않습니다. 이메일과 자료의 내용도 표시하지 않습니다.

select set_config('gonggo.data_test', '', false);

do $test$
declare
  a uuid; b uuid; n integer; m integer; v bigint; rows_before bigint; res jsonb := '[]'; got text; t constant text := 'test:member-data';
begin
  select user_id into a from public.member_consents group by user_id order by max(agreed_at) desc, user_id limit 1;
  select user_id into b from public.member_consents where user_id <> a group by user_id order by max(agreed_at) desc, user_id limit 1;
  if a is null or b is null then
    perform set_config('gonggo.data_test', '[{"n":0,"what":"동의를 마친 회원이 2명 필요합니다. 계정 2개로 가입한 뒤 다시 실행하세요","ok":false}]', false); return;
  end if;
  select count(*) into rows_before from public.member_items;
  begin
    -- 계정2의 자료를 하나 만들어 둔다
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', b::text, true), set_config('role', 'authenticated', true);
    insert into public.member_items(user_id, kind, item_id, body) values (b, 'app', t, '{"who":"b"}');
    -- 계정1로 바꾼다
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', a::text, true);
    insert into public.member_items(user_id, kind, item_id, body) values (a, 'app', t, '{"who":"a"}') returning ver into v;
    select count(*) into n from public.member_items where item_id = t and body->>'who' = 'a';
    res := res || jsonb_build_object('n', 1, 'what', '계정1: 내 자료를 넣고 읽을 수 있음(저장 번호 1)', 'ok', n = 1 and v = 1);
    select count(*) into n from public.member_items where user_id <> a;
    res := res || jsonb_build_object('n', 2, 'what', '계정1: 다른 사람의 자료가 보이지 않음', 'ok', n = 0);
    begin insert into public.member_items(user_id, kind, item_id, body) values (b, 'app', t || '2', '{}'); got := '됨'; exception when insufficient_privilege then got := '막힘'; end;
    res := res || jsonb_build_object('n', 3, 'what', '계정1: 계정2의 이름으로 자료를 더할 수 없음', 'ok', got = '막힘');
    update public.member_items set body = '{"who":"x"}' where user_id = b; get diagnostics n = row_count;
    res := res || jsonb_build_object('n', 4, 'what', '계정1: 계정2의 자료를 고칠 수 없음', 'ok', n = 0);
    delete from public.member_items where user_id = b; get diagnostics n = row_count;
    res := res || jsonb_build_object('n', 5, 'what', '계정1: 계정2의 자료를 지울 수 없음', 'ok', n = 0);
    begin update public.member_items set user_id = b where item_id = t; got := '됨'; exception when insufficient_privilege then got := '막힘'; end;
    res := res || jsonb_build_object('n', 6, 'what', '계정1: 내 자료의 주인을 계정2로 바꿀 수 없음', 'ok', got = '막힘');
    begin update public.member_items set ver = 99 where item_id = t; got := '됨'; exception when insufficient_privilege then got := '막힘'; end;
    res := res || jsonb_build_object('n', 7, 'what', '계정1: 저장 번호를 직접 바꿀 수 없음', 'ok', got = '막힘');
    update public.member_items set body = '{"who":"a","x":1}' where item_id = t and ver = 1; get diagnostics n = row_count;
    update public.member_items set body = '{"who":"a","x":2}' where item_id = t and ver = 1; get diagnostics m = row_count;
    res := res || jsonb_build_object('n', 8, 'what', '두 기기가 같은 번호로 저장하면 먼저 온 것만 저장되고 덮어쓰지 않음', 'ok', n = 1 and m = 0 and (select ver = 2 and body->>'x' = '1' from public.member_items where item_id = t));
    update public.member_items set body = null, deleted = true where item_id = t and ver = 2;
    res := res || jsonb_build_object('n', 9, 'what', '지우면 내용은 없어지고 지웠다는 표시만 남음', 'ok', (select deleted and body is null and size = 0 and ver = 3 from public.member_items where item_id = t));
    begin insert into public.member_items(user_id, kind, item_id, body) values (a, 'app', t || 'big', jsonb_build_object('x', repeat('a', 2000001))); got := '됨'; exception when check_violation or program_limit_exceeded then got := '막힘'; end;
    res := res || jsonb_build_object('n', 10, 'what', '너무 큰 자료(2MB 넘음)는 받지 않음', 'ok', got = '막힘');
    delete from public.member_items where item_id = t; get diagnostics n = row_count;
    res := res || jsonb_build_object('n', 11, 'what', '계정1: 내 자료는 지울 수 있음', 'ok', n = 1);
    insert into public.member_items(user_id, kind, item_id, body) values (a, 'app', t, '{"who":"a"}');
    -- 계정2: 그대로인지
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', b::text, true);
    select count(*) filter (where item_id = t and body->>'who' = 'b' and ver = 1), count(*) filter (where user_id <> b) into n, m from public.member_items;
    res := res || jsonb_build_object('n', 12, 'what', '계정2: 내 자료가 그대로이고 계정1의 자료는 보이지 않음', 'ok', n = 1 and m = 0);
    -- 로그인하지 않은 사람
    perform set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('request.jwt.claim.sub', '', true), set_config('role', 'anon', true);
    begin select count(*) into n from public.member_items; got := '됨'; exception when insufficient_privilege then got := '막힘'; end;
    res := res || jsonb_build_object('n', 13, 'what', '비회원: 자료를 볼 수 없음', 'ok', got = '막힘');
    begin insert into public.member_items(user_id, kind, item_id, body) values (a, 'app', t || '3', '{}'); got := '됨'; exception when insufficient_privilege then got := '막힘'; end;
    res := res || jsonb_build_object('n', 14, 'what', '비회원: 자료를 넣을 수 없음', 'ok', got = '막힘');
    -- 계정1의 탈퇴(아래에서 되돌림)
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', a::text, true), set_config('role', 'authenticated', true);
    got := public.delete_my_account(a);
    perform set_config('role', 'none', true);
    res := res || jsonb_build_object('n', 15, 'what', '계정1: 탈퇴하면 저장한 자료도 함께 지워짐', 'ok', got = 'deleted' and not exists (select 1 from public.member_items where user_id = a));
    res := res || jsonb_build_object('n', 16, 'what', '계정2: 계정1이 탈퇴해도 자료가 그대로임', 'ok', exists (select 1 from public.member_items where user_id = b and item_id = t and body->>'who' = 'b'));
    raise exception 'undo' using errcode = 'GG001'; -- 여기까지 한 일을 모두 되돌린다
  exception when sqlstate 'GG001' then null;
  end;
  res := res || jsonb_build_object('n', 17, 'what', '시험을 되돌려 계정과 자료가 처음과 같음', 'ok', (select count(*) from auth.users where id in (a, b)) = 2 and (select count(*) from public.member_items) = rows_before and not exists (select 1 from public.member_items where item_id like t || '%'));
  perform set_config('gonggo.data_test', res::text, false);
end $test$;

select x.n as 번호, x.what as 확인한_것, case when x.ok then '좋음' else '문제 있음' end as 결과
from jsonb_to_recordset(coalesce(nullif(current_setting('gonggo.data_test', true), ''), '[{"n":0,"what":"시험이 끝까지 돌지 않았습니다","ok":false}]')::jsonb) as x(n integer, what text, ok boolean) order by x.n;
