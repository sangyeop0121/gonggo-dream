# 지원서 AI 중간 서버 (STEP 10-5: `trial` 코드와 모의 시험을 마치고 사용자가 올린 Supabase 함수의 주소를 연결함. 실제 AI 호출은 아직 하지 않음)

화면(브라우저) → **중간 서버** → AI 회사. 인증키는 중간 서버의 비밀값에만 둔다. 공고 분석 AI와 키·프로젝트·한도를 나눈다.

## 연결할 때 바꾸는 곳
`ai-config.js`의 `url`, `plan`, `company`(받는 회사), `keep`(보관 기간). 하나라도 비면 앱은 보내지 않는다.

| plan | 뜻 | 실제 지원서 |
|---|---|---|
| `off` | 끔 | 보내지 않음 |
| `trial` | 무료 AI, 가상 자료만(지금) | 앱이 막음 |
| `real` | 유료 AI, 보낼 때마다 동의 | 고른 정보만 보냄 |

## 요청과 응답
형식은 `ai-client.js` 맨 위 주석, 응답 모양은 `ai-rules.js`의 `REPLY_SCHEMA`. 서버는 요청(자료)만 받고, 지시문은 `promptOf()`로 서버가 직접 만든다.
상태 번호: 401·403 거절, 408·504 시간 초과, 413 너무 큼, 429 사용량 초과, 그 밖의 5xx 서버 문제.

## 서버가 지킬 것
1. 무료 체험(`trial`)은 **본문을 받지 않는다.** 화면은 체험 이름(`기업`/`청년`)과 작성 방식만 보내고, 가상 자료는 서버에 둔 것을 쓴다. 그 밖의 내용이 오면 거절한다. 화면의 표시(가상이라는 말)는 믿지 않는다. 화면은 `ai-client.js`의 `liveSend`로만 보낸다.
2. `real`은 무료 AI 키로 연결하지 않는다. 로그인 확인, 앱 주소 확인, 요청 크기·항목 수(8개) 제한을 서버에서 다시 한다. 앱 주소 확인만으로는 다른 프로그램의 호출을 막지 못한다.
3. 지원서 본문·요청·응답을 기록하지 않는다. 날짜, 횟수, 글자 수, 오류 번호만 남긴다.
4. 사람별·전체 하루 횟수를 AI를 부르기 **전에** 세고, 넘으면 429를 준다. 저절로 다시 시도하지 않는다.
5. AI 회사 쪽에도 월 지출 한도를 걸고, 끄는 스위치(비밀값 하나)를 둔다.

## `trial` 서버 (가상 자료로 하는 실제 AI 체험)
| 파일 | 하는 일 |
|---|---|
| `assist-live.js` | 선택지(허용 목록)와 가상 자료로 요청 만들기. 화면과 서버가 같이 씀 |
| `assist-live-view.js` | 선택 화면, 보내기 전 확인·동의 화면 |
| `supabase/src/handler.js` | 서버 본체. 고치는 곳 |
| `supabase/functions/application-assistant/index.ts` | 붙여넣어 올리는 한 파일. `node scripts/build-assistant.mjs`가 만듦(직접 고치지 않음) |
| `supabase/src/quota.js`, `supabase/ai-quota.sql` | 횟수 통합 관리(지원서 초안과 STEP 11이 같이 씀) |

화면 → 서버: `{ v, do:'write'|'check', visitor, code, adult, consent, sum, choice:{ demo, action, items[], style[], length, focus, more[] } }`. 모르는 칸이나 값이 하나라도 있으면 거절한다. 글이 들어갈 칸은 없다.
서버 → 화면: `{ v, sum, reply(위의 응답 형식), left:{ user, total, user_max, total_max, reset } }` 또는 `{ v, error, left? }`.
확인 순서: 출처·방식·크기 → 모양 → 설정·스위치 → 접근 코드 → 자료 판(`sum`) → 횟수 차감 → Gemini 한 번 → 답 검사.
`assist-live.js`·`assist-demo.js`·`ai-rules.js`·`ai-client.js`·`assist.js`·`apps.js`를 고치면 `index.ts`를 다시 만들어 Supabase에도 다시 올려야 한다. `node scripts/build-assistant.mjs --check`로 어긋났는지 본다. 자료가 어긋난 채로는 서버가 AI를 부르지 않고 거절한다(`old`).
연결 순서는 [supabase-setup.md](supabase-setup.md).

### 모델과 약관 (2026-12-23 공식 문서 확인)
- 기본 `gemini-3.5-flash-lite`: 정식(Stable), 무료 등급 입력·출력 무료, JSON 형식 지정 지원, 종료 예정일 없음. 사용자가 AI Studio에서 확인한 무료 한도는 1분 15회·하루 500회(2026-12-23).
- `gemini-3.1-flash-lite`는 한도가 같지만 2027-05-07 종료 예정. `gemini-3.8-flash`·`gemini-3.6-flash`는 하루 20회라 여럿이 쓰는 시연에 모자람. `gemini-helium`(2026년 12월 정식)은 공식 문서상 더 똑똑하고 무료 등급도 있으나 이 프로젝트의 무료 한도를 확인하지 못함.
- 한국어 글의 품질은 실제로 불러 보지 않아 아직 모른다.
- 약관: 만 18세 이상만 사용, 18세 미만이 쓸 만한 서비스에 연결 금지, 개발자의 업무용이며 소비자용이 아님, 무료 등급에 민감·비밀·개인정보 입력 금지(사람이 볼 수 있고 제품 개선에 쓰임), 유럽경제지역·스위스·영국 이용자에게는 유료만 제공 가능.
- 그래서 `trial`은 접근 코드를 받은 성인에게 보여 주는 시연용이며, 누구나 쓰는 공개 서비스로는 열지 않는다.
- 출처: [요금](https://aistudio.google.com/docs/pricing) · [모델 고르기](https://aistudio.google.com/docs/choosing-a-model) · [한도](https://aistudio.google.com/docs/rate-limits) · [약관](https://aistudio.google.com/docs/terms) · [JSON 형식](https://aistudio.google.com/docs/structured-output) · [함수 인증](https://supabase.com/docs/guides/functions/auth-headers)

### 횟수 통합 관리
- 하루 한도: 한 사람 10회(`DAILY_USER_LIMIT`), 전체 200회(`DAILY_TOTAL_LIMIT`). Secrets에서 바꾸면 바로 적용된다. 전체는 모델의 확인된 무료 한도(`quota.js`의 `FREE`)를 넘지 못하고, 1분에는 그 절반(7회)까지만 부른다.
- 하루의 기준은 Gemini와 같은 태평양시간 자정(`America/Los_Angeles`, 서머타임 자동). 한국시간 겨울 17시·서머타임 16시.
- 세는 곳은 DB 하나다. 기능 이름(`assist` 지원서 초안, `judge` 모의 심사위원)별로도 기록하지만, 한도는 모두 더한 수로 본다.
- STEP 11의 서버 함수도 `makeQuota({ kind: 'judge', ... })`로 `take()`를 먼저 부르고, 같은 방법으로 만든 사람 번호를 쓰면 한도가 저절로 합쳐진다. 이 표를 거치지 않고 같은 키로 Gemini를 부르는 코드를 만들지 않는다.
