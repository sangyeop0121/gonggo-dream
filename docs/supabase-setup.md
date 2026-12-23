# 실제 AI 체험 연결 안내 (비개발자용, 웹 대시보드만 사용)

2026-12-23 공식 문서 기준. 터미널은 쓰지 않습니다. **키·접근 코드·관리자 비밀번호는 대화창에 보내지 마세요.** Supabase 화면에만 적습니다.
화면의 글자는 Supabase가 바꿀 수 있습니다. 다르면 어떻게 보이는지만 알려 주세요.

| 준비 상태 | |
|---|---|
| 마친 것(사용자 확인) | Supabase 프로젝트 `gonggo-dream`, 전용 Gemini 키 발급, Secrets에 `GEMINI_API_KEY` 저장 |
| 남은 것 | 아래 1~8 |

## 1. 무료 등급 확인 (Google AI Studio)
1. <https://aistudio.google.com/projects> 에서 `gonggo-dream-assistant`의 등급이 **Free**인지 봅니다. 결제가 연결되어 있으면 멈추고 알려 주세요.
2. 한도는 이미 확인해 주셨습니다(2026-12-23). `gemini-3.5-flash-lite`: 1분 15회, 1분 250,000토큰, 하루 500회. 나중에 바뀌면 <https://aistudio.google.com/rate-limit> 에서 볼 수 있습니다.

## 2. 횟수 제한 표 만들기 (SQL Editor)
1. Supabase 왼쪽 메뉴 **SQL Editor** → 새 쿼리.
2. `supabase/ai-quota.sql` 전체를 붙여넣고 **Run**.
3. 아래 결과 표 5줄이 모두 **좋음**이면 됩니다. '문제 있음'이나 빨간 글씨가 나오면 다음으로 가지 마세요.

## 3. 비밀값 추가 (Edge Functions → Secrets)
| Key | Value | 용도 |
|---|---|---|
| `GEMINI_API_KEY` | (이미 저장함) | Gemini 부르기 |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | 쓸 모델. 여기만 바꾸면 교체됨 |
| `FREE_TIER_MODEL` | `gemini-3.5-flash-lite` (위와 **똑같이**) | "이 모델이 무료임을 내가 확인했다"는 표시. 다르거나 없으면 AI를 부르지 않음 |
| `TRIAL_ACCESS_CODE` | 직접 정한 12자 이상(20자 안팎의 무작위 영문·숫자 권장) | 시연용 접근 코드. 심사위원 등에게 따로 전달 |
| `AI_ENABLED` | 처음에는 `off` | 켜고 끄는 스위치. `on`일 때만 AI를 부름 |
| `DAILY_USER_LIMIT` | (선택) 넣지 않으면 10 | 한 사람 하루 횟수 |
| `DAILY_TOTAL_LIMIT` | (선택) 넣지 않으면 200 | 전체 하루 횟수. 지원서 초안과 STEP 11을 더한 수. 500을 넘겨 적어도 500까지만 |

`SUPABASE_`로 시작하는 값은 Supabase가 저절로 넣으므로 만들지 않습니다.

## 4. 서버 함수 만들기 (Edge Functions)
1. **Edge Functions** → **Deploy a new function** → **Via Editor**.
2. 함수 이름: `application-assistant`
3. 편집기에 있던 예시를 모두 지우고 `supabase/functions/application-assistant/index.ts` 전체를 붙여넣습니다.
4. **Deploy function**을 누릅니다.

## 5. 인증 설정
함수의 설정에서 **Verify JWT with legacy secret**을 **끕니다(OFF)**. Supabase도 '함수 안에서 직접 확인하는 경우 OFF'를 권합니다.
이 앱에는 로그인이 없어서, 대신 함수가 접근 코드·출처·하루 횟수를 직접 확인합니다. 화면 코드에는 어떤 키도 넣지 않습니다.

## 6. 함수 주소 확인
함수 화면에 나오는 주소를 복사합니다. 모양: `https://(프로젝트 번호).supabase.co/functions/v1/application-assistant`
이 주소는 비밀이 아니므로 대화창에 보내도 됩니다. 브라우저로 그냥 열었을 때 `{"v":1,"error":"origin"}`이 보이면 함수가 살아 있고, 바깥 접근을 거절하고 있다는 뜻입니다.

## 7. 화면과 연결
`ai-config.js`의 `url`에 함수 주소를, `plan`에 `'trial'`을 넣었습니다(2026-12-23). 배포를 승인해 `main`에 반영되면 앱에서 쓸 수 있습니다. `AI_ENABLED`가 `off`인 동안에는 '꺼 두었습니다'라고 안내하고 AI를 부르지 않습니다.

## 8. 실제로 켜기 전 마지막 확인
- [ ] 2의 결과가 모두 '좋음'
- [ ] `AI_ENABLED`가 `off`일 때 화면에서 [남은 횟수 확인]을 누르면 '꺼 두었습니다'가 나옴
- [ ] 일부러 틀린 접근 코드를 넣으면 거절됨(`AI_ENABLED`를 `on`으로 바꾼 뒤)
- [ ] 결제가 연결되지 않음
- [ ] 이용자가 모두 만 18세 이상임
- [ ] 가상 기업으로 딱 한 번 만들어 보고, 남은 횟수가 10 → 9로 줄어드는지 봄

## 9. 사용량 확인
SQL Editor에서 실행합니다.
```sql
select day as 날짜, n as 전체_횟수 from ai_private.day_total order by day desc limit 7;
select day as 날짜, kind as 기능, n as 횟수 from ai_private.day_kind order by day desc, kind limit 14;
```
Gemini 쪽 사용량은 <https://aistudio.google.com/rate-limit> 에서 봅니다. 이 앱의 하루도 Gemini와 똑같이 **미국 태평양시간 자정**에 바뀝니다. 한국시간으로 겨울에는 **오후 5시**, 서머타임 때는 **오후 4시**이며 저절로 바뀝니다. 본선 당일(12월 29일)에는 오후 5시입니다.

## 10. 바로 멈추기 (빠른 순서)
1. Secrets에서 `AI_ENABLED`를 `off`로 바꾸고 저장합니다. 다시 배포하지 않아도 적용됩니다.
2. 접근 코드가 퍼졌으면 `TRIAL_ACCESS_CODE`를 새 값으로 바꿉니다. 이때 사람별 횟수는 새로 세지만 전체 하루 한도는 그대로입니다.
3. 키가 새어 나갔다고 의심되면 Google AI Studio에서 그 키를 지웁니다.

## 알아 둘 점
- Supabase 무료 프로젝트는 1주일 동안 쓰지 않으면 멈춥니다. 본선 전날 한 번 열어 확인하세요.
- 사람별 10회는 브라우저의 무작위 번호로 셉니다. 저장 공간을 지우거나 다른 브라우저를 쓰면 새 사람으로 셉니다. 그래서 전체 200회와 접근 코드가 함께 막습니다.
- 접근 코드는 받은 사람이 다시 퍼뜨릴 수 있습니다. 시연이 끝나면 스위치를 끄세요.
- 이용이 몰리면 1분에 7번까지만 부르고 나머지는 '1분 뒤 다시'로 안내합니다. Gemini의 1분 한도(15회)를 넘지 않기 위해서입니다. 이때 횟수는 줄지 않습니다.

## 11. 서버 함수를 새 버전으로 바꾸기 (STEP 10-7·11 통합본)
초안 작성 지시문이 바뀌고 AI 모의 심사가 더해져 **서버 함수를 한 번 다시 등록해야 합니다.** 표(SQL)와 비밀값, 인증 설정, 함수 주소는 그대로입니다.
순서를 지켜 주세요. 화면을 먼저 공개하면 AI 요청이 '화면과 서버의 자료가 다르다'며 거절됩니다(이때 횟수는 줄지 않고, 직접 작성과 기본 점검은 그대로 됩니다).
1. Supabase → Edge Functions → **Secrets**에서 `AI_ENABLED`가 `off`인지 확인합니다.
2. Edge Functions → `application-assistant` → **Code**를 엽니다. 지금 코드를 메모장에 복사해 보관합니다(되돌릴 때 사용).
3. 편집기의 글을 모두 지우고, 저장소의 `supabase/functions/application-assistant/index.ts` **전체**를 붙여넣은 뒤 **Deploy updates**를 누릅니다.
4. 함수 설정의 **Verify JWT**가 꺼진 그대로인지 확인합니다(5번 참고).
5. 화면(`main`)을 반영하고 배포가 끝날 때까지 기다립니다.
6. `AI_ENABLED`를 `on`으로 바꾼 뒤, 화면에서 [남은 횟수 확인]을 눌러 숫자가 나오는지 봅니다(횟수를 쓰지 않습니다).
7. 초안 체험 1번, 모의 심사 체험 1번만 실제로 눌러 확인합니다(하루 횟수 2번 사용). 문제가 있으면 `off`로 되돌립니다.
- 되돌리기: `AI_ENABLED`를 `off`로 → 보관한 옛 코드를 다시 붙여넣기.
- 초안과 모의 심사는 하루 횟수(한 사람 10번, 전체 200번)를 함께 씁니다.
